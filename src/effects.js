// Effets visuels des attaques, faits de morceaux réalistes : fumée et feu simulés (fx/sprites.js), débris (fx/debris.js),
// traces et flaques (fx/decals.js), lumière (fx/lights.js), secousses de la caméra (fx/shake.js).
//
// Utilisation : effects.sparks(position, { … }), effects.explosion(position, rayon), effects.impact(…)…

import * as THREE from 'three';
import { room } from './map.js';
import { sprites, GLOW, STREAK, VAPOR, FIREBALL, DROP } from './fx/sprites.js';
import { debris } from './fx/debris.js';
import { decals } from './fx/decals.js';
import { lights } from './fx/lights.js';
import { shake } from './fx/shake.js';
import { usePhysics } from './fx/physics.js';
import { useSurfaces, prepareSurfaces, surfaceAt, CHIPS } from './fx/surfaces.js';
import { makeDart } from './weaponModels.js';

const UP = new THREE.Vector3(0, 1, 0);
const rand = (a, b) => a + Math.random() * (b - a);

// Direction au hasard autour de `dir` (spread : 0 = exactement dir, 1 = dans tous les sens)
function around(dir, spread) {
  return new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(spread).add(dir).normalize();
}

class Effects {
  init(scene, camera, arena) {
    sprites.init(scene);
    debris.init(scene);
    decals.init(scene);
    lights.init(scene, camera);
    usePhysics(arena.colliders);
    useSurfaces(() => arena.rooms.get(room.key)?.group);
    this.camera = camera;
    this.scene = scene;
    this.darts = [];
  }

  // Nouvelle salle : ses surfaces, et sa lumière d'ambiance pour ce que les lampes du jeu n'éclairent pas
  // (fumée, traces, gouttes)
  setRoom(r) {
    prepareSurfaces();
    const c = r.key === 'realRoom' ? [0.86, 0.79, 0.72] : [0.9, 0.9, 0.92];
    sprites.ambient.setRGB(...c);
    decals.light.value.setRGB(...c);
    this.clear();
  }

  update(dt) {
    lights.update(dt);
    sprites.update(dt, this.camera);
    debris.update(dt);
    decals.update(dt);
    shake.update(dt);
    this.updateDarts(dt);
  }

  // Entre deux manches : plus rien ne traîne
  clear() {
    sprites.clear();
    debris.clear();
    decals.clear();
    lights.clear();
    shake.level = 0;
    for (const d of this.darts) d.dart.removeFromParent();
    this.darts = [];
  }

  // Étincelles : traînées de métal en fusion qui retombent et rebondissent
  sparks(pos, { count = 20, speed = 5, dir = UP, spread = 1, color = 0xffc27a, life = 0.5, size = 0.004, gravity = 9.8, bounce = 0.35 } = {}) {
    for (let i = 0; i < count; i++) {
      sprites.add({
        kind: STREAK, pos, vel: around(dir, spread).multiplyScalar(speed * rand(0.3, 1.1)), color, size: size * rand(0.7, 1.4),
        life: life * rand(0.4, 1.3), gravity, bounce, drag: 0.7, stretch: 0.028, opacity: rand(1, 2.2),
      });
    }
  }

  // Fumée, vapeur ou poussière : quelques bouffées qui gonflent et se dispersent
  puff(pos, { count = 1, tint = 0xe9e7e2, size = 0.2, grow = 0.35, life = 1.4, opacity = 0.5, vel = null, rise = 0.25, spread = 0.1, frames = [4, 60], delay = 0, fadeIn = 0.03, drag = 1.6 } = {}) {
    for (let i = 0; i < count; i++) {
      const off = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(spread);
      const v = (vel ? vel.clone() : new THREE.Vector3()).addScaledVector(off, 2.2);
      v.y += rise * rand(0.6, 1.4);
      sprites.add({
        kind: VAPOR, pos: off.add(pos), vel: v, drag, color: tint, size: size * rand(0.7, 1.3), grow: grow * rand(0.7, 1.3), life: life * rand(0.75, 1.25),
        opacity, frames, spin: rand(-0.5, 0.5), delay: delay + i * 0.012, fadeIn, ease: (k) => 1 - (1 - k) ** 1.7,
      });
    }
  }

  // Éclair de lumière : halo visible + lampe qui éclaire la salle
  flash(pos, { color = 0xffffff, size = 0.5, life = 0.12, power = 30, glow = 1, reach = 12 } = {}) {
    sprites.add({ kind: GLOW, pos, color, size, life, opacity: glow, grow: size * 1.5 });
    if (power) lights.flash(pos, { color, power, life: life * 1.6, reach });
  }

  // Gouttes de liquide ; base : vitesse commune à toutes ; onHit(position, axe) quand l'une touche quelque chose
  drops(pos, { count = 10, speed = 3, dir = UP, spread = 1, base = null, color = 0xdfe8ee, size = 0.005, life = 1.2, opacity = 0.75, onHit = null, stretch = 0.02 } = {}) {
    for (let i = 0; i < count; i++) {
      const vel = around(dir, spread).multiplyScalar(speed * rand(0.3, 1.15));
      if (base) vel.add(base);
      sprites.add({
        kind: DROP, pos, vel, color, life, gravity: 9.8, opacity, stretch, bounce: 0,
        size: size * (0.5 + 1.6 * Math.random() ** 3), // surtout des petites, quelques grosses
        onHit: (p, axis) => { p.age = p.life; onHit?.(p.pos, axis); },
      });
    }
  }

  // Bulle de gaz qui monte dans un verre, sur `height` mètres
  bubble(pos, height) {
    sprites.add({ kind: DROP, pos, vel: new THREE.Vector3(0, 0.22, 0), color: 0xffffff, size: rand(0.003, 0.006), life: height / 0.22, opacity: 0.7, stretch: 0 });
  }

  // Petit arc électrique entre deux points : une ligne brisée qui ne dure qu'un instant
  arc(from, to, { color = 0x9cc4ff, size = 0.006, life = 0.05, jag = 0.16, parts = 9, glow = 1.6 } = {}) {
    const along = to.clone().sub(from), len = along.length();
    if (len < 1e-3) return;
    let last = from.clone();
    for (let i = 1; i <= parts; i++) {
      const p = from.clone().addScaledVector(along, i / parts);
      if (i < parts) p.add(new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(jag * len * 0.5));
      const half = p.clone().sub(last).multiplyScalar(0.5);
      sprites.add({ kind: STREAK, pos: last.clone().add(half), axis: half, color, size, life: life * rand(0.7, 1.3), opacity: glow });
      last = p;
    }
  }

  // Poussière et débris d'un tir qui frappe le décor. dir : direction du tir · strength : 1 = caillou lancé à fond
  impact(at, dir, { strength = 1, mark = 'dent', size = 0.07 } = {}) {
    const s = surfaceAt(at, dir), { point, normal, kind } = s;
    const out = dir.clone().normalize().reflect(normal).lerp(normal, 0.55).normalize();
    const hard = kind === 'metal' || kind === 'glass' || kind === 'tile';
    if (kind !== 'cloth') {
      debris.throw('chunk', point.clone().addScaledVector(normal, 0.02), {
        count: Math.round((hard ? 5 : 12) * strength), speed: 1 + 2.6 * strength, size: [0.004, kind === 'plaster' ? 0.018 : 0.011], colors: CHIPS[kind],
        dir: out, spread: 0.9, slim: kind === 'wood' ? 0.3 : 1,
      });
    }
    if (kind === 'metal') this.sparks(point, { count: Math.round(12 * strength), speed: 5, dir: out, spread: 0.8, life: 0.3 });
    if (kind === 'plaster' || kind === 'wood' || kind === 'tile') {
      this.puff(point.clone().addScaledVector(normal, 0.05), {
        count: 3, tint: kind === 'wood' ? 0xb89468 : 0xded6c6, size: 0.05 + 0.05 * strength, grow: 0.28, life: 0.9, opacity: 0.34, vel: normal.clone().multiplyScalar(0.7), rise: 0.05, spread: 0.03,
      });
    }
    if (!s.detail && mark) decals.mark(kind === 'plaster' && strength > 0.6 && mark === 'dent' ? 'chip' : mark, point, normal, size * rand(0.85, 1.2) * (kind === 'plaster' ? 1.6 : 1), { opacity: kind === 'metal' ? 0.55 : 0.95 });
    return s;
  }

  // Fléchette plantée : elle vibre un instant, et reste là quelques secondes
  stickDart(at, dir) {
    const { point } = surfaceAt(at, dir), dart = makeDart();
    dart.scale.setScalar(1.35);
    dart.position.copy(point).addScaledVector(dir.clone().normalize(), -0.118); // la pointe est entrée de quelques centimètres
    dart.lookAt(dart.position.clone().sub(dir));
    this.scene.add(dart);
    this.darts.push({ dart, rest: dart.quaternion.clone(), age: 0 });
    if (this.darts.length > 16) this.darts.shift().dart.removeFromParent();
  }

  updateDarts(dt) {
    this.darts = this.darts.filter((d) => {
      d.age += dt;
      const swing = Math.exp(-d.age * 9) * Math.sin(d.age * 95) * 0.16;
      d.dart.quaternion.copy(d.rest).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(swing, swing * 0.6, 0)));
      if (d.age < 15) return true;
      d.dart.removeFromParent();
      return false;
    });
  }

  // Tir arrêté par une pancarte : miettes de carton
  cardboard(at, dir) {
    const back = dir ? dir.clone().normalize().negate() : UP;
    debris.throw('chunk', at, { count: 9, speed: 2.2, size: [0.006, 0.02], colors: [0xc9a674, 0xb08a58], dir: back, slim: 0.4 });
    this.puff(at, { count: 2, tint: 0xcdb48c, size: 0.06, grow: 0.25, life: 0.6, opacity: 0.3 });
  }

  // Grosse explosion (obus de l'avion) : boule de feu du sol au plafond, poussière qui court au sol, gravats, suie
  explosion(pos, radius = 3) {
    const H = room.wallHeight, k = radius / 4;
    const centre = new THREE.Vector3(pos.x, H / 2, pos.z);
    sprites.blow(centre, radius * 0.8);
    // L'animation démarre vite puis la fumée traîne
    sprites.add({
      kind: FIREBALL, pos: centre, width: 4.5 * k * (H / 4), height: H / 2, life: 3.4, color: 0x4a4642, opacity: 1, fire: 1,
      frames: [0, 63], ease: (t) => (1 - (1 - t) ** 2.1), size: 1,
    });
    const low = new THREE.Vector3(pos.x, 0.5, pos.z);
    this.flash(low, { color: 0xffe2b0, size: 2.4 * k, life: 0.14, power: 0, glow: 1.6 });
    lights.flash(new THREE.Vector3(pos.x, 1.5, pos.z), { color: 0xff8a38, power: 48, life: 1.2, reach: 18, fade: 1.5 });
    for (let i = 0; i < 26; i++) { // poussière chassée tout autour, jusqu'au bord de l'explosion
      const a = (i / 26) * 6.283 + rand(-0.12, 0.12), d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      sprites.add({
        kind: VAPOR, pos: low.clone().addScaledVector(d, 0.7 * k).setY(rand(0.12, 0.4)), vel: d.multiplyScalar(radius * rand(2.6, 4.6)), drag: 4.2, gravity: -0.2, color: 0xa89c8c,
        size: rand(0.35, 0.6) * k, grow: 0.62 * k, life: rand(1.8, 3), opacity: 0.55, frames: [12, 62], spin: rand(-0.6, 0.6), fadeIn: 0.07, delay: rand(0, 0.05), ease: (t) => 1 - (1 - t) ** 1.7,
      });
    }
    // Fumée qui s'étale sous le plafond, puis se dissipe
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.283 + rand(-0.2, 0.2), d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      sprites.add({
        kind: VAPOR, pos: new THREE.Vector3(pos.x, H - rand(0.35, 0.75), pos.z).addScaledVector(d, rand(0.3, 1.6) * k), vel: d.multiplyScalar(rand(0.7, 1.7)), drag: 0.8, color: 0x57514b,
        size: rand(0.7, 1.1) * k, grow: 0.38, life: rand(2.6, 4.4), opacity: 0.55, frames: [10, 62], spin: rand(-0.3, 0.3), fadeIn: 0.5, delay: rand(0.3, 0.6), ease: (t) => 1 - (1 - t) ** 1.5,
      });
    }
    this.sparks(low, { count: 60, speed: 11, spread: 0.9, color: 0xff9238, life: 1.1, size: 0.007 });
    debris.throw('chunk', low, { count: 46, speed: 8.5, size: [0.015, 0.075], colors: [0x8f867a, 0x6b645b, 0xb7a996, 0x3a3632], spread: 0.95, rest: 12 });
    debris.throw('chunk', low, { count: 16, speed: 9, size: [0.03, 0.12], colors: [0xb98b5a, 0x8a6238], spread: 0.9, slim: 0.18, rest: 12 }); // échardes
    const floor = new THREE.Vector3(pos.x, 0, pos.z);
    decals.mark('burn', floor, UP, radius * 0.8, { life: 60, fadeIn: 0.7 });
    decals.mark('soot', floor, UP, radius * 1.5, { life: 60, opacity: 0.8, fadeIn: 0.9 });
    shake.add(pos, 1, radius * 4);
  }

  // Condensateur : claquement bleu-blanc, vapeur d'électrolyte, lambeaux d'aluminium et de papier
  capacitorBlast(pos, radius = 3) {
    this.flash(pos, { color: 0xdbe8ff, size: 0.8, life: 0.09, power: 24, glow: 2, reach: 12 });
    this.flash(pos, { color: 0xffb36b, size: 0.42, life: 0.2, power: 0, glow: 1.2 });
    for (let i = 0; i < 7; i++) this.arc(pos, pos.clone().add(around(UP, 1.6).multiplyScalar(rand(0.25, 0.75))), { life: 0.09, size: 0.006 });
    // Vapeur projetée dans tous les sens : dense au centre, de plus en plus fine jusqu'au bord de la zone touchée
    for (let i = 0; i < 30; i++) {
      const far = Math.random(), d = around(UP, 3);
      sprites.add({
        kind: VAPOR, pos: pos.clone().addScaledVector(d, 0.08), vel: d.multiplyScalar(radius * (0.5 + 3.4 * far)), drag: 5.2, gravity: -0.25 * (1 - far), color: 0xe9ebec, size: rand(0.14, 0.24), grow: 0.42 + 0.35 * far,
        life: rand(0.9, 1.5) * (1.25 - 0.5 * far), opacity: 0.62 - 0.36 * far, frames: [10, 62], spin: rand(-1, 1), fadeIn: 0.03, ease: (t) => 1 - (1 - t) ** 1.6,
      });
    }
    this.sparks(pos, { count: 42, speed: 8, spread: 1.4, color: 0xffc890, life: 0.55 });
    this.sparks(pos, { count: 18, speed: 6, spread: 1.6, color: 0xa9ceff, life: 0.25 });
    debris.throw('strip', pos, { count: 16, speed: 5.5, size: [0.03, 0.085], colors: [0xd8dbe0, 0xc6cad0, 0xb99a72, 0xcbb08a], spread: 1.6 });
    debris.throw('chunk', pos, { count: 12, speed: 7, size: [0.005, 0.016], colors: [0x23305f, 0x15171b, 0xd0d4da], spread: 1.5 });
    // Suie sur la surface la plus proche (sol, table ou mur)
    const near = surfaceAt(pos.clone().addScaledVector(UP, -Math.min(0.9, pos.y)), new THREE.Vector3(0, -1, 0));
    if (pos.y - near.point.y < 1.3) decals.mark('soot', near.point, near.normal, 1.3, { opacity: 0.75, life: 30, fadeIn: 0.25 });
    shake.add(pos, 0.45, radius * 2.4);
  }

  // Un joueur est touché : poussière de tissu, sans plus
  hitCloth(pos, dir, color = 0x8a8f98) {
    this.puff(pos, { count: 3, tint: new THREE.Color(color).lerp(new THREE.Color(0xd8d5cf), 0.55), size: 0.09, grow: 0.4, life: 0.6, opacity: 0.4, vel: dir?.clone().multiplyScalar(0.6), spread: 0.05 });
  }

  // Un joueur est éliminé : il part en fumée, dans une dernière décharge
  vanish(feet) {
    const c = feet.clone().setY(feet.y + 1);
    this.flash(c, { color: 0xcfe0ff, size: 1.1, life: 0.14, power: 60, glow: 1.4 });
    for (let i = 0; i < 9; i++) {
      const a = c.clone().add(new THREE.Vector3(rand(-0.25, 0.25), rand(-0.85, 0.75), rand(-0.25, 0.25)));
      this.arc(a, a.clone().add(around(UP, 1.8).multiplyScalar(rand(0.2, 0.5))), { life: 0.12 });
    }
    for (let y = 0.15; y < 1.9; y += 0.22) this.puff(c.clone().setY(feet.y + y), { count: 2, tint: 0xd9dadd, size: 0.26, grow: 0.42, life: 1.5, opacity: 0.62, spread: 0.14, rise: 0.35 });
    this.sparks(c, { count: 26, speed: 4, color: 0xbcd6ff, life: 0.6 });
  }

  // Nuage qui cache l'apparition ou le départ de quelque chose (enfant, perruque, chaise…)
  cloud(pos, size = 0.5, tint = 0xe4e2dd) {
    this.puff(pos, { count: 7, tint, size: size * 0.55, grow: size * 0.8, life: 0.9, opacity: 0.6, spread: size * 0.35, rise: 0.3 });
  }
}

export const effects = new Effects();
