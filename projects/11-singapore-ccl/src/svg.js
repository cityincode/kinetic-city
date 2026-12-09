// svg.js: a tiny SVG string builder. No DOM, no libraries: returns strings,
// so the same code feeds resvg in Node and innerHTML in the browser.

// Fixed-precision number formatting keeps files small and output byte-identical across runs.
export const f = (n, d = 2) => {
  const v = Number(n.toFixed(d));
  return Object.is(v, -0) ? '0' : String(v);
};

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const attrs = (a = {}) =>
  Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => ` ${k}="${typeof v === 'number' ? f(v, 3) : esc(v)}"`)
    .join('');

export const el = (tag, a, ...children) => {
  const body = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false).join('');
  return body ? `<${tag}${attrs(a)}>${body}</${tag}>` : `<${tag}${attrs(a)}/>`;
};

export const text = (a, content) => `<text${attrs(a)}>${esc(content)}</text>`;
export const g = (a, ...children) => el('g', a, ...children);

// Points -> path data. Screen points are [x, y, ...] (extra components ignored).
export const pathD = (pts, close = false) => {
  if (!pts.length) return '';
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) d += `L${f(pts[i][0])} ${f(pts[i][1])}`;
  return close ? d + 'Z' : d;
};

// Many short segments in ONE path element, far cheaper to parse/render than 1000 <line>s.
export const segmentsD = (segs) => {
  let d = '';
  for (const [p, q] of segs) d += `M${f(p[0])} ${f(p[1])}L${f(q[0])} ${f(q[1])}`;
  return d;
};

export const line = (p, q, a) => el('line', { x1: f(p[0]), y1: f(p[1]), x2: f(q[0]), y2: f(q[1]), ...a });
export const path = (d, a) => el('path', { d, ...a });
export const rect = (x, y, w, h, a) => el('rect', { x, y, width: w, height: h, ...a });

export const doc = (w, h, inner, { background } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
  (background ? `<rect width="${w}" height="${h}" fill="${background}"/>` : '') +
  inner +
  `</svg>`;

// Colour helpers (hex <-> rgb mix) for darker edge strokes etc.
export const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const rgb2hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => {
  const A = hex2rgb(a), B = hex2rgb(b);
  return rgb2hex(A.map((v, i) => v + (B[i] - v) * t));
};
