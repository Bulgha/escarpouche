// Les armes et leurs projectiles.
// Un projectile est simulé chez TOUS les joueurs (pour l'affichage),
// mais seul l'hôte décide s'il touche quelqu'un (voir combat.js).

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getModel } from './models.js';

export const WEAPON_LIST = ['slingshot', 'blowgun', 'boomerang'];

export const WEAPON_NAMES = {
  slingshot: 'Lance-pierre',
  blowgun: 'Sarbacane',
  boomerang: 'Boomerang',
};

// Réglages d'un projectile : une arme, ou une capacité qui se lance (la Pince de Hugues)
function projDef(type) {
  return CONFIG.weapons[type] ?? (type === 'pince' ? CONFIG.characters.hugues.pince : null);
}

// ---------- Apparence des projectiles (low-poly) ----------
function makeMesh(weapon) {
  if (weapon === 'pince') return makePince();
  if (weapon === 'slingshot') {
    return new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 0),
      new THREE.MeshStandardMaterial({ color: 0x8a8580, flatShading: true }));
  }
  if (weapon === 'blowgun') {
    const g = new THREE.CylinderGeometry(0.015, 0.03, 0.35, 5);
    g.rotateX(Math.PI / 2); // la fléchette pointe vers l'avant
    const dart = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffd23f }));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.08, 5).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xff3fa4 }));
    tip.position.z = 0.17;
    dart.add(tip);
    return dart;
  }
  // Boomerang : deux branches en V
  const group = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0xc8782a, flatShading: true });
  for (const s of [1, -1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.12), m);
    arm.position.x = s * 0.22;
    arm.rotation.y = s * 0.5;
    group.add(arm);
  }
  return group;
}

// Pince brucelles : deux branches métalliques fines qui pivotent à l'arrière
// (forme simple : le fichier Pince3D.step ne se charge pas dans le navigateur)
function makePince() {
  const model = getModel('pince', 1.0); // modèle .glb fourni ? (1 m de long)
  if (model) { model.userData.blades = []; return model; }
  const group = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.8, roughness: 0.3, flatShading: true });
  group.userData.blades = [];
  for (const s of [1, -1]) {
    const pivot = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.9), m);
    blade.position.z = 0.45;            // la branche part du pivot vers l'avant
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.15, 4).rotateX(Math.PI / 2), m);
    tip.position.z = 0.97;
    pivot.add(blade, tip);
    pivot.userData.side = s;
    group.userData.blades.push(pivot);
    group.add(pivot);
  }
  group.position.z = -0.45;
  const wrapper = new THREE.Group(); // centre l'objet sur la position du projectile
  wrapper.add(group);
  wrapper.userData.blades = group.userData.blades;
  return wrapper;
}

// ---------- Projectile ----------
export class Projectile {
  // opts : { pid, owner, weapon, origin:Vector3, dir:Vector3, charge }
  constructor(scene, opts) {
    const W = projDef(opts.weapon);
    this.range = W.range ?? Infinity; // distance max (la pince s'arrête à 5 m)
    this.scene = scene;
    this.pid = opts.pid;
    this.owner = opts.owner;
    this.weapon = opts.weapon;
    this.charge = opts.charge ?? 1;
    this.radius = W.radius;
    this.gravity = W.gravity ?? 0;
    this.pos = opts.origin.clone();
    this.prev = this.pos.clone(); // position à l'image précédente (pour toucher les enfants de Gaspouille)
    this.dir = opts.dir.clone().normalize();
    this.dead = false;
    this.age = 0;
    this.hitTargets = new Set(); // le boomerang ne touche chaque joueur qu'une fois par lancer

    if (this.weapon === 'slingshot') {
      this.speed = W.minSpeed + (W.maxSpeed - W.minSpeed) * this.charge;
    } else {
      this.speed = W.speed;
    }
    this.vel = this.dir.clone().multiplyScalar(this.speed);

    // Boomerang
    this.travelled = 0;
    this.returning = false;

    this.mesh = makeMesh(this.weapon);
    this.mesh.position.copy(this.pos);
    scene.add(this.mesh);
  }

  // Dégâts infligés (calculés par l'hôte)
  get damage() {
    const W = projDef(this.weapon);
    if (this.weapon === 'slingshot') return Math.round(W.minDamage + (W.maxDamage - W.minDamage) * this.charge);
    return W.damage;
  }

  // ownerPos : position actuelle du lanceur (pour le retour du boomerang)
  update(dt, colliders, ownerPos) {
    this.age += dt;

    if (this.weapon === 'boomerang') {
      const W = CONFIG.weapons.boomerang;
      if (!this.returning) {
        this.vel.copy(this.dir).multiplyScalar(W.speed);
        this.travelled += W.speed * dt;
        if (this.travelled >= W.range) this.returning = true;
      }
      if (this.returning && ownerPos) {
        // Revient vers le torse du lanceur
        const target = ownerPos.clone(); target.y += 1.2;
        const to = target.sub(this.pos);
        if (to.length() < 0.8) { this.dead = true; this.caught = true; return; }
        this.vel.copy(to.normalize().multiplyScalar(W.returnSpeed));
      }
      if (this.age > W.maxFlightTime) { this.dead = true; this.caught = true; return; }
      this.mesh.rotation.y += dt * 20; // il tourne sur lui-même
    } else {
      this.vel.y -= this.gravity * dt;
      this.travelled += this.speed * dt;
      if (this.travelled > this.range) { this.dead = true; return; }
    }

    if (this.weapon === 'pince') {
      // La pince s'ouvre et se referme en avançant
      const open = 0.05 + 0.3 * Math.abs(Math.sin(this.age * 14));
      for (const b of this.mesh.userData.blades) b.rotation.y = b.userData.side * open;
    }

    this.prev.copy(this.pos);
    this.pos.addScaledVector(this.vel, dt);
    this.mesh.position.copy(this.pos);
    if (this.weapon !== 'boomerang') { // orienté dans le sens du vol
      this.mesh.lookAt(this.pos.clone().add(this.vel));
    }

    // Collision avec le décor
    if (this.hitsWorld(colliders)) {
      if (this.weapon === 'boomerang') this.returning = true; // il rebondit et revient
      else { this.dead = true; this.hitWorld = true; } // (pour l'effet d'impact)
    }
    if (this.age > 5) this.dead = true;
  }

  hitsWorld(colliders) {
    // Boomerang et pince : grand rayon contre les joueurs, petit contre le décor (sinon ils accrochent tout)
    const r = this.weapon === 'boomerang' || this.weapon === 'pince' ? 0.1 : this.radius;
    if (this.pos.y - r < 0 || this.pos.y + r > CONFIG.arena.wallHeight) return true;
    const closest = new THREE.Vector3();
    for (const c of colliders) {
      c.clampPoint(this.pos, closest);
      if (closest.distanceToSquared(this.pos) < r * r) return true;
    }
    return false;
  }

  // Le projectile touche-t-il un joueur dont les pieds sont en `feet` ?
  hitsPlayer(feet) {
    const { hitRadius, hitHeight } = CONFIG.combat;
    const dx = this.pos.x - feet.x, dz = this.pos.z - feet.z;
    const rr = hitRadius + this.radius;
    return dx * dx + dz * dz < rr * rr &&
      this.pos.y > feet.y - this.radius && this.pos.y < feet.y + hitHeight + this.radius;
  }

  dispose() {
    this.scene.remove(this.mesh);
  }
}
