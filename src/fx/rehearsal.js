// Répétition générale : pendant que les menus cachent le jeu, toutes les attaques sont jouées une fois, sans son.
//
// Au premier usage d'une matière, la carte graphique doit préparer son programme et recevoir ses images : en pleine
// partie, l'image se figerait un instant. Ici, le vrai code des armes et des capacités travaille sur une scène à part :
//   1. chaque numéro est monté une première fois et ses programmes sont demandés (le navigateur les prépare de son côté) ;
//   2. quand tous sont prêts, il est remonté et dessiné une fois, derrière le menu : ses images sont envoyées.
// Il ne reste rien d'un numéro à la fin de l'image en cours : une manche peut commencer à tout moment.

import * as THREE from 'three';
import { CHARACTERS } from '../characters.js';
import { Abilities, ICONS } from '../abilities.js';
import { RemotePlayer } from '../remotePlayer.js';
import { Projectile, WEAPON_NAMES } from '../weapons.js';
import { effects } from '../effects.js';
import { sfx } from '../audio.js';
import { debris } from './debris.js';
import { decals } from './decals.js';

const ME = 'répétition 1', OTHER = 'répétition 2'; // joueurs fictifs : le réseau ne les connaît pas
const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0);
const REST = 0.05; // secondes entre deux numéros : le menu reste fluide
const HANDS_OFF = { locked: false, mouseDown: false, isDown: () => false, consumeClicks: () => 0 };

// Une petite scène avec un autre joueur, à 2,5 m devant la caméra, et de vraies capacités reliées à rien
class Stage {
  constructor(camera) {
    this.camera = camera;
    this.group = new THREE.Group();
    this.front = new THREE.Vector3();
    this.other = new RemotePlayer(this.group, OTHER, 'hugues');
    this.me = { position: new THREE.Vector3(), velocity: new THREE.Vector3(), yaw: 0, pitch: 0, alive: true, onGround: true };
    this.shots = [];
    const mute = new Proxy({}, { get: () => () => {} }); // interface qui ne montre rien
    const combat = {
      alive: new Map(), projectiles: new Map(), viewmodel: null, stopProjectile() {},
      allPlayerIds: () => [ME, OTHER], positionOf: (id) => (id === ME ? this.me.position : this.other.group.position),
    };
    this.abilities = new Abilities({
      scene: this.group, colliders: [], net: { myId: ME, connected: false, isHost: false, send() {} }, player: this.me, camera,
      remotes: new Map([[OTHER, this.other]]), combat, ui: mute, isAuthority: () => false, canAct: () => false,
    });
  }

  open(fill) {
    this.camera.getWorldDirection(this.front).setY(0).normalize().multiplyScalar(2.5).add(this.camera.position).setY(0);
    this.me.position.copy(this.camera.position).setY(0);
    this.other.group.position.copy(this.front);
    fill(this);
    this.other.animate(1 / 60, 0);
    for (let i = 0; i < 2; i++) this.abilities.update(1 / 60, HANDS_OFF);
  }

  close() {
    this.abilities.reset();
    for (const s of this.shots) s.dispose();
    this.shots = [];
  }

  // Message d'une capacité, comme s'il venait du réseau
  say(a, extra = {}, id = OTHER) {
    this.abilities.handleMessage({ t: 'ability', a, id, o: this.front.toArray(), yaw: 0, ...extra });
  }

  // Une arme : dans la main de l'autre joueur, et son projectile en vol
  shoot(weapon) {
    this.other.setWeapon(weapon);
    const from = this.front.clone().setY(1.2), p = new Projectile(this.group, { pid: 0, owner: OTHER, weapon, origin: from, dir: SIDE });
    p.update(1 / 60, [], this.front, from);
    this.shots.push(p);
  }
}

// Un numéro joué sur la scène à part
const number = (fill) => ({
  request: (R) => { R.stage.open(fill); R.request(R.stage.group); },
  draw: (R) => { R.stage.open(fill); R.draw(); },
});

const CLIPS = [[-1.5, -1], [1.2, -2], [0.3, -3]]; // où tombent les pinces de « Fin de séance »

const PROGRAMME = [
  // Fumée, feu, débris, traces : ils sont toujours dans la salle, il suffit de s'en servir
  {
    request: (R) => { for (const o of [...R.scene.children]) if (o.isMesh) R.renderer.compile(o, R.camera, R.scene); },
    draw: (R) => {
      const at = R.stage.front.clone().setY(1.1);
      R.stage.other.setCharacter('hugues'); // la fumée s'estompe aussi contre un modèle animé et un élastique (voir screen.js)
      R.stage.other.setWeapon('slingshot');
      effects.explosion(at, 3);
      effects.capacitorBlast(at, 3);
      effects.stickDart(at, SIDE);
      debris.throw('shard', at);
      decals.puddle(R.stage.front, UP, 0.6);
      effects.update(1 / 60);
      R.draw();
    },
  },
  // Mains du joueur, avec chaque arme
  {
    request: ({ viewmodel: v, renderer }) => {
      for (const part of [v.right, v.left, ...Object.values(v.rigs)]) part.load();
      renderer.compile(v.scene, v.camera);
    },
    draw: ({ viewmodel: v, renderer }) => {
      const before = [];
      v.scene.traverse((o) => { before.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
      renderer.render(v.scene, v.camera);
      for (const [o, visible, culled] of before) { o.visible = visible; o.frustumCulled = culled; }
    },
  },
  // Flou, givre, bave, mèches… : une seule matière pour tous
  {
    request: ({ screen, renderer }) => renderer.compile(screen.effects.scene, screen.effects.camera),
    draw: ({ screen }) => { screen.effects.level.blur = 1; screen.render(); },
  },
  ...Object.keys(WEAPON_NAMES).map((w) => number((S) => S.shoot(w))),
  ...Object.keys(CHARACTERS).map((c) => number((S) => S.other.setCharacter(c))),
  number((S) => { for (const kind of Object.keys(ICONS)) S.abilities.showIcon(OTHER, kind, 9); }),
  number((S) => S.say('generator')),
  number((S) => { S.say('designate', { target: ME, pl: CLIPS }); }),
  number((S) => { S.say('designate', { target: ME, pl: CLIPS }); S.say('tied', { target: ME }); }),
  number((S) => { S.say('designate', { target: OTHER, pl: CLIPS }); S.say('tied', { target: OTHER }); }),
  number((S) => S.say('airstrike')),
  number((S) => { for (const wid of [1, 2]) S.say('wig', { wid }); S.say('wigGrab', { wid: 2, victim: OTHER }); }),
  number((S) => { S.say('ghb', { gid: 1 }); S.say('kid', { kid: 1 }); }),
  number((S) => S.say('peeStart')),
  number((S) => { // une bouteille en vol, et une qui éclate aussitôt par terre
    S.say('jagerThrow', { o: S.front.clone().setY(1.5).toArray(), v: [0, 1, 0] });
    S.say('jagerThrow', { v: [0, 0, 0] });
  }),
  number((S) => S.say('signUp')),
  number((S) => S.say('tiersTemps')),
  number((S) => S.say('scarf', { d: [1, 0, 0], len: 3 })),
  number((S) => { // la trajectoire montrée avant de lancer
    const at = S.front, yaw = 0;
    S.abilities.aiming.preview.show({ path: [S.camera.position, at], spot: { at, radius: 1 }, lane: { from: at, yaw, length: 2, width: 1 }, ghost: { name: 'Generateur', at, yaw } }, S.camera.position, 0.1);
  }),
];

export class Rehearsal {
  constructor({ renderer, scene, camera, viewmodel, screen }) {
    Object.assign(this, { renderer, scene, camera, viewmodel, screen });
    this.loading = true; // des modèles ou des images sont encore en route
    THREE.DefaultLoadingManager.onStart = () => { this.loading = true; };
    THREE.DefaultLoadingManager.onLoad = () => { this.loading = false; };
    renderer.domElement.addEventListener('webglcontextrestored', () => this.start()); // affichage coupé puis revenu : tout est à refaire
    this.start();
  }

  start() {
    this.toRequest = [...PROGRAMME];
    this.toDraw = [];
    this.kept = new Map(); // programme → une matière qui s'en sert : sans elle, il serait oublié avec le dernier objet de sa sorte
    this.rest = 0;
  }

  // À chaque image, pendant qu'un menu cache le jeu
  update(dt) {
    const { renderer, toRequest, toDraw } = this;
    if (!toRequest.length && !toDraw.length) return;
    if (this.loading || !renderer.info.programs?.length || renderer.getContext().isContextLost()) return;
    this.rest -= dt;
    if (this.rest > 0) return;
    this.rest = REST;
    if (toRequest.length) {
      const n = toRequest.shift();
      if (this.play(() => n.request(this))) toDraw.push(n);
    } else if (renderer.info.programs.every((p) => p.isReady())) {
      const n = toDraw.shift();
      this.play(() => n.draw(this));
      if (!toDraw.length) { this.stage = null; console.info('Effets prêts'); }
    }
  }

  // Joue un numéro en silence, puis range tout. S'il échoue, tant pis : son effet se préparera pendant la partie.
  play(fn) {
    this.stage ??= new Stage(this.camera);
    sfx.silent = true;
    try {
      fn();
      return true;
    } catch (e) {
      console.warn('Effet non préparé :', e);
      return false;
    } finally {
      this.scene.remove(this.stage.group);
      this.stage.close();
      effects.clear();
      sfx.silent = false;
    }
  }

  // Dessine la scène à part dans la salle, derrière le menu : tout ce qu'elle contient, même ce qui n'apparaît qu'à un
  // certain moment ou se trouve hors de l'image
  draw() {
    const { group } = this.stage;
    group.traverse((o) => { o.visible = true; o.frustumCulled = false; });
    this.scene.add(group);
    this.screen.render();
    this.scene.remove(group);
  }

  // Demande les programmes d'un objet, avec des copies de ses matières (les originales vont être détruites)
  request(root) {
    const own = [];
    root.traverse((o) => {
      if (!o.material) return;
      own.push([o, o.material]);
      o.material = Array.isArray(o.material) ? o.material.map(copyOf) : copyOf(o.material);
    });
    for (const m of this.renderer.compile(root, this.camera, this.scene)) {
      const fresh = [...this.renderer.properties.get(m).programs.values()].filter((p) => !this.kept.has(p));
      for (const p of fresh) this.kept.set(p, m);
      if (!fresh.length && !m.userData.shared) m.dispose();
    }
    for (const [o, material] of own) o.material = material;
  }
}

function copyOf(m) {
  if (m.userData.shared) return m; // commune à tous les objets de cette sorte : jamais détruite
  return Object.assign(m.clone(), { defines: m.defines && { ...m.defines }, onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey });
}
