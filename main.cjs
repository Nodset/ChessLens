const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const {
  Engine,
  records,
  position,
  summary,
  timedGame,
  liveGames,
  newSlides,
} = require('./core.cjs')

const { createLog, registerReports } = require('./diagnostics.cjs')
const log = createLog()
let updateNumber = 0,
  firstUpdate = 1
const windows = require('./windows.cjs')
const isWindows = process.platform === 'win32'
if (isWindows) app.setAppUserModelId(windows.appId)

let win,
  engine,
  current,
  connection,
  selected,
  file,
  retry,
  revision = 0,
  readNumber = 0,
  cooldown = 0
const games = new Map()
const emit = (data) => {
  if (win && !win.isDestroyed()) win.webContents.send('update', data)
}
const { Tracker } = require('./tracker.cjs')
const tracker = new Tracker((review) => emit({ review }))
function openEngine(exe) {
  engine?.close()
  emit({ engine: { name: 'Starting…' } })
  engine = new Engine(exe, (engine) => {
    tracker.observe(engine)
    if (engine.name) {
      tracker.open(exe)
      try {
        fs.writeFileSync(file, exe)
      } catch {}
    }
    if (engine.error) log.add('engine-error')
    emit({ engine })
  })
  engine.search(current?.finished ? null : current)
}
function show(id, arrival) {
  if (!games.has(id)) return
  if (selected && selected !== id) {
    log.clear()
    firstUpdate = updateNumber + 1
  }
  selected = id
  const update = ++updateNumber
  const { pgn, receivedAt } = games.get(id)
  log.add(arrival ? 'update' : 'selection', {
    update,
    read: arrival?.read,
    readAt: arrival?.at,
    receivedAt,
    pgn,
  })
  try {
    const next = { ...position(pgn), receivedAt }
    const changed =
      next.command !== current?.command ||
      id !== current?.id ||
      next.finished !== current?.finished
    const previous = current
    current = { ...next, id, key: changed ? ++revision : revision }
    const { moves, start, command, ...display } = current
    const slides = newSlides(previous, current)
    const timing = arrival && {
      ...arrival,
      moves: slides.length ? current.ply - previous.ply : 0,
    }
    log.add('position', {
      update,
      ply: current.ply,
      moves: timing?.moves,
      clocks: current.clocks,
      result: current.result,
    })
    emit({ board: display, slides, timing, update })
    tracker.update(current)
    if (changed) engine?.search(next.finished ? null : current)
  } catch {
    log.add('invalid-position', { update })
    tracker.clear()
    current = null
    engine?.search(null)
    emit({ invalid: 'Cannot read this position. Try another standard game.' })
  }
}
function reset() {
  firstUpdate = updateNumber + 1
  log.clear()
  clearTimeout(retry)
  connection?.abort()
  connection = null
  selected = current = null
  games.clear()
  tracker.clear()
  engine?.search(null)
  emit({ reset: true })
}
function add(pgn, arrival) {
  const info = summary(pgn)
  if (!info.white || !info.black) return
  games.set(info.id, timedGame(pgn, games.get(info.id), Date.now()))
  emit({ game: info })
  if (selected === info.id) show(selected, arrival)
}
async function request(endpoint, signal) {
  if (Date.now() < cooldown) throw Error('Lichess rate limit. Wait one minute.')
  const response = await fetch('https://lichess.org/api/' + endpoint, {
    signal,
    headers: {
      'User-Agent': 'NinthFile/' + app.getVersion() + ' (github.com/Nodset)',
    },
  })
  log.add('http', {
    request: endpoint.startsWith('stream/')
      ? 'stream'
      : endpoint.includes('?')
        ? 'list'
        : 'round',
    status: response.status,
  })
  if (response.status === 429) {
    cooldown = Date.now() + 61000
    throw Error('Lichess rate limit. Wait one minute.')
  }
  if (!response.ok) throw Error('Lichess HTTP ' + response.status)
  return response
}
async function stream(id) {
  const controller = (connection = new AbortController())
  const { signal } = controller
  let watchdog
  const arm = () => {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => controller.abort(), 90000)
  }
  arm()
  let message = 'Stream ended'
  try {
    log.add('connecting')
    emit({ status: 'Connecting…' })
    const res = await request('stream/broadcast/round/' + id + '.pgn', signal)
    let arrival
    async function* chunks() {
      for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
        arrival = { read: ++readNumber, at: Date.now() }
        arm()
        yield chunk
      }
    }
    emit({ status: 'Waiting for games…' })
    let received = false
    for await (const pgn of records(chunks())) {
      if (signal.aborted) break
      add(pgn, arrival)
      if (!received && games.size) {
        received = true
        emit({ status: 'Connected', connected: true })
      }
    }
  } catch (e) {
    message = signal.aborted ? 'Stream timed out' : e.message
  } finally {
    clearTimeout(watchdog)
  }
  if (controller !== connection) return
  if (
    games.size &&
    [...games.values()].every((p) =>
      ['1-0', '0-1', '1/2-1/2'].includes(summary(p.pgn).result),
    )
  ) {
    emit({ status: 'Round complete' })
    return
  }
  const wait = Math.max(cooldown - Date.now(), 10000)
  emit({ status: message + ' · retry in ' + Math.ceil(wait / 1000) + 's' })
  log.add('retry', { wait, timeout: signal.aborted })
  retry = setTimeout(() => stream(id), wait)
}
async function listTours() {
  try {
    const res = await request('broadcast?nb=60', AbortSignal.timeout(20000))
    const body = (await res.text()).trim()
    if (!body) return []
    return body
      .split(/\r?\n/)
      .map((line) => {
        const { tour, rounds } = JSON.parse(line)
        return { name: tour.name, id: tour.id, rounds }
      })
      .filter((t) => t.rounds?.length)
  } catch (e) {
    return { error: e.message }
  }
}
let listing
ipcMain.handle('list', () => {
  listing ??= listTours().finally(() => {
    listing = null
  })
  return listing
})

let snapshot
ipcMain.on('cancel-snapshot', () => snapshot?.abort())
ipcMain.handle('snapshot', async (_, id) => {
  if (typeof id !== 'string' || !/^[A-Za-z0-9]{8}$/.test(id))
    return { error: 'Invalid round' }
  snapshot?.abort()
  const controller = (snapshot = new AbortController())
  try {
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(15000),
    ])
    const response = await request('broadcast/round/' + id + '.pgn', signal)
    return await liveGames(await response.text())
  } catch (e) {
    return { error: e.message, limited: Date.now() < cooldown }
  } finally {
    if (snapshot === controller) snapshot = null
  }
})
ipcMain.on('watch', (_, id) => {
  if (!/^[A-Za-z0-9]{8}$/.test(id)) return
  reset()
  stream(id)
})
ipcMain.on('select', (_, id) => show(id))
ipcMain.on('demo', () => {
  reset()
  add(
    '[White "White"]\n[Black "Black"]\n[Result "*"]\n[Opening "Ruy Lopez"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *',
  )
  show(games.keys().next().value)
  emit({ status: 'Offline sample' })
})
ipcMain.on('choose', async () => {
  const pick = await dialog.showOpenDialog(win, {
    title: 'Select a trusted Stockfish executable',
    properties: ['openFile'],
    filters:
      process.platform === 'win32'
        ? [{ name: 'Stockfish', extensions: ['exe'] }]
        : [],
  })
  if (!pick.canceled) openEngine(pick.filePaths[0])
})
app.whenReady().then(() => {
  if (
    isWindows &&
    !app.isPackaged &&
    process.argv.includes('--create-shortcut')
  ) {
    try {
      windows.createShortcut(shell, app.getPath('desktop'))
      app.quit()
    } catch (error) {
      dialog.showErrorBox('NinthFile shortcut', error.message)
      app.exit(1)
    }
    return
  }
  file = path.join(app.getPath('userData'), 'engine-path.txt')
  win = new BrowserWindow({
    icon: isWindows
      ? windows.icon
      : path.join(__dirname, 'assets', 'ninthfile.png'),
    width: 1090,
    height: 850,
    minWidth: 760,
    minHeight: 620,
    backgroundColor: '#10171b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  if (isWindows) {
    win.setAppDetails({
      appId: windows.appId,
      appIconPath: windows.icon,
      appIconIndex: 0,
      relaunchCommand: app.isPackaged
        ? '"' + process.execPath + '"'
        : '"' + process.execPath + '" "' + __dirname + '"',
      relaunchDisplayName: 'NinthFile',
    })
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  ipcMain.on('ready', () => {
    reset()
    connection = null
    tracker.engine?.close()
    tracker.engine = null
    engine?.close()
    engine = null
    if (fs.existsSync(file)) openEngine(fs.readFileSync(file, 'utf8'))
  })
  registerReports({ app, ipcMain, shell, win, dialog, log })
  ipcMain.on('display-timing', (event, update, queued, waiting) => {
    if (
      event.sender !== win.webContents ||
      !Number.isSafeInteger(update) ||
      update < firstUpdate ||
      update > updateNumber ||
      !current
    )
      return
    if (waiting === true) log.add('estimated-zero', { update })
    else if (Number.isSafeInteger(queued)) log.add('viewer', { update, queued })
  })
  require('./updater.cjs').registerUpdates({ app, ipcMain, shell, win })
  win.loadFile('index.html')
})
app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => {
  tracker.engine?.close()
  reset()
  connection = null
  engine?.close()
})
