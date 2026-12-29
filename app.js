const socket = io();

const authScreen = document.getElementById('auth-screen');
const chatScreen = document.getElementById('chat-screen');
const authForm = document.getElementById('auth-form');
const tabRegister = document.getElementById('tab-register');
const tabLogin = document.getElementById('tab-login');
const authErrorEl = document.getElementById('auth-error');
const regNameInput = document.getElementById('reg-name');
const regEmailInput = document.getElementById('reg-email');
const regPassInput = document.getElementById('reg-pass');
const authSubmitBtn = document.getElementById('auth-submit');

const userBadge = document.getElementById('user-badge');
const logoutBtn = document.getElementById('logout-btn');

const usersListEl = document.getElementById('users-list');
const peerAvatarEl = document.getElementById('peer-avatar');
const peerNameEl = document.getElementById('peer-name');
const peerStatusEl = document.getElementById('peer-status');

const form = document.getElementById('form');
const input = document.getElementById('input');
const messagesEl = document.getElementById('messages');

const attachBtn = document.getElementById('attach-btn');
const imageInput = document.getElementById('image-input');
const emojiBtn = document.getElementById('emoji-btn');
const emojiPanel = document.getElementById('emoji-panel');
const voiceBtn = document.getElementById('voice-btn');
let mediaRecorder = null;
let audioChunks = [];

let authMode = 'register';
let currentUser = JSON.parse(localStorage.getItem('chat_user') || 'null');
let allContacts = [];
let chatsByEmail = {};
let unreadByEmail = {};
let activePeerEmail = null;
let typingTimeout = null;

tabRegister.addEventListener('click', () => {
  authMode = 'register';
  tabRegister.classList.add('active');
  tabLogin.classList.remove('active');
  regNameInput.classList.remove('hidden');
  regNameInput.required = true;
  authSubmitBtn.textContent = 'Создать аккаунт';
  authErrorEl.classList.add('hidden');
});

tabLogin.addEventListener('click', () => {
  authMode = 'login';
  tabLogin.classList.add('active');
  tabRegister.classList.remove('active');
  regNameInput.classList.add('hidden');
  regNameInput.required = false;
  authSubmitBtn.textContent = 'Войти';
  authErrorEl.classList.add('hidden');
});

function playNotificationSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (e) {}
}

function getActivePeer() {
  return allContacts.find((u) => u.email === activePeerEmail) || null;
}

function renderUsersList() {
  usersListEl.innerHTML = '';

  const peers = allContacts.filter((u) => u.email !== currentUser?.email);

  if (peers.length === 0) {
    const empty = document.createElement('li');
    empty.style.padding = '12px';
    empty.style.fontSize = '13px';
    empty.style.color = '#94a3b8';
    empty.textContent = 'Пока зарегистрированы только вы. Ждём друзей!';
    usersListEl.appendChild(empty);
    return;
  }

  peers.forEach((contact) => {
    const history = chatsByEmail[contact.email] || [];
    const lastMsg = history[history.length - 1];
    const unread = unreadByEmail[contact.email] || 0;

    const li = document.createElement('li');
    li.className = 'user-item' + (contact.email === activePeerEmail ? ' active' : '');

    const avatarWrap = document.createElement('div');
    avatarWrap.className = 'avatar-wrap';

    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.textContent = contact.name[0].toUpperCase();
    avatarWrap.appendChild(avatar);

    if (contact.online) {
      const dot = document.createElement('span');
      dot.className = 'online-dot';
      avatarWrap.appendChild(dot);
    }

    const info = document.createElement('div');
    info.className = 'user-item__info';

    const name = document.createElement('div');
    name.className = 'user-item__name';
    name.textContent = contact.name;

    const preview = document.createElement('div');
    preview.className = 'user-item__preview';
    if (lastMsg) {
      preview.textContent = lastMsg.audio ? '🎤 Голосовое' : lastMsg.image ? '📷 Фотография' : lastMsg.text;
    } else {
      preview.textContent = contact.online ? 'В сети' : 'Не в сети';
    }

    info.append(name, preview);
    li.append(avatarWrap, info);

    if (unread > 0) {
      const badge = document.createElement('span');
      badge.className = 'unread-badge';
      badge.textContent = unread;
      li.appendChild(badge);
    }

    li.addEventListener('click', () => {
      activePeerEmail = contact.email;
      unreadByEmail[contact.email] = 0;
      renderUsersList();
      openChat(contact);
    });

    usersListEl.appendChild(li);
  });
}

function renderMessage(msg) {
  const fromMe = msg.fromEmail === currentUser?.email;
  const div = document.createElement('div');
  div.className = 'msg ' + (fromMe ? 'msg--me' : 'msg--peer');

  const meta = document.createElement('span');
  meta.className = 'msg__meta';
  meta.textContent = `${msg.fromName} • ${msg.time || ''}`;
  div.appendChild(meta);

  if (msg.image) {
    const img = document.createElement('img');
    img.src = msg.image;
    img.className = 'msg__img';
    img.alt = 'Изображение';
    img.addEventListener('click', () => window.open(msg.image, '_blank'));
    div.appendChild(img);
  }
  if (msg.audio) {
    const audio = document.createElement('audio');
    audio.src = msg.audio;
    audio.controls = true;
    audio.className = 'msg__audio';
    div.appendChild(audio);
  }
  if (msg.text) {
    const text = document.createElement('span');
    text.textContent = msg.text;
    div.appendChild(text);
  }

  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function openChat(contact) {
  if (!contact) {
    peerAvatarEl.textContent = '?';
    peerNameEl.textContent = 'Выберите участника';
    peerStatusEl.textContent = 'ожидание';
    peerStatusEl.className = 'chat__peer-status';
    messagesEl.innerHTML = '';
    return;
  }

  peerAvatarEl.textContent = contact.name[0].toUpperCase();
  peerNameEl.textContent = contact.name;
  peerStatusEl.textContent = contact.online ? 'в сети' : 'не в сети';
  peerStatusEl.className = 'chat__peer-status' + (contact.online ? ' online' : '');

  messagesEl.innerHTML = '';
  const history = chatsByEmail[contact.email] || [];
  history.forEach(renderMessage);

  socket.emit('get_history', { peerEmail: contact.email });
}

function showAuth() {
  chatScreen.classList.add('hidden');
  authScreen.classList.remove('hidden');
}

socket.on('connect', () => {
  if (currentUser && currentUser.email) {
    socket.emit('restore_session', { email: currentUser.email });
  } else {
    showAuth();
  }
});

socket.on('session_invalid', () => {
  localStorage.removeItem('chat_user');
  currentUser = null;
  showAuth();
});

socket.on('auth_error', (msg) => {
  authErrorEl.textContent = msg;
  authErrorEl.classList.remove('hidden');
});

socket.on('auth_success', (user) => {
  currentUser = user;
  localStorage.setItem('chat_user', JSON.stringify(user));
  authErrorEl.classList.add('hidden');
  authScreen.classList.add('hidden');
  chatScreen.classList.remove('hidden');
  userBadge.textContent = user.name;
});

socket.on('users_update', (users) => {
  allContacts = users;
  const peers = allContacts.filter((u) => u.email !== currentUser?.email);

  if (!peers.some((p) => p.email === activePeerEmail)) {
    activePeerEmail = peers[0] ? peers[0].email : null;
  }

  renderUsersList();
  const activePeer = getActivePeer();
  openChat(activePeer);
});

socket.on('chat_history', ({ peerEmail, messages }) => {
  chatsByEmail[peerEmail] = messages;
  if (activePeerEmail === peerEmail) {
    messagesEl.innerHTML = '';
    messages.forEach(renderMessage);
  }
  renderUsersList();
});

socket.on('peer_typing', ({ fromEmail, isTyping }) => {
  if (activePeerEmail !== fromEmail) return;
  const peer = getActivePeer();
  if (isTyping) {
    peerStatusEl.textContent = 'печатает...';
    peerStatusEl.className = 'chat__peer-status typing';
  } else {
    peerStatusEl.textContent = peer?.online ? 'в сети' : 'не в сети';
    peerStatusEl.className = 'chat__peer-status' + (peer?.online ? ' online' : '');
  }
});

socket.on('private_message', (msg) => {
  const fromMe = msg.fromEmail === currentUser?.email;
  const partnerEmail = fromMe ? msg.toEmail : msg.fromEmail;

  if (!chatsByEmail[partnerEmail]) chatsByEmail[partnerEmail] = [];
  chatsByEmail[partnerEmail].push(msg);

  if (!fromMe) {
    playNotificationSound();
    if (activePeerEmail !== partnerEmail) {
      unreadByEmail[partnerEmail] = (unreadByEmail[partnerEmail] || 0) + 1;
    }
  }

  renderUsersList();

  if (activePeerEmail === partnerEmail) {
    const peer = getActivePeer();
    peerStatusEl.textContent = peer?.online ? 'в сети' : 'не в сети';
    peerStatusEl.className = 'chat__peer-status' + (peer?.online ? ' online' : '');
    renderMessage(msg);
  }
});

input.addEventListener('input', () => {
  const peer = getActivePeer();
  if (!peer) return;

  socket.emit('typing', { toEmail: peer.email, isTyping: true });
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    socket.emit('typing', { toEmail: peer.email, isTyping: false });
  }, 1200);
});

emojiBtn.addEventListener('click', () => {
  emojiPanel.classList.toggle('hidden');
});

emojiPanel.addEventListener('click', (e) => {
  if (e.target.tagName === 'SPAN') {
    input.value += e.target.textContent;
    input.focus();
  }
});

attachBtn.addEventListener('click', () => {
  if (!getActivePeer()) return;
  imageInput.click();
});

imageInput.addEventListener('change', () => {
  const file = imageInput.files[0];
  const peer = getActivePeer();
  if (!file || !peer) return;

  if (file.size > 4 * 1024 * 1024) {
    alert('Файл слишком большой! Выберите картинку до 4 МБ.');
    imageInput.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    socket.emit('private_message', {
      toEmail: peer.email,
      text: input.value.trim(),
      image: reader.result
    });
    input.value = '';
    imageInput.value = '';
    emojiPanel.classList.add('hidden');
  };
  reader.readAsDataURL(file);
});

authForm.addEventListener('submit', (e) => {
  e.preventDefault();
  authErrorEl.classList.add('hidden');

  const name = regNameInput.value.trim();
  const email = regEmailInput.value.trim().toLowerCase();
  const password = regPassInput.value;

  if (authMode === 'register') {
    socket.emit('auth_register', { name, email, password });
  } else {
    socket.emit('auth_login', { email, password });
  }
});

logoutBtn.addEventListener('click', () => {
  localStorage.removeItem('chat_user');
  location.reload();
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = input.value.trim();
  const peer = getActivePeer();
  if (!text || !peer) return;

  socket.emit('private_message', {
    toEmail: peer.email,
    text
  });

  socket.emit('typing', { toEmail: peer.email, isTyping: false });
  input.value = '';
  emojiPanel.classList.add('hidden');
});

voiceBtn.addEventListener('click', async () => {
  const peer = getActivePeer();
  if (!peer) {
    alert('Сначала выберите участника слева!');
    return;
  }

  // Если запись уже идёт — останавливаем и отправляем
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
    voiceBtn.classList.remove('recording');
    voiceBtn.textContent = '🎤';
    return;
  }

  // Начинаем новую запись с микрофона
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    mediaRecorder = new MediaRecorder(stream);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.onload = () => {
        socket.emit('private_message', {
          toEmail: peer.email,
          audio: reader.result
        });
      };
      reader.readAsDataURL(blob);
    };

    mediaRecorder.start();
    voiceBtn.classList.add('recording');
    voiceBtn.textContent = '⏹️';
  } catch (err) {
    alert('Не удалось включить микрофон. Разрешите доступ в браузере!');
  }
});