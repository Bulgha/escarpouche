// Capacités des personnages (A = capacité 1, E = capacité 2).
//
// Chaque personnage a 2 capacités, décrites dans ABILITIES ci-dessous.
// - Le joueur qui utilise une capacité la crée chez lui et prévient les autres ("ability").
// - Les dégâts des capacités sont décidés par l'hôte, comme pour les armes.
// - Tout ce qui est posé (générateur, perruque…) disparaît entre deux manches (reset).
// - Chaque personnage a son fichier dans le dossier abilities/ (deux pour Hugues : generator.js et hugues.js).
// - Avec le réglage « Voir la trajectoire avant de lancer », la touche montre d'abord où va la capacité, et un
//   clic la lance (abilities/aiming.js).
//
// Message : ability { a, o:[x,y,z], yaw, drop }   a = nom de la capacité, drop = hauteur d'où tombe un objet qu'on pose
//
// Ce fichier tient aussi l'état du joueur local imposé par les capacités :
// figé (Tiers temps), endormi (GHB), bourré (Jägerbomb), arme qui tremble (Tremblement),
// ligoté à une chaise (Fin de séance), vision floue ou aplatie, tiré par une écharpe,
// pancarte levée, pipi en cours… (la perruque d'Arthur, elle, est suivie dans abilities/arthur.js)

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { settings } from './settings.js';
import { sfx } from './audio.js';
import { sameTeam } from './teams.js';
import { Aiming } from './abilities/aiming.js';
import { Generator, generatorSpot, aimGenerator } from './abilities/generator.js';
import { HuguesAbilities } from './abilities/hugues.js';
import { ArthurAbilities } from './abilities/arthur.js';
import { GaspouilleAbilities } from './abilities/gaspouille.js';
import { JulienAbilities } from './abilities/julien.js';
import { MaelAbilities } from './abilities/mael.js';
import { VictorAbilities } from './abilities/victor.js';
import { GillesAbilities } from './abilities/gilles.js';
import { now, supportUnder } from './abilities/common.js';
import { filament, glowing } from './fx/icons.js';

const H = CONFIG.characters.hugues;
const A = CONFIG.characters.arthur;
const G = CONFIG.characters.gaspouille;
const J = CONFIG.characters.julien;
const M = CONFIG.characters.mael;
const V = CONFIG.characters.victor;
const GR = CONFIG.characters.gilles;

// Signes au-dessus des autres joueurs, dessinés dans fx/icons.js (y : hauteur · stops : le mannequin d'entraînement s'arrête)
export const ICONS = {
  sleep: { y: 2.45, bob: true, stops: true }, // endormi (GHB)
  frozen: { y: 2.3, stops: true },            // figé (Tiers temps)
  question: { y: 2.3 },                       // répond à la question de Victor
  right: { y: 2.3 },                          // bonne réponse
  wrong: { y: 2.3 },                          // mauvaise réponse : vue aplatie
  drunk: { y: 2.3 },                          // bourré (Jägerbomb)
  tremor: { y: 2.3 },                         // arme qui tremble (Tremblement)
  boost: { y: 2.3 },                          // dégâts doublés (Auto-tremblement)
  task: { y: 2.3 },                           // doit ramasser les pinces (Fin de séance)
  tied: { y: 2.0, stops: true },              // ligoté à une chaise
};

// ---------------- Définition des capacités par personnage ----------------
// use(ctx) renvoie true si la capacité a bien été utilisée (sinon pas de recharge).
// aim(ctx) décrit ce qu'elle va faire, pour le montrer avant de la lancer (voir fx/preview.js) ;
//   celles qui n'en ont pas ne visent rien, ou se visent déjà toutes seules (Fin de séance) : elles partent aussitôt.
export const ABILITIES = {
  hugues: [
    {
      id: 'generator', name: 'Générateur',
      cooldown: Infinity, // un seul par manche : il reste jusqu'à la fin
      use: (ctx) => ctx.placeGenerator(),
      aim: aimGenerator,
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
      use: (ctx) => ctx.arthur.placeAirstrike(),
      aim: (ctx) => ctx.arthur.aimAirstrike(),
    },
    {
      id: 'redHair', name: 'Cheveux roux',
      cooldown: A.redHair.cooldown,
      use: (ctx) => ctx.arthur.placeWig(),
      aim: (ctx) => ctx.arthur.aimWig(),
    },
  ],
  gaspouille: [
    {
      id: 'ghb', name: 'GHB',
      cooldown: G.ghb.cooldown,
      use: (ctx) => ctx.gaspouille.placeGlass(),
      aim: (ctx) => ctx.gaspouille.aimGlass(),
    },
    {
      id: 'kid', name: 'Enfant',
      cooldown: G.kid.cooldown,
      use: (ctx) => ctx.gaspouille.spawnKid(),
      aim: (ctx) => ctx.gaspouille.aimKid(),
    },
  ],
  julien: [
    {
      id: 'pee', name: 'Pipi chaud',
      cooldown: J.pee.cooldown,
      use: (ctx) => ctx.julien.startPee(),
      aim: (ctx) => ctx.julien.aimPee(),
      state: (ctx) => ctx.julien.hudPee(),   // « en cours · 4 s » pendant le pipi
    },
    {
      id: 'jagerbomb', name: 'Jägerbomb',
      cooldown: J.jagerbomb.cooldown,
      use: (ctx) => ctx.julien.jagerbomb(),
      aim: (ctx) => ctx.julien.aimJagerbomb(),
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
      aim: (ctx) => ctx.victor.aimScarf(),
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
    this.character = 'hugues';
    this.cooldowns = [0, 0];
    this.wasDown = [false, false];
    this.clicks = 0;       // clics gauches depuis l'image précédente
    this.aiming = new Aiming(this); // capacité qu'on vise avant de la lancer
    this.generators = new Map(); // id du propriétaire → Generator
    // État du joueur local (heures de fin, en secondes) :
    this.frozenUntil = 0;  // Tiers temps d'un Mael adverse : ni bouger, ni tirer
    this.asleepUntil = 0;  // GHB de Gaspouille : endormi
    this.blurUntil = 0;    // son propre Tiers temps : vision floue…
    this.droolUntil = 0;   // … et de la bave qui coule devant les yeux
    this.drunkUntil = 0;   // Jägerbomb de Julien : vision double, souris inversée
    this.shakeUntil = 0;   // Tremblement de Gilles : arme qui tremble, tirs de travers
    this.icons = new Map(); // signes au-dessus des autres joueurs (sablier, « Zzz », « ? »…) : clé → { id, kind, sprite, since, until }
    // Capacités qui ont leur propre fichier
    this.hugues = new HuguesAbilities(this);
    this.arthur = new ArthurAbilities(this);
    this.gaspouille = new GaspouilleAbilities(this);
    this.julien = new JulienAbilities(this);
    this.mael = new MaelAbilities(this);
    this.victor = new VictorAbilities(this);
    this.gilles = new GillesAbilities(this);
    this.modules = [this.hugues, this.arthur, this.gaspouille, this.julien, this.mael, this.victor, this.gilles];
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
      if (down && !this.wasDown[i]) this.press(i);
      this.wasDown[i] = down;
    });
    this.clicks = this.aiming.update(dt, { able: active, clicks: input.consumeClicks(), mouseDown: input.mouseDown });

    for (const g of this.generators.values()) {
      g.update(dt);
      if (this.isAuthority()) g.damageTick(dt, this.combat, this);
    }
    for (const m of this.modules) m.update(dt, input);
    this.updateIcons();
    this.updatePoses();
    this.updateHud();
  }

  // Touche d'une capacité : elle part tout de suite, ou se montre d'abord (selon le réglage)
  press(i) {
    if (!settings.preview || !this.defs[i]?.aim || this.cooldowns[i] > 0) return this.tryUse(i);
    this.hugues.cancelChoice('');
    this.aiming.toggle(i);
  }

  tryUse(i) {
    const def = this.defs[i];
    if (!def || def.todo || this.cooldowns[i] > 0) return;
    this.aiming.stop();
    if (def.use(this)) this.cooldowns[i] = def.cooldown;
  }

  // ---------- Hugues : Générateur ----------
  placeGenerator() {
    const { pos, blocked } = generatorSpot(this);
    if (blocked) { // on ne pose pas et on ne consomme pas la capacité
      this.ui.notice('Pas de place ici', 900);
      return false;
    }
    return this.put('generator', pos);
  }

  // Pose un objet devant soi. Debout sur une table ou en plein saut, il tombe sur ce qu'il y a dessous
  put(a, pos, extra = {}) {
    const y = supportUnder(pos, this.colliders), drop = +(pos.y - y).toFixed(2);
    return this.announce(a, pos.clone().setY(y), drop > 0 ? { ...extra, drop } : extra);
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
  canShoot() { return this.canMove() && !this.handsBusy() && !this.aiming.holdsFire; }
  // Mains prises → pas de tir, arme rangée : pancarte levée (Mael), pipi en cours (Julien),
  // Hugues qui désigne un élève, ou ligoté à une chaise
  handsBusy() { return this.mael.signUp(this.myId) || this.julien.isPeeing(this.myId) || this.hugues.handsBusy(); }
  speedFactor() { return this.mael.signUp(this.myId) ? M.sign.speedFactor : 1; }
  isInvincible(id) { return this.mael.signUp(id); }                // utilisé par l'hôte (combat.js)
  get signUp() { return this.mael.signUp(this.myId); }             // pancarte tenue à deux mains (viewmodel.js)
  get pointing() { return this.hugues.choosing; }                  // Hugues montre du doigt (viewmodel.js)
  get frozen() { return now() < this.frozenUntil; }
  get asleep() { return now() < this.asleepUntil; }
  get drunk() { return now() < this.drunkUntil; }
  get shaking() { return now() < this.shakeUntil; }

  // Ce qui trouble la vue du joueur local (fx/screenEffects.js) : secondes restantes de chaque effet
  sight() {
    const t = now(), left = (until) => Math.max(0, until - t);
    return {
      frozen: left(this.frozenUntil), sleep: left(this.asleepUntil), drunk: left(this.drunkUntil), blur: left(this.blurUntil), drool: left(this.droolUntil),
      flat: left(this.victor.flatUntil),   // vue aplatie (Question de merde de Victor)
      wig: this.arthur.wearingWig(),       // perruque d'Arthur sur la tête
    };
  }

  // Coup d'écharpe : si le joueur local est attrapé, il file vers Victor (appelé avant son déplacement)
  applyPull(dt) { this.victor.updatePull(dt); }

  // Capacité qui touche d'un coup tous les adversaires vivants de `caster` :
  // le joueur local subit l'effet (onMe), les autres ont un signe au-dessus de la tête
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

  // Signe lumineux au-dessus d'un autre joueur pendant `seconds` (kind : voir ICONS en haut du fichier)
  showIcon(id, kind, seconds) {
    const key = `${id}:${kind}`;
    let icon = this.icons.get(key);
    if (!icon) {
      const sprite = filament(kind);
      icon = { id, kind, sprite, since: now() };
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
      glowing(icon.sprite, t - icon.since);
    }
  }

  // Attitude des autres joueurs : ligotés sur leur chaise, endormis debout, figés en plein mouvement, mains qui tremblent
  updatePoses() {
    for (const [id, r] of this.remotes) {
      const has = (kind) => this.icons.has(`${id}:${kind}`);
      r.setPose(this.hugues.isTied(id) ? 'tied' : has('sleep') ? 'asleep' : has('frozen') ? 'frozen' : null);
      r.setHands({ shaking: has('tremor') || has('boost') });
    }
  }

  handleMessage(msg) {
    if (msg.t !== 'ability') return;
    const at = msg.o ? new THREE.Vector3(...msg.o) : null, drop = THREE.MathUtils.clamp(+msg.drop || 0, 0, 3);
    if (msg.a === 'generator') {
      this.generators.get(msg.id)?.dispose(); // un seul à la fois par joueur
      this.generators.set(msg.id, new Generator(this.scene, this.colliders, msg.id, at.clone(), msg.yaw, drop));
    }
    // Fin de séance, Arthur, Gaspouille, Julien, Mael, Victor, Gilles : chacun regarde si le message le concerne
    for (const m of this.modules) m.handleMessage(msg, at, drop);
  }

  // Entre deux manches : on retire tout ce qui est posé, on recharge les capacités,
  // et le joueur local n'est plus ni figé, ni endormi, ni flou, ni bourré, ni ligoté…
  reset() {
    for (const g of this.generators.values()) g.dispose();
    this.generators.clear();
    this.aiming.stop();
    this.aiming.preview.hide();
    for (const m of this.modules) m.reset();
    for (const key of [...this.icons.keys()]) this.removeIcon(key);
    this.frozenUntil = this.asleepUntil = this.blurUntil = this.droolUntil = 0;
    this.drunkUntil = this.shakeUntil = 0;
    this.cooldowns = [0, 0];
  }

  updateHud() {
    this.ui.setAbilities(this.defs.map((def, i) => {
      const aimed = this.aiming.index === i;
      let state = aimed ? 'visée' : def.state?.(this) ?? null; // état particulier (pancarte levée, pipi en cours…)
      if (state === null) {
        if (def.todo) state = 'bientôt';
        else if (def.id === 'generator' && this.generators.has(this.myId)) state = 'posé';
        else if (this.cooldowns[i] > 0) state = `${Math.ceil(this.cooldowns[i])} s`;
        else state = 'prêt';
      }
      return { key: i === 0 ? 'A' : 'E', name: def.name, state, ready: aimed || state === 'prêt' };
    }));
  }
}
