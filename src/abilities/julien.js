// Capacités de Julien.
//
// A - Pipi chaud : pendant 6 s, un jet part devant lui et suit sa visée (portée d'environ 5 m).
//     Chaque adversaire touché perd 4 PV toutes les 0,25 s. Julien ne peut pas tirer pendant ce temps.
// E - Pouvoir de la famille : un château en or massif sort du sol devant lui. Il arrête
//     les tirs et les joueurs pendant 10 s (un abri).
//
// Messages : peeStart {}   peeStop {}   castle { o, yaw }
// Les dégâts du jet sont calculés par l'hôte, comme ceux des armes.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { sfx } from '../audio.js';
import { particles } from '../effects.js';
import { sameTeam } from '../teams.js';
import { forward, mat, playerBox, disposeTree } from './common.js';

const J = CONFIG.characters.julien;
const KID = CONFIG.characters.gaspouille.kid;
const GRAVITY = 9.8;

export class JulienAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.streams = new Map(); // id du joueur → PeeStream
    this.castles = [];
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
    const a = THREE.MathUtils.clamp(pitch, -0.7, 0.6) + 0.25;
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

  // ---------------- Pouvoir de la famille ----------------
  placeCastle() {
    const { ctx } = this;
    // Toujours aligné sur les murs de la salle (quart de tour le plus proche de la visée) :
    // ainsi sa zone de collision (une boîte droite) colle exactement au dessin.
    const yaw = Math.round(ctx.player.yaw / (Math.PI / 2)) * (Math.PI / 2);
    const pos = ctx.player.position.clone().addScaledVector(forward(yaw), J.castle.distance);
    pos.y = 0; // posé sur le sol
    const box = castleBox(pos, yaw);
    const { radius, height } = CONFIG.player;
    const blocked = ctx.colliders.some((c) => c.intersectsBox(box)) ||
      ctx.combat.allPlayerIds().some((id) => {
        const p = ctx.combat.positionOf(id);
        return p && ctx.combat.alive.get(id) !== false && playerBox(p, radius, height).intersectsBox(box);
      });
    if (blocked) {
      ctx.ui.banner('Pas de place ici', 800);
      return false;
    }
    return ctx.announce('castle', pos, { yaw: +yaw.toFixed(3) });
  }

  // ---------------- Commun ----------------
  handleMessage(msg, at) {
    const { ctx } = this;
    switch (msg.a) {
      case 'peeStart':
        this.endStream(msg.id);
        this.streams.set(msg.id, new PeeStream(ctx.scene, msg.id));
        break;
      case 'peeStop':
        this.endStream(msg.id);
        break;
      case 'castle':
        this.castles.push(new Castle(ctx.scene, ctx.colliders, at, msg.yaw));
        sfx.play('castle', at);
        particles.burst(at.clone().setY(0.2), { color: 0xf2c033, count: 30, speed: 4, size: 0.1, life: 0.7, up: 1.5 });
        break;
    }
  }

  update(dt) {
    const { ctx } = this;
    for (const [id, s] of this.streams) {
      // Fin du pipi : 6 s écoulées ou Julien éliminé
      if (s.age >= J.pee.duration || ctx.combat.alive.get(id) === false) { this.endStream(id); continue; }
      // Julien figé (tiers temps) ou endormi (GHB) : le jet s'arrête
      if (id === ctx.myId && !ctx.canMove()) { ctx.broadcast({ t: 'ability', a: 'peeStop' }); continue; }
      const aim = this.aimOf(id);
      s.update(dt, aim, ctx.colliders);
      if (ctx.isAuthority() && ctx.canAct()) s.damageTick(dt, aim, ctx);
    }
    this.castles = this.castles.filter((c) => {
      const alive = c.update(dt);
      if (!alive) c.dispose();
      return alive;
    });
  }

  reset() {
    for (const id of [...this.streams.keys()]) this.endStream(id);
    for (const c of this.castles) c.dispose();
    this.castles = [];
  }
}

// ---------------- Le jet ----------------
// Des gouttes jaunes lancées en arc, qui retombent avec la gravité et font des flaques.
const MAX_DROPS = 150;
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
    // Nouvelles gouttes (environ 110 par seconde), un peu dispersées
    if (aim) {
      this.emit += dt * 110;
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
      return d.life < 1.6 && !colliders.some((c) => c.containsPoint(d.p));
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

// Points du trajet du jet (toutes les 0,03 s), jusqu'au sol ou au premier obstacle
function trajectory({ origin, vel }, colliders) {
  const pts = [];
  const p = origin.clone();
  const v = vel.clone();
  for (let t = 0; t < 1.6; t += 0.03) {
    v.y -= GRAVITY * 0.03;
    p.addScaledVector(v, 0.03);
    if (p.y < 0 || colliders.some((c) => c.containsPoint(p))) break;
    pts.push(p.clone());
  }
  return pts;
}

// ---------------- Le château en or massif ----------------
// Boîte occupée par le château (le château est toujours aligné sur les murs de la salle)
function castleBox(pos, yaw) {
  const C = J.castle;
  const turned = Math.abs(Math.sin(yaw)) > 0.5;
  const hx = (turned ? C.depth : C.width) / 2;
  const hz = (turned ? C.width : C.depth) / 2;
  return new THREE.Box3(
    new THREE.Vector3(pos.x - hx, pos.y, pos.z - hz),
    new THREE.Vector3(pos.x + hx, pos.y + C.height + 0.25, pos.z + hz));
}

class Castle {
  constructor(scene, colliders, pos, yaw) {
    const C = J.castle;
    this.scene = scene;
    this.colliders = colliders;
    this.time = 0;
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    this.group.rotation.y = yaw;

    // Or brillant (peu métallique : sans reflets autour, un métal pur paraîtrait noir)
    const gold = new THREE.MeshStandardMaterial({ color: 0xf2c033, metalness: 0.3, roughness: 0.35, emissive: 0x4a3300, flatShading: true });
    const dark = mat(0x5a3d00);
    const red = mat(0xc0262d);
    const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh); return mesh; };

    // Muraille + créneaux devant et derrière
    add(new THREE.Mesh(new THREE.BoxGeometry(C.width - 0.6, C.height, C.depth * 0.8), gold), 0, C.height / 2, 0);
    for (let x = -C.width / 2 + 0.55; x <= C.width / 2 - 0.5; x += 0.42) {
      for (const z of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.2), gold), x, C.height + 0.13, z * (C.depth * 0.4 - 0.1));
    }
    // Deux tours rondes avec un toit rouge et un drapeau
    const towerH = C.height + 0.5;
    for (const s of [-1, 1]) {
      const x = s * (C.width / 2 - 0.45);
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, towerH, 8), gold), x, towerH / 2, 0);
      add(new THREE.Mesh(new THREE.ConeGeometry(0.6, 0.7, 8), red), x, towerH + 0.35, 0);
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.4, 4), dark), x, towerH + 0.9, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.02), red), x + 0.14, towerH + 1.02, 0);
    }
    // Grande porte des deux côtés
    for (const z of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.3, 0.05), dark), 0, 0.65, z * (C.depth * 0.4 + 0.02));

    this.group.scale.y = 0.02;
    scene.add(this.group);
    // Il arrête tout de suite les joueurs et les tirs
    this.collider = castleBox(pos, yaw);
    colliders.push(this.collider);
  }

  update(dt) {
    const C = J.castle;
    this.time += dt;
    // Sort du sol, puis s'enfonce dans la dernière demi-seconde
    const rise = Math.min(1, this.time / C.riseTime);
    const sink = Math.min(1, Math.max(0, (C.duration - this.time) / 0.4));
    this.group.scale.y = Math.max(0.02, Math.min(rise, sink));
    return this.time < C.duration;
  }

  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group);
    const i = this.colliders.indexOf(this.collider);
    if (i >= 0) this.colliders.splice(i, 1);
  }
}
