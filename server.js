const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const QRCode = require('qrcode');
const { Server } = require('socket.io');
const { searchYouTube, suggestQueries, getFeed } = require('./youtube');

const PORT = Number(process.env.PORT) || 5329;
const STATE_FILE = path.join(process.env.KARAOKE_DATA_DIR || path.join(__dirname, 'data'), 'state.json');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { allowEIO3: true });
const TV_BROWSER_PATTERN = /Web0S|webOS|NetCast|SmartTV|SMART-TV|Tizen|HbbTV|BRAVIA|AFT[A-Z]|GoogleTV|Android TV/i;
const LEGACY_SOCKET_CLIENT = require.resolve('socket.io-client-legacy/dist/socket.io.js');

function readSavedState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function removeDuplicateSongs(nowPlaying, queue) {
  const seenIds = new Set(nowPlaying ? [nowPlaying.id] : []);
  return queue.filter((entry) => {
    if (seenIds.has(entry.id)) return false;
    seenIds.add(entry.id);
    return true;
  });
}

const savedState = readSavedState();
const state = {
  nowPlaying: savedState.nowPlaying || null,
  queue: removeDuplicateSongs(savedState.nowPlaying, savedState.queue || []),
  history: savedState.history || [],
  favorites: savedState.favorites || [],
  paused: false,
  volume: Number.isFinite(savedState.volume) ? savedState.volume : 100,
  muted: Boolean(savedState.muted),
};
let lastProgress = savedState.lastProgress?.entryId === state.nowPlaying?.entryId ? savedState.lastProgress : null;
let activePlayerId = null;

function saveState() {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFile(STATE_FILE, JSON.stringify({ ...state, lastProgress }, null, 2), () => {});
}

function broadcast() {
  saveState();
  io.emit('state', state);
}

function sanitizeSong(song, requestedBy) {
  if (!song || typeof song.id !== 'string' || !/^[\w-]{11}$/.test(song.id)) return null;
  return {
    entryId: crypto.randomUUID(),
    id: song.id,
    title: String(song.title || '').slice(0, 200),
    channel: String(song.channel || '').slice(0, 100),
    duration: String(song.duration || '').slice(0, 20),
    thumbnail: String(song.thumbnail || `https://i.ytimg.com/vi/${song.id}/hqdefault.jpg`),
    requestedBy: String(requestedBy || '').trim().slice(0, 30),
    addedAt: Date.now(),
  };
}

function playNext() {
  if (state.nowPlaying) {
    state.history.unshift(state.nowPlaying);
    state.history = state.history.slice(0, 50);
  }
  state.nowPlaying = state.queue.shift() || null;
  state.paused = false;
}

function indexOfEntry(entryId) {
  return state.queue.findIndex((entry) => entry.entryId === entryId);
}

function getLanAddress() {
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === 'IPv4' && !address.internal) return address.address;
    }
  }
  return 'localhost';
}

app.get('/', (req, res, next) => {
  if (TV_BROWSER_PATTERN.test(req.get('user-agent') || '') && !('desktop' in req.query)) return res.redirect('/tv');
  next();
});

app.get('/tv', (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(__dirname, 'public', 'tv.html')));
app.get('/tv/socket.io.js', (req, res) => res.sendFile(LEGACY_SOCKET_CLIENT));

app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  lastModified: false,
  setHeaders: (res) => res.set('Cache-Control', 'no-store'),
}));

app.get('/remote', (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(__dirname, 'public', 'remote.html')));

app.get('/api/search', async (req, res) => {
  const query = String(req.query.q || '').trim();
  if (!query) return res.json([]);
  try {
    res.json(await searchYouTube(query));
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get('/api/feed', async (req, res) => {
  try {
    res.json(await getFeed(String(req.query.category || ''), req.query.karaoke !== 'off'));
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get('/api/suggest', async (req, res) => {
  const query = String(req.query.q || '').trim().slice(0, 100);
  if (!query) return res.json([]);
  try {
    res.json(await suggestQueries(query));
  } catch {
    res.json([]);
  }
});

app.get('/api/connect-info', async (req, res) => {
  const remoteUrl = `http://${getLanAddress()}:${PORT}/remote`;
  const qrDataUrl = await QRCode.toDataURL(remoteUrl, { margin: 1, width: 240 });
  res.json({ remoteUrl, qrDataUrl });
});

io.on('connection', (socket) => {
  socket.emit('hello', socket.id);
  socket.emit('state', state);
  socket.emit('activePlayer', activePlayerId);
  if (lastProgress) socket.emit('progress', lastProgress);

  const isActivePlayer = () => socket.id === activePlayerId;

  socket.on('claimPlayer', (options) => {
    if (options?.onlyIfFree && activePlayerId && activePlayerId !== socket.id) {
      socket.emit('activePlayer', activePlayerId);
      return;
    }
    activePlayerId = socket.id;
    io.emit('activePlayer', activePlayerId);
  });

  socket.on('disconnect', () => {
    if (!isActivePlayer()) return;
    activePlayerId = null;
    io.emit('activePlayer', null);
  });

  socket.on('add', ({ song, requestedBy, priority }) => {
    const entry = sanitizeSong(song, requestedBy);
    if (!entry) return;
    if (state.nowPlaying?.id === entry.id) return;
    const existingIndex = state.queue.findIndex((queued) => queued.id === entry.id);
    if (existingIndex !== -1) {
      if (!priority || existingIndex === 0) return;
      const [existing] = state.queue.splice(existingIndex, 1);
      state.queue.unshift(existing);
      broadcast();
      return;
    }
    if (priority) state.queue.unshift(entry);
    else state.queue.push(entry);
    if (!state.nowPlaying) playNext();
    broadcast();
  });

  socket.on('toggleFavorite', (song) => {
    const entry = sanitizeSong(song);
    if (!entry) return;
    const index = state.favorites.findIndex((favorite) => favorite.id === entry.id);
    if (index !== -1) state.favorites.splice(index, 1);
    else {
      const { entryId, requestedBy, ...favorite } = entry;
      state.favorites.unshift(favorite);
      state.favorites = state.favorites.slice(0, 500);
    }
    broadcast();
  });

  socket.on('remove', (entryId) => {
    const index = indexOfEntry(entryId);
    if (index === -1) return;
    state.queue.splice(index, 1);
    broadcast();
  });

  socket.on('playNow', (entryId) => {
    const index = indexOfEntry(entryId);
    if (index === -1) return;
    const [entry] = state.queue.splice(index, 1);
    state.queue.unshift(entry);
    playNext();
    broadcast();
  });

  socket.on('prioritize', (entryId) => {
    const index = indexOfEntry(entryId);
    if (index <= 0) return;
    const [entry] = state.queue.splice(index, 1);
    state.queue.unshift(entry);
    broadcast();
  });

  socket.on('move', ({ entryId, direction }) => {
    const index = indexOfEntry(entryId);
    const target = index + (direction === 'up' ? -1 : 1);
    if (index === -1 || target < 0 || target >= state.queue.length) return;
    [state.queue[index], state.queue[target]] = [state.queue[target], state.queue[index]];
    broadcast();
  });

  socket.on('next', () => {
    playNext();
    broadcast();
  });

  socket.on('ended', (entryId) => {
    if (!isActivePlayer()) return;
    if (state.nowPlaying?.entryId !== entryId) return;
    playNext();
    broadcast();
  });

  socket.on('progress', ({ entryId, time }) => {
    if (!isActivePlayer()) return;
    if (state.nowPlaying?.entryId !== entryId || typeof time !== 'number') return;
    lastProgress = { entryId, time, at: Date.now() };
    socket.broadcast.emit('progress', lastProgress);
    saveState();
  });

  socket.on('replay', () => io.emit('command', { type: 'replay' }));

  socket.on('seekBy', (seconds) => {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return;
    io.emit('command', { type: 'seekBy', seconds: Math.max(-600, Math.min(600, seconds)) });
  });

  socket.on('setVolume', (volume) => {
    if (typeof volume !== 'number' || !Number.isFinite(volume)) return;
    state.volume = Math.round(Math.max(0, Math.min(100, volume)));
    state.muted = state.volume === 0;
    broadcast();
  });

  socket.on('toggleMute', () => {
    state.muted = !state.muted;
    if (!state.muted && state.volume === 0) state.volume = 50;
    broadcast();
  });

  socket.on('togglePause', () => {
    state.paused = !state.paused;
    broadcast();
  });

  socket.on('playerStatus', (paused) => {
    if (!isActivePlayer()) return;
    if (state.paused === paused) return;
    state.paused = paused;
    io.emit('state', state);
  });

  socket.on('clear', () => {
    state.queue = [];
    broadcast();
  });

  socket.on('readd', (historyIndex) => {
    const song = state.history[historyIndex];
    const entry = sanitizeSong(song, song?.requestedBy);
    if (!entry) return;
    state.queue.push(entry);
    if (!state.nowPlaying) playNext();
    broadcast();
  });
});

function startServer() {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`Màn hình phát:  http://localhost:${PORT}`);
      console.log(`Remote (điện thoại cùng WiFi): http://${getLanAddress()}:${PORT}/remote`);
      resolve(PORT);
    });
  });
}

if (require.main === module) startServer();

module.exports = { startServer, PORT };
