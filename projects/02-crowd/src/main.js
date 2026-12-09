import * as THREE from 'three';
import csvText from '../data/footfall.csv?raw';
import { PAL, setLineResolution } from './materials.js';
import { buildWorld, updateWorld } from './world.js';
import { Crowd } from './crowd.js';
import { HUD } from './hud.js';
import { Footfall } from './footfall.js';

// ---------------- config ----------------
const q = new URLSearchParams(location.search);
const CAPTURE = q.has('capture');
const SEED = Number(q.get('seed') ?? 20261208);
const W = Number(q.get('w') ?? 1920), H = Number(q.get('h') ?? 1080);
const SS = Number(q.get('ss') ?? (CAPTURE ? 2 : Math.min(2, devicePixelRatio)));
export const FPS = 30, FRAMES = 360;        // 12 s
const START_HOUR = 5;                       // the 24h day starts at 05:00
const VIEW_HALF_H = 40;                     // ortho half-height in world units at zoom 1
export const LAYER_NAMES = ['L0_ground', 'L1_decks', 'L2_crowd', 'L3_tubes_roofs', 'L4_hud'];

// ---------------- renderer ----------------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(SS);
renderer.setSize(W, H, false);
renderer.autoClear = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const paper = new THREE.Color(PAL.paper);
setLineResolution(W * SS, H * SS);
if (!CAPTURE) fitCanvas();

// ---------------- scene ----------------
const scene = new THREE.Scene();
const layers = {};
for (const name of LAYER_NAMES.slice(0, 4)) { layers[name] = new THREE.Group(); layers[name].name = name; scene.add(layers[name]); }
const world = buildWorld(SEED, layers);
const crowd = new Crowd(world.agents);
layers.L2_crowd.add(crowd.mesh);
const footfall = new Footfall(csvText);
const hud = new HUD(footfall);

// ---------------- iso camera ----------------
// True isometric: look down the (-1,-1,-1) diagonal. Elevation = atan(1/sqrt2) = 35.264 deg,
// azimuth 45 deg, so the three world axes are foreshortened equally.
const aspect = W / H;
const camera = new THREE.OrthographicCamera(-VIEW_HALF_H * aspect, VIEW_HALF_H * aspect, VIEW_HALF_H, -VIEW_HALF_H, 1, 2000);
const ISO = new THREE.Vector3(1, 1, 1).normalize();
const T0 = new THREE.Vector3(-26, 0, 26), T1 = new THREE.Vector3(24, 9, -24);
const target = new THREE.Vector3();
const easeInOut = (p) => 0.5 - 0.5 * Math.cos(Math.PI * p);
function updateCamera(t) {
  const p = easeInOut(t / (FRAMES / FPS));
  target.lerpVectors(T0, T1, p);
  camera.position.copy(target).addScaledVector(ISO, 600);
  camera.lookAt(target);
  camera.zoom = 1.0 + 0.1 * p;              // slow push-in while panning/rising
  camera.updateProjectionMatrix();
}

// ---------------- frame-indexed state ----------------
// Everything below is a pure function of the frame number n.
let lastPeople = 0;
function setState(n) {
  const t = n / FPS;
  const hour = (START_HOUR + (n / FRAMES) * 24) % 24;
  const dens = footfall.sample(hour);
  updateWorld(world, t);
  lastPeople = crowd.update(t, dens);
  updateCamera(t);
  hud.draw(hour, dens, lastPeople);
  return { t, hour, dens };
}

function renderFrame(n) {
  const s = setState(n);
  renderer.setClearColor(paper, 1);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(hud.scene, hud.camera);
  return { hour: s.hour, people: lastPeople };
}

// Layer pass: other layers are drawn depth-only (invisible occluders), so each
// layer PNG contains exactly the pixels of that layer visible in the full frame.
const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const outlineObjs = [];
scene.traverse((o) => { if (o.userData.kind) outlineObjs.push(o); });
function renderLayer(n, name) {
  setState(n);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  if (name === 'L4_hud') { renderer.render(hud.scene, hud.camera); return; }
  // pass 1: occluders
  for (const k in layers) layers[k].visible = k !== name;
  for (const o of outlineObjs) o.visible = false;
  scene.overrideMaterial = depthOnly;
  renderer.render(scene, camera);
  // pass 2: the layer itself
  scene.overrideMaterial = null;
  for (const o of outlineObjs) o.visible = true;
  for (const k in layers) layers[k].visible = k === name;
  renderer.render(scene, camera);
  for (const k in layers) layers[k].visible = true;
}

// Downsample the supersampled drawing buffer to the output size and encode PNG.
const out = document.createElement('canvas');
out.width = W; out.height = H;
const octx = out.getContext('2d');
function grab() {
  octx.clearRect(0, 0, W, H);
  octx.imageSmoothingEnabled = true; octx.imageSmoothingQuality = 'high';
  octx.drawImage(canvas, 0, 0, W, H);
  return out.toDataURL('image/png');
}

window.renderFrame = renderFrame;
window.captureFrame = (n) => { renderFrame(n); return grab(); };
window.captureLayer = (n, name) => { renderLayer(n, name); return grab(); };
window.sceneInfo = { frames: FRAMES, fps: FPS, width: W, height: H, layers: LAYER_NAMES, agents: world.agents.length, modules: world.modules.length };
window.__ready = true;

// ---------------- live preview ----------------
function fitCanvas() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${W * s}px`; canvas.style.height = `${H * s}px`;
}
if (!CAPTURE) {
  addEventListener('resize', fitCanvas);
  let frame = Number(q.get('frame') ?? 0);
  const still = q.has('frame');
  const tick = () => {
    renderFrame(frame);
    if (!still) frame = (frame + 1) % FRAMES;  // frame counter, not wall-clock time
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
