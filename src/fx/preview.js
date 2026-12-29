// Ce qu'on voit d'une capacité avant de la lancer (réglage « Voir la trajectoire avant de lancer ») :
// son trajet en pointillés, la zone touchée au sol, la bande balayée, ou l'objet posé, en transparence.
// Lumière chaude si on peut la lancer, rouge s'il n'y a pas la place. Seul le joueur qui vise voit tout ça.

import * as THREE from 'three';
import { Glow } from './glow.js';
import { hasProp, prop } from './props.js';
import { FX_LAYER } from './sprites.js';

const WARM = 0xffcf96, RED = 0xff5a42;
const PIECES = 80;          // morceaux du ruban en pointillés
const APPEAR = 30;          // vitesse à laquelle le trajet se dessine (m/s)
const EDGE = 0.96;          // place du bord dans les formes au sol (elles dépassent un peu, pour le halo)
const LIFT = 0.014;         // au-dessus du sol, pour ne pas se mélanger avec lui

// s : mètres depuis le départ. Les tirets avancent vers la cible.
const DASHES = `
  float d = abs(vUv.x * 2.0 - 1.0), s = vUv.y, u = fract(s * 2.2 - uTime * 1.5);
  float dash = smoothstep(0.0, 0.12, u) * smoothstep(0.66, 0.54, u);
  float shown = smoothstep(0.25, 1.1, s) * smoothstep(0.0, 0.4, uShown - s);
  return (exp(-d * d * 34.0) * (0.22 + 0.95 * dash) + exp(-d * 4.2) * 0.2) * smoothstep(1.0, 0.75, d) * shown;`;
// Cercle : bord net, voile léger, et de petits repères qui tournent
const RING = `
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p), a = atan(p.y, p.x) / 6.2832, metres = (r - ${EDGE}) * uRadius;
  float edge = exp(-abs(metres) * 48.0) + exp(-abs(metres) * 9.0) * 0.22, inside = step(r, ${EDGE});
  float ticks = inside * smoothstep(${EDGE} - 0.1, ${EDGE} - 0.09, r) * smoothstep(0.1, 0.06, abs(fract(a * 24.0 - uTime * 0.25) - 0.5));
  return edge * 0.95 + inside * (0.06 + 0.1 * r * r) + ticks * 0.4;`;
// Bande : deux bords et des chevrons qui filent vers le bout
const LANE = `
  float d = abs(vUv.x * 2.0 - 1.0), z = vUv.y * uLength;
  float edge = exp(-abs(d - ${EDGE}) * uWidth * 24.0), arrow = fract(z * 0.7 + d * 0.32 - uTime * 0.9);
  arrow = smoothstep(0.0, 0.06, arrow) * smoothstep(0.2, 0.1, arrow);
  return (edge * 0.8 + step(d, ${EDGE}) * (0.05 + 0.24 * arrow)) * smoothstep(0.0, 0.7, z) * smoothstep(0.0, 0.25, uLength - z);`;
// Objet en transparence : ses arêtes, et un voile léger sur ses faces
const GHOST = `
  vec3 n = normalize(vSide);
  float rim = 1.0 - abs(dot(n, normalize(vEye))), edge = smoothstep(0.03, 0.35, length(fwidth(n)));
  return rim * rim * 0.3 + edge * 0.6 + 0.07;`;

export class Preview {
  constructor(scene) {
    this.scene = scene;
    this.time = 0;
    this.group = null; // fabriqué à la première visée
  }

  build() {
    this.group = new THREE.Group();
    this.trail = new Trail();
    this.ring = new Glow(new THREE.PlaneGeometry(2 / EDGE, 2 / EDGE).rotateX(-Math.PI / 2), WARM, RING, { cover: 0.88, through: 0.35, uniforms: { uRadius: { value: 1 } } });
    this.lane = new Glow(new THREE.PlaneGeometry(1 / EDGE, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), WARM, LANE, { cover: 0.88, through: 0.3, uniforms: { uWidth: { value: 1 }, uLength: { value: 1 } } });
    this.group.add(this.trail.glow, this.ring, this.lane);
    this.scene.add(this.group);
  }

  // shapes (tout est facultatif) :
  //   path    points du trajet, du lanceur jusqu'à l'arrivée
  //   spot    { at, radius } : zone touchée, posée au sol ou sur un meuble
  //   lane    { from, yaw, length, width } : bande balayée au sol
  //   ghost   { name, at, yaw } : objet posé (nom dans fx/props.js)
  //   blocked pas la place de le lancer
  show(shapes, eye, dt) {
    if (!this.group) this.build();
    const { path, spot, lane, ghost, blocked = false } = shapes, color = blocked ? RED : WARM;
    if (!this.group.visible) this.time = 0; // une nouvelle visée : le trajet se redessine depuis la main
    this.group.visible = true;
    this.time += dt;
    this.trail.glow.visible = !!path && path.length > 1;
    if (this.trail.glow.visible) this.trail.draw(path, eye, this.time, color);
    this.place(this.ring, !!spot, color, () => {
      this.ring.position.set(spot.at.x, spot.at.y + LIFT, spot.at.z);
      this.ring.scale.set(spot.radius, 1, spot.radius);
      this.ring.set('uRadius', spot.radius);
    });
    this.place(this.lane, !!lane, color, () => {
      this.lane.position.set(lane.from.x, lane.from.y + LIFT, lane.from.z);
      this.lane.rotation.y = lane.yaw;
      this.lane.scale.set(lane.width, 1, lane.length);
      this.lane.set('uWidth', lane.width);
      this.lane.set('uLength', lane.length);
    });
    this.placeGhost(ghost, color);
  }

  place(glow, on, color, set) {
    glow.visible = on;
    if (!on) return;
    set();
    glow.time = this.time;
    glow.fade = Math.min(1, this.time * 6);
    glow.shared.uColor.value.set(color);
  }

  placeGhost(ghost, color) {
    if (this.shape && this.shape.name !== ghost?.name) this.shape.root.visible = false;
    if (!ghost || !hasProp(ghost.name)) return;
    if (this.shape?.name !== ghost.name) {
      this.shape?.root.removeFromParent();
      this.shape = { name: ghost.name, root: outline(prop(ghost.name)) };
      this.group.add(this.shape.root);
    }
    const { root } = this.shape;
    root.visible = true;
    root.position.copy(ghost.at);
    root.rotation.y = ghost.yaw;
    for (const glow of root.lights) glow.shared.uColor.value.set(color);
  }

  hide() { if (this.group) this.group.visible = false; }
}

// Ruban en pointillés, toujours tourné vers la caméra, qui s'élargit avec la distance pour rester lisible de loin
const tangent = new THREE.Vector3(), look = new THREE.Vector3(), side = new THREE.Vector3(), at = new THREE.Vector3();

class Trail {
  constructor() {
    const g = new THREE.BufferGeometry(), index = [];
    this.position = new THREE.BufferAttribute(new Float32Array((PIECES + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.uv = new THREE.BufferAttribute(new Float32Array((PIECES + 1) * 4), 2).setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < PIECES; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    g.setAttribute('position', this.position);
    g.setAttribute('uv', this.uv);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((PIECES + 1) * 6), 3)); // inutile ici, mais attendue par le programme
    g.setIndex(index);
    this.glow = new Glow(g, WARM, DASHES, { cover: 0.88, through: 0.45, order: 9, uniforms: { uShown: { value: 0 } } });
    for (const mesh of this.glow.children) mesh.frustumCulled = false;
    this.points = Array.from({ length: PIECES + 1 }, () => new THREE.Vector3());
  }

  draw(path, eye, time, color) {
    // Le même nombre de points à intervalles réguliers, quel que soit le trajet
    const far = [0];
    for (let i = 1; i < path.length; i++) far.push(far[i - 1] + path[i].distanceTo(path[i - 1]));
    const length = far.at(-1), P = this.points;
    for (let i = 0, k = 1; i <= PIECES; i++) {
      const s = (length * i) / PIECES;
      while (k < path.length - 1 && far[k] < s) k++;
      P[i].lerpVectors(path[k - 1], path[k], THREE.MathUtils.clamp((s - far[k - 1]) / (far[k] - far[k - 1] || 1), 0, 1));
    }
    for (let i = 0; i <= PIECES; i++) {
      tangent.subVectors(P[Math.min(i + 1, PIECES)], P[Math.max(i - 1, 0)]);
      side.crossVectors(tangent, look.subVectors(eye, P[i])).normalize().multiplyScalar(0.03 + 0.0065 * look.length());
      for (const s of [-1, 1]) {
        const v = 2 * i + (s > 0 ? 1 : 0);
        at.copy(P[i]).addScaledVector(side, s);
        this.position.setXYZ(v, at.x, at.y, at.z);
        this.uv.setXY(v, (s + 1) / 2, (length * i) / PIECES);
      }
    }
    this.position.needsUpdate = this.uv.needsUpdate = true;
    this.glow.time = time;
    this.glow.set('uShown', time * APPEAR);
    this.glow.shared.uColor.value.set(color);
  }
}

// Remplace chaque morceau d'un objet par ses contours lumineux. Un premier passage invisible note ce qui est
// devant : on ne voit pas l'intérieur de l'objet ni son dos, qui s'ajouteraient les uns aux autres.
function outline(object) {
  const root = new THREE.Group(), front = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
  root.lights = [];
  object.updateMatrixWorld(true);
  object.traverse((o) => {
    if (!o.isMesh) return;
    const glow = new Glow(o.geometry, WARM, GHOST, { cover: 0.35 }), mask = new THREE.Mesh(o.geometry, front);
    mask.layers.set(FX_LAYER);
    mask.renderOrder = 6; // juste avant la lueur (7)
    glow.add(mask);
    o.matrixWorld.decompose(glow.position, glow.quaternion, glow.scale);
    root.add(glow);
    root.lights.push(glow);
  });
  return root;
}
