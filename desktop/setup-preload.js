const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('setupAPI', {
  createAdmin: (payload) => ipcRenderer.invoke('setup:create-admin', payload),
});
