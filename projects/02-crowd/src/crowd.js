import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon } from './materials.js';

// One tiny ink figure: legs, capsule torso, head. ~1.6 units tall.
function figureGeometry() {
  const legL = new THREE.CylinderGeometry(0.075, 0.06, 0.7, 5).translate(-0.1, 0.35, 0);
  const legR = new THREE.CylinderGeometry(0.075, 0.06, 0.7, 5).translate(0.1, 0.35, 0);
  const body = new THREE.CapsuleGeometry(0.2, 0.42, 3, 8).translate(0, 0.92, 0);
  const head = new THREE.SphereGeometry(0.15, 8, 6).translate(0, 1.42, 0);
  return mergeGeometries([legL, legR, body, head]);
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Crowd {
  constructor(agents) {
    this.agents = agents;
    this.mesh = new THREE.InstancedMesh(figureGeometry(), toon('#FFFFFF'), agents.length);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.colors = agents.map((a) => new THREE.Color(a.color));
    this.mesh.setColorAt(0, this.colors[0]);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }

  // Pure function of (t, density): no hidden state, so any frame can be rendered in any order.
  update(t, dens) {
    const e = this.mesh.instanceMatrix.array;
    const col = this.mesh.instanceColor.array;
    let k = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      // agent is "present" when its zone's density exceeds its personal threshold
      const vis = smooth(a.thr, a.thr + 0.05, dens[a.zone]) * smooth(a.appear, a.appear + 0.3, t);
      if (vis <= 0.002) continue;
      let x = a.x, z = a.z, y = a.y, rot = 0, bob = 0;
      if (a.kind === 0) {
        // ping-pong along the lane: s in [0, len]
        const u = a.phase + a.speed * t;
        const cyc = u % (2 * a.len);
        const s = cyc < a.len ? cyc : 2 * a.len - cyc;
        if (a.ax === 0) x += s; else z += s;
        rot = (a.ax === 0 ? 0 : Math.PI / 2) + (cyc < a.len ? 0 : Math.PI);
        bob = 0.07 * Math.abs(Math.sin(u * 5.5));
      } else {
        x += 0.12 * Math.sin(a.phase + t * a.speed);
        rot = a.phase;
      }
      const s = a.size * (0.25 + 0.75 * vis) * (vis < 1 ? vis : 1);
      const c = Math.cos(rot) * s, sn = Math.sin(rot) * s;
      const o = k * 16;
      e[o] = c; e[o + 1] = 0; e[o + 2] = -sn; e[o + 3] = 0;
      e[o + 4] = 0; e[o + 5] = s; e[o + 6] = 0; e[o + 7] = 0;
      e[o + 8] = sn; e[o + 9] = 0; e[o + 10] = c; e[o + 11] = 0;
      e[o + 12] = x; e[o + 13] = y + bob; e[o + 14] = z; e[o + 15] = 1;
      const cc = this.colors[i];
      col[k * 3] = cc.r; col[k * 3 + 1] = cc.g; col[k * 3 + 2] = cc.b;
      k++;
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    return k;
  }
}
