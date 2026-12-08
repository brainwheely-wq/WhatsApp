const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexoElectron', {
  platform: `Windows (${process.platform} ${process.arch})`,
  applySettings: (settings) => ipcRenderer.invoke('nexo:apply-settings', settings),
  showNotification: (title, body) => ipcRenderer.send('nexo:notify', { title, body }),
  getMetrics: () => ipcRenderer.invoke('nexo:metrics'),
  minimizeToTray: () => ipcRenderer.send('nexo:minimize-to-tray'),
});
