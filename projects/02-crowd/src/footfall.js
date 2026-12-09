// Parses data/footfall.csv (hour, zone_a..zone_d) and samples it at fractional hours.
export const ZONES = ['a', 'b', 'c', 'd'];

export class Footfall {
  constructor(csvText) {
    const lines = csvText.trim().split(/\r?\n/);
    const head = lines[0].split(',').map((s) => s.trim());
    const cols = ZONES.map((z) => head.indexOf('zone_' + z));
    this.rows = []; // rows[hour] = [a,b,c,d] raw counts
    for (const line of lines.slice(1)) {
      const c = line.split(',').map(Number);
      this.rows[c[0]] = cols.map((ci) => c[ci]);
    }
    if (this.rows.length !== 24) throw new Error('footfall.csv must have 24 hourly rows');
    // One global max, so zones stay comparable (a quiet zone looks quiet).
    this.max = Math.max(...this.rows.flat());
  }
  // Cyclic Catmull-Rom between hourly samples: smooth, passes exactly through the data.
  raw(hour, zi) {
    const h0 = Math.floor(hour), t = hour - h0;
    const p = (k) => this.rows[((h0 + k) % 24 + 24) % 24][zi];
    const p0 = p(-1), p1 = p(0), p2 = p(1), p3 = p(2);
    const t2 = t * t, t3 = t2 * t;
    const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    return Math.max(0, v);
  }
  sample(hour) { // normalized 0..1 per zone
    return ZONES.map((_, zi) => this.raw(hour, zi) / this.max);
  }
}
