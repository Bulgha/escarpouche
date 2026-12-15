// Capacités des personnages (A = capacité 1, E = capacité 2).
//
// Chaque personnage a 2 capacités, décrites dans ABILITIES ci-dessous.
// - Le joueur qui utilise une capacité la crée chez lui et prévient les autres ("ability").
// - Les dégâts des capacités sont décidés par l'hôte, comme pour les armes.
// - Tout ce qui est posé (générateur…) disparaît entre deux manches (reset).
//
// Message : ability { a, o:[x,y,z], yaw }   a = nom de la capacité

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { RemotePlayer } from './remotePlayer.js';
import { getModel } from './models.js';
import { sfx } from './audio.js';
import { particles } from './effects.js';
import { sameTeam } from './teams.js';

const H = CONFIG.characters.hugues;
const A = CONFIG.characters.arthur;
const G = CONFIG.characters.gaspouille;

// ---------------- Définition des capacités par personnage ----------------
// use(ctx) renvoie true si la capacité a bien été utilisée (sinon pas de recharge).
export const ABILITIES = {
  hugues: [
    {
      id: 'generator', name: 'Générateur',
      cooldown: Infinity, // un seul par manche : il reste jusqu'à la fin
      use: (ctx) => ctx.placeGenerator(),
    },
    {
      id: 'pince', name: 'Pince',
      cooldown: H.pince.cooldown,
      use: (ctx) => { ctx.combat.fireAbility('pince'); return true; },
    },
  ],
  arthur: [
    {
      id: 'airstrike', name: 'Frappe aérienne',
      cooldown: A.airstrike.cooldown,
      use: (ctx) => ctx.placeAirstrike(),
    },
    {
      id: 'hairWall', name: 'Mur de cheveux',
      cooldown: A.hairWall.cooldown,
      use: (ctx) => ctx.placeHairWall(),
    },
  ],
  gaspouille: [
    {
      id: 'clone', name: 'Clone',
      cooldown: G.clone.cooldown,
      use: (ctx) => ctx.placeClone(),
    },
    {
      id: 'shield', name: 'Bouclier',
      cooldown: G.shield.cooldown,
      use: (ctx) => ctx.announce('shield', ctx.player.position),
    },
  ],
};

export class Abilities {
  constructor({ scene, colliders, net, player, camera, remotes, combat, ui, isAuthority, canAct }) {
    Object.assign(this, { scene, colliders, net, player, camera, remotes, combat, ui, isAuthority, canAct });
    this.effects = [];          // effets temporaires : frappes aériennes, murs de cheveux…
    this.clones = new Map();    // id du clone → Clone
    this.shields = new Map();   // id du propriétaire → Shield
    this.cloneCounter = 0;
    // Les boucliers arrêtent les projectiles des autres joueurs
    combat.blockers.push((p) => [...this.shields.values()].some((s) => s.blocks(p)));
    this.character = 'hugues';
    this.cooldowns = [0, 0];
    this.wasDown = [false, false];
    this.generators = new Map(); // id du propriétaire → Generator
  }

  get myId() { return this.net.myId; }
  get defs() { return ABILITIES[this.character]; }

  setCharacter(c) {
    if (ABILITIES[c]) this.character = c;
  }

  update(dt, input) {
    const active = input.locked && this.player.alive && this.canAct();
    ['ability1', 'ability2'].forEach((key, i) => {
      this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
      const down = active && input.isDown(key);
      if (down && !this.wasDown[i]) this.tryUse(i);
      this.wasDown[i] = down;
    });

    for (const g of this.generators.values()) {
      g.update(dt);
      if (this.isAuthority()) g.damageTick(dt, this.combat);
    }
    // Boucliers : suivent leur propriétaire, disparaissent après 3 s
    for (const [id, s] of this.shields) {
      if (!s.update(dt, this.ownerState(id))) { s.dispose(); this.shields.delete(id); }
    }
    // Clones : avancent tout droit ; obstacle ou 5 s → disparition (calculé chez chacun)
    for (const [cid, c] of this.clones) {
      if (!c.update(dt, this.colliders)) { c.dispose(); this.clones.delete(cid); }
    }
    // Hôte : un clone touché par un tir disparaît (annoncé à tous)
    if (this.isAuthority() && this.canAct()) {
      for (const [cid, c] of this.clones) {
        for (const p of this.combat.projectiles.values()) {
          if (sameTeam(p.owner, c.owner) || p.dead || !p.hitsPlayer(c.position)) continue;
          this.broadcast({ t: 'ability', a: 'cloneHit', cid, pid: p.pid });
          break;
        }
      }
    }
    // Effets temporaires : ils disparaissent d'eux-mêmes quand update renvoie false
    this.effects = this.effects.filter((e) => {
      const alive = e.update(dt, this.isAuthority() ? this.combat : null);
      if (!alive) e.dispose();
      return alive;
    });
    this.updateHud();
  }

  tryUse(i) {
    const def = this.defs[i];
    if (!def || def.todo || this.cooldowns[i] > 0) return;
    if (def.use(this)) this.cooldowns[i] = def.cooldown;
  }

  // ---------- Hugues : Générateur ----------
  placeGenerator() {
    const fwd = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    const pos = this.player.position.clone().addScaledVector(fwd, H.generator.placeDistance);
    pos.y = this.player.position.y;
    // Pas de place (mur, meuble) ? On ne pose pas et on ne consomme pas la capacité
    const [w, h, d] = H.generator.size;
    const box = new THREE.Box3(
      new THREE.Vector3(pos.x - w / 2, pos.y + 0.01, pos.z - d / 2),
      new THREE.Vector3(pos.x + w / 2, pos.y + h, pos.z + d / 2));
    if (this.colliders.some((c) => c.intersectsBox(box))) {
      this.ui.banner('Pas de place ici', 800);
      return false;
    }
    return this.announce('generator', pos);
  }

  // Prévient les autres joueurs et crée l'objet chez soi
  announce(a, pos, extra = {}) {
    const msg = { t: 'ability', a, o: pos.toArray().map((v) => +v.toFixed(3)), yaw: +this.player.yaw.toFixed(3), ...extra };
    this.broadcast(msg);
    return true;
  }

  broadcast(msg) {
    if (this.net.connected) this.net.send(msg);
    this.handleMessage({ ...msg, id: this.myId });
  }

  // Position et orientation actuelles d'un joueur (soi-même ou un adversaire)
  ownerState(id) {
    if (id === this.myId) return { pos: this.player.position, yaw: this.player.yaw };
    const last = this.remotes.get(id)?.buffer.at(-1);
    return last ? { pos: last.pos, yaw: last.yaw } : null;
  }

  // ---------- Gaspouille : Clone ----------
  placeClone() {
    const cid = `${this.myId}-c${this.cloneCounter++}`;
    return this.announce('clone', this.player.position, { cid });
  }

  // ---------- Arthur : Frappe aérienne ----------
  // Le repère se pose là où on vise au sol, même derrière un mur.
  placeAirstrike() {
    this.camera.updateMatrixWorld();
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    let target = null;
    if (dir.y < -0.01) {
      // Intersection de la visée avec le sol (y = 0), sans tenir compte des murs
      target = origin.clone().addScaledVector(dir, -origin.y / dir.y);
    }
    if (!target || target.distanceTo(origin) > A.airstrike.maxRange) {
      const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
      target = origin.clone().addScaledVector(flat, A.airstrike.maxRange);
    }
    // On garde le repère dans la salle
    const { width: W, length: L } = CONFIG.arena;
    target.x = THREE.MathUtils.clamp(target.x, -W / 2 + 0.5, W / 2 - 0.5);
    target.z = THREE.MathUtils.clamp(target.z, -L / 2 + 0.5, L / 2 - 0.5);
    target.y = 0;
    return this.announce('airstrike', target);
  }

  // ---------- Arthur : Mur de cheveux ----------
  placeHairWall() {
    const fwd = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    const pos = this.player.position.clone().addScaledVector(fwd, A.hairWall.distance);
    pos.y = 0;
    return this.announce('hairWall', pos);
  }

  handleMessage(msg) {
    if (msg.t !== 'ability') return;
    const at = msg.o ? new THREE.Vector3(...msg.o) : null;
    // Sons et petits effets d'apparition
    switch (msg.a) {
      case 'generator': sfx.play('place', at); particles.burst(at, { color: 0x999999, count: 16, speed: 3, life: 0.5 }); break;
      case 'airstrike': sfx.play('marker', at); sfx.play('plane', at); break;
      case 'hairWall': sfx.play('hair', at); particles.burst(at, { color: 0xd9662b, count: 20, speed: 3, up: 2 }); break;
      case 'clone': sfx.play('pop', at); break;
      case 'shield': sfx.play('shield', this.ownerState(msg.id)?.pos?.clone()); break;
      case 'cloneHit': {
        const c = this.clones.get(msg.cid);
        if (c) {
          particles.burst(c.position.clone().setY(c.position.y + 1), { color: 0xffffff, count: 24, speed: 3, size: 0.12, life: 0.6, up: 2 });
          sfx.play('pop', c.position.clone());
        }
        break;
      }
    }
    if (msg.a === 'generator') {
      this.generators.get(msg.id)?.dispose(); // un seul à la fois par joueur
      this.generators.set(msg.id, new Generator(this.scene, this.colliders, msg.id,
        new THREE.Vector3(...msg.o), msg.yaw));
    }
    if (msg.a === 'airstrike') this.effects.push(new Airstrike(this.scene, msg.id, new THREE.Vector3(...msg.o)));
    if (msg.a === 'hairWall') this.effects.push(new HairWall(this.scene, new THREE.Vector3(...msg.o), msg.yaw));

    if (msg.a === 'clone') {
      this.clones.set(msg.cid, new Clone(this.scene, msg.id, new THREE.Vector3(...msg.o), msg.yaw));
    }
    if (msg.a === 'cloneHit') {
      this.clones.get(msg.cid)?.dispose();
      this.clones.delete(msg.cid);
      // Le tir s'arrête sur le clone (le boomerang, lui, repart)
      const p = this.combat.projectiles.get(msg.pid);
      if (p?.weapon === 'boomerang') p.returning = true;
      else if (p) this.combat.removeProjectile(msg.pid);
    }
    if (msg.a === 'shield') {
      this.shields.get(msg.id)?.dispose();
      this.shields.set(msg.id, new Shield(this.scene, msg.id));
    }
  }

  // Entre deux manches : on retire tout ce qui est posé et on recharge les capacités
  reset() {
    for (const g of this.generators.values()) g.dispose();
    this.generators.clear();
    for (const e of this.effects) e.dispose();
    this.effects = [];
    for (const c of this.clones.values()) c.dispose();
    this.clones.clear();
    for (const s of this.shields.values()) s.dispose();
    this.shields.clear();
    this.cooldowns = [0, 0];
  }

  updateHud() {
    this.ui.setAbilities(this.defs.map((def, i) => {
      let state = 'prêt';
      if (def.todo) state = 'bientôt';
      else if (def.id === 'generator' && this.generators.has(this.myId)) state = 'posé';
      else if (this.cooldowns[i] > 0) state = `${Math.ceil(this.cooldowns[i])} s`;
      return { key: i === 0 ? 'A' : 'E', name: def.name, state, ready: state === 'prêt' };
    }));
  }
}

// ---------------- Générateur de tension ----------------
// Un gros boîtier posé au sol (bloque joueurs et projectiles) qui émet
// en continu un signal sinusoïdal droit devant lui.
const loader = new THREE.TextureLoader();
let frontTexture = null;
function getFrontTexture() {
  if (frontTexture) return frontTexture;
  frontTexture = loader.load('assets/generateur.jpeg');
  frontTexture.colorSpace = THREE.SRGBColorSpace;
  // On ne garde que la face avant de l'appareil sur la photo
  frontTexture.repeat.set(0.395, 0.645);
  frontTexture.offset.set(0.205, 0.114);
  return frontTexture;
}

class Generator {
  constructor(scene, colliders, owner, pos, yaw) {
    const G = H.generator;
    this.scene = scene;
    this.colliders = colliders;
    this.owner = owner;
    this.pos = pos;
    this.yaw = yaw;
    this.fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    this.tickTimer = 0;
    this.time = 0;

    const [w, h, d] = G.size;
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    this.group.rotation.y = yaw;

    // Boîtier : photo de l'appareil sur la face avant (-z local = vers où Hugues regardait)
    const metal = new THREE.MeshStandardMaterial({ color: 0x9da3a8, metalness: 0.4, roughness: 0.5, flatShading: true });
    const front = new THREE.MeshStandardMaterial({ map: getFrontTexture() });
    // Modèle .glb fourni ? Sinon : boîte avec la photo de l'appareil
    const model = getModel('generator', h, { fitHeight: true });
    if (model) {
      model.rotation.y = Math.PI; // l'avant du modèle (+z en général) vers l'avant du générateur (-z)
      this.group.add(model);
    } else {
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [metal, metal, metal, metal, metal, front]);
      body.position.y = h / 2;
      body.castShadow = body.receiveShadow = true;
      this.group.add(body);
    }

    // Collision : le générateur bloque joueurs et projectiles
    this.collider = new THREE.Box3(
      new THREE.Vector3(pos.x - w / 2, pos.y, pos.z - d / 2),
      new THREE.Vector3(pos.x + w / 2, pos.y + h, pos.z + d / 2));
    colliders.push(this.collider);

    // Longueur du signal : jusqu'au premier mur / meuble haut devant lui
    this.length = this.measureBeam(colliders);

    // Zone touchée : boîte translucide
    const zoneGeo = new THREE.BoxGeometry(G.beamWidth, G.beamHeight, this.length);
    zoneGeo.translate(0, G.beamHeight / 2, -(d / 2 + this.length / 2));
    this.zone = new THREE.Mesh(zoneGeo, new THREE.MeshBasicMaterial({
      color: 0x33ff99, transparent: true, opacity: 0.08, depthWrite: false,
    }));
    this.group.add(this.zone);

    // Signal sinusoïdal animé (plusieurs courbes)
    this.waves = [];
    const N = 120;
    for (let k = 0; k < 3; k++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: k === 0 ? 0x33ff99 : 0x88ffcc }));
      line.userData = { phase: k * 2.1, height: 0.6 + k * 0.5, amp: 0.25 + k * 0.05 };
      this.group.add(line);
      this.waves.push(line);
    }
    scene.add(this.group);
    // Bourdonnement électrique continu, plus fort quand on s'approche
    this.hum = sfx.hum(pos.clone().setY(1));
  }

  measureBeam(colliders) {
    const G = H.generator;
    const start = this.pos.clone().addScaledVector(this.fwd, G.size[2] / 2 + 0.05);
    start.y += 1.2; // au-dessus des paillasses : le signal passe par-dessus
    const ray = new THREE.Ray(start, this.fwd);
    let best = G.beamRange;
    const hit = new THREE.Vector3();
    for (const c of colliders) {
      if (c === this.collider) continue;
      if (ray.intersectBox(c, hit)) best = Math.min(best, hit.distanceTo(start));
    }
    return Math.max(0.5, best);
  }

  update(dt) {
    this.time += dt;
    const d = H.generator.size[2] / 2;
    for (const line of this.waves) {
      const arr = line.geometry.attributes.position.array;
      const n = arr.length / 3;
      const { phase, height, amp } = line.userData;
      for (let i = 0; i < n; i++) {
        const z = (i / (n - 1)) * this.length;
        arr[i * 3] = Math.sin(z * 2.5 - this.time * 12 + phase) * amp * 3; // ondule de gauche à droite
        arr[i * 3 + 1] = height + Math.sin(z * 2.5 - this.time * 12 + phase) * amp;
        arr[i * 3 + 2] = -(d + z);
      }
      line.geometry.attributes.position.needsUpdate = true;
    }
    this.zone.material.opacity = 0.06 + 0.04 * Math.sin(this.time * 8);
  }

  // Hôte uniquement : toutes les 0,5 s, blesse les adversaires dans la zone
  damageTick(dt, combat) {
    const G = H.generator;
    this.tickTimer += dt;
    if (this.tickTimer < G.tickInterval) return;
    this.tickTimer -= G.tickInterval;

    for (const id of combat.allPlayerIds()) {
      if (sameTeam(id, this.owner)) continue; // ni le poseur, ni ses coéquipiers
      const p = combat.positionOf(id);
      if (!p) continue;
      const rel = p.clone().sub(this.pos);
      const along = rel.dot(this.fwd) - G.size[2] / 2;      // distance devant le générateur
      const side = Math.abs(rel.dot(this.right));           // écart sur le côté
      const r = CONFIG.combat.hitRadius;
      if (along < -r || along > this.length + r) continue;
      if (side > G.beamWidth / 2 + r) continue;
      if (rel.y > G.beamHeight) continue;
      // Dégâts : max au contact, min au bout du signal (égaux par défaut)
      const k = Math.min(1, Math.max(0, along / this.length));
      const dmg = Math.round(G.damagePerTick + (G.minDamagePerTick - G.damagePerTick) * k);
      combat.applyDamage(id, dmg, this.owner);
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.hum.stop();
    const i = this.colliders.indexOf(this.collider);
    if (i >= 0) this.colliders.splice(i, 1);
  }
}

// ---------------- Arthur : Frappe aérienne ----------------
// Un repère rouge apparaît au sol (visible par tous, même à travers les murs).
// Un avion traverse la salle et largue un obus qui tombe pile sur le repère
// au bout de `delay` secondes. L'hôte applique les dégâts au moment de l'impact.
class Airstrike {
  constructor(scene, owner, pos) {
    const S = A.airstrike;
    this.scene = scene;
    this.owner = owner;
    this.pos = pos;
    this.time = 0;
    this.exploded = false;
    this.group = new THREE.Group();
    scene.add(this.group);

    // Repère : disque + anneau + colonne, dessinés par-dessus le décor
    const red = (opacity) => new THREE.MeshBasicMaterial({
      color: 0xff3030, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    this.marker = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(S.radius, 32).rotateX(-Math.PI / 2), red(0.15));
    const ring = new THREE.Mesh(new THREE.RingGeometry(S.radius - 0.15, S.radius, 32).rotateX(-Math.PI / 2), red(0.8));
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, CONFIG.arena.wallHeight, 6), red(0.35));
    column.position.y = CONFIG.arena.wallHeight / 2;
    this.marker.add(disc, ring, column);
    this.marker.position.set(pos.x, 0.02, pos.z);
    this.marker.traverse((m) => { m.renderOrder = 10; });
    this.group.add(this.marker);

    // Avion low-poly
    this.plane = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0x5b6b3a, flatShading: true });
    const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, 1.6, 6).rotateZ(Math.PI / 2), body);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 2.0), body);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.4, 0.05), body);
    tail.position.set(-0.7, 0.2, 0);
    const prop = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.08), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    prop.position.x = 0.82;
    this.prop = prop;
    this.plane.add(fus, wing, tail, prop);
    this.plane.visible = false;
    this.group.add(this.plane);

    // Obus
    this.shell = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.3, 2, 6),
      new THREE.MeshStandardMaterial({ color: 0x333333, flatShading: true }));
    this.shell.visible = false;
    this.group.add(this.shell);

    // Explosion
    this.blast = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xff9a2e, transparent: true, opacity: 0.8, depthWrite: false }));
    this.blast.visible = false;
    this.blast.position.copy(pos);
    this.group.add(this.blast);
  }

  // combat est fourni uniquement chez l'hôte (pour appliquer les dégâts)
  update(dt, combat) {
    const S = A.airstrike;
    this.time += dt;
    const t = this.time;
    const dropTime = S.delay - S.fallTime;

    // L'avion passe au-dessus du repère pile au moment du largage
    this.plane.visible = t < S.delay + 1.5;
    this.plane.position.set(this.pos.x + S.planeSpeed * (t - dropTime), S.planeHeight, this.pos.z);
    this.prop.rotation.x += dt * 40;

    // L'obus tombe entre dropTime et delay
    if (t >= dropTime && t < S.delay) {
      const k = (t - dropTime) / S.fallTime;
      this.shell.visible = true;
      this.shell.position.set(this.pos.x, S.planeHeight * (1 - k * k), this.pos.z);
    }

    // Impact
    if (!this.exploded && t >= S.delay) {
      this.exploded = true;
      this.shell.visible = false;
      this.marker.visible = false;
      this.blast.visible = true;
      if (combat) this.applyDamage(combat);
      particles.explosion(this.pos.clone().setY(0.3), S.radius);
      sfx.play('explosion', this.pos);
    }
    if (this.exploded) {
      const k = (t - S.delay) / 0.6;
      this.blast.scale.setScalar(S.radius * Math.min(1, k * 2));
      this.blast.material.opacity = 0.8 * (1 - k);
    }
    return t < S.delay + 1.5;
  }

  applyDamage(combat) {
    const S = A.airstrike;
    for (const id of combat.allPlayerIds()) {
      if (sameTeam(id, this.owner)) continue; // pas de dégâts sur soi ni sur ses coéquipiers
      const p = combat.positionOf(id);
      if (!p) continue;
      const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
      if (Math.hypot(dx, dz) <= S.radius + CONFIG.combat.hitRadius && p.y < 3) {
        combat.applyDamage(id, S.damage, this.owner);
      }
    }
  }

  dispose() { this.scene.remove(this.group); }
}

// ---------------- Arthur : Mur de cheveux ----------------
// Un mur de cheveux roux sort du sol. Il ne bloque NI les joueurs NI les projectiles
// (aucune collision), mais il est opaque : on ne voit pas à travers.
let hairTexture = null;
function getHairTexture() {
  if (hairTexture) return hairTexture;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  // Fond cuivré plein (opaque) sous la frange du haut
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#d9662b'); grad.addColorStop(1, '#8a3412');
  g.fillStyle = grad;
  g.fillRect(0, 30, 256, 226);
  // Mèches ondulées
  const colors = ['#f08a3c', '#c4521d', '#e2743a', '#a8441a', '#ffad66'];
  for (let i = 0; i < 500; i++) {
    const x = Math.random() * 256;
    const top = Math.random() * 40;            // frange irrégulière en haut
    g.strokeStyle = colors[i % colors.length];
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    g.moveTo(x, top);
    for (let y = top; y <= 256; y += 16) g.lineTo(x + Math.sin(y * 0.05 + i) * 4, y);
    g.stroke();
  }
  hairTexture = new THREE.CanvasTexture(c);
  hairTexture.colorSpace = THREE.SRGBColorSpace;
  hairTexture.wrapS = THREE.RepeatWrapping;
  return hairTexture;
}

class HairWall {
  constructor(scene, pos, yaw) {
    const S = A.hairWall;
    this.scene = scene;
    this.time = 0;
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    this.group.rotation.y = yaw; // face à Arthur (perpendiculaire à sa visée)

    const tex = getHairTexture().clone();
    tex.needsUpdate = true;
    tex.repeat.set(S.width / 2, 1);
    const mat = new THREE.MeshStandardMaterial({
      map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9,
    });
    // Deux épaisseurs légèrement décalées pour un effet "touffu"
    this.layers = [];
    for (const off of [-0.08, 0.08]) {
      const geo = new THREE.PlaneGeometry(S.width, S.height, 8, 1);
      geo.translate(0, S.height / 2, 0);
      const m = new THREE.Mesh(geo, mat);
      m.position.z = off;
      this.layers.push(m);
      this.group.add(m);
    }
    this.group.scale.y = 0.01;
    scene.add(this.group);
  }

  update(dt) {
    const S = A.hairWall;
    this.time += dt;
    const t = this.time;
    // Sort du sol, ondule, puis rentre dans le sol à la fin
    const rise = Math.min(1, t / S.riseTime);
    const sink = Math.min(1, Math.max(0, (S.duration - t) / 0.3));
    this.group.scale.y = Math.max(0.01, Math.min(rise, sink));
    this.layers.forEach((m, i) => { m.rotation.x = Math.sin(t * 2 + i) * 0.03; });
    return t < S.duration;
  }

  dispose() { this.scene.remove(this.group); }
}

// ---------------- Gaspouille : Clone ----------------
// Une copie de Gaspouille qui avance tout droit. Aucun dégât.
// Disparaît au premier tir reçu (décidé par l'hôte), contre un obstacle ou au bout de 5 s.
class Clone {
  constructor(scene, owner, pos, yaw) {
    this.owner = owner;
    this.position = pos.clone();
    this.fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.age = 0;
    // Même apparence qu'un vrai joueur Gaspouille
    this.avatar = new RemotePlayer(scene, 'clone', 'gaspouille');
    this.avatar.group.visible = true;
    this.avatar.group.rotation.y = yaw;
    this.avatar.group.position.copy(this.position);
    this.box = new THREE.Box3();
  }

  update(dt, colliders) {
    this.age += dt;
    if (this.age > G.clone.lifetime) return false;
    this.position.addScaledVector(this.fwd, G.clone.speed * dt);
    // Obstacle devant ? (mêmes dimensions qu'un joueur)
    const r = CONFIG.player.radius;
    this.box.min.set(this.position.x - r, this.position.y + 0.05, this.position.z - r);
    this.box.max.set(this.position.x + r, this.position.y + CONFIG.player.height, this.position.z + r);
    if (colliders.some((c) => c.intersectsBox(this.box))) return false;
    this.avatar.group.position.copy(this.position);
    this.avatar.animate(dt, G.clone.speed); // il "marche" comme un vrai joueur
    return true;
  }

  dispose() { this.avatar.dispose(); }
}

// ---------------- Gaspouille : Bouclier ----------------
// Un panneau devant Gaspouille qui le suit pendant 3 s et arrête
// tous les projectiles… sauf les siens.
// (Forme simple : aucun modèle de bouclier n'a été trouvé dans le dossier.)
class Shield {
  constructor(scene, owner) {
    const S = G.shield;
    this.scene = scene;
    this.owner = owner;
    this.time = 0;
    this.center = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.baseY = 0;

    this.group = new THREE.Group();
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(S.width, S.height, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x66ccff, transparent: true, opacity: 0.35, emissive: 0x1a5a80, depthWrite: false }));
    panel.position.y = S.height / 2;
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xe8f6ff, metalness: 0.6, roughness: 0.3 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(S.width + 0.1, 0.08, 0.1), rimMat);
    top.position.y = S.height;
    const bottom = top.clone(); bottom.position.y = 0.02;
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.08, S.height, 0.1), rimMat);
    left.position.set(-S.width / 2, S.height / 2, 0);
    const right = left.clone(); right.position.x = S.width / 2;
    this.panel = panel;
    const model = getModel('shield', S.height, { fitHeight: true });
    if (model) {
      panel.material.opacity = 0; // panneau invisible : le modèle le remplace
      this.model = model;
      this.group.add(panel, model);
    } else {
      this.group.add(panel, top, bottom, left, right);
    }
    this.group.visible = false;
    scene.add(this.group);
  }

  // state : { pos, yaw } du propriétaire
  update(dt, state) {
    const S = G.shield;
    this.time += dt;
    if (this.time > S.duration || !state) return this.time <= S.duration;
    this.normal.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    this.right.set(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
    this.center.copy(state.pos).addScaledVector(this.normal, S.distance);
    this.baseY = state.pos.y;
    this.group.position.copy(this.center);
    this.group.rotation.y = state.yaw;
    this.group.visible = true;
    // Clignote dans la dernière demi-seconde
    const left = S.duration - this.time;
    const blink = left < 0.5 && Math.sin(this.time * 40) > 0;
    if (this.model) this.model.visible = !blink;
    else this.panel.material.opacity = blink ? 0.1 : 0.35;
    return true;
  }

  // Le projectile a-t-il traversé le bouclier pendant cette image ?
  blocks(p) {
    if (!this.group.visible || sameTeam(p.owner, this.owner)) return false; // les tirs alliés passent
    const S = G.shield;
    const d0 = p.prev.clone().sub(this.center).dot(this.normal);
    const d1 = p.pos.clone().sub(this.center).dot(this.normal);
    if (d0 * d1 > 0 && Math.min(Math.abs(d0), Math.abs(d1)) > p.radius) return false; // même côté
    const k = d0 === d1 ? 0 : d0 / (d0 - d1);
    const hit = p.prev.clone().lerp(p.pos, THREE.MathUtils.clamp(k, 0, 1));
    const x = hit.clone().sub(this.center).dot(this.right);
    const y = hit.y - this.baseY;
    return Math.abs(x) <= S.width / 2 + p.radius && y >= -p.radius && y <= S.height + p.radius;
  }

  dispose() { this.scene.remove(this.group); }
}
