const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pet', {
  setIgnoreMouse: (ignore) => ipcRenderer.send('mouse-ignore', ignore),
  menu: () => ipcRenderer.send('menu'),
  onCursor: (fn) => ipcRenderer.on('cursor', (_e, p) => fn(p)),
  onGeometry: (fn) => ipcRenderer.on('geometry', (_e, g) => fn(g)),
  onSettings: (fn) => ipcRenderer.on('settings', (_e, s) => fn(s)),
  onCommand: (fn) => ipcRenderer.on('command', (_e, c) => fn(c)),
});
