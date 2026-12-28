// Capacités de Gaspouille.
//
// A - GHB : il pose un verre par terre, juste devant lui. Le premier adversaire qui marche
//     dessus s'endort 2 s (écran noir, ni bouger ni tirer). 2 verres au maximum en même temps.
// E - Enfant : un enfant armé d'une sucette apparaît à côté de lui et court frapper
//     l'adversaire le plus proche. Un seul tir suffit à le faire partir ; sinon il reste 15 s.
//
// Messages : ghb { gid, o }               ghbTrigger { gid, victim }   (hôte)
//            kid { kid, o, yaw }          kidState { k:[[kid,x,y,z,yaw,coups]…] }  (hôte, 15 fois par seconde)
//            kidHit { kid, pid }  (hôte)  kidEnd { kid }  (hôte)
// C'est l'hôte qui décide : qui marche sur un verre, où court l'enfant, qui il frappe, quand il est touché.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { room } from '../map.js';
import { sfx } from '../audio.js';
import { particles } from '../effects.js';
import { sameTeam } from '../teams.js';
import { now, forward, rightOf, lerpAngle, mat, moveBody, disposeTree } from './common.js';

const G = CONFIG.characters.gaspouille;
const KID_SEND_RATE = 15; // envois de la position des enfants par seconde
const tmp = new THREE.Vector3();

export class GaspouilleAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.glasses = new Map(); // gid → Glass
    this.kids = new Map();    // identifiant → Kid
    this.counter = 0;
    this.sendTimer = 0;
  }

  // ---------------- GHB ----------------
  placeGlass() {
    const { ctx } = this;
    const pos = ctx.player.position.clone().addScaledVector(forward(ctx.player.yaw), G.ghb.placeDistance);
    // Devant lui il y a un meuble : le verre est posé à ses pieds
    if (ctx.colliders.some((c) => c.containsPoint(pos.clone().setY(pos.y + 0.1)))) pos.copy(ctx.player.position);
    return ctx.announce('ghb', pos, { gid: `${ctx.myId}-g${this.counter++}` });
  }

  removeGlass(gid) {
    this.glasses.get(gid)?.dispose();
    this.glasses.delete(gid);
  }

  // ---------------- Enfant ----------------
  spawnKid() {
    const { ctx } = this;
    let pos = ctx.player.position.clone().addScaledVector(rightOf(ctx.player.yaw), 0.8);
    // À côté de lui, c'est un meuble : il apparaît à ses pieds
    if (ctx.colliders.some((c) => c.containsPoint(pos.clone().setY(pos.y + 0.5)))) pos = ctx.player.position.clone();
    return ctx.announce('kid', pos, { kid: `${ctx.myId}-k${this.counter++}` });
  }

  removeKid(id) {
    this.kids.get(id)?.dispose();
    this.kids.delete(id);
  }

  // Hôte : fait partir les enfants adverses touchés par une attaque de zone (générateur, frappe, pipi…)
  // test(pieds) → true si l'enfant dont les pieds sont là est touché
  hitKids(attacker, test) {
    if (!this.ctx.isAuthority() || !this.ctx.canAct()) return;
    for (const [id, k] of this.kids) {
      if (!sameTeam(attacker, k.owner) && test(k.pos)) this.ctx.broadcast({ t: 'ability', a: 'kidHit', kid: id });
    }
  }

  // Tiers temps de Mael : les enfants adverses sont figés aussi
  freezeKids(caster, duration) {
    for (const k of this.kids.values()) if (!sameTeam(caster, k.owner)) k.frozenUntil = now() + duration;
  }

  // ---------------- Commun ----------------
  handleMessage(msg, at) {
    const { ctx } = this;
    switch (msg.a) {
      case 'ghb': {
        this.glasses.set(msg.gid, new Glass(ctx.scene, msg.id, at));
        sfx.play('glass', at);
        // Trop de verres posés par ce joueur : le plus ancien disparaît
        const mine = [...this.glasses].filter(([, g]) => g.owner === msg.id);
        if (mine.length > G.ghb.maxActive) this.removeGlass(mine[0][0]);
        break;
      }
      case 'ghbTrigger': {
        const g = this.glasses.get(msg.gid);
        if (g) {
          particles.burst(g.pos.clone().setY(g.pos.y + 0.1), { color: 0xbfe9ff, count: 14, speed: 2.5, size: 0.05, life: 0.5, up: 1.5 });
          sfx.play('glassBreak', g.pos.clone());
        }
        this.removeGlass(msg.gid);
        ctx.putToSleep(msg.victim, G.ghb.sleep);
        break;
      }
      case 'kid':
        this.removeKid(msg.kid);
        this.kids.set(msg.kid, new Kid(ctx.scene, msg.id, at, msg.yaw));
        sfx.play('kid', at);
        particles.burst(at.clone().setY(at.y + 0.6), { color: 0xff8ad8, count: 16, speed: 3, size: 0.07, life: 0.5, up: 2 });
        break;
      case 'kidState':
        if (ctx.isAuthority()) break; // l'hôte les fait déjà bouger lui-même
        for (const [id, x, y, z, yaw, swing] of msg.k) this.kids.get(id)?.setNetState(x, y, z, yaw, swing);
        break;
      case 'kidHit': {
        const k = this.kids.get(msg.kid);
        if (k) {
          particles.burst(k.pos.clone().setY(k.pos.y + 0.6), { color: 0xffffff, count: 22, speed: 3, size: 0.1, life: 0.6, up: 2 });
          sfx.play('pop', k.pos.clone());
        }
        this.removeKid(msg.kid);
        // Le tir s'arrête sur l'enfant (le boomerang repart vers son lanceur, le câble revient
        // dans la main, le condensateur explose)
        const p = msg.pid ? ctx.combat.projectiles.get(msg.pid) : null;
        if (p) ctx.combat.stopProjectile(p);
        break;
      }
      case 'kidEnd': {
        const k = this.kids.get(msg.kid);
        if (k) particles.burst(k.pos.clone().setY(k.pos.y + 0.6), { color: 0xff8ad8, count: 12, speed: 2, size: 0.08, life: 0.5, up: 2 });
        this.removeKid(msg.kid);
        break;
      }
    }
  }

  update(dt) {
    const { ctx } = this;
    const host = ctx.isAuthority() && ctx.canAct();
    for (const g of this.glasses.values()) g.update(dt);

    if (host) {
      // Verres : un adversaire marche dessus ?
      for (const [gid, g] of this.glasses) {
        for (const id of ctx.combat.allPlayerIds()) {
          if (sameTeam(id, g.owner) || ctx.combat.alive.get(id) === false) continue;
          const p = ctx.combat.positionOf(id);
          if (!p || Math.hypot(p.x - g.pos.x, p.z - g.pos.z) > G.ghb.radius || Math.abs(p.y - g.pos.y) > 0.6) continue;
          ctx.broadcast({ t: 'ability', a: 'ghbTrigger', gid, victim: id });
          break;
        }
      }
      // Enfants : l'hôte les fait courir et frapper, et vérifie s'ils sont touchés
      for (const [id, k] of this.kids) {
        if (k.age > G.kid.lifetime) { ctx.broadcast({ t: 'ability', a: 'kidEnd', kid: id }); continue; }
        k.think(dt, ctx);
        for (const p of ctx.combat.projectiles.values()) {
          if (p.dead || p.harmless || sameTeam(p.owner, k.owner) || !k.hitBy(p)) continue;
          ctx.broadcast({ t: 'ability', a: 'kidHit', kid: id, pid: p.pid });
          break;
        }
      }
      // Position des enfants envoyée aux autres joueurs
      this.sendTimer += dt;
      if (this.kids.size && ctx.net.connected && this.sendTimer >= 1 / KID_SEND_RATE) {
        this.sendTimer = 0;
        const k = [...this.kids].map(([id, kd]) =>
          [id, +kd.pos.x.toFixed(2), +kd.pos.y.toFixed(2), +kd.pos.z.toFixed(2), +kd.yaw.toFixed(2), kd.swing]);
        ctx.net.send({ t: 'ability', a: 'kidState', k });
      }
    }
    for (const k of this.kids.values()) k.update(dt, ctx.isAuthority());
  }

  reset() {
    for (const gid of [...this.glasses.keys()]) this.removeGlass(gid);
    for (const id of [...this.kids.keys()]) this.removeKid(id);
  }
}

// ---------------- Le verre ----------------
class Glass {
  constructor(scene, owner, pos) {
    this.scene = scene;
    this.owner = owner;
    this.pos = pos.clone();
    this.time = 0;
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.058, 0.17, 12, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xe8f7ff, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    glass.position.y = 0.085;
    this.liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.067, 0.056, 0.11, 12),
      new THREE.MeshStandardMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.8, emissive: 0x0b3a55 }));
    this.liquid.position.y = 0.058;
    const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.26, 5), mat(0xff5fa2));
    straw.position.set(0.03, 0.15, 0);
    straw.rotation.z = -0.3;
    this.group.add(this.liquid, glass, straw);
    this.group.scale.setScalar(G.ghb.size); // verre géant, bien visible par terre
    scene.add(this.group);
  }

  update(dt) {
    this.time += dt;
    this.liquid.material.emissiveIntensity = 0.6 + 0.4 * Math.sin(this.time * 4); // petit reflet qui scintille
  }

  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}

// ---------------- L'enfant ----------------
class Kid {
  constructor(scene, owner, pos, yaw) {
    this.scene = scene;
    this.owner = owner;
    this.pos = pos.clone();
    this.vel = new THREE.Vector3();
    this.yaw = yaw;
    this.age = 0;
    this.swing = 0;        // nombre de coups de sucette donnés (envoyé aux autres pour l'animation)
    this.shownSwing = 0;
    this.swingAnim = 0;
    this.attackTimer = 0.4;
    this.frozenUntil = 0;
    this.stuck = 0;
    this.jumped = false;
    this.detour = null;
    this.netPos = this.pos.clone(); // (invités) dernière position reçue de l'hôte
    this.netYaw = yaw;
    this.walk = 0;
    this.speed = 0;
    this.avatar = buildKid(owner);
    this.avatar.root.position.copy(this.pos);
    this.avatar.root.rotation.y = yaw;
    scene.add(this.avatar.root);
  }

  // ----- Hôte : se déplacer vers l'adversaire le plus proche et le frapper -----
  think(dt, ctx) {
    const K = G.kid;
    this.attackTimer -= dt;
    let target = null, goal = null, best = Infinity;
    for (const id of ctx.combat.allPlayerIds()) {
      if (sameTeam(id, this.owner) || ctx.combat.alive.get(id) === false) continue;
      const p = ctx.combat.positionOf(id);
      if (!p) continue;
      const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      if (d < best) { best = d; target = id; goal = p; }
    }
    const frozen = now() < this.frozenUntil;
    const want = new THREE.Vector3();
    if (!frozen && target && best > K.reach * 0.75) want.set(goal.x - this.pos.x, 0, goal.z - this.pos.z);
    if (!frozen && !target) { // personne à frapper : il reste près de Gaspouille
      const o = ctx.combat.positionOf(this.owner);
      if (o && Math.hypot(o.x - this.pos.x, o.z - this.pos.z) > 1.8) want.set(o.x - this.pos.x, 0, o.z - this.pos.z);
    }
    if (!frozen && target) this.yaw = Math.atan2(-(goal.x - this.pos.x), -(goal.z - this.pos.z));
    if (want.lengthSq() > 1e-6) {
      want.normalize();
      if (!target) this.yaw = Math.atan2(-want.x, -want.z);
      if (this.detour && this.detour.until > this.age) want.copy(this.detour.dir); // contourne un meuble
      want.multiplyScalar(K.speed);
    }
    this.vel.x = want.x;
    this.vel.z = want.z;
    this.vel.y -= CONFIG.player.gravity * dt;
    const before = this.pos.clone();
    moveBody(this.pos, this.vel, K.radius, K.height, ctx.colliders, dt);
    // Bloqué contre un meuble ? Il part un moment sur le côté pour le contourner. Vraie salle : les rangées
    // de tables sont longues, il essaie d'abord de sauter dessus.
    const moved = Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
    if (want.lengthSq() > 0 && moved < K.speed * dt * 0.3) {
      this.stuck += dt;
      if (this.stuck > 0.25 && room.kidJumps && !this.jumped) {
        this.vel.y = CONFIG.player.jumpSpeed;
        this.jumped = true;
        this.stuck = 0;
      } else if (this.stuck > 0.25) {
        this.jumped = false;
        const side = Math.random() < 0.5 ? 1 : -1;
        this.detour = { dir: new THREE.Vector3(-want.z, 0, want.x).normalize().multiplyScalar(side), until: this.age + 0.7 };
        this.stuck = 0;
      }
    } else this.stuck = 0;
    // Coup de sucette
    if (target && !frozen && best <= K.reach && Math.abs(goal.y - this.pos.y) < 1.2 && this.attackTimer <= 0) {
      this.attackTimer = K.hitInterval;
      this.swing++;
      ctx.combat.applyDamage(target, K.damage, this.owner);
    }
  }

  // Le projectile a-t-il touché l'enfant depuis l'image précédente ?
  // L'enfant est petit : on vérifie tout le trajet parcouru (tous les 10 cm),
  // sinon une fléchette rapide pourrait passer à travers entre deux images.
  hitBy(p) {
    const K = G.kid;
    const rr = K.radius + p.radius;
    const steps = Math.max(1, Math.ceil(p.prev.distanceTo(p.pos) / 0.1));
    for (let i = 1; i <= steps; i++) {
      tmp.lerpVectors(p.prev, p.pos, i / steps);
      const dx = tmp.x - this.pos.x, dz = tmp.z - this.pos.z;
      if (dx * dx + dz * dz < rr * rr && tmp.y > this.pos.y - p.radius && tmp.y < this.pos.y + K.height + p.radius) return true;
    }
    return false;
  }

  // ----- Invités : état reçu de l'hôte -----
  setNetState(x, y, z, yaw, swing) {
    this.netPos.set(x, y, z);
    this.netYaw = yaw;
    this.swing = swing;
  }

  // ----- Tout le monde : affichage (position, marche, coup de sucette) -----
  update(dt, isHost) {
    this.age += dt;
    if (!isHost) {
      const k = Math.min(1, dt * 12);
      this.pos.lerp(this.netPos, k);
      this.yaw = lerpAngle(this.yaw, this.netYaw, k);
    }
    const root = this.avatar.root;
    const moved = Math.hypot(this.pos.x - root.position.x, this.pos.z - root.position.z);
    root.position.copy(this.pos);
    root.rotation.y = this.yaw;
    this.speed = this.speed * 0.8 + (dt > 0 ? moved / dt : 0) * 0.2;
    // Marche
    this.walk += dt * (6 + this.speed * 2);
    const sw = Math.sin(this.walk) * 0.8 * Math.min(1, this.speed / 3);
    this.avatar.legs[0].rotation.x = sw;
    this.avatar.legs[1].rotation.x = -sw;
    this.avatar.leftArm.rotation.x = -sw * 0.6;
    // Coup de sucette : le bras se lève puis s'abat
    if (this.swing !== this.shownSwing) {
      this.shownSwing = this.swing;
      this.swingAnim = 1;
      sfx.play('lollipop', this.pos.clone());
    }
    this.swingAnim = Math.max(0, this.swingAnim - dt * 3.5);
    const t = 1 - this.swingAnim;
    const REST = 0.9, UP = 2.7, HIT = 0.4;
    this.avatar.rightArm.rotation.x = this.swingAnim === 0 ? REST
      : t < 0.25 ? THREE.MathUtils.lerp(REST, UP, t / 0.25)
        : t < 0.6 ? THREE.MathUtils.lerp(UP, HIT, (t - 0.25) / 0.35)
          : THREE.MathUtils.lerp(HIT, REST, (t - 0.6) / 0.4);
    // Figé par le tiers temps : il tremble un peu
    root.position.x += now() < this.frozenUntil ? Math.sin(this.age * 60) * 0.01 : 0;
  }

  dispose() {
    this.scene.remove(this.avatar.root);
    disposeTree(this.avatar.root);
  }
}

// Un enfant low-poly (1,15 m) avec une grosse sucette dans la main droite
function buildKid(owner) {
  const root = new THREE.Group();
  const shirts = [0xff5d73, 0x3fa7ff, 0x47d16c, 0xffb02e, 0xa970ff];
  let h = 0;
  for (const ch of String(owner)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const shirt = mat(shirts[h % shirts.length]);
  const skin = mat(0xf2c7a5), pants = mat(0x2f4a7a), shoes = mat(0xf4f4f4), hair = mat(0x8a5a2b);
  const box = (w, hh, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m);

  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.08, 0.5, 0);
    const leg = box(0.12, 0.45, 0.13, pants);
    leg.position.y = -0.225;
    const shoe = box(0.13, 0.07, 0.19, shoes);
    shoe.position.set(0, -0.47, -0.03);
    hip.add(leg, shoe);
    root.add(hip);
    legs.push(hip);
  }
  const body = box(0.34, 0.38, 0.2, shirt);
  body.position.y = 0.69;
  // Tête : visage dessiné devant (-z), cheveux dessus et derrière
  const face = new THREE.MeshStandardMaterial({ map: getKidFace(), roughness: 0.9 });
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.28), [skin, skin, hair, skin, hair, face]);
  head.position.y = 1.02;
  const fringe = box(0.32, 0.07, 0.3, hair);
  fringe.position.y = 1.19;
  root.add(body, head, fringe);

  // Bras : pivot à l'épaule. Le droit tient la sucette, pointée vers l'avant.
  const makeArm = (s) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.22, 0.85, 0);
    const arm = box(0.09, 0.3, 0.09, shirt);
    arm.position.y = -0.15;
    const hand = box(0.08, 0.08, 0.08, skin);
    hand.position.y = -0.33;
    pivot.add(arm, hand);
    root.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-1);  // l'enfant regarde vers -z : sa droite est du côté +x
  const rightArm = makeArm(1);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 5), mat(0xf4f4f4));
  stick.position.y = -0.5;
  const candy = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 16).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: getLollipopTexture(), roughness: 0.4 }));
  candy.position.y = -0.74;
  rightArm.add(stick, candy);
  rightArm.rotation.x = 0.9;

  root.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return { root, legs, leftArm, rightArm };
}

let kidFace = null;
function getKidFace() {
  if (kidFace) return kidFace;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f2c7a5';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#222';
  for (const x of [21, 43]) { g.beginPath(); g.arc(x, 28, 5, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(255, 110, 110, 0.5)';
  for (const x of [14, 50]) { g.beginPath(); g.arc(x, 40, 5, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = '#7a2a2a';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(32, 40, 10, 0.15 * Math.PI, 0.85 * Math.PI);
  g.stroke();
  kidFace = new THREE.CanvasTexture(c);
  kidFace.colorSpace = THREE.SRGBColorSpace;
  return kidFace;
}

let lollipop = null;
function getLollipopTexture() {
  if (lollipop) return lollipop;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  // Spirale rose et blanche
  g.strokeStyle = '#ff3f9e';
  g.lineWidth = 9;
  g.beginPath();
  for (let a = 0; a < Math.PI * 8; a += 0.1) {
    const r = a * 2.4;
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  g.stroke();
  lollipop = new THREE.CanvasTexture(c);
  lollipop.colorSpace = THREE.SRGBColorSpace;
  return lollipop;
}
