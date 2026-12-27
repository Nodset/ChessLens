const $ = (id) => document.getElementById(id)
const api = window.ninthFile
let tours = [],
  board,
  flipped = false,
  suggestion,
  wanted,
  sample = false,
  active = '',
  loading = false
const games = new Map()
let moveRows = []
function renderBalance() {
  const [width, left, right] = advantage(
    suggestion?.score,
    board?.finished ? board.result : null,
  )
  $('whiteBar').style.width = width + '%'
  $('whiteBar').textContent = left
  $('blackBar').textContent = right
  const label =
    !suggestion && !board?.finished
      ? 'Awaiting Stockfish evaluation'
      : (left + ' ' + right).trim()
  $('balance').title = label
  $('balance').setAttribute('aria-label', label)
}
function element(tag, cls, text = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}
let timing = null,
  resultWait = null
function showTiming() {
  const s = timing
  $('timing').textContent = s
    ? [
        s.multi +
          ' of ' +
          s.updates +
          ' updates contained multiple moves. Largest update: ' +
          s.largest +
          '.',
        s.grouped + ' followed another update in the same stream read.',
        s.overlap + ' arrived during playback.',
        'Local processing before playback: ' +
          s.delay +
          ' ms latest, ' +
          s.peak +
          ' ms peak.',
      ].join('\n')
    : 'No new moves recorded for this game.'
  if (resultWait !== null) {
    $('timing').textContent +=
      '\nResult received ' +
      resultWait +
      ' s after the last position or clock update, with no further moves.'
  }
}
let displayedUpdate, lastZero
let connected = false
function tick() {
  const now = Date.now()
  for (const clock of document.querySelectorAll('.player time')) {
    const { running, waiting, text } = displayClock(
      board,
      clock.parentElement.dataset.color,
      connected,
      now,
    )
    if (clock.firstChild.data !== text) clock.firstChild.data = text
    if (waiting && displayedUpdate && lastZero !== displayedUpdate) {
      api.displayTiming(displayedUpdate, 0, true)
      lastZero = displayedUpdate
    }
    clock.classList.toggle('waiting', waiting)
    clock.lastChild.hidden = !waiting
    clock.classList.toggle('hours', text.length > 5)
    clock.title = waiting
      ? 'Estimate reached zero. Showing the last reported time until the broadcast updates.'
      : running
        ? 'Estimated from the last broadcast clock reading'
        : 'Last reported clock'
    clock.classList.toggle(
      'low',
      running && !waiting && /^00:[0-2]\d$/.test(text),
    )
  }
}
setInterval(tick, 200)
function drawPlayers() {
  for (const color of ['w', 'b']) {
    const white = color === 'w'
    const side = $(white !== flipped ? 'bottom' : 'top')
    const label = white ? 'White' : 'Black'
    const name = (white ? board?.white : board?.black) || '—'
    const rating = playerRating(white ? board?.wr : board?.br)
    side.classList.toggle(
      'active',
      !!board && !board.finished && board.turn === color,
    )
    side.dataset.color = color
    const identity = element('div', 'identity')
    const disc = element('div', 'disc')
    disc.title = label
    const player = element('div', 'name', name)
    player.title = label + ' · ' + name + (rating ? ' · ' + rating : '')
    identity.append(disc, player)
    if (rating) identity.append(element('small', 'rating', rating))
    const strip = element('div', 'strip')
    const moves = recentMoves(moveRows, color)
    for (const row of moves) {
      const mark = element('div', row.quality || 'pending')
      mark.title =
        label +
        ' · ' +
        row.number +
        (white ? '. ' : '… ') +
        row.san +
        ' · ' +
        (row.quality || 'Ungraded') +
        (row.best ? ' · Best ' + row.best : '') +
        (row.before && row.after
          ? ' · White eval ' + row.before + ' → ' + row.after
          : '')
      mark.setAttribute('aria-label', mark.title)
      strip.append(mark)
    }
    const last = moves.at(-1)
    const badge = element('div', 'grade ' + (last?.quality || 'pending'))
    if (last) {
      badge.textContent = last.quality || last.san
      const delta = moveDelta(last)
      if (delta) badge.append(element('div', 'delta', delta))
      badge.title = strip.lastChild.title
    }
    const info = element('div', 'info')
    const details = element('div', 'details')
    details.append(identity, badge)
    info.append(details, strip)
    const clock = element('time', '')
    clock.append(
      document.createTextNode(''),
      element('span', 'confirmation', 'Last reported · Awaiting confirmation'),
    )
    const team = element('div', 'team', label)
    const recent = element('div', 'recent')
    for (const r of moves.slice(-5).reverse()) {
      const line = element('div', 'past')
      line.append(
        element('div', 'notation', r.number + (white ? '. ' : '… ') + r.san),
        element('div', r.quality || 'pending', r.quality || '—'),
      )
      recent.append(line)
    }
    const played = element(
      'div',
      'played',
      last ? last.number + (white ? '. ' : '… ') + last.san : '',
    )
    const panel = element('div', 'lastMove')
    panel.append(played, badge.cloneNode(true))

    side.setAttribute('aria-label', player.title)
    side.replaceChildren(team, info, clock, panel, recent)
  }
  tick()
}
function setMode(on) {
  document.body.classList.toggle('broadcast', on)
  $('mode').setAttribute('aria-pressed', String(on))
  $('mode').textContent = on ? 'Show controls' : 'Broadcast mode'
}
$('mode').onclick = () =>
  setMode(!document.body.classList.contains('broadcast'))
document.addEventListener('keydown', (e) => {
  if (
    document.querySelector('dialog[open]') ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    e.repeat ||
    e.target.matches('input,select,textarea')
  )
    return
  if (e.key === 'Escape') setMode(false)
  if (e.key.toLowerCase() === 'b') $('mode').click()
  if (e.key.toLowerCase() === 'f') $('flip').click()
})
const square = (i) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8))
function center(s) {
  const n = s.charCodeAt(0) - 97 + 8 * (8 - Number(s[1]))
  const i = flipped ? 63 - n : n
  return [(i % 8) * 100 + 50, Math.floor(i / 8) * 100 + 50]
}
function analysis(data) {
  suggestion = data
  renderBalance()
  const primary = !slides.length && data && arrowGeometry(data.move, center)
  const second =
    primary && data?.second && arrowGeometry(data.second.move, center, primary)
  $('arrow').setAttribute('visibility', primary ? 'visible' : 'hidden')
  $('alternative').setAttribute('visibility', second ? 'visible' : 'hidden')
  if (primary) {
    $('arrow').setAttribute('transform', primary.transform)
    $('arrow').setAttribute('d', primary.path)
  }
  if (second) {
    $('alternative').setAttribute('transform', second.transform)
    $('dots').setAttribute('d', second.shaft)
    $('secondTip').setAttribute('d', second.path)
  }
  $('second').textContent = data?.second?.move || '—'
  $('second').title = data?.second
    ? 'White eval ' + data.second.score + ' · Depth ' + data.second.depth
    : ''
  $('move').textContent = data?.move || '—'
  $('eval').textContent = data?.score || '—'
  $('depth').textContent = data?.depth || '—'
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
let slides = []
let frame
let moving

function stopSlides() {
  cancelAnimationFrame(frame)
  slides = []
  moving = null
}

function animateSlides(now) {
  while (slides.length && now >= slides[0].end) slides.shift()
  if (!slides.length) {
    moving = null
    drawSquares(board?.fen, board?.last)
    analysis(suggestion)
    return
  }
  const slide = slides[0]
  if (moving !== slide.paths) {
    // Draw the position before this move so captured pieces can fade and
    // a promoting pawn only changes its shape on arrival.
    drawSquares(slide.fen, slide.paths[0])
    moving = slide.paths
  }
  const t = Math.min(1, Math.max(0, (now - slide.start) / slide.duration))
  const progress = t * t * (3 - 2 * t)
  const at = (s) => {
    const [x, y] = center(s)
    return $('squares').children[
      Math.floor(y / 100) * 8 + Math.floor(x / 100)
    ].querySelector('svg')
  }
  const victim = at(slide.captured)
  if (victim) victim.style.opacity = Math.min(1, 2 * (1 - t))
  for (const path of slide.paths) {
    const piece = at(path)
    const [x, y] = center(path)
    const [endX, endY] = center(path.slice(2))
    // SVGs occupy 96% of their square. Percentages also work during resizing.
    piece.style.zIndex = '1'
    piece.style.transform =
      'translate(' +
      ((endX - x) * progress) / 0.96 +
      '%, ' +
      ((endY - y) * progress) / 0.96 +
      '%)'
  }
  frame = requestAnimationFrame(() => animateSlides(performance.now()))
}
function catchUp() {
  if (!slides.length) return
  stopSlides()
  draw()
}
document.addEventListener('visibilitychange', catchUp)
reducedMotion.addEventListener('change', catchUp)

function drawSquares(fen, last) {
  const pieces = (fen?.split(' ')[0] || 'rnbqkbnrpppppppp8888PPPPPPPPRNBQKBNR')
    .replaceAll('/', '')
    .replace(/\d/g, (n) => '.'.repeat(+n))
  const names = {
    p: 'pawn',
    r: 'rook',
    n: 'knight',
    k: 'king',
    q: 'queen',
    b: 'bishop',
  }
  $('squares').replaceChildren()
  for (let i = 0; i < 64; i++) {
    const n = flipped ? 63 - i : i,
      s = square(n),
      p = pieces[n]
    const el = document.createElement('piece')
    if (p !== '.') {
      el.classList.add(
        names[p.toLowerCase()],
        p === p.toUpperCase() ? 'white' : 'black',
      )
      el.append(chessPiece(names[p.toLowerCase()]))
    }
    if (((i % 8) + Math.floor(i / 8)) % 2) el.classList.add('dark')
    if (last?.includes(s)) el.classList.add('last')
    if (i % 8 === 0) el.dataset.rank = s[1]
    if (i >= 56) el.dataset.file = s[0]
    $('squares').append(el)
  }
}

function draw() {
  if (!slides.length) drawSquares(board?.fen, board?.last)
  drawPlayers()
  $('opening').textContent = board
    ? [
        board.finished
          ? board.result
          : board.turn === 'w'
            ? 'White to move'
            : 'Black to move',
        board.opening,
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  analysis(suggestion)
}
function choose(id) {
  $('game').value = id
  api.select(id)
}
function onGame(g) {
  const first = !games.size
  games.set(g.id, g)
  let option = Array.from($('game').options).find((o) => o.value === g.id)
  if (!option) {
    option = new Option('', g.id)
    $('game').add(option)
  }
  option.textContent =
    g.white + '  –  ' + g.black + (g.result === '*' ? '' : '  ' + g.result)
  if (sample) return
  if (wanted) {
    if (wanted === g.id) {
      wanted = null
      choose(g.id)
      $('note').textContent = ''
    } else $('note').textContent = 'Waiting for the linked game…'
  } else if ($('follow').checked) {
    if (g.magnus) {
      $('note').textContent = ''
      if (!board || board.id !== g.id) choose(g.id)
    } else if (first)
      $('note').textContent =
        'Waiting for Carlsen. Pick a game to follow someone else.'
  } else if (first) choose(g.id)
}
$('collapse').onclick = () => {
  const hidden = ($('settings').hidden = !$('settings').hidden)
  $('collapse').textContent = hidden ? 'Broadcast ▸' : 'Broadcast ▾'
  $('collapse').setAttribute('aria-expanded', String(!hidden))
}
function review({ rows, status }) {
  moveRows = rows
  drawPlayers()
  $('tracker').hidden = !rows.length
  $('progress').textContent = status
  const list = $('history')
  const offset = list.scrollTop
  const fragment = document.createDocumentFragment()
  for (const r of rows.slice().reverse()) {
    const row = document.createElement('div')
    row.className = 'entry'
    const played = document.createElement('div'),
      best = document.createElement('div'),
      badge = document.createElement('div')
    played.textContent = r.number + (r.color === 'w' ? '. ' : '… ') + r.san
    best.textContent = r.best ? (r.live ? '● ' : '○ ') + r.best : '—'
    badge.textContent = r.quality || '—'
    badge.className = r.quality || 'pending'
    row.title =
      (r.live ? 'Live arrow' : 'Later review') +
      ' · ' +
      (r.color === 'w' ? 'White' : 'Black') +
      (r.before && r.after ? ' · White eval ' + r.before + ' → ' + r.after : '')
    row.append(played, best, badge)
    fragment.append(row)
  }
  list.replaceChildren(fragment)
  list.scrollTop = offset
}
api.listen((data) => {
  if (data.review && board?.key === data.review.key) review(data.review)
  if (data.reset || data.invalid) {
    if (data.reset) {
      games.clear()
      $('game').replaceChildren(new Option('Select a game', ''))
      $('note').textContent = ''
    } else $('note').textContent = data.invalid
    $('tracker').hidden = true
    connected = false
    moveRows = []
    stopSlides()
    board = null
    timing = resultWait = null
    showTiming()
    analysis(null)
    draw()
  }
  if (data.status) {
    connected = !!data.connected
    $('status').textContent = data.status
    tick()
  }
  if (data.game) onGame(data.game)
  if (data.board) {
    if (board?.id !== data.board.id) $('history').scrollTop = 0
    const changed = board?.key !== data.board.key
    if (board?.id !== data.board.id || !data.board.finished) resultWait = null
    else if (
      !board.finished &&
      data.timing &&
      !data.timing.moves &&
      board.fen === data.board.fen &&
      data.board.result !== '*'
    ) {
      resultWait = Math.max(
        0,
        Math.round((data.timing.at - board.receivedAt) / 1000),
      )
    }
    timing = feedTiming(
      timing,
      board,
      data.board,
      data.timing,
      Date.now(),
      slides.length > 0,
    )
    showTiming()
    displayedUpdate = data.update
    api.displayTiming(displayedUpdate, slides.length, false)
    board = data.board
    $('game').value = board.id
    if (changed) {
      moveRows = []
      suggestion = null
      if (
        data.slides?.length &&
        !document.hidden &&
        !reducedMotion.matches &&
        $('motion').value !== 'off'
      ) {
        const now = performance.now()
        cancelAnimationFrame(frame)
        slides = queueSlides(slides, data.slides, now, $('motion').value)
        animateSlides(now)
      } else stopSlides()
    }
    draw()
  }
  if (data.engine) {
    const e = data.engine
    if (e.name || e.error) {
      $('engine').textContent = e.name || e.error
      analysis(null)
    } else if (board && e.key === board.key) analysis(e)
  }
})
function watch(id, game) {
  if (!id) return
  sample = false
  wanted = game
  if (game) $('follow').checked = false
  active = id
  api.watch(id)
}
function rounds(auto) {
  const tour = tours.find((t) => t.id === $('tour').value)
  if (!tour) return
  $('tour').title = tour.name
  const list = tour.rounds
  $('round').replaceChildren(
    ...list.map(
      (r) =>
        new Option(
          r.name + (r.ongoing ? ' · live' : r.finished ? ' · finished' : ''),
          r.id,
        ),
    ),
  )
  const best =
    list.findLast((r) => r.ongoing) ||
    list.findLast((r) => r.finished) ||
    list.findLast((r) => r.startsAt <= Date.now()) ||
    list[0]
  $('round').value = best.id
  if (auto && best.id !== active) watch(best.id)
  else if (!auto && list.some((r) => r.id === active)) $('round').value = active
}
async function refresh(auto = false) {
  if (loading) return
  loading = true
  $('refresh').disabled = true
  const before = active
  const result = await api.list()
  loading = false
  $('refresh').disabled = false
  if (before !== active || sample) return
  if (result.error || !result.length) {
    $('note').textContent =
      (result.error || 'No broadcasts found') +
      ' Paste a round link or try Refresh.'
    if (!active && !sample) $('status').textContent = 'No broadcast'
    return
  }
  const previous = $('tour').value
  tours = result
  $('tour').replaceChildren(...tours.map((t) => new Option(t.name, t.id)))
  const target =
    tours.find((t) => t.id === previous) ||
    tours.find(
      (t) =>
        /World Rapid.*Open.*Boards 1-30/i.test(t.name) &&
        t.rounds.some((r) => r.ongoing),
    ) ||
    tours.find((t) => t.id === 'wUgQa6Qd') ||
    tours.find((t) => t.rounds.some((r) => r.ongoing)) ||
    tours[0]
  $('tour').value = target.id
  if (!active && !/World Rapid.*Open.*Boards 1-30/i.test(target.name))
    $('follow').checked = false
  rounds(
    !sample &&
      (!auto ||
        !active ||
        (target.rounds.some((r) => r.id === active) && $('follow').checked)),
  )
}
$('tour').onchange = () => {
  $('link').value = ''
  rounds(true)
}
$('round').onchange = () => {
  $('link').value = ''
  watch($('round').value)
}
$('game').onchange = () => {
  if (!$('game').value) return
  $('follow').checked = false
  wanted = null
  $('note').textContent = ''
  choose($('game').value)
}
$('follow').onchange = () => {
  wanted = null
  const g = [...games.values()].find((g) => g.magnus)
  if ($('follow').checked && !g)
    $('note').textContent =
      'Carlsen is absent from this group. Showing the current board.'
  else {
    $('note').textContent = ''
    const id = $('follow').checked
      ? g.id
      : board?.id || games.keys().next().value
    if (id) choose(id)
  }
}
document.querySelector('form').onsubmit = (e) => {
  e.preventDefault()
  const input = $('link').value.trim()
  if (!input) return watch($('round').value)
  const match = input.match(
    /^(?:https:\/\/lichess\.org\/broadcast\/[^/]+\/[^/]+\/)?([\w]{8})(?:\/([\w]{8}))?\/?(?:[?#].*)?$/,
  )
  if (!match || match[1].includes('_')) {
    $('note').textContent =
      'Use a Lichess round or game URL, or an 8-character round ID.'
    return
  }
  $('tour').selectedIndex = -1
  $('tour').title = ''
  $('round').selectedIndex = -1
  watch(match[1], match[2])
}
$('flip').onclick = () => {
  stopSlides()
  flipped = !flipped
  draw()
}
$('choose').onclick = () => api.choose()
$('demo').onclick = () => {
  sample = true
  active = ''
  api.demo()
}
$('refresh').onclick = () => {
  sample = false
  active = ''
  $('link').value = ''
  refresh()
}
api.ready()
refresh(true)
setInterval(() => {
  if (
    !$('live').open &&
    !sample &&
    $('follow').checked &&
    $('tour').value &&
    !$('link').value
  )
    refresh(true)
}, 120000)
