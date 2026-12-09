import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

// ART_DIRECTION.md palette
export const PAL = {
  paper: '#F4F1EA', ink: '#111111', coral: '#E8546A', coralLight: '#F28C98',
  teal: '#7FD3D0', ochre: '#E8C26A', ice: '#D6E4EC', slate: '#5B7A93',
  salmon: '#E7836B', trussPink: '#E7A1C3', grid: '#B9B9B9', white: '#FFFFFF',
};

// ---------------------------------------------------------------------------
// Toon shader: flat, posterised "ink drawing" shading. One light direction,
// quantised to a few tones, so tops read as the pure palette colour and the
// two visible iso side faces get two darker steps. Optional extras:
//   uGrid  - anti-aliased floor-plan grid on upward faces (world-space)
//   uBand  - banded segments + black rings along a tube's length (uv.x)
// Works for Mesh and InstancedMesh (instanceMatrix / instanceColor).
// ---------------------------------------------------------------------------
const TOON_VS = /* glsl */ `
varying vec3 vN; varying vec3 vP; varying vec3 vI; varying vec2 vUv;
void main() {
  vec4 p = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
    n = mat3(instanceMatrix) * n;
  #endif
  vI = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    vI = instanceColor;
  #endif
  vec4 wp = modelMatrix * p;
  vP = wp.xyz;
  vN = mat3(modelMatrix) * n;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const TOON_FS = /* glsl */ `
uniform vec3 uColor; uniform vec3 uColorB; uniform vec3 uInk; uniform vec3 uGridColor;
uniform float uGrid; uniform float uGridAlpha;
uniform float uBand; uniform float uLen; uniform float uRing; uniform float uOffset;
varying vec3 vN; varying vec3 vP; varying vec3 vI; varying vec2 vUv;
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 L = normalize(vec3(0.42, 1.0, 0.18));
  float d = clamp(dot(n, L), 0.0, 1.0);
  float s = 0.42 + 0.58 * d;
  s = floor(s * 6.0 + 0.5) / 6.0;          // posterise: top=1.0, +X=0.67, +Z=0.5
  vec3 base = uColor;
  float ink = 0.0;
  if (uBand > 0.0) {
    float k = (vUv.x * uLen - uOffset) / uBand;
    base = mod(floor(k), 2.0) < 1.0 ? uColor : uColorB;
    float w = uRing / uBand;
    float aa = fwidth(k);
    ink = 1.0 - smoothstep(w, w + aa, fract(k));
  }
  vec3 c = base * vI * s;
  if (uGrid > 0.0 && n.y > 0.7) {
    vec2 g = vP.xz / uGrid;
    vec2 f = abs(fract(g - 0.5) - 0.5) / max(fwidth(g), vec2(1e-5));
    float line = 1.0 - min(min(f.x, f.y), 1.0);
    c = mix(c, uGridColor, line * uGridAlpha);
  }
  c = mix(c, uInk, ink);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const cache = new Map();
export function toon(color, opts = {}) {
  const { grid = 0, gridColor = PAL.grid, gridAlpha = 0.5, side = THREE.FrontSide, shared = true } = opts;
  const key = [color, grid, gridColor, gridAlpha, side].join('|');
  if (shared && cache.has(key)) return cache.get(key);
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uColorB: { value: new THREE.Color(opts.colorB || color) },
      uInk: { value: new THREE.Color(PAL.ink) },
      uGridColor: { value: new THREE.Color(gridColor) },
      uGrid: { value: grid }, uGridAlpha: { value: gridAlpha },
      uBand: { value: 0 }, uLen: { value: 1 }, uRing: { value: 0.1 }, uOffset: { value: 0 },
    },
    vertexShader: TOON_VS,
    fragmentShader: TOON_FS,
    side,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, // let ink lines win the depth test
  });
  if (shared) cache.set(key, m);
  return m;
}

// Banded conveyor-tube material (one per tube: own length + scroll offset).
export function bandMat(colorA, colorB, len, band = 2.2, ring = 0.14) {
  const m = toon(colorA, { colorB, shared: false });
  m.uniforms.uBand.value = band;
  m.uniforms.uLen.value = len;
  m.uniforms.uRing.value = ring;
  return m;
}

// Inverted hull: back faces pushed out along the normal, drawn in ink.
// Gives smooth objects (tubes) a constant-width silhouette outline.
export function hullMat(thick) {
  return new THREE.ShaderMaterial({
    uniforms: { uThick: { value: thick }, uInk: { value: new THREE.Color(PAL.ink) } },
    vertexShader: /* glsl */ `
      uniform float uThick;
      void main() {
        vec4 p = vec4(position + normal * uThick, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uInk;
      void main() { gl_FragColor = vec4(uInk, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
  });
}

// Screen-space "fat" ink lines (LineSegments2). Widths are in 1080p pixels and
// get rescaled to the real drawing-buffer size in setLineResolution().
export const LINES = {
  heavy: new LineMaterial({ color: PAL.ink, linewidth: 1.7, worldUnits: false }),
  light: new LineMaterial({ color: PAL.ink, linewidth: 0.9, worldUnits: false }),
};
LINES.heavy.userData.base = 1.7;
LINES.light.userData.base = 0.9;

export function setLineResolution(w, h) {
  for (const m of Object.values(LINES)) {
    m.resolution.set(w, h);
    m.linewidth = m.userData.base * (h / 1080);
  }
}
