// Un joueur distant (l'adversaire) : son avatar 3D et l'interpolation de ses positions.
//
// Interpolation : on garde les dernières positions reçues avec leur heure d'arrivée,
// et on affiche l'adversaire "dans le passé" (100 ms) en glissant en douceur
// entre deux positions reçues. Résultat : mouvement fluide même si le réseau saccade.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { CHARACTERS } from './characters.js';
import { buildAvatar, animateAvatar } from './avatar.js';

export class RemotePlayer {
  constructor(scene, id, characterKey) {
    this.id = id;
    this.scene = scene;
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
    this.group.clear();
    this.buildAvatar(characterKey);
  }

  buildAvatar(characterKey) {
    this.character = characterKey;
    this.parts = buildAvatar(characterKey);
    this.group.add(this.parts.root);
  }

  // Animation de marche (utilisée aussi par le clone de Gaspouille)
  animate(dt, speed, pitch = 0) {
    animateAvatar(this.parts, dt, speed, pitch);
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
    if (v) this.buffer = []; // évite de "glisser" depuis l'endroit de la mort jusqu'au spawn
  }

  update(dt = 1 / 60) {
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
    this.group.rotation.y = lerpAngle(a.yaw, c.yaw, k);
    // Vitesse au sol (pour animer la marche)
    const moved = Math.hypot(this.group.position.x - before.x, this.group.position.z - before.z);
    const speed = dt > 0 ? Math.min(12, moved / dt) : 0;
    this.speed = (this.speed ?? 0) * 0.8 + speed * 0.2;
    this.animate(dt, this.speed, a.pitch + (c.pitch - a.pitch) * k);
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
