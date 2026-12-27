;(() => {
  const prefs = $('prefs'),
    motion = $('motion'),
    header = $('preferences')
  const check = $('checkUpdate'),
    auto = $('autoCheck'),
    install = $('install')
  const status = $('updateStatus'),
    progress = $('download')
  let info,
    version,
    busy = false
  const report = $('reportIssue'),
    save = $('saveLog')
  async function exportLog(email) {
    report.disabled = save.disabled = true
    try {
      $('reportStatus').textContent = (await api.saveReport(email)) || ''
    } catch {
      $('reportStatus').textContent = 'Cannot export the log. Please try again.'
    } finally {
      report.disabled = save.disabled = false
    }
  }
  report.onclick = () => exportLog(true)
  save.onclick = () => exportLog(false)
  const saved = localStorage.getItem('motion')
  if (['fast', 'normal', 'slow', 'off'].includes(saved)) motion.value = saved
  function describe() {
    $('motionNote').textContent = reducedMotion.matches
      ? 'Windows reduced motion is on. Moves appear instantly.'
      : motion.value === 'off'
        ? 'Moves appear instantly.'
        : 'Quick exchanges speed up automatically to stay close to live play.'
  }
  motion.onchange = () => {
    localStorage.setItem('motion', motion.value)
    catchUp()
    describe()
  }
  reducedMotion.addEventListener('change', describe)
  describe()
  header.onclick = () => prefs.showModal()
  $('closePrefs').onclick = () => prefs.close()
  $('notes').onclick = () => api.releaseNotes()
  auto.checked = localStorage.getItem('autoCheck') !== 'off'
  auto.onchange = () =>
    localStorage.setItem('autoCheck', auto.checked ? 'on' : 'off')
  $('later').onclick = () => {
    localStorage.setItem('remind:' + version, String(Date.now() + 24 * 3600000))
    header.classList.remove('primary')
    header.textContent = 'Settings'
    prefs.close()
  }
  function showOffer() {
    const available = Boolean(version)
    header.classList.toggle('primary', available)
    header.textContent = available ? 'Update ' + version : 'Settings'
    install.hidden = !available || !info.installed
    $('later').hidden = !available
    status.textContent = available
      ? 'NinthFile ' +
        version +
        ' is available. ' +
        (info.installed
          ? 'Update now downloads and verifies the installer, then restarts NinthFile.'
          : 'Open the release notes to get the Windows installer.')
      : 'You have the latest version.'
  }
  async function refresh(manual) {
    if (!info || busy) return
    check.disabled = install.disabled = true
    status.textContent = 'Checking GitHub…'
    try {
      const result = await api.checkUpdate()
      if (result.error || result.busy) {
        status.textContent = result.error || 'Already checking.'
        return
      }
      version = result.version
      if (
        !manual &&
        version &&
        Number(localStorage.getItem('remind:' + version)) > Date.now()
      ) {
        status.textContent = 'Reminder postponed.'
        return
      }
      showOffer()
    } finally {
      check.disabled = install.disabled = false
    }
  }
  check.onclick = () => refresh(true)
  api.onProgress((p) => {
    progress.value = p
    status.textContent =
      p === 100 ? 'Verifying installer…' : 'Downloading update · ' + p + '%'
    header.textContent = p === 100 ? 'Verifying…' : p + '%'
  })
  install.onclick = async () => {
    if (!version || busy) return
    busy = true
    check.disabled = install.disabled = $('later').disabled = true
    status.textContent = 'Checking the release signature…'
    progress.value = 0
    progress.hidden = false
    const error = await api
      .installUpdate(version)
      .catch(() => 'Could not start the installer.')
    if (error) {
      busy = false
      progress.hidden = true
      check.disabled = install.disabled = $('later').disabled = false
      header.textContent = 'Update ' + version
      status.textContent = error
    }
  }
  api.updateInfo().then((data) => {
    info = data
    $('version').textContent = 'NinthFile ' + info.version
    if (auto.checked) refresh(false)
  })
})()
