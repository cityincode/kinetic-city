// mulberry32: tiny, fast, seedable 32-bit PRNG. Same seed -> same world, every run.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RNG {
  constructor(seed) { this.r = mulberry32(seed); }
  next() { return this.r(); }
  range(a, b) { return a + (b - a) * this.r(); }
  int(a, b) { return Math.floor(a + (b - a + 1) * this.r()); } // inclusive
  chance(p) { return this.r() < p; }
  pick(arr) { return arr[Math.floor(this.r() * arr.length)]; }
  sign() { return this.r() < 0.5 ? -1 : 1; }
  gauss() { // Box-Muller
    const u = Math.max(1e-9, this.r()), v = this.r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  weighted(entries) { // [[value, weight], ...]
    let total = 0; for (const e of entries) total += e[1];
    let x = this.r() * total;
    for (const e of entries) { if ((x -= e[1]) <= 0) return e[0]; }
    return entries[entries.length - 1][0];
  }
}
