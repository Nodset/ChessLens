// Browse snapshots independently of the round streaming to the board.
{
  const dialog = $('live'),
    results = $('liveResults'),
    search = $('searchLive')
  let generation = 0
  const normalize = (value) =>
    value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  function element(tag, text, style) {
    const node = document.createElement(tag)
    node.textContent = text
    node.className = style
    return node
  }

  function openGame(list, tour, round, id) {
    dialog.close()
    tours = list
    $('tour').replaceChildren(...list.map((t) => new Option(t.name, t.id)))
    $('tour').value = tour.id
    $('link').value = ''
    $('note').textContent = ''
    $('follow').checked = false
    if (active === round.id && games.has(id)) {
      wanted = null
      choose(id)
    } else watch(round.id, id)
    rounds(false)
  }

  function gameRow(g, select) {
    const row = element('button', '', 'liveGame')
    for (const [side, name, rating] of [
      ['White', g.white, g.wr],
      ['Black', g.black, g.br],
    ]) {
      const player = element('div', '', side)
      player.append(
        element('b', name, 'name'),
        element('small', rating || '', 'rating'),
      )
      row.append(player)
    }
    const detail = [g.number && 'Board ' + g.number, g.opening]
      .filter(Boolean)
      .join(' · ')
    row.append(
      element('small', detail, 'detail'),
      element('span', 'Watch →', 'action'),
    )
    row.title = g.white + ' – ' + g.black + ' · ' + detail
    row.onclick = select
    return row
  }

  async function browse() {
    const run = ++generation
    results.replaceChildren()
    $('reloadLive').disabled = true
    const groups = []
    let progress = 'Finding live rounds…',
      failed = 0
    function filter() {
      const words = normalize(search.value).trim().split(/\s+/)
      let count = 0
      for (const { section, rows } of groups) {
        let visible = 0
        for (const { node, key } of rows) {
          node.hidden = !words.every((w) => key.includes(w))
          if (!node.hidden) visible++
        }
        section.hidden = !visible
        count += visible
      }
      const label = count
        ? count + ' live game' + (count === 1 ? '' : 's')
        : groups.length
          ? 'No matches'
          : progress
            ? ''
            : failed
              ? 'No games loaded'
              : 'No games in progress right now'
      $('liveCount').textContent = [
        label,
        progress,
        failed &&
          failed + ' round' + (failed === 1 ? '' : 's') + ' unavailable',
      ]
        .filter(Boolean)
        .join(' · ')
    }
    search.oninput = filter
    filter()
    try {
      const list = await api.list()
      if (run !== generation) return
      if (list.error) throw Error(list.error)
      const queue = list.flatMap((tour) =>
        tour.rounds
          .filter((r) => r.ongoing && !r.finished)
          .map((round) => ({ tour, round })),
      )
      for (const [i, { tour, round }] of queue.entries()) {
        progress = 'Checking round ' + (i + 1) + ' of ' + queue.length + '…'
        filter()
        const snapshot = await api.snapshot(round.id)
        if (run !== generation) return
        if (snapshot.limited) throw Error(snapshot.error)
        if (snapshot.error) {
          failed++
          continue
        }
        if (!snapshot.length) continue
        const title = tour.name + ' · ' + round.name
        const section = document.createElement('section')
        section.append(element('h3', title, 'event'))
        const rows = snapshot.map((g) => {
          const node = gameRow(g, () => openGame(list, tour, round, g.id))
          section.append(node)
          return {
            node,
            key: normalize([title, g.white, g.black, g.opening].join(' ')),
          }
        })
        groups.push({ section, rows })
        results.append(section)
      }
      progress = ''
    } catch (e) {
      progress = 'Could not finish loading. ' + e.message
    } finally {
      if (run === generation) {
        filter()
        $('reloadLive').disabled = false
      }
    }
  }

  $('browse').onclick = () => {
    search.value = ''
    dialog.showModal()
    browse()
  }
  $('reloadLive').onclick = browse
  $('closeLive').onclick = () => dialog.close()
  dialog.onclose = () => {
    generation++
    api.cancelSnapshot()
    results.replaceChildren()
    search.oninput = null
  }
}
