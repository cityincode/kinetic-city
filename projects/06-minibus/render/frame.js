// Deterministic frame page: every frame is a pure function of its index.
import { layout, sceneSVG, heroPlacement, heroCSS } from '../src/scene.js';
import { buildClip, sceneState } from '../src/clip.js';

const q = new URLSearchParams(location.search);
const W = Number(q.get('w')) || 1920, H = Number(q.get('h')) || 1080;
const stage = document.getElementById('stage');
stage.style.width = `${W}px`; stage.style.height = `${H}px`;

const [data, anim] = await Promise.all([
  fetch('../data/hk-gmb-1.json').then((r) => r.json()),
  fetch('../assets/minibus.json').then((r) => r.json()),
]);
await document.fonts.load("16px 'JetBrains Mono'");
await document.fonts.load("16px 'Noto Sans TC'", '山頂');

const L = layout(data, W, H);
const clip = buildClip(data, L);
const heroEl = document.getElementById('hero');
const player = lottie.loadAnimation({ container: heroEl, renderer: 'svg', loop: false, autoplay: false, animationData: anim });
await new Promise((r) => (player.isLoaded ? r() : player.addEventListener('DOMLoaded', r)));

window.clipInfo = { frames: clip.frames.length, fps: clip.config.fps, w: W, h: H };
window.renderFrame = async (f) => {
  const fr = clip.frames[Math.max(0, Math.min(clip.frames.length - 1, f))];
  const st = sceneState(fr, clip.fixed, L, (LL, pos) => heroPlacement(LL, pos));
  document.getElementById('scene').innerHTML = sceneSVG(L, st);
  heroEl.style.transform = heroCSS(st.hero);
  heroEl.style.opacity = fr.opacity;
  player.goToAndStop(fr.lottieFrame, true);
  await new Promise((r) => requestAnimationFrame(() => r()));
  return fr;
};
await window.renderFrame(Number(q.get('f')) || 0);
window.frameReady = true;
