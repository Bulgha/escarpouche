// Effets visuels : petites gerbes de particules low-poly (impacts, explosions, éliminations…).
// Utilisation : particles.burst(position, { color, count, speed, size, life, gravity, up })
//               particles.shockwave(position, rayon, couleur)   onde de choc d'une explosion

import * as THREE from 'three';

const MAX = 500; // nombre max de particules en même temps
const WAVE_TIME = 0.3; // durée de l'onde de choc (s)

class Particles {
  init(scene) {
    this.scene = scene;
    this.list = [];
    this.waves = [];
    this.geo = new THREE.BoxGeometry(1, 1, 1);
    this.sphere = new THREE.SphereGeometry(1, 18, 12);
    this.materials = new Map(); // une matière par couleur, partagée
  }

  // Onde de choc : une bulle transparente qui grossit jusqu'au rayon de l'explosion puis s'efface
  shockwave(pos, radius, color = 0xffd27a) {
    if (!this.scene || !pos) return;
    const m = new THREE.Mesh(this.sphere, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
    m.position.copy(pos);
    m.scale.setScalar(0.2);
    this.scene.add(m);
    this.waves.push({ m, radius, age: 0 });
  }

  material(color) {
    if (!this.materials.has(color)) {
      this.materials.set(color, new THREE.MeshBasicMaterial({ color, transparent: true }));
    }
    return this.materials.get(color);
  }

  burst(pos, { color = 0xffffff, count = 12, speed = 4, size = 0.08, life = 0.5, gravity = 9, up = 1 } = {}) {
    if (!this.scene || !pos) return;
    for (let i = 0; i < count && this.list.length < MAX; i++) {
      const m = new THREE.Mesh(this.geo, this.material(color));
      m.position.copy(pos);
      m.scale.setScalar(size * (0.6 + Math.random() * 0.8));
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * up, Math.random() - 0.5)
        .normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      this.scene.add(m);
      this.list.push({ m, v, life, age: 0, gravity, size: m.scale.x });
    }
  }

  // Explosion : gerbe orange + fumée sombre
  explosion(pos, radius = 3) {
    this.burst(pos, { color: 0xff9a2e, count: 40, speed: radius * 3, size: 0.18, life: 0.6, gravity: 4, up: 1.5 });
    this.burst(pos, { color: 0xffe066, count: 20, speed: radius * 2, size: 0.12, life: 0.4, gravity: 2, up: 1.5 });
    this.burst(pos, { color: 0x444444, count: 25, speed: radius * 1.2, size: 0.3, life: 1.0, gravity: -1.5, up: 2 });
  }

  update(dt) {
    this.waves = this.waves.filter((w) => {
      w.age += dt;
      const k = Math.min(1, w.age / WAVE_TIME);
      w.m.scale.setScalar(0.2 + (w.radius - 0.2) * (1 - (1 - k) ** 3)); // grossit vite puis ralentit
      w.m.material.opacity = 0.4 * (1 - k);
      if (k < 1) return true;
      this.scene.remove(w.m);
      w.m.material.dispose();
      return false;
    });
    this.list = this.list.filter((p) => {
      p.age += dt;
      if (p.age >= p.life) { this.scene.remove(p.m); return false; }
      p.v.y -= p.gravity * dt;
      p.m.position.addScaledVector(p.v, dt);
      if (p.m.position.y < 0.02) { p.m.position.y = 0.02; p.v.multiplyScalar(0.5); p.v.y = Math.abs(p.v.y) * 0.3; }
      p.m.rotation.x += dt * 6;
      p.m.scale.setScalar(p.size * (1 - p.age / p.life));
      return true;
    });
  }
}

export const particles = new Particles();
