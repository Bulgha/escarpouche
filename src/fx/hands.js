// Mains du joueur : un modèle de main droite avec un squelette (la gauche est son reflet), des prises
// réglées doigt par doigt, et de quoi passer en douceur de l'une à l'autre.
//
// Repère d'une main : poignet en (0, 0, 0), doigts vers l'avant (-z), pouce vers +x, paume vers le haut (+y).
// Prise : [pouce, index, majeur, annulaire, auriculaire], et pour chaque doigt les angles de ses trois
// articulations en degrés (0 = tendu), puis l'écart sur le côté.

import * as THREE from 'three';
import { prop, tint } from './props.js';
import { CHARACTERS } from '../characters.js';

const RAD = Math.PI / 180;

export const GRIPS = {
  relaxed: [[8, 14, 12, 0], [14, 22, 12, 0], [18, 26, 14, 0], [22, 30, 16, 0], [26, 32, 18, 0]],
  open: [[-6, 4, 4, -8], [2, 6, 4, -4], [3, 7, 4, 0], [5, 8, 5, 3], [8, 10, 6, 7]],
  fist: [[22, 34, 38, 14], [66, 82, 48, 0], [70, 86, 50, 0], [74, 88, 50, 0], [76, 88, 50, 0]],
  rod: [[16, 26, 30, 10], [52, 72, 42, 0], [58, 76, 44, 0], [62, 78, 44, 0], [66, 80, 44, 0]],
  tube: [[12, 24, 26, 12], [46, 74, 46, 0], [54, 78, 48, 0], [60, 80, 48, 0], [64, 82, 48, 0]],
  can: [[4, 14, 16, 6], [30, 34, 22, -3], [32, 36, 24, 0], [34, 38, 24, 3], [38, 40, 26, 6]],
  key: [[-5, 2, 14, 8], [50, 82, 40, 0], [60, 84, 46, 0], [64, 86, 48, 0], [68, 88, 48, 0]], // pouce contre le côté de l'index
  pinch: [[20, 22, 26, 16], [46, 44, 22, 0], [52, 52, 28, 0], [58, 62, 34, 0], [62, 68, 38, 0]],
  point: [[24, 34, 36, 12], [3, 5, 4, 0], [66, 84, 48, 0], [70, 86, 50, 0], [72, 88, 50, 0]], // index tendu
  coil: [[14, 24, 26, 10], [50, 68, 38, 0], [54, 72, 40, 0], [58, 74, 42, 0], [62, 76, 42, 0]],
};

const Xaxis = new THREE.Vector3(1, 0, 0), Zaxis = new THREE.Vector3(0, 0, 1);
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), still = new THREE.Quaternion();
const v1 = new THREE.Vector3(), m1 = new THREE.Matrix4();
const BEND = 58 * RAD; // le poignet ne plie pas plus
const LONGER = 1.7;    // l'avant-bras du modèle s'arrête au coude : allongé, son bout reste toujours hors de l'image

export class Hand {
  // side : 'right' ou 'left'. Renvoie un objet vide tant que le modèle n'est pas chargé (ready = false)
  constructor(side) {
    this.side = side;
    this.root = new THREE.Group();   // à placer là où doit être le poignet
    this.mirror = new THREE.Group(); // la main gauche est le reflet de la droite
    if (side === 'left') this.mirror.scale.x = -1;
    this.root.add(this.mirror);
    this.pose = GRIPS.relaxed.map((f) => [...f]);
    this.ready = false;
  }

  load() {
    if (this.ready) return true;
    const model = prop('Squelette');
    if (!model) return false;
    this.model = model;
    this.mirror.add(model);
    this.bones = [1, 2, 3, 4, 5].map((i) => [1, 2, 3].map((j) => {
      const bone = model.getObjectByName(`d${i}${j}`);
      return { bone, rest: bone.quaternion.clone() };
    }));
    // Avant-bras et paume : leurs places de départ, dans le repère de la main (voir reach)
    this.arm = model.getObjectByName('avantbras');
    this.palm = model.getObjectByName('paume');
    model.updateMatrixWorld(true);
    const inside = this.arm.parent.matrixWorld.clone().invert();
    this.armRest = this.arm.matrixWorld.clone().premultiply(inside);
    this.palmRest = this.palm.matrixWorld.clone().premultiply(inside);
    const a = new THREE.Vector3().setFromMatrixPosition(this.armRest).normalize(), k = LONGER - 1;
    this.armRest.premultiply(new THREE.Matrix4().set(
      1 + k * a.x * a.x, k * a.x * a.y, k * a.x * a.z, 0, k * a.y * a.x, 1 + k * a.y * a.y, k * a.y * a.z, 0,
      k * a.z * a.x, k * a.z * a.y, 1 + k * a.z * a.z, 0, 0, 0, 0, 1));
    this.arm.matrixAutoUpdate = this.palm.matrixAutoUpdate = false;
    this.turnArm(still);
    model.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
    this.ready = true;
    this.dress(this.character ?? 'hugues');
    this.apply();
    return true;
  }

  // Peau et manche du personnage (t-shirt : avant-bras nu, la manche est retirée)
  dress(key) {
    this.character = key;
    const ch = CHARACTERS[key];
    if (!this.ready || !ch) return;
    tint(this.model, 'Main', new THREE.Color(ch.skin).multiplyScalar(1.12));
    tint(this.model, 'Manche', new THREE.Color(ch.sleeve ?? ch.top).multiplyScalar(1.5).addScalar(0.012));
    const bare = ch.sleeve === ch.skin;
    this.model.traverse((o) => { if (o.isMesh && o.material.name.startsWith('Manche')) o.visible = !bare; });
  }

  // Le poignet plie pour que l'avant-bras aille vers le coude (elbow : même repère que root)
  reach(elbow) {
    if (!this.ready) return;
    v1.copy(elbow).sub(this.root.position).applyQuaternion(q1.copy(this.root.quaternion).invert()).normalize();
    if (this.side === 'left') v1.x *= -1;
    const angle = Math.acos(Math.min(1, v1.z));
    q2.setFromUnitVectors(Zaxis, v1);
    if (angle > BEND) q2.slerp(still, 1 - BEND / angle);
    this.turnArm(q2);
  }

  turnArm(q) {
    this.arm.matrix.copy(this.armRest).premultiply(m1.makeRotationFromQuaternion(q));
    this.palm.matrix.copy(this.arm.matrix).invert().multiply(this.palmRest); // la main, elle, ne bouge pas
    this.arm.matrixWorldNeedsUpdate = true;
  }

  // Va vers une prise ; k = part du chemin parcourue à cette image (1 = tout de suite)
  toward(grip, k = 1) {
    const target = typeof grip === 'string' ? GRIPS[grip] : grip;
    this.pose.forEach((f, i) => f.forEach((v, j) => { f[j] = v + ((target[i][j] ?? 0) - v) * k; }));
  }

  // Applique les angles au squelette
  apply() {
    if (!this.ready) return;
    this.bones.forEach((finger, i) => finger.forEach(({ bone, rest }, j) => {
      q1.setFromAxisAngle(Xaxis, this.pose[i][j] * RAD);
      if (j === 0) q1.premultiply(q2.setFromAxisAngle(Zaxis, this.pose[i][3] * RAD));
      bone.quaternion.copy(rest).multiply(q1);
    }));
  }
}

// Mélange de deux prises (0 = a, 1 = b)
export const mixGrips = (a, b, k) => GRIPS[a].map((f, i) => f.map((v, j) => v + (GRIPS[b][i][j] - v) * k));
