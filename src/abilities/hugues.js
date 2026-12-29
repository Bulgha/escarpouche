// Capacité E de Hugues : Fin de séance.
//
// 1. Hugues appuie sur E, puis clique pour désigner un élève (n'importe quel joueur, même un
//    coéquipier). Pas de limite de temps. Pas besoin de viser précisément : c'est le joueur
//    le plus proche du viseur qui est choisi, parmi ceux que Hugues voit (pas derrière un mur
//    ou un meuble). Il s'affiche en surbrillance. E à nouveau : annulé (sans recharge).
// 2. L'élève désigné doit ramasser 3 pinces posées par terre autour de lui (en surbrillance,
//    et visibles à travers les murs pour lui) en moins de 6 s. Il suffit de passer dessus.
//    Les pinces sont à la couleur de son équipe (bleues ou rouges) : quand deux Hugues
//    se désignent l'un l'autre, chacun sait lesquelles sont les siennes.
// 3. Raté : il est ligoté à une chaise. Il ne peut plus bouger, ni tirer, ni utiliser ses
//    capacités (il peut seulement tourner la tête), mais il subit 2 fois moins de dégâts.
//    Il clique très vite pour se détacher : une barre verticale montre où il en est,
//    et elle redescend s'il arrête de cliquer. Au bout de 8 s, il est libéré quoi qu'il arrive.
//
// Messages : designate { target, pl:[[x,z]…] }      Hugues → tous
//            plierPick { target, i }   classOver { target }   tied { target }   untied { target }
//            envoyés par l'élève désigné lui-même (c'est lui qui sait où il est et combien il clique) ;
//            pour le mannequin du mode entraînement, c'est le jeu lui-même qui s'en charge.
// Le Générateur (capacité A de Hugues) est dans generator.js.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { room } from '../map.js';
import { sfx } from '../audio.js';
import { effects } from '../effects.js';
import { hasProp, prop } from '../fx/props.js';
import { SelfBody } from '../fx/selfBody.js';
import { Glow, SHAFT, flat, upright, faceCamera } from '../fx/glow.js';
import { TEAM_INFO, teamOf } from '../teams.js';
import { nameOf } from '../names.js';
import { now, mat, disposeTree } from './common.js';

const E = CONFIG.characters.hugues.endOfClass;
const MAX_AIM = 60;        // portée de la visée pour désigner (m) : toute la salle
const SIGHT_HEIGHTS = [0.3, 0.95, 1.6]; // pieds, corps, tête : un joueur à moitié caché compte s'il en montre un
const PLIER_LENGTH = 0.45; // pinces bien plus grandes que des vraies, pour les voir par terre
const WARM = 0xffcb8c;     // projecteur sur le joueur visé par Hugues
const CEILING = 3.9;

// Couleur des pinces d'un élève : celle de son équipe (orangée s'il n'a pas d'équipe)
const PLIER_WORDS = { A: 'bleues', B: 'rouges' };
function plierColors(id) {
  const team = teamOf(id), info = TEAM_INFO[team];
  return info ? { color: info.color, team, word: PLIER_WORDS[team] } : { color: WARM, team: null, word: '' };
}

export class HuguesAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.choosing = false;     // le joueur local (Hugues) cherche un élève à désigner (sans limite de temps)
    this.hovered = null;       // id du joueur visé pendant ce choix
    this.highlight = null;     // surbrillance posée sur le joueur visé
    this.holdFire = false;     // clic (désignation, détachement) encore enfoncé : on ne tire pas
    this.sessions = new Map(); // id de l'élève désigné → EndOfClass
    this.leaving = [];         // chaises et cordes d'élèves détachés, pas encore disparues
  }

  // ---------------- Hugues : désigner un élève ----------------
  endOfClass() {
    if (this.choosing) this.cancelChoice('Fin de séance annulée');
    else this.choosing = true;
    return false; // la recharge ne démarre qu'une fois l'élève désigné
  }

  hudState() { return this.choosing ? 'vise un élève' : null; }

  updateChoice(clicks) {
    const { ctx } = this;
    if (!ctx.player.alive || !ctx.canAct()) return this.cancelChoice(''); // éliminé, ou fin de manche
    this.hovered = this.closestPlayer();
    this.setHighlight(this.hovered);
    if (clicks > 0 && this.hovered) this.designate(this.hovered);
  }

  cancelChoice(text) {
    this.choosing = false;
    this.hovered = null;
    this.setHighlight(null);
    if (text) this.ctx.ui.notice(text, 1500);
  }

  designate(target) {
    const { ctx } = this;
    const feet = ctx.combat.positionOf(target);
    if (!feet) return;
    const pl = placePliers(feet, ctx.colliders);
    this.cancelChoice('');
    this.holdFire = true; // ce clic ne doit pas aussi tirer
    ctx.broadcast({ t: 'ability', a: 'designate', target, pl });
    ctx.startCooldown('endOfClass', E.cooldown);
  }

  // Joueur le plus proche du viseur (pas soi-même), parmi ceux que Hugues voit à l'écran :
  // pas besoin de viser précisément. Caché derrière un mur ou un meuble : il ne compte pas.
  closestPlayer() {
    const { ctx } = this;
    const cam = ctx.camera;
    cam.updateMatrixWorld();
    const eye = cam.getWorldPosition(new THREE.Vector3());
    const forward = cam.getWorldDirection(new THREE.Vector3());
    const point = new THREE.Vector3(), to = new THREE.Vector3(), screen = new THREE.Vector3(), hit = new THREE.Vector3();
    let best = null, bestAngle = Infinity;
    for (const [id, r] of ctx.remotes) {
      if (!r.group.visible || ctx.combat.alive.get(id) === false || this.sessions.has(id)) continue;
      for (const h of SIGHT_HEIGHTS) {
        point.copy(r.group.position).setY(r.group.position.y + h);
        to.subVectors(point, eye);
        const dist = to.length();
        if (dist > MAX_AIM || to.dot(forward) <= 0) continue;          // trop loin, ou derrière Hugues
        screen.copy(point).project(cam);
        if (Math.abs(screen.x) > 1 || Math.abs(screen.y) > 1) continue; // hors de l'écran
        const angle = forward.angleTo(to);
        if (angle >= bestAngle) continue;
        const ray = new THREE.Ray(eye, to.clone().normalize());
        if (ctx.colliders.some((c) => ray.intersectBox(c, hit) && hit.distanceTo(eye) < dist)) continue; // caché
        best = id;
        bestAngle = angle;
      }
    }
    return best;
  }

  // Surbrillance (un projecteur, du plafond jusqu'à ses pieds) sur le joueur visé, ou nulle part
  setHighlight(id) {
    const r = id ? this.ctx.remotes.get(id) : null;
    if (!r) { this.highlight?.removeFromParent(); return; }
    if (!this.highlight) this.highlight = makeHighlight();
    if (this.highlight.parent !== r.group) r.group.add(this.highlight);
    this.highlight.position.y = -r.group.position.y;
    this.highlight.userData.cone.time = now() % 1000;
  }

  // ---------------- Élève désigné ----------------
  isTied(id) { return this.sessions.get(id)?.state === 'tied'; }
  damageFactor(id) { return this.isTied(id) ? E.damageTaken : 1; } // hôte : dégâts reçus
  handsBusy() { return !!this.choosing || this.holdFire || this.isTied(this.ctx.myId); }

  // Qui fait avancer la séance d'un élève : l'élève lui-même… ou le jeu, pour le mannequin
  decides(id) {
    const { ctx } = this;
    return id === ctx.myId || (!ctx.net.connected && ctx.isAuthority());
  }

  drive(s, clicks, dt) {
    const { ctx } = this;
    if (!ctx.canAct()) { // trêve (happening) : la séance est en pause
      s.deadline += dt;
      s.tiedAt += dt;
      return;
    }
    const id = s.target;
    if (s.state === 'collect') {
      // Il passe sur une pince : elle est ramassée
      const feet = ctx.combat.positionOf(id);
      if (feet && feet.y < 1.5) {
        s.pliers.forEach((p, i) => {
          if (!p.picked && Math.hypot(feet.x - p.x, feet.z - p.z) < E.pickRadius) {
            ctx.broadcast({ t: 'ability', a: 'plierPick', target: id, i });
          }
        });
      }
      if (s.left === 0) ctx.broadcast({ t: 'ability', a: 'classOver', target: id });
      else if (now() >= s.deadline) ctx.broadcast({ t: 'ability', a: 'tied', target: id });
      return;
    }
    if (s.state === 'tied') {
      // Chaque clic fait monter la barre ; elle redescend toute seule
      s.progress = Math.max(0, s.progress + clicks / E.clicks - E.untieDecay * dt);
      if (clicks > 0 && id === ctx.myId) { ctx.ui.untieClick(); sfx.play('untie'); }
      if (s.progress >= 1 || now() - s.tiedAt >= E.maxTied) ctx.broadcast({ t: 'ability', a: 'untied', target: id });
    }
  }

  endSession(id) {
    const s = this.sessions.get(id);
    if (!s) return;
    s.dispose();
    this.sessions.delete(id);
    this.ctx.hideIcon(id, 'task');
    this.ctx.hideIcon(id, 'tied');
  }

  // ---------------- Commun ----------------
  handleMessage(msg) {
    const { ctx } = this;
    const me = msg.target === ctx.myId;
    const where = () => (me ? null : ctx.combat.positionOf(msg.target)?.clone() ?? null);
    switch (msg.a) {
      case 'designate': {
        if (!Array.isArray(msg.pl)) return;
        this.endSession(msg.target);
        this.sessions.set(msg.target, new EndOfClass(ctx.scene, msg.target, msg.pl, me));
        sfx.play('bell', where()); // sonnerie de fin de cours
        ctx.remotes.get(msg.id)?.playShot('throw'); // Hugues montre l'élève du doigt
        if (me) ctx.ui.banner('Fin de séance !', 2000);
        else ctx.showIcon(msg.target, 'task', E.collectTime + 2);
        break;
      }
      case 'plierPick': {
        const s = this.sessions.get(msg.target);
        if (s?.pick(msg.i)) sfx.play('plier', me ? null : s.pliers[msg.i].pos);
        break;
      }
      case 'classOver':
        if (!this.sessions.has(msg.target)) return;
        this.endSession(msg.target);
        sfx.play('right', where());
        if (me) ctx.ui.banner('Pinces rangées !', 1500);
        break;
      case 'tied': {
        const s = this.sessions.get(msg.target);
        if (!s || s.state === 'tied') return;
        s.tie(me ? ctx.character : null); // l'élève lui-même voit son corps et les cordes en baissant les yeux
        ctx.hideIcon(msg.target, 'task');
        if (!me) ctx.showIcon(msg.target, 'tied', E.maxTied + 2);
        sfx.play('tied', where());
        if (me) ctx.ui.banner('Ligoté à une chaise !', 1500);
        break;
      }
      case 'untied':
        if (!this.sessions.has(msg.target)) return;
        this.leaving.push(this.sessions.get(msg.target).release());
        this.endSession(msg.target);
        sfx.play('untied', where());
        if (me) { this.holdFire = true; ctx.ui.banner('Libéré !', 1200); }
        break;
    }
  }

  update(dt, input) {
    const { ctx } = this;
    const { clicks } = ctx; // clics depuis l'image précédente (sauf celui qui vient de lancer une capacité visée)
    if (this.holdFire && !input?.mouseDown) this.holdFire = false;
    if (this.choosing) this.updateChoice(clicks);

    for (const [id, s] of this.sessions) {
      // Élève parti ou éliminé : on range tout
      if ((id !== ctx.myId && !ctx.remotes.has(id)) || ctx.combat.alive.get(id) === false ||
          (id === ctx.myId && !ctx.player.alive)) { this.endSession(id); continue; }
      if (id === ctx.myId) s.update(dt, null, ctx.player);
      else s.update(dt, ctx.remotes.get(id)?.group);
      if (this.decides(id)) this.drive(s, id === ctx.myId ? clicks : 0, dt);
    }
    ctx.player.seated = this.isTied(ctx.myId);
    this.leaving = this.leaving.filter((l) => l.update(dt));
    this.updateHud();
  }

  // Consigne en haut de l'écran et barre « ligoté » du joueur local
  updateHud() {
    const { ctx } = this;
    let task = null, urgent = false, team = null;
    if (this.choosing) {
      // Pas de compte à rebours : Hugues prend son temps (E pour annuler)
      task = `${this.hovered ? `Clique pour désigner ${nameOf(this.hovered)}` : 'Tourne-toi vers un élève'}, E pour annuler`;
    }
    const s = this.sessions.get(ctx.myId);
    if (s?.state === 'collect') {
      const n = s.pliers.length, left = Math.max(0, Math.ceil(s.deadline - now()));
      const what = s.colors.word ? `les pinces ${s.colors.word}` : 'les pinces';
      task = `Ramasse ${what} : ${n - s.left} sur ${n}, encore ${left} s`;
      urgent = left <= 3;
      team = s.colors.team; // consigne à la couleur de ses pinces
    }
    ctx.ui.setTask(task ?? ctx.aiming.hint, urgent, team);
    ctx.ui.setUntie(s?.state === 'tied' ? { progress: s.progress, left: E.maxTied - (now() - s.tiedAt) } : null);
  }

  reset() {
    this.cancelChoice('');
    this.holdFire = false;
    for (const id of [...this.sessions.keys()]) this.endSession(id);
    for (const l of this.leaving) l.dispose();
    this.leaving = [];
    this.ctx.player.seated = false;
    this.updateHud();
  }
}

// ---------------- Où poser les pinces ----------------
// Autour de l'élève (entre 3 et 7 m), bien réparties, dans la salle et pas dans un meuble
function placePliers(feet, colliders) {
  const { width: W, length: L } = room; // la salle en cours
  const free = (x, z, taken) => {
    if (Math.abs(x) > W / 2 - 0.7 || Math.abs(z) > L / 2 - 0.7) return false;
    const box = new THREE.Box3(new THREE.Vector3(x - 0.4, 0, z - 0.4), new THREE.Vector3(x + 0.4, 0.6, z + 0.4));
    if (colliders.some((c) => c.intersectsBox(box))) return false;
    return taken.every(([px, pz]) => Math.hypot(px - x, pz - z) > 1.8);
  };
  const spots = [];
  const base = Math.random() * Math.PI * 2;
  for (let i = 0; i < E.pliers; i++) {
    let spot = null;
    for (let tries = 0; tries < 60 && !spot; tries++) {
      // D'abord dans « sa » direction (3 directions bien séparées), puis n'importe où autour
      const spread = tries < 20 ? 0.9 : Math.PI * 2;
      const a = base + (i * 2 * Math.PI) / E.pliers + (Math.random() - 0.5) * spread;
      const d = E.minDistance + Math.random() * (E.maxDistance - E.minDistance);
      const x = feet.x + Math.cos(a) * d, z = feet.z + Math.sin(a) * d;
      if (free(x, z, spots)) spot = [+x.toFixed(2), +z.toFixed(2)];
    }
    // Vraiment pas de place autour : n'importe où dans la salle
    for (let tries = 0; tries < 100 && !spot; tries++) {
      const x = (Math.random() - 0.5) * (W - 2), z = (Math.random() - 0.5) * (L - 2);
      if (free(x, z, spots)) spot = [+x.toFixed(2), +z.toFixed(2)];
    }
    spots.push(spot ?? [+feet.x.toFixed(2), +feet.z.toFixed(2)]);
  }
  return spots;
}

// ---------------- Une séance en cours (chez tous les joueurs) ----------------
class EndOfClass {
  constructor(scene, target, spots, mine) {
    this.scene = scene;
    this.target = target;
    this.state = 'collect';       // 'collect' (ramasser les pinces) puis peut-être 'tied' (ligoté)
    this.deadline = now() + E.collectTime;
    this.colors = plierColors(target); // couleur de son équipe
    this.pliers = spots.map(([x, z]) => new FloorPliers(scene, x, z, mine, this.colors.color));
    this.left = this.pliers.length;
    this.chair = null;
    this.body = null;             // son propre corps, chez l'élève ligoté
    this.progress = 0;            // ligoté : 0 → 1 pour se détacher (chez l'élève seulement)
    this.tiedAt = 0;
    this.feet = new THREE.Vector3();
  }

  pick(i) {
    const p = this.pliers[i];
    if (!p || p.picked || this.state !== 'collect') return false;
    p.pick();
    this.left--;
    return true;
  }

  // character : le personnage de l'élève si c'est le joueur local (il voit son corps), sinon null
  tie(character) {
    this.state = 'tied';
    this.tiedAt = now();
    this.progress = 0;
    for (const p of this.pliers) p.dispose();
    this.pliers = [];
    this.chair = new Chair(this.scene);
    if (character) {
      this.body = new SelfBody(this.scene, character);
      this.chair.own = true;
    }
  }

  // group : avatar de l'élève · player : l'élève est le joueur local
  update(dt, group, player = null) {
    if (group) this.feet.copy(group.position);
    else if (player) this.feet.copy(player.position);
    for (const p of this.pliers) p.update(dt, this.feet);
    if (!this.chair) return;
    const yaw = player ? player.yaw : group?.rotation.y ?? 0, back = player ? 0.15 : 0; // on se voit les genoux et les pieds
    this.chair.group.visible = player ? true : !!group?.visible;
    this.chair.group.position.copy(this.feet).add(new THREE.Vector3(Math.sin(yaw) * back, 0, Math.cos(yaw) * back));
    this.chair.group.rotation.y = yaw;
    this.chair.update(dt, this.progress);
    this.body?.update(dt, player, back);
  }

  // Détaché : la corde tombe et la chaise reste là un instant
  release() {
    const chair = this.chair;
    this.chair = null;
    chair.release();
    return chair;
  }

  dispose() {
    for (const p of this.pliers) p.dispose();
    this.chair?.dispose();
    this.body?.dispose();
  }
}

// ---------------- Une pince posée par terre ----------------
// Pince brucelles en inox (public/models/capacites.glb), avec une gaine de la couleur de l'équipe de l'élève
// sur chaque branche ; sinon, deux branches toutes simples.
let sleeves = null;
function makePliers(color) {
  const root = new THREE.Group();
  const sleeve = new THREE.MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: 0.35 });
  const real = prop('Pince');
  if (!real) {
    const metal = new THREE.MeshStandardMaterial({ color: 0xd5d8dd, metalness: 0.5, roughness: 0.3, flatShading: true });
    for (const s of [1, -1]) {
      const branch = new THREE.Group();
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.018, PLIER_LENGTH).translate(0, 0, -PLIER_LENGTH / 2), metal);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, PLIER_LENGTH * 0.55).translate(0, 0, -PLIER_LENGTH * 0.3), sleeve);
      branch.add(blade, handle);
      branch.rotation.y = s * 0.07;
      root.add(branch);
    }
    return root;
  }
  const L = 0.14; // longueur de la vraie pince ; les gaines suivent la courbe des branches
  sleeves ??= [1, -1].map((s) => {
    const curve = new THREE.CatmullRomCurve3([0.1, 0.2, 0.3, 0.42, 0.54].map((t) => {
      const x = THREE.MathUtils.lerp(t < 0.45 ? 0.0008 : 0.0062, t < 0.45 ? 0.0062 : 0.001, t < 0.45 ? (t - 0.05) / 0.4 : (t - 0.45) / 0.55);
      return new THREE.Vector3(s * (x + 0.0012 * Math.sin((Math.PI * (t - 0.05)) / 0.95)), 0, -t * L);
    }));
    const g = new THREE.TubeGeometry(curve, 24, 0.00175, 10).scale(1, 3.5, 1);
    g.userData.shared = true;
    return g;
  });
  for (const g of sleeves) real.add(new THREE.Mesh(g, sleeve));
  real.scale.setScalar(PLIER_LENGTH / L);
  real.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  root.add(real);
  return root;
}

// Au sol : un anneau fin (là où on la ramasse) et une lueur au milieu. Au-dessus : un rai de lumière qui se perd
const RING = `float r = length(vUv * 2.0 - 1.0);
  float beat = 0.8 + 0.2 * sin(uTime * 5.0);
  return exp(-abs(r - 0.95) * 70.0) * 0.95 * beat + exp(-abs(r - 0.95) * 16.0) * 0.22 + exp(-r * r * 9.0) * 0.5 + (1.0 - smoothstep(0.0, 0.95, r)) * 0.08;`;

class FloorPliers {
  // xray : visibles à travers les murs (pour l'élève qui doit les trouver)
  // color : couleur de l'équipe de l'élève
  constructor(scene, x, z, xray, color) {
    Object.assign(this, { scene, x, z, color, time: 0, picked: false, gone: 0, bounces: 0 });
    this.pos = new THREE.Vector3(x, 0.15, z);
    this.height = 1.1 + Math.random() * 0.5; // elle tombe, rebondit et s'immobilise
    this.speed = 0;
    this.spin = (Math.random() - 0.5) * 9;
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    this.dress();
    this.item.rotation.y = Math.random() * 6.28;
    this.ring = new Glow(flat(E.pickRadius / 0.95), color, RING, { cover: 0.55, through: xray ? 0.75 : 0 });
    this.ring.position.y = 0.012;
    this.shaft = new Glow(upright(0.62, 2.7), color, SHAFT, { cover: 0.62, through: xray ? 0.9 : 0, order: 8 });
    this.group.add(this.ring, this.shaft);
    scene.add(this.group);
  }

  dress() {
    if (this.item) { this.item.removeFromParent(); disposeTree(this.item); }
    const turn = this.item?.rotation.y ?? 0;
    this.real = hasProp('Pince');
    this.item = makePliers(this.color);
    this.item.rotation.y = turn;
    this.group.add(this.item);
  }

  // feet : l'élève (une pince ramassée lui saute dans la main)
  update(dt, feet) {
    this.time += dt;
    if (!this.real && hasProp('Pince')) this.dress();
    const { item } = this;
    if (this.picked) {
      this.gone += dt / 0.24;
      const k = Math.min(1, this.gone), hand = feet.clone().sub(this.group.position).setY(feet.y + 1.05);
      item.position.lerpVectors(this.from, hand, k * k);
      item.rotation.x += dt * 9;
      item.scale.setScalar(1 - 0.75 * k * k);
      item.visible = k < 1;
      this.ring.fade = this.shaft.fade = 1 - k;
      this.group.visible = k < 1;
      return;
    }
    if (this.bounces < 3) {
      this.speed -= 9.8 * dt;
      this.height += this.speed * dt;
      item.rotation.y += this.spin * dt;
      item.rotation.x = Math.min(1, this.height * 1.2) * 0.9 * (this.bounces ? 0.4 : 1);
      if (this.height <= 0.018) {
        this.height = 0.018;
        this.speed *= -0.32;
        this.spin *= 0.45;
        sfx.play('plierFall', this.pos, { strength: [1, 0.5, 0.25][this.bounces] });
        if (this.bounces === 0) effects.sparks(this.pos.clone().setY(0.03), { count: 3, speed: 1.6, life: 0.2, size: 0.0025 });
        if (++this.bounces === 3) item.rotation.x = 0;
      }
      item.position.y = this.height + Math.abs(Math.sin(item.rotation.x)) * PLIER_LENGTH * 0.5;
    }
    this.ring.time = this.shaft.time = this.time;
    this.ring.fade = this.shaft.fade = Math.min(1, this.time * 2.5);
    faceCamera(this.shaft, effects.camera);
  }

  pick() {
    this.picked = true;
    this.from = this.item.position.clone();
    effects.sparks(this.pos, { count: 7, speed: 2.4, life: 0.3, size: 0.003, color: this.color });
  }

  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}

// ---------------- Projecteur sur le joueur visé par Hugues ----------------
function makeHighlight() {
  const g = new THREE.Group();
  // Rai de lumière : clair au milieu, doux sur les bords, plus dense près du plafond ; un peu de poussière y danse
  const cone = new Glow(new THREE.CylinderGeometry(0.16, 0.78, CEILING, 40, 1, true).translate(0, CEILING / 2, 0), WARM, `
    float facing = abs(dot(normalize(vSide), normalize(vEye)));
    float dust = 0.85 + 0.15 * sin(vUv.y * 23.0 + uTime * 1.3 + sin(vUv.x * 25.0 + uTime));
    return pow(facing, 1.7) * mix(0.1, 0.62, pow(vUv.y, 1.5)) * smoothstep(0.0, 0.08, vUv.y) * dust;`, { cover: 0.25, order: 8 });
  const pool = new Glow(flat(1.1), WARM, `
    float r = length(vUv * 2.0 - 1.0);
    return (1.0 - smoothstep(0.5, 0.86, r)) * 0.55 + exp(-abs(r - 0.76) * 45.0) * 0.6;`, { cover: 0.3 });
  pool.position.y = 0.014;
  g.add(cone, pool);
  g.userData.cone = cone;
  return g;
}

// ---------------- Chaise et cordes d'un élève ligoté ----------------
// Il est assis dessus et regarde vers -z ; la chaise et la corde l'enlacent (voir avatarPosture.js)
class Chair {
  constructor(scene) {
    this.scene = scene;
    this.time = 0;
    this.left = Infinity; // secondes avant de disparaître, une fois l'élève détaché
    this.own = false;     // l'élève est le joueur local : corde ajustée au corps qu'il se voit (fx/selfBody.js)
    this.group = new THREE.Group();
    this.seat = prop('Chaise') ?? simpleChair();
    this.rope = prop('Corde') ?? simpleRope();
    this.group.add(this.seat, this.rope);
    this.update(0, 0);
    scene.add(this.group);
  }

  update(dt, progress = 0) {
    this.time += dt;
    const { seat, rope } = this, t = this.time;
    if (this.left < Infinity) { // détaché : la corde glisse et tombe, la chaise s'efface dans un nuage
      this.left -= dt;
      const k = Math.min(1, (0.9 - this.left) / 0.35);
      rope.position.y = -0.86 * k * k * 0.98;
      rope.scale.set(1.04 + 0.4 * k, 0.92 * (1 - 0.86 * k), 0.97 + 0.35 * k);
      if (this.left > 0) return true;
      effects.cloud(this.group.position.clone().setY(this.group.position.y + 0.45), 0.55);
      this.dispose();
      return false;
    }
    // La chaise arrive par-derrière, puis la corde se serre d'un coup
    const slide = Math.max(0, 1 - t / 0.16), tight = 1 - Math.min(1, Math.max(0, t - 0.1) / 0.2);
    const pull = Math.sin(t * 15) * 0.012 * Math.max(0, Math.sin(t * 2.3)), slack = 1 + 0.9 * tight * tight + 0.1 * progress;
    seat.position.z = slide * 0.7 - 0.02;
    seat.scale.set(1, 0.9, 1);
    rope.visible = t > 0.1;
    rope.position.set(pull, (this.own ? 0.03 : -0.02) - 0.05 * progress, -0.02);
    rope.rotation.set(0, pull * 2, pull * 1.5);
    rope.scale.set((this.own ? 0.985 : 1.04) * slack, this.own ? 0.8 : 0.92, 0.97 * slack);
    return true;
  }

  release() { this.left = 0.9; }

  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group);
  }
}

function simpleChair() {
  const g = new THREE.Group(), wood = mat(0x8a5a2b);
  const box = (w, h, d, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  box(0.42, 0.05, 0.42, 0, 0.46, 0.17);                                               // assise
  for (const x of [-0.18, 0.18]) for (const z of [-0.02, 0.36]) box(0.045, 0.46, 0.045, x, 0.23, z); // pieds
  for (const x of [-0.18, 0.18]) box(0.045, 0.5, 0.045, x, 0.7, 0.4);                 // montants du dossier
  box(0.42, 0.18, 0.035, 0, 0.86, 0.4);                                               // dossier
  return g;
}

function simpleRope() {
  const g = new THREE.Group(), rope = mat(0xc9a46a);
  for (const y of [0.92, 1.2]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.025, 5, 20), rope);
    r.rotation.x = Math.PI / 2;
    r.scale.set(1, 1.2, 1); // ovale : tient aussi le dossier
    r.position.set(0, y, 0.12);
    g.add(r);
  }
  return g;
}
