// Secousses de la caméra : explosions, Tremblement de Gilles… Elles ne changent pas la visée : la caméra n'est
// décalée que pour dessiner l'image (voir main.js). Rien ne bouge si le système demande moins d'animations.

import * as THREE from 'three';

const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const wave = (t, a, b, c) => Math.sin(t * a) * 0.5 + Math.sin(t * b + 1.7) * 0.32 + Math.sin(t * c + 4.1) * 0.18;

class Shake {
  constructor() { this.level = 0; this.hold = 0; this.time = 0; this.camera = null; }

  init(camera) { this.camera = camera; }

  // Secousse venue d'un point : pleine force tout près, nulle au-delà de `reach` mètres
  add(pos, strength = 1, reach = 12) {
    const d = pos && this.camera ? pos.distanceTo(this.camera.position) : 0;
    this.level = Math.max(this.level, strength * Math.max(0, 1 - d / reach) ** 1.3);
  }

  update(dt) {
    this.time += dt;
    this.level = Math.max(0, this.level - dt * (0.5 + this.level * 1.6));
  }

  // Décale la caméra juste avant de dessiner ; renvoie la fonction qui la remet en place
  apply(camera) {
    const k = calm?.matches ? 0 : Math.max(this.level, this.hold);
    if (k < 0.002) return () => {};
    const p = camera.position.clone(), q = camera.quaternion.clone(), t = this.time;
    camera.position.x += wave(t, 53, 97, 151) * 0.035 * k;
    camera.position.y += wave(t + 9, 61, 89, 163) * 0.045 * k;
    camera.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
      wave(t + 3, 47, 83, 131) * 0.022 * k, wave(t + 5, 41, 79, 127) * 0.018 * k, wave(t + 7, 37, 71, 113) * 0.02 * k)));
    camera.updateMatrixWorld();
    return () => { camera.position.copy(p); camera.quaternion.copy(q); camera.updateMatrixWorld(); };
  }
}

export const shake = new Shake();
