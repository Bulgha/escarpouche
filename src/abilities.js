// Capacités des personnages (A = capacité 1, E = capacité 2).
//
// Chaque personnage a 2 capacités, décrites dans ABILITIES ci-dessous.
// - Le joueur qui utilise une capacité la crée chez lui et prévient les autres ("ability").
// - Les dégâts des capacités sont décidés par l'hôte, comme pour les armes.
// - Tout ce qui est posé (générateur…) disparaît entre deux manches (reset).
// - Arthur et le Générateur de Hugues sont dans ce fichier ; Fin de séance (Hugues), Gaspouille,
//   Julien, Mael, Victor et Gilles Roux ont chacun leur fichier dans le dossier abilities/.
//
// Message : ability { a, o:[x,y,z], yaw }   a = nom de la capacité
//
// Ce fichier tient aussi l'état du joueur local imposé par les capacités :
// figé (Tiers temps), endormi (GHB), bourré (Jägerbomb), arme qui tremble (Tremblement),
// ligoté à une chaise (Fin de séance), vision floue ou aplatie, tiré par une écharpe,
// pancarte levée, pipi en cours…

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { getModel } from './models.js';
import { sfx } from './audio.js';
import { particles } from './effects.js';
import { sameTeam } from './teams.js';
import { HuguesAbilities } from './abilities/hugues.js';
import { GaspouilleAbilities } from './abilities/gaspouille.js';
import { JulienAbilities } from './abilities/julien.js';
import { MaelAbilities } from './abilities/mael.js';
import { VictorAbilities } from './abilities/victor.js';
import { GillesAbilities } from './abilities/gilles.js';
import { now, textSprite } from './abilities/common.js';

const H = CONFIG.characters.hugues;
const A = CONFIG.characters.arthur;
const G = CONFIG.characters.gaspouille;
const J = CONFIG.characters.julien;
const M = CONFIG.characters.mael;
const V = CONFIG.characters.victor;
const GR = CONFIG.characters.gilles;
const KID = G.kid;

// Petits panneaux au-dessus des autres joueurs (stops : le mannequin d'entraînement s'arrête)
const ICONS = {
  sleep: { text: 'Zzz', color: '#9fc2ff', y: 2.55, bob: true, stops: true }, // endormi (GHB)
  frozen: { text: '⏳', color: '#ffd23f', y: 2.3, stops: true },             // figé (Tiers temps)
  question: { text: '❓', color: '#ffd23f', y: 2.3 },                        // répond à la question de Victor
  right: { text: '✅', color: '#2fbf71', y: 2.3 },                           // bonne réponse
  wrong: { text: '❌', color: '#ff5b5b', y: 2.3 },                           // mauvaise réponse : vue aplatie
  drunk: { text: '🥴', color: '#ff8ce8', y: 2.3 },                           // bourré (Jägerbomb)
  tremor: { text: '📳', color: '#ffd23f', y: 2.3 },                          // arme qui tremble (Tremblement)
  boost: { text: '×2', color: '#ff7a3d', y: 2.3 },                           // dégâts doublés (Auto-tremblement)
  task: { text: '🔧', color: '#ffd23f', y: 2.3 },                            // doit ramasser les pinces (Fin de séance)
  tied: { text: '⛓️', color: '#d9dde3', y: 2.35, stops: true },              // ligoté à une chaise
};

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
      id: 'endOfClass', name: 'Fin de séance',
      cooldown: H.endOfClass.cooldown,       // démarre une fois l'élève désigné
      use: (ctx) => ctx.hugues.endOfClass(),
      state: (ctx) => ctx.hugues.hudState(), // « vise un élève » pendant le choix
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
      id: 'ghb', name: 'GHB',
      cooldown: G.ghb.cooldown,
      use: (ctx) => ctx.gaspouille.placeGlass(),
    },
    {
      id: 'kid', name: 'Enfant',
      cooldown: G.kid.cooldown,
      use: (ctx) => ctx.gaspouille.spawnKid(),
    },
  ],
  julien: [
    {
      id: 'pee', name: 'Pipi chaud',
      cooldown: J.pee.cooldown,
      use: (ctx) => ctx.julien.startPee(),
      state: (ctx) => ctx.julien.hudPee(),   // « en cours · 4 s » pendant le pipi
    },
    {
      id: 'jagerbomb', name: 'Jägerbomb',
      cooldown: J.jagerbomb.cooldown,
      use: (ctx) => ctx.julien.jagerbomb(),
    },
  ],
  mael: [
    {
      id: 'sign', name: 'Manifestation',
      cooldown: M.sign.cooldown,             // compté une fois la pancarte baissée
      use: (ctx) => ctx.mael.toggleSign(),
      state: (ctx) => ctx.mael.hudSign(),    // « levée · 6 s »
    },
    {
      id: 'tiersTemps', name: 'Tiers temps',
      cooldown: M.tiersTemps.cooldown,
      use: (ctx) => ctx.mael.tiersTemps(),
    },
  ],
  victor: [
    {
      id: 'question', name: 'Question de merde',
      cooldown: V.question.cooldown,
      use: (ctx) => ctx.victor.askQuestion(),
    },
    {
      id: 'scarf', name: 'Coup d\'écharpe',
      cooldown: V.scarf.cooldown,
      use: (ctx) => ctx.victor.throwScarf(),
    },
  ],
  gilles: [
    {
      id: 'tremor', name: 'Tremblement',
      cooldown: GR.tremor.cooldown,
      use: (ctx) => ctx.gilles.tremor(),
    },
    {
      id: 'selfTremor', name: 'Auto-tremblement',
      cooldown: GR.selfTremor.cooldown,
      use: (ctx) => ctx.gilles.selfTremor(),
      state: (ctx) => ctx.gilles.hudSelfTremor(), // « ×2 · 3 s » pendant l'effet
    },
  ],
};

export class Abilities {
  constructor({ scene, colliders, net, player, camera, remotes, combat, ui, isAuthority, canAct }) {
    Object.assign(this, { scene, colliders, net, player, camera, remotes, combat, ui, isAuthority, canAct });
    this.effects = [];          // effets temporaires : frappes aériennes, murs de cheveux…
    this.character = 'hugues';
    this.cooldowns = [0, 0];
    this.wasDown = [false, false];
    this.generators = new Map(); // id du propriétaire → Generator
    // État du joueur local (heures de fin, en secondes) :
    this.frozenUntil = 0;  // Tiers temps d'un Mael adverse : ni bouger, ni tirer
    this.asleepUntil = 0;  // GHB de Gaspouille : endormi
    this.blurUntil = 0;    // son propre Tiers temps : vision floue
    this.drunkUntil = 0;   // Jägerbomb de Julien : écran qui clignote, souris inversée
    this.shakeUntil = 0;   // Tremblement de Gilles : arme qui tremble, tirs de travers
    this.icons = new Map(); // « ⏳ », « Zzz », « ❓ »… au-dessus des autres joueurs : clé → { id, kind, sprite, until }
    // Capacités qui ont leur propre fichier
    this.hugues = new HuguesAbilities(this);
    this.gaspouille = new GaspouilleAbilities(this);
    this.julien = new JulienAbilities(this);
    this.mael = new MaelAbilities(this);
    this.victor = new VictorAbilities(this);
    this.gilles = new GillesAbilities(this);
    this.modules = [this.hugues, this.gaspouille, this.julien, this.mael, this.victor, this.gilles];
  }

  get myId() { return this.net.myId; }
  get defs() { return ABILITIES[this.character]; }

  setCharacter(c) {
    if (ABILITIES[c]) this.character = c;
  }

  update(dt, input) {
    const active = input.locked && this.player.alive && this.canAct() && this.canMove();
    ['ability1', 'ability2'].forEach((key, i) => {
      this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
      const down = active && input.isDown(key);
      if (down && !this.wasDown[i]) this.tryUse(i);
      this.wasDown[i] = down;
    });

    for (const g of this.generators.values()) {
      g.update(dt);
      if (this.isAuthority()) g.damageTick(dt, this.combat, this);
    }
    // Effets temporaires : ils disparaissent d'eux-mêmes quand update renvoie false
    this.effects = this.effects.filter((e) => {
      const alive = e.update(dt, this.isAuthority() ? this.combat : null, this);
      if (!alive) e.dispose();
      return alive;
    });
    for (const m of this.modules) m.update(dt, input);
    this.updateIcons();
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

  // Relance la recharge d'une capacité du joueur local (ex. quand Mael baisse sa pancarte)
  startCooldown(abilityId, seconds) {
    const i = this.defs.findIndex((d) => d.id === abilityId);
    if (i >= 0) this.cooldowns[i] = seconds;
  }

  // ---------- État du joueur local ----------
  // Ne peut pas bouger : figé, endormi, ligoté à une chaise, ou tiré par l'écharpe de Victor
  canMove() {
    const t = now();
    return t >= this.frozenUntil && t >= this.asleepUntil && !this.victor.beingPulled() && !this.hugues.isTied(this.myId);
  }
  canLook() { return now() >= this.asleepUntil; }                 // endormi : plus rien
  canShoot() { return this.canMove() && !this.handsBusy(); }
  // Mains prises → pas de tir, arme rangée : pancarte levée (Mael), pipi en cours (Julien),
  // Hugues qui désigne un élève, ou ligoté à une chaise
  handsBusy() { return this.mael.signUp(this.myId) || this.julien.isPeeing(this.myId) || this.hugues.handsBusy(); }
  speedFactor() { return this.mael.signUp(this.myId) ? M.sign.speedFactor : 1; }
  isInvincible(id) { return this.mael.signUp(id); }                // utilisé par l'hôte (combat.js)
  get frozen() { return now() < this.frozenUntil; }
  get asleep() { return now() < this.asleepUntil; }
  get blurred() { return now() < this.blurUntil; }
  get flattened() { return this.victor.flattened(); } // vue aplatie (Question de merde de Victor)
  get drunk() { return now() < this.drunkUntil; }
  get shaking() { return now() < this.shakeUntil; }

  // Coup d'écharpe : si le joueur local est attrapé, il file vers Victor (appelé avant son déplacement)
  applyPull(dt) { this.victor.updatePull(dt); }

  // Capacité qui touche d'un coup tous les adversaires vivants de `caster` :
  // le joueur local subit l'effet (onMe), les autres ont un petit panneau au-dessus de la tête
  hitAllEnemies(caster, iconKind, seconds, onMe) {
    for (const id of this.combat.allPlayerIds()) {
      if (sameTeam(id, caster) || this.combat.alive.get(id) === false) continue;
      if (id === this.myId) onMe();
      else this.showIcon(id, iconKind, seconds);
    }
  }

  // Effets subis par le joueur local (durée en secondes)
  freeze(seconds) { this.frozenUntil = Math.max(this.frozenUntil, now() + seconds); }      // Tiers temps
  makeDrunk(seconds) { this.drunkUntil = Math.max(this.drunkUntil, now() + seconds); }     // Jägerbomb
  shake(seconds) { this.shakeUntil = Math.max(this.shakeUntil, now() + seconds); }         // Tremblement

  // GHB : un joueur s'endort (soi-même : écran noir ; un autre : « Zzz » au-dessus de sa tête)
  putToSleep(id, seconds) {
    if (id === this.myId) {
      this.asleepUntil = Math.max(this.asleepUntil, now() + seconds);
      sfx.play('sleep');
    } else {
      this.showIcon(id, 'sleep', seconds);
    }
  }

  // Petit panneau au-dessus d'un autre joueur pendant `seconds` (kind : voir ICONS en haut du fichier)
  showIcon(id, kind, seconds) {
    const key = `${id}:${kind}`;
    let icon = this.icons.get(key);
    if (!icon) {
      const sprite = textSprite(ICONS[kind].text, { color: ICONS[kind].color });
      icon = { id, kind, sprite };
      this.scene.add(sprite);
      this.icons.set(key, icon);
    }
    icon.until = now() + seconds;
  }

  hideIcon(id, kind) {
    if (this.icons.has(`${id}:${kind}`)) this.removeIcon(`${id}:${kind}`);
  }

  removeIcon(key) {
    const { sprite } = this.icons.get(key);
    this.scene.remove(sprite);
    sprite.material.map.dispose(); // libère la mémoire graphique du panneau
    sprite.material.dispose();
    this.icons.delete(key);
  }

  // Un autre joueur est-il figé, endormi ou ligoté ? (sert au mannequin du mode entraînement)
  isStopped(id) {
    const t = now();
    return [...this.icons.values()].some((icon) => icon.id === id && ICONS[icon.kind].stops && t < icon.until);
  }

  updateIcons() {
    const t = now();
    for (const [key, icon] of this.icons) {
      const r = this.remotes.get(icon.id);
      if (t >= icon.until || !r || this.combat.alive.get(icon.id) === false) {
        this.removeIcon(key);
        continue;
      }
      const p = r.group.position, def = ICONS[icon.kind];
      icon.sprite.visible = r.group.visible;
      icon.sprite.position.set(p.x, p.y + def.y + (def.bob ? Math.sin(t * 3) * 0.08 : 0), p.z);
    }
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
    }
    if (msg.a === 'generator') {
      this.generators.get(msg.id)?.dispose(); // un seul à la fois par joueur
      this.generators.set(msg.id, new Generator(this.scene, this.colliders, msg.id,
        new THREE.Vector3(...msg.o), msg.yaw));
    }
    if (msg.a === 'airstrike') this.effects.push(new Airstrike(this.scene, msg.id, new THREE.Vector3(...msg.o)));
    if (msg.a === 'hairWall') this.effects.push(new HairWall(this.scene, new THREE.Vector3(...msg.o), msg.yaw));
    // Fin de séance, Gaspouille, Julien, Mael, Victor, Gilles : chacun regarde si le message le concerne
    for (const m of this.modules) m.handleMessage(msg, at);
  }

  // Entre deux manches : on retire tout ce qui est posé, on recharge les capacités,
  // et le joueur local n'est plus ni figé, ni endormi, ni flou, ni bourré, ni ligoté…
  reset() {
    for (const g of this.generators.values()) g.dispose();
    this.generators.clear();
    for (const e of this.effects) e.dispose();
    this.effects = [];
    for (const m of this.modules) m.reset();
    for (const key of [...this.icons.keys()]) this.removeIcon(key);
    this.frozenUntil = this.asleepUntil = this.blurUntil = 0;
    this.drunkUntil = this.shakeUntil = 0;
    this.cooldowns = [0, 0];
  }

  updateHud() {
    this.ui.setAbilities(this.defs.map((def, i) => {
      let state = def.state?.(this) ?? null; // état particulier (pancarte levée, pipi en cours…)
      if (state === null) {
        if (def.todo) state = 'bientôt';
        else if (def.id === 'generator' && this.generators.has(this.myId)) state = 'posé';
        else if (this.cooldowns[i] > 0) state = `${Math.ceil(this.cooldowns[i])} s`;
        else state = 'prêt';
      }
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

  // Distance devant le générateur si `p` (des pieds) est dans le signal, sinon null
  beamDistance(p, r = CONFIG.combat.hitRadius) {
    const G = H.generator;
    const rel = p.clone().sub(this.pos);
    const along = rel.dot(this.fwd) - G.size[2] / 2;      // distance devant le générateur
    const side = Math.abs(rel.dot(this.right));           // écart sur le côté
    if (along < -r || along > this.length + r) return null;
    if (side > G.beamWidth / 2 + r) return null;
    if (rel.y > G.beamHeight) return null;
    return along;
  }

  // Hôte uniquement : toutes les 0,5 s, blesse les adversaires dans la zone
  damageTick(dt, combat, abilities) {
    const G = H.generator;
    this.tickTimer += dt;
    if (this.tickTimer < G.tickInterval) return;
    this.tickTimer -= G.tickInterval;

    for (const id of combat.allPlayerIds()) {
      if (sameTeam(id, this.owner)) continue; // ni le poseur, ni ses coéquipiers
      const p = combat.positionOf(id);
      const along = p ? this.beamDistance(p) : null;
      if (along === null) continue;
      // Dégâts : max au contact, min au bout du signal (égaux par défaut)
      const k = Math.min(1, Math.max(0, along / this.length));
      const dmg = Math.round(G.damagePerTick + (G.minDamagePerTick - G.damagePerTick) * k);
      combat.applyDamage(id, dmg, this.owner);
    }
    // Les enfants de Gaspouille pris dans le signal repartent
    abilities.gaspouille.hitKids(this.owner, (p) => this.beamDistance(p, KID.radius) !== null);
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
