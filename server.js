const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname, 'public')));

// Game state
const players = new Map();
const leaderboard = [];
const MAX_LEADERBOARD = 10;
const ROOM_SIZE = 8;

// Tile seed — shared per room so all players see the same map
let globalSeed = Date.now() % 1000000;

// Colors for players
const PLAYER_COLORS = [
  '#00ffff', '#ff00ff', '#00ff00', '#ffff00',
  '#ff6600', '#ff0066', '#66ff00', '#00ffcc'
];

function getPlayerColor(index) {
  return PLAYER_COLORS[index % PLAYER_COLORS.length];
}

function addToLeaderboard(entry) {
  leaderboard.push(entry);
  leaderboard.sort((a, b) => b.score - a.score);
  if (leaderboard.length > MAX_LEADERBOARD) leaderboard.length = MAX_LEADERBOARD;
}

io.on('connection', (socket) => {
  console.log(`[+] ${socket.id} connected (${players.size + 1} players)`);

  const colorIndex = players.size;
  const playerData = {
    id: socket.id,
    name: `Player_${socket.id.slice(0, 4)}`,
    color: getPlayerColor(colorIndex),
    x: 200,
    y: 500,
    velX: 0,
    velY: 0,
    score: 0,
    bits: 0,
    combo: 0,
    isOverclock: false,
    charging: false,
    alive: true
  };

  players.set(socket.id, playerData);

  // Send init data to new player
  socket.emit('init', {
    id: socket.id,
    color: playerData.color,
    seed: globalSeed,
    players: Object.fromEntries(
      [...players].filter(([id]) => id !== socket.id)
    ),
    leaderboard
  });

  // Notify others
  socket.broadcast.emit('playerJoin', {
    id: socket.id,
    name: playerData.name,
    color: playerData.color
  });

  // Set name
  socket.on('setName', (name) => {
    const p = players.get(socket.id);
    if (p && typeof name === 'string') {
      p.name = name.slice(0, 12);
      io.emit('playerName', { id: socket.id, name: p.name });
    }
  });

  // Player state update (client-authoritative for simplicity)
  socket.on('state', (data) => {
    const p = players.get(socket.id);
    if (!p) return;
    p.x = data.x;
    p.y = data.y;
    p.velX = data.velX || 0;
    p.velY = data.velY || 0;
    p.score = data.score || 0;
    p.bits = data.bits || 0;
    p.combo = data.combo || 0;
    p.isOverclock = data.isOverclock || false;
    p.charging = data.charging || false;
    p.alive = data.alive !== false;
  });

  // Game over
  socket.on('gameOver', (data) => {
    const p = players.get(socket.id);
    if (!p) return;
    p.alive = false;
    const entry = {
      name: p.name,
      score: data.score || 0,
      bits: data.bits || 0,
      date: Date.now()
    };
    addToLeaderboard(entry);
    io.emit('leaderboard', leaderboard);
    socket.broadcast.emit('playerDied', { id: socket.id });
  });

  // Restart
  socket.on('restart', () => {
    const p = players.get(socket.id);
    if (!p) return;
    p.alive = true;
    p.score = 0;
    p.bits = 0;
    p.combo = 0;
    socket.broadcast.emit('playerRestart', { id: socket.id });
  });

  // Chat message
  socket.on('chat', (msg) => {
    if (typeof msg !== 'string' || msg.length > 100) return;
    const p = players.get(socket.id);
    if (!p) return;
    io.emit('chat', { name: p.name, msg, color: p.color });
  });

  // Disconnect
  socket.on('disconnect', () => {
    players.delete(socket.id);
    io.emit('playerLeave', { id: socket.id });
    console.log(`[-] ${socket.id} disconnected (${players.size} players)`);
  });
});

// Broadcast all player positions at 20Hz
setInterval(() => {
  if (players.size === 0) return;
  const snapshot = {};
  for (const [id, p] of players) {
    snapshot[id] = {
      x: p.x,
      y: p.y,
      velX: p.velX,
      velY: p.velY,
      score: p.score,
      combo: p.combo,
      isOverclock: p.isOverclock,
      charging: p.charging,
      alive: p.alive,
      name: p.name,
      color: p.color
    };
  }
  io.emit('snapshot', snapshot);
}, 50);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  ⚡ Bit Hopper Online — http://localhost:${PORT}\n`);
});
