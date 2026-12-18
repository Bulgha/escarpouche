// Capacités d'Arthur.
//
// A - Frappe aérienne : un repère rouge apparaît là où il vise au sol (même derrière un mur).
//     Un avion traverse la salle et largue un obus qui tombe pile sur le repère au bout de 2 s :
//     les adversaires à moins de 4 m du repère perdent 50 PV.
// E - Cheveux roux : il pose une perruque rousse par terre, juste devant lui. Le premier adversaire
//     qui marche dessus l'attrape et la porte 5 s : ses mèches lui cachent le haut et les côtés
//     de l'écran (les autres le voient avec la perruque sur la tête).
//     2 perruques posées au maximum en même temps (la plus ancienne disparaît).
//
// Messages : airstrike { o }   wig { wid, o }   wigGrab { wid, victim }  (hôte)
// C'est l'hôte qui décide qui est touché par l'obus et qui marche sur une perruque.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { room } from '../map.js';
import { sfx } from '../audio.js';
import { particles } from '../effects.js';
import { sameTeam } from '../teams.js';
import { now, forward, disposeTree } from './common.js';

const A = CONFIG.characters.arthur;
const KID = CONFIG.characters.gaspouille.kid;
const FLOOR_SCALE = 1.6; // perruque posée par terre : plus grande qu'en vrai, pour bien la voir

export class ArthurAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.strikes = [];     // frappes aériennes en cours
    this.wigs = new Map(); // wid → FloorWig : perruques posées par terre
    this.worn = new Map(); // id d'un autre joueur → { wig, until } : perruque sur sa tête
    this.wigUntil = 0;     // le joueur local porte une perruque jusqu'à… (secondes)
    this.counter = 0;
  }

  // ---------------- Frappe aérienne ----------------
  // Le repère se pose là où on vise au sol, même derrière un mur.
  placeAirstrike() {
    const { camera } = this.ctx;
    camera.updateMatrixWorld();
    const origin = camera.position.clone();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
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
    const { width: W, length: L } = room; // la salle en cours
    target.x = THREE.MathUtils.clamp(target.x, -W / 2 + 0.5, W / 2 - 0.5);
    target.z = THREE.MathUtils.clamp(target.z, -L / 2 + 0.5, L / 2 - 0.5);
    target.y = 0;
    return this.ctx.announce('airstrike', target);
  }

  // ---------------- Cheveux roux ----------------
  placeWig() {
    const { ctx } = this;
    const pos = ctx.player.position.clone().addScaledVector(forward(ctx.player.yaw), A.redHair.placeDistance);
    // Devant lui il y a un meuble : la perruque est posée à ses pieds
    if (ctx.colliders.some((c) => c.containsPoint(pos.clone().setY(pos.y + 0.1)))) pos.copy(ctx.player.position);
    return ctx.announce('wig', pos, { wid: `${ctx.myId}-w${this.counter++}` });
  }

  // Le joueur local a-t-il une perruque sur la tête ? (ses mèches lui cachent une partie de l'écran)
  wearingWig() { return now() < this.wigUntil; }

  removeWig(wid) {
    this.wigs.get(wid)?.dispose();
    this.wigs.delete(wid);
  }

  // Un joueur attrape une perruque : il la porte pendant `duration` secondes
  putOn(id) {
    const { ctx } = this;
    const until = now() + A.redHair.duration;
    if (id === ctx.myId) {
      this.wigUntil = Math.max(this.wigUntil, until);
      sfx.play('wigGrab');
      return;
    }
    const r = ctx.remotes.get(id);
    if (!r) return;
    sfx.play('wigGrab', r.group.position.clone());
    let w = this.worn.get(id);
    if (!w) {
      w = { wig: makeWig(), until: 0 };
      putOnHead(r, w.wig);
      this.worn.set(id, w);
    }
    w.until = Math.max(w.until, until);
  }

  takeOff(id) {
    const w = this.worn.get(id);
    if (!w) return;
    w.wig.removeFromParent();
    disposeTree(w.wig);
    this.worn.delete(id);
  }

  // ---------------- Commun ----------------
  handleMessage(msg, at) {
    const { ctx } = this;
    switch (msg.a) {
      case 'airstrike':
        sfx.play('marker', at);
        sfx.play('plane', at);
        this.strikes.push(new Airstrike(ctx.scene, msg.id, at));
        break;
      case 'wig': {
        this.wigs.set(msg.wid, new FloorWig(ctx.scene, msg.id, at));
        sfx.play('hair', at);
        particles.burst(at.clone().setY(at.y + 0.2), { color: 0xe2743a, count: 14, speed: 2, size: 0.06, life: 0.5, up: 1.5 });
        // Trop de perruques posées par ce joueur : la plus ancienne disparaît
        const mine = [...this.wigs].filter(([, w]) => w.owner === msg.id);
        if (mine.length > A.redHair.maxActive) this.removeWig(mine[0][0]);
        break;
      }
      case 'wigGrab': {
        const w = this.wigs.get(msg.wid);
        if (w) particles.burst(w.pos.clone().setY(w.pos.y + 0.3), { color: 0xe2743a, count: 20, speed: 3, size: 0.07, life: 0.6, up: 2.5 });
        this.removeWig(msg.wid);
        this.putOn(msg.victim);
        break;
      }
    }
  }

  update(dt) {
    const { ctx } = this;
    const host = ctx.isAuthority();
    // Frappes aériennes (l'hôte applique les dégâts au moment de l'impact)
    this.strikes = this.strikes.filter((s) => {
      const alive = s.update(dt, host ? ctx.combat : null, ctx);
      if (!alive) s.dispose();
      return alive;
    });

    // Perruques par terre : un adversaire d'Arthur marche dessus ?
    for (const w of this.wigs.values()) w.update(dt);
    if (host && ctx.canAct()) {
      for (const [wid, w] of this.wigs) {
        for (const id of ctx.combat.allPlayerIds()) {
          if (sameTeam(id, w.owner) || ctx.combat.alive.get(id) === false) continue;
          const p = ctx.combat.positionOf(id);
          if (!p || Math.hypot(p.x - w.pos.x, p.z - w.pos.z) > A.redHair.radius || Math.abs(p.y - w.pos.y) > 0.6) continue;
          ctx.broadcast({ t: 'ability', a: 'wigGrab', wid, victim: id });
          break;
        }
      }
    }

    // Perruques sur la tête des autres : retirées au bout de 5 s (ou si le joueur est éliminé)
    for (const [id, w] of this.worn) {
      if (now() >= w.until || !ctx.remotes.has(id) || ctx.combat.alive.get(id) === false) this.takeOff(id);
    }
    if (!ctx.player.alive) this.wigUntil = 0;
  }

  reset() {
    for (const s of this.strikes) s.dispose();
    this.strikes = [];
    for (const wid of [...this.wigs.keys()]) this.removeWig(wid);
    for (const id of [...this.worn.keys()]) this.takeOff(id);
    this.wigUntil = 0;
  }
}

// ---------------- Frappe aérienne ----------------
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
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, room.wallHeight, 6), red(0.35));
    column.position.y = room.wallHeight / 2;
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
  update(dt, combat, abilities) {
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
      if (combat) this.applyDamage(combat, abilities);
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

  applyDamage(combat, abilities) {
    const S = A.airstrike;
    const inBlast = (p, r) => Math.hypot(p.x - this.pos.x, p.z - this.pos.z) <= S.radius + r && p.y < 3;
    for (const id of combat.allPlayerIds()) {
      if (sameTeam(id, this.owner)) continue; // pas de dégâts sur soi ni sur ses coéquipiers
      const p = combat.positionOf(id);
      if (p && inBlast(p, CONFIG.combat.hitRadius)) combat.applyDamage(id, S.damage, this.owner);
    }
    abilities?.gaspouille.hitKids(this.owner, (p) => inBlast(p, KID.radius));
  }

  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}

// ---------------- La perruque rousse ----------------
// Perruque bouclée (façon perruque de clown) : une calotte et des boucles tout autour.
// Son bas est en y = 0 : posée par terre, ou sur le haut de la tête.
function makeWig() {
  const g = new THREE.Group();
  const shade = (color) => new THREE.MeshStandardMaterial({
    color, roughness: 0.9, flatShading: true, emissive: 0x5a1800, emissiveIntensity: 0.35,
  });
  const dark = shade(0xc8461a), light = shade(0xf07a35);
  // Calotte (dessus de la tête)
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), dark);
  cap.scale.set(1, 0.9, 1.08);
  cap.position.y = 0.05;
  g.add(cap);
  // Boucles : un tour complet au bord de la calotte, puis quelques-unes sur le dessus
  const curl = new THREE.IcosahedronGeometry(1, 0);
  const addCurl = (x, y, z, s, m) => {
    const c = new THREE.Mesh(curl, m);
    c.position.set(x, y, z);
    c.scale.setScalar(s);
    c.rotation.set(x * 9, z * 7, y * 5);
    g.add(c);
  };
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    addCurl(Math.sin(a) * 0.21, 0.07 + (i % 2) * 0.04, Math.cos(a) * 0.22, 0.075 + (i % 3) * 0.012, i % 2 ? dark : light);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    addCurl(Math.sin(a) * 0.11, 0.2, Math.cos(a) * 0.11, 0.07, i % 2 ? light : dark);
  }
  addCurl(0, 0.25, 0, 0.07, light);
  return g;
}

// Pose la perruque sur le haut de la tête d'un autre joueur. Avec un modèle animé, elle est
// accrochée à l'os de la tête : elle suit ses mouvements (marche, visée).
function putOnHead(r, wig) {
  const parts = r.parts;
  const bone = parts.model?.getObjectByName('head');
  const holder = bone ?? parts.head ?? r.group;
  r.group.updateMatrixWorld(true);
  // Haut de la tête, dans la salle
  const top = new THREE.Vector3();
  if (parts.head) {
    parts.head.getWorldPosition(top);
    top.y += 0.25;                                   // forme simple : tête cubique de 50 cm
  } else {
    (bone ?? r.group).getWorldPosition(top);
    top.y = new THREE.Box3().setFromObject(parts.root).max.y; // point le plus haut du personnage
  }
  wig.scale.setScalar(parts.head ? 1.15 : 0.85);
  wig.position.copy(top).y -= 0.13;                 // elle couvre le haut du crâne
  wig.rotation.set(0, r.group.rotation.y, 0);
  wig.updateMatrixWorld(true);
  holder.attach(wig);                               // garde sa place dans la salle en changeant de parent
}

class FloorWig {
  constructor(scene, owner, pos) {
    this.scene = scene;
    this.owner = owner;
    this.pos = pos.clone();
    this.time = Math.random() * 10;
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    this.wig = makeWig();
    this.wig.scale.setScalar(FLOOR_SCALE);
    this.group.add(this.wig);
    scene.add(this.group);
  }

  update(dt) {
    this.time += dt;
    // Elle frétille un peu, pour attirer l'œil
    this.wig.rotation.y = Math.sin(this.time * 1.3) * 0.3;
    this.wig.scale.y = FLOOR_SCALE * (1 + Math.sin(this.time * 5) * 0.05);
  }

  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}
