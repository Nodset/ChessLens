const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('ninthFile', {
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
