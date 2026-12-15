// Effets visuels : petites gerbes de particules low-poly (impacts, explosions, éliminations…).
// Utilisation : particles.burst(position, { color, count, speed, size, life, gravity, up })

import * as THREE from 'three';

const MAX = 500; // nombre max de particules en même temps

class Particles {
  init(scene) {
    this.scene = scene;
    this.list = [];
    this.geo = new THREE.BoxGeometry(1, 1, 1);
    this.materials = new Map(); // une matière par couleur, partagée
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
