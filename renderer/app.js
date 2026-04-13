// ── Utility helpers ──────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }
function setError(msg) {
  const el = $('login-error');
  el.textContent = msg;
  show(el);
}
function clearError() { hide($('login-error')); }

function formatTime(unixTs) {
  const d = new Date(unixTs * 1000);
  const now = new Date();
  const isThisYear = d.getFullYear() === now.getFullYear();
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = isThisYear
    ? d.toLocaleDateString([], { month: 'short', day: 'numeric' })
    : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
}

function formatDialogDate(unixTs) {
  if (!unixTs) return '';
  let secs;
  if (typeof unixTs === 'bigint')  secs = Number(unixTs);
  else if (unixTs instanceof Date) secs = Math.floor(unixTs.getTime() / 1000);
  else                             secs = Number(unixTs);
  if (secs > 1e12) secs = Math.floor(secs / 1000);
  const d = new Date(secs * 1000);
  const now = new Date();
  const isThisYear = d.getFullYear() === now.getFullYear();
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = isThisYear
    ? d.toLocaleDateString([], { month: 'short', day: 'numeric' })
    : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
}

function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024)        return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function avatarLetter(name) {
  return (name || '?')[0].toUpperCase();
}

function describeMessage(message) {
  const text = (message.text || '').trim();
  if (text) {
    return text.length > 180 ? text.slice(0, 177) + '...' : text;
  }
  if (message.hasMedia) return 'Media post';
  return 'Original post';
}

function formatCommentCount(count) {
  if (!count) return 'No comments yet';
  if (count === 1) return '1 comment';
  return `${count} comments`;
}

function commentButtonLabel(count) {
  return count ? `Open comments (${count})` : 'Open comments';
}

// ── Window controls ───────────────────────────────────────────────────────────
$('btn-min').addEventListener('click',   () => window.api.minimize());
$('btn-max').addEventListener('click',   () => window.api.maximize());
$('btn-close').addEventListener('click', () => window.api.close());
$('btn-thread-back').addEventListener('click', async () => {
  if (!currentDialog) return;
  currentThread = null;
  currentMessages = new Map();
  oldestMessageId = 0;
  updateChatHeader();
  renderThreadContext();
  await loadConversation();
});

// ── State ─────────────────────────────────────────────────────────────────────
let currentEntityId = null;
let currentDialog = null;
let currentThread = null;
let currentMessages = new Map();
let dialogOffset = 0;
let oldestMessageId = 0; // tracks the oldest loaded message for pagination
let messagePageSize = 40;

// ── Boot ──────────────────────────────────────────────────────────────────────
(async () => {
  const spinner = $('login-spinner');
  show(spinner);

  const configRes = await window.api.getConfig();
  if (configRes.ok) {
    messagePageSize = configRes.config.telegram.messagesPageSize || messagePageSize;
    document.title = configRes.config.app.title || document.title;
    $('titlebar-title').textContent = configRes.config.app.title || $('titlebar-title').textContent;
  }

  const init = await window.api.tgInit();
  if (!init.ok) {
    hide(spinner);
    setError('Init error: ' + init.error);
    return;
  }

  // Try fetching dialogs — if it works we're already logged in
  const dialogs = await window.api.tgGetDialogs(0);
  hide(spinner);

  if (dialogs.ok) {
    dialogOffset = dialogs.dialogs.length;
    showMainScreen(dialogs.dialogs);
  }
  // Otherwise stay on login screen
})();

// ── Login flow ────────────────────────────────────────────────────────────────
$('btn-send-phone').addEventListener('click', async () => {
  const phone = $('input-phone').value.trim();
  if (!phone) { setError('Please enter your phone number'); return; }
  clearError();
  show($('login-spinner'));

  const res = await window.api.tgSendPhone(phone);
  hide($('login-spinner'));

  if (!res.ok) { setError(res.error); return; }
  hide($('step-phone'));
  show($('step-code'));
});

$('btn-send-code').addEventListener('click', async () => {
  const code = $('input-code').value.trim();
  if (!code) { setError('Please enter the code'); return; }
  clearError();
  show($('login-spinner'));

  const res = await window.api.tgSendCode(code);
  hide($('login-spinner'));

  if (!res.ok) { setError(res.error); return; }
  if (res.needs2FA) {
    hide($('step-code'));
    show($('step-password'));
    return;
  }
  await afterLogin();
});

$('btn-send-password').addEventListener('click', async () => {
  const pw = $('input-password').value;
  if (!pw) { setError('Please enter your password'); return; }
  clearError();
  show($('login-spinner'));

  const res = await window.api.tgSendPassword(pw);
  hide($('login-spinner'));

  if (!res.ok) { setError(res.error); return; }
  await afterLogin();
});

async function afterLogin() {
  show($('login-spinner'));
  const dialogs = await window.api.tgGetDialogs(0);
  hide($('login-spinner'));

  if (!dialogs.ok) { setError('Login succeeded but failed to load chats: ' + dialogs.error); return; }
  dialogOffset = dialogs.dialogs.length;
  showMainScreen(dialogs.dialogs);
}

// ── Main screen ───────────────────────────────────────────────────────────────
function showMainScreen(dialogs) {
  hide($('screen-login'));
  show($('screen-main'));
  renderDialogs(dialogs);
}

function renderDialogs(dialogs, append = false) {
  const list = $('dialog-list');

  // Remove existing "load more" button before re-rendering
  const existing = $('btn-load-more');
  if (existing) existing.remove();

  if (!append) list.innerHTML = '';

  dialogs.forEach(d => {
    const item = document.createElement('div');
    item.className = 'dialog-item';
    item.dataset.id = d.id;

    const preview = d.lastMessage ? d.lastMessage.text.slice(0, 60) || '📎 Media' : '';
    const dateStr = d.lastMessage ? formatDialogDate(d.lastMessage.date) : '';
    item.innerHTML = `
      <div class="dialog-avatar">${avatarLetter(d.name)}</div>
      <div class="dialog-info">
        <div class="dialog-name-row">
          <span class="dialog-name">${escHtml(d.name)}</span>
          <span class="dialog-date">${escHtml(dateStr)}</span>
        </div>
        <div class="dialog-preview">${escHtml(preview)}</div>
      </div>
      ${d.unreadCount > 0 ? `<div class="dialog-badge">${d.unreadCount}</div>` : ''}
    `;

    item.addEventListener('click', () => openChat(d, item));
    list.appendChild(item);
  });

  // Add "Load more chats" button at the bottom
  const btn = document.createElement('button');
  btn.id = 'btn-load-more';
  btn.className = 'load-more-btn';
  btn.textContent = 'Load more chats';
  btn.addEventListener('click', loadMoreDialogs);
  list.appendChild(btn);
}

async function loadMoreDialogs() {
  const btn = $('btn-load-more');
  btn.textContent = 'Loading…';
  btn.disabled = true;

  const res = await window.api.tgGetDialogs(dialogOffset);

  if (!res.ok) {
    btn.textContent = 'Error — try again';
    btn.disabled = false;
    return;
  }

  if (res.dialogs.length === 0) {
    btn.textContent = 'No more chats';
    btn.disabled = true;
    return;
  }

  dialogOffset += res.dialogs.length;
  renderDialogs(res.dialogs, true);
}

async function openChat(entityId, name, itemEl) {
  const dialog = typeof entityId === 'object' ? entityId : { id: entityId, name, isChannel: false };
  const targetItem = typeof entityId === 'object' ? name : itemEl;

  document.querySelectorAll('.dialog-item').forEach(el => el.classList.remove('active'));
  targetItem.classList.add('active');

  currentEntityId = dialog.id;
  currentDialog = dialog;
  currentThread = null;
  currentMessages = new Map();
  oldestMessageId = 0;
  updateChatHeader();
  renderThreadContext();
  hide($('chat-placeholder'));
  show($('chat-view'));

  await loadConversation();
  return;

  // Update active state
  document.querySelectorAll('.dialog-item').forEach(el => el.classList.remove('active'));
  itemEl.classList.add('active');

  currentEntityId = entityId;
  oldestMessageId = 0;
  $('chat-name').textContent = name;
  hide($('chat-placeholder'));
  show($('chat-view'));

  const msgList = $('messages-list');
  msgList.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:20px">Loading…</div>';

  const res = await window.api.tgGetMessages(entityId, 40, 0);
  if (!res.ok) {
    msgList.innerHTML = `<div style="color:#e74c3c;text-align:center">Error: ${escHtml(res.error)}</div>`;
    return;
  }

  renderMessages(res.messages, false);
}

async function openComments(messageId) {
  const sourceMessage = currentMessages.get(String(messageId));
  if (!sourceMessage) return;

  currentThread = {
    messageId,
    sourceMessage,
    commentCount: sourceMessage.commentInfo ? sourceMessage.commentInfo.count : 0,
  };
  currentMessages = new Map();
  oldestMessageId = 0;
  updateChatHeader();
  renderThreadContext();
  await loadConversation();
}

function updateChatHeader() {
  $('chat-name').textContent = currentDialog ? currentDialog.name : '';

  if (currentThread) {
    $('chat-subtitle').textContent = 'Comments';
    show($('chat-subtitle'));
    show($('btn-thread-back'));
    return;
  }

  $('chat-subtitle').textContent = '';
  hide($('chat-subtitle'));
  hide($('btn-thread-back'));
}

function renderThreadContext() {
  const box = $('thread-context');
  if (!currentThread || !currentThread.sourceMessage) {
    box.innerHTML = '';
    hide(box);
    return;
  }

  const preview = describeMessage(currentThread.sourceMessage);
  const metaParts = [formatCommentCount(currentThread.commentCount)];
  if (currentThread.sourceMessage.date) {
    metaParts.unshift(formatTime(currentThread.sourceMessage.date));
  }

  box.innerHTML = `
    <div class="thread-context-label">Comments on this post</div>
    <div class="thread-context-text">${escHtml(preview)}</div>
    <div class="thread-context-meta">${escHtml(metaParts.join(' | '))}</div>
  `;
  show(box);
}

function fetchCurrentMessages(limit, offsetId) {
  if (currentThread) {
    return window.api.tgGetComments(currentEntityId, currentThread.messageId, limit, offsetId);
  }
  return window.api.tgGetMessages(currentEntityId, limit, offsetId);
}

async function loadConversation() {
  const messageList = $('messages-list');
  messageList.innerHTML = '<div class="messages-status">Loading...</div>';

  const response = await fetchCurrentMessages(messagePageSize, 0);
  if (!response.ok) {
    messageList.innerHTML = `<div class="messages-status error">Error: ${escHtml(response.error)}</div>`;
    return;
  }

  renderMessages(response.messages, false);
}

function renderMessages(messages, prepend = false) {
  const messageList = $('messages-list');
  const existingLoadMore = $('btn-load-more-msgs');
  if (existingLoadMore) existingLoadMore.remove();

  if (!prepend) {
    messageList.innerHTML = '';
    currentMessages = new Map();
  }

  const ordered = [...messages].reverse();

  if (messages.length > 0) {
    const earliestId = Math.min(...messages.map(m => m.id));
    if (oldestMessageId === 0 || earliestId < oldestMessageId) {
      oldestMessageId = earliestId;
    }
  }

  const messageFragment = document.createDocumentFragment();

  ordered.forEach(msg => {
    currentMessages.set(String(msg.id), msg);

    const messageWrap = document.createElement('div');
    messageWrap.className = `message-wrap ${msg.out ? 'out' : 'in'}`;

    const messageBubble = document.createElement('div');
    messageBubble.className = 'message-bubble';

    let htmlContent = '';

    if (!msg.out && msg.senderName) {
      htmlContent += `<div class="sender-name">${escHtml(msg.senderName)}</div>`;
    }

    if (msg.text) {
      htmlContent += `<div class="message-text">${escHtml(msg.text)}</div>`;
    }

    if (msg.hasMedia) {
      if (msg.thumb) {
        htmlContent += `
          <div class="media-thumb-wrap" data-msgid="${msg.id}" data-entity="${currentEntityId}">
            <img class="media-thumb" src="${msg.thumb}" alt="Photo" />
            <div class="media-thumb-overlay">Download</div>
          </div>`;
      } else if (msg.mediaInfo) {
        const sizeStr = formatFileSize(msg.mediaInfo.size);
        const fileName = msg.mediaInfo.fileName || 'File';
        htmlContent += `
          <button class="media-btn" data-msgid="${msg.id}" data-entity="${currentEntityId}">
            <span class="media-icon">${mediaIcon(msg.mediaType, msg.mediaInfo.mimeType)}</span>
            <span class="media-file-info">
              <span class="media-file-name">${escHtml(fileName)}</span>
              ${sizeStr ? `<span class="media-file-size">${sizeStr}</span>` : ''}
            </span>
          </button>`;
      } else {
        htmlContent += `
          <button class="media-btn" data-msgid="${msg.id}" data-entity="${currentEntityId}">
            <span class="media-icon">${mediaIcon(msg.mediaType, '')}</span>
            ${mediaLabel(msg.mediaType)}
          </button>`;
      }
    }

    if (!currentThread && currentDialog && currentDialog.isChannel && msg.commentInfo && msg.commentInfo.canOpen) {
      htmlContent += `
        <button class="comment-thread-btn" data-msgid="${msg.id}">
          ${escHtml(commentButtonLabel(msg.commentInfo.count))}
        </button>`;
    }

    htmlContent += `<div class="message-time">${formatTime(msg.date)}</div>`;
    messageBubble.innerHTML = htmlContent;
    messageWrap.appendChild(messageBubble);
    messageFragment.appendChild(messageWrap);
  });

  if (prepend) {
    const previousHeight = messageList.scrollHeight;
    messageList.insertBefore(messageFragment, messageList.firstChild);
    messageList.scrollTop = messageList.scrollHeight - previousHeight;
  } else {
    if (messages.length === 0) {
      const emptyState = document.createElement('div');
      emptyState.className = 'messages-status';
      emptyState.textContent = currentThread ? 'No comments yet.' : 'No messages yet.';
      messageList.appendChild(emptyState);
    } else {
      messageList.appendChild(messageFragment);
    }
    messageList.scrollTop = messageList.scrollHeight;
  }

  if (messageList.querySelector('.message-wrap')) {
    const loadMoreButton = document.createElement('button');
    loadMoreButton.id = 'btn-load-more-msgs';
    loadMoreButton.className = 'load-more-msgs-btn';
    loadMoreButton.textContent = currentThread ? 'Load older comments' : 'Load older messages';
    loadMoreButton.addEventListener('click', loadMoreMessages);
    messageList.insertBefore(loadMoreButton, messageList.firstChild);
  }

  messageList.querySelectorAll('.comment-thread-btn:not([data-bound])').forEach(commentButton => {
    commentButton.setAttribute('data-bound', '1');
    commentButton.addEventListener('click', async event => {
      event.stopPropagation();
      await openComments(parseInt(commentButton.dataset.msgid, 10));
    });
  });

  messageList.querySelectorAll('.media-btn:not([data-bound])').forEach(fileButton => {
    fileButton.setAttribute('data-bound', '1');
    fileButton.addEventListener('click', async () => {
      if (fileButton.dataset.filePath) {
        window.api.openFile(fileButton.dataset.filePath);
        return;
      }

      const nameEl = fileButton.querySelector('.media-file-name');
      if (nameEl) nameEl.textContent = 'Downloading...';
      else fileButton.textContent = 'Downloading...';
      fileButton.disabled = true;

      const response = await window.api.tgDownloadMedia(
        parseInt(fileButton.dataset.msgid, 10),
        fileButton.dataset.entity
      );

      if (response.ok) {
        fileButton.dataset.filePath = response.filePath;
        if (nameEl) nameEl.textContent = 'Click to open';
        else fileButton.textContent = 'Click to open';
        fileButton.disabled = false;
      } else {
        fileButton.textContent = 'Failed';
        fileButton.disabled = false;
      }
    });
  });

  messageList.querySelectorAll('.media-thumb-wrap:not([data-bound])').forEach(thumbWrap => {
    thumbWrap.setAttribute('data-bound', '1');
    thumbWrap.setAttribute('data-thumb-loaded', '1');
    thumbWrap.addEventListener('click', async () => {
      const overlay = thumbWrap.querySelector('.media-thumb-overlay');

      if (thumbWrap.dataset.filePath) {
        window.api.openFile(thumbWrap.dataset.filePath);
        return;
      }

      overlay.textContent = 'Downloading...';

      const response = await window.api.tgDownloadMedia(
        parseInt(thumbWrap.dataset.msgid, 10),
        thumbWrap.dataset.entity
      );

      if (response.ok) {
        thumbWrap.dataset.filePath = response.filePath;
        overlay.textContent = 'Click to open';
      } else {
        overlay.textContent = 'Failed';
      }
    });
  });

  return;

  const list = $('messages-list');

  // Remove existing load-more-msgs button
  const existingBtn = $('btn-load-more-msgs');
  if (existingBtn) existingBtn.remove();

  if (!prepend) list.innerHTML = '';

  // Messages come newest-first from API; reverse to show oldest at top
  const sorted = [...messages].reverse();

  // Track oldest message id for next load
  if (messages.length > 0) {
    const minId = Math.min(...messages.map(m => m.id));
    if (oldestMessageId === 0 || minId < oldestMessageId) {
      oldestMessageId = minId;
    }
  }

  // Build fragment to prepend or append
  const fragment = document.createDocumentFragment();

  sorted.forEach(m => {
    const wrap = document.createElement('div');
    wrap.className = `message-wrap ${m.out ? 'out' : 'in'}`;

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    let content = '';

    // Show sender name for incoming messages that have one (groups/channels)
    if (!m.out && m.senderName) {
      content += `<div class="sender-name">${escHtml(m.senderName)}</div>`;
    }

    if (m.text) {
      content += `<div>${escHtml(m.text)}</div>`;
    }

    if (m.hasMedia) {
      if (m.thumb) {
        // Photo or image — show inline thumbnail
        content += `
          <div class="media-thumb-wrap" data-msgid="${m.id}" data-entity="${currentEntityId}">
            <img class="media-thumb" src="${m.thumb}" alt="Photo" />
            <div class="media-thumb-overlay">⬇ Download</div>
          </div>`;
      } else if (m.mediaInfo) {
        // Document/file — show file card
        const sizeStr = formatFileSize(m.mediaInfo.size);
        const name = m.mediaInfo.fileName || 'File';
        content += `
          <button class="media-btn" data-msgid="${m.id}" data-entity="${currentEntityId}">
            <span class="media-icon">${mediaIcon(m.mediaType, m.mediaInfo.mimeType)}</span>
            <span class="media-file-info">
              <span class="media-file-name">${escHtml(name)}</span>
              ${sizeStr ? `<span class="media-file-size">${sizeStr}</span>` : ''}
            </span>
          </button>`;
      } else {
        // Fallback (video, audio, etc.)
        const label = mediaLabel(m.mediaType);
        content += `
          <button class="media-btn" data-msgid="${m.id}" data-entity="${currentEntityId}">
            <span class="media-icon">${mediaIcon(m.mediaType, '')}</span>
            ${label}
          </button>`;
      }
    }

    content += `<div class="message-time">${formatTime(m.date)}</div>`;
    bubble.innerHTML = content;
    wrap.appendChild(bubble);
    fragment.appendChild(wrap);
  });

  if (prepend) {
    // Remember scroll position so we don't jump
    const prevHeight = list.scrollHeight;
    list.insertBefore(fragment, list.firstChild);
    list.scrollTop = list.scrollHeight - prevHeight;
  } else {
    list.appendChild(fragment);
    list.scrollTop = list.scrollHeight;
  }

  // Add "Load more messages" button at the top
  const btn = document.createElement('button');
  btn.id = 'btn-load-more-msgs';
  btn.className = 'load-more-msgs-btn';
  btn.textContent = 'Load older messages';
  btn.addEventListener('click', loadMoreMessages);
  list.insertBefore(btn, list.firstChild);

  // Attach download handlers for regular file buttons
  list.querySelectorAll('.media-btn:not([data-bound])').forEach(btn => {
    btn.setAttribute('data-bound', '1');
    btn.addEventListener('click', async () => {
      if (btn.dataset.filePath) {
        window.api.openFile(btn.dataset.filePath);
        return;
      }
      const nameEl = btn.querySelector('.media-file-name');
      if (nameEl) nameEl.textContent = 'Downloading…';
      else btn.textContent = 'Downloading…';
      btn.disabled = true;

      const res = await window.api.tgDownloadMedia(
        parseInt(btn.dataset.msgid),
        btn.dataset.entity
      );

      if (res.ok) {
        btn.dataset.filePath = res.filePath;
        if (nameEl) nameEl.textContent = '✓ Click to open';
        else btn.textContent = '✓ Click to open';
        btn.disabled = false;
      } else {
        btn.textContent = '✗ Failed';
        btn.disabled = false;
      }
    });
  });

  // Attach download handlers for photo thumbnails
  list.querySelectorAll('.media-thumb-wrap:not([data-bound])').forEach(wrap => {
    wrap.setAttribute('data-bound', '1');
    wrap.setAttribute('data-thumb-loaded', '1');
    wrap.addEventListener('click', async () => {
      const overlay = wrap.querySelector('.media-thumb-overlay');

      // If already downloaded, open the file
      if (wrap.dataset.filePath) {
        window.api.openFile(wrap.dataset.filePath);
        return;
      }

      overlay.textContent = 'Downloading…';

      const res = await window.api.tgDownloadMedia(
        parseInt(wrap.dataset.msgid),
        wrap.dataset.entity
      );

      if (res.ok) {
        wrap.dataset.filePath = res.filePath;
        overlay.textContent = '✓ Click to open';
      } else {
        overlay.textContent = '✗ Failed';
      }
    });
  });
}

async function loadMoreMessages() {
  const loadMoreButton = $('btn-load-more-msgs');
  loadMoreButton.textContent = 'Loading...';
  loadMoreButton.disabled = true;

  const response = await fetchCurrentMessages(messagePageSize, oldestMessageId);

  if (!response.ok) {
    loadMoreButton.textContent = 'Error - try again';
    loadMoreButton.disabled = false;
    return;
  }

  if (response.messages.length === 0) {
    loadMoreButton.textContent = currentThread ? 'No older comments' : 'No older messages';
    loadMoreButton.disabled = true;
    return;
  }

  renderMessages(response.messages, true);
  return;

  const btn = $('btn-load-more-msgs');
  btn.textContent = 'Loading…';
  btn.disabled = true;

  const res = await window.api.tgGetMessages(currentEntityId, 40, oldestMessageId);

  if (!res.ok) {
    btn.textContent = 'Error — try again';
    btn.disabled = false;
    return;
  }

  if (res.messages.length === 0) {
    btn.textContent = 'No older messages';
    btn.disabled = true;
    return;
  }

  renderMessages(res.messages, true);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mediaLabel(type) {
  switch (type) {
    case 'MessageMediaPhoto':    return 'Photo — click to download';
    case 'MessageMediaDocument': return 'File — click to download';
    case 'MessageMediaVideo':    return 'Video — click to download';
    default:                     return 'Media — click to download';
  }
}

function mediaIcon(type, mime) {
  if (type === 'MessageMediaPhoto') return '🖼️';
  if (type === 'MessageMediaVideo') return '🎬';
  if (mime) {
    if (mime.startsWith('video/'))       return '🎬';
    if (mime.startsWith('audio/'))       return '🎵';
    if (mime.startsWith('image/'))       return '🖼️';
    if (mime === 'application/pdf')      return '📕';
    if (mime.includes('zip') || mime.includes('rar') || mime.includes('7z')) return '🗜️';
    if (mime.includes('word') || mime.includes('document')) return '📝';
    if (mime.includes('sheet') || mime.includes('excel'))   return '📊';
  }
  return '📄';
}
