import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const socket = io();
const $ = id => document.getElementById(id);
const video = $('cam');
let room, phase = 'menu', colours = {}, pick, target = null, gunName, gun, aiming = false;
let ammo = 30, reloading = false, lastShot = 0, startTime = 0;

const show = id => ['menu','lobby','guns','scan','hud'].forEach(s => $(s).hidden = s !== id);
let msgTimer;
function msg(text) { $('msg').textContent = text; clearTimeout(msgTimer); msgTimer = setTimeout(() => $('msg').textContent = '', 3000); }

// ---------- Menu ----------
$('allow').onclick = async () => {
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    await video.play();
    $('allow').hidden = true; $('join').hidden = false;
  } catch { msg('Camera blocked. Allow it in browser settings.'); }
};
let audio;
const unlock = () => { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); };
function beep(freq) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.type = 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(.3, t); g.gain.exponentialRampToValueAtTime(.01, t + .12);
  o.connect(g).connect(audio.destination); o.start(); o.stop(t + .12);
}
$('create').onclick = () => { unlock(); socket.emit('create', $('name').value); };
$('joinBtn').onclick = () => { unlock(); socket.emit('join', { code: $('code').value.trim(), name: $('name').value }); };
$('start').onclick = () => socket.emit('start');

// ---------- Server messages ----------
socket.on('room', r => {
  room = r;
  const me = r.players[socket.id];
  if (r.state === 'lobby') {
    phase = 'lobby'; show('lobby');
    $('roomCode').textContent = r.code;
    $('list').textContent = Object.values(r.players).map(p => p.name).join(' • ');
    $('start').hidden = r.host !== socket.id;
  } else if (r.state === 'setup') {
    if (phase === 'lobby') { phase = 'guns'; show('guns'); }
    else if (phase === 'scan') drawTargets();
  } else if (r.state === 'play') {
    if (phase !== 'play') { phase = 'play'; show('hud'); startTime = Date.now() + 5000; msg('Spread out! Fire unlocks in 5 seconds'); drawAmmo(); }
    $('me').textContent = 'CALLSIGN: ' + me.name;
    $('hp').textContent = me.hp + ' HP';
    $('fill').style.width = me.hp / 2 + '%';
  }
});
socket.on('oops', msg);
socket.on('hitmark', () => { $('cross').classList.add('hit'); setTimeout(() => $('cross').classList.remove('hit'), 150); });
socket.on('hurt', () => { beep(60); navigator.vibrate?.(200); msg('YOU ARE HIT'); });
function end(title) {
  phase = 'over'; show('menu');
  $('join').hidden = true; $('allow').hidden = false;
  $('allow').textContent = title + ' — PLAY AGAIN';
  $('allow').onclick = () => location.reload();
}
socket.on('over', name => end(name + ' WINS'));
socket.on('disconnect', () => end('DISCONNECTED'));

// ---------- Guns ----------
const canvas = $('gun');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 2, .1, 20);
camera.position.z = 5;
const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.position.set(-2, 3, 2);
scene.add(sun, new THREE.AmbientLight(0xffffff, 1.3));
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

function material(base, line, metalness) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = line;
  for (let i = 0; i < 220; i++) {
    const x = Math.random() * 128, y = Math.random() * 128;
    g.globalAlpha = Math.random() * .5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 10 + Math.random() * 40, y + Math.random() * 3); g.stroke();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, metalness, roughness: .45 });
}
const steel = material('#3a3f45', '#aab2bb', .5);
const black = material('#1c1e21', '#666a70', .3);
const wood = material('#8a5126', '#3d1f0b', 0);
const green = material('#4d5e34', '#27301a', .1);

function add(geometry, mat, y, z, tilt = 0) {
  const m = new THREE.Mesh(geometry, mat);
  m.position.set(0, y, z); m.rotation.x = tilt; gun.add(m);
}
const box = (w, h, len, y, z, mat, tilt) => add(new THREE.BoxGeometry(w, h, len), mat, y, z, tilt);
const tube = (r, len, y, z, mat) => add(new THREE.CylinderGeometry(r, r, len, 20), mat, y, z, Math.PI / 2);

const GUNS = {
  AKM() {
    box(.22,.3,1.3,0,0,steel); box(.24,.2,.7,-.02,-.95,wood); tube(.05,1.1,.02,-1.8,black);
    tube(.04,.7,.14,-1.4,steel); box(.04,.18,.06,.14,-2.3,black);
    box(.17,.35,.28,-.3,-.2,black,.2); box(.17,.35,.28,-.6,-.32,black,.5);
    box(.18,.45,.2,-.33,.45,wood,-.3); box(.2,.28,.85,-.08,1.05,wood,.1);
  },
  M416() {
    box(.22,.32,1.3,0,0,black); box(.27,.27,.8,.01,-1,steel); tube(.055,.8,.01,-1.75,black); tube(.08,.2,.01,-2.2,steel);
    for (let i = 0; i < 12; i++) box(.12,.05,.08,.19,.5 - i * .16,steel);
    box(.17,.6,.3,-.43,-.25,steel,.15); box(.18,.45,.2,-.34,.4,black,-.3);
    tube(.07,.5,0,.9,steel); box(.18,.35,.4,-.05,1.25,black);
    tube(.1,.25,.33,.05,black);
  },
  AWM() {
    box(.26,.3,1.8,-.03,0,green); tube(.06,1.8,.04,-1.75,black); tube(.09,.25,.04,-2.7,steel);
    tube(.1,1,.35,0,black); tube(.15,.22,.35,-.55,black); tube(.13,.2,.35,.55,black);
    box(.08,.15,.1,.19,-.25,steel); box(.08,.15,.1,.19,.25,steel);
    box(.17,.3,.3,-.3,-.25,black); box(.18,.45,.22,-.33,.5,green,-.35); box(.24,.4,.7,-.1,1.2,green);
  },
  UMP45() {
    box(.25,.4,1.2,0,0,black); tube(.09,.45,.04,-.8,steel); box(.12,.06,1,.23,0,steel);
    box(.18,.7,.24,-.5,-.3,steel); box(.19,.45,.2,-.38,.35,black,-.25);
    box(.1,.08,.8,.1,.95,steel); box(.1,.08,.8,-.2,.95,steel,.15); box(.18,.45,.1,-.07,1.35,black);
  }
};

function makeGun(name) {
  if (gun) scene.remove(gun);
  gun = new THREE.Group();
  GUNS[name]();
  gun.position.set(1.3, -.9, 0);
  scene.add(gun);
}
Object.keys(GUNS).forEach(name => {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => {
    gunName = name; makeGun(name); $('next').disabled = false;
    [...$('gunList').children].forEach(c => c.classList.toggle('on', c === b));
  };
  $('gunList').appendChild(b);
});
$('next').onclick = () => { phase = 'scan'; show('scan'); drawTargets(); };

// ---------- Colour tracking ----------
$('scanBtn').textContent = 'SCAN';
const small = document.createElement('canvas');
const ctx = small.getContext('2d', { willReadFrequently: true });
function frame() {
  if (!video.videoWidth) return null;
  const w = 160, h = Math.round(160 * video.videoHeight / video.videoWidth);
  if (small.height !== h || small.width !== w) { small.width = w; small.height = h; }
  ctx.drawImage(video, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h).data, w, h };
}
function hsv(r, g, b) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max / 255 };
}
const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const kind = c => c.v < .2 ? 'black' : c.s >= .2 ? 'colour' : c.v > .65 ? 'white' : 'grey';
function same(p, ref) {
  if (ref.kind === 'black') return p.v < .23;
  if (ref.kind === 'white') return p.s < .22 && p.v > .6;
  if (ref.kind === 'grey') return p.s < .22 && Math.abs(p.v - ref.v) < .15;
  return p.v > .12 && p.s > Math.max(.15, ref.s * .5) && hueGap(p.h, ref.h) < 18;
}

$('scanBtn').onclick = () => {
  const f = frame();
  if (!f || !pick) return msg('Pick a player first');
  const rs = [], gs = [], bs = [];
  for (let y = (f.h >> 1) - 7; y < (f.h >> 1) + 7; y++)
    for (let x = 73; x < 87; x++) {
      const i = (y * f.w + x) * 4;
      rs.push(f.data[i]); gs.push(f.data[i + 1]); bs.push(f.data[i + 2]);
    }
  const mid = a => a.sort((m, n) => m - n)[a.length >> 1];
  const c = hsv(mid(rs), mid(gs), mid(bs));
  c.kind = kind(c);
  if (Object.entries(colours).some(([id, o]) => id !== pick && room.players[id] && o.kind === c.kind && (c.kind !== 'colour' || hueGap(o.h, c.h) < 30)))
    return msg('Too similar to another player');
  colours[pick] = c;
  msg(c.kind === 'colour' ? 'Scanned!' : `Scanned ${c.kind}. It may lock on walls or shadows`);
  drawTargets();
};
function drawTargets() {
  const others = Object.entries(room.players).filter(([id]) => id !== socket.id);
  $('targets').replaceChildren(...others.map(([id, p]) => {
    const b = document.createElement('button');
    b.textContent = (colours[id] ? '✓ ' : '') + p.name;
    if (id === pick) b.className = 'on';
    b.onclick = () => { pick = id; drawTargets(); };
    return b;
  }));
  $('ready').disabled = !others.every(([id]) => colours[id]);
}
$('ready').onclick = () => { $('ready').disabled = true; msg('Waiting for others...'); socket.emit('ready'); };

function track() {
  const f = frame();
  if (!f) return null;
  const { data, w, h } = f;
  const at = i => hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const centre = (h >> 1) * w + (w >> 1);
  for (const offset of [0, -1, 1, -w, w]) {
    const start = centre + offset, pixel = at(start);
    const hit = Object.entries(colours).find(([id, c]) => room.players[id]?.hp > 0 && same(pixel, c));
    if (!hit) continue;
    const [id, c] = hit, seen = new Set([start]), stack = [start];
    let left = w, right = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % w;
      left = Math.min(left, x); right = Math.max(right, x);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < w * h && !seen.has(j) && same(at(j), c)) { seen.add(j); stack.push(j); }
    }
    if (seen.size < 12 || seen.size > w * h * .5) continue;
    return { id, dist: .32 * .8 * Math.max(w, h) / (right - left + 1) };
  }
  return null;
}
// ---------- Shooting ----------
function drawAmmo() { $('ammo').textContent = `${gunName} // ${reloading ? 'RELOADING' : ammo + ' / 30'}`; }
function reload() {
  if (reloading || ammo === 30) return;
  reloading = true; drawAmmo();
  setTimeout(() => { ammo = 30; reloading = false; drawAmmo(); }, 2000);
}
$('reload').onclick = reload;
$('aim').onpointerdown = () => {
  aiming = !aiming;
  video.classList.toggle('zoom', aiming);
  $('aim').classList.toggle('on', aiming);
};
$('fire').onpointerdown = () => {
  if (phase !== 'play' || Date.now() < startTime || reloading || room.players[socket.id].hp <= 0) return;
  if (performance.now() - lastShot < 250) return;
  if (!ammo) return reload();
  lastShot = performance.now();
  ammo--; drawAmmo(); beep(120);
  if (gun) gun.position.z = .35;
  target = track();
  socket.emit('shot', target?.id);
  if (!ammo) reload();
};

setInterval(() => {
  if (phase !== 'play') return;
  const s = Math.max(0, Math.floor((Date.now() - startTime) / 1000));
  $('time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const t = Date.now();
  socket.emit('beat', () => $('ping').textContent = Date.now() - t);
}, 1000);

let lastTrack = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (phase === 'play' && now - lastTrack > 50) {
    lastTrack = now; target = track();
    $('cross').classList.toggle('lock', !!target);
    $('tag').textContent = target ? `${room.players[target.id].name} • RNG ~${target.dist.toFixed(0)}m` : '';
  }
  if (gun) {
    gun.visible = ['guns', 'play'].includes(phase);
    gun.position.x += ((aiming ? 0 : 1.3) - gun.position.x) * .2;
    gun.position.y += ((aiming ? -.75 : -.9) - gun.position.y) * .2;
    gun.position.z *= .8;
    gun.rotation.y += ((phase === 'guns' ? 1.2 : aiming ? 0 : .25) - gun.rotation.y) * .2;
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
