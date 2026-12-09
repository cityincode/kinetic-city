import * as THREE from 'three';
import { PAL } from './materials.js';

// In-canvas HUD: a Canvas2D card uploaded as a texture onto a quad in a second
// (pixel-space) orthographic scene, rendered after the world. Because it lives
// inside the WebGL canvas, toDataURL captures include it.
const ZONE_NAMES = ['TRANSIT SPINE', 'MARKET HALLS', 'NIGHT DECKS', 'GARDEN TERRACES'];
const CW = 620, CH = 262, RES = 2, MARGIN = 44;
const MONO = '"Consolas", "Cascadia Mono", "Courier New", monospace';
const SANS = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

export class HUD {
  constructor(footfall) {
    this.ff = footfall;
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
  }

  draw(hour, dens, people) {
    const g = this.ctx;
    g.setTransform(RES, 0, 0, RES, 0, 0);
    g.clearRect(0, 0, CW, CH);
    // card
    g.fillStyle = PAL.paper; g.strokeStyle = PAL.ink; g.lineWidth = 2;
    g.fillRect(1, 1, CW - 2, CH - 2); g.strokeRect(1, 1, CW - 2, CH - 2);
    g.fillStyle = PAL.ink; g.fillRect(1, 1, CW - 2, 28);
    g.fillStyle = PAL.paper; g.font = `600 13px ${MONO}`; g.textBaseline = 'middle';
    g.fillText('SUPERSTRUCTURE  /  02 CROWD', 14, 15);
    g.textAlign = 'right'; g.fillText('HOURLY FOOTFALL', CW - 14, 15); g.textAlign = 'left';

    // clock
    const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
    g.fillStyle = PAL.ink; g.textBaseline = 'alphabetic';
    g.font = `700 58px ${MONO}`;
    g.fillText(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, 16, 92);
    g.font = `11px ${MONO}`;
    g.fillText(`${people.toLocaleString('en-US').padStart(6, ' ')} FIGURES ON DECK`, 18, 114);

    // 24h dial ribbon with sun position
    const rx = 18, ry = 128, rw = 160;
    for (let h = 0; h < 24; h++) {
      const day = h >= 6 && h < 20;
      g.fillStyle = day ? PAL.ochre : PAL.slate;
      g.fillRect(rx + (h * rw) / 24, ry, rw / 24 - 1, 8);
    }
    g.fillStyle = PAL.coral; g.strokeStyle = PAL.ink; g.lineWidth = 1.5;
    g.beginPath(); g.arc(rx + (hour / 24) * rw, ry + 4, 6, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = PAL.ink; g.font = `10px ${MONO}`;
    g.fillText('00', rx, ry + 22); g.fillText('12', rx + rw / 2 - 6, ry + 22); g.fillText('24', rx + rw - 12, ry + 22);

    // minimap diamond: four zones, filled by density
    const mx = 98, my = 200, ms = 30;
    const quads = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // A top(far), B right, C bottom(near), D left
    quads.forEach(([qx, qy], z) => {
      const cx = mx + qx * ms * 0.5, cy = my + qy * ms * 0.5;
      g.beginPath();
      g.moveTo(cx, cy - ms / 2); g.lineTo(cx + ms / 2, cy); g.lineTo(cx, cy + ms / 2); g.lineTo(cx - ms / 2, cy); g.closePath();
      g.fillStyle = PAL.paper; g.fill();
      g.globalAlpha = 0.15 + 0.85 * Math.min(1, dens[z]); g.fillStyle = PAL.coral; g.fill(); g.globalAlpha = 1;
      g.strokeStyle = PAL.ink; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = PAL.ink; g.font = `700 11px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('ABCD'[z], cx, cy + 1);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    });

    // zone rows: letter, name, 24h sparkline with playhead, value bar
    const x0 = 214, rowH = 54, top = 40;
    g.strokeStyle = PAL.ink; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0 - 14, 36); g.lineTo(x0 - 14, CH - 10); g.stroke();
    for (let z = 0; z < 4; z++) {
      const y = top + z * rowH;
      g.fillStyle = PAL.ink; g.fillRect(x0, y + 2, 20, 20);
      g.fillStyle = PAL.paper; g.font = `700 13px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('ABCD'[z], x0 + 10, y + 13); g.textAlign = 'left';
      g.fillStyle = PAL.ink; g.font = `600 12px ${SANS}`; g.fillText(ZONE_NAMES[z], x0 + 28, y + 9);
      const raw = this.ff.raw(hour, z);
      g.font = `11px ${MONO}`; g.textAlign = 'right';
      g.fillText(`${Math.round(raw).toLocaleString('en-US')} /h`, CW - 14, y + 9); g.textAlign = 'left';
      // sparkline
      const sx = x0 + 28, sw = 240, sy = y + 22, sh = 22;
      g.fillStyle = PAL.coralLight; g.globalAlpha = 0.35;
      g.beginPath(); g.moveTo(sx, sy + sh);
      for (let h = 0; h <= 48; h++) { const hv = h / 2; g.lineTo(sx + (hv / 24) * sw, sy + sh - (this.ff.raw(hv % 24, z) / this.ff.max) * sh); }
      g.lineTo(sx + sw, sy + sh); g.closePath(); g.fill(); g.globalAlpha = 1;
      g.strokeStyle = PAL.ink; g.lineWidth = 1.2; g.beginPath();
      for (let h = 0; h <= 48; h++) { const hv = h / 2; const px = sx + (hv / 24) * sw, py = sy + sh - (this.ff.raw(hv % 24, z) / this.ff.max) * sh; h ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.stroke();
      const px = sx + (hour / 24) * sw, py = sy + sh - dens[z] * sh;
      g.strokeStyle = PAL.coral; g.lineWidth = 1; g.beginPath(); g.moveTo(px, sy - 2); g.lineTo(px, sy + sh); g.stroke();
      g.fillStyle = PAL.coral; g.strokeStyle = PAL.ink; g.beginPath(); g.arc(px, py, 3.5, 0, Math.PI * 2); g.fill(); g.stroke();
      // bar
      const bx = sx + sw + 14, bw = CW - 14 - bx;
      g.strokeStyle = PAL.ink; g.lineWidth = 1; g.strokeRect(bx, sy + 4, bw, 12);
      g.fillStyle = PAL.ink;
      const fillW = bw * Math.min(1, dens[z]);
      for (let k = 0; k < fillW; k += 4) g.fillRect(bx + k + 1, sy + 6, Math.min(2, fillW - k), 8);
    }
    this.tex.needsUpdate = true;
  }
}
