const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cinemaAuth', {
  status: () => ipcRenderer.invoke('auth:status'),
  login: (credentials) => ipcRenderer.invoke('auth:login', credentials),
  googleLogin: () => ipcRenderer.invoke('auth:googleLogin'),
  forgotSend: (payload) => ipcRenderer.invoke('auth:forgotSend', payload),
  forgotReset: (payload) => ipcRenderer.invoke('auth:forgotReset', payload)
});

contextBridge.exposeInMainWorld('cinemaUpdater', {
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  getStatus: () => ipcRenderer.invoke('updater:status'),
  getChannel: () => ipcRenderer.invoke('updater:getChannel'),
  setChannel: (channel) => ipcRenderer.invoke('updater:setChannel', channel),
  setBusyState: (reason, active) => ipcRenderer.invoke('updater:setBusyState', { reason, active }),
  getRollbackInfo: () => ipcRenderer.invoke('updater:rollbackInfo'),
  onStatusChange: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('updater:status', listener);
    return () => ipcRenderer.removeListener('updater:status', listener);
  }
});
