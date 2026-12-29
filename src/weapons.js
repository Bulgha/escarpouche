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
import { effects } from './effects.js';
import { WhipCable } from './fx/whip.js';
import { makePebble, makeDart, makeBoomerang, makeCapacitor, makeConnector } from './weaponModels.js';

export const WEAPON_LIST = ['slingshot', 'blowgun', 'boomerang', 'capacitor', 'coax'];

export const WEAPON_NAMES = {
  slingshot: 'Lance-pierre',
  blowgun: 'Sarbacane',
  boomerang: 'Boomerang',
  capacitor: 'Condensateur explosif',
  coax: 'Câble coaxial',
};

const MAX_STEP = 0.15;   // un projectile avance par petits pas (m) : il ne saute pas par-dessus une cloison fine
const TURN = 9;          // virage du boomerang qui revient (radians par seconde), de plus en plus serré
const tmp = new THREE.Vector3();

// ---------- Apparence des projectiles ----------
// Un peu plus gros qu'en vrai, pour qu'on les voie venir
function makeMesh(weapon) {
  const make = { slingshot: makePebble, blowgun: makeDart, capacitor: makeCapacitor, coax: makeConnector }[weapon];
  if (make) {
    const mesh = new THREE.Group().add(make());
    mesh.scale.setScalar({ slingshot: 1.7, blowgun: 1.35, capacitor: 1.2, coax: 1.5 }[weapon]);
    return mesh;
  }
  // Boomerang : il tourne si vite que ses bras laissent un disque flou
  const mesh = new THREE.Group();
  mesh.blade = makeBoomerang();
  mesh.add(mesh.blade, new THREE.Mesh(new THREE.CircleGeometry(0.3, 40).rotateX(-Math.PI / 2), blurredBlade()));
  mesh.scale.setScalar(1.5);
  return mesh;
}

// Disque flou du boomerang : sa silhouette dessinée à tous les angles, presque transparente
let blurMaterial = null;
function blurredBlade() {
  if (blurMaterial) return blurMaterial;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.translate(128, 128);
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 24;
  for (let i = 0; i < 48; i++) {
    g.rotate((Math.PI * 2) / 48);
    g.strokeStyle = 'rgba(196, 146, 84, 0.045)';
    g.beginPath();
    g.moveTo(-104, 34); g.quadraticCurveTo(0, -44, 104, 34);
    g.stroke();
    g.strokeStyle = 'rgba(150, 40, 30, 0.035)'; // les bandes rouges, près des bouts
    g.beginPath();
    g.moveTo(-84, 18); g.lineTo(-74, 10);
    g.moveTo(84, 18); g.lineTo(74, 10);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  blurMaterial = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.8 });
  return blurMaterial;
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
    this.harmless = false; // vrai pour le câble qui revient : il ne touche plus personne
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
    this.turning = false; // boomerang : demi-tour en cours, en l'air
    this.back = 0;        // …depuis combien de temps il revient (s)
    this.lean = 0.22;     // …et son inclinaison

    this.mesh = makeMesh(this.weapon);
    this.mesh.position.copy(this.pos);
    scene.add(this.mesh);

    if (this.weapon === 'capacitor') {
      // Il tournoie en vol en crépitant
      this.spinAxis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.sparkTimer = 0;
    }
    if (this.weapon === 'coax') this.cable = new WhipCable(scene, this.mesh); // entre la main du lanceur et le bout
    // En vol, on l'entend passer : les pales du boomerang, le grésillement du condensateur
    if (this.weapon === 'boomerang') this.sound = sfx.loop('boomerangFly', this.pos, { doppler: true });
    if (this.weapon === 'capacitor') this.sound = sfx.loop('sizzle', this.pos);
  }

  // Dégâts infligés (calculés par l'hôte). Condensateur : dégâts au centre de l'explosion.
  get damage() {
    const W = CONFIG.weapons[this.weapon];
    const base = this.weapon === 'slingshot' ? Math.round(W.minDamage + (W.maxDamage - W.minDamage) * this.charge) : W.damage;
    return base * this.boost;
  }

  // Condensateur : il explose (combat.js montre l'explosion et, chez l'hôte, blesse autour)
  detonate() { this.dead = true; this.exploded = true; }

  // Câble : fin du coup de fouet, le bout revient dans la main (avec un claquement)
  retract() {
    if (this.returning) return;
    this.returning = true;
    sfx.play('coaxCrack', this.pos);
  }

  // Boomerang : il a touché un mur ou quelqu'un, il rebondit et repart vers son lanceur
  // (déjà sur le retour, il continue sa route)
  turnBack() {
    if (this.returning && !this.turning) return;
    this.returning = true;
    this.turning = false;
    this.vel.negate();
  }

  // Boomerang qui revient. to : ce qu'il reste à parcourir jusqu'au lanceur.
  // Comme un vrai, il vire à plat et vers la gauche, de plus en plus serré, puis file droit vers la main.
  steer(to, dt) {
    this.back += dt;
    const { vel } = this, speed = Math.hypot(vel.x, vel.z), step = TURN * (1 + this.back * 3) * dt;
    const aim = Math.atan2(to.x, to.z);
    let heading = speed > 0.1 ? Math.atan2(vel.x, vel.z) : aim;
    let gap = Math.atan2(Math.sin(aim - heading), Math.cos(aim - heading));
    if (this.turning && gap < -2.4) gap += Math.PI * 2; // demi-tour presque complet : par la gauche
    if (Math.abs(gap) <= step) this.turning = false;
    heading += Math.max(-step, Math.min(step, gap));
    // En hauteur, il rejoint doucement la ligne qui mène à la main : il ne passe jamais sous le sol
    let slope = vel.y / Math.max(speed, 0.1);
    slope += (to.y / Math.max(0.5, Math.hypot(to.x, to.z)) - slope) * (1 - Math.exp(-dt * 12));
    vel.set(Math.sin(heading), slope, Math.cos(heading)).normalize().multiplyScalar(CONFIG.weapons.boomerang.returnSpeed);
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
        if (this.travelled >= W.range) this.returning = this.turning = true; // au bout de sa course : il vire
      }
      if (this.returning && ownerPos) {
        // Revient vers le torse du lanceur
        const target = ownerPos.clone(); target.y += 1.2;
        const to = target.sub(this.pos);
        if (to.length() < 0.8) { this.dead = true; this.caught = true; return; }
        this.steer(to, dt);
      }
      if (this.age > W.maxFlightTime) { this.dead = true; this.caught = true; return; }
      this.mesh.blade.rotation.y += dt * 34; // il tourne sur lui-même…
      const lean = this.turning ? 0.95 : this.returning ? 0.3 : 0.22; // …penché vers l'intérieur de son virage
      this.lean += (lean - this.lean) * (1 - Math.exp(-dt * 12));
      const side = new THREE.Vector3(this.vel.z, 0, -this.vel.x).normalize();
      this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), side.multiplyScalar(this.lean).setY(1).normalize());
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

    this.harmless = this.weapon === 'coax' && this.returning;
    this.prev.copy(this.pos);
    const touched = this.move(dt, colliders); // avance, jusqu'au décor s'il est sur le trajet
    this.mesh.position.copy(this.pos);
    this.sound?.pos.copy(this.pos);
    if (this.weapon === 'capacitor') {
      this.mesh.rotateOnAxis(this.spinAxis, dt * 13);
    } else if (this.weapon === 'coax') {
      this.cable.update(dt, ownerHand ?? this.pos, this.pos, Math.min(1, this.travelled / CONFIG.weapons.coax.range), this.returning);
    } else if (this.weapon !== 'boomerang') { // orienté dans le sens du vol
      this.mesh.lookAt(this.pos.clone().sub(this.vel)); // l'avant des modèles est vers -z
      if (this.weapon === 'slingshot') this.mesh.scale.set(1.7, 1.7, 1.7 * (1 + this.vel.length() * 0.05)); // filé par la vitesse
    }

    if (this.weapon === 'capacitor') {
      // Il crépite entre ses pattes et fume un peu
      this.sparkTimer += dt;
      if (this.sparkTimer > 0.045) {
        this.sparkTimer = 0;
        const legs = new THREE.Vector3(0, -0.1, 0).applyQuaternion(this.mesh.quaternion).add(this.pos);
        effects.arc(legs, legs.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.22)), { life: 0.045, size: 0.0045, parts: 6 });
        if (Math.random() < 0.5) effects.sparks(legs, { count: 2, speed: 1.6, color: 0xbcd8ff, life: 0.25, size: 0.003 });
        effects.puff(legs, { size: 0.03, grow: 0.12, life: 0.6, opacity: 0.22, rise: 0.12, spread: 0.01 });
      }
    } else if (touched) { // Collision avec le décor
      if (this.weapon === 'boomerang') { // il rebondit et revient
        this.strike(0.35);
        this.turnBack();
      }
      else if (this.weapon === 'coax') { // le bout du câble claque contre le décor et revient
        this.strike(0.4);
        this.retract();
      } else { this.dead = true; this.hitWorld = true; } // (pour l'effet d'impact)
    }
    if (this.age > 5) { if (this.weapon === 'capacitor') this.detonate(); else this.dead = true; }
  }

  // Avance pendant dt. Renvoie true si le projectile touche le décor : il est alors arrêté juste là.
  // Boomerang et câble qui reviennent tout droit dans la main : rien ne les arrête.
  move(dt, colliders) {
    const steps = Math.max(1, Math.ceil((this.vel.length() * dt) / MAX_STEP));
    for (let i = 0; i <= steps && !this.dead; i++) { // i = 0 : le point de départ (tireur collé à un mur)
      if (i > 0) this.pos.addScaledVector(this.vel, dt / steps);
      if (this.weapon === 'capacitor') {
        // Explose en redescendant à 1 m du sol ; rebondit sur les murs et le plafond
        if (this.vel.y < 0 && this.pos.y <= CONFIG.weapons.capacitor.burstHeight) this.detonate();
        else this.bounce(colliders);
      } else if ((!this.returning || this.turning) && this.hitsWorld(colliders)) return true;
    }
    return false;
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
    sfx.play('impact', this.pos, { kind: 'can', strength: 0.8 });
    if (this.bounces > 4) this.detonate(); // sécurité : coincé entre deux murs
  }

  // Il frappe le décor : éclats, marque dans le mur, fléchette qui reste plantée, bruit de la matière touchée
  strike(strength = this.weapon === 'slingshot' ? 0.45 + 0.75 * this.charge : 0.3) {
    const dart = this.weapon === 'blowgun';
    const { kind } = effects.impact(this.pos, this.vel, { strength, mark: strength > 0.42 ? 'dent' : null });
    if (dart) effects.stickDart(this.pos, this.vel);
    sfx.play('impact', this.pos, { kind, strength });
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
  hitsPlayer(feet) { return this.hitsBody(feet, CONFIG.combat.hitRadius, CONFIG.combat.hitHeight); }

  // On vérifie tout le trajet depuis l'image précédente, tous les 10 cm : une fléchette fait plus d'un mètre entre
  // deux images, elle passerait à travers
  hitsBody(feet, radius, height) {
    const rr = radius + this.radius, steps = Math.max(1, Math.ceil(this.prev.distanceTo(this.pos) / 0.1));
    for (let i = 0; i <= steps; i++) {
      const q = tmp.lerpVectors(this.prev, this.pos, i / steps), dx = q.x - feet.x, dz = q.z - feet.z;
      if (dx * dx + dz * dz < rr * rr && q.y > feet.y - this.radius && q.y < feet.y + height + this.radius) return true;
    }
    return false;
  }

  dispose() {
    this.scene.remove(this.mesh); // (formes et matières partagées : gardées)
    this.cable?.dispose();
    this.sound?.stop();
  }
}
