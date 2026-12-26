const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('lens', {
  ready: () => ipcRenderer.send('ready'),
  list: () => ipcRenderer.invoke('list'),
  watch: (id) => ipcRenderer.send('watch', id),
  select: (id) => ipcRenderer.send('select', id),
  choose: () => ipcRenderer.send('choose'),
  demo: () => ipcRenderer.send('demo'),
  listen: (fn) => ipcRenderer.on('update', (_, data) => fn(data)),
})
