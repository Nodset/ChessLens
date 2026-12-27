const { Chess } = require('chess.js')
const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')

// Lichess streams complete games separated by blank lines, not HTTP chunks.
async function* records(chunks) {
  let buffer = '',
    header = ''
  for await (const chunk of chunks) {
    buffer += chunk
    const blocks = buffer.split(/\r?\n[ \t]*\r?\n/)
    buffer = blocks.pop()
    for (const block of blocks) {
      if (!block.trim()) continue
      if (block.trimStart().startsWith('[')) {
        if (!block.includes('"]')) throw Error('Invalid PGN')
        header = block.trim()
      } else if (header) {
        yield header + '\n\n' + block.trim()
        header = ''
      }
    }
    if (buffer.length > 2000000) throw Error('Unexpected stream format')
  }
  if (header && buffer.trim()) yield header + '\n\n' + buffer.trim()
}

function headers(pgn) {
  return Object.fromEntries(
    [...pgn.matchAll(/^\[(\w+) "(.*)"\]$/gm)].map((m) => [m[1], m[2]]),
  )
}

function summary(pgn) {
  const h = headers(pgn)
  return {
    id: h.GameURL?.split('/').pop() || [h.Round, h.White, h.Black].join('|'),
    white: h.White,
    black: h.Black,
    result: h.Result,
    round: h.Round,
    magnus:
      [h.WhiteFideId, h.BlackFideId].includes('1503014') ||
      /Carlsen, Magnus/i.test(h.White + ' ' + h.Black),
  }
}

function position(pgn) {
  const game = new Chess()
  game.loadPgn(pgn.replace(/}\s*{/g, ' '))
  const h = game.getHeaders()
  if (h.Variant && !/^(standard|chess)$/i.test(h.Variant))
    throw Error('Only standard chess is supported')
  const history = game.history({ verbose: true })
  const clocks = {}
  for (const { fen, comment } of game.getComments()) {
    const time = comment.match(/\[%clk ([\d:.]+)\]/)?.[1]
    if (time)
      clocks[fen.split(' ')[1] === 'w' ? 'b' : 'w'] = time.replace(/^0:/, '')
  }
  if (
    history.length === 1 &&
    clocks.w &&
    /^\d+\+\d+$/.test(h.TimeControl || '') &&
    !h.FEN
  ) {
    const base = Number(h.TimeControl.split('+')[0])
    if (base) clocks.b = '0:' + base
  }
  const last = history.at(-1)
  const moves = history.map((m) => m.lan).join(' ')
  const start = h.FEN ? 'fen ' + new Chess(h.FEN).fen() : 'startpos'
  return {
    fen: game.fen(),
    turn: game.turn(),
    clocks,
    last: last?.lan,
    white: h.White,
    black: h.Black,
    wr: h.WhiteElo,
    br: h.BlackElo,
    opening: h.Opening,
    result: h.Result,
    ply: history.length,
    start,
    moves: history.map((m) => ({
      uci: m.lan,
      enPassant: m.isEnPassant(),
      san: m.san,
      fen: m.before,
      color: m.color,
      number: m.before.split(' ')[5],
    })),
    terminal: game.isCheckmate()
      ? game.turn() === 'w'
        ? 'M-1'
        : 'M1'
      : game.isDraw()
        ? '0.00'
        : null,
    finished: game.isGameOver() || ['1-0', '0-1', '1/2-1/2'].includes(h.Result),
    command: 'position ' + start + (moves ? ' moves ' + moves : ''),
  }
}

class Engine {
  constructor(file, send, args = [], review = false) {
    this.review = review
    const child = (this.child = spawn(file, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    }))
    this.send = send
    const fail = (message) => {
      if (this.closed) return
      this.close()
      send({ error: message })
    }
    child.on('error', (e) => fail(e.message))
    child.stdin.on('error', () => fail('Engine disconnected'))
    child.on('exit', () => fail('Engine exited. Check your Stockfish build.'))
    createInterface({ input: child.stdout }).on('line', (line) =>
      this.line(line),
    )
    this.timer = setTimeout(
      () => fail('No UCI response. Select a Stockfish executable.'),
      15000,
    )
    this.write('uci')
  }
  write(s) {
    if (!this.closed) this.child.stdin.write(s + '\n')
  }
  line(line) {
    if (this.closed) return
    if (line.startsWith('id name ')) this.name = line.slice(8)
    if (line === 'uciok')
      this.write(
        this.review
          ? 'setoption name Threads value 1\nsetoption name Hash value 32\nisready'
          : 'setoption name Threads value 2\nsetoption name Hash value 128\nsetoption name MultiPV value 2\nisready',
      )
    if (line === 'readyok') {
      clearTimeout(this.timer)
      this.ready = true
      this.send({ name: this.name || 'Stockfish' })
      this.start()
    }
    if (line.startsWith('bestmove ')) {
      const done = this.current
      this.current = null
      if (!this.stopping) done?.complete?.(done.result)
      this.start()
      return
    }
    if (!this.current || this.stopping || !line.startsWith('info ')) return
    const move = line.match(/ pv ([a-h][1-8][a-h][1-8][qrbn]?)\b/)?.[1]
    const score = line.match(/ score (cp|mate) (-?\d+)/)
    if (!move || !score) return
    const value = Number(score[2]) * (this.current.turn === 'w' ? 1 : -1)
    const info = {
      key: this.current.key,
      move,
      depth: line.match(/ depth (\d+)/)?.[1],
      score:
        score[1] === 'mate'
          ? 'M' + value
          : (value > 0 ? '+' : '') + (value / 100).toFixed(2),
    }
    // A second PV is an alternative for the same side, never the opponent's reply.
    const rank = Number(line.match(/ multipv (\d+)/)?.[1] || 1)
    if (rank !== 1) {
      const first = this.primary
      if (
        rank === 2 &&
        !this.review &&
        first &&
        first.depth === info.depth &&
        first.move !== move &&
        !/upperbound|lowerbound/.test(line)
      ) {
        this.secondary = info
        this.send({ ...first, second: info })
      }
      return
    }
    if (this.current.complete) {
      if (!/upperbound|lowerbound/.test(line)) this.current.result = info
    } else {
      this.primary = info
      // Publish PV1 immediately while PV2 catches up for this position.
      if (this.secondary?.move === move) this.secondary = null
      this.send(this.secondary ? { ...info, second: this.secondary } : info)
    }
  }
  // Acknowledge stop with bestmove before accepting another search's PV.
  search(next) {
    this.pending = next
    if (this.current && !this.stopping) {
      this.stopping = true
      this.write('stop')
    } else this.start()
  }
  start() {
    if (!this.ready || this.current || !this.pending || this.closed) return
    this.primary = null
    this.secondary = null
    this.current = this.pending
    this.pending = null
    this.stopping = false
    this.write(
      this.current.command +
        (this.review ? '\ngo depth 13 movetime 500' : '\ngo infinite'),
    )
  }
  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.child.kill()
  }
}
module.exports = { records, summary, position, Engine }

// Clock and analysis corrections may resend the same position. Only a change
// in the main line or clock readings establishes a new countdown anchor.
function timedGame(pgn, previous, now) {
  const body = pgn
    .split(/\r?\n\r?\n/)
    .slice(1)
    .join(' ')
  const moves = body.replace(/\{[^}]*\}/g, '').replace(/[!?\s]/g, '')
  const clocks = [...body.matchAll(/\[%clk ([\d:.]+)\]/g)]
    .slice(-2)
    .map((m) => m[1])
  const signature = JSON.stringify([moves, clocks])
  return {
    pgn,
    signature,
    receivedAt: previous?.signature === signature ? previous.receivedAt : now,
  }
}
module.exports.timedGame = timedGame

// A live round can contain finished games and pairings with no moves yet.
async function liveGames(text) {
  const games = []
  for await (const pgn of records([text])) {
    const h = headers(pgn)
    if (
      h.Result !== '*' ||
      !h.White ||
      !h.Black ||
      (h.Variant && !/^(standard|chess)$/i.test(h.Variant))
    )
      continue
    const moves = pgn
      .split('\n\n')[1]
      .replace(/\{[^}]*\}/g, '')
      .trim()
    if (
      !/\d+\.+\s*(?:[KQRBN]?[a-h1-8]?x?[a-h][1-8]|O-O)/.test(moves) ||
      /(?:1-0|0-1|1\/2-1\/2)$/.test(moves)
    )
      continue
    games.push({
      ...summary(pgn),
      wr: h.WhiteElo,
      br: h.BlackElo,
      opening: h.Opening,
      number: h.Board,
    })
  }
  return games
}
module.exports.liveGames = liveGames

// The broadcast sends complete games. Only animate a continuation of the
// current line, never an initial load, game change, takeback or correction.
function newSlides(previous, next) {
  if (
    !previous ||
    previous.id !== next.id ||
    previous.start !== next.start ||
    previous.ply >= next.ply ||
    previous.moves.some((m, i) => m.uci !== next.moves[i].uci)
  )
    return []
  return next.moves.slice(Math.max(previous.ply, next.ply - 5)).map((m) => {
    const paths = [m.uci.slice(0, 4)]
    const rank = m.uci[1]
    if (m.san.startsWith('O-O')) {
      paths.push(
        m.uci[2] === 'g' ? 'h' + rank + 'f' + rank : 'a' + rank + 'd' + rank,
      )
    }
    const captured = m.enPassant ? m.uci[2] + rank : m.uci.slice(2, 4)
    return { fen: m.fen, paths, captured }
  })
}
module.exports.newSlides = newSlides
