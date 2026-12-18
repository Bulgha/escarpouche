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
// Le Générateur (capacité A de Hugues) est dans abilities.js.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { room } from '../map.js';
import { sfx } from '../audio.js';
import { particles } from '../effects.js';
import { getModel } from '../models.js';
import { TEAM_INFO, teamOf } from '../teams.js';
import { nameOf } from '../names.js';
import { now, mat, disposeTree } from './common.js';

const E = CONFIG.characters.hugues.endOfClass;
const MAX_AIM = 60;        // portée de la visée pour désigner (m) : toute la salle
const SIGHT_HEIGHTS = [0.3, 0.95, 1.6]; // pieds, corps, tête : un joueur à moitié caché compte s'il en montre un
const PLIER_LENGTH = 0.45; // pinces bien plus grandes que des vraies, pour les voir par terre
const GLOW = 0xffd23f;     // surbrillance du joueur visé par Hugues

// Couleur des pinces d'un élève : celle de son équipe (jaune s'il n'a pas d'équipe)
const PLIER_WORDS = { A: 'bleues', B: 'rouges' };
function plierColors(id) {
  const team = teamOf(id), info = TEAM_INFO[team];
  return info ? { color: info.color, css: info.css, word: PLIER_WORDS[team] } : { color: GLOW, css: '#ffd23f', word: '' };
}

export class HuguesAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.choosing = false;     // le joueur local (Hugues) cherche un élève à désigner (sans limite de temps)
    this.hovered = null;       // id du joueur visé pendant ce choix
    this.highlight = null;     // surbrillance posée sur le joueur visé
    this.holdFire = false;     // clic (désignation, détachement) encore enfoncé : on ne tire pas
    this.sessions = new Map(); // id de l'élève désigné → EndOfClass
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
    if (text) this.ctx.ui.banner(text, 1500);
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

  // Surbrillance (halo jaune + anneau au sol) sur le joueur visé, ou nulle part
  setHighlight(id) {
    const r = id ? this.ctx.remotes.get(id) : null;
    if (!r) { this.highlight?.removeFromParent(); return; }
    if (!this.highlight) this.highlight = makeHighlight();
    if (this.highlight.parent !== r.group) r.group.add(this.highlight);
    const k = 0.5 + 0.5 * Math.sin(now() * 8);
    this.highlight.children[0].material.opacity = 0.3 + 0.2 * k;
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
    if (!ctx.canAct()) return;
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
        if (me) ctx.ui.banner('FIN DE SÉANCE !', 2000);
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
        s.tie(!me); // la chaise est dessinée chez les autres (pas devant ses propres yeux)
        ctx.hideIcon(msg.target, 'task');
        if (!me) ctx.showIcon(msg.target, 'tied', E.maxTied + 2);
        sfx.play('tied', where());
        if (me) ctx.ui.banner('Ligoté à une chaise !', 1500);
        break;
      }
      case 'untied':
        if (!this.sessions.has(msg.target)) return;
        this.endSession(msg.target);
        sfx.play('untied', where());
        if (me) { this.holdFire = true; ctx.ui.banner('Libéré !', 1200); }
        break;
    }
  }

  update(dt, input) {
    const { ctx } = this;
    const clicks = input?.consumeClicks?.() ?? 0; // clics depuis l'image précédente
    if (this.holdFire && !input?.mouseDown) this.holdFire = false;
    if (this.choosing) this.updateChoice(clicks);

    for (const [id, s] of this.sessions) {
      // Élève parti ou éliminé : on range tout
      if ((id !== ctx.myId && !ctx.remotes.has(id)) || ctx.combat.alive.get(id) === false ||
          (id === ctx.myId && !ctx.player.alive)) { this.endSession(id); continue; }
      s.update(dt, ctx.remotes.get(id)?.group);
      if (this.decides(id)) this.drive(s, id === ctx.myId ? clicks : 0, dt);
    }
    this.updateHud();
  }

  // Consigne en haut de l'écran et barre « ligoté » du joueur local
  updateHud() {
    const { ctx } = this;
    let task = null, urgent = false, color = null;
    if (this.choosing) {
      // Pas de compte à rebours : Hugues prend son temps (E pour annuler)
      task = `FIN DE SÉANCE · ${this.hovered ? `Clique pour désigner ${nameOf(this.hovered)}` : 'Tourne-toi vers un élève'} · E : annuler`;
    }
    const s = this.sessions.get(ctx.myId);
    if (s?.state === 'collect') {
      const n = s.pliers.length, left = Math.max(0, Math.ceil(s.deadline - now()));
      const what = s.colors.word ? `les pinces ${s.colors.word}` : 'les pinces';
      task = `FIN DE SÉANCE ! Ramasse ${what} : ${n - s.left} / ${n} · ${left} s`;
      urgent = left <= 3;
      color = s.colors.css; // consigne à la couleur de ses pinces
    }
    ctx.ui.setTask(task, urgent, color);
    ctx.ui.setUntie(s?.state === 'tied' ? { progress: s.progress, left: E.maxTied - (now() - s.tiedAt) } : null);
  }

  reset() {
    this.cancelChoice('');
    this.holdFire = false;
    for (const id of [...this.sessions.keys()]) this.endSession(id);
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
    this.progress = 0;            // ligoté : 0 → 1 pour se détacher (chez l'élève seulement)
    this.tiedAt = 0;
    this.time = 0;
  }

  pick(i) {
    const p = this.pliers[i];
    if (!p || p.picked || this.state !== 'collect') return false;
    p.pick();
    this.left--;
    return true;
  }

  tie(showChair) {
    this.state = 'tied';
    this.tiedAt = now();
    this.progress = 0;
    for (const p of this.pliers) p.dispose();
    this.pliers = [];
    if (showChair) {
      this.chair = makeChair();
      this.scene.add(this.chair);
    }
  }

  // group : avatar de l'élève (la chaise le suit)
  update(dt, group) {
    this.time += dt;
    if (this.state === 'collect') for (const p of this.pliers) p.update(this.time);
    if (this.chair) {
      this.chair.visible = !!group?.visible;
      if (group) {
        this.chair.position.copy(group.position);
        this.chair.rotation.y = group.rotation.y;
      }
    }
  }

  dispose() {
    for (const p of this.pliers) p.dispose();
    if (this.chair) { this.scene.remove(this.chair); disposeTree(this.chair); }
  }
}

// ---------------- Une pince posée par terre, en surbrillance ----------------
// Modèle public/models/pince.glb s'il existe, sinon une pince brucelles toute simple
// (deux branches fines reliées à l'arrière, ouvertes à l'avant, poignées de couleur).
// Elle brille à la couleur de l'équipe de l'élève (`color`).
// Renvoie { root, glowing : matières qui clignotent, own : matières à jeter avec elle (modèle .glb) }.
function makePliers(color) {
  const model = getModel('pince', PLIER_LENGTH);
  if (model) {
    // Le modèle partage ses formes et ses matières avec les autres pinces : on copie
    // ses matières pour les teinter de la couleur de l'équipe sans toucher aux autres.
    const own = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      const mats = [].concat(o.material).map((m) => {
        const c = m.clone();
        if (c.emissive) c.emissive.setHex(color);
        own.push(c);
        return c;
      });
      o.material = Array.isArray(o.material) ? mats : mats[0];
    });
    model.userData.shared = true;
    return { root: model, glowing: own.filter((m) => m.emissive), own };
  }
  const metal = new THREE.MeshStandardMaterial({
    color: 0xd5d8dd, metalness: 0.5, roughness: 0.3, flatShading: true, emissive: color, emissiveIntensity: 0.4,
  });
  const grip = new THREE.MeshStandardMaterial({
    color, roughness: 0.55, flatShading: true, emissive: color, emissiveIntensity: 0.4,
  });
  const g = new THREE.Group();
  for (const s of [1, -1]) {
    const pivot = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.018, PLIER_LENGTH), metal);
    blade.position.z = -PLIER_LENGTH / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 4).rotateX(-Math.PI / 2), metal);
    tip.position.z = -PLIER_LENGTH - 0.03;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, PLIER_LENGTH * 0.55), grip);
    handle.position.z = -PLIER_LENGTH * 0.3;
    pivot.add(blade, tip, handle);
    pivot.rotation.y = s * 0.07;
    g.add(pivot);
  }
  const joint = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.025, 0.05), metal);
  g.add(joint);
  g.position.z = PLIER_LENGTH / 2; // centrée
  const root = new THREE.Group();
  root.add(g);
  return { root, glowing: [metal, grip], own: [] };
}

class FloorPliers {
  // xray : visibles à travers les murs (pour l'élève qui doit les trouver)
  // color : couleur de l'équipe de l'élève
  constructor(scene, x, z, xray, color) {
    this.scene = scene;
    this.x = x;
    this.z = z;
    this.color = color;
    this.pos = new THREE.Vector3(x, 0.15, z);
    this.picked = false;
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    const { root, glowing, own } = makePliers(color);
    this.item = root;
    this.glowing = glowing;
    this.own = own;
    const glow = (opacity) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, depthTest: !xray, side: THREE.DoubleSide,
    });
    // Anneau au sol (zone où on la ramasse) et colonne de lumière, visibles de loin
    this.ring = new THREE.Mesh(new THREE.RingGeometry(E.pickRadius - 0.1, E.pickRadius, 32).rotateX(-Math.PI / 2), glow(0.8));
    this.ring.position.y = 0.03;
    // (mélange normal et non « lumineux » : sur les murs clairs, le bleu et le rouge resteraient pâles)
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 8, 1, true), glow(0.45));
    this.beam.position.y = 1.3;
    if (xray) this.ring.renderOrder = this.beam.renderOrder = 15;
    this.group.add(this.item, this.ring, this.beam);
    scene.add(this.group);
  }

  update(t) {
    if (this.picked) return;
    // Elle flotte et tourne doucement au-dessus du sol, en clignotant
    this.item.rotation.y = t * 1.6;
    this.item.position.y = 0.12 + Math.sin(t * 4) * 0.04;
    const k = 0.5 + 0.5 * Math.sin(t * 6);
    this.ring.material.opacity = 0.45 + 0.45 * k;
    this.beam.material.opacity = 0.3 + 0.3 * k;
    for (const m of this.glowing) m.emissiveIntensity = 0.25 + 0.6 * k;
  }

  pick() {
    this.picked = true;
    this.group.visible = false;
    particles.burst(this.pos, { color: 0xd5d8dd, count: 10, speed: 3, size: 0.05, life: 0.5, up: 2 });
    particles.burst(this.pos, { color: this.color, count: 10, speed: 2.5, size: 0.05, life: 0.5, up: 2 });
  }

  dispose() {
    this.scene.remove(this.group);
    if (this.item.userData.shared) {
      // modèle .glb : ses formes sont partagées (gardées), seules ses matières copiées sont jetées
      this.group.remove(this.item);
      for (const m of this.own) m.dispose();
    }
    disposeTree(this.group);
  }
}

// ---------------- Surbrillance du joueur visé par Hugues ----------------
function makeHighlight() {
  const g = new THREE.Group();
  // Coque un peu plus grande que le joueur, vue de l'intérieur : un halo jaune autour de lui
  const halo = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 0.9, 4, 12),
    new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.4, side: THREE.BackSide, depthWrite: false }));
  halo.position.y = 1.0;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.78, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  ring.position.y = 0.03;
  g.add(halo, ring);
  return g;
}

// ---------------- Chaise (avec les cordes) derrière un élève ligoté ----------------
function makeChair() {
  const g = new THREE.Group();
  const wood = mat(0x8a5a2b);
  const box = (w, h, d, x, y, z, m = wood) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  // L'élève regarde vers -z : la chaise est derrière lui
  box(0.5, 0.06, 0.5, 0, 0.47, 0.2);               // assise
  for (const x of [-0.21, 0.21]) {
    for (const z of [-0.01, 0.41]) box(0.05, 0.47, 0.05, x, 0.235, z); // pieds
  }
  box(0.05, 0.62, 0.05, -0.21, 0.81, 0.43);        // montants du dossier
  box(0.05, 0.62, 0.05, 0.21, 0.81, 0.43);
  box(0.5, 0.2, 0.04, 0, 1.0, 0.43);               // dossier
  // Cordes enroulées autour de l'élève et du dossier
  const rope = mat(0xc9a46a);
  for (const y of [0.95, 1.25]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.03, 5, 20), rope);
    r.rotation.x = Math.PI / 2;
    r.scale.set(1, 1.35, 1); // ovale : tient aussi le dossier
    r.position.set(0, y, 0.12);
    g.add(r);
  }
  return g;
}
