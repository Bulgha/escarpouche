// Jet de liquide : un filet lancé en arc, lisse au départ, qui ondule, s'amincit puis se casse en gouttes.
//
// Le filet est une suite de tranches de liquide lancées l'une après l'autre. Chacune vole librement : le jet se
// courbe donc tout seul quand on tourne. Il est dessiné comme un ruban tourné vers la caméra, éclairé comme un cylindre d'eau.

import * as THREE from 'three';
import { FX_LAYER } from './sprites.js';
import { SHINE } from './environment.js';
import { room } from '../map.js';

const RATE = 90;       // tranches par seconde
const LIFE = 1.6;      // durée de vol au plus (s)
const MAX = Math.ceil(RATE * LIFE) + 4;
const GRAVITY = 9.8;
const ENVELOPE = 4;    // largeur du ruban, en rayons : le filet et ses gouttes bougent dedans

const VERTEX = /* glsl */`
  attribute vec3 aAxis;
  attribute vec4 aSlice; // côté (-1 ou 1), distance le long du filet, âge, en vol ou non
  uniform float uRadius;
  varying vec4 vSlice;
  varying float vFar, vRadius;
  void main() {
    vec4 view = viewMatrix * vec4(position, 1.0);
    vec3 axis = mat3(viewMatrix) * aAxis;
    vec3 side = normalize(cross(axis, view.xyz) + vec3(1e-6));
    vRadius = uRadius * (1.0 + 0.7 * smoothstep(0.0, 1.0, aSlice.z));
    view.xyz += side * aSlice.x * vRadius * ${ENVELOPE.toFixed(1)};
    vSlice = aSlice;
    vFar = -view.z;
    gl_Position = projectionMatrix * view;
  }`;

const FRAGMENT = /* glsl */`
  uniform vec3 uColor;
  uniform float uOpacity, uNear;
  varying vec4 vSlice;
  varying float vFar, vRadius;
  ${SHINE}
  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }

  // Un filet : couleur prémultipliée et opacité. x : place en travers, en rayons · wave : irrégularités le long du filet
  vec4 strand(float x, float width, float wave) {
    float s = x / max(width, 0.001), soft = fwidth(s) + 0.05;
    float inside = 1.0 - smoothstep(1.0 - soft, 1.0 + soft * 0.3, abs(s));
    if (inside <= 0.0) return vec4(0.0);
    float h = sqrt(max(0.0, 1.0 - s * s));
    // Reflets des plafonniers : par éclats, là où la surface du liquide est bien tournée
    float glint = pow(max(0.0, 1.0 - abs(s + 0.45 - wave * 0.5) * 3.4), 3.0) * smoothstep(0.5, 0.85, wave);
    // Un cylindre d'eau assombrit ses bords et laisse passer le jour au milieu
    float a = uOpacity * mix(0.95, 0.42, h * h) * inside;
    return vec4(screen(uColor * (0.42 + 0.62 * h) * (0.85 + 0.3 * wave)) * a + shine(vec3(1.0, 0.97, 0.88) * glint * 0.9) * inside, a);
  }

  void main() {
    if (vSlice.w < 0.999) discard;
    float x = vSlice.x * ${ENVELOPE.toFixed(1)}, along = vSlice.y, age = vSlice.z;
    float broken = smoothstep(0.12, 0.62, age);
    // Les gouttes naissent là où le filet se pince ; le motif voyage avec le liquide
    float beads = noise(along * 8.0) * 0.75 + noise(along * 19.0) * 0.5;
    float width = mix(1.0 + 0.12 * (noise(along * 22.0) - 0.5), smoothstep(0.42, 0.95, beads) * 1.5, broken);
    float sway = (noise(along * 1.9) - 0.5) * 3.6 * broken;
    vec4 color = strand(x - sway, width, noise(along * 13.0 + 3.0));
    // Un second filet, plus fin, tourne autour du premier
    float beads2 = noise(along * 11.0 + 40.0), sway2 = sin(along * 7.0) * mix(0.5, 1.6, broken) + (noise(along * 2.3 + 9.0) - 0.5) * 4.4 * broken;
    vec4 thin = strand(x - sway2, mix(0.42, smoothstep(0.45, 0.9, beads2) * 0.95, broken), noise(along * 17.0 + 70.0));
    color += thin * (1.0 - color.a);
    color *= smoothstep(uNear, uNear + 0.45, vFar);
    if (color.a + color.r < 0.004) discard;
    gl_FragColor = color;
  }`;

export class Jet {
  // color, opacity : aspect du liquide · radius : rayon au départ (m) · near : invisible plus près que ça de la caméra
  constructor(scene, { color, radius = 0.012, opacity = 0.7, near = 0.1 }) {
    this.slices = []; // de la plus récente à la plus ancienne
    this.clock = 0;
    this.count = 0;
    const g = new THREE.BufferGeometry(), index = [];
    this.attributes = {};
    for (const [name, size] of [['position', 3], ['aAxis', 3], ['aSlice', 4]]) {
      this.attributes[name] = new THREE.BufferAttribute(new Float32Array(MAX * 2 * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, this.attributes[name]);
    }
    for (let i = 0; i < MAX - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uRadius: { value: radius }, uNear: { value: near } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(FX_LAYER);
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  get flying() { return this.slices.some((s) => !s.hit); }

  // aim : { origin, vel } tant que le liquide sort, null sinon · bodies : joueurs sur le trajet [{ feet, r, h }]
  // onHit(position, vitesse, joueur touché ou null) à chaque tranche qui s'arrête
  update(dt, aim, colliders, bodies = [], onHit = null) {
    const steps = Math.max(1, Math.ceil(dt * 75));
    for (const s of this.slices) {
      s.age += dt;
      for (let i = 0; i < steps && !s.hit; i++) this.fly(s, dt / steps, colliders, bodies, onHit);
    }
    while (this.slices.length && (this.slices.at(-1).age > LIFE || this.slices.at(-1).hit)) this.slices.pop();
    if (aim) this.emit(dt, aim); else this.last = null;
    this.draw(aim);
  }

  emit(dt, { origin, vel }) {
    const from = this.last ?? { origin, vel };
    this.clock += dt;
    const n = Math.floor(this.clock * RATE);
    this.clock -= n / RATE;
    for (let i = n - 1; i >= 0; i--) {
      const late = this.clock + i / RATE, k = 1 - Math.min(1, late / dt), t = this.count / RATE; // partie il y a `late` secondes
      const v = from.vel.clone().lerp(vel, k);
      v.x += Math.sin(t * 61) * 0.07 + Math.sin(t * 23) * 0.09; // le débit n'est jamais parfaitement droit
      v.y += Math.sin(t * 47 + 1) * 0.1;
      v.z += Math.cos(t * 53) * 0.07 + Math.cos(t * 19) * 0.09;
      const pos = from.origin.clone().lerp(origin, k).addScaledVector(v, late);
      v.y -= GRAVITY * late;
      this.slices.unshift({ pos, vel: v, age: late, id: this.count++, hit: false });
    }
    if (this.slices.length > MAX - 1) this.slices.length = MAX - 1;
    this.last = { origin: origin.clone(), vel: vel.clone() };
  }

  fly(s, dt, colliders, bodies, onHit) {
    s.vel.y -= GRAVITY * dt;
    s.pos.addScaledVector(s.vel, dt);
    const { pos } = s;
    const body = bodies.find((b) => Math.hypot(pos.x - b.feet.x, pos.z - b.feet.z) < b.r && pos.y > b.feet.y && pos.y < b.feet.y + b.h);
    if (!body && pos.y > 0.01 && pos.y < room.wallHeight && !colliders.some((c) => c.containsPoint(pos))) return;
    s.hit = true;
    onHit?.(pos, s.vel, body ?? null);
  }

  draw(aim) {
    const { position, aAxis, aSlice } = this.attributes, metres = 12 / RATE;
    // Le filet reste attaché à son départ : une tranche de plus, au point de sortie
    const chain = aim ? [{ pos: aim.origin, vel: aim.vel, age: 0, id: this.count, hit: false }, ...this.slices] : this.slices;
    chain.forEach((s, i) => {
      const next = chain[i + 1], live = !s.hit && (!next || !next.hit || next.id === s.id - 1) ? 1 : 0;
      for (let side = 0; side < 2; side++) {
        const k = i * 2 + side;
        position.setXYZ(k, s.pos.x, s.pos.y, s.pos.z);
        aAxis.setXYZ(k, s.vel.x, s.vel.y, s.vel.z);
        aSlice.setXYZW(k, side * 2 - 1, s.id * metres, s.age, live);
      }
    });
    this.mesh.visible = chain.length > 1;
    this.mesh.geometry.setDrawRange(0, Math.max(0, chain.length - 1) * 6);
    position.needsUpdate = aAxis.needsUpdate = aSlice.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
