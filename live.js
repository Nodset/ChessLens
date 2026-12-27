// Browse snapshots independently of the round streaming to the board.
;(() => {
  const dialog = $('live'),
    results = $('liveResults'),
    search = $('searchLive')
  let generation = 0,
    searchTimer,
    nextRead = 0,
    resume
  const cache = new Map()

  // This gate only affects discovery. Keep the active board stream independent.
  async function ready(run) {
    while (run === generation) {
      const delay = nextRead - performance.now()
      if (delay <= 0) {
        nextRead = performance.now() + 1000
        return true
      }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, delay)
        resume = () => {
          clearTimeout(timer)
          resolve()
        }
      })
      resume = null
    }
    return false
  }
  const normalize = (value) =>
    value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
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
    const row = element('button', 'liveGame')
    for (const [side, name, rating] of [
      ['White', g.white, g.wr],
      ['Black', g.black, g.br],
    ]) {
      const player = element('div', side)
      player.append(
        element('b', 'name', name),
        element('small', 'rating', rating || ''),
      )
      row.append(player)
    }
    const detail = [g.number && 'Board ' + g.number, g.opening]
      .filter(Boolean)
      .join(' · ')
    row.append(
      element('small', 'detail', detail),
      element('span', 'action', 'Watch →'),
    )
    row.title = g.white + ' – ' + g.black + ' · ' + detail
    row.onclick = select
    return row
  }

  async function browse(refresh = false) {
    clearTimeout(searchTimer)
    if (refresh) cache.clear()
    for (const [id, entry] of cache) {
      if (entry.until <= performance.now()) cache.delete(id)
    }
    let words = normalize(search.value).trim().split(/\s+/)
    const run = ++generation
    results.replaceChildren()
    $('reloadLive').disabled = true
    const groups = []
    let progress = 'Finding live rounds…',
      failed = 0
    function filter() {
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
    search.oninput = () => {
      clearTimeout(searchTimer)
      const delay = search.value ? 750 : 0
      if (!delay) {
        words = ['']
        filter()
        return
      }
      nextRead = Math.max(nextRead, performance.now() + delay)
      searchTimer = setTimeout(() => {
        words = normalize(search.value).trim().split(/\s+/)
        filter()
      }, delay)
    }
    filter()
    try {
      if (!(await ready(run)) || run !== generation) return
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
        const cached = cache.get(round.id)
        let snapshot
        if (cached && cached.until > performance.now()) {
          snapshot = cached.games
        } else {
          if (!(await ready(run)) || run !== generation) return
          snapshot = await api.snapshot(round.id)
          if (run !== generation) return
          if (Array.isArray(snapshot)) {
            cache.set(round.id, {
              games: snapshot,
              until: performance.now() + 60000,
            })
          }
        }
        if (snapshot.limited) throw Error(snapshot.error)
        if (snapshot.error) {
          failed++
          continue
        }
        if (!snapshot.length) continue
        const title = tour.name + ' · ' + round.name
        const section = document.createElement('section')
        section.append(element('h3', 'event', title))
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
  $('reloadLive').onclick = () => browse(true)
  $('closeLive').onclick = () => dialog.close()
  dialog.onclose = () => {
    generation++
    clearTimeout(searchTimer)
    resume?.()
    api.cancelSnapshot()
    results.replaceChildren()
    search.oninput = null
  }
})()
