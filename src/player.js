// Le joueur local : déplacement, saut, gravité, collisions, caméra.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { room } from './map.js';

const P = CONFIG.player;
const EPS = 1e-4;
export const NO_INPUT = { isDown: () => false, consumeMouse: () => ({ x: 0, y: 0 }) };

// Chevauchement strict : se toucher (ex. être debout sur une paillasse) ne compte pas
function overlaps(a, b) {
  return a.min.x < b.max.x - EPS && a.max.x > b.min.x + EPS &&
         a.min.y < b.max.y - EPS && a.max.y > b.min.y + EPS &&
         a.min.z < b.max.z - EPS && a.max.z > b.min.z + EPS;
}

export class Player {
  constructor(camera, colliders, spawn) {
    this.camera = camera;
    this.colliders = colliders;
    this.position = new THREE.Vector3(); // position des PIEDS
    this.velocity = new THREE.Vector3();
    this.yaw = 0;   // rotation gauche/droite
    this.pitch = 0; // rotation haut/bas
    this.onGround = false;
    this.jumping = false; // en plein saut (et pas en train de tomber ou d'être tiré)
    this.health = P.maxHealth;
    this.speedFactor = 1; // < 1 : ralenti par une capacité (pancarte de Mael)
    this.climb = 0;       // hauteur que la vue doit encore rattraper après être monté sur un meuble
    this.seated = false;  // ligoté à une chaise : la vue descend
    this.low = 0;
    camera.rotation.order = 'YXZ';
    this.respawn(spawn);
  }

  respawn(spawn) {
    this.position.set(spawn.x, 0, spawn.z);
    this.velocity.set(0, 0, 0);
    this.yaw = spawn.yaw;
    this.pitch = 0;
    this.climb = this.low = 0;
    this.seated = this.jumping = false;
    this.health = P.maxHealth;
    this.alive = true;
  }

  update(dt, input) {
    if (!this.alive) input = NO_INPUT; // un joueur éliminé ne bouge plus
    // --- Visée à la souris ---
    const m = input.consumeMouse();
    this.yaw -= m.x * P.mouseSensitivity;
    this.pitch -= m.y * P.mouseSensitivity * (input.invertY ? -1 : 1); // option "Inverser l'axe Y"
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch));

    // --- Direction voulue (ZQSD) ---
    const jump = { ...P, ...room.jump }; // une salle peut avoir son propre saut (voir CONFIG.realRoom.jump)
    const speed = this.jumping ? jump.airSpeed : P.walkSpeed;
    const fwd = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
    const side = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
    const wish = new THREE.Vector3(side, 0, -fwd);
    if (wish.lengthSq() > 0) wish.normalize();
    wish.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).multiplyScalar(speed * this.speedFactor);

    // Au sol : réponse immédiate (nerveux). En l'air : contrôle partiel.
    const k = this.onGround ? 1 : Math.min(1, P.airControl * dt * 10);
    this.velocity.x += (wish.x - this.velocity.x) * k;
    this.velocity.z += (wish.z - this.velocity.z) * k;

    // --- Saut + gravité ---
    if (this.onGround && input.isDown('jump')) {
      this.velocity.y = jump.jumpSpeed;
      this.onGround = false;
      this.jumping = true;
    }
    // Vitesse moyenne pendant l'image : le saut monte aussi haut sur un PC lent que sur un PC rapide
    const before = this.velocity.y;
    this.velocity.y -= (this.jumping ? jump.gravity : P.gravity) * dt;
    const rise = ((before + this.velocity.y) / 2) * dt;

    // --- Déplacement axe par axe, avec collisions ---
    this.moveAxis('x', this.velocity.x * dt);
    this.moveAxis('z', this.velocity.z * dt);
    const climbed = this.climbed;
    this.climbed = false;
    this.onGround = false;
    this.moveAxis('y', climbed ? -0.001 : rise);
    if (this.position.y <= 0) {
      this.position.y = 0;
      this.velocity.y = 0;
      this.onGround = true;
    }
    if (this.onGround) this.jumping = false;

    // --- Caméra ---
    this.climb *= Math.exp(-16 * dt); // la vue monte en douceur sur le meuble
    this.low += ((this.seated ? P.seated : 0) - this.low) * (1 - Math.exp(-11 * dt));
    this.camera.position.set(this.position.x, this.position.y + P.eyeHeight - this.climb - this.low, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  // Boîte de collision du joueur à sa position actuelle
  bounds(out = new THREE.Box3()) {
    const r = P.radius;
    out.min.set(this.position.x - r, this.position.y, this.position.z - r);
    out.max.set(this.position.x + r, this.position.y + P.height, this.position.z + r);
    return out;
  }

  moveAxis(axis, amount) {
    if (amount === 0) return;
    this.position[axis] += amount;
    const b = this.bounds();
    for (const c of this.colliders) {
      if (!overlaps(b, c)) continue;
      // On recule juste ce qu'il faut pour ne plus toucher l'obstacle
      if (axis === 'y') {
        if (amount < 0) { this.position.y = c.max.y; this.onGround = true; }
        else this.position.y = c.min.y - P.height;
        this.velocity.y = 0;
      } else if (!this.climbOnto(c)) {
        const r = P.radius + 0.001;
        this.position[axis] = amount > 0 ? c.min[axis] - r : c.max[axis] + r;
        this.velocity[axis] = 0;
      }
      this.bounds(b);
    }
  }

  // En sautant contre un meuble bas dont le dessus est presque à hauteur des pieds : on monte dessus,
  // s'il y a la place de s'y tenir debout. Renvoie true si on est monté.
  climbOnto(c) {
    const height = c.max.y - this.position.y;
    if (this.onGround || height > P.ledge || c.max.y > P.maxClimb) return false;
    const from = this.position.y;
    this.position.y = c.max.y;
    const b = this.bounds();
    if (this.colliders.some((other) => overlaps(b, other))) { this.position.y = from; return false; }
    this.climb += height;
    this.velocity.y = 0;
    this.climbed = true;
    return true;
  }
}
