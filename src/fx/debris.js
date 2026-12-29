// Débris solides : gravats, échardes, bandes d'aluminium et de papier, éclats de verre.
// Ils volent, rebondissent, glissent, restent un moment par terre puis disparaissent.

import * as THREE from 'three';
import { collide } from './physics.js';
import { reflective } from './environment.js';

const MAX = 150;       // par sorte ; au-delà, les plus vieux sont remplacés
const REST = 9;        // secondes passées au sol avant de disparaître
const UP = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4(), tmpS = new THREE.Vector3(), tmpC = new THREE.Color();

// Caillou irrégulier : une sphère grossière aux sommets déplacés
function chunkShape() {
  const g = new THREE.IcosahedronGeometry(0.5, 0);
  const p = g.attributes.position, moved = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join();
    if (!moved.has(key)) moved.set(key, 0.65 + Math.random() * 0.5);
    const k = moved.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.75, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

// Bande de métal ou de papier, enroulée comme l'intérieur d'un condensateur
function stripShape() {
  const g = new THREE.PlaneGeometry(1, 0.32, 12, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = (p.getX(i) + 0.5) * 5.2, r = 0.1 + a * 0.035;
    p.setXYZ(i, Math.cos(a) * r, p.getY(i), Math.sin(a) * r);
  }
  g.rotateX(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

// Éclat de verre : un triangle épais
function shardShape() {
  const s = new THREE.Shape([new THREE.Vector2(-0.5, -0.3), new THREE.Vector2(0.45, -0.38), new THREE.Vector2(0.1, 0.5)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  return g;
}

const KINDS = {
  chunk: () => [chunkShape(), new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true })],
  strip: () => [stripShape(), new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide })],
  shard: () => [shardShape(), new THREE.MeshStandardMaterial({ roughness: 0.05, metalness: 0, transparent: true, opacity: 0.62 })],
};

class Debris {
  init(scene) {
    this.kinds = {};
    for (const [kind, make] of Object.entries(KINDS)) {
      const [geometry, material] = make();
      const mesh = new THREE.InstancedMesh(geometry, kind === 'chunk' ? material : reflective(material, kind === 'shard' ? 1.6 : 1), MAX);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, tmpC.set(0xffffff));
      mesh.frustumCulled = false;
      mesh.castShadow = kind !== 'shard';
      mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.visible = false;
      scene.add(mesh);
      this.kinds[kind] = { mesh, list: [], moving: false };
    }
  }

  // Projette des débris. kind : 'chunk', 'strip' ou 'shard' · size [min, max] en mètres
  // dir : direction moyenne · spread : 0 = tous dans cette direction, 1 = dans tous les sens
  throw(kind, pos, { count = 10, speed = 4, size = [0.01, 0.03], colors = [0xb8b2a6], dir = UP, spread = 0.8, bounce = 0.32, slim = 1, rest = REST } = {}) {
    const k = this.kinds?.[kind];
    if (!k) return;
    for (let i = 0; i < count; i++) {
      const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()
        .multiplyScalar(spread).addScaledVector(dir, 1).normalize().multiplyScalar(speed * (0.35 + Math.random() * 0.85));
      const s = size[0] + (size[1] - size[0]) * Math.random() ** 2;
      if (k.list.length >= MAX) k.list.shift();
      k.list.push({
        pos: pos.clone(), vel, bounce, age: 0, still: 0, rest: rest * (0.6 + Math.random() * 0.8),
        scale: new THREE.Vector3(s * slim, s * slim * (0.7 + Math.random() * 0.6), s),
        quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)),
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        turn: 8 + Math.random() * 22, air: kind === 'strip' ? 2.6 : 0.15,
        color: new THREE.Color(colors[Math.floor(Math.random() * colors.length)]).multiplyScalar(0.8 + Math.random() * 0.35),
      });
    }
    k.moving = true;
  }

  update(dt) {
    for (const k of Object.values(this.kinds ?? {})) {
      if (!k.list.length && !k.mesh.count) continue;
      k.list = k.list.filter((p) => p.still < p.rest && p.age < 25);
      k.list.forEach((p, i) => {
        p.age += dt;
        if (!p.still) this.fly(p, dt); else p.still += dt;
        const out = Math.min(1, (p.rest - p.still) / 0.6); // rétrécit à la fin
        tmpM.compose(p.pos, p.quat, tmpS.copy(p.scale).multiplyScalar(out));
        k.mesh.setMatrixAt(i, tmpM);
        k.mesh.setColorAt(i, p.color);
      });
      k.mesh.count = k.list.length;
      k.mesh.visible = k.mesh.count > 0;
      k.mesh.instanceMatrix.needsUpdate = true;
      k.mesh.instanceColor.needsUpdate = true;
    }
  }

  fly(p, dt) {
    p.vel.y -= 9.8 * dt;
    p.vel.multiplyScalar(Math.exp(-p.air * dt));
    p.pos.addScaledVector(p.vel, dt);
    p.quat.premultiply(tmpQ.setFromAxisAngle(p.axis, p.turn * dt));
    const thick = Math.min(p.scale.x, p.scale.y, p.scale.z) * 0.35;
    const touched = collide(p.pos, p.vel, thick, p.bounce);
    if (!touched) return;
    p.turn *= 0.6;
    if (touched !== 'y+' || p.vel.lengthSq() > 0.25) return;
    // Posé : à plat, immobile
    p.still = dt;
    p.quat.setFromAxisAngle(UP, Math.random() * 6.28);
  }

  clear() { for (const k of Object.values(this.kinds ?? {})) k.list = []; }
}

export const debris = new Debris();
