// L'écharpe tricotée de Victor : un long ruban de laine à franges qui part de sa main gauche.
//
// Elle file droit devant en ondulant (out), s'enroule autour de l'adversaire attrapé et se tend (hooked), puis
// revient dans la main, toute molle, en tombant et en traînant par terre (back). Ce module ne fait que l'image et
// le mouvement ; qui est attrapé, c'est l'hôte qui le décide (abilities/victor.js).

import * as THREE from 'three';
import { Ribbon, Rope } from './cable.js';
import { fxImage } from './props.js';

const POINTS = 84, TAIL = 9, COIL = 40; // points du ruban ; bout qui pend de la main ; tours autour d'un joueur
const WIDTH = 0.21, FRINGE = 0.1;       // largeur du tricot, longueur des franges (m)
const HANGING = 0.24;                   // longueur du bout qui pend de la main (m)
const STRIPE = 0.34;                    // une rayure claire tous les 34 cm
const TURNS = 1.8;                      // tours autour du corps
const UP = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
const smooth = (k) => { const x = Math.min(1, Math.max(0, k)); return x * x * (3 - 2 * x); };

let wool = null, strands = null;
function knitted() {
  wool ??= new THREE.MeshStandardMaterial({
    map: fxImage('tricot.webp', { color: true, repeat: true }), normalMap: fxImage('tricot_relief.webp', { repeat: true }),
    color: new THREE.Color(1.6, 1.55, 1.5), roughness: 0.96, side: THREE.DoubleSide,
  });
  wool.userData.shared = true;
  return wool;
}

// Franges : des mèches de laine torsadées, découpées dans une image
function fringes() {
  if (strands) return strands;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = 256; c.height = 128;
  g.lineCap = 'round';
  for (let i = 0; i < 13; i++) {
    const x = 12 + i * 19.4, end = 6 + 22 * Math.abs(Math.sin(i * 7.3));
    for (const [width, color] of [[12, '#19191b'], [8, '#2b2b2e'], [3, '#404045']]) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, 134);
      g.bezierCurveTo(x + 5 * Math.sin(i * 3.1), 90, x - 9 * Math.sin(i * 5.7), 50, x + 7 * Math.sin(i * 2.3), end);
      g.stroke();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  strands = new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, roughness: 0.96, side: THREE.DoubleSide });
  strands.userData.shared = true;
  return strands;
}

// Charge les images d'avance : la première écharpe lancée est tout de suite en laine
export function prepareScarf() { knitted(); fringes(); }

export class ScarfRibbon {
  constructor(scene) {
    this.time = 0;
    this.points = Array.from({ length: POINTS }, () => new THREE.Vector3());
    this.wide = this.points.map(() => new THREE.Vector3(1, 0, 0)); // sens de la largeur en chaque point
    this.ribbon = new Ribbon(POINTS, WIDTH, knitted(), 5);
    this.ends = [0, 1].map(() => ({ ribbon: new Ribbon(4, WIDTH, fringes(), 5), points: Array.from({ length: 4 }, () => new THREE.Vector3()) }));
    this.group = new THREE.Group();
    for (const r of [this.ribbon, ...this.ends.map((e) => e.ribbon)]) { r.mesh.castShadow = true; r.mesh.receiveShadow = true; this.group.add(r.mesh); }
    this.loose = new Rope(POINTS - TAIL + 1, 1); // retour : l'écharpe molle
    this.group.visible = false;
    scene.add(this.group);
  }

  // Repère de la course : vers l'avant, sur le côté, vers le haut
  frame(a, b) {
    const along = b.clone().sub(a);
    const length = along.length();
    along.divideScalar(length || 1);
    const side = along.clone().cross(UP);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    return { along, side, up: side.clone().cross(along), length };
  }

  // Lancée : elle se déroule en ondulant ; les ondes courent vers le bout
  fly(dt, hand, tip) {
    this.time += dt;
    const { along, side, up, length } = this.frame(hand, tip), n = POINTS - TAIL, t = this.time;
    for (let i = 0; i <= n - 1; i++) {
      const k = i / (n - 1), p = this.points[TAIL + i], s = k * length;
      const grow = smooth(s / 2.2) * (0.35 + 0.65 * smooth((1 - k) * 4)); // calme dans la main, vive au milieu
      p.copy(hand).addScaledVector(along, s)
        .addScaledVector(up, grow * (0.13 * Math.sin(s * 3.1 - t * 32) + 0.045 * Math.sin(s * 6.7 - t * 47 + 1)) - 0.012 * Math.sin(Math.PI * k) * length)
        .addScaledVector(side, grow * 0.1 * Math.sin(s * 2.3 - t * 25 + 2));
      const turn = 0.35 + 0.95 * Math.sin(s * 1.5 - t * 15) * grow;
      this.wide[TAIL + i].copy(side).multiplyScalar(Math.cos(turn)).addScaledVector(up, Math.sin(turn));
    }
    this.finish(hand, side);
  }

  // Tendue entre la main et le joueur attrapé, enroulée autour de lui. body : { centre, yaw }, wrap : 0 à 1
  tie(dt, hand, body, wrap) {
    this.time += dt;
    const c = body.centre, main = POINTS - TAIL - COIL, t = this.time;
    const toHand = Math.atan2(hand.z - c.z, hand.x - c.x), start = toHand + Math.PI * 0.42; // elle passe sur le côté…
    const cos = Math.cos(body.yaw), sin = Math.sin(body.yaw);
    const around = (angle, y, out) => { // … puis tourne autour du corps, plus large que profond
      const x = Math.cos(angle), z = Math.sin(angle), lx = x * cos - z * sin, lz = x * sin + z * cos;
      const r = 1 / Math.hypot(lx / 0.3, lz / 0.215);
      return out.set(c.x + x * r, c.y + y, c.z + z * r);
    };
    for (let j = 0; j < COIL; j++) {
      const k = j / (COIL - 1), angle = start + wrap * TURNS * 6.283 * k, i = TAIL + main + j;
      // Les tours se croisent un peu, et chacun passe par-dessus le précédent
      around(angle, 0.1 - 0.2 * k * wrap + (0.045 + 0.05 * k) * Math.sin(angle + 1 + 2.4 * k), this.points[i]);
      this.points[i].addScaledVector(v.set(Math.cos(angle), 0, Math.sin(angle)), 0.03 * k);
      this.wide[i].set(Math.cos(angle) * 0.2 - Math.sin(angle) * 0.25 * Math.sin(angle * 0.5 + 1), 1, Math.sin(angle) * 0.2).normalize();
    }
    const from = this.points[TAIL + main], { side, up, length } = this.frame(hand, from);
    for (let i = 0; i < main; i++) {
      const k = i / main, p = this.points[TAIL + i], hum = Math.sin(Math.PI * k) * 0.02 * Math.sin(t * 70 + k * 9);
      p.lerpVectors(hand, from, k).addScaledVector(up, hum - Math.sin(Math.PI * k) * length * 0.012);
      this.wide[TAIL + i].copy(side).lerp(UP, smooth(k * 1.4)).normalize();
    }
    this.finish(hand, side, { tight: 0.72, coiled: true }); // tendu, le tricot se resserre
  }

  // Relâchée : elle revient dans la main. Renvoie false quand elle est rentrée
  comeBack(dt, hand, speed) {
    this.time += dt;
    const { loose } = this;
    if (!this.free) {
      this.free = true;
      const from = this.points.slice(TAIL - 1);
      let length = 0;
      for (let i = 1; i < from.length; i++) length += from[i].distanceTo(from[i - 1]);
      loose.length = length;
      loose.reset(from);
    }
    loose.length = Math.max(0.1, loose.length - speed * dt);
    loose.simulate(dt, { start: hand, drag: 2.2, solid: true, passes: 18 });
    const { side } = this.frame(hand, loose.points.at(-1));
    for (let i = TAIL; i < POINTS; i++) {
      this.points[i].copy(loose.points[i - TAIL + 1]);
      const turn = 0.9 * Math.sin(i * 0.23 - this.time * 9);
      this.wide[i].lerp(side.clone().multiplyScalar(Math.cos(turn)).addScaledVector(UP, Math.sin(turn)), Math.min(1, dt * 14)).normalize();
    }
    this.finish(hand, side);
    return loose.length > 0.3;
  }

  // Le bout qui pend de la main, les franges, et le dessin
  finish(hand, side, { tight = 1, coiled = false } = {}) {
    this.group.visible = true;
    for (let i = 0; i < TAIL; i++) {
      const k = 1 - i / (TAIL - 1); // 1 : le bout, 0 : dans le poing
      this.points[i].copy(hand).addScaledVector(UP, -HANGING * k).addScaledVector(side, 0.045 * k * k * Math.sin(this.time * 7 - k * 2));
      this.wide[i].copy(side).addScaledVector(UP, 0.02).normalize();
    }
    this.ribbon.draw(this.points, (i) => this.wide[i], {
      curl: (i) => (coiled && i >= POINTS - COIL ? 0.028 : 0.02 * Math.sin(i * 0.31 + this.time * 3) + (i < TAIL + 3 ? 0.03 : 0)), uvScale: STRIPE,
      shrink: (i) => (Math.abs(i - TAIL + 0.5) < 2 ? 0.42 : i < TAIL || (coiled && i > POINTS - COIL + 3) ? 1 : tight), // froissée dans le poing
    });
    for (const [e, i, next] of [[this.ends[0], 0, 1], [this.ends[1], POINTS - 1, POINTS - 2]]) {
      const out = this.points[i].clone().sub(this.points[next]).normalize();
      e.points.forEach((p, j) => {
        const k = j / 3;
        p.copy(this.points[i]).addScaledVector(out, k * FRINGE).addScaledVector(this.wide[i], 0.012 * k * Math.sin(this.time * 17 + i)).addScaledVector(UP, -0.03 * k * k);
      });
      e.ribbon.draw(e.points, () => this.wide[i], { uvScale: WIDTH });
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const r of [this.ribbon, ...this.ends.map((e) => e.ribbon)]) r.dispose();
  }
}
