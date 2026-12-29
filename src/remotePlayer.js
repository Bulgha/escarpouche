// Un joueur distant (adversaire ou coéquipier) : son avatar 3D et l'interpolation de ses positions.
//
// Interpolation : on garde les dernières positions reçues avec leur heure d'arrivée,
// et on affiche le joueur "dans le passé" (100 ms) en glissant en douceur
// entre deux positions reçues. Résultat : mouvement fluide même si le réseau saccade.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { CHARACTERS } from './characters.js';
import { hasModel } from './models.js';
import { buildAvatar, animateAvatar, setAvatarWeapon, setAvatarWeaponVisible, playShot } from './avatar.js';
import { filament } from './fx/icons.js';

export class RemotePlayer {
  constructor(scene, id, characterKey, weapon = 'slingshot') {
    this.id = id;
    this.scene = scene;
    this.weapon = weapon;
    this.buffer = []; // { time, pos: Vector3, yaw, pitch }
    this.alive = true;
    this.group = new THREE.Group();
    this.buildAvatar(characterKey);
    this.group.visible = false; // invisible tant qu'on n'a rien reçu
    scene.add(this.group);
  }

  // Change l'apparence si le joueur a choisi un autre personnage
  setCharacter(characterKey) {
    if (characterKey === this.character || !CHARACTERS[characterKey]) return;
    this.buildAvatar(characterKey);
  }

  buildAvatar(characterKey) {
    if (this.parts) this.group.remove(this.parts.root);
    this.character = characterKey;
    this.parts = buildAvatar(characterKey, this.weapon);
    this.group.add(this.parts.root);
    if (this.marker) this.group.add(this.marker);
    if (this.sign) this.setSign(this.sign);
  }

  setWeapon(weapon) {
    this.weapon = weapon;
    setAvatarWeapon(this.parts, weapon);
    setAvatarWeaponVisible(this.parts, true);
  }

  // Geste de tir quand ce joueur tire (le boomerang quitte la main jusqu'à son retour).
  // 'throw' : simple geste de lancer, de la main gauche (écharpe de Victor, bouteille de Julien…)
  playShot(weapon) {
    playShot(this.parts, weapon);
    if (weapon === 'boomerang') setTimeout(() => setAvatarWeaponVisible(this.parts, false), 70);
    if (weapon === 'capacitor') { // il lance son condensateur… et en reprend un autre
      setTimeout(() => setAvatarWeaponVisible(this.parts, false), 70);
      setTimeout(() => this.weaponBack(), 560);
    }
    if (weapon === 'coax') { // le bout du câble quitte la main pendant le coup de fouet (voir weapons.js)
      const end = this.parts.weapon?.getObjectByName('cableEnd');
      if (end) { end.visible = false; setTimeout(() => { end.visible = true; }, 450); }
    }
  }
  weaponBack() { setAvatarWeaponVisible(this.parts, this.pose !== 'tied' && !this.sign); }

  // Pancarte tenue à deux mains (Manifestation de Mael), ou null quand il la baisse et reprend son arme
  setSign(sign) {
    if (this.sign !== sign) this.sign?.removeFromParent();
    this.sign = sign;
    if (sign) this.parts.root.add(sign);
    if (this.parts.grip) this.parts.grip.sign = sign;
    this.weaponBack();
  }

  // Ce que font ses mains : holding, tug (écharpe de Victor), shaking (Tremblement de Gilles)
  setHands(state) { if (this.parts.grip) Object.assign(this.parts.grip, state); }

  // Main gauche (d'où part l'écharpe), dans la salle
  leftHand() {
    const hand = this.parts.root.getObjectByName('hand_L');
    if (!hand) return null;
    hand.updateWorldMatrix(true, false);
    return hand.localToWorld(new THREE.Vector3(0, 0.05, -0.02));
  }

  // Attitude imposée par une capacité : 'tied' (ligoté), 'asleep' (endormi), 'frozen' (figé) ou null
  setPose(pose) {
    if (this.parts.grip) this.parts.grip.pose = pose;
    if (pose === this.pose) return;
    this.pose = pose;
    this.weaponBack();
  }

  // Petit repère au-dessus de la tête, à la couleur de l'équipe (2c2, 3c3), ou null pour l'enlever
  setMarker(color) {
    if (this.marker) { this.group.remove(this.marker); this.marker.material.dispose(); this.marker = null; }
    if (color == null) return;
    this.marker = filament('team', { color: new THREE.Color(color).getStyle(), height: 0.26, through: false });
    this.marker.position.y = 2.12;
    this.group.add(this.marker);
  }

  // Animation de marche
  animate(dt, speed, pitch = 0, dir = 1) {
    animateAvatar(this.parts, dt, speed, pitch, dir);
  }

  // Appelé à chaque message "state" reçu
  pushState(msg) {
    this.buffer.push({
      time: performance.now() / 1000,
      pos: new THREE.Vector3(...msg.p),
      yaw: msg.yaw,
      pitch: msg.pitch,
    });
    if (this.buffer.length > 30) this.buffer.shift();
    this.group.visible = this.alive;
  }

  // Dernière position reçue (utilisée par l'hôte pour vérifier les touches)
  get latestPos() {
    return this.buffer.length ? this.buffer[this.buffer.length - 1].pos : null;
  }

  setAlive(v) {
    this.alive = v;
    this.group.visible = v && this.buffer.length > 0;
    if (v) { this.buffer = []; this.weaponBack(); } // évite de "glisser" depuis l'endroit de la mort jusqu'au spawn
  }

  update(dt = 1 / 60) {
    // Le modèle animé vient de finir de charger : on remplace la forme simple
    if (this.parts.simple && hasModel(this.character)) this.buildAvatar(this.character);
    setAvatarWeapon(this.parts, this.weapon); // … et son arme aussi
    if (this.marker) this.marker.position.y = 2.12 + Math.sin(performance.now() / 420) * 0.025;

    const b = this.buffer;
    if (b.length === 0) return;
    const before = this.group.position.clone();
    const renderTime = performance.now() / 1000 - CONFIG.network.interpDelay;

    // Trouver les deux états qui encadrent renderTime
    let a = b[0], c = b[0];
    for (let i = 0; i < b.length - 1; i++) {
      if (b[i].time <= renderTime && b[i + 1].time >= renderTime) { a = b[i]; c = b[i + 1]; break; }
      if (b[i + 1].time < renderTime) { a = c = b[i + 1]; }
    }
    const span = c.time - a.time;
    const k = span > 0 ? (renderTime - a.time) / span : 1;

    this.group.position.lerpVectors(a.pos, c.pos, k);
    const yaw = lerpAngle(a.yaw, c.yaw, k);
    this.group.rotation.y = yaw;
    // Vitesse au sol (pour animer la marche) et sens : on recule si on va à l'opposé du regard
    const dx = this.group.position.x - before.x, dz = this.group.position.z - before.z;
    const moved = Math.hypot(dx, dz);
    const speed = dt > 0 ? Math.min(12, moved / dt) : 0;
    this.speed = (this.speed ?? 0) * 0.8 + speed * 0.2;
    const forward = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
    if (moved > 1e-4) this.dir = forward < -0.3 * moved ? -1 : 1;
    this.pitch = a.pitch + (c.pitch - a.pitch) * k; // visée haut/bas (sert aussi au jet de Julien)
    this.animate(dt, this.speed, this.pitch, this.dir ?? 1);
  }

  dispose() {
    this.scene.remove(this.group);
  }
}

// Interpolation d'angle par le chemin le plus court (évite les tours complets)
function lerpAngle(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}
