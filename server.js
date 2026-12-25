import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';

const app = express();
app.use(express.static('public'));
const http = createServer(app);
const io = new Server(http);
const rooms = {};

const send = r => io.to(r.code).emit('room', {
  code: r.code, host: r.host, state: r.state, players: r.players
});

function check(r) {
  const list = Object.values(r.players);
  if (r.state === 'setup' && list.every(p => p.ready)) {
    r.state = 'play';
    r.startAt = Date.now() + 5000; // time to spread out
  }
  if (r.state === 'play') {
    const alive = list.filter(p => p.hp > 0);
    if (alive.length <= 1) {
      r.state = 'over';
      io.to(r.code).emit('over', alive[0]?.name || 'Nobody');
    }
  }
  send(r);
}

io.on('connection', s => {
  let r;
  const enter = (room, name) => {
    r = room;
    s.join(r.code);
    r.players[s.id] = { name: String(name || 'Player').slice(0, 12), hp: 100, ready: false, last: 0 };
    send(r);
  };

  s.on('create', name => {
    if (r) return;
    let code;
    do code = Math.random().toString(36).slice(2, 6).toUpperCase(); while (rooms[code]);
    rooms[code] = { code, host: s.id, state: 'lobby', players: {} };
    enter(rooms[code], name);
  });

  s.on('join', ({ code, name } = {}) => {
    if (r) return;
    const room = rooms[String(code).toUpperCase()];
    if (!room || room.state !== 'lobby') return s.emit('oops', 'Room not found or already started');
    enter(room, name);
  });

  s.on('start', () => {
    if (r?.host !== s.id || r.state !== 'lobby') return;
    if (Object.keys(r.players).length < 2) return s.emit('oops', 'Need at least 2 players');
    r.state = 'setup';
    send(r);
  });

  s.on('ready', () => {
    if (r?.state !== 'setup') return;
    r.players[s.id].ready = true;
    check(r);
  });

  // Damage and fire rate are decided here, the same for every gun
  s.on('shot', target => {
    if (r?.state !== 'play' || Date.now() < r.startAt) return;
    const me = r.players[s.id], them = r.players[target];
    if (me.hp <= 0 || Date.now() - me.last < 230) return;
    me.last = Date.now();
    if (!them || target === s.id || them.hp <= 0) return;
    them.hp -= 20;
    io.to(target).emit('hurt');
    s.emit('hitmark');
    check(r);
  });

  s.on('disconnect', () => {
    if (!r) return;
    delete r.players[s.id];
    const ids = Object.keys(r.players);
    if (!ids.length) return delete rooms[r.code];
    if (r.host === s.id) r.host = ids[0];
    check(r);
  });
});

http.listen(process.env.PORT || 3000, () => console.log('Running on port 3000'));