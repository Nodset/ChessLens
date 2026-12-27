const fs = require('node:fs/promises')
const path = require('node:path')

const address = 'contact@lisethsolutions.com'
function draft(version) {
  const subject = 'NinthFile ' + version + ' issue report'
  const body = [
    'What happened?',
    '',
    '',
    'What did you expect?',
    '',
    '',
    'Steps to reproduce (if known)',
    '',
    '',
    'NinthFile ' + version,
    'Please review and attach the saved diagnostic JSON file if you want to share it.',
  ].join('\r\n')
  return (
    'mailto:' +
    address +
    '?subject=' +
    encodeURIComponent(subject) +
    '&body=' +
    encodeURIComponent(body)
  )
}

function createLog(limit = 2 * 1024 * 1024) {
  let entries = [],
    bytes = 0,
    dropped = 0
  function trim(now) {
    while (
      entries.length &&
      (entries[0].at < now - 1800000 || bytes > limit || entries.length > 2000)
    ) {
      bytes -= entries.shift().size
      dropped++
    }
  }
  return {
    clear() {
      entries = []
      bytes = dropped = 0
    },
    add(type, fields = {}, at = Date.now()) {
      const data = JSON.stringify({ at, type, ...fields })
      const size = Buffer.byteLength(data) + 1
      if (size > limit) {
        dropped++
        return
      }
      entries.push({ at, data, size })
      bytes += size
      trim(at)
    },
    snapshot(version, now = Date.now()) {
      trim(now)
      return JSON.stringify({
        format: 'NinthFile-1',
        version,
        exportedAt: new Date(now).toISOString(),
        timeUnit: 'Unix milliseconds',
        dropped,
        events: entries.map((e) => JSON.parse(e.data)),
      })
    },
  }
}

function registerReports({ app, ipcMain, shell, win, dialog, log }) {
  let busy = false
  ipcMain.handle('save-report', async (event, email) => {
    if (event.sender !== win.webContents || busy) return
    busy = true
    try {
      const version = app.getVersion()
      const snapshot = log.snapshot(version)
      const name =
        'NinthFile-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'
      const pick = await dialog.showSaveDialog(win, {
        title: 'Save diagnostic log',
        defaultPath: path.join(app.getPath('downloads'), name),
        filters: [{ name: 'Diagnostic log', extensions: ['json'] }],
      })
      if (pick.canceled || !pick.filePath) return
      await fs.writeFile(pick.filePath, snapshot, { mode: 0o600 })
      const saved = 'Saved ' + path.basename(pick.filePath) + '. '
      if (!email) return saved
      try {
        shell.showItemInFolder(pick.filePath)
        await shell.openExternal(draft(version))
        return (
          saved +
          'Attach it manually. If no draft opens, email ' +
          address +
          '.'
        )
      } catch {
        return saved + 'Email it manually to ' + address + '.'
      }
    } catch {
      return 'Could not save the log. Try another folder.'
    } finally {
      busy = false
    }
  })
}
module.exports = { createLog, draft, registerReports }
