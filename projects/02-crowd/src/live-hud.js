import * as THREE from 'three';
import { PAL } from './materials.js';
import { escalatorDir } from './world.js';
import HOUSE from '../../../shared/house-style.json';
import { IDS, ARCHIVE, archiveAt, stampHour, stampToMs, fmtHM } from './live-data.js';

// HUD for the live page. Same construction as src/hud.js (Canvas2D card -> CanvasTexture on a
// quad in a pixel-space scene), but it shows wall-clock HKT, the latest real readings with their
// source, feed age and HKO warnings. src/hud.js is left untouched for the offline render.
const CW = 660, CH = 344, RES = 2, MARGIN = 44;
const MONO = `"${HOUSE.type.latin}", monospace`;
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function label(g, text, x, y, px, weight = 600) {
  g.font = `${weight} ${px}px ${MONO}`;
  g.letterSpacing = `${(0.08 * px).toFixed(2)}px`;
  g.fillText(text.toUpperCase(), x, y);
  g.letterSpacing = '0px';
}
// shorten to fit a width (keeps the HUD from overflowing on long warning names)
function fit(g, text, px, weight, maxW) {
  g.font = `${weight} ${px}px ${MONO}`; g.letterSpacing = `${(0.08 * px).toFixed(2)}px`;
  let t = text.toUpperCase();
  while (t.length > 4 && g.measureText(t).width > maxW) t = t.slice(0, -2) + '.';
  g.letterSpacing = '0px';
  return t;
}

export class LiveHUD {
  constructor(traffic, world) {
    this.world = world;
    const short = (r) => r.replace(/ near .*? - /, ' ').replace('Road', 'RD').replace('West', 'W').replace('Flyover', 'FLYOVER')
      .replace('Eastbound', 'EB').replace('Westbound', 'WB').replace(/Northbound.*$/, 'NB').toUpperCase();
    this.names = traffic.detectors.map((d) => `${d.id}  ${short(d.road)}`);
    this.archiveDate = new Date(ARCHIVE.date + 'T00:00:00Z').toUTCString().slice(0, 11).toUpperCase().replace(',', '');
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
    quad.renderOrder = 10;
    this.scene.add(quad);
    // credit line under the card
    const cr = document.createElement('canvas');
    const CRW = 1100, CRH = 22;
    cr.width = CRW * RES; cr.height = CRH * RES;
    const g = cr.getContext('2d');
    g.setTransform(RES, 0, 0, RES, 0, 0);
    const credit = 'DATA: TRANSPORT DEPT + HONG KONG OBSERVATORY + LANDS DEPT, HKSAR (DATA.GOV.HK) · © OPENSTREETMAP CONTRIBUTORS · LIVE, ROLLING 24 H';
    g.font = `500 11px ${MONO}`; g.letterSpacing = '0.88px';
    const tw = Math.ceil(g.measureText(credit).width); g.letterSpacing = '0px';
    g.fillStyle = PAL.night; g.globalAlpha = 0.9; g.fillRect(0, 0, Math.min(CRW, tw + 16), CRH);
    g.globalAlpha = 0.7; g.fillStyle = PAL.paper; g.textBaseline = 'middle'; g.textAlign = 'left';
    label(g, credit, 8, CRH / 2 + 1, 11, 500);
    const ctex = new THREE.CanvasTexture(cr); ctex.colorSpace = THREE.SRGBColorSpace; ctex.minFilter = THREE.LinearFilter; ctex.generateMipmaps = false;
    const cq = new THREE.Mesh(new THREE.PlaneGeometry(CRW, CRH), new THREE.MeshBasicMaterial({ map: ctex, transparent: true, depthTest: false, depthWrite: false }));
    cq.position.set(MARGIN - 8 + CRW / 2, MARGIN - 32 + CRH / 2, 0);
    cq.renderOrder = 10;
    this.scene.add(cq);
  }

  // s: { ms, hour, dens[4], people, scale, res (resolve()), snap, mode: 'live'|'replay'|'archive', replayUpto, blink }
  draw(s) {
    const g = this.ctx;
    g.setTransform(RES, 0, 0, RES, 0, 0);
    g.clearRect(0, 0, CW, CH);
    g.fillStyle = PAL.night; g.globalAlpha = 0.94; g.fillRect(1, 1, CW - 2, CH - 2); g.globalAlpha = 1;
    g.strokeStyle = PAL.storm; g.lineWidth = 1.5; g.strokeRect(1, 1, CW - 2, CH - 2);
    g.fillStyle = PAL.night_lo; g.fillRect(1.75, 1.75, CW - 3.5, 27);
    g.fillStyle = PAL.accent; g.fillRect(1.75, 1.75, 4, 27);
    g.fillStyle = PAL.paper; g.textBaseline = 'middle';
    label(g, '02 CROWD  /  CENTRAL → MID-LEVELS', 14, 15, 12, 700);
    // status marker, top right
    g.textAlign = 'right';
    if (s.mode === 'archive') { g.fillStyle = PAL.warn; label(g, 'ARCHIVE DAY · LIVE FEED UNAVAILABLE', CW - 14, 15, 10, 700); }
    else if (s.mode === 'replay') { g.fillStyle = PAL.data; label(g, 'REPLAY · LAST 24 H', CW - 14, 15, 11, 700); }
    else {
      g.fillStyle = PAL.paper; label(g, 'LIVE', CW - 14, 15, 12, 800);
      g.font = `800 12px ${MONO}`; g.letterSpacing = '0.96px';
      const w = g.measureText('LIVE').width; g.letterSpacing = '0px';
      g.fillStyle = PAL.accent; g.globalAlpha = 0.35 + 0.65 * s.blink;
      g.beginPath(); g.arc(CW - 14 - w - 10, 15, 4.5, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    }
    g.textAlign = 'left';

    // ---- left column: clock, feed age, ribbon, weather, minimap ----
    const hh = Math.floor(s.hour), mm = Math.floor((s.hour - hh) * 60);
    g.fillStyle = PAL.paper; g.textBaseline = 'alphabetic';
    g.font = `700 56px ${MONO}`;
    g.fillText(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, 14, 90);
    const d = new Date(s.ms + 8 * 3600e3);
    label(g, `HKT · ${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`, 18, 107, 10, 500);
    const lt = s.res.latest;
    let feed;
    if (s.mode === 'archive') feed = `VALUES: ARCHIVE ${this.archiveDate}`;
    else if (s.mode === 'replay') feed = `READING ${fmtHM(lt.t)} · ${s.replayUpto + 1}/${s.snap.readings.length}`;
    else {
      const ago = Math.max(0, Math.round((s.ms - stampToMs(lt.t)) / 60000));
      feed = `READING ${fmtHM(lt.t)} · ${ago} MIN AGO`;
    }
    g.fillStyle = s.mode === 'archive' ? PAL.warn : PAL.data;
    label(g, fit(g, feed, 9, 600, 184), 18, 121, 9, 600);
    g.fillStyle = PAL.paper; g.globalAlpha = 0.7;
    label(g, `${s.people.toLocaleString('en-US')} FIGURES ∝ VEH/H (PROXY)`, 18, 134, 9, 500); g.globalAlpha = 1;

    const rx = 18, ry = 143, rw = 160;
    for (let h = 0; h < 24; h++) {
      const day = h >= 6 && h < 20;
      g.fillStyle = day ? PAL.storm_hi : PAL.storm; g.globalAlpha = day ? 0.8 : 0.5;
      g.fillRect(rx + (h * rw) / 24, ry, rw / 24 - 1, 8);
    }
    g.globalAlpha = 1;
    g.fillStyle = PAL.warn; g.strokeStyle = PAL.night; g.lineWidth = 1.5;
    g.beginPath(); g.arc(rx + (s.hour / 24) * rw, ry + 4, 6, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = PAL.paper; g.globalAlpha = 0.7; g.font = `500 10px ${MONO}`;
    g.fillText('00', rx, ry + 22); g.fillText('12', rx + rw / 2 - 6, ry + 22); g.fillText('24', rx + rw - 12, ry + 22);
    g.globalAlpha = 1;

    // weather: HKO warnings in force, lightning, rain in Central & Western (only what now.json says)
    const wx = [];
    const sn = s.snap;
    if (sn) {
      for (const w of sn.warnings) wx.push({ t: w.name, c: PAL.warn, w: 700 });
      if (sn.lightning.length) wx.push({ t: `LIGHTNING: ${sn.lightning.map((p) => p.replace('Hong Kong and Kowloon', 'HK + KLN').replace('New Territories', 'NT')).join(', ')}`, c: PAL.paper, w: 600 });
      const bits = [];
      if (sn.rain) bits.push(`RAIN ${sn.rain.mm} MM C+W`);
      if (sn.temperature != null) bits.push(`${sn.temperature}°C`);
      if (sn.humidity != null) bits.push(`RH ${sn.humidity}%`);
      if (bits.length) wx.push({ t: bits.join(' · '), c: PAL.paper, w: 500, a: 0.7 });
      if (!sn.warnings.length) wx.unshift({ t: 'HKO: NO WARNINGS IN FORCE', c: PAL.paper, w: 500, a: 0.7 });
    }
    wx.slice(0, 3).forEach((l, k) => {
      g.fillStyle = l.c; g.globalAlpha = l.a ?? 1;
      label(g, fit(g, l.t, 9, l.w, 186), 18, 186 + k * 13, 9, l.w);
      g.globalAlpha = 1;
    });

    // minimap of the four detector catchments
    const mini = this.world.mini, G = this.world.grid.N, kk = 0.62, mx = 98, my = 274;
    const P = (i, j) => [mx + (i - j) * kk * 0.5 * 0.707, my + ((i + j) - G) * kk * 0.5 * 0.408];
    for (const c of mini) {
      const [px, py] = P(c.i + 3, c.j + 3);
      if (c.z < 0) { g.fillStyle = PAL.storm; g.globalAlpha = 0.3; }
      else { g.fillStyle = PAL.data; g.globalAlpha = 0.12 + 0.88 * Math.min(1, s.dens[c.z]); }
      g.fillRect(px - 1.6, py - 1.1, 3.2, 2.2);
    }
    g.globalAlpha = 1;
    const zAt = new Map(mini.map((c) => [c.i + ',' + c.j, c.z]));
    const sum = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    g.fillStyle = PAL.night;
    for (const c of mini) {
      if (c.z < 0) continue;
      const [px, py] = P(c.i + 3, c.j + 3);
      sum[c.z][0] += px; sum[c.z][1] += py; sum[c.z][2]++;
      const r = zAt.get((c.i + 6) + ',' + c.j), dn = zAt.get(c.i + ',' + (c.j + 6));
      if ((r != null && r >= 0 && r !== c.z) || (dn != null && dn >= 0 && dn !== c.z)) g.fillRect(px - 0.8, py - 0.8, 1.6, 1.6);
    }
    g.fillStyle = PAL.paper; g.font = `800 9px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = PAL.night; g.lineWidth = 2.5; g.lineJoin = 'round';
    sum.forEach(([sx, sy, n], z) => { if (n > 6) { g.strokeText('ABCD'[z], sx / n, sy / n); g.fillText('ABCD'[z], sx / n, sy / n); } });
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.strokeStyle = PAL.accent; g.lineWidth = 2; g.beginPath();
    this.world.escW.forEach(([x, z], q) => { const [px, py] = P((x + this.world.grid.HALF) / 2, (z + this.world.grid.HALF) / 2); q ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.stroke();
    const ed = escalatorDir(s.hour);
    g.fillStyle = PAL.paper; g.textAlign = 'center';
    label(g, ed > 0 ? 'ESCALATOR ▲ UPHILL' : ed < 0 ? 'ESCALATOR ▼ DOWNHILL' : 'ESCALATOR - CLOSED', mx, CH - 12, 9, 700);
    g.textAlign = 'left';

    // ---- right column: one row per detector ----
    const x0 = 214, rowH = 72, top = 50;
    g.strokeStyle = PAL.storm; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0 - 14, 36); g.lineTo(x0 - 14, CH - 10); g.stroke();
    g.fillStyle = PAL.paper; g.globalAlpha = 0.7; g.textBaseline = 'middle';
    label(g, 'VEH/H · A VEHICLE PROXY, NOT PEOPLE', x0, 41, 9, 500); g.globalAlpha = 1;
    // legend for the sparklines
    g.textAlign = 'right'; g.fillStyle = PAL.storm_hi;
    label(g, `ARCHIVE ${this.archiveDate}`, CW - 14, 41, 8, 500);
    g.font = `500 8px ${MONO}`; g.letterSpacing = '0.64px';
    const aw = g.measureText(`ARCHIVE ${this.archiveDate}`).width; g.letterSpacing = '0px';
    g.strokeStyle = PAL.storm; g.lineWidth = 1; g.setLineDash([2, 2]); g.beginPath(); g.moveTo(CW - 20 - aw - 18, 41); g.lineTo(CW - 20 - aw, 41); g.stroke(); g.setLineDash([]);
    g.fillStyle = PAL.data; label(g, 'LIVE', CW - 34 - aw - 22, 41, 8, 600);
    g.font = `600 8px ${MONO}`; g.letterSpacing = '0.64px';
    const lw = g.measureText('LIVE').width; g.letterSpacing = '0px';
    g.strokeStyle = PAL.data; g.lineWidth = 1.4; g.beginPath(); g.moveTo(CW - 40 - aw - 22 - lw - 14, 41); g.lineTo(CW - 40 - aw - 22 - lw, 41); g.stroke();
    g.textAlign = 'left';
    const S = s.scale;
    const rs = sn?.readings || [];
    const lastIdx = s.mode === 'replay' ? s.replayUpto : rs.length - 1;
    for (let z = 0; z < 4; z++) {
      const y = top + z * rowH;
      const v = s.res.values[z];
      g.fillStyle = PAL.cyan_lo; g.fillRect(x0, y + 2, 20, 20);
      g.fillStyle = PAL.paper; g.font = `700 13px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('ABCD'[z], x0 + 10, y + 13); g.textAlign = 'left';
      label(g, this.names[z], x0 + 28, y + 9, 10, 600);
      g.textAlign = 'right';
      g.fillStyle = v.src === 'archive' ? PAL.warn : PAL.paper;
      label(g, `${(Math.round(v.vph / 10) * 10).toLocaleString('en-US')} VEH/H`, CW - 14, y + 9, 10, 700);
      const tag = v.src === 'live' ? `LIVE ${fmtHM(v.t)}` : v.src === 'last' ? `LAST LIVE ${fmtHM(v.t)}` : `ARCHIVE ${this.archiveDate}`;
      g.fillStyle = v.src === 'live' ? PAL.data : v.src === 'last' ? PAL.storm_hi : PAL.warn;
      label(g, tag, CW - 14, y + 22, 8, 600);
      g.textAlign = 'left';
      // sparkline, x = hour of day. faint: archived day; cyan: live readings (gaps stay gaps)
      const sx = x0 + 28, sw = 240, sy = y + 30, sh = 26;
      const X = (h) => sx + (h / 24) * sw, Y = (vv) => sy + sh - Math.min(1, vv / S) * sh;
      g.strokeStyle = PAL.storm; g.lineWidth = 1; g.setLineDash([2, 2]); g.beginPath();
      for (let h = 0; h <= 48; h++) { const hv = h / 2, px = X(hv), py = Y(archiveAt(hv % 24, z)); h ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.stroke(); g.setLineDash([]);
      g.strokeStyle = PAL.data; g.fillStyle = PAL.data; g.lineWidth = 1.4;
      let prev = null;
      for (let k = 0; k <= lastIdx; k++) {
        const r = rs[k], vv = r.vph[IDS[z]] ?? null;
        if (vv == null) { prev = null; continue; }
        const h = stampHour(r.t), px = X(h), py = Y(vv);
        const tm = stampToMs(r.t);
        if (prev && tm - prev.tm <= 20 * 60000 && h > prev.h) { g.beginPath(); g.moveTo(prev.px, prev.py); g.lineTo(px, py); g.stroke(); }
        else { g.beginPath(); g.arc(px, py, 2, 0, Math.PI * 2); g.fill(); }
        prev = { tm, h, px, py };
      }
      // now: violet playhead
      const px = X(s.hour), py = sy + sh - Math.min(1, s.dens[z]) * sh;
      g.strokeStyle = PAL.warn; g.lineWidth = 1; g.beginPath(); g.moveTo(px, sy - 2); g.lineTo(px, sy + sh); g.stroke();
      g.fillStyle = PAL.warn; g.strokeStyle = PAL.night; g.lineWidth = 1.2; g.beginPath(); g.arc(px, py, 3.5, 0, Math.PI * 2); g.fill(); g.stroke();
      const bx = sx + sw + 14, bw = CW - 14 - bx;
      g.strokeStyle = PAL.storm; g.lineWidth = 1; g.strokeRect(bx, sy + 8, bw, 12);
      g.fillStyle = v.src === 'archive' ? PAL.warn : PAL.data;
      const fillW = bw * Math.min(1, s.dens[z]);
      for (let k = 0; k < fillW; k += 4) g.fillRect(bx + k + 1, sy + 10, Math.min(2, fillW - k), 8);
    }
    this.tex.needsUpdate = true;
  }
}
