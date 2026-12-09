// The real ground: data/hk-central.json (made by scripts/fetch-data.mjs) and the maths that
// turns local metres (E = east, N = north, h = metres above HK Principal Datum) into world units.
import DATA from '../data/hk-central.json';

export { DATA };
export const S = 3;          // metres per world unit (figures are drawn ~3x life size so they read)
export const TERRACE = 6;    // terrain is drawn as terraces, one step per 6 m of real height

// Rotate the plan so that Central's dominant street grid (measured from building edges in
// fetch-data.mjs) lines up with the isometric axes. Of the four equivalent grid directions we
// take the one that puts the harbour in front of the camera (viewer roughly north of Central).
// The camera looks along -(1,0,1); with the mapping below the viewer stands on bearing ROT-45.
// VIEW_FROM = 330 deg: over the harbour, north-north-west of Central, looking up at the Peak.
const VIEW_FROM = 330;
const angDist = (p, q) => Math.abs(((p - q) % 360 + 540) % 360 - 180);
const b = DATA.gridBearingDeg;
export const ROT_DEG = [b, b + 90, b + 180, b + 270].reduce((best, c) => (angDist(c - 45, VIEW_FROM) < angDist(best - 45, VIEW_FROM) ? c : best)) % 360;
const ca = Math.cos((ROT_DEG * Math.PI) / 180), sa = Math.sin((ROT_DEG * Math.PI) / 180);
// world z runs along the grid bearing, world x along bearing-90. The matrix is its own inverse.
export const toWorld = (E, N) => [(-E * ca + N * sa) / S, (E * sa + N * ca) / S];
export const toLocal = (x, z) => [(-x * ca + z * sa) * S, (x * sa + z * ca) * S];
export const Y = (metres) => metres / S;

// ---------------------------------------------------------------------------
// Terrain. 10 m grid of real (bare earth) heights; water from the OSM coastline.
const T = DATA.terrain;
function cellAt(E, N) {
  const i = Math.floor((E - T.x0) / T.cell), j = Math.floor((N - T.y0) / T.cell);
  if (i < 0 || j < 0 || i >= T.nx || j >= T.ny) return -1;
  return j * T.nx + i;
}
export function isWaterLocal(E, N) { const c = cellAt(E, N); return c < 0 ? true : T.water[c] === 1; }
// Bilinear height in metres (water / no data -> 0).
export function elevLocal(E, N) {
  const fx = (E - T.x0) / T.cell - 0.5, fy = (N - T.y0) / T.cell - 0.5;
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
  const at = (ii, jj) => {
    ii = Math.min(T.nx - 1, Math.max(0, ii)); jj = Math.min(T.ny - 1, Math.max(0, jj));
    const k = jj * T.nx + ii;
    return T.water[k] ? 0 : (T.elev[k] ?? 0);
  };
  return (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty;
}
export const terraceOf = (m) => Math.max(0, Math.round(m / TERRACE)) * TERRACE;

// World-aligned terrace grid (so terrace steps are iso-axis aligned boxes).
export const TCELL = 10 / S;   // world units
export function makeTerraceGrid(bounds) {
  const { x0, x1, z0, z1 } = bounds;
  const nx = Math.ceil((x1 - x0) / TCELL), nz = Math.ceil((z1 - z0) / TCELL);
  const h = new Float32Array(nx * nz), wet = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const [E, N] = toLocal(x0 + (i + 0.5) * TCELL, z0 + (j + 0.5) * TCELL);
    const k = j * nx + i;
    wet[k] = isWaterLocal(E, N) ? 1 : 0;
    h[k] = wet[k] ? -1 : Y(terraceOf(elevLocal(E, N)));
  }
  const at = (x, z) => {
    const i = Math.floor((x - x0) / TCELL), j = Math.floor((z - z0) / TCELL);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return 0;
    return Math.max(0, h[j * nx + i]);
  };
  return { x0, z0, nx, nz, h, wet, at };
}

// ---------------------------------------------------------------------------
// Zones = nearest Transport Department detector (Voronoi in local metres).
export const DETECTORS = DATA.detectors;
export function zoneOfLocal(E, N) {
  let best = 0, bd = Infinity;
  DETECTORS.forEach((d, k) => { const dd = (d.local[0] - E) ** 2 + (d.local[1] - N) ** 2; if (dd < bd) { bd = dd; best = k; } });
  return best;
}

// ---------------------------------------------------------------------------
// Escalator centre line (local metres, lower end first).
export const ESCALATOR = DATA.escalator;
