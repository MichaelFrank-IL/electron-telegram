const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const APP_CONFIG_PATH = path.join(__dirname, 'app.config.json');
const SECRETS_PATH = path.join(__dirname, 'secrets.local.json');

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Failed to read config file: ${filePath}. ${error.message}`);
  }
}

function toNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function resolveProjectPath(relativePath, fallback) {
  return path.resolve(ROOT_DIR, relativePath || fallback);
}

const appConfig = readJson(APP_CONFIG_PATH);
const secretsConfig = fs.existsSync(SECRETS_PATH) ? readJson(SECRETS_PATH) : {};

const config = {
  app: {
    title: appConfig.app?.title || 'Telegram',
    backgroundColor: appConfig.app?.backgroundColor || '#17212b',
    window: {
      width: toNumber(appConfig.app?.window?.width, 1100),
      height: toNumber(appConfig.app?.window?.height, 750),
      minWidth: toNumber(appConfig.app?.window?.minWidth, 800),
      minHeight: toNumber(appConfig.app?.window?.minHeight, 600),
    },
  },
  telegram: {
    dialogsPageSize: toNumber(appConfig.telegram?.dialogsPageSize, 50),
    messagesPageSize: toNumber(appConfig.telegram?.messagesPageSize, 40),
    apiId: secretsConfig.telegram?.apiId || '',
    apiHash: secretsConfig.telegram?.apiHash || '',
  },
  paths: {
    sessionFile: resolveProjectPath(appConfig.paths?.sessionFile, 'session.json'),
    downloadsDir: resolveProjectPath(appConfig.paths?.downloadsDir, 'downloads'),
  },
};

function getPublicConfig() {
  return {
    app: {
      title: config.app.title,
      backgroundColor: config.app.backgroundColor,
      window: { ...config.app.window },
    },
    telegram: {
      dialogsPageSize: config.telegram.dialogsPageSize,
      messagesPageSize: config.telegram.messagesPageSize,
    },
    paths: {
      sessionFile: appConfig.paths?.sessionFile || 'session.json',
      downloadsDir: appConfig.paths?.downloadsDir || 'downloads',
    },
  };
}

module.exports = { config, getPublicConfig, APP_CONFIG_PATH, SECRETS_PATH };
