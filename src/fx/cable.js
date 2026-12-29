// Choses souples : câble coaxial, élastiques du lance-pierre (tubes) et écharpe de Victor (ruban).
//
// - Rope : une chaîne de points qui tombe, se balance et reste à la bonne longueur (intégration de Verlet).
// - Tube et Ribbon : la forme dessinée le long d'une suite de points.

import * as THREE from 'three';
import { collide } from './physics.js';

const a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
const still = new THREE.Vector3();

export class Rope {
  constructor(count, length) {
    this.points = Array.from({ length: count }, () => new THREE.Vector3());
    this.old = this.points.map((p) => p.clone());
    this.length = length;
  }

  // Remet la corde le long d'une suite de points, avec une vitesse de départ (m/s) facultative
  reset(points, velocity = null) {
    points.forEach((p, i) => {
      this.points[i].copy(p);
      this.old[i].copy(p);
      if (velocity) this.old[i].addScaledVector(velocity[i] ?? velocity, -1 / 60);
    });
    this.rest = 1 / 60;
  }

  // start, end : points tenus (end facultatif) · down : direction de la pesanteur · solid : rebondit sur le décor
  simulate(dt, { start, end = null, down = null, drag = 0.6, solid = false, passes = 14 } = {}) {
    const P = this.points, O = this.old, N = P.length, h = Math.min(dt, 1 / 30);
    const k = Math.exp(-drag * h) * (h / (this.rest ?? h));
    this.rest = h;
    for (let i = 0; i < N; i++) {
      a.copy(P[i]);
      P[i].addScaledVector(b.subVectors(P[i], O[i]), k);
      if (down) P[i].addScaledVector(down, 9.8 * h * h); else P[i].y -= 9.8 * h * h;
      O[i].copy(a);
    }
    const link = this.length / (N - 1);
    for (let pass = 0; pass < passes; pass++) {
      if (start) P[0].copy(start);
      if (end) P[N - 1].copy(end);
      for (let i = 0; i < N - 1; i++) {
        a.subVectors(P[i + 1], P[i]);
        const d = a.length() || 1e-6, gap = (d - link) / d;
        const first = i === 0 && start, last = i === N - 2 && end;
        if (first && last) continue;
        P[i].addScaledVector(a, first ? 0 : gap * (last ? 1 : 0.5));
        P[i + 1].addScaledVector(a, last ? 0 : -gap * (first ? 1 : 0.5));
      }
    }
    if (start) P[0].copy(start);
    if (end) P[N - 1].copy(end);
    if (solid) for (let i = 1; i < N - (end ? 1 : 0); i++) if (collide(P[i], still, 0.008, 0)) O[i].lerp(P[i], 0.5); // frotte sur le sol
  }
}

// Tube le long de points : la section peut changer (élastique tendu = plus fin)
export class Tube {
  constructor(count, radius, material, sides = 7) {
    Object.assign(this, { count, radius, sides });
    const g = new THREE.BufferGeometry(), V = count * (sides + 1);
    this.position = new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.normal = new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    const uv = new Float32Array(V * 2), index = [];
    for (let i = 0; i < count; i++) {
      for (let j = 0; j <= sides; j++) {
        uv.set([i / (count - 1), j / sides], (i * (sides + 1) + j) * 2);
        if (i === count - 1 || j === sides) continue;
        const p = i * (sides + 1) + j, q = p + sides + 1;
        index.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
  }

  // radii : rayon à chaque point (facultatif)
  draw(points, radii = null) {
    const P = this.position.array, N = this.normal.array, S = this.sides;
    let o = 0;
    for (let i = 0; i < this.count; i++) {
      t.subVectors(points[Math.min(i + 1, this.count - 1)], points[Math.max(i - 1, 0)]).normalize();
      // Repère qui glisse le long du tube sans se tordre
      if (i === 0) n.set(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0);
      n.addScaledVector(t, -n.dot(t));
      if (n.lengthSq() < 1e-8) n.set(t.y, t.z, t.x).addScaledVector(t, -(t.y * t.x + t.z * t.y + t.x * t.z));
      n.normalize();
      m.crossVectors(t, n);
      const r = radii ? radii[i] : this.radius, c = points[i];
      for (let j = 0; j <= S; j++, o += 3) {
        const w = (j / S) * Math.PI * 2, x = Math.cos(w), y = Math.sin(w);
        const nx = n.x * x + m.x * y, ny = n.y * x + m.y * y, nz = n.z * x + m.z * y;
        N[o] = nx; N[o + 1] = ny; N[o + 2] = nz;
        P[o] = c.x + nx * r; P[o + 1] = c.y + ny * r; P[o + 2] = c.z + nz * r;
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}

// Ruban de tissu le long de points ; wide(i) donne le sens de la largeur à chaque point
export class Ribbon {
  constructor(count, width, material, across = 4) {
    Object.assign(this, { count, width, across });
    const g = new THREE.BufferGeometry(), W = across + 1;
    this.position = new THREE.BufferAttribute(new Float32Array(count * W * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.normal = new THREE.BufferAttribute(new Float32Array(count * W * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.uv = new THREE.BufferAttribute(new Float32Array(count * W * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setAttribute('uv', this.uv);
    const index = [];
    for (let i = 0; i < count - 1; i++) {
      for (let j = 0; j < across; j++) {
        const p = i * W + j, q = p + W;
        index.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
  }

  // curl(i) : creux du tissu en travers (m) · shrink(i) : largeur, de 0 à 1 (tissu tendu ou froissé)
  // uvScale : mètres de tissu par motif · from : décalage du motif
  draw(points, wide, { curl = () => 0, shrink = () => 1, uvScale = 0.25, from = 0 } = {}) {
    const P = this.position.array, N = this.normal.array, U = this.uv.array, W = this.across + 1;
    let along = from;
    for (let i = 0; i < this.count; i++) {
      t.subVectors(points[Math.min(i + 1, this.count - 1)], points[Math.max(i - 1, 0)]).normalize();
      m.copy(wide(i)).addScaledVector(t, -m.dot(t)).normalize();
      n.crossVectors(m, t);
      if (i) along += points[i].distanceTo(points[i - 1]);
      const c = curl(i), half = (this.width / 2) * shrink(i), o = points[i];
      for (let j = 0; j < W; j++) {
        const s = (j / this.across) * 2 - 1, k = (i * W + j) * 3, lift = c * (1 - s * s), lean = (2 * c * s) / half;
        P[k] = o.x + m.x * s * half + n.x * lift; N[k] = n.x + m.x * lean;
        P[k + 1] = o.y + m.y * s * half + n.y * lift; N[k + 1] = n.y + m.y * lean;
        P[k + 2] = o.z + m.z * s * half + n.z * lift; N[k + 2] = n.z + m.z * lean;
        U[(i * W + j) * 2] = ((s * this.width) / 2) / uvScale + 0.5;
        U[(i * W + j) * 2 + 1] = along / uvScale;
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = this.uv.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}
