// Arme tenue en main, vue à la première personne (accrochée à la caméra).
// Elle balance quand on court, recule quand on tire, et le lance-pierre se tend en chargeant.
// Condensateur : un nouveau réapparaît dans la main peu après chaque lancer.
// Câble coaxial : le bout qui pend de la main disparaît pendant le coup de fouet (il vole, voir weapons.js).

import * as THREE from 'three';
import { CHARACTERS } from './characters.js';
import { makeCapacitor, makeCableCoil, makeCableEnd } from './weaponModels.js';

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7, ...extra });

export class Viewmodel {
  constructor(camera) {
    this.root = new THREE.Group();
    this.root.position.set(0.28, -0.27, -0.55);
    this.root.scale.setScalar(0.8);
    camera.add(this.root);
    this.time = 0;
    this.recoil = 0;
    this.skin = mat(0xe0a882);
    this.sleeve = mat(0x2b2b2e);
    this.inHand = 1; // 0..1 : le condensateur réapparaît en grossissant
    this.weapons = {
      slingshot: this.makeSlingshot(),
      blowgun: this.makeBlowgun(),
      boomerang: this.makeBoomerang(),
      capacitor: this.makeCapacitor(),
      coax: this.makeCoax(),
    };
    // Main + manche
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.11), this.skin);
    hand.position.set(0, -0.02, 0.06);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.35), this.sleeve);
    sleeve.position.set(0.02, -0.05, 0.27);
    this.root.add(hand, sleeve);
    for (const w of Object.values(this.weapons)) this.root.add(w);
    this.setWeapon('slingshot');
  }

  makeSlingshot() {
    const g = new THREE.Group();
    const wood = mat(0x8b5a2b);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.14, 6), wood);
    handle.position.y = 0.02;
    g.add(handle);
    for (const s of [-1, 1]) {
      const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.11, 6), wood);
      prong.position.set(s * 0.035, 0.13, 0);
      prong.rotation.z = -s * 0.4;
      g.add(prong);
    }
    // Élastique (deux brins) + caillou, tirés vers l'arrière selon la charge
    this.bandMat = new THREE.LineBasicMaterial({ color: 0x552222 });
    this.band = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.06, 0.18, 0), new THREE.Vector3(0, 0.17, 0), new THREE.Vector3(0.06, 0.18, 0)]), this.bandMat);
    this.pebble = new THREE.Mesh(new THREE.IcosahedronGeometry(0.025, 0), mat(0x8a8580));
    g.add(this.band, this.pebble);
    return g;
  }

  makeBlowgun() {
    const g = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.75, 8).rotateX(Math.PI / 2), mat(0x6e8b3d));
    tube.position.set(-0.05, 0.05, -0.25);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 4, 8), mat(0xffd23f));
    ring.position.set(-0.05, 0.05, -0.55);
    g.add(tube, ring);
    return g;
  }

  makeBoomerang() {
    const g = new THREE.Group();
    const m = mat(0xc8782a);
    for (const s of [1, -1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.05), m);
      arm.position.set(s * 0.09, 0.06, -0.02);
      arm.rotation.y = s * 0.5;
      g.add(arm);
    }
    g.rotation.z = 0.3;
    return g;
  }

  makeCapacitor() {
    const g = new THREE.Group();
    this.capacitor = makeCapacitor();
    this.capacitor.scale.setScalar(0.6);
    this.capacitor.position.set(0, 0.07, -0.02);
    this.capacitor.rotation.set(-0.25, 0.4, 0); // un peu penché vers l'avant
    g.add(this.capacitor);
    return g;
  }

  makeCoax() {
    const g = new THREE.Group();
    const coil = makeCableCoil();
    coil.position.set(0, 0.03, 0.01);
    this.coaxEnd = makeCableEnd(0.13);
    this.coaxEnd.position.set(0, 0.0, -0.05);
    this.coaxEnd.rotation.x = -0.35; // le bout pend un peu vers le bas
    g.add(coil, this.coaxEnd);
    return g;
  }

  setWeapon(w) {
    this.weapon = w;
    for (const [k, mesh] of Object.entries(this.weapons)) mesh.visible = k === w;
  }

  setCharacter(key) {
    const ch = CHARACTERS[key];
    if (!ch) return;
    this.skin.color.setHex(ch.skin);
    this.sleeve.color.setHex(ch.sleeve ?? ch.top); // t-shirt : avant-bras couleur de peau
  }

  kick() { this.recoil = 1; }

  // state : { speed, charge, itemOut, visible, shake }
  //   itemOut : l'arme a quitté la main (boomerang en vol, condensateur lancé, bout du câble parti)
  //   shake : l'arme tremble (Tremblement)
  update(dt, { speed = 0, charge = 0, itemOut = false, visible = true, shake = false } = {}) {
    this.root.visible = visible;
    this.time += dt * (2 + speed * 1.3);
    const bob = Math.min(1, speed / 7);
    this.recoil = Math.max(0, this.recoil - dt * 6);
    const jitter = () => (shake ? (Math.random() - 0.5) : 0);
    // Câble : la main fouette vers l'avant au lieu de reculer
    const flick = this.weapon === 'coax' ? Math.sin(this.recoil * Math.PI) * 0.7 : 0;
    this.root.position.set(
      0.28 + Math.cos(this.time) * 0.012 * bob + jitter() * 0.03,
      -0.27 + Math.abs(Math.sin(this.time)) * 0.018 * bob - this.recoil * 0.02 + jitter() * 0.03,
      -0.55 + this.recoil * 0.08 - flick * 0.08);
    this.root.rotation.set(this.recoil * 0.15 - flick + jitter() * 0.12, jitter() * 0.12, jitter() * 0.2);

    if (this.weapon === 'slingshot') {
      // L'élastique se tend vers l'arrière avec la charge
      const pull = charge * 0.12;
      const pts = this.band.geometry.attributes.position;
      pts.setXYZ(1, 0, 0.17 - charge * 0.03, pull);
      pts.needsUpdate = true;
      this.pebble.position.set(0, 0.17 - charge * 0.03, pull);
    }
    if (this.weapon === 'boomerang') this.weapons.boomerang.visible = !itemOut;
    if (this.weapon === 'coax') this.coaxEnd.visible = !itemOut;
    if (this.weapon === 'capacitor') {
      this.inHand = itemOut ? 0 : Math.min(1, this.inHand + dt * 6);
      this.capacitor.visible = this.inHand > 0;
      this.capacitor.scale.setScalar(0.6 * this.inHand);
    }
  }
}
