const fs = require('node:fs')
const path = require('node:path')

const appId = 'LisethSolutions.NinthFile'
const icon = path.join(__dirname, 'assets', 'ninthfile.ico')

function createShortcut(shell, desktop) {
  const link = path.join(desktop, 'NinthFile.lnk')
  const exists = fs.existsSync(link)
  if (exists) {
    // Leave shortcuts to other programs and other installations alone.
    const old = shell.readShortcutLink(link)
    const samePath = (a, b) =>
      path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    if (
      !samePath(old.target, process.execPath) ||
      !old.cwd ||
      !samePath(old.cwd, __dirname) ||
      old.args !== '.'
    ) {
      throw Error(
        'A different NinthFile shortcut already exists. Rename it before trying again.',
      )
    }
  }
  if (
    !shell.writeShortcutLink(link, exists ? 'update' : 'create', {
      target: process.execPath,
      cwd: __dirname,
      args: '.',
      description: 'NinthFile - live chess viewer',
      icon,
      iconIndex: 0,
      appUserModelId: appId,
    })
  )
    throw Error('Windows could not save the NinthFile desktop shortcut.')
}

module.exports = { appId, icon, createShortcut }
