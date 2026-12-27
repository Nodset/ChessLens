// Scores from both engines are already in White's perspective.
function advantage(score, result) {
  if (result === '1-0') return [100, 'White wins  1–0', '']
  if (result === '0-1') return [0, '', 'Black wins  0–1']
  if (result === '1/2-1/2') return [50, 'White  ½', '½  Black']
  if (!score) return [50, 'White  —', '—  Black']
  const mate = score.startsWith('M')
  const value = Number(mate ? score.slice(1) : score)
  if (!value) return [50, 'White  0.00', '0.00  Black']
  const size = mate ? 48 : Math.min(46, 50 * Math.tanh(Math.abs(value) / 5))
  const text = mate ? 'M' + Math.abs(value) : score.replace('-', '−')
  const loser = size > 32 ? '' : value > 0 ? 'Black' : 'White'
  return value > 0
    ? [50 + size, 'White  ' + text, loser]
    : [50 - size, loser, text + '  Black']
}

function moveDelta(row) {
  if (!row.before || !row.after || row.quality === 'Best') return ''
  const change =
    (Number(row.after) - Number(row.before)) * (row.color === 'w' ? 1 : -1)
  if (!Number.isFinite(change) || Math.abs(change) < 0.005) return ''
  return (change > 0 ? '+' : '−') + Math.abs(change).toFixed(2)
}
function recentMoves(rows, color) {
  return rows.filter((row) => row.color === color).slice(-24)
}
if (typeof module !== 'undefined')
  module.exports = { advantage, moveDelta, recentMoves }

// Anchor to a received position, not to timer callbacks or player-card redraws.
function clockText(value, elapsedMs = 0) {
  if (!value) return '–:––'
  const seconds = value.split(':').reduce((n, part) => 60 * n + Number(part), 0)
  if (!Number.isFinite(seconds)) return '–:––'
  const left = Math.ceil(Math.max(0, seconds - Math.max(0, elapsedMs) / 1000))
  const pair = (n) => String(n).padStart(2, '0')
  const hours = Math.floor(left / 3600)
  return (
    (hours ? hours + ':' : '') +
    pair(Math.floor(left / 60) % 60) +
    ':' +
    pair(left % 60)
  )
}
function clockState(board, color, connected, now) {
  const running = !!(
    connected &&
    board?.ply &&
    !board.finished &&
    board.turn === color &&
    board.clocks[color]
  )
  return {
    running,
    text: clockText(board?.clocks[color], running ? now - board.receivedAt : 0),
  }
}
if (typeof module !== 'undefined')
  Object.assign(module.exports, { clockText, clockState })

// Draw in local coordinates along +X, then rotate. The filled tip cannot
// be covered by the shaft's end cap, even for a one-square move.
function arrowGeometry(move, center, primary) {
  const [x, y] = center(move),
    [u, v] = center(move.slice(2))
  const dx = u - x,
    dy = v - y,
    length = Math.hypot(dx, dy)
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI
  // Parallel moves along one file, rank or diagonal need separate lanes.
  const overlap =
    primary &&
    dx * primary.dy === dy * primary.dx &&
    (x - primary.x) * dy === (y - primary.y) * dx
  const offset = overlap ? 27 : 0
  const transform =
    'translate(' +
    x +
    ' ' +
    y +
    ') rotate(' +
    angle +
    ') translate(0 ' +
    offset +
    ')'
  const base = length - (primary ? 32 : 43)
  const path = primary
    ? 'M' + base + ' -17 L' + length + ' 0 L' + base + ' 17 Z'
    : 'M0 -8 L' +
      base +
      ' -8 V-24 L' +
      length +
      ' 0 L' +
      base +
      ' 24 V8 H0 A8 8 0 0 1 0 -8 Z'
  return { x, y, dx, dy, transform, path, shaft: 'M0 0 H' + (base - 3) }
}
if (typeof module !== 'undefined') module.exports.arrowGeometry = arrowGeometry

// Shorten both the glide and the pause when a broadcast batches moves.
function queueSlides(queue, incoming, now, speed = 'normal') {
  const [glide, pause, budget] =
    speed === 'slow'
      ? [400, 140, 1300]
      : speed === 'fast'
        ? [150, 40, 480]
        : [260, 90, 850]
  const steps = [...queue, ...incoming].slice(-5)
  const scale = Math.min(
    1,
    budget / (glide * steps.length + pause * (steps.length - 1)),
  )
  const duration = glide * scale
  let start = now
  return steps.map((step, i) => {
    if (i === 0 && step === queue[0]) {
      const progress = Math.max(
        0,
        Math.min(1, (now - step.start) / step.duration),
      )
      start -= progress * duration
    }
    const end = start + duration + (i === steps.length - 1 ? 0 : pause * scale)
    const slide = { ...step, start, duration, end }
    start = end
    return slide
  })
}
if (typeof module !== 'undefined') module.exports.queueSlides = queueSlides

// Count only continuations seen while watching this game. A read is one
// decoded stream chunk and can contain several complete PGN records.
function feedTiming(stats, previous, next, event, now, playing) {
  if (!previous || previous.id !== next.id) return null
  if (!event || !event.moves) return stats
  const sameRead = stats?.read === event.read
  const delay = Math.max(0, now - event.at)
  return {
    read: event.read,
    updates: (stats?.updates || 0) + 1,
    multi: (stats?.multi || 0) + Number(event.moves > 1),
    largest: Math.max(stats?.largest || 0, event.moves),
    grouped: (stats?.grouped || 0) + Number(sameRead),
    overlap: (stats?.overlap || 0) + Number(playing),
    delay,
    peak: Math.max(stats?.peak || 0, delay),
  }
}
if (typeof module !== 'undefined') module.exports.feedTiming = feedTiming

function displayClock(board, color, connected, now) {
  const { running, text } = clockState(board, color, connected, now)
  const waiting = running && text === '00:00'
  return {
    running,
    waiting,
    text: waiting ? clockText(board.clocks[color]) : text,
  }
}
if (typeof module !== 'undefined') module.exports.displayClock = displayClock

function playerRating(value) {
  const rating = String(value ?? '').trim()
  return /^[1-9]\d{0,3}$/.test(rating) ? rating : ''
}
if (typeof module !== 'undefined') module.exports.playerRating = playerRating
