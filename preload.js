const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Window controls
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close:    () => ipcRenderer.invoke('window:close'),

  // Config
  getConfig: () => ipcRenderer.invoke('config:getPublic'),

  // Telegram
  tgInit:         ()               => ipcRenderer.invoke('tg:init'),
  tgSendPhone:    (phone)          => ipcRenderer.invoke('tg:sendPhone', phone),
  tgSendCode:     (code)           => ipcRenderer.invoke('tg:sendCode', code),
  tgSendPassword: (password)       => ipcRenderer.invoke('tg:sendPassword', password),
  tgGetDialogs:   (offset)         => ipcRenderer.invoke('tg:getDialogs', offset),
  tgGetMessages:  (entityId, limit, offsetId)=> ipcRenderer.invoke('tg:getMessages', { entityId, limit, offsetId }),
  tgGetComments:  (entityId, messageId, limit, offsetId)=> ipcRenderer.invoke('tg:getComments', { entityId, messageId, limit, offsetId }),
  tgDownloadMedia:(messageId, entityId) => ipcRenderer.invoke('tg:downloadMedia', { messageId, entityId }),

  // Shell
  openFile: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
});
