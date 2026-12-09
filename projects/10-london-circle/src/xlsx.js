// xlsx.js - just enough of an .xlsx reader for TfL's annual station counts.
// An .xlsx file is a zip of XML parts; we read the central directory, inflate the parts we
// need with node:zlib and pull cell values out of the sheet XML. No dependencies.

import { inflateRawSync } from 'node:zlib';

function unzip(buf) {
  // end of central directory record
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), comLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(local + 26), lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + csize);
    files.set(name, () => (method === 8 ? inflateRawSync(raw) : raw).toString('utf8'));
    p += 46 + nameLen + extraLen + comLen;
  }
  return files;
}

const unxml = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');

const colIndex = (ref) => {
  const letters = /^[A-Z]+/.exec(ref)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

// Returns the first worksheet as an array of rows (arrays of strings or numbers).
export function readSheet(buf, sheet = 'xl/worksheets/sheet1.xml') {
  const files = unzip(buf);
  const shared = [];
  if (files.has('xl/sharedStrings.xml')) {
    const xml = files.get('xl/sharedStrings.xml')();
    for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      shared.push(unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
    }
  }
  const xml = files.get(sheet)();
  const rows = [];
  for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = cm[1], body = cm[2] || '';
      const ref = /r="([A-Z]+\d+)"/.exec(a)[1];
      const t = /t="(\w+)"/.exec(a)?.[1];
      let v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      if (t === 's') v = shared[+v];
      else if (t === 'inlineStr') v = unxml([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''));
      else if (t === 'str') v = v == null ? '' : unxml(v);
      else if (v != null) v = Number(v);
      row[colIndex(ref)] = v ?? '';
    }
    rows.push(row);
  }
  return rows;
}
