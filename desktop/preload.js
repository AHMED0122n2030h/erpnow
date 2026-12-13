const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ERPNOW_DESKTOP', {
  getBranding: () => ipcRenderer.invoke('branding:get'),
  saveBranding: b => ipcRenderer.invoke('branding:save', b),
  exportBranding: () => ipcRenderer.invoke('branding:export'),
  importBranding: () => ipcRenderer.invoke('branding:import'),
  relaunch: () => ipcRenderer.invoke('app:relaunch'),
  info: () => ipcRenderer.invoke('app:info')
});
