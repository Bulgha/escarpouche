// Câble coaxial lancé comme un fouet. À l'aller, une boucle court de la main vers le bout et se referme quand le
// câble est tendu : c'est là qu'il claque. Au retour, il est lâche : il retombe, traîne et se balance.

import * as THREE from 'three';
import { Rope, Tube } from './cable.js';
import { SHEATH } from './rigs.js';

const COUNT = 42;
const UP = new THREE.Vector3(0, 1, 0);

export class WhipCable {
  constructor(scene, tip) {
    this.tip = tip; // connecteur, orienté dans le prolongement du câble
    this.tube = new Tube(COUNT, 0.0062, SHEATH, 6);
    this.tube.mesh.castShadow = true;
    this.tube.mesh.visible = false;
    scene.add(this.tube.mesh);
    this.points = Array.from({ length: COUNT }, () => new THREE.Vector3());
    this.rope = new Rope(COUNT, 1);
    this.lean = (Math.random() - 0.5) * 1.6; // chaque coup part un peu différemment
    this.loose = false;
  }

  // reach : part du trajet aller déjà faite (0 à 1)
  update(dt, from, to, reach, returning) {
    const length = from.distanceTo(to);
    if (!returning) this.wave(from, to, reach, length);
    else {
      if (!this.loose) {
        this.loose = true;
        const before = this.points.map((p) => p.clone());
        this.wave(from, to, 1, length);
        this.rope.reset(this.points, this.points.map((p, i) => p.clone().sub(before[i]).multiplyScalar(12).clampLength(0, 5)));
      }
      this.rope.length = length * 1.07 + 0.22 * Math.min(1, length);
      this.rope.simulate(dt, { start: from, end: to, drag: 1.4, solid: true, passes: 18 });
      this.rope.points.forEach((p, i) => this.points[i].copy(p));
    }
    this.tube.draw(this.points);
    this.tube.mesh.visible = true;
    const P = this.points, dir = P[COUNT - 1].clone().sub(P[COUNT - 3]);
    if (dir.lengthSq() > 1e-8) this.tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir.normalize());
  }

  // Boucle qui avance de la main vers le bout, de plus en plus serrée
  wave(from, to, u, length) {
    const along = to.clone().sub(from).normalize();
    const side = new THREE.Vector3().crossVectors(along, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const up = new THREE.Vector3().crossVectors(side, along);
    const crest = 0.12 + 0.9 * u, wide = 0.26 * (1 - u) + 0.07, high = Math.min(0.55, length * 0.3) * (1 - u) ** 0.8;
    this.points.forEach((p, i) => {
      const s = i / (COUNT - 1), ends = Math.sin(Math.PI * Math.min(1, s * 1.02)) ** 0.6 || 0;
      const d = (s - crest) / wide, loop = Math.exp(-d * d);
      const tail = Math.sin(s * 17 - u * 9) * 0.05 * (1 - u) * (1 - loop);
      p.lerpVectors(from, to, s);
      p.addScaledVector(along, -loop * high * 0.9 * Math.sin(d * 1.4) * ends);
      p.addScaledVector(up, (loop * high * Math.cos(this.lean) + tail) * ends);
      p.addScaledVector(side, (loop * high * Math.sin(this.lean) + tail * 0.8) * ends);
      p.y -= Math.sin(Math.PI * s) * 0.035 * length * u;
    });
  }

  dispose() { this.tube.dispose(); }
}
