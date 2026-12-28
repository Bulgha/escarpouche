// Capacités de Julien.
//
// A - Pipi chaud : pendant 5 s, un gros jet part devant lui et suit sa visée (portée d'environ 10 m, jusqu'à 15 m en visant un peu vers le haut).
//     Chaque adversaire touché perd 8 PV toutes les 0,25 s. Julien ne peut pas tirer pendant ce temps.
// E - Jägerbomb : il lance une bouteille de Jäger qui éclate en touchant le sol (ou un meuble).
//     Les adversaires à moins de 4 m sont bourrés pendant 3 s :
//     leur écran clignote (lumières de soirée) et leur souris est inversée (gauche-droite et haut-bas).
//
// Messages : peeStart {}   peeStop {}
//            jagerThrow { o:[x,y,z], v:[x,y,z] }   (tous font voler la bouteille de la même façon)
//            jagerSplash { bid, p:[x,y,z], ids:[…] }   hôte → tous : où elle a éclaté, qui est bourré
// Les dégâts du jet et la zone de la bouteille sont décidés par l'hôte, comme pour les armes.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { room } from '../map.js';
import { sfx } from '../audio.js';
import { particles } from '../effects.js';
import { sameTeam } from '../teams.js';
import { forward, rightOf, disposeTree } from './common.js';

const J = CONFIG.characters.julien;
const KID = CONFIG.characters.gaspouille.kid;
const GRAVITY = 9.8;
const round = (v, n = 3) => v.toArray().map((x) => +x.toFixed(n));

export class JulienAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.streams = new Map(); // id du joueur → PeeStream
    this.bottles = [];        // bouteilles de Jäger en vol (ou qui viennent d'éclater)
  }

  // ---------------- Pipi chaud ----------------
  isPeeing(id) { return this.streams.has(id); }

  startPee() {
    this.ctx.broadcast({ t: 'ability', a: 'peeStart' });
    return true;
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
    s.dispose();
    this.streams.delete(id);
  }

  // ---------------- Jägerbomb ----------------
  // La bouteille part de la main droite, droit devant (là où on vise), un peu vers le haut
  jagerbomb() {
    const { ctx } = this;
    ctx.camera.updateMatrixWorld();
    const dir = new THREE.Vector3();
    ctx.camera.getWorldDirection(dir);
    const o = ctx.camera.position.clone().addScaledVector(dir, 0.35).addScaledVector(rightOf(ctx.player.yaw), 0.18);
    o.y -= 0.15;
    const v = dir.multiplyScalar(J.jagerbomb.throwSpeed);
    v.y += 3;
    ctx.broadcast({ t: 'ability', a: 'jagerThrow', o: round(o), v: round(v) });
    return true;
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
        this.streams.set(msg.id, new PeeStream(ctx.scene, msg.id));
        break;
      case 'peeStop':
        this.endStream(msg.id);
        break;
      case 'jagerThrow': {
        const o = new THREE.Vector3(...msg.o);
        this.bottles.push(new JagerBottle(ctx.scene, msg.id, o, new THREE.Vector3(...msg.v), ctx.colliders));
        ctx.remotes.get(msg.id)?.playShot('throw'); // geste de lancer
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
      s.update(dt, aim, ctx.colliders);
      if (ctx.isAuthority() && ctx.canAct()) s.damageTick(dt, aim, ctx);
    }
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
    for (const b of this.bottles) b.dispose();
    this.bottles = [];
  }
}

// ---------------- La bouteille de Jäger ----------------
// Bouteille carrée vert foncé, étiquette orange. Son vol est calculé d'avance, à pas fixes :
// tous les joueurs obtiennent exactement le même trajet et le même point d'éclatement.
const STEP = 1 / 120;
const BOTTLE_SCALE = 1.6; // un peu plus grande qu'une vraie, pour bien la voir voler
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
  const root = new THREE.Group();
  root.add(group);
  root.scale.setScalar(BOTTLE_SCALE);
  return root;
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

class JagerBottle {
  constructor(scene, owner, o, v, colliders) {
    this.scene = scene;
    this.owner = owner;
    this.time = 0;
    this.path = bottlePath(o, v, colliders);
    this.flight = (this.path.length - 1) * STEP;
    const last = this.path[this.path.length - 1];
    this.impact = new THREE.Vector3(last.x, groundBelow(last, colliders), last.z);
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
    // Après l'éclatement : la zone s'élargit puis s'efface, la flaque sèche en 4 s
    const t = this.time - this.flight;
    const grow = Math.min(1, t / 0.25);
    this.zone.scale.setScalar(0.25 + 0.75 * grow);
    this.zone.children.forEach((m, j) => { m.material.opacity = (j ? 0.9 : 0.25) * Math.max(0, 1 - t / 0.9); });
    this.puddle.material.opacity = 0.8 * Math.max(0, 1 - Math.max(0, t - 2) / 2);
    return t < 4;
  }

  shatter() {
    this.broken = this.justBroke = true;
    this.scene.remove(this.mesh);
    const p = this.mesh.position.clone();
    // Éclats de verre vert, bouts d'étiquette, gerbe de liqueur brune
    particles.burst(p, { color: 0x1d4a26, count: 18, speed: 4, size: 0.05, life: 0.7, up: 1.5 });
    particles.burst(p, { color: 0xf07a1a, count: 5, speed: 3, size: 0.04, life: 0.6, up: 1.5 });
    particles.burst(p, { color: 0x4a1d0c, count: 16, speed: 3, size: 0.06, life: 0.6, up: 2 });
    const ground = this.impact.y + 0.015;
    this.puddle = new THREE.Mesh(new THREE.CircleGeometry(0.8, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4a1d0c, transparent: true, opacity: 0.8, depthWrite: false }));
    this.puddle.position.set(this.impact.x, ground, this.impact.z);
    // La zone (4 m) où les adversaires sont bourrés, visible un court instant
    const R = J.jagerbomb.radius;
    const zmat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    this.zone = new THREE.Group();
    this.zone.add(new THREE.Mesh(new THREE.CircleGeometry(R, 40).rotateX(-Math.PI / 2), zmat(0x6fbf3a, 0.25)));
    this.zone.add(new THREE.Mesh(new THREE.RingGeometry(R - 0.15, R, 40).rotateX(-Math.PI / 2), zmat(0xf07a1a, 0.9)));
    this.zone.position.set(this.impact.x, ground + 0.01, this.impact.z);
    this.scene.add(this.puddle, this.zone);
    sfx.play('jagerBreak', p);
  }

  dispose() {
    this.scene.remove(this.mesh);
    disposeTree(this.mesh); // (la texture de l'étiquette est partagée : on la garde)
    if (this.puddle) { this.scene.remove(this.puddle, this.zone); disposeTree(this.puddle); disposeTree(this.zone); }
  }
}

// ---------------- Le jet ----------------
// Des gouttes jaunes lancées en arc, qui retombent avec la gravité et font des flaques.
const MAX_DROPS = 420;
const DROP_GEO = new THREE.IcosahedronGeometry(0.035, 0);
const PUDDLE_GEO = new THREE.CircleGeometry(0.28, 12).rotateX(-Math.PI / 2);

class PeeStream {
  constructor(scene, owner) {
    this.scene = scene;
    this.owner = owner;
    this.age = 0;
    this.tickTimer = 0;
    this.emit = 0;
    this.lastPuddle = -1;
    this.drops = [];   // { p, v, life }
    this.puddles = []; // { mesh, age }
    this.mesh = new THREE.InstancedMesh(DROP_GEO,
      new THREE.MeshBasicMaterial({ color: 0xf5d533, transparent: true, opacity: 0.85 }), MAX_DROPS);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.sound = sfx.stream(new THREE.Vector3());
    this.matrix = new THREE.Matrix4();
  }

  update(dt, aim, colliders) {
    this.age += dt;
    // Nouvelles gouttes (220 par seconde : un gros débit), un peu dispersées
    if (aim) {
      this.emit += dt * J.pee.drops;
      while (this.emit >= 1) {
        this.emit -= 1;
        if (this.drops.length >= MAX_DROPS) continue;
        const v = aim.vel.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.35));
        this.drops.push({ p: aim.origin.clone().addScaledVector(v, Math.random() * dt), v, life: 0 });
      }
      this.sound.pos.copy(aim.origin);
    }
    // Les gouttes volent, tombent, et disparaissent au sol ou contre un meuble
    this.drops = this.drops.filter((d) => {
      d.life += dt;
      d.v.y -= GRAVITY * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y <= 0.01) { this.splash(d.p); return false; }
      if (d.p.y >= room.wallHeight) return false; // le jet s'arrête au plafond
      return d.life < 2 && !colliders.some((c) => c.containsPoint(d.p));
    });
    this.drops.forEach((d, i) => {
      this.matrix.makeTranslation(d.p.x, d.p.y, d.p.z);
      this.mesh.setMatrixAt(i, this.matrix);
    });
    this.mesh.count = this.drops.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    // Les flaques s'effacent en 4 s
    this.puddles = this.puddles.filter((pd) => {
      pd.age += dt;
      pd.mesh.material.opacity = 0.55 * Math.max(0, 1 - pd.age / 4);
      if (pd.age < 4) return true;
      this.scene.remove(pd.mesh);
      pd.mesh.material.dispose();
      return false;
    });
  }

  // Arrivée au sol : une petite flaque (au plus une toutes les 0,3 s) et des éclaboussures
  splash(p) {
    if (this.age - this.lastPuddle < 0.3) return;
    this.lastPuddle = this.age;
    const mesh = new THREE.Mesh(PUDDLE_GEO,
      new THREE.MeshBasicMaterial({ color: 0xe8c62a, transparent: true, opacity: 0.55, depthWrite: false }));
    mesh.position.set(p.x, 0.012, p.z);
    mesh.scale.setScalar(0.6 + Math.random() * 0.6);
    this.scene.add(mesh);
    this.puddles.push({ mesh, age: 0 });
    particles.burst(new THREE.Vector3(p.x, 0.05, p.z), { color: 0xf5d533, count: 3, speed: 1.5, size: 0.04, life: 0.3 });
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
    this.scene.remove(this.mesh);
    this.mesh.material.dispose();
    this.mesh.dispose(); // (la forme des gouttes est partagée : on la garde)
    for (const pd of this.puddles) { this.scene.remove(pd.mesh); pd.mesh.material.dispose(); }
    this.sound.stop();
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
