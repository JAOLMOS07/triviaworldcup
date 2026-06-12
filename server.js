/* 🏆 CARRERA AL MUNDIAL 2026 — servidor */
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));
// HTML siempre fresco: evita que celulares con caché vean versiones viejas de la app
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  }
}));

/* ---------- Datos ---------- */
const QFILE = path.join(__dirname, 'data', 'questions-carrera.json');
function loadQuestions() {
  try { return JSON.parse(fs.readFileSync(QFILE, 'utf8')); }
  catch (e) { return []; }
}
function saveQuestions(qs) {
  fs.mkdirSync(path.dirname(QFILE), { recursive: true });
  fs.writeFileSync(QFILE, JSON.stringify(qs, null, 2), 'utf8');
}

const TEAMS2026 = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'teams2026.json'), 'utf8'));

app.get('/api/questions', (req, res) => res.json(loadQuestions()));
app.post('/api/questions', (req, res) => {
  if (!Array.isArray(req.body)) return res.status(400).json({ error: 'Se esperaba un arreglo de preguntas' });
  saveQuestions(req.body);
  res.json({ ok: true, total: req.body.length });
});
app.get('/api/teams2026', (req, res) => res.json(TEAMS2026));

/* IP local para que los celulares se conecten en el aula */
app.get('/api/ip', (req, res) => {
  const nets = os.networkInterfaces();
  let ip = null;
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) { ip = net.address; break; }
    }
    if (ip) break;
  }
  res.json({ ip, port: PORT });
});

/* ---------- Utilidades ---------- */
const rooms = {};
function makeCode() {
  let c;
  do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms[c]);
  return c;
}
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const uid = () => Math.random().toString(36).slice(2, 9);

/* ---------- Lógica del juego ----------
   Cada jugador escoge una selección, arranca en la ronda inicial configurada
   y avanza una ronda por respuesta correcta hasta ser CAMPEÓN. */
const ALL_ROUNDS = ['Dieciseisavos', 'Octavos', 'Cuartos de Final', 'Semifinal', 'Final', '🏆 CAMPEÓN'];
const START_OPTIONS = { r32: 0, r16: 1, qf: 2, sf: 3 }; // índice de ronda inicial en ALL_ROUNDS

function newRoom(hostSocket, config) {
  config = config || {};
  const startIdx = START_OPTIONS[config.startRound] !== undefined ? START_OPTIONS[config.startRound] : 2;
  const code = makeCode();
  rooms[code] = {
    code,
    hostId: hostSocket.id,
    config: {
      qTime: Math.max(5, Math.min(90, config.qTime || 25)),
      startRound: config.startRound || 'qf',
      maxPlayers: Math.max(2, Math.min(48, config.maxPlayers || 12))
    },
    rounds: ALL_ROUNDS.slice(startIdx), // p.ej. cuartos: [Cuartos, Semifinal, Final, CAMPEÓN]
    players: [],   // {id,name,teamKey,socketId,round,correct,totalMs}
    phase: 'lobby', // lobby | race | finished
    usedQ: new Set(),
    current: null, timer: null,
    qCount: 0,
    champion: null
  };
  hostSocket.join(code);
  return rooms[code];
}

function state(room) {
  return {
    code: room.code,
    config: room.config,
    phase: room.phase,
    rounds: room.rounds,
    qCount: room.qCount,
    players: room.players.map(p => {
      const t = TEAMS2026.find(t => t.key === p.teamKey) || { name: '?', flag: '⚽', iso: '', group: '' };
      return { id: p.id, name: p.name, team: t, round: p.round, correct: p.correct, connected: !!p.socketId };
    }),
    takenTeams: room.players.map(p => p.teamKey),
    champion: room.champion,
    questionActive: !!room.current
  };
}
function broadcast(room) { io.to(room.code).emit('race:state', state(room)); }

function pickQuestion(room) {
  let pool = loadQuestions().map((q, i) => ({ ...q, _i: i })).filter(q => !room.usedQ.has(q._i));
  if (!pool.length) { room.usedQ.clear(); pool = loadQuestions().map((q, i) => ({ ...q, _i: i })); }
  const q = shuffle(pool)[0];
  if (q) room.usedQ.add(q._i);
  return q;
}

function serveQuestion(room) {
  if (room.phase !== 'race' || room.current) return;
  const q = pickQuestion(room);
  if (!q) { io.to(room.hostId).emit('errmsg', 'No hay preguntas en el banco.'); return; }
  room.qCount++;
  room.current = { q, answers: {}, startedAt: Date.now() };
  io.to(room.code).emit('race:question', {
    text: q.text, options: q.options, category: q.category || '',
    number: room.qCount, time: room.config.qTime
  });
  room.timer = setTimeout(() => reveal(room), room.config.qTime * 1000 + 200);
}

function registerAnswer(room, playerId, choice) {
  const C = room.current;
  if (!C || C.answers[playerId] !== undefined) return;
  if (!room.players.some(p => p.id === playerId)) return;
  C.answers[playerId] = { choice, ms: Date.now() - C.startedAt };
  io.to(room.code).emit('race:locked', { playerId, answered: Object.keys(C.answers).length, total: room.players.length });
  if (Object.keys(C.answers).length >= room.players.filter(p => p.socketId).length) {
    clearTimeout(room.timer);
    setTimeout(() => reveal(room), 400);
  }
}

function reveal(room) {
  const C = room.current;
  if (!C) return;
  clearTimeout(room.timer);
  const { q, answers } = C;
  const lastRound = room.rounds.length - 1;
  const results = [];
  const reached = []; // llegaron a CAMPEÓN con esta pregunta

  for (const p of room.players) {
    const a = answers[p.id];
    const ok = !!a && a.choice === q.correct;
    if (ok) {
      p.correct++;
      p.totalMs += a.ms;
      p.round = Math.min(lastRound, p.round + 1);
      if (p.round === lastRound) reached.push(p);
    } else {
      p.totalMs += room.config.qTime * 1000;
    }
    results.push({ playerId: p.id, choice: a ? a.choice : null, ok, round: p.round, ms: a ? a.ms : null });
  }
  room.current = null;

  let finished = false;
  if (reached.length) {
    finished = true;
    // si varios llegan a la vez, gana quien respondió bien más rápido
    reached.sort((a, b) => answers[a.id].ms - answers[b.id].ms);
    room.champion = reached[0].id;
    reached.slice(1).forEach(p => { p.round = lastRound - 1; }); // los demás se quedan en la Final
    room.phase = 'finished';
  }

  io.to(room.code).emit('race:reveal', { correct: q.correct, results, finished, championId: room.champion });
  broadcast(room);
}

/* ---------- Sockets ---------- */
io.on('connection', socket => {
  let myRoom = null, myId = null, isHost = false;

  socket.on('race:create', (config, cb) => {
    const room = newRoom(socket, config);
    myRoom = room.code; isHost = true;
    cb && cb({ code: room.code });
    broadcast(room);
  });

  socket.on('race:join', ({ code, name, teamKey }, cb) => {
    const room = rooms[code];
    if (!room) return cb && cb({ error: 'Sala no encontrada. Revisa el código.' });
    name = String(name || '').slice(0, 24).trim();
    if (!name) return cb && cb({ error: 'Escribe tu nombre.' });
    // reconexión por nombre
    const existing = room.players.find(p => p.name.toLowerCase() === name.toLowerCase() && !p.socketId);
    if (existing) {
      existing.socketId = socket.id;
      myRoom = code; myId = existing.id;
      socket.join(code);
      broadcast(room);
      return cb && cb({ ok: true, playerId: existing.id, teamKey: existing.teamKey, state: state(room) });
    }
    if (room.phase !== 'lobby') return cb && cb({ error: 'La carrera ya comenzó.' });
    if (room.players.length >= room.config.maxPlayers) return cb && cb({ error: 'Sala llena (máximo ' + room.config.maxPlayers + ' jugadores).' });
    if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return cb && cb({ error: 'Ya hay un jugador con ese nombre.' });
    if (!TEAMS2026.some(t => t.key === teamKey)) return cb && cb({ error: 'Escoge una selección.' });
    if (room.players.some(p => p.teamKey === teamKey)) return cb && cb({ error: 'Esa selección ya fue escogida. Elige otra.' });
    const player = { id: uid(), name, teamKey, socketId: socket.id, round: 0, correct: 0, totalMs: 0 };
    room.players.push(player);
    myRoom = code; myId = player.id;
    socket.join(code);
    broadcast(room);
    cb && cb({ ok: true, playerId: player.id, teamKey, state: state(room) });
  });

  socket.on('race:start', () => {
    const room = rooms[myRoom];
    if (!room || !isHost || room.phase !== 'lobby' || room.players.length < 2) return;
    if (!loadQuestions().length) { socket.emit('errmsg', 'No hay preguntas en el banco. Agrégalas en el editor.'); return; }
    room.phase = 'race';
    broadcast(room);
  });

  socket.on('race:nextQuestion', () => {
    const room = rooms[myRoom];
    if (room && isHost) serveQuestion(room);
  });

  socket.on('race:answer', ({ choice }) => {
    const room = rooms[myRoom];
    if (room && myId) registerAnswer(room, myId, choice);
  });

  socket.on('race:reset', () => {
    const room = rooms[myRoom];
    if (!room || !isHost) return;
    clearTimeout(room.timer);
    room.phase = 'lobby'; room.current = null; room.champion = null;
    room.usedQ.clear(); room.qCount = 0;
    room.players.forEach(p => { p.round = 0; p.correct = 0; p.totalMs = 0; });
    broadcast(room);
  });

  socket.on('race:reclaim', ({ code }, cb) => {
    const room = rooms[code];
    if (!room) return cb && cb({ error: 'Sala no encontrada' });
    room.hostId = socket.id; isHost = true; myRoom = code;
    socket.join(code);
    cb && cb({ ok: true, state: state(room) });
    broadcast(room);
  });

  socket.on('disconnect', () => {
    const room = rooms[myRoom];
    if (!room) return;
    if (isHost) {
      // la sala vive 10 min más por si el profe recarga la página
      setTimeout(() => { if (rooms[myRoom] && rooms[myRoom].hostId === socket.id) delete rooms[myRoom]; }, 10 * 60 * 1000);
    } else if (myId) {
      const p = room.players.find(p => p.id === myId);
      if (p) p.socketId = null;
      broadcast(room);
    }
  });
});

server.listen(PORT, () => {
  console.log('🏆 Carrera al Mundial lista en http://localhost:' + PORT);
});
