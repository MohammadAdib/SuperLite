// Bridge between the page and the desktop app, as `window.desktop`. Described in src/disk.ts.
'use strict'

const { contextBridge, ipcRenderer, webUtils } = require('electron')
const ask = (name) => (...args) => ipcRenderer.invoke(`desktop:${name}`, ...args)
const tell = (name) => (...args) => ipcRenderer.send(`desktop:${name}`, ...args)

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  pathFor: (file) => webUtils.getPathForFile(file),
  pick: ask('pick'),
  stat: ask('stat'),
  read: ask('read'),
  write: ask('write'),
  list: ask('list'),
  reveal: tell('reveal'),
  newWindow: () => ipcRenderer.send('desktop:new-window'),
  look: tell('look'),
  ready: () => ipcRenderer.invoke('desktop:ready'),
  onOpen: (cb) => void ipcRenderer.on('desktop:open', (_e, paths) => cb(paths)),
  onClosing: (cb) => void ipcRenderer.on('desktop:closing', () => void Promise.resolve(cb()).catch(() => {}).then(() => ipcRenderer.send('desktop:closed'))),
  onUpdate: (cb) => {
    ipcRenderer.on('desktop:update', (_e, news) => cb(news))
    ipcRenderer.send('desktop:want-updates')
  },
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-for-updates').then((r) => r.ok ?? 'failed'),
  restartToUpdate: () => ipcRenderer.send('desktop:restart-to-update'),
})
