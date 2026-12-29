// Mains et arme du joueur, vues à la première personne.
//
// Elles sont dessinées à part, après la salle (voir fx/screen.js) : l'arme n'entre jamais dans un mur, et un angle de vue
// plus serré que celui du jeu (55° au lieu de 80°) leur garde leurs vraies proportions. Les gestes de chaque
// arme sont dans fx/rigs.js ; ici, ce qu'elles ont en commun : la marche, l'inertie quand on tourne la
// tête, le changement d'arme, les tremblements.

import * as THREE from 'three';
import { Hand } from './fx/hands.js';
import { RIGS, LeftThrow } from './fx/rigs.js';
import { lights } from './fx/lights.js';
import { hasProp } from './fx/props.js';

const FOV = 55;
const ELBOW = { right: new THREE.Vector3(0.3, -0.42, 0.04), left: new THREE.Vector3(-0.3, -0.42, 0.04) }; // sous l'image, de chaque côté
const damp = (from, to, speed, dt) => from + (to - from) * (1 - Math.exp(-speed * dt));

export class Viewmodel {
  constructor(camera) {
    this.eye = camera;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, camera.aspect, 0.03, 8);
    this.root = new THREE.Group(); // repère de la caméra
    this.scene.add(this.root);
    this.sky = new THREE.HemisphereLight(0xffffff);
    this.sun = new THREE.DirectionalLight(0xffffff);
    this.scene.add(this.sky, this.sun, this.sun.target);
    this.body = new THREE.Group(); // bouge avec la marche ; contient l'arme et les mains
    this.root.add(this.body);
    this.right = new Hand('right');
    this.left = new Hand('left');
    this.body.add(this.right.root, this.left.root);
    this.rigs = Object.fromEntries(Object.entries(RIGS).map(([k, Rig]) => [k, new Rig(this)]));
    this.weapon = 'slingshot';
    this.shown = 'slingshot';  // ce qu'on voit : l'arme, la pancarte (sign), l'index tendu (point) ou le ruban de scotch (tape)
    this.leftThrow = new LeftThrow(this);
    this.time = 0;
    this.up = 0;               // 0 : arme baissée, 1 : en main
    this.lag = { x: 0, y: 0, yaw: null, pitch: 0 };
    this.fall = 0;
    this.visible = false;
  }

  // Lampes de la scène des mains (après celles du jeu)
  init() { lights.copyTo(this.scene); }

  // Même lumière que la salle
  setLight({ ground, ambient, sun, sunPosition }) {
    this.sky.groundColor.set(ground);
    this.sky.intensity = ambient * 1.05;
    this.sun.intensity = sun * 1.15;
    this.sunFrom = new THREE.Vector3(...sunPosition).normalize();
  }

  setWeapon(w) {
    if (this.weapon === w) return;
    this.weapon = w;
    this.rigs[w].enter?.();
  }

  // Quelque chose part de la main gauche (bouteille, écharpe)
  toss() { this.leftThrow.since = 0; }
  // Endroit du monde où l'on voit la main gauche fermée : l'écharpe en part
  get fist() { return this.toWorld(this.leftThrow.fist); }

  setCharacter(key) {
    this.right.dress(key);
    this.left.dress(key);
  }

  // Tir : le geste de l'arme (si ses objets sont chargés)
  kick() {
    const rig = this.rigs[this.weapon];
    if (rig.ready) rig.kick();
  }

  // Endroit du monde où l'on voit la main ou le bout de l'arme (le câble et l'écharpe en partent).
  // Les deux images n'ont pas le même angle de vue : on corrige pour que ça coïncide à l'écran.
  toWorld(local) {
    const k = Math.tan(THREE.MathUtils.degToRad(this.eye.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const p = local.clone().applyMatrix4(this.body.matrix);
    p.x *= k; p.y *= k;
    return p.applyMatrix4(this.eye.matrixWorld);
  }
  // Départ du câble coaxial
  get hand() { return this.toWorld(this.rigs[this.weapon].tip ?? new THREE.Vector3(0.17, -0.14, -0.55)); }

  // state : { speed, charge, itemOut, visible, shake, down, fallSpeed }
  //   itemOut : l'arme a quitté la main · shake : elle tremble (Tremblement) · down : clic maintenu
  //   sign : pancarte levée (Mael) · point : il désigne quelqu'un (Hugues)
  //   tape : { since } il tient un ruban de scotch ; since : secondes depuis qu'il le colle, ou null (Mme Roux)
  //   holding, tug : la main gauche tient l'écharpe, et tire dessus (Victor)
  update(dt, state = {}) {
    const { speed = 0, visible = true, shake = false, fallSpeed = 0, sign = false, point = false, tape = null } = state;
    const shown = tape ? 'tape' : sign ? 'sign' : point ? 'point' : this.weapon, rig = this.rigs[shown];
    if (shown !== this.shown) { // ce qu'on tenait disparaît, le reste monte dans l'image
      this.rigs[this.shown].show(false);
      this.shown = shown;
      this.up = 0;
    }
    const ready = hasProp('Squelette') && this.right.load() && this.left.load() && rig.load();
    this.up = damp(this.up, visible ? 1 : 0, visible ? 11 : 16, dt);
    this.visible = ready && this.up > 0.02;
    if (!this.visible) return;

    this.time += dt;
    const e = this.eye, L = this.lag, q = e.rotation;
    // Inertie : l'arme traîne un peu derrière le regard
    if (L.yaw === null) { L.yaw = q.y; L.pitch = q.x; }
    let turn = q.y - L.yaw;
    if (Math.abs(turn) > Math.PI) turn -= Math.sign(turn) * Math.PI * 2;
    const clamp = THREE.MathUtils.clamp;
    L.x = damp(L.x, clamp(turn / Math.max(dt, 1e-3) * 0.006, -0.05, 0.05), 10, dt);
    L.y = damp(L.y, clamp((q.x - L.pitch) / Math.max(dt, 1e-3) * -0.006, -0.04, 0.04), 10, dt);
    L.yaw = q.y; L.pitch = q.x;
    // Pas, respiration, saut
    const walk = Math.min(1, speed / 7);
    this.step = (this.step ?? 0) + dt * (2 + speed * 1.32);
    this.pace = damp(this.pace ?? 0, walk, 8, dt);
    this.fall = damp(this.fall, clamp(fallSpeed * 0.006, -0.05, 0.05), 9, dt);
    const s = this.step, w = this.pace, breath = Math.sin(this.time * 1.7) * 0.0022;
    const tremble = shake ? (f, k) => (Math.sin(this.time * f) + Math.sin(this.time * f * 1.73 + k)) * 0.5 : () => 0;
    const b = this.body, lower = (1 - this.up) ** 1.5;
    b.position.set(
      L.x + Math.cos(s) * 0.011 * w + tremble(71, 1) * 0.011,
      L.y + breath - Math.abs(Math.sin(s)) * 0.013 * w - this.fall - lower * 0.34 + tremble(83, 2) * 0.012,
      Math.sin(s * 2) * 0.004 * w + lower * 0.05);
    b.rotation.set(
      L.y * 1.2 - this.fall * 0.8 - lower * 0.9 + Math.sin(s * 2) * 0.008 * w + tremble(67, 3) * 0.05,
      L.x * -1.3 + Math.cos(s) * 0.012 * w + tremble(59, 4) * 0.05,
      L.x * -1.6 + Math.cos(s) * 0.016 * w + tremble(77, 5) * 0.06);
    b.updateMatrix();

    // Repère de la caméra du jeu : lumières et reflets restent justes quand on tourne
    e.updateMatrixWorld();
    e.matrixWorld.decompose(this.root.position, this.root.quaternion, this.root.scale);
    this.camera.position.copy(this.root.position);
    this.camera.quaternion.copy(this.root.quaternion);
    if (this.camera.aspect !== e.aspect) { this.camera.aspect = e.aspect; this.camera.updateProjectionMatrix(); }
    this.sun.target.position.copy(this.root.position);
    if (this.sunFrom) this.sun.position.copy(this.root.position).addScaledVector(this.sunFrom, 3);

    rig.show(true);
    rig.update(dt, state);
    this.leftThrow.update(dt, state);
    for (const [hand, elbow] of [[this.right, ELBOW.right], [this.left, ELBOW.left]]) {
      if (!hand.root.visible) continue;
      hand.apply();
      hand.reach(elbow);
    }
  }
}
