// Happenings : quelqu'un débarque, et tout le monde est obligé de le regarder.
//
// C'est rare : à peu près une partie sur cinq, et jamais deux fois dans la même (réglages : CONFIG.happenings).
// Seulement dans les salles qui ont des portes (arena.openings) : pour l'instant, la vraie salle.
//   roux    Mme Roux entrouvre la porte et fait la leçon, jusqu'à ce qu'on lui scotche la bouche
//   victor  Victor traverse la salle, passe par la fenêtre et fait un TikTok sur le toit
//
// L'hôte (ou l'entraînement) tire au sort au début de chaque partie, et prévient les autres. Chacun déroule ensuite la
// scène de son côté, à partir du même instant. Messages { t: 'happening', ev, … } :
//   soon   { kind }        hôte → tous : il y en aura un dans cette partie. Chacun charge son personnage
//   start  { kind, seed }  hôte → tous : ça commence. seed : hasard partagé (même leçon pour tout le monde)
//   tape   {}              joueur → hôte : « je lui colle le scotch »
//   taped  { by }          hôte → tous : c'est fait
//
// Pendant qu'on regarde : la souris ne tourne plus la tête (on peut toujours marcher), la vue se resserre, et c'est la
// trêve (match.truce) : ni tir, ni capacité, ni dégâts. Ensuite, chacun retrouve sa caméra.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Actor } from './happenings/actor.js';
import { RouxScene } from './happenings/roux.js';
import { VictorScene } from './happenings/victor.js';

const H = CONFIG.happenings;
const SCENES = { roux: RouxScene, victor: VictorScene };
const { clamp, radToDeg, randFloat, randInt } = THREE.MathUtils;
const TURN = { time: 0.26, max: 5.5 }; // la tête se tourne : durée (s) et vitesse maximale (rad/s)
const NARROW = 32;                     // angle de vue le plus serré, en degrés
const TABLE = 1.1;                     // un meuble plus bas que ça (m) porte des choses qui cachent la vue
const ray = new THREE.Ray(), hit = new THREE.Vector3(), solid = new THREE.Box3();
const now = () => performance.now() / 1000;
const shortest = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Hasard qui donne la même suite à partir du même nombre
const dice = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
};

// Rejoint une valeur en douceur, sans jamais dépasser une vitesse. state.v : vitesse en cours
function follow(gap, state, dt) {
  const w = 2 / TURN.time, most = TURN.max * TURN.time, g = clamp(gap, -most, most);
  const x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x ** 3), push = (state.v - w * g) * dt;
  state.v = (state.v - w * push) * e;
  return g - (g - push) * e; // ce qu'il faut avancer à cette image
}

export class Happenings {
  // ctx : { scene, renderer, camera, player, remotes, colliders, net, ui, arena, match, abilities, positionOf, isAuthority }
  constructor(ctx) {
    Object.assign(this, ctx);
    this.actors = Object.fromEntries(Object.entries(SCENES).map(([kind, Scene]) => [kind, new Actor(Scene.file, Scene.props?.())]));
    this.current = null;            // scène en cours
    this.last = null;               // la précédente : jamais deux fois la même de suite
    this.coming = null;             // celle de cette partie, si elle doit en avoir une
    this.due = null;                // … et quand : { round, wait }, la manche, puis les secondes de jeu (hôte)
    this.calm = 0;                  // secondes depuis le début de la manche
    this.fov = this.camera.fov;     // angle de vue normal
    this.yaw = { v: 0 };
    this.pitch = { v: 0 };
  }

  // On regarde malgré soi
  get watching() { return !!this.current?.focus && this.match.phase === 'play'; }
  get tape() { return this.watching ? this.current.tape : null; }
  // L'hôte décide. S'il a quitté la partie, chacun finit la scène de son côté
  get decides() { return this.isAuthority() || !this.net.connected; }

  // Entre deux manches, plus rien ne se passe. Au début d'une partie, l'hôte tire au sort ce qui va arriver
  reset() {
    this.stop();
    if (this.match.phase !== 'pick' || this.match.round !== 1) return;
    this.coming = this.due = null;
    if (!this.isAuthority() || !this.arena.openings || Math.random() >= H.chance) return; // le plus souvent : rien
    const kinds = Object.keys(SCENES).filter((kind) => kind !== this.last);
    this.due = { round: randInt(...H.rounds), wait: randFloat(...H.delay) };
    this.announce({ ev: 'soon', kind: kinds[randInt(0, kinds.length - 1)] });
  }

  // Un personnage ne se charge que s'il doit venir
  load(kind) {
    const actor = this.actors[kind];
    actor.loading ??= actor.load(this).catch((e) => console.warn(`${actor.file} : ${e.message}`));
  }

  // Avant le déplacement du joueur : la scène avance, et la tête se tourne
  update(dt) {
    if (this.coming && this.arena.openings?.ready) this.load(this.coming); // la salle d'abord
    if (this.match.phase === 'victory') this.stop(); // le tableau de fin de partie est affiché : plus personne ne regarde
    if (this.current) {
      this.current.update(dt, now() - this.start);
      if (this.current.over) this.stop();
    } else this.plan(dt);
    this.match.truce = this.watching;
    if (this.watching) this.due = null; // on l'a vu : pas d'autre dans cette partie (interrompu avant, il reviendra)
    this.turn(dt);
  }

  // L'hôte attend le moment tiré au sort
  plan(dt) {
    const { due, match } = this;
    if (!due || match.phase !== 'play') { this.calm = 0; return; }
    this.calm += dt;
    if (match.round < due.round) return;
    due.wait -= dt;
    if (due.wait > 0 || this.calm < H.quiet || !this.actors[this.coming].ready) return;
    this.announce({ ev: 'start', kind: this.coming, seed: randInt(0, 1e9) });
  }

  // Le joueur agit : après les capacités, qui ont déjà pris leurs clics
  act(clicks) {
    const { abilities, player, input } = this;
    this.current?.act?.({ clicks, able: input.locked && player.alive && this.match.phase === 'play' && abilities.canMove() && !abilities.handsBusy() });
  }

  // Les touches marchent toujours, la souris ne tourne plus la tête
  controls(base) {
    if (!this.watching) return base;
    return { isDown: (key) => base.isDown(key), consumeMouse: () => { base.consumeMouse(); return { x: 0, y: 0 }; }, invertY: base.invertY };
  }

  // Tourne la tête du joueur vers la scène et resserre la vue ; puis la vue normale revient
  turn(dt) {
    const { player, camera } = this;
    let fov = this.fov;
    if (this.watching) {
      const { focus, frame } = this.current, eye = camera.position;
      const x = focus.x - eye.x, y = focus.y - eye.y, z = focus.z - eye.z, flat = Math.hypot(x, z);
      player.yaw += follow(shortest(Math.atan2(-x, -z) - player.yaw), this.yaw, dt);
      player.pitch += follow(Math.atan2(y, flat) - player.pitch, this.pitch, dt);
      fov = clamp(radToDeg(2 * Math.atan(frame / 2 / Math.max(0.3, flat))), this.current.narrow ?? NARROW, this.fov);
    } else this.yaw.v = this.pitch.v = 0;
    if (Math.abs(camera.fov - fov) < 0.02) { if (camera.fov === fov) return; camera.fov = fov; }
    else camera.fov += (fov - camera.fov) * (1 - Math.exp(-(this.watching ? 2.6 : 6) * dt));
    camera.updateProjectionMatrix();
  }

  // Joueur éliminé qui regarde un coéquipier : sa caméra se tourne aussi
  look() {
    if (this.watching && !this.player.alive) this.camera.lookAt(this.current.focus);
  }

  // Un mur ou un meuble cache-t-il ce point au joueur ? through(obstacle, où) : dit si on voit à travers
  // above : hauteur de ce qui est posé sur les tables (un écran d'ordinateur n'arrête personne, mais il cache)
  hides(point, { through = () => false, above = 0 } = {}) {
    const eye = this.camera.position, far = eye.distanceTo(point) - 0.6;
    ray.origin.copy(eye);
    ray.direction.copy(point).sub(eye).normalize();
    return this.colliders.some((box) => {
      solid.copy(box);
      if (box.max.y < TABLE) solid.max.y += above;
      return !solid.containsPoint(point) && ray.intersectBox(solid, hit) && hit.distanceTo(eye) < far && !through(box, hit);
    });
  }

  // ---------- Messages ----------
  send(msg) {
    if (this.decides) this.handleMessage({ ...msg, id: this.net.myId });
    else this.net.send({ t: 'happening', ...msg });
  }

  // De l'hôte vers tout le monde, lui compris
  announce(msg) {
    if (this.net.connected) this.net.send({ t: 'happening', ...msg });
    this.receive(msg);
  }

  handleMessage(msg) {
    if (!this.decides) return this.receive(msg);
    if (msg.ev === 'tape' && this.current?.accepts?.(msg.id)) this.announce({ ev: 'taped', by: msg.id });
  }

  receive({ ev, kind, seed, by }) {
    if (ev === 'soon' && SCENES[kind]) this.coming = kind;
    else if (ev === 'start' && SCENES[kind]) {
      this.stop();
      this.last = kind;
      this.start = now();
      this.load(kind);
      this.current = new SCENES[kind](this, dice(seed));
    } else if (ev === 'taped') this.current?.onTaped?.(by);
  }

  // Retire un obstacle posé par une scène
  unblock(box) {
    const i = this.colliders.indexOf(box);
    if (i >= 0) this.colliders.splice(i, 1);
  }

  stop() {
    this.current?.dispose();
    this.current = null;
    this.match.truce = false;
  }
}
