// Les armes et leurs projectiles.
// Un projectile est simulé chez TOUS les joueurs (pour l'affichage),
// mais seul l'hôte décide s'il touche quelqu'un (voir combat.js).
//
// - Condensateur explosif : lancé en cloche, il explose en redescendant à 1 m du sol, ou tout de
//   suite s'il touche quelqu'un (l'explosion est gérée par combat.js). Il rebondit sur les murs
//   et le plafond ; s'il retombe sur le dessus d'un meuble, il explose là.
// - Câble coaxial : le bout du câble part comme un fouet jusqu'à 6 m puis revient dans la main.
//   Il ne blesse qu'à l'aller, et une seule personne par coup.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { room } from './map.js';
import { sfx } from './audio.js';
import { particles } from './effects.js';
import { makeCapacitor, makeConnector, CABLE_SEGMENT, CABLE_MATERIAL } from './weaponModels.js';

export const WEAPON_LIST = ['slingshot', 'blowgun', 'boomerang', 'capacitor', 'coax'];

export const WEAPON_NAMES = {
  slingshot: 'Lance-pierre',
  blowgun: 'Sarbacane',
  boomerang: 'Boomerang',
  capacitor: 'Condensateur explosif',
  coax: 'Câble coaxial',
};

const CABLE_PIECES = 16; // nombre de tronçons du câble lancé
const MAX_STEP = 0.15;   // un projectile avance par petits pas (m) : il ne saute pas par-dessus une cloison fine
const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();

// ---------- Apparence des projectiles (low-poly) ----------
function makeMesh(weapon) {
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
  if (weapon === 'capacitor') {
    const c = makeCapacitor();
    c.scale.setScalar(1.3); // un peu plus gros que dans la main : bien visible en vol
    return c;
  }
  if (weapon === 'coax') {
    const tip = makeConnector();
    tip.scale.setScalar(1.6);
    return tip;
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

// ---------- Projectile ----------
export class Projectile {
  // opts : { pid, owner, weapon, origin:Vector3, dir:Vector3, charge }
  constructor(scene, opts) {
    const W = CONFIG.weapons[opts.weapon];
    this.range = W.range ?? Infinity; // distance max (le boomerang et le câble, eux, font demi-tour)
    this.scene = scene;
    this.pid = opts.pid;
    this.owner = opts.owner;
    this.weapon = opts.weapon;
    this.charge = opts.charge ?? 1;
    this.boost = 1; // multiplicateur de dégâts (Auto-tremblement de Gilles : ×2)
    this.radius = W.radius;
    this.gravity = W.gravity ?? 0;
    this.pos = opts.origin.clone();
    this.prev = this.pos.clone(); // position à l'image précédente (pour ne rien traverser entre deux images)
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

    // Boomerang et câble : aller puis retour
    this.travelled = 0;
    this.returning = false;

    this.mesh = makeMesh(this.weapon);
    this.mesh.position.copy(this.pos);
    scene.add(this.mesh);

    if (this.weapon === 'capacitor') {
      // Il tournoie en vol en crépitant
      this.spinAxis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.sparkTimer = 0;
    }
    if (this.weapon === 'coax') {
      // Le câble lui-même : des tronçons étirés entre la main du lanceur et le bout
      this.cable = new THREE.InstancedMesh(CABLE_SEGMENT, CABLE_MATERIAL, CABLE_PIECES);
      this.cable.frustumCulled = false;
      this.cable.castShadow = true;
      this.cable.count = 0; // rien d'affiché tant que le câble n'est pas placé (voir drawCable)
      this.cablePoints = Array.from({ length: CABLE_PIECES + 1 }, () => new THREE.Vector3());
      this.matrix = new THREE.Matrix4();
      this.quat = new THREE.Quaternion();
      this.scale = new THREE.Vector3(1, 1, 1);
      scene.add(this.cable);
    }
  }

  // Dégâts infligés (calculés par l'hôte). Condensateur : dégâts au centre de l'explosion.
  get damage() {
    const W = CONFIG.weapons[this.weapon];
    const base = this.weapon === 'slingshot' ? Math.round(W.minDamage + (W.maxDamage - W.minDamage) * this.charge) : W.damage;
    return base * this.boost;
  }

  // Câble qui revient : il ne touche plus personne
  get harmless() { return this.weapon === 'coax' && this.returning; }

  // Condensateur : il explose (combat.js montre l'explosion et, chez l'hôte, blesse autour)
  detonate() { this.dead = true; this.exploded = true; }

  // Câble : fin du coup de fouet, le bout revient dans la main (avec un claquement)
  retract() {
    if (this.returning) return;
    this.returning = true;
    sfx.play('coaxCrack', this.pos.clone());
  }

  // ownerPos : position actuelle du lanceur (retour du boomerang)
  // ownerHand : position de sa main (départ et retour du câble)
  update(dt, colliders, ownerPos, ownerHand = null) {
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
    } else if (this.weapon === 'coax') {
      const W = CONFIG.weapons.coax;
      if (!this.returning) {
        this.vel.copy(this.dir).multiplyScalar(W.speed);
        this.travelled += W.speed * dt;
        if (this.travelled >= W.range) this.retract(); // câble tendu au maximum : clac !
      }
      if (this.returning) {
        const target = ownerHand ?? (ownerPos ? tmp.copy(ownerPos).setY(ownerPos.y + 1.2) : null);
        const to = target ? target.clone().sub(this.pos) : null;
        if (!to || to.length() < 0.4) { this.dead = true; this.caught = true; return; }
        this.vel.copy(to.normalize().multiplyScalar(W.returnSpeed));
      }
      if (this.age > 1.5) { this.dead = true; this.caught = true; return; }
    } else {
      this.vel.y -= this.gravity * dt;
      this.travelled += this.speed * dt;
      if (this.travelled > this.range) { this.dead = true; return; }
    }

    this.prev.copy(this.pos);
    const touched = this.move(dt, colliders); // avance, jusqu'au décor s'il est sur le trajet
    this.mesh.position.copy(this.pos);
    if (this.weapon === 'capacitor') {
      this.mesh.rotateOnAxis(this.spinAxis, dt * 13);
    } else if (this.weapon === 'coax') {
      this.drawCable(ownerHand ?? this.pos);
    } else if (this.weapon !== 'boomerang') { // orienté dans le sens du vol
      this.mesh.lookAt(this.pos.clone().add(this.vel));
    }

    if (this.weapon === 'capacitor') {
      // Petites étincelles bleues derrière lui
      this.sparkTimer += dt;
      if (this.sparkTimer > 0.04) {
        this.sparkTimer = 0;
        particles.burst(this.pos, { color: 0x9fd8ff, count: 2, speed: 1.2, size: 0.035, life: 0.25, gravity: 0 });
      }
    } else if (touched) { // Collision avec le décor
      if (this.weapon === 'boomerang') this.returning = true; // il rebondit et revient
      else if (this.weapon === 'coax') { // le bout du câble claque contre le décor et revient
        particles.burst(this.pos, { color: 0xd2d4d8, count: 6, speed: 2.5, size: 0.04, life: 0.3 });
        this.retract();
      } else { this.dead = true; this.hitWorld = true; } // (pour l'effet d'impact)
    }
    if (this.age > 5) { if (this.weapon === 'capacitor') this.detonate(); else this.dead = true; }
  }

  // Avance pendant dt. Renvoie true si le projectile touche le décor : il est alors arrêté juste là.
  // Boomerang et câble qui reviennent : rien ne les arrête.
  move(dt, colliders) {
    const steps = Math.max(1, Math.ceil((this.vel.length() * dt) / MAX_STEP));
    for (let i = 0; i <= steps && !this.dead; i++) { // i = 0 : le point de départ (tireur collé à un mur)
      if (i > 0) this.pos.addScaledVector(this.vel, dt / steps);
      if (this.weapon === 'capacitor') {
        // Explose en redescendant à 1 m du sol ; rebondit sur les murs et le plafond
        if (this.vel.y < 0 && this.pos.y <= CONFIG.weapons.capacitor.burstHeight) this.detonate();
        else this.bounce(colliders);
      } else if (!this.returning && this.hitsWorld(colliders)) return true;
    }
    return false;
  }

  // Le câble ondule comme un fouet en partant (l'onde s'efface quand il se tend),
  // puis pend un peu en revenant
  drawCable(from) {
    const to = this.pos;
    const W = CONFIG.weapons.coax;
    const along = tmp.subVectors(to, from);
    const length = along.length();
    const side = new THREE.Vector3().crossVectors(along, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const stretch = Math.min(1, this.travelled / W.range);
    const wave = this.returning ? 0.1 : 0.35 * (1 - stretch);
    const sag = this.returning ? Math.min(0.5, length * 0.1) : 0.03 * length;
    const pts = this.cablePoints;
    for (let i = 0; i <= CABLE_PIECES; i++) {
      const s = i / CABLE_PIECES;
      const bulge = Math.sin(Math.PI * s); // rien aux deux bouts, le plus au milieu
      pts[i].lerpVectors(from, to, s);
      pts[i].y -= sag * bulge;
      pts[i].addScaledVector(side, Math.sin(s * Math.PI * 3 - this.age * 40) * wave * bulge);
    }
    for (let i = 0; i < CABLE_PIECES; i++) {
      const a = pts[i], b = pts[i + 1];
      const d = tmp.subVectors(b, a);
      const len = d.length();
      this.quat.setFromUnitVectors(UP, len > 1e-6 ? d.divideScalar(len) : UP);
      this.scale.set(1, len, 1);
      this.matrix.compose(a.clone().lerp(b, 0.5), this.quat, this.scale);
      this.cable.setMatrixAt(i, this.matrix);
    }
    this.cable.count = CABLE_PIECES;
    this.cable.instanceMatrix.needsUpdate = true;
    // Le connecteur pointe dans le prolongement du câble
    this.mesh.lookAt(tmp.subVectors(to, pts[CABLE_PIECES - 1]).add(to));
  }

  // Condensateur : il rebondit (en perdant de la vitesse) sur le plafond, les murs et le côté des meubles.
  // S'il retombe sur le dessus d'un meuble, il explose : il ne pourrait plus descendre à 1 m du sol.
  bounce(colliders) {
    const r = this.radius;
    const H = room.wallHeight;
    if (this.pos.y + r > H) { // plafond
      this.pos.y = H - r;
      this.vel.y = -Math.abs(this.vel.y) * 0.5;
      this.bounced();
    }
    const closest = new THREE.Vector3();
    for (const c of colliders) {
      c.clampPoint(this.pos, closest);
      if (this.dead || closest.distanceToSquared(this.pos) >= r * r) continue;
      const n = this.pos.clone().sub(closest);
      if (n.lengthSq() < 1e-8) n.copy(this.vel).negate(); // centre déjà dans le meuble : on recule
      n.normalize();
      if (n.y > 0.7) { // sur le dessus d'un meuble…
        if (this.vel.y <= 0) { this.detonate(); return; } // …il retombe dessus : il explose là
        this.pos.copy(closest).addScaledVector(n, r + 0.01); // …il le frôle en montant : il continue
        continue;
      }
      const vn = this.vel.dot(n);
      if (vn < 0) this.vel.addScaledVector(n, -2 * vn).multiplyScalar(0.55);
      this.pos.copy(closest).addScaledVector(n, r + 0.01);
      this.bounced();
    }
  }

  bounced() {
    this.bounces = (this.bounces ?? 0) + 1;
    sfx.play('impact', this.pos.clone());
    if (this.bounces > 4) this.detonate(); // sécurité : coincé entre deux murs
  }

  hitsWorld(colliders) {
    // Boomerang et câble : grand rayon contre les joueurs, petit contre le décor (sinon ils accrochent tout)
    const r = this.weapon === 'boomerang' || this.weapon === 'coax' ? 0.1 : this.radius;
    if (this.pos.y - r < 0 || this.pos.y + r > room.wallHeight) return true;
    const closest = new THREE.Vector3();
    for (const c of colliders) {
      c.clampPoint(this.pos, closest);
      if (closest.distanceToSquared(this.pos) < r * r) return true;
    }
    return false;
  }

  // Le projectile touche-t-il un joueur dont les pieds sont en `feet` ?
  // Condensateur et câble : on vérifie tout le trajet depuis l'image précédente (rien ne passe à travers)
  hitsPlayer(feet) {
    const { hitRadius, hitHeight } = CONFIG.combat;
    const rr = hitRadius + this.radius;
    const swept = this.weapon === 'capacitor' || this.weapon === 'coax';
    const steps = swept ? Math.max(1, Math.ceil(this.prev.distanceTo(this.pos) / 0.2)) : 1;
    for (let i = 1; i <= steps; i++) {
      const q = steps === 1 ? this.pos : tmp.lerpVectors(this.prev, this.pos, i / steps);
      const dx = q.x - feet.x, dz = q.z - feet.z;
      if (dx * dx + dz * dz < rr * rr && q.y > feet.y - this.radius && q.y < feet.y + hitHeight + this.radius) return true;
    }
    return false;
  }

  dispose() {
    this.scene.remove(this.mesh);
    if (this.cable) { this.scene.remove(this.cable); this.cable.dispose(); } // (forme et matière partagées : gardées)
  }
}
