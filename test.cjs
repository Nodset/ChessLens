const test = require('node:test')
const assert = require('node:assert/strict')
const { records, position, summary, Engine } = require('./core.cjs')
const pgn =
  '[White "Example"]\n[Black "Carlsen, Magnus"]\n[BlackFideId "1503014"]\n[GameURL "https://lichess.org/broadcast/t/r/nY5Oc6z5/eXHDCSxo"]\n[Result "*"]\n\n1. e4 { [%eval 0.1] } { Book } { [%clk 0:12:39] } e5 { [%clk 0:11:29] } *'
test('stream survives arbitrary splits and keepalive lines', async () => {
  for (const sep of ['\n', '\r\n']) {
    const input = ('\n' + pgn + '\n\n\n' + pgn + '\n\n').replaceAll('\n', sep)
    const output = await Array.fromAsync(records([...input]))
    assert.equal(output.length, 2)
    for (const item of output) {
      assert.equal(summary(item).id, 'eXHDCSxo')
      assert.ok(summary(item).magnus)
      const board = position(item)
      assert.equal(board.command, 'position startpos moves e2e4 e7e5')
      assert.deepEqual(board.clocks, { w: '12:39', b: '11:29' })
    }
  }
})
test('checkmate and adjudication both end analysis', () => {
  assert.ok(position('[Result "*"]\n\n1. f3 e5 2. g4 Qh4# *').finished)
  assert.ok(position('[Result "1-0"]\n\n1. e4 1-0').finished)
})
test('castling produces correct UCI coordinates', () => {
  assert.equal(
    position(
      '[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O *',
    ).last,
    'e1g1',
  )
})
test('discard old engine lines and coalesce rapid updates', () => {
  const writes = [],
    out = []
  const e = Object.assign(Object.create(Engine.prototype), {
    ready: true,
    write: (s) => writes.push(s),
    send: (s) => out.push(s),
  })
  for (const key of [1, 2, 3])
    e.search({ command: 'position ' + key, key, turn: 'b' })
  const info = 'info depth 10 score cp 58 nodes 200 pv a2a1q h1h2'
  e.line(info)
  assert.equal(out.length, 0)
  e.line('bestmove e2e4')
  e.line(info)
  assert.deepEqual(writes, [
    'position 1\ngo infinite',
    'stop',
    'position 3\ngo infinite',
  ])
  assert.deepEqual(out, [
    { key: 3, move: 'a2a1q', depth: '10', score: '-0.58' },
  ])
})

const { Tracker, grade } = require('./tracker.cjs')
test('quality measures the loss for the mover and handles mate and large leads', () => {
  assert.equal(grade('w', '+0.10', '-0.01'), 'Excellent')
  assert.equal(grade('b', '0.00', '+0.30'), 'Good')
  assert.equal(grade('b', '0.00', '+0.80'), 'Inaccuracy')
  assert.equal(grade('w', '0.00', '-1.50'), 'Mistake')
  assert.equal(grade('b', '+0.10', '+3.00'), 'Blunder')
  assert.equal(grade('w', '+10.00', '+8.00'), 'Good')
  assert.equal(grade('w', 'M4', '0.00'), 'Blunder')
  assert.equal(grade('b', 'M-5', 'M-3'), 'Excellent')
  assert.equal(grade('b', null, 'M1'), null)
})
function game(key, moves, id = 'a') {
  return { ...position('[Result "*"]\n\n' + moves + ' *'), key, id }
}
test('save live arrow only for the immediate reply, handle corrected PGN and game changes', () => {
  let rows
  const tracker = new Tracker((data) => (rows = data.rows))
  tracker.update(game(1, '1. e4'))
  tracker.observe({ key: 1, move: 'e7e5' })
  tracker.observe({ key: 0, move: 'd7d5' })
  tracker.update(game(2, '1. e4 e5 2. Nf3'))
  assert.equal(rows[1].quality, 'Best')
  assert.equal(rows[1].best, 'e5')
  assert.equal(rows[2].live, false)
  tracker.update(game(3, '1. e4 c5'))
  assert.equal(rows[1].quality, null)
  tracker.update(game(4, '1. d4', 'b'))
  assert.equal(rows[0].live, false)
})
test('review backwards, ignore a stale job and grade a finished game', () => {
  let rows, job
  const tracker = new Tracker((data) => (rows = data.rows))
  tracker.engine = { search: (j) => (job = j) }
  tracker.update(game(1, '1. e4'))
  const stale = job
  tracker.update(game(2, '1. f3 e5 2. g4 Qh4#', 'b'))
  stale.complete({ score: '-2.0', move: 'e7e5' })
  assert.equal(tracker.scores[1], undefined)
  assert.equal(job.turn, 'b')
  job.complete({ score: 'M-1', move: 'd8h4' })
  assert.equal(rows[3].quality, 'Best')
  assert.equal(rows[3].best, 'Qh4#')
  job.complete({ score: '0.00', move: 'e2e4' })
  assert.equal(rows[2].quality, 'Blunder')
})

const { advantage, moveDelta, recentMoves } = require('./broadcast.js')
test('evaluation is anchored to White, including forced mate and final results', () => {
  assert.deepEqual(advantage('0.00'), [50, 'White  0.00', '0.00  Black'])
  assert.equal(advantage(null)[0], 50)
  assert.ok(advantage('+1.00')[0] > 50)
  assert.equal(advantage('+1.00')[0] + advantage('-1.00')[0], 100)
  assert.deepEqual(advantage('M-3'), [2, '', 'M3  Black'])
  assert.deepEqual(advantage('M4'), [98, 'White  M4', ''])
  assert.equal(advantage('+1', '0-1')[0], 0)
  assert.equal(advantage('-3', '1/2-1/2')[0], 50)
})
test('player strips keep the latest 24 moves each and deltas face the mover', () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({
    color: i % 2 ? 'b' : 'w',
    number: 1 + Math.floor(i / 2),
  }))
  const white = recentMoves(rows, 'w')
  assert.equal(white.length, 24)
  assert.equal(white[0].number, 7)
  assert.equal(recentMoves(rows, 'b').at(-1).color, 'b')
  const row = {
    before: '-0.50',
    after: '+0.25',
    color: 'b',
    quality: 'Inaccuracy',
  }
  assert.equal(moveDelta(row), '−0.75')
  assert.equal(moveDelta({ ...row, color: 'w' }), '+0.75')
  assert.equal(moveDelta({ ...row, after: 'M2' }), '')
})

const { clockText, clockState } = require('./broadcast.js')
const { timedGame } = require('./core.cjs')
test('only the player on move counts down, from elapsed time, never below zero', () => {
  const board = { ...position(pgn), receivedAt: 1000 }
  assert.deepEqual(clockState(board, 'w', true, 4450), {
    running: true,
    text: '12:36',
  })
  assert.deepEqual(clockState(board, 'b', true, 4450), {
    running: false,
    text: '11:29',
  })
  assert.equal(clockState(board, 'w', true, 990000).text, '00:00')
  assert.equal(clockState(board, 'w', false, 4450).text, '12:39')
  assert.equal(
    clockState({ ...board, finished: true }, 'w', true, 4450).text,
    '12:39',
  )
  assert.equal(clockText('1:00:03', 4000), '59:59')
  assert.equal(clockText('0:00:01.5', 600), '00:01')
  assert.equal(clockText(undefined), '–:––')
})
test('new moves and corrections re-anchor the timer, duplicate PGNs and eval changes do not', () => {
  const original = timedGame(pgn, null, 1000)
  assert.equal(
    timedGame(pgn.replace('eval 0.1', 'eval 0.4'), original, 9000).receivedAt,
    1000,
  )
  assert.equal(
    timedGame(pgn.replace('11:29', '11:22'), original, 9000).receivedAt,
    9000,
  )
  const next = timedGame(
    pgn.replace(/\*$/, '2. Nf3 { [%clk 0:12:41] } *'),
    original,
    9000,
  )
  assert.equal(next.receivedAt, 9000)
  const board = { ...position(next.pgn), receivedAt: next.receivedAt }
  assert.equal(clockState(board, 'w', true, 12000).text, '12:41')
  assert.equal(clockState(board, 'b', true, 12000).text, '11:26')
})

test('MultiPV keeps the top line for grading and pairs only matching depths and positions', () => {
  const out = [],
    writes = []
  const e = Object.assign(Object.create(Engine.prototype), {
    ready: true,
    write: (s) => writes.push(s),
    send: (d) => out.push(d),
  })
  e.line('uciok')
  assert.match(writes[0], /MultiPV value 2/)
  const first = 'info depth 13 multipv 1 score cp 42 pv e2e4 e7e5'
  const second = 'info depth 13 multipv 2 score cp 18 pv d2d4 d7d5'
  e.search({ key: 1, turn: 'w', command: 'position startpos' })
  e.line(first)
  e.line(second.replace('13', '12'))
  assert.equal(out.length, 1)
  e.line(second)
  assert.equal(out.at(-1).move, 'e2e4')
  assert.equal(out.at(-1).second.move, 'd2d4')
  e.search({ key: 2, turn: 'b', command: 'position startpos moves e2e4' })
  e.line('bestmove e2e4')
  e.line(second)
  assert.equal(out.length, 2)
  e.line('info depth 13 multipv 1 score cp 7 pv c7c5')
  assert.equal(out.at(-1).second, undefined)
  assert.equal(out.at(-1).score, '-0.07')
})
test('pointed arrows reach adjacent squares and separate overlapping alternatives', () => {
  const { arrowGeometry } = require('./broadcast.js')
  const center = (s) => [
    (s.charCodeAt(0) - 97) * 100 + 50,
    (8 - Number(s[1])) * 100 + 50,
  ]
  const main = arrowGeometry('e2e3', center)
  assert.match(main.path, /L100 0/)
  const alt = arrowGeometry('e2e4', center, main)
  assert.match(alt.transform, /translate\(0 27\)/)
  assert.match(alt.path, /L200 0/)
  const opposite = arrowGeometry('e2e3', (s) => center(s).map((n) => 800 - n))
  assert.match(opposite.transform, /rotate\(90\)/)
})

test('live browser excludes completed, unstarted and nonstandard games', async () => {
  const { liveGames } = require('./core.cjs')
  const sample = [
    pgn.replace('[Result', '[Board "3"]\n[WhiteElo "2560"]\n[Result'),
    pgn.replace('[Result "*"]', '[Result "1-0"]'),
    pgn.replace(/1\. e4.*/, '{Waiting} *'),
    pgn.replace('[Result', '[Variant "Chess960"]\n[Result'),
    pgn.replace(/ \*$/, ' 1/2-1/2'),
  ].join('\n\n\n')
  const found = await liveGames(sample.replaceAll('\n', '\r\n'))
  assert.deepEqual(
    found.map((g) => [g.id, g.number, g.wr]),
    [['eXHDCSxo', '3', '2560']],
  )
  assert.deepEqual(await liveGames(''), [])
})

test('loading the live browser preserves the player panel renderer', () => {
  const { readFileSync } = require('node:fs')
  const { runInNewContext } = require('node:vm')
  const element = () => {}
  const context = { element, $: () => ({}) }
  runInNewContext(readFileSync(require.resolve('./live.js'), 'utf8'), context)
  assert.equal(context.element, element)
})

test('green updates immediately while blue waits for a new confirmed alternative', () => {
  let shown
  const engine = Object.assign(Object.create(Engine.prototype), {
    ready: true,
    write() {},
    send(data) {
      shown = data
    },
  })
  const report = (depth, rank, move, bound = '') =>
    engine.line(
      `info depth ${depth} multipv ${rank} score cp 25 ${bound} pv ${move}`,
    )
  engine.search({ key: 1, turn: 'w', command: 'position startpos' })
  report(13, 1, 'e2e4')
  report(13, 2, 'd2d4')
  report(14, 1, 'g1f3')
  assert.equal(shown.move, 'g1f3')
  assert.equal(shown.depth, '14')
  assert.equal(shown.second.move, 'd2d4')
  assert.equal(shown.second.depth, '13')
  report(14, 2, 'c2c4', 'upperbound')
  assert.equal(shown.second.move, 'd2d4')
  report(14, 2, 'c2c4')
  assert.equal(shown.second.move, 'c2c4')
  report(15, 1, 'c2c4')
  assert.equal(shown.move, 'c2c4')
  assert.equal(shown.second, undefined)
  report(15, 2, 'e2e4')
  engine.search({ key: 2, turn: 'b', command: 'position startpos moves c2c4' })
  engine.line('bestmove c2c4')
  report(1, 1, 'e7e5')
  assert.equal(shown.second, undefined)
})

test('Windows shortcut uses the app icon and only upgrades the same installation', (t) => {
  const fs = require('node:fs')
  const path = require('node:path')
  const { createShortcut, appId, icon } = require('./windows.cjs')
  const desktop = fs.mkdtempSync(
    path.join(require('node:os').tmpdir(), 'ninthfile-'),
  )
  t.after(() => fs.rmSync(desktop, { recursive: true, force: true }))
  const bytes = fs.readFileSync(icon)
  assert.equal(bytes.readUInt16LE(2), 1)
  const sizes = Array.from(
    { length: bytes.readUInt16LE(4) },
    (_, i) => bytes[6 + i * 16] || 256,
  )
  for (const size of [16, 24, 32, 48, 64, 128, 256])
    assert.ok(sizes.includes(size))
  let saved
  const actions = []
  const shell = {
    readShortcutLink: () => saved,
    writeShortcutLink(link, action, options) {
      actions.push(action)
      saved = options
      fs.writeFileSync(link, '')
      return true
    },
  }
  createShortcut(shell, desktop)
  assert.equal(saved.icon, icon)
  assert.equal(saved.appUserModelId, appId)
  delete saved.icon
  createShortcut(shell, desktop)
  assert.equal(saved.icon, icon)
  saved.target = path.join(desktop, 'other.exe')
  assert.throws(() => createShortcut(shell, desktop), /different/)
  assert.deepEqual(actions, ['create', 'update'])
})

test('live slides follow the main line only and skip old history on reconnect', () => {
  const { newSlides } = require('./core.cjs')
  const game = (moves) => ({
    ...position('[Result "*"]\n\n' + moves + ' *'),
    id: 'a',
  })
  const early = game('1. e4')
  const later = game('1. e4 e5 2. Nf3 Nc6')
  const steps = newSlides(early, later)
  assert.deepEqual(
    steps.map((s) => s.paths[0]),
    ['e7e5', 'g1f3', 'b8c6'],
  )
  assert.equal(steps[0].fen, early.fen)
  for (const prev of [null, later, { ...early, id: 'b' }, game('1. d4')]) {
    assert.deepEqual(newSlides(prev, later), [])
  }
  assert.deepEqual(newSlides(later, early), [])
  const catchup = newSlides(
    early,
    game('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O'),
  )
  assert.equal(catchup.length, 5)
  assert.deepEqual(catchup.at(-1).paths, ['e1g1', 'h1f1'])
})

test('slides identify en passant, promotion and queenside castling', () => {
  const { newSlides } = require('./core.cjs')
  function last(moves, fen) {
    const tags = fen ? '[SetUp "1"]\n[FEN "' + fen + '"]\n' : ''
    const next = position(tags + '[Result "*"]\n\n' + moves + ' *')
    return newSlides(
      { ...next, ply: next.ply - 1, moves: next.moves.slice(0, -1) },
      next,
    )[0]
  }
  assert.equal(last('1. e4 a6 2. e5 d5 3. exd6').captured, 'd5')
  assert.deepEqual(last('1. a8=Q+', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1').paths, [
    'a7a8',
  ])
  assert.deepEqual(last('1... O-O-O', 'r3k3/8/8/8/8/8/8/4K3 b q - 0 1').paths, [
    'e8c8',
    'a8d8',
  ])
})

test('burst timing preserves the moving piece and bounds playback latency', () => {
  const { queueSlides } = require('./broadcast.js')
  const single = queueSlides([], [{ id: 1 }], 0)
  assert.equal(single[0].duration, 260)
  const burst = queueSlides(single, [{ id: 2 }, { id: 3 }, { id: 4 }], 130)
  assert.equal((130 - burst[0].start) / burst[0].duration, 0.5)
  assert.deepEqual(
    burst.map((s) => s.id),
    [1, 2, 3, 4],
  )
  assert.ok(burst.at(-1).start + burst.at(-1).duration <= 980)
  assert.deepEqual(
    queueSlides(burst, [{ id: 5 }, { id: 6 }], 155).map((s) => s.id),
    [2, 3, 4, 5, 6],
  )
})

test('move speeds leave distinct pauses and limit catch-up time', () => {
  const { queueSlides } = require('./broadcast.js')
  for (const [mode, ms, pause, limit] of [
    ['slow', 400, 140, 1300],
    ['normal', 260, 90, 850],
    ['fast', 150, 40, 480],
  ]) {
    const moves = queueSlides([], [{}, {}], 0, mode)
    assert.equal(moves[0].duration, ms)
    assert.equal(moves[1].start, ms + pause)
    assert.ok(
      queueSlides(
        [],
        Array.from({ length: 8 }, () => ({})),
        0,
        mode,
      ).at(-1).end <=
        limit + 0.001,
    )
  }
})
test('updates require a newer stable version and signed installer assets', () => {
  const { candidate, signedHash } = require('./updater.cjs')
  const release = {
    tag_name: 'v0.10.0',
    assets: [
      { name: 'NinthFile-Setup-0.10.0-x64.exe', size: 5 },
      { name: 'installer.sigstore.json' },
    ],
  }
  assert.equal(candidate(release, '0.9.0').version, '0.10.0')
  for (const current of ['0.10.0', '1.0.0'])
    assert.equal(candidate(release, current), null)
  for (const change of [
    { draft: true },
    { prerelease: true },
    { tag_name: 'v0.11.0-beta' },
  ])
    assert.equal(candidate({ ...release, ...change }, '0.4.0'), null)
  assert.throws(() => candidate({ ...release, assets: [] }, '0.4.0'))
  assert.throws(() => signedHash({}, '0.10.0'))
})
test('installer download checks size and digest before launch', async (t) => {
  const { saveVerified } = require('./updater.cjs')
  const fs = require('node:fs'),
    path = require('node:path')
  const dir = fs.mkdtempSync(
    path.join(require('node:os').tmpdir(), 'ninth-update-'),
  )
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const digest = require('node:crypto')
    .createHash('sha256')
    .update('abc')
    .digest('hex')
  const save = (text, name) =>
    saveVerified(new Response(text), path.join(dir, name), digest, 3, () => {})
  await save('abc', 'correct')
  await assert.rejects(save('abc', 'correct'), /EEXIST/)
  await assert.rejects(save('xyz', 'tampered'), /verification/)
  await assert.rejects(save('ab', 'short'), /verification/)
  await assert.rejects(save('abcd', 'oversized'), /Oversized/)
})

test('estimated zero waits for the result, preserving last reported time', () => {
  const { displayClock } = require('./broadcast.js')
  const board = {
    ply: 105,
    clocks: { w: '01:01', b: '00:56' },
    turn: 'b',
    receivedAt: 1000,
  }
  assert.equal(displayClock(board, 'b', true, 56000).text, '00:01')
  assert.deepEqual(displayClock(board, 'b', true, 87000), {
    running: true,
    waiting: true,
    text: '00:56',
  })
  assert.equal(displayClock(board, 'w', true, 87000).waiting, false)
  assert.equal(displayClock(board, 'b', false, 87000).waiting, false)
  assert.equal(
    displayClock({ ...board, finished: true }, 'b', true, 87000).waiting,
    false,
  )
  assert.equal(
    displayClock({ ...board, receivedAt: 87000 }, 'b', true, 88000).text,
    '00:55',
  )
})
test('distinguish multi-move records, same-read updates and playback overlap', () => {
  const { feedTiming } = require('./broadcast.js')
  const board = { id: 'a' }
  const event = { moves: 7, read: 3, at: 80 }
  assert.equal(feedTiming(null, null, board, event, 90, false), null)
  const first = feedTiming(null, board, board, event, 90, false)
  const second = feedTiming(
    first,
    board,
    board,
    { ...event, moves: 1 },
    93,
    true,
  )
  const last = feedTiming(
    second,
    board,
    board,
    { moves: 1, read: 4, at: 95 },
    96,
    false,
  )
  assert.deepEqual(last, {
    updates: 3,
    multi: 1,
    largest: 7,
    grouped: 1,
    overlap: 1,
    peak: 13,
    delay: 1,
    read: 4,
  })
  assert.equal(feedTiming(last, board, board, { moves: 0 }, 120, false), last)
  assert.equal(feedTiming(last, board, { id: 'b' }, event, 140, false), null)
})

const { createLog, registerReports } = require('./diagnostics.cjs')
test('reports age out old events, respect size limits and reset on clear', () => {
  const log = createLog(140)
  log.add('update', { pgn: 'a'.repeat(60) }, 10)
  log.add('update', { pgn: 'b'.repeat(60) }, 11)
  log.add('update', { pgn: 'c'.repeat(150) }, 12)
  const report = JSON.parse(log.snapshot('1', 13))
  assert.equal(report.dropped, 2)
  assert.equal(report.events.length, 1)
  assert.equal(report.events[0].pgn, 'b'.repeat(60))
  assert.equal(JSON.parse(log.snapshot('1', 1800012)).events.length, 0)
  log.add('connecting')
  log.clear()
  assert.equal(JSON.parse(log.snapshot('1')).events.length, 0)
})
test('report export respects cancellation, keeps PGN out of email and handles missing mail apps', async (t) => {
  const fs = require('node:fs'),
    path = require('node:path')
  const dir = fs.mkdtempSync(
    path.join(require('node:os').tmpdir(), 'ninth-log-'),
  )
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const filePath = path.join(dir, 'report.json')
  const log = createLog()
  log.add('update', { pgn, readAt: 123 })
  let save,
    mail,
    folder,
    canceled = true
  const sender = {}
  const shell = {
    openExternal: async (url) => {
      mail = url
    },
    showItemInFolder: (file) => {
      folder = file
    },
  }
  registerReports({
    app: { getPath: () => dir, getVersion: () => '0.4.2' },
    ipcMain: { handle: (_, fn) => (save = fn) },
    shell,
    win: { webContents: sender },
    dialog: { showSaveDialog: async () => ({ filePath, canceled }) },
    log,
  })
  await save({ sender }, true)
  assert.equal(fs.existsSync(filePath), false)
  canceled = false
  await save({ sender }, false)
  assert.equal(JSON.parse(fs.readFileSync(filePath)).events[0].pgn, pgn)
  assert.equal(mail, undefined)
  assert.equal(folder, undefined)
  await save({ sender }, true)
  assert.equal(folder, filePath)
  const url = new URL(mail)
  assert.equal(url.protocol, 'mailto:')
  assert.equal(url.pathname, 'contact@lisethsolutions.com')
  assert.match(url.searchParams.get('subject'), /0\.4\.2/)
  assert.doesNotMatch(
    decodeURIComponent(mail),
    /Carlsen|report\.json|lichess.org/,
  )
  shell.openExternal = async () => {
    throw Error('No handler')
  }
  assert.match(await save({ sender }, true), /Email it manually/)
})

test('live search filters immediately, keeps discovery independent of typing, caches and cancels on close', async () => {
  const { readFileSync } = require('node:fs')
  const { runInNewContext } = require('node:vm')
  const controls = {},
    requests = [],
    timers = new Map()
  let now = 0,
    seq = 0
  const element = () => ({
    value: '',
    showModal() {},
    append() {},
    replaceChildren() {},
  })
  const $ = (id) => (controls[id] ??= element())
  const advance = async (ms) => {
    now += ms
    for (const [id, t] of timers)
      if (t.at <= now) {
        timers.delete(id)
        t.fn()
      }
    await new Promise((resolve) => setImmediate(resolve))
  }
  const api = {
    list: async () => {
      requests.push(['list', now])
      return [
        {
          name: 'Open',
          rounds: ['first', 'second'].map((id) => ({
            id,
            name: id,
            ongoing: true,
          })),
        },
      ]
    },
    snapshot: async (id) => {
      requests.push([id, now])
      return [{ white: 'Alice', black: 'Bob' }]
    },
    cancelSnapshot() {},
  }
  runInNewContext(readFileSync(require.resolve('./live.js'), 'utf8'), {
    $,
    api,
    element,
    document: { createElement: element },
    performance: { now: () => now },
    setTimeout(fn, ms) {
      timers.set(++seq, { fn, at: now + ms })
      return seq
    },
    clearTimeout(id) {
      timers.delete(id)
    },
  })
  const input = (value) => {
    $('searchLive').value = value
    $('searchLive').oninput()
  }
  $('browse').onclick()
  await advance(0)
  await advance(1000)
  input('alice')
  assert.match($('liveCount').textContent, /1 live game/)
  await advance(600)
  input('zz')
  assert.match($('liveCount').textContent, /No matches/)
  await advance(399)
  input('zzz')
  assert.deepEqual(requests, [
    ['list', 0],
    ['first', 1000],
  ])
  await advance(1)
  assert.match($('liveCount').textContent, /No matches/)
  assert.deepEqual(requests.at(-1), ['second', 2000])
  input('')
  assert.equal($('liveCount').textContent, '2 live games')
  $('live').onclose()
  $('browse').onclick()
  await advance(1000)
  assert.equal(requests.length, 4)
  assert.equal($('liveCount').textContent, '2 live games')
  $('reloadLive').onclick()
  await advance(1000)
  await advance(1000)
  assert.deepEqual(requests.at(-1), ['first', 5000])
  input('abc')
  $('live').onclose()
  await advance(2000)
  assert.equal(requests.length, 6)
  assert.equal(timers.size, 0)
})

test('player ratings match the live list and omit unavailable values', async () => {
  const { playerRating } = require('./broadcast.js')
  const { liveGames } = require('./core.cjs')
  const rated = '[WhiteElo "2425"]\n[BlackElo "2334"]\n' + pgn
  const [game] = await liveGames(rated)
  const board = position(rated)
  assert.equal(playerRating(board.wr), game.wr)
  assert.equal(playerRating(board.br), game.br)
  for (const missing of [undefined, '', '?', '-', '0']) {
    assert.equal(playerRating(missing), '')
  }
})
