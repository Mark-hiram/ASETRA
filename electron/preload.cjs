'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('asetraNative', {
  isElectron: true,
  platform: process.platform,
  startGoogleSignIn: () => ipcRenderer.invoke('asetra:auth:start-google'),
  consumePendingAuthCallback: () => ipcRenderer.invoke('asetra:auth:consume-pending'),
  onAuthCallback: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const listener = (_event, payload) => {
      callback(payload);
    };
    ipcRenderer.on('asetra:auth:callback', listener);
    return () => {
      ipcRenderer.removeListener('asetra:auth:callback', listener);
    };
  },
  openExternal: (url) => ipcRenderer.invoke('asetra:open-external', url),
  retryConnection: () => ipcRenderer.invoke('asetra:retry-connection'),
  getWrapperInfo: () => ipcRenderer.invoke('asetra:wrapper-info'),
});
