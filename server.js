const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 1e7 // До 10 МБ для фото и голосовых
});

app.use(express.static(__dirname));

const HISTORY_FILE = path.join(__dirname, 'history.json');
const USERS_FILE = path.join(__dirname, 'users.json');

function loadJSON(filePath, fallback) {
  if (fs.existsSync(filePath)) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (e) {
      return fallback;
    }
  }
  return fallback;
}

function saveJSON(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

let registeredUsers = loadJSON(USERS_FILE, {});
let messageHistory = loadJSON(HISTORY_FILE, {});

function getRoomKey(email1, email2) {
  return [email1.toLowerCase(), email2.toLowerCase()].sort().join('__');
}

const onlineSockets = new Map();

function getAllUsersWithStatus() {
  const onlineEmails = new Set(onlineSockets.values());
  return Object.values(registeredUsers).map((u) => ({
    name: u.name,
    email: u.email,
    online: onlineEmails.has(u.email)
  }));
}

function findSocketIdByEmail(email) {
  for (const [sockId, userEmail] of onlineSockets.entries()) {
    if (userEmail === email) return sockId;
  }
  return null;
}

io.on('connection', (socket) => {
  socket.on('auth_register', ({ name, email, password }) => {
    if (!name || !email || !password) {
      return socket.emit('auth_error', 'Заполните все поля');
    }
    const cleanEmail = email.trim().toLowerCase();
    if (registeredUsers[cleanEmail]) {
      return socket.emit('auth_error', 'Этот email уже зарегистрирован. Нажмите «Вход»!');
    }

    registeredUsers[cleanEmail] = {
      name: name.trim(),
      email: cleanEmail,
      passHash: hashPassword(password)
    };
    saveJSON(USERS_FILE, registeredUsers);

    onlineSockets.set(socket.id, cleanEmail);
    socket.emit('auth_success', { name: registeredUsers[cleanEmail].name, email: cleanEmail });
    io.emit('users_update', getAllUsersWithStatus());
  });

  socket.on('auth_login', ({ email, password }) => {
    if (!email || !password) {
      return socket.emit('auth_error', 'Введите email и пароль');
    }
    const cleanEmail = email.trim().toLowerCase();
    const user = registeredUsers[cleanEmail];
    if (!user || user.passHash !== hashPassword(password)) {
      return socket.emit('auth_error', 'Неверный email или пароль');
    }

    onlineSockets.set(socket.id, cleanEmail);
    socket.emit('auth_success', { name: user.name, email: cleanEmail });
    io.emit('users_update', getAllUsersWithStatus());
  });

  socket.on('restore_session', ({ email }) => {
    if (!email) return;
    const cleanEmail = email.trim().toLowerCase();
    const user = registeredUsers[cleanEmail];
    if (!user) return socket.emit('session_invalid');

    onlineSockets.set(socket.id, cleanEmail);
    socket.emit('auth_success', { name: user.name, email: cleanEmail });
    io.emit('users_update', getAllUsersWithStatus());
  });

  socket.on('get_history', ({ peerEmail }) => {
    const myEmail = onlineSockets.get(socket.id);
    if (!myEmail || !peerEmail) return;
    const key = getRoomKey(myEmail, peerEmail);
    socket.emit('chat_history', {
      peerEmail: peerEmail.toLowerCase(),
      messages: messageHistory[key] || []
    });
  });

  socket.on('typing', ({ toEmail, isTyping }) => {
    const myEmail = onlineSockets.get(socket.id);
    if (!myEmail || !toEmail) return;
    const targetSocketId = findSocketIdByEmail(toEmail.toLowerCase());
    if (targetSocketId) {
      io.to(targetSocketId).emit('peer_typing', { fromEmail: myEmail, isTyping });
    }
  });

  socket.on('private_message', ({ toEmail, text, image, audio }) => {
    const myEmail = onlineSockets.get(socket.id);
    const cleanToEmail = toEmail?.toLowerCase();
    const sender = registeredUsers[myEmail];
    const receiver = registeredUsers[cleanToEmail];

    if (!sender || !receiver || (!text && !image && !audio)) return;

    const payload = {
      fromEmail: sender.email,
      fromName: sender.name,
      toEmail: receiver.email,
      text: text ? text.trim() : '',
      image: image || null,
      audio: audio || null,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const key = getRoomKey(sender.email, receiver.email);
    if (!messageHistory[key]) messageHistory[key] = [];
    messageHistory[key].push(payload);
    saveJSON(HISTORY_FILE, messageHistory);

    const targetSocketId = findSocketIdByEmail(receiver.email);
    if (targetSocketId) {
      io.to(targetSocketId).emit('private_message', payload);
    }
    socket.emit('private_message', payload);
  });

  socket.on('disconnect', () => {
    onlineSockets.delete(socket.id);
    io.emit('users_update', getAllUsersWithStatus());
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Мессенджер запущен: http://localhost:${PORT}`);
});