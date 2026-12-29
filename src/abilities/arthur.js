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
import { effects } from '../effects.js';
import { sameTeam } from '../teams.js';
import { hasProp, prop } from '../fx/props.js';
import { Glow, SHAFT, flat, upright, faceCamera } from '../fx/glow.js';
import { lights } from '../fx/lights.js';
import { debris } from '../fx/debris.js';
import { decals } from '../fx/decals.js';
import { now, forward, disposeTree, supportUnder, spotAhead, layPath } from './common.js';

const A = CONFIG.characters.arthur;
const KID = CONFIG.characters.gaspouille.kid;
const FLOOR_SCALE = 1.3; // perruque posée par terre : plus grande qu'en vrai, pour bien la voir
const rand = (a, b) => a + Math.random() * (b - a);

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
  placeAirstrike() { return this.ctx.announce('airstrike', this.airstrikeTarget()); }

  // Avant de la lancer : la zone touchée, et l'obus qui y tombe
  aimAirstrike() {
    const at = this.airstrikeTarget(), along = flightLine(), path = [at.clone().addScaledVector(along, -5).setY(A.airstrike.planeHeight)];
    for (let i = 0; i <= 16; i++) path.push(shellAt(at, along, i / 16));
    return { path, spot: { at, radius: A.airstrike.radius } };
  }

  // Le repère se pose là où on vise au sol, même derrière un mur.
  airstrikeTarget() {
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
    return target.setY(0);
  }

  // ---------------- Cheveux roux ----------------
  placeWig() { return this.ctx.put('wig', this.wigSpot(), { wid: `${this.ctx.myId}-w${this.counter++}` }); }

  aimWig() {
    const at = this.wigSpot();
    at.y = supportUnder(at, this.ctx.colliders);
    return { path: layPath(this.ctx, at), spot: { at, radius: A.redHair.radius } };
  }

  wigSpot() { return spotAhead(this.ctx, A.redHair.placeDistance); }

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
  handleMessage(msg, at, drop) {
    const { ctx } = this;
    switch (msg.a) {
      case 'airstrike':
        this.strikes.push(new Airstrike(ctx.scene, ctx.colliders, msg.id, at));
        break;
      case 'wig': {
        this.wigs.set(msg.wid, new FloorWig(ctx.scene, msg.id, at, drop));
        sfx.play('hair', at);
        // Trop de perruques posées par ce joueur : la plus ancienne disparaît
        const mine = [...this.wigs].filter(([, w]) => w.owner === msg.id);
        if (mine.length > A.redHair.maxActive) this.removeWig(mine[0][0]);
        break;
      }
      case 'wigGrab': {
        this.removeWig(msg.wid); // elle lui saute sur la tête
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
// Un fumigène rouge et un cercle au sol montrent la zone (visibles par tous, même à travers les murs) : le petit
// cercle se referme, l'obus tombe quand il est fermé. L'avion traverse la salle dans sa longueur et perce les murs.
const RED = 0xff4a36;
const ZONE = `vec2 p = vUv * 2.0 - 1.0;
  float r = length(p), a = atan(p.y, p.x);
  float line = exp(-abs(r - 0.96) * 190.0) + exp(-abs(r - 0.96) * 30.0) * 0.3;
  float closing = mix(0.96, 0.04, uDone);
  float close = (exp(-abs(r - closing) * 150.0) * 0.8 + exp(-max(0.0, r - closing) * 14.0) * step(closing, r) * 0.12) * step(r, 0.97);
  float ticks = step(0.86, r) * step(r, 0.955) * smoothstep(0.012, 0.004, abs(fract(a / 6.2832 * 24.0 + 0.5) - 0.5) / 24.0 * r * 6.2832) * 0.55;
  return line + close + ticks + step(r, 0.96) * 0.07;`;

// Sens du vol : dans la longueur de la salle
const flightLine = () => (room.width >= room.length ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1));
// Place de l'obus pendant sa chute (k de 0 à 1) : lâché un peu avant le repère, il garde l'élan de l'avion
const shellAt = (target, along, k, out = new THREE.Vector3()) =>
  out.copy(target).addScaledVector(along, -3 * (1 - k) ** 1.7).setY(0.25 + (A.airstrike.planeHeight - 0.45) * (1 - k * k));

class Airstrike {
  constructor(scene, colliders, owner, pos) {
    Object.assign(this, { scene, colliders, owner, pos, time: 0, exploded: false, smokeIn: 0, trailIn: 0, inside: null });
    this.along = flightLine();
    this.group = new THREE.Group();
    scene.add(this.group);

    this.marker = new THREE.Group();
    this.marker.position.set(pos.x, 0.016, pos.z);
    this.zone = new Glow(flat(A.airstrike.radius / 0.96), RED, ZONE, { cover: 0.55, through: 0.5, uniforms: { uDone: { value: 0 } } });
    this.shaft = new Glow(upright(0.8, room.wallHeight), RED, SHAFT, { cover: 0.55, through: 0.8, order: 8 });
    this.marker.add(this.zone, this.shaft);
    this.group.add(this.marker);
    this.flare = lights.hold(pos.clone().setY(0.35), { color: 0xff3a22, power: 0, reach: 7 });

    this.plane = new Plane();
    this.plane.group.rotation.y = Math.atan2(-this.along.z, this.along.x);
    this.group.add(this.plane.group);
    sfx.play('flare', pos, { seconds: A.airstrike.delay }); // le fumigène siffle jusqu'à l'impact
    this.engine = sfx.loop('plane', pos, { doppler: true, vol: 0 });
    this.shell = prop('Bombe') ?? simpleShell();
    this.shell.visible = false;
    this.group.add(this.shell);
  }

  // combat est fourni uniquement chez l'hôte (pour appliquer les dégâts)
  update(dt, combat, abilities) {
    const S = A.airstrike, t = this.time += dt, drop = S.delay - S.fallTime;
    this.plane.update(dt, t);
    // Il passe au-dessus du repère juste après le largage : l'obus est lâché un peu avant, et garde son élan
    const ahead = S.planeSpeed * (t - drop) - 3;
    this.fly(dt, ahead, S.planeHeight + 0.12 * Math.sin(t * 2.1));
    if (t >= drop && t < S.delay) {
      const k = (t - drop) / S.fallTime;
      if (!this.shell.visible) sfx.play('bomb', this.pos, { rate: 0.52 / S.fallTime });
      this.shell.visible = true;
      shellAt(this.pos, this.along, k, this.shell.position);
      this.shell.rotation.set(0, this.plane.group.rotation.y, (Math.PI / 2) * (1 - k) ** 0.8 + 0.12);
      this.shell.rotateY(t * 5);
    }
    if (t < S.delay) this.signal(dt, t / S.delay);
    else if (!this.exploded) {
      this.exploded = true;
      this.shell.visible = this.marker.visible = false;
      this.flare.stop();
      if (combat) this.applyDamage(combat, abilities);
      effects.explosion(this.pos, S.radius);
      sfx.play('explosion', this.pos);
    }
    return t < S.delay + 1.5;
  }

  // Fumigène : fumée rouge, lueur qui vacille, étincelles
  signal(dt, done) {
    const t = this.time, foot = this.pos.clone().setY(0.06);
    this.zone.time = this.shaft.time = t;
    this.zone.fade = Math.min(1, t * 5);
    this.shaft.fade = Math.min(1, t * 5) * 0.8;
    this.zone.set('uDone', done);
    faceCamera(this.shaft, effects.camera);
    this.flare.power = Math.min(1, t * 6) * (5 + Math.sin(t * 27) + 0.8 * Math.sin(t * 61));
    this.smokeIn -= dt;
    if (this.smokeIn > 0) return;
    this.smokeIn = 0.045;
    effects.puff(foot, { tint: 0xe2513f, size: 0.09, grow: 0.42, life: 1.7, opacity: 0.55, rise: 1.7, spread: 0.03, vel: new THREE.Vector3(rand(-0.25, 0.25), 0, rand(-0.25, 0.25)), drag: 0.9 });
    effects.flash(foot, { color: 0xff6a4a, size: rand(0.1, 0.17), life: 0.07, power: 0, glow: 1.6 });
    if (Math.random() < 0.6) effects.sparks(foot, { count: 2, speed: 2.6, spread: 0.5, life: 0.4, size: 0.003, color: 0xff8a5c });
  }

  // Vol de l'avion : il n'est dessiné que dans la salle ; plâtre et poussière là où il perce un mur
  fly(dt, ahead, height) {
    const { group } = this.plane, at = this.pos.clone().addScaledVector(this.along, ahead).setY(height);
    group.position.copy(at);
    // On l'entend arriver derrière le mur, passer, puis s'éloigner
    const gap = Math.max(Math.abs(at.x) - room.width / 2, Math.abs(at.z) - room.length / 2, 0);
    this.engine.pos.copy(at);
    this.engine.vol = Math.min(1, this.time * 3) * Math.exp(-gap / 7);
    const over = 0.3, inside = Math.abs(at.x) < room.width / 2 + over && Math.abs(at.z) < room.length / 2 + over
      && !this.colliders.some((c) => c.containsPoint(at));
    if (this.inside !== null && inside !== this.inside) this.pierce(at, inside ? 1 : -1);
    this.inside = inside;
    group.visible = inside;
    this.trailIn -= dt;
    if (!inside || this.trailIn > 0) return;
    this.trailIn = 0.03;
    effects.puff(at.addScaledVector(this.along, 0.4).setY(height - 0.12), { tint: 0xb9b6b1, size: 0.05, grow: 0.22, life: 0.8, opacity: 0.22, rise: 0, vel: this.along.clone().multiplyScalar(4), spread: 0.03 });
  }

  // side : 1 s'il entre dans la salle, -1 s'il en sort
  pierce(at, side) {
    const out = this.along.clone().multiplyScalar(side), H = room.wallHeight;
    const wall = at.clone().addScaledVector(out, 0.1);
    wall.x = THREE.MathUtils.clamp(wall.x, -room.width / 2 + 0.05, room.width / 2 - 0.05);
    wall.z = THREE.MathUtils.clamp(wall.z, -room.length / 2 + 0.05, room.length / 2 - 0.05);
    wall.y = Math.min(wall.y, H - 0.4);
    effects.puff(wall, { count: 9, tint: 0xd9d0c2, size: 0.3, grow: 0.7, life: 1.5, opacity: 0.6, spread: 0.45, vel: out.clone().multiplyScalar(2.6), rise: -0.1 });
    debris.throw('chunk', wall, { count: 26, speed: 6, size: [0.012, 0.06], colors: [0xd9d0c2, 0xb7ab98, 0x8f867a], dir: out, spread: 0.8, rest: 8 });
    decals.mark('chip', wall.clone().addScaledVector(out, -0.1), out, 1.1, { opacity: 0.9, life: 40 });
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
    this.flare.stop();
    this.engine.stop();
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}

// Avion à hélice, 2,1 m d'envergure, qui vole vers son axe +x
class Plane {
  constructor() {
    this.group = new THREE.Group();
    this.body = new THREE.Group(); // roulis et tangage
    this.group.add(this.body);
    this.body.add(prop('Avion') ?? simplePlane());
    this.spinner = new THREE.Group();
    this.spinner.add(prop('Helice') ?? new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.08).translate(0.82, 0, 0), new THREE.MeshStandardMaterial({ color: 0x222222 })));
    this.body.add(this.spinner);
    // Les pales tournent trop vite pour l'œil : un disque flou, plus sombre près du moyeu
    this.disc = new Glow(new THREE.CircleGeometry(0.31, 40).rotateY(Math.PI / 2), 0x6b6a66, `
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p), a = atan(p.y, p.x);
      return (0.16 + 0.1 * pow(abs(cos(a - uTime * 9.0)), 6.0)) * smoothstep(1.0, 0.93, r) * smoothstep(0.1, 0.3, r);`, { cover: 1 });
    this.disc.position.x = 0.79;
    this.body.add(this.disc);
  }

  update(dt, t) {
    this.spinner.rotation.x = (t * 67) % 6.2832;
    this.disc.time = t;
    this.body.rotation.set(0.09 * Math.sin(t * 2.7), 0, 0.05 * Math.sin(t * 2.1 + 1));
  }
}

function simplePlane() {
  const g = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: 0x5b6b3a, flatShading: true });
  const wing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 2), body), tail = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.4, 0.05), body);
  tail.position.set(-0.7, 0.2, 0);
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, 1.6, 6).rotateZ(Math.PI / 2), body), wing, tail);
  return g;
}

const simpleShell = () => new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.3, 2, 6), new THREE.MeshStandardMaterial({ color: 0x333333, flatShading: true }));

// ---------------- La perruque rousse ----------------
// Son bas est en y = 0 et ses mèches de devant vers -z : posée par terre, ou sur le haut de la tête.
// En attendant le modèle détaillé : une calotte et des boucles tout autour.
function makeWig() {
  const real = prop('Perruque');
  if (real) { real.userData.real = true; return real; }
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

// Pose la perruque sur le crâne d'un autre joueur. Avec un modèle animé, elle est accrochée à l'os de la
// tête (à sa place de repos) : elle suit ses mouvements. SKULL : milieu du crâne, vers l'avant (m)
const SKULL = { hugues: 0.13, arthur: 0.04, gaspouille: -0.02, victor: 0.03, julien: 0.012, mael: 0.014 };
function putOnHead(r, wig) {
  const { parts } = r, { real } = wig.userData, m = new THREE.Matrix4(), turn = new THREE.Quaternion();
  const bone = parts.model?.getObjectByName('head');
  const place = (y, z, size) => m.compose(new THREE.Vector3(0, y, z), turn, new THREE.Vector3(size, size, size));
  if (bone) {
    let skeleton = null;
    parts.model.traverse((o) => { skeleton ??= o.skeleton; });
    turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI); // le modèle regarde vers +z
    place(real ? 1.61 : 1.72, SKULL[r.character] ?? 0, real ? 1.15 : 0.85).premultiply(skeleton.boneInverses[skeleton.bones.indexOf(bone)]);
  } else place(real ? -0.02 : 0.12, 0, real ? 1.55 : 1.15); // forme simple : tête cubique, centrée
  m.decompose(wig.position, wig.quaternion, wig.scale);
  (bone ?? parts.head ?? r.group).add(wig);
}

class FloorWig {
  constructor(scene, owner, pos, drop) {
    Object.assign(this, { scene, owner, pos: pos.clone(), time: 0, height: 0.75 + drop, speed: 0, squash: 0, twitch: rand(1, 3) });
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    this.dress();
    this.wig.rotation.y = rand(0, 6.28);
    scene.add(this.group);
  }

  dress() {
    const turn = this.wig?.rotation.y ?? 0;
    if (this.wig) { this.wig.removeFromParent(); disposeTree(this.wig); }
    this.wig = makeWig();
    this.wig.rotation.y = turn;
    this.group.add(this.wig);
  }

  update(dt) {
    if (!this.wig.userData.real && hasProp('Perruque')) this.dress();
    this.time += dt;
    // Elle tombe mollement, s'écrase un peu, puis reste là ; de temps en temps, une mèche frémit
    if (this.height > 0 || this.speed) {
      this.speed -= 9.8 * dt;
      this.height += this.speed * dt;
      if (this.height <= 0) {
        this.squash = Math.min(0.35, -this.speed * 0.09);
        this.height = 0;
        if (this.speed < -2) effects.puff(this.pos.clone().setY(this.pos.y + 0.05), { count: 3, tint: 0xcfc2b2, size: 0.12, grow: 0.35, life: 0.8, opacity: 0.25, spread: 0.16 });
        this.speed = this.speed < -1 ? -this.speed * 0.22 : 0;
      }
    }
    this.squash *= Math.exp(-7 * dt);
    this.twitch -= dt;
    if (this.twitch < -0.35) this.twitch = rand(1.4, 3.5);
    const shiver = this.twitch < 0 ? Math.sin(this.twitch * 50) * 0.03 : 0;
    const s = FLOOR_SCALE, flatten = this.squash * Math.cos(this.time * 26);
    this.wig.position.y = this.height;
    this.wig.scale.set(s * (1 + flatten * 0.5 + shiver), s * (1 - flatten - shiver), s * (1 + flatten * 0.5));
  }

  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}
