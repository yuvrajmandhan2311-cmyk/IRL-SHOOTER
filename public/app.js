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
const GUNS = {
  AKM:   [[1.6,.3,0,0,0x333333],[1.1,.1,-1.3,.05,0x222222],[.7,.25,1.1,-.08,0x8b5a2b],[.25,.6,-.2,-.4,0x222222]],
  M416:  [[1.6,.3,0,0,0x2b2b2b],[1,.12,-1.2,.02,0x111111],[.7,.3,1.1,-.05,0x1a1a1a],[.22,.55,-.3,-.38,0x555555],[.6,.1,0,.23,0x111111]],
  AWM:   [[1.8,.28,0,0,0x4b5d32],[1.8,.09,-1.8,.04,0x222222],[.8,.35,1.2,-.08,0x4b5d32],[.9,.18,0,.3,0x111111]],
  UMP45: [[1.3,.38,0,0,0x3a3a3a],[.4,.14,-.8,.03,0x111111],[.6,.2,.9,.02,0x222222],[.24,.7,-.3,-.5,0x1a1a1a]]
};
const canvas = $('gun');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 2, .1, 20);
camera.position.z = 5;
const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(-2, 3, 2);
scene.add(sun, new THREE.AmbientLight(0xffffff, 1.2));
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

function makeGun(name) {
  if (gun) scene.remove(gun);
  gun = new THREE.Group();
  const add = (w, h, d, y, z, c) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: c, metalness: .3, roughness: .5 }));
    m.position.set(0, y, z); gun.add(m);
  };
  GUNS[name].forEach(([len, h, z, y, c]) => add(.2, h, len, y, z, c));
  add(.18, .5, .22, -.35, .45, 0x222222);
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

// ---------- Bag colour tracking ----------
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
const same = (p, ref) => p.s > .35 && p.v > .2 && hueGap(p.h, ref.h) < 14;

$('scanBtn').onclick = () => {
  const f = frame();
  if (!f || !pick) return msg('Pick a player first');
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = (f.h >> 1) - 5; y < (f.h >> 1) + 5; y++)
    for (let x = 75; x < 85; x++) {
      const i = (y * f.w + x) * 4;
      r += f.data[i]; g += f.data[i + 1]; b += f.data[i + 2]; n++;
    }
  const c = hsv(r / n, g / n, b / n);
  if (c.s < .45 || c.v < .25) return msg('Colour too dull. Use something bright');
  if (Object.entries(colours).some(([id, o]) => id !== pick && room.players[id] && hueGap(o.h, c.h) < 30))
    return msg('Too similar to another player');
  colours[pick] = c; msg('Scanned!'); drawTargets();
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
    // Grow the colour patch to find its size
    const [id, c] = hit, seen = new Set([start]), stack = [start];
    let left = w, right = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % w;
      left = Math.min(left, x); right = Math.max(right, x);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < w * h && !seen.has(j) && same(at(j), c)) { seen.add(j); stack.push(j); }
    }
    if (seen.size < 12 || seen.size > w * h * .5) continue; // tiny speck or huge wall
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
