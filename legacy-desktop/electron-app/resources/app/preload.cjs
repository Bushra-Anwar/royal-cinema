const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cinemaAuth', {
  status: () => ipcRenderer.invoke('auth:status'),
  login: (credentials) => ipcRenderer.invoke('auth:login', credentials),
  googleLogin: () => ipcRenderer.invoke('auth:googleLogin'),
  forgotSend: (payload) => ipcRenderer.invoke('auth:forgotSend', payload),
  forgotReset: (payload) => ipcRenderer.invoke('auth:forgotReset', payload)
});
