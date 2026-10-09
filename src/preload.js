const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  spawn: (opts) => ipcRenderer.invoke('pty-spawn', opts),
  input: (id, data) => ipcRenderer.send('pty-input', { id, data }),
  resize: (id, cols, rows) => ipcRenderer.send('pty-resize', { id, cols, rows }),
  kill: (id) => ipcRenderer.send('pty-kill', { id }),
  onData: (cb) => ipcRenderer.on('pty-data', (e, d) => cb(d)),
  onExit: (cb) => ipcRenderer.on('pty-exit', (e, d) => cb(d)),
  clipRead: () => ipcRenderer.invoke('clip-read'),
  clipWrite: (text) => ipcRenderer.send('clip-write', text),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  contextMenu: (opts) => ipcRenderer.invoke('context-menu', opts),
  saveSettings: (s) => ipcRenderer.send('save-settings', s),
  saveSession: (s) => ipcRenderer.sendSync('save-session', s),
  setTitle: (t) => ipcRenderer.send('set-title', t),
  pickFolder: (start) => ipcRenderer.invoke('pick-folder', start),
  flash: (on) => ipcRenderer.send('flash', on),
  focusWindow: () => ipcRenderer.send('focus-window'),
  notify: (id, title, body) => ipcRenderer.send('notify', { id, title, body }),
  onNotifyClick: (cb) => ipcRenderer.on('notify-click', (e, id) => cb(id)),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
});
