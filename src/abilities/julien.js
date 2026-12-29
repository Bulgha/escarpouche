// Capacités de Julien.
//
// A - Pipi chaud : pendant 5 s, un gros jet part devant lui et suit sa visée (portée d'environ 10 m, jusqu'à 15 m en visant un peu vers le haut).
//     Chaque adversaire touché perd 8 PV toutes les 0,25 s. Julien ne peut pas tirer pendant ce temps.
// E - Jägerbomb : il lance une bouteille de Jäger qui éclate en touchant le sol (ou un meuble).
//     Les adversaires à moins de 4 m sont bourrés pendant 3 s :
//     ils voient double, l'image tangue, et leur souris est inversée (gauche-droite et haut-bas).
//
// Messages : peeStart {}   peeStop {}
//            jagerThrow { o:[x,y,z], v:[x,y,z] }   (tous font voler la bouteille de la même façon)
//            jagerSplash { bid, p:[x,y,z], ids:[…] }   hôte → tous : où elle a éclaté, qui est bourré
// Les dégâts du jet et la zone de la bouteille sont décidés par l'hôte, comme pour les armes.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { room } from '../map.js';
import { sfx } from '../audio.js';
import { effects } from '../effects.js';
import { sameTeam } from '../teams.js';
import { hasProp, prop } from '../fx/props.js';
import { debris } from '../fx/debris.js';
import { decals } from '../fx/decals.js';
import { surfaceAt } from '../fx/surfaces.js';
import { sprites, VAPOR } from '../fx/sprites.js';
import { Glow, flat } from '../fx/glow.js';
import { Jet } from '../fx/jet.js';
import { forward, rightOf, disposeTree } from './common.js';

const J = CONFIG.characters.julien;
const KID = CONFIG.characters.gaspouille.kid;
const GRAVITY = 9.8;
const UP = new THREE.Vector3(0, 1, 0);
const round = (v, n = 3) => v.toArray().map((x) => +x.toFixed(n));

export class JulienAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.streams = new Map(); // id du joueur → PeeStream
    this.falling = [];        // jets coupés, dont la fin retombe encore
    this.bottles = [];        // bouteilles de Jäger en vol (ou qui viennent d'éclater)
  }

  // ---------------- Pipi chaud ----------------
  isPeeing(id) { return this.streams.has(id); }

  startPee() {
    this.ctx.broadcast({ t: 'ability', a: 'peeStart' });
    return true;
  }

  // Avant de commencer : l'arc du jet, et là où il retombe
  aimPee() {
    const path = trajectory(this.aimOf(this.ctx.myId), this.ctx.colliders);
    return { path, spot: path.length ? { at: landing(path.at(-1), this.ctx.colliders), radius: J.pee.width } : null };
  }

  hudPee() {
    const s = this.streams.get(this.ctx.myId);
    return s ? `en cours · ${Math.max(1, Math.ceil(J.pee.duration - s.age))} s` : null;
  }

  // D'où part le jet et à quelle vitesse, d'après la position et la visée du joueur
  aimOf(id) {
    const { ctx } = this;
    let pos, yaw, pitch;
    if (id === ctx.myId) {
      ({ position: pos, yaw, pitch } = ctx.player);
    } else {
      const r = ctx.remotes.get(id);
      if (!r?.group.visible) return null;
      pos = r.group.position;
      yaw = r.group.rotation.y;
      pitch = r.pitch ?? 0;
    }
    // Le jet suit la visée en formant un arc (un peu vers le haut), jamais à la verticale
    // (pas trop vers le haut : un jet aussi puissant irait sinon jusqu'au plafond)
    const a = THREE.MathUtils.clamp(pitch, -0.7, 0.35) + 0.25;
    const f = forward(yaw);
    const vel = new THREE.Vector3(f.x * Math.cos(a), Math.sin(a), f.z * Math.cos(a)).multiplyScalar(J.pee.speed);
    const origin = pos.clone().addScaledVector(f, 0.22);
    origin.y += 0.92;
    return { origin, vel };
  }

  endStream(id) {
    const s = this.streams.get(id);
    if (!s) return;
    s.stop();
    this.streams.delete(id);
    this.falling.push(s);
  }

  // Joueurs et enfants que le jet peut toucher (tous sauf Julien) : il s'arrête sur eux
  bodies(owner) {
    const { combat, gaspouille } = this.ctx;
    const list = [...gaspouille.kids.values()].map((k) => ({ feet: k.pos, r: KID.radius, h: KID.height }));
    for (const id of combat.allPlayerIds()) {
      const feet = id !== owner && combat.alive.get(id) !== false && combat.positionOf(id);
      if (feet) list.push({ feet, r: 0.27, h: CONFIG.combat.hitHeight });
    }
    return list;
  }

  // ---------------- Jägerbomb ----------------
  jagerbomb() {
    const { o, v } = this.bottleThrow();
    this.ctx.broadcast({ t: 'ability', a: 'jagerThrow', o: round(o), v: round(v) });
    return true;
  }

  // Avant de la lancer : son vol, et la zone où les adversaires seront bourrés
  aimJagerbomb() {
    const { o, v } = this.bottleThrow(), { colliders } = this.ctx, path = bottlePath(o, v, colliders);
    return { path, spot: { at: landing(path.at(-1), colliders), radius: J.jagerbomb.radius } };
  }

  // La bouteille part de la main droite, droit devant (là où on vise), un peu vers le haut
  bottleThrow() {
    const { ctx } = this;
    ctx.camera.updateMatrixWorld();
    const dir = new THREE.Vector3();
    ctx.camera.getWorldDirection(dir);
    const o = ctx.camera.position.clone().addScaledVector(dir, 0.35).addScaledVector(rightOf(ctx.player.yaw), 0.18);
    o.y -= 0.15;
    const v = dir.multiplyScalar(J.jagerbomb.throwSpeed);
    v.y += 3;
    return { o, v };
  }

  // Hôte uniquement : la bouteille vient d'éclater, qui est dans la zone ?
  splashTargets(bottle) {
    const { ctx } = this;
    const { hitRadius } = CONFIG.combat;
    const c = bottle.impact;
    return ctx.combat.allPlayerIds().filter((id) => {
      if (sameTeam(id, bottle.owner) || ctx.combat.alive.get(id) === false) return false;
      const feet = ctx.combat.positionOf(id);
      return feet && Math.hypot(feet.x - c.x, feet.z - c.z) <= J.jagerbomb.radius + hitRadius && Math.abs(feet.y - c.y) < 3;
    });
  }

  // ---------------- Commun ----------------
  handleMessage(msg) {
    const { ctx } = this;
    switch (msg.a) {
      case 'peeStart':
        this.endStream(msg.id);
        this.streams.set(msg.id, new PeeStream(ctx.scene, msg.id, msg.id === ctx.myId));
        break;
      case 'peeStop':
        this.endStream(msg.id);
        break;
      case 'jagerThrow': {
        const o = new THREE.Vector3(...msg.o);
        this.bottles.push(new JagerBottle(ctx.scene, msg.id, o, new THREE.Vector3(...msg.v), ctx.colliders));
        if (msg.id === ctx.myId) ctx.combat.viewmodel?.toss(); // geste de lancer
        else ctx.remotes.get(msg.id)?.playShot('throw');
        sfx.play('jagerThrow', msg.id === ctx.myId ? null : o);
        break;
      }
      case 'jagerSplash': // envoyé par l'hôte : ces adversaires sont bourrés
        for (const id of msg.ids) {
          if (id === ctx.myId) { ctx.makeDrunk(J.jagerbomb.duration); sfx.play('jagerbomb'); }
          else ctx.showIcon(id, 'drunk', J.jagerbomb.duration);
        }
        break;
    }
  }

  update(dt) {
    const { ctx } = this;
    for (const [id, s] of this.streams) {
      // Fin du pipi : 5 s écoulées ou Julien éliminé
      if (s.age >= J.pee.duration || ctx.combat.alive.get(id) === false) { this.endStream(id); continue; }
      // Julien figé (tiers temps) ou endormi (GHB) : le jet s'arrête
      if (id === ctx.myId && !ctx.canMove()) { ctx.broadcast({ t: 'ability', a: 'peeStop' }); continue; }
      const aim = this.aimOf(id);
      s.update(dt, aim, ctx.colliders, this.bodies(id));
      if (ctx.isAuthority() && ctx.canAct()) s.damageTick(dt, aim, ctx);
    }
    this.falling = this.falling.filter((s) => {
      s.update(dt, null, ctx.colliders, this.bodies(s.owner));
      if (s.jet.flying) return true;
      s.dispose();
      return false;
    });
    // Bouteilles de Jäger : chacun les fait voler pareil ; quand l'une éclate, l'hôte dit qui est bourré
    this.bottles = this.bottles.filter((b) => {
      const alive = b.update(dt);
      if (b.justBroke && ctx.isAuthority() && ctx.canAct()) {
        const ids = this.splashTargets(b);
        if (ids.length) ctx.broadcast({ t: 'ability', a: 'jagerSplash', ids });
      }
      if (!alive) b.dispose();
      return alive;
    });
  }

  reset() {
    for (const id of [...this.streams.keys()]) this.endStream(id);
    for (const s of this.falling) s.dispose();
    this.falling = [];
    for (const b of this.bottles) b.dispose();
    this.bottles = [];
  }
}

// ---------------- La bouteille de Jäger ----------------
// Bouteille carrée en verre vert foncé, étiquette orange. Son vol est calculé d'avance, à pas fixes :
// tous les joueurs obtiennent exactement le même trajet et le même point d'éclatement.
const STEP = 1 / 120;
const BOTTLE_SCALE = 1.6; // un peu plus grande qu'une vraie, pour bien la voir voler
const LIQUEUR = 0x5e2a10, GREEN_GLASS = [0x1c4a2b, 0x2a6a3e, 0x123420];
let labelTexture = null;
function getLabelTexture() {
  if (labelTexture) return labelTexture;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f07a1a';
  g.fillRect(0, 0, 128, 64);
  g.strokeStyle = '#3a1d08';
  g.lineWidth = 3;
  g.strokeRect(5, 5, 118, 54);
  g.fillStyle = '#2b1606';
  g.font = 'bold 30px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('JÄGER', 64, 34);
  labelTexture = new THREE.CanvasTexture(c);
  labelTexture.colorSpace = THREE.SRGBColorSpace;
  return labelTexture;
}

function makeBottle() {
  const root = new THREE.Group();
  root.scale.setScalar(BOTTLE_SCALE);
  root.add(hasProp('Bouteille') ? prop('Bouteille') : simpleBottle());
  return root;
}

// Forme simple, tant que le modèle n'est pas chargé
function simpleBottle() {
  const group = new THREE.Group();
  const glass = new THREE.MeshStandardMaterial({ color: 0x1d4a26, roughness: 0.25, metalness: 0.1, flatShading: true });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.15, 0.09), glass);
  body.position.y = 0.075;
  // Épaules carrées (pyramide tronquée), goulot et bouchon
  const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.0636, 0.045, 4).rotateY(Math.PI / 4), glass);
  shoulder.position.y = 0.1725;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.05, 8), glass);
  neck.position.y = 0.22;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.025, 8),
    new THREE.MeshStandardMaterial({ color: 0xf07a1a, roughness: 0.5 }));
  cap.position.y = 0.255;
  const label = new THREE.Mesh(new THREE.BoxGeometry(0.093, 0.065, 0.093),
    new THREE.MeshStandardMaterial({ map: getLabelTexture(), roughness: 0.8 }));
  label.position.y = 0.08;
  group.add(body, shoulder, neck, cap, label);
  // Centrée sur son milieu (elle tourne autour de ce point en volant)
  group.children.forEach((m) => { m.position.y -= 0.13; });
  return group;
}

// Trajet de la bouteille jusqu'au sol, un meuble, un mur ou le plafond
function bottlePath(o, v, colliders) {
  const pts = [o.clone()];
  const p = o.clone(), vel = v.clone();
  const g = J.jagerbomb.gravity;
  const H = room.wallHeight;
  for (let i = 0; i < 4 / STEP; i++) {
    vel.y -= g * STEP;
    p.addScaledVector(vel, STEP);
    const hit = p.y <= 0.02 || p.y >= H - 0.05 || colliders.some((c) => c.containsPoint(p));
    if (hit) break;
    pts.push(p.clone());
  }
  return pts;
}

// Hauteur du sol (ou du dessus d'un meuble) sous un point
function groundBelow(p, colliders) {
  let y = 0;
  for (const c of colliders) {
    if (p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z && c.max.y <= p.y + 0.05) y = Math.max(y, c.max.y);
  }
  return y;
}

// Point du sol (ou d'un meuble) où retombe ce qui s'arrête en p
const landing = (p, colliders) => new THREE.Vector3(p.x, groundBelow(p, colliders), p.z);

class JagerBottle {
  constructor(scene, owner, o, v, colliders) {
    this.scene = scene;
    this.owner = owner;
    this.time = 0;
    this.path = bottlePath(o, v, colliders);
    this.flight = (this.path.length - 1) * STEP;
    const last = this.path[this.path.length - 1];
    this.impact = landing(last, colliders);
    this.heading = last.clone().sub(this.path.at(-2) ?? o.clone().sub(v)); // direction à l'arrivée
    this.broken = false;
    this.justBroke = false;
    this.mesh = makeBottle();
    this.mesh.position.copy(o);
    // Elle tourne sur elle-même en avançant
    this.spinAxis = new THREE.Vector3(v.z, 0, -v.x).normalize();
    if (this.spinAxis.lengthSq() < 0.5) this.spinAxis.set(1, 0, 0);
    scene.add(this.mesh);
  }

  update(dt) {
    this.time += dt;
    this.justBroke = false;
    if (!this.broken) {
      const k = Math.min(this.time, this.flight) / STEP;
      const i = Math.min(Math.floor(k), this.path.length - 1);
      const a = this.path[i], b = this.path[Math.min(i + 1, this.path.length - 1)];
      this.mesh.position.lerpVectors(a, b, k - i);
      this.mesh.quaternion.setFromAxisAngle(this.spinAxis, -this.time * 11);
      if (this.time >= this.flight) this.shatter();
      return true;
    }
    // Après l'éclatement : le bord de la zone s'élargit puis s'efface
    const t = this.time - this.flight;
    this.zone.time = t;
    this.zone.fade = Math.max(0, 1 - t / 1.6);
    return t < 1.6;
  }

  // Éclats de verre et d'étiquette, gerbe de liqueur, flaque, et vapeurs d'alcool jusqu'au bord de la zone
  shatter() {
    this.broken = this.justBroke = true;
    this.scene.remove(this.mesh);
    const { point, normal } = surfaceAt(this.mesh.position, this.heading);
    const p = point.clone().addScaledVector(normal, 0.06), wall = normal.y < 0.5;
    const out = this.heading.clone().normalize().reflect(normal).lerp(normal, 0.6).normalize();
    debris.throw('shard', p, { count: 46, speed: 5, size: [0.018, 0.085], colors: GREEN_GLASS, dir: out, spread: 0.95, rest: 11 });
    debris.throw('strip', p, { count: 5, speed: 3, size: [0.03, 0.06], colors: [0xf08a34, 0xe8761c], dir: out, spread: 0.9 });
    debris.throw('chunk', p, { count: 1, speed: 4, size: [0.05, 0.055], colors: [0xf07a1a], dir: out, spread: 0.6, rest: 12 });
    effects.drops(p, {
      count: 150, speed: 5, dir: out, spread: 0.95, color: LIQUEUR, size: 0.007, opacity: 0.9, stretch: 0.025,
      onHit: (at, axis) => axis === 'y+' && Math.random() < 0.35 && decals.puddle(at, UP, 0.06 + Math.random() * 0.16, { color: LIQUEUR, opacity: 0.75, life: 9, spread: 0.12 }),
    });
    effects.puff(p, { count: 5, tint: 0xc9a27c, size: 0.16, grow: 0.7, life: 0.7, opacity: 0.4, vel: out.clone().multiplyScalar(1.4), rise: 0.1, spread: 0.12, frames: [8, 60] });
    if (wall) decals.puddle(point, normal, 1.1, { color: LIQUEUR, opacity: 0.8, life: 9, spread: 0.18 });
    const floor = this.impact.clone().setY(this.impact.y + 0.003);
    decals.puddle(floor, UP, wall ? 1 : 1.9, { color: LIQUEUR, opacity: 0.85, life: 9, spread: wall ? 1.4 : 0.55 });
    // Vapeurs qui courent au ras du sol
    const R = J.jagerbomb.radius;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * 6.283 + Math.random() * 0.2, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      sprites.add({
        kind: VAPOR, pos: floor.clone().addScaledVector(d, 0.3).setY(floor.y + 0.12 + Math.random() * 0.2), vel: d.multiplyScalar(R * (1.6 + Math.random() * 1.5)), drag: 2.6, color: 0xd8b48e,
        size: 0.22, grow: 0.55, life: 1.3 + Math.random() * 0.7, opacity: 0.26, frames: [10, 62], spin: Math.random() - 0.5, fadeIn: 0.1, ease: (k) => 1 - (1 - k) ** 1.6,
      });
    }
    // Bord de la zone où les adversaires sont bourrés : un liseré qui s'élargit
    this.zone = new Glow(flat(R + 0.1), 0xffab5e, `
      float r = length(vUv * 2.0 - 1.0) * ${((R + 0.1) / R).toFixed(4)}, edge = 1.0 - pow(1.0 - min(1.0, uTime / 0.45), 3.0);
      return exp(-pow((r - edge) * 90.0, 2.0)) * 0.42 + smoothstep(edge - 0.3, edge, r) * step(r, edge) * 0.1;`, { cover: 0.45 });
    this.zone.position.set(floor.x, floor.y + 0.012, floor.z);
    this.scene.add(this.zone);
    sfx.play('jagerBreak', p);
  }

  dispose() {
    this.scene.remove(this.mesh);
    disposeTree(this.mesh); // (la texture de l'étiquette est partagée : on la garde)
    if (this.zone) { this.scene.remove(this.zone); disposeTree(this.zone); }
  }
}

// ---------------- Le jet ----------------
// Un filet continu (fx/jet.js) qui se casse en gouttes, éclabousse ce qu'il touche et laisse des flaques fumantes.
const LIQUID = 0xe9c84e;
const tmp = new THREE.Vector3();

class PeeStream {
  constructor(scene, owner, mine) {
    Object.assign(this, { scene, owner, age: 0, tickTimer: 0, emit: 0, steamIn: 0, splashIn: 0, puddleIn: 0 });
    this.jet = new Jet(scene, { color: LIQUID, radius: 0.017, opacity: 0.62, near: mine ? 0.62 : 0.1 });
    this.sound = sfx.loop('stream', new THREE.Vector3());
  }

  update(dt, aim, colliders, bodies) {
    this.age += dt;
    this.splashIn -= dt;
    this.puddleIn -= dt;
    this.jet.update(dt, aim, colliders, bodies, (pos, vel, body) => this.splash(pos, vel, body));
    if (aim) this.sound?.pos.copy(aim.origin);
    // Gouttes qui se détachent du filet, un peu dispersées
    const { slices } = this.jet;
    this.emit = Math.min(this.emit + dt * J.pee.drops, 24);
    for (; this.emit >= 1; this.emit--) {
      const s = slices[Math.floor(Math.random() * slices.length)];
      if (!s || s.hit || Math.random() > s.age * 2.4) continue;
      effects.drops(s.pos, { count: 1, speed: 0.5, color: LIQUID, size: 0.006, opacity: 0.8, life: 1, base: s.vel });
    }
    // Un peu de vapeur le long du jet
    this.steamIn -= dt;
    if (this.steamIn > 0 || !slices.length) return;
    this.steamIn = 0.07;
    const s = slices[Math.floor(Math.random() * slices.length * 0.7)];
    if (s && !s.hit) effects.puff(s.pos, { tint: 0xf3efe4, size: 0.07, grow: 0.3, life: 0.8, opacity: 0.13, vel: tmp.copy(s.vel).multiplyScalar(0.12), rise: 0.35, spread: 0.02 });
  }

  // Le jet touche le sol, un meuble ou quelqu'un : éclaboussures, vapeur et, au sol, une flaque
  splash(pos, vel, body) {
    if (this.splashIn > 0) return;
    this.splashIn = 0.03;
    const back = tmp.copy(vel).normalize().negate();
    const floor = !body && pos.y < 0.03, at = pos.clone().addScaledVector(back, 0.05);
    if (floor) at.setY(0.02);
    effects.drops(at, { count: 4, speed: 1.9, dir: floor ? UP : back, spread: 0.9, color: LIQUID, size: 0.005, opacity: 0.8, life: 0.5 });
    if (this.puddleIn > 0) return;
    this.puddleIn = 0.16;
    effects.puff(at, { tint: 0xf3efe4, size: 0.11, grow: 0.42, life: 1, opacity: 0.2, rise: 0.55, spread: 0.04 });
    if (body) return;
    const s = floor ? { point: at.setY(0.002), normal: UP } : surfaceAt(pos, vel);
    decals.puddle(s.point, s.normal, 0.35 + Math.random() * 0.4, { color: LIQUID, opacity: 0.6, life: 5, spread: 0.4 });
  }

  // Plus rien ne sort ; ce qui est en l'air retombe
  stop() {
    this.sound?.stop();
    this.sound = null;
    this.emit = -1e9;
  }

  // Hôte uniquement : toutes les 0,25 s, blesse les adversaires qui se trouvent sur le trajet du jet
  damageTick(dt, aim, ctx) {
    const P = J.pee;
    this.tickTimer += dt;
    if (this.tickTimer < P.tickInterval) return;
    this.tickTimer -= P.tickInterval;
    if (!aim) return;
    const path = trajectory(aim, ctx.colliders);
    const touches = (feet, r, h) => path.some((q) =>
      Math.hypot(q.x - feet.x, q.z - feet.z) < r + P.width && q.y > feet.y - P.width && q.y < feet.y + h + P.width);
    const { hitRadius, hitHeight } = CONFIG.combat;
    for (const id of ctx.combat.allPlayerIds()) {
      if (sameTeam(id, this.owner)) continue; // ni Julien, ni ses coéquipiers
      const feet = ctx.combat.positionOf(id);
      if (feet && touches(feet, hitRadius, hitHeight)) ctx.combat.applyDamage(id, P.damagePerTick, this.owner);
    }
    ctx.gaspouille.hitKids(this.owner, (feet) => touches(feet, KID.radius, KID.height));
  }

  dispose() {
    this.sound?.stop();
    this.jet.dispose();
  }
}

// Points du trajet du jet (toutes les 0,01 s : tous les 12 cm), jusqu'au sol ou au premier obstacle
function trajectory({ origin, vel }, colliders) {
  const pts = [];
  const p = origin.clone();
  const v = vel.clone();
  for (let t = 0; t < 2; t += 0.01) {
    v.y -= GRAVITY * 0.01;
    p.addScaledVector(v, 0.01);
    if (p.y < 0 || p.y >= room.wallHeight || colliders.some((c) => c.containsPoint(p))) break;
    pts.push(p.clone());
  }
  return pts;
}
