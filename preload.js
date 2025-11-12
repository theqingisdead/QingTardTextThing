
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fonts', {
  list: () => ipcRenderer.invoke('fonts:list'),
  read: (p) => ipcRenderer.invoke('fonts:read', p),
  openDialog: () => ipcRenderer.invoke('fonts:openDialog'),
});

