const { Chess } = require('chess.js')
const { Engine } = require('./core.cjs')

// Compare from the mover's perspective. Saturate decisive advantages so
// dropping from +10 to +8 doesn't look like losing a piece in an even game.
function strength(score) {
  if (score.startsWith('M')) return score.startsWith('M-') ? 0 : 100
  return 100 / (1 + Math.exp(-Number(score) * 0.4))
}
function grade(color, before, after) {
  if (!before || !after) return null
  const loss = Math.max(
    0,
    (strength(before) - strength(after)) * (color === 'w' ? 1 : -1),
  )
  return loss < 2
    ? 'Excellent'
    : loss < 5
      ? 'Good'
      : loss < 10
        ? 'Inaccuracy'
        : loss < 20
          ? 'Mistake'
          : 'Blunder'
}
function notation(fen, move) {
  if (!move) return ''
  try {
    return new Chess(fen).move(move).san
  } catch {
    return move
  }
}

class Tracker {
  constructor(send) {
    this.send = send
    this.clear()
  }
  clear() {
    this.engine?.search(null)
    this.board = null
    this.scores = []
    this.predictions = []
    this.job = null
    this.live = null
  }
  open(file) {
    this.engine?.close()
    this.live = null
    this.job = null
    this.scores = []
    this.failed = false
    this.engine = new Engine(
      file,
      (event) => {
        if (event.error) {
          this.failed = true
          this.publish()
        }
      },
      [],
      true,
    )
    this.publish()
    this.next()
  }
  observe(info) {
    if (info.move && info.key === this.board?.key) this.live = info.move
    if (info.error) this.live = null
  }
  update(board) {
    const old = this.board
    if (old?.key === board.key) return
    if (old?.id !== board.id || old?.start !== board.start) this.clear()
    else {
      let common = 0
      while (
        common < old.moves.length &&
        old.moves[common].uci === board.moves[common]?.uci
      )
        common++
      this.scores.splice(common + 1)
      this.predictions.splice(common)
      if (
        common === old.moves.length &&
        board.moves.length > common &&
        this.live
      )
        this.predictions[common] = this.live
      if (this.job && this.job.index > common) {
        this.engine.search(null)
        this.job = null
      }
    }
    this.board = board
    this.live = null
    this.publish()
    this.next()
  }
  next() {
    const b = this.board
    if (!b?.moves.length || !this.engine || this.job || this.failed) return
    // A completed game can still be reviewed. Only infer a terminal score
    // from the actual board, never from resignation or a flag fall.
    if (b.terminal) this.scores[b.moves.length] = { score: b.terminal }
    let i = b.moves.length
    while (i >= 0 && this.scores[i]) i--
    if (i < 0) return
    const job = (this.job = { index: i })
    const command =
      'position ' +
      b.start +
      (i
        ? ' moves ' +
          b.moves
            .slice(0, i)
            .map((m) => m.uci)
            .join(' ')
        : '')
    this.engine.search({
      command,
      turn: b.moves[i]?.color || b.turn,
      complete: (result) => {
        if (this.job !== job) return
        this.job = null
        this.scores[i] = result || {}
        this.publish()
        this.next()
      },
    })
  }
  publish() {
    const b = this.board
    if (!b) return
    const rows = b.moves.map((m, i) => {
      const before = this.scores[i],
        after = this.scores[i + 1]
      const predicted = this.predictions[i] || before?.move
      const match = predicted === m.uci
      const quality = match
        ? 'Best'
        : before?.score && after?.score
          ? grade(m.color, before.score, after.score)
          : null
      if (predicted && m.cached !== predicted) {
        m.cached = predicted
        m.best = notation(m.fen, predicted)
      }
      return {
        number: m.number,
        color: m.color,
        san: m.san,
        best: predicted ? m.best : '',
        live: !!this.predictions[i],
        quality,
        before: before?.score,
        after: after?.score,
      }
    })
    this.send({
      key: b.key,
      rows,
      status: this.failed
        ? 'Review unavailable'
        : !this.engine
          ? 'Select Stockfish'
          : rows.every((r) => r.quality)
            ? 'Reviewed'
            : this.scores.filter(Boolean).length < b.moves.length + 1
              ? 'Reviewing…'
              : 'Partial review',
    })
  }
}
module.exports = { Tracker, grade }
