const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');

const { config, getPublicConfig } = require('./config');
const { initClient, loginWithPhone, loginWithCode, loginWithPassword, getDialogs, getMessages, getComments, downloadMedia } = require('./telegram/client');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: config.app.window.width,
    height: config.app.window.height,
    minWidth: config.app.window.minWidth,
    minHeight: config.app.window.minHeight,
    backgroundColor: config.app.backgroundColor,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    titleBarStyle: 'hidden',
    frame: false,
    title: config.app.title,
  });

  mainWindow.loadFile('renderer/index.html');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ── IPC Handlers ─────────────────────────────────────────────────────────────

ipcMain.handle('window:minimize', () => mainWindow.minimize());
ipcMain.handle('window:maximize', () => {
  mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
});
ipcMain.handle('window:close', () => mainWindow.close());

ipcMain.handle('config:getPublic', async () => {
  return { ok: true, config: getPublicConfig() };
});

ipcMain.handle('tg:init', async () => {
  try {
    await initClient(config.telegram.apiId, config.telegram.apiHash);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('tg:sendPhone', async (_, phone) => {
  try {
    const result = await loginWithPhone(phone);
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('tg:sendCode', async (_, code) => {
  try {
    await loginWithCode(code);
    return { ok: true };
  } catch (e) {
    // Needs 2FA password
    if (e.message.includes('SESSION_PASSWORD_NEEDED')) {
      return { ok: true, needs2FA: true };
    }
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('tg:sendPassword', async (_, password) => {
  try {
    await loginWithPassword(password);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('tg:getDialogs', async (_, offset = 0) => {
  try {
    const dialogs = await getDialogs(offset);
    return { ok: true, dialogs };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('tg:getMessages', async (_, { entityId, limit, offsetId }) => {
  try {
    const messages = await getMessages(entityId, limit, offsetId || 0);
    return { ok: true, messages };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('tg:getComments', async (_, { entityId, messageId, limit, offsetId }) => {
  try {
    const messages = await getComments(entityId, messageId, limit, offsetId || 0);
    return { ok: true, messages };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('tg:downloadMedia', async (_, { messageId, entityId }) => {
  try {
    const filePath = await downloadMedia(messageId, entityId);
    return { ok: true, filePath };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('shell:openPath', async (_, filePath) => {
  await shell.openPath(filePath);
});
