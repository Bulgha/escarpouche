// Attitudes d'un personnage imposées par une capacité : 'tied' (ligoté, assis sur une chaise), 'asleep' (endormi
// debout), 'frozen' (figé en plein mouvement). Le même code sert aux modèles animés et aux formes simples :
// il ne demande que des os nommés thigh, shin et foot, _L et _R, dont les jambes pendent vers le bas.

import * as THREE from 'three';

const SEAT = 0.5;    // hauteur du bassin une fois assis (m)
const BEHIND = 0.1;  // assis, il se recule au fond de la chaise
const X_AXIS = new THREE.Vector3(1, 0, 0);
const turn = new THREE.Quaternion(), wanted = new THREE.Quaternion();
const damp = (from, to, speed, dt) => from + (to - from) * (1 - Math.exp(-speed * dt));

export class Posture {
  // body : repère du corps · front : 1 si l'avant du personnage y est vers +z, -1 s'il est vers -z
  constructor(body, root, front) {
    this.root = root;
    this.front = front;
    this.sit = 0;    // 0 : debout, 1 : assis
    this.doze = 0;   // 0 : éveillé, 1 : endormi
    this.time = Math.random() * 9;
    const within = (o) => { const q = new THREE.Quaternion(); for (let p = o; p && p !== body; p = p.parent) q.premultiply(p.quaternion); return q; };
    const height = (o) => body.worldToLocal(o.getWorldPosition(new THREE.Vector3())).y;
    body.updateWorldMatrix(true, true);
    this.legs = ['L', 'R'].map((s) => ['thigh', 'shin', 'foot'].map((n) => body.getObjectByName(`${n}_${s}`))).filter((l) => l.every(Boolean))
      .map(([thigh, shin]) => ({ thigh, shin, thighRest: thigh.quaternion.clone(), shinRest: shin.quaternion.clone(), hip: within(thigh.parent), knee: within(thigh) }));
    if (!this.legs.length) return;
    const [hip, knee, ankle] = ['thigh_L', 'shin_L', 'foot_L'].map((n) => height(body.getObjectByName(n)));
    this.thigh = hip - knee;
    // Assis, les pieds touchent le sol : les cuisses descendent un peu si les jambes sont courtes
    this.bend = Math.PI / 2 - Math.asin(THREE.MathUtils.clamp((SEAT - knee) / this.thigh, 0, 0.8));
  }

  update(dt, pose) {
    this.time += dt;
    this.sit = damp(this.sit, pose === 'tied' ? 1 : 0, 12, dt);
    this.doze = damp(this.doze, pose === 'asleep' ? 1 : 0, 3.5, dt);
  }

  // Visée haut/bas : endormi, la tête tombe sur la poitrine et suit la respiration
  look(pitch) { return THREE.MathUtils.lerp(pitch, -0.95 + 0.05 * Math.sin(this.time * 1.5), this.doze); }

  // Plie les jambes et place le corps (après l'animation de marche)
  apply() {
    const bend = Math.max(this.sit, this.doze * 0.24), r = this.root;
    r.rotation.z = this.doze * 0.035 * Math.sin(this.time * 0.8);
    r.position.set(0, 0, 0);
    if (bend < 0.003 || !this.legs.length) return;
    const angle = this.bend * bend, k = Math.min(1, bend * 5);
    for (const { thigh, shin, thighRest, shinRest, hip, knee } of this.legs) {
      this.rotate(thigh, thighRest, hip, -angle * this.front, k);
      this.rotate(shin, shinRest, knee, angle * this.front, k);
    }
    r.position.set(0, -this.thigh * (1 - Math.cos(angle)), BEHIND * this.sit);
  }

  // Tourne un os autour de l'axe x du corps, à partir de sa pose de repos
  rotate(bone, rest, parent, angle, k) {
    turn.setFromAxisAngle(X_AXIS, angle);
    wanted.copy(parent).invert().multiply(turn).multiply(parent).multiply(rest);
    bone.quaternion.slerp(wanted, k);
  }
}
