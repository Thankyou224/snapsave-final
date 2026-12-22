// Preload script: runs before the web page loads, and is the only bridge between the page and Electron.
// contextBridge puts a small, safe object on the page as window.electronAPI.
// Each function sends an IPC message to main.js (ipcRenderer.invoke) and returns a Promise with the answer.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  exportCsv: (month, expenses) => ipcRenderer.invoke('file:exportCsv', month, expenses),
  notifyBudget: (title, body) => ipcRenderer.invoke('notify:budget', title, body),
  writeLog: (parts) => ipcRenderer.invoke('log:write', parts),
  readLog: () => ipcRenderer.invoke('log:read'),
});
