import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { PoseLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';

const socket = io();
const $ = id => document.getElementById(id);
const video = $('cam'), ui = $('ui');
let room, model, gun, scanTarget, targets = [], phase = '', sigs = {}, tracks = [];

// ---------- UI helpers ----------
function el(tag, text, onclick) {
  const e = document.createElement(tag);
  e.textContent = text;
  if (onclick) e.onclick = onclick;
  ui.appendChild(e);
  return e;
}
const clear = () => ui.replaceChildren();

// ---------- 1. Camera permission ----------
function askCamera() {
  clear();
  el('p', 'This game needs your camera.');
  el('button', 'Allow camera', async () => {
    try {
      video.srcObject = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } }
      });
      await video.play();
      home();
    } catch { el('p', 'Camera blocked. Allow it in browser settings, and use https.'); }
  });
}

// ---------- 2. Create / join ----------
function home() {
  clear();
  el('button', 'Play IRL', () => {
    clear();
    const name = el('input', ''); name.placeholder = 'Your name';
    el('button', 'Create server', () => { unlockAudio(); socket.emit('create', name.value); });
    const code = el('input', ''); code.placeholder = 'Room code';
    el('button', 'Join server', () => { unlockAudio(); socket.emit('join', { code: code.value, name: name.value }); });
  });
}

// ---------- 3. Lobby, guns, scan ----------
socket.on('room', r => {
  room = r;
  const me = r.players[socket.id];
  if (r.state === 'lobby') {
    phase = 'lobby'; clear();
    el('p', `Room ${r.code}`);
    el('p', Object.values(r.players).map(p => p.name).join(', '));
    if (r.host === socket.id) el('button', 'Start game', () => socket.emit('start'));
    else el('p', 'Waiting for host...');
  } else if (r.state === 'setup') {
    if (phase === 'lobby') { phase = 'guns'; loadModel(); gunMenu(); }
    else if (phase === 'scan' && !me.ready) scanMenu();
  } else if (r.state === 'play') {
    if (phase !== 'play') playScreen();
    updateHud();
  }
});

function gunMenu() {
  clear();
  el('p', 'Choose your gun (all do equal damage)');
  Object.keys(GUNS).forEach(n => {
    const b = el('button', n, () => {
      showGun(n);
      [...ui.children].forEach(c => c.classList.remove('on'));
      b.classList.add('on');
      next.disabled = false;
    });
  });
  const next = el('button', 'Next: scan players', () => { phase = 'scan'; scanMenu(); });
  next.disabled = true;
}

function scanMenu() {
  clear();
  $('cross').hidden = false;
  const others = Object.entries(room.players).filter(([id]) => id !== socket.id);
  el('p', 'Pick a name, aim at their shirt, press Scan');
  others.forEach(([id, p]) => {
    const b = el('button', (sigs[id] ? '✓ ' : '') + p.name, () => { scanTarget = id; scanMenu(); });
    if (scanTarget === id) b.className = 'on';
  });
  el('button', 'Scan', () => {
    const t = targets.find(t => t.aimed && t.sig);
    if (!scanTarget || !t) { $('tag').textContent = 'Aim at a player first'; return; }
    sigs[scanTarget] = t.sig;
    tracks = [];
    scanMenu();
  });
  el('button', 'Ready', () => {
    socket.emit('ready');
    phase = 'wait'; clear(); el('p', 'Waiting for others...');
  }).disabled = !others.every(([id]) => sigs[id]);
}

// ---------- 4. Game ----------
let hud;
function playScreen() {
  phase = 'play'; clear(); $('cross').hidden = false;
  hud = el('p', '');
  const fire = el('button', 'FIRE');
  fire.onpointerdown = shoot;
  el('p', 'Spread out! Guns unlock in 5 seconds.');
}
const updateHud = () => hud.textContent = `HP ${Math.max(0, room.players[socket.id].hp)}`;

let lastShot = 0;
function shoot() {
  if (room.players[socket.id].hp <= 0 || performance.now() - lastShot < 250) return;
  lastShot = performance.now();
  beep(120);
  if (gun) gun.position.x = 0.25; // recoil
  const t = targets.find(t => t.aimed && t.id);
  socket.emit('shot', t?.id);
}
socket.on('hitmark', () => { $('cross').textContent = '✖'; setTimeout(() => $('cross').textContent = '+', 150); });
socket.on('hurt', () => { beep(60); navigator.vibrate?.(200); });
socket.on('over', winner => {
  phase = 'over'; clear();
  el('p', `${winner} wins!`);
  el('button', 'Play again', () => location.reload());
});
socket.on('oops', msg => el('p', msg));
socket.on('disconnect', () => { phase = 'over'; clear(); el('button', 'Disconnected. Reload', () => location.reload()); });

// ---------- Sound ----------
let audio;
function unlockAudio() { audio ||= new AudioContext(); audio.resume(); }
function beep(freq) {
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.3, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.01, audio.currentTime + 0.12);
  o.connect(g).connect(audio.destination);
  o.start(); o.stop(audio.currentTime + 0.12);
}

// ---------- 3D guns (original low-poly) ----------
// [length, height, z position, y position, colour]
const GUNS = {
  AKM:   [[1.6,.3,0,0,0x333333],[1.1,.1,-1.3,.05,0x222222],[.7,.25,1.1,-.08,0x8b5a2b],[.25,.6,-.2,-.4,0x222222]],
  M416:  [[1.6,.3,0,0,0x2b2b2b],[1,.12,-1.2,.02,0x111111],[.7,.3,1.1,-.05,0x1a1a1a],[.22,.55,-.3,-.38,0x444444],[.6,.1,0,.23,0x111111]],
  AWM:   [[1.8,.28,0,0,0x4b5d32],[1.8,.09,-1.8,.04,0x222222],[.8,.35,1.2,-.08,0x4b5d32],[.9,.18,0,.3,0x111111]],
  UMP45: [[1.3,.38,0,0,0x3a3a3a],[.4,.14,-.8,.03,0x111111],[.6,.2,.9,.02,0x222222],[.24,.7,-.3,-.5,0x1a1a1a]]
};
const canvas = $('gun');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, canvas.clientWidth / canvas.clientHeight, 0.1, 20);
camera.position.z = 5;
const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(-2, 3, 2);
scene.add(sun, new THREE.AmbientLight(0xffffff, 1.2));

function showGun(name) {
  if (gun) scene.remove(gun);
  gun = new THREE.Group();
  const add = (w, h, d, y, z, color) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
    m.position.set(0, y, z); gun.add(m);
  };
  GUNS[name].forEach(([len, h, z, y, c]) => add(.2, h, len, y, z, c));
  add(.18, .5, .22, -.35, .45, 0x222222); // grip
  gun.rotation.set(0.05, 0.45, 0);
  scene.add(gun);
}

// ---------- Detection and tracking ----------
async function loadModel() {
  if (model) return;
  const files = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
  const make = delegate => PoseLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task',
      delegate
    },
    runningMode: 'VIDEO', numPoses: 3, outputSegmentationMasks: true
  });
  model = await make('GPU').catch(() => make('CPU'));
}

const small = document.createElement('canvas');
small.width = 160; small.height = 160;
const ctx = small.getContext('2d', { willReadFrequently: true });

// Colour histogram of visible torso pixels: 12 hues + black, grey, white
function signature(pose, mask, mw, mh) {
  const torso = [11, 12, 23, 24].map(i => pose[i]);
  const xs = torso.map(p => p.x), ys = torso.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const img = ctx.getImageData(0, 0, 160, 160).data;
  const hist = new Array(15).fill(0);
  let n = 0;
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
    const x = x0 + (x1 - x0) * (i + .5) / 20, y = y0 + (y1 - y0) * (j + .5) / 20;
    if (x < 0 || x >= 1 || y < 0 || y >= 1 || mask[(y * mh | 0) * mw + (x * mw | 0)] < .5) continue;
    const k = ((y * 160 | 0) * 160 + (x * 160 | 0)) * 4;
    const r = img[k], g = img[k + 1], b = img[k + 2];
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let bin;
    if (max < 50) bin = 12;
    else if (d / max < .2) bin = max > 170 ? 14 : 13;
    else {
      const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
      bin = Math.floor((h + 6) % 6 * 2);
    }
    hist[bin]++; n++;
  }
  return n > 30 ? hist.map(v => v / n) : null;
}

function identify(sig, x, y) {
  let id = null, best = 0.5;
  if (sig) for (const [pid, ref] of Object.entries(sigs)) {
    const score = sig.reduce((sum, v, i) => sum + Math.min(v, ref[i]), 0);
    if (score > best && room.players[pid]) { best = score; id = pid; }
  }
  // Torso hidden: briefly remember who was at this spot
  if (!id && !sig) id = tracks.find(t => Math.hypot(t.x - x, t.y - y) < .12 && performance.now() - t.time < 1000)?.id;
  else if (id) {
    tracks = tracks.filter(t => t.id !== id);
    tracks.push({ id, x, y, time: performance.now() });
  }
  return id;
}

function detect() {
  ctx.drawImage(video, 0, 0, 160, 160);
  model.detectForVideo(video, performance.now(), result => {
    targets = result.landmarks.map((pose, i) => {
      const m = result.segmentationMasks[i];
      const mask = m.getAsFloat32Array(), w = m.width, h = m.height;
      const aimed = mask[(h >> 1) * w + (w >> 1)] > 0.6; // visible body at crosshair
      const sig = signature(pose, mask, w, h);
      const x = (pose[11].x + pose[12].x) / 2, y = (pose[11].y + pose[12].y) / 2;
      const torsoPx = Math.hypot(
        (x - (pose[23].x + pose[24].x) / 2) * video.videoWidth,
        (y - (pose[23].y + pose[24].y) / 2) * video.videoHeight);
      // Rough estimate: 0.5 m torso, typical phone lens
      const dist = 0.5 * 0.8 * Math.max(video.videoWidth, video.videoHeight) / torsoPx;
      return { aimed, sig, dist, id: identify(sig, x, y) };
    });
  });
  const t = targets.find(t => t.aimed);
  $('cross').style.color = t ? '#f33' : '#fff';
  $('tag').textContent = t ? `${room.players[t.id]?.name || 'Unknown'} ~${t.dist.toFixed(0)} m` : '';
}

let lastDetect = 0, lastFrame = -1;
function loop(now) {
  requestAnimationFrame(loop);
  const active = ['scan', 'play'].includes(phase);
  if (active && model && now - lastDetect > 66 && video.currentTime !== lastFrame) {
    lastDetect = now; lastFrame = video.currentTime;
    detect();
  }
  if (gun) gun.position.x *= 0.85;
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
askCamera();