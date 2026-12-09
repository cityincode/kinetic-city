import * as THREE from 'three';
import { PAL } from './materials.js';
import { escalatorDir } from './world.js';
import HOUSE from '../../../shared/house-style.json';
import monoUrl from '../../../shared/fonts/JetBrainsMono-VF.ttf?url';

// In-canvas HUD: a Canvas2D card uploaded as a texture onto a quad in a second
// (pixel-space) orthographic scene, rendered after the world. Because it lives
// inside the WebGL canvas, toDataURL captures include it.
const CW = 620, CH = 262, RES = 2, MARGIN = 44;
const MONO = `"${HOUSE.type.latin}", monospace`;   // JetBrains Mono for all Latin HUD text

// Canvas2D only uses a webfont once it has loaded: call (and await) before new HUD().
export async function loadHudFonts() {
  const face = new FontFace(HOUSE.type.latin, `url(${monoUrl})`, { weight: '100 800' });
  await face.load();
  document.fonts.add(face);
  await document.fonts.ready;
}

// tracked uppercase label (house style: titles uppercase, 0.08em)
function label(g, text, x, y, px, weight = 600) {
  g.font = `${weight} ${px}px ${MONO}`;
  g.letterSpacing = `${(0.08 * px).toFixed(2)}px`;
  g.fillText(text.toUpperCase(), x, y);
  g.letterSpacing = '0px';
}

export class HUD {
  constructor(footfall, traffic, world) {
    this.ff = footfall;
    this.world = world;
    // zone labels straight from the detector table: "AID04218  CONNAUGHT RD W FLYOVER WB"
    const short = (r) => r.replace(/ near .*? - /, ' ').replace('Road', 'RD').replace('West', 'W').replace('Flyover', 'FLYOVER')
      .replace('Eastbound', 'EB').replace('Westbound', 'WB').replace(/Northbound.*$/, 'NB').toUpperCase();
    this.names = traffic.detectors.map((d) => `${d.id}  ${short(d.road)}`);
    const dt = new Date(traffic.date + 'T00:00:00Z');
    this.date = dt.toUTCString().slice(0, 16).toUpperCase().replace(',', '');
    this.canvas = document.createElement('canvas');
    this.canvas.width = CW * RES; this.canvas.height = CH * RES;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearFilter; this.tex.generateMipmaps = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(0, 1920, 1080, 0, -1, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(CW, CH),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }));
    quad.position.set(MARGIN + CW / 2, MARGIN + CH / 2, 0);
    this.scene.add(quad);
    // credit line, bottom-left under the card (house style: uppercase, paper at 70%)
    const cr = document.createElement('canvas');
    const CRW = 1000, CRH = 22;
    cr.width = CRW * RES; cr.height = CRH * RES;
    const g = cr.getContext('2d');
    g.setTransform(RES, 0, 0, RES, 0, 0);
    const credit = `DATA: TRANSPORT DEPT + LANDS DEPT, HKSAR (DATA.GOV.HK) · © OPENSTREETMAP CONTRIBUTORS · ${traffic.date}`;
    g.font = `500 11px ${MONO}`; g.letterSpacing = '0.88px';
    const tw = Math.ceil(g.measureText(credit).width); g.letterSpacing = '0px';
    g.fillStyle = PAL.night; g.globalAlpha = 0.9; g.fillRect(0, 0, Math.min(CRW, tw + 16), CRH);   // keeps it legible over the city
    g.globalAlpha = 0.7; g.fillStyle = PAL.paper; g.textBaseline = 'middle'; g.textAlign = 'left';
    label(g, credit, 8, CRH / 2 + 1, 11, 500);
    const ctex = new THREE.CanvasTexture(cr); ctex.colorSpace = THREE.SRGBColorSpace; ctex.minFilter = THREE.LinearFilter; ctex.generateMipmaps = false;
    const cq = new THREE.Mesh(new THREE.PlaneGeometry(CRW, CRH), new THREE.MeshBasicMaterial({ map: ctex, transparent: true, depthTest: false, depthWrite: false }));
    cq.position.set(MARGIN - 8 + CRW / 2, MARGIN - 32 + CRH / 2, 0);
    this.scene.add(cq);
    // daily peak per zone (same 30-min sampling as the sparklines) -> violet marks
    this.peak = [0, 1, 2, 3].map((z) => {
      let best = { h: 0, v: -1 };
      for (let h = 0; h < 48; h++) { const v = this.ff.raw(h / 2, z); if (v > best.v) best = { h: h / 2, v }; }
      return best;
    });
  }

  draw(hour, dens, people) {
    const g = this.ctx;
    g.setTransform(RES, 0, 0, RES, 0, 0);
    g.clearRect(0, 0, CW, CH);
    // card: night fill, storm frame, night_lo title bar
    g.fillStyle = PAL.night; g.globalAlpha = 0.94; g.fillRect(1, 1, CW - 2, CH - 2); g.globalAlpha = 1;
    g.strokeStyle = PAL.storm; g.lineWidth = 1.5; g.strokeRect(1, 1, CW - 2, CH - 2);
    g.fillStyle = PAL.night_lo; g.fillRect(1.75, 1.75, CW - 3.5, 27);
    g.fillStyle = PAL.accent; g.fillRect(1.75, 1.75, 4, 27);
    g.fillStyle = PAL.paper; g.textBaseline = 'middle';
    label(g, '02 CROWD  /  CENTRAL → MID-LEVELS', 14, 15, 12, 700);
    g.textAlign = 'right'; g.globalAlpha = 0.7; label(g, 'VEHICLES / HR · TD DETECTORS', CW - 14, 15, 11, 500); g.globalAlpha = 1; g.textAlign = 'left';

    // clock
    const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
    g.fillStyle = PAL.paper; g.textBaseline = 'alphabetic';
    g.font = `700 56px ${MONO}`;
    g.fillText(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, 14, 90);
    label(g, this.date, 18, 107, 10, 500);
    g.globalAlpha = 0.7; label(g, `${people.toLocaleString('en-US')} FIGURES ∝ VEH/HR (PROXY)`, 18, 120, 9, 500); g.globalAlpha = 1;

    // 24h dial ribbon with the "now" marker
    const rx = 18, ry = 130, rw = 160;
    for (let h = 0; h < 24; h++) {
      const day = h >= 6 && h < 20;
      g.fillStyle = day ? PAL.storm_hi : PAL.storm; g.globalAlpha = day ? 0.8 : 0.5;
      g.fillRect(rx + (h * rw) / 24, ry, rw / 24 - 1, 8);
    }
    g.globalAlpha = 1;
    g.fillStyle = PAL.warn; g.strokeStyle = PAL.night; g.lineWidth = 1.5;
    g.beginPath(); g.arc(rx + (hour / 24) * rw, ry + 4, 6, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = PAL.paper; g.globalAlpha = 0.7; g.font = `500 10px ${MONO}`;
    g.fillText('00', rx, ry + 22); g.fillText('12', rx + rw / 2 - 6, ry + 22); g.fillText('24', rx + rw - 12, ry + 22);
    g.globalAlpha = 1;

    // minimap: the real zone map (nearest detector) in the same iso orientation as the view
    const mini = this.world.mini, G = this.world.grid.N, kk = 0.62, mx = 98, my = 190;
    const P = (i, j) => [mx + (i - j) * kk * 0.5 * 0.707, my + ((i + j) - G) * kk * 0.5 * 0.408];
    for (const c of mini) {
      const [px, py] = P(c.i + 3, c.j + 3);
      if (c.z < 0) { g.fillStyle = PAL.storm; g.globalAlpha = 0.3; }
      else { g.fillStyle = PAL.data; g.globalAlpha = 0.12 + 0.88 * Math.min(1, dens[c.z]); }
      g.fillRect(px - 1.6, py - 1.1, 3.2, 2.2);
    }
    g.globalAlpha = 1;
    // zone borders + letters
    const zAt = new Map(mini.map((c) => [c.i + ',' + c.j, c.z]));
    const sum = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    g.fillStyle = PAL.night;
    for (const c of mini) {
      if (c.z < 0) continue;
      const [px, py] = P(c.i + 3, c.j + 3);
      sum[c.z][0] += px; sum[c.z][1] += py; sum[c.z][2]++;
      const r = zAt.get((c.i + 6) + ',' + c.j), d = zAt.get(c.i + ',' + (c.j + 6));
      if ((r != null && r >= 0 && r !== c.z) || (d != null && d >= 0 && d !== c.z)) g.fillRect(px - 0.8, py - 0.8, 1.6, 1.6);
    }
    g.fillStyle = PAL.paper; g.font = `800 9px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = PAL.night; g.lineWidth = 2.5; g.lineJoin = 'round';
    sum.forEach(([sx, sy, n], z) => { if (n > 6) { g.strokeText('ABCD'[z], sx / n, sy / n); g.fillText('ABCD'[z], sx / n, sy / n); } });
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.strokeStyle = PAL.accent; g.lineWidth = 2; g.beginPath();
    this.world.escW.forEach(([x, z], q) => { const [px, py] = P((x + this.world.grid.HALF) / 2, (z + this.world.grid.HALF) / 2); q ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.stroke();
    const ed = escalatorDir(hour);
    g.fillStyle = PAL.paper; g.textAlign = 'center';
    label(g, ed > 0 ? 'ESCALATOR ▲ UPHILL' : ed < 0 ? 'ESCALATOR ▼ DOWNHILL' : 'ESCALATOR · CLOSED', mx, CH - 12, 9, 700);
    g.textAlign = 'left';

    // zone rows: letter, name, 24h sparkline with playhead + peak, value bar
    const x0 = 214, rowH = 54, top = 40;
    g.strokeStyle = PAL.storm; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0 - 14, 36); g.lineTo(x0 - 14, CH - 10); g.stroke();
    for (let z = 0; z < 4; z++) {
      const y = top + z * rowH;
      g.fillStyle = PAL.cyan_lo; g.fillRect(x0, y + 2, 20, 20);
      g.fillStyle = PAL.paper; g.font = `700 13px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('ABCD'[z], x0 + 10, y + 13); g.textAlign = 'left';
      g.fillStyle = PAL.paper; label(g, this.names[z], x0 + 28, y + 9, 10, 600);
      const raw = this.ff.raw(hour, z);
      const atPeak = raw >= 0.97 * this.peak[z].v;
      g.fillStyle = atPeak ? PAL.warn : PAL.paper; g.textAlign = 'right';
      label(g, `${Math.round(raw).toLocaleString('en-US')} VEH/H`, CW - 14, y + 9, 10, atPeak ? 700 : 500); g.textAlign = 'left';
      // sparkline
      const sx = x0 + 28, sw = 240, sy = y + 22, sh = 22;
      const Y = (v) => sy + sh - (v / this.ff.max) * sh;
      g.fillStyle = PAL.data; g.globalAlpha = 0.18;
      g.beginPath(); g.moveTo(sx, sy + sh);
      for (let h = 0; h <= 48; h++) { const hv = h / 2; g.lineTo(sx + (hv / 24) * sw, Y(this.ff.raw(hv % 24, z))); }
      g.lineTo(sx + sw, sy + sh); g.closePath(); g.fill(); g.globalAlpha = 1;
      g.strokeStyle = PAL.data; g.lineWidth = 1.3; g.beginPath();
      for (let h = 0; h <= 48; h++) { const hv = h / 2; const px = sx + (hv / 24) * sw, py = Y(this.ff.raw(hv % 24, z)); h ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.stroke();
      // daily peak: small violet tick + dot
      const pkx = sx + (this.peak[z].h / 24) * sw, pky = Y(this.peak[z].v);
      g.strokeStyle = PAL.warn; g.lineWidth = 1; g.beginPath(); g.moveTo(pkx, pky - 6); g.lineTo(pkx, pky - 2); g.stroke();
      g.fillStyle = PAL.warn; g.beginPath(); g.arc(pkx, pky, 1.8, 0, Math.PI * 2); g.fill();
      // now: violet playhead
      const px = sx + (hour / 24) * sw, py = sy + sh - dens[z] * sh;
      g.strokeStyle = PAL.warn; g.lineWidth = 1; g.beginPath(); g.moveTo(px, sy - 2); g.lineTo(px, sy + sh); g.stroke();
      g.fillStyle = PAL.warn; g.strokeStyle = PAL.night; g.lineWidth = 1.2; g.beginPath(); g.arc(px, py, 3.5, 0, Math.PI * 2); g.fill(); g.stroke();
      // bar
      const bx = sx + sw + 14, bw = CW - 14 - bx;
      g.strokeStyle = PAL.storm; g.lineWidth = 1; g.strokeRect(bx, sy + 4, bw, 12);
      g.fillStyle = PAL.data;
      const fillW = bw * Math.min(1, dens[z]);
      for (let k = 0; k < fillW; k += 4) g.fillRect(bx + k + 1, sy + 6, Math.min(2, fillW - k), 8);
    }
    this.tex.needsUpdate = true;
  }
}
