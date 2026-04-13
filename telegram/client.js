const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Api } = require('telegram');
const path = require('path');
const fs = require('fs');
const { config, SECRETS_PATH } = require('../config');

const SESSION_FILE = config.paths.sessionFile;
const DOWNLOADS_DIR = config.paths.downloadsDir;

let client = null;
let phoneCodeHash = null;
let phoneNumber = null;

function loadSession() {
  if (fs.existsSync(SESSION_FILE)) {
    const data = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    return data.session || '';
  }
  return '';
}

function saveSession(sessionStr) {
  fs.writeFileSync(SESSION_FILE, JSON.stringify({ session: sessionStr }), 'utf8');
}

async function initClient(apiId, apiHash) {
  if (!apiId || apiId === 'your_api_id_here') {
    const relativeSecretsPath = path.relative(path.join(__dirname, '..'), SECRETS_PATH);
    throw new Error(`Please set telegram.apiId and telegram.apiHash in ${relativeSecretsPath}`);
  }
  const sessionStr = loadSession();
  const session = new StringSession(sessionStr);
  client = new TelegramClient(session, parseInt(apiId), apiHash, {
    connectionRetries: 5,
  });
  await client.connect();
  if (sessionStr) {
    const isAuth = await client.isUserAuthorized();
    if (!isAuth) {
      fs.existsSync(SESSION_FILE) && fs.unlinkSync(SESSION_FILE);
    }
  }
}

async function loginWithPhone(phone) {
  phoneNumber = phone;
  const result = await client.sendCode(
    { apiId: client.apiId, apiHash: client.apiHash },
    phone
  );
  phoneCodeHash = result.phoneCodeHash;
  return { phoneCodeHash: result.phoneCodeHash };
}

async function loginWithCode(code) {
  await client.invoke(
    new Api.auth.SignIn({ phoneNumber, phoneCodeHash, phoneCode: code })
  );
  saveSession(client.session.save());
}

async function loginWithPassword(password) {
  await client.signInWithPassword(
    { apiId: client.apiId, apiHash: client.apiHash },
    { password: async () => password, onError: (e) => { throw e; } }
  );
  saveSession(client.session.save());
}

async function getDialogs(offset = 0, limit = config.telegram.dialogsPageSize) {
  const all = await client.getDialogs({ limit: offset + limit });
  const page = Array.from(all).slice(offset, offset + limit);
  return page.map(d => {
    let date = null;
    if (d.message && d.message.date) {
      const raw = d.message.date;
      if (raw instanceof Date) {
        date = Math.floor(raw.getTime() / 1000);
      } else {
        const n = Number(raw);
        date = n > 4102444800 ? Math.floor(n / 1000) : n;
      }
    }
    return {
      id: d.id.toString(),
      name: d.name || d.title || 'Unknown',
      unreadCount: d.unreadCount,
      lastMessage: d.message
        ? { text: d.message.message || '', date }
        : null,
      isGroup: d.isGroup,
      isChannel: d.isChannel,
    };
  });
}

async function resolveSenderMap(messages) {
  // Collect unique sender IDs
  const senderIds = new Set();
  for (const m of messages) {
    if (m.senderId) senderIds.add(m.senderId.toString());
  }

  // Fetch sender names
  const senderMap = {};
  for (const id of senderIds) {
    try {
      const entity = await client.getEntity(id);
      const firstName = entity.firstName || entity.title || '';
      const lastName  = entity.lastName  || '';
      senderMap[id] = (firstName + (lastName ? ' ' + lastName : '')).trim() || 'Unknown';
    } catch (_) {
      senderMap[id] = 'Unknown';
    }
  }

  return senderMap;
}

async function serializeMessages(messages) {
  const senderMap = await resolveSenderMap(messages);

  return Promise.all(messages.map(async m => {
    let thumb = null;
    let mediaInfo = null;
    if (m.media) {
      const cls = m.media.className;
      try {
        if (cls === 'MessageMediaPhoto') {
          const buf = await client.downloadMedia(m, { thumb: 1 });
          if (buf) thumb = 'data:image/jpeg;base64,' + Buffer.from(buf).toString('base64');
        } else if (cls === 'MessageMediaDocument') {
          const doc = m.media.document;
          const nameAttr = doc.attributes.find(a => a.className === 'DocumentAttributeFilename');
          mediaInfo = {
            fileName: nameAttr ? nameAttr.fileName : null,
            mimeType: doc.mimeType || 'application/octet-stream',
            size: doc.size ? Number(doc.size) : 0,
          };
          // Grab thumb for image documents too
          if (mediaInfo.mimeType.startsWith('image/')) {
            const buf = await client.downloadMedia(m, { thumb: 1 });
            if (buf) thumb = 'data:image/jpeg;base64,' + Buffer.from(buf).toString('base64');
          }
        }
      } catch (_) { /* thumb is optional */ }
    }

    const commentInfo = m.replies && m.replies.comments
      ? {
          count: Number(m.replies.replies || 0),
          canOpen: true,
        }
      : null;

    return {
      id: m.id,
      text: m.message || '',
      date: m.date,
      out: m.out,
      post: !!m.post,
      fromId: m.senderId ? m.senderId.toString() : null,
      senderName: m.out ? 'You' : (m.senderId ? (senderMap[m.senderId.toString()] || 'Unknown') : null),
      hasMedia: !!m.media,
      mediaType: m.media ? m.media.className : null,
      thumb,
      mediaInfo,
      commentInfo,
    };
  }));
}

async function getMessages(entityId, limit = config.telegram.messagesPageSize, offsetId = 0) {
  const messages = await client.getMessages(entityId, { limit, offsetId });
  return serializeMessages(messages);
}

async function getComments(entityId, messageId, limit = config.telegram.messagesPageSize, offsetId = 0) {
  const messages = await client.getMessages(entityId, {
    limit,
    offsetId,
    replyTo: messageId,
  });
  return serializeMessages(messages);
}

// Fetch a small thumbnail for a single photo message (called on demand from renderer)
async function getThumbnail(messageId, entityId) {
  try {
    const [message] = await client.getMessages(entityId, { ids: [messageId] });
    if (!message || !message.media) return null;
    const cls = message.media.className;
    if (cls !== 'MessageMediaPhoto' && cls !== 'MessageMediaDocument') return null;
    const buf = await client.downloadMedia(message, { thumb: 1 });
    if (!buf) return null;
    return 'data:image/jpeg;base64,' + Buffer.from(buf).toString('base64');
  } catch (_) {
    return null;
  }
}

async function downloadMedia(messageId, entityId) {
  if (!fs.existsSync(DOWNLOADS_DIR)) {
    fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  }
  const [message] = await client.getMessages(entityId, { ids: [messageId] });
  if (!message || !message.media) throw new Error('No media found');

  const buffer = await client.downloadMedia(message, {});
  if (!buffer) throw new Error('Download failed');

  const cls = message.media.className;
  if (cls === 'MessageMediaPhoto') {
    const filePath = path.join(DOWNLOADS_DIR, `photo_${messageId}.jpg`);
    fs.writeFileSync(filePath, buffer);
    return filePath;
  }
  if (cls === 'MessageMediaDocument') {
    const doc = message.media.document;
    const attr = doc.attributes.find(a => a.className === 'DocumentAttributeFilename');
    const fileName = attr ? attr.fileName : `file_${messageId}.bin`;
    const filePath = path.join(DOWNLOADS_DIR, fileName);
    fs.writeFileSync(filePath, buffer);
    return filePath;
  }
  const filePath = path.join(DOWNLOADS_DIR, `media_${messageId}.bin`);
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

module.exports = { initClient, loginWithPhone, loginWithCode, loginWithPassword, getDialogs, getMessages, getComments, getThumbnail, downloadMedia };
