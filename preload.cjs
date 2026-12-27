const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('ninthFile', {
  saveReport: (email) => ipcRenderer.invoke('save-report', email),
  displayTiming: (update, queued, waiting) =>
    ipcRenderer.send('display-timing', update, queued, waiting),
  updateInfo: () => ipcRenderer.invoke('update-info'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  releaseNotes: () => ipcRenderer.send('release-notes'),
  installUpdate: (version) => ipcRenderer.invoke('install-update', version),
  onProgress: (fn) => ipcRenderer.on('download-progress', (_, p) => fn(p)),
  ready: () => ipcRenderer.send('ready'),
  list: () => ipcRenderer.invoke('list'),
  snapshot: (id) => ipcRenderer.invoke('snapshot', id),
  cancelSnapshot: () => ipcRenderer.send('cancel-snapshot'),
  watch: (id) => ipcRenderer.send('watch', id),
  select: (id) => ipcRenderer.send('select', id),
  choose: () => ipcRenderer.send('choose'),
  demo: () => ipcRenderer.send('demo'),
  listen: (fn) => ipcRenderer.on('update', (_, data) => fn(data)),
})
