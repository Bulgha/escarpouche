// Capacité A de Hugues : Générateur. Un gros appareil posé au sol (il bloque joueurs et projectiles) qui envoie
// en continu un signal électrique droit devant lui, jusqu'au premier mur.
//
// Le signal sort des deux bornes et se propage comme une onde électromagnétique : une composante ondule de haut en
// bas, l'autre de gauche à droite, en phase. Elles remplissent exactement la zone touchée, bordée d'une lueur au sol.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { sfx } from '../audio.js';
import { effects } from '../effects.js';
import { sameTeam } from '../teams.js';
import { hasProp, prop } from '../fx/props.js';
import { sprites, FX_LAYER, GLOW } from '../fx/sprites.js';
import { SHINE } from '../fx/environment.js';
import { lights } from '../fx/lights.js';
import { decals } from '../fx/decals.js';
import { shake } from '../fx/shake.js';
import { surfaceAt } from '../fx/surfaces.js';
import { disposeTree, forward, rightOf, supportUnder, clearPath } from './common.js';

const G = CONFIG.characters.hugues.generator;
const KID = CONFIG.characters.gaspouille.kid;
const UP = new THREE.Vector3(0, 1, 0);
const WAVE = 2.5, SPEED = 15;            // onde : radians par mètre, radians par seconde
const AXIS = 1.2;                        // hauteur du milieu du signal
const AMPLITUDE = [0.92, 1.0];           // composante verticale, composante horizontale (m)
const TERMINAL = [0.105, 0.395];         // bornes de sortie : écart au milieu, hauteur
const HEIGHT = 0.45, LAND = 0.17;        // posé au sol : il tombe de 45 cm en 0,17 s (l'instant du choc dans le son « place »)
const BLUE = 0x8fb0ff;
const rand = (a, b) => a + Math.random() * (b - a);

// Forme de l'onde, la même que dans le programme de la carte graphique ci-dessous.
// z : distance devant l'appareil · part : 0 = verticale, 1 = horizontale
function wavePoint(z, part, time, length, out) {
  const open = THREE.MathUtils.smoothstep(z, 0, 1.3), s = Math.sin(z * WAVE - time * SPEED) * open;
  const x = (part ? AMPLITUDE[1] * s : 0) + TERMINAL[0] * (part ? 1 : -1) * (1 - open);
  return out.set(x, THREE.MathUtils.lerp(TERMINAL[1], AXIS, open) + (part ? 0 : AMPLITUDE[0] * s), -(G.size[2] / 2 + z));
}

const PIECES = 220; // morceaux d'un ruban
const SIGNAL_VERTEX = /* glsl */`
  attribute vec4 aAt; // place le long du signal (0 à 1), bord (-1 ou 1), composante, ruban (0 : filament, 1 : filament plus fin, 2 : halo)
  uniform float uTime, uLength, uFront, uStart;
  varying float vRibbon, vEdge, vAcross, vAlong, vFar, vCut;
  float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)) - 0.5; }
  // Le filament se tord sans cesse, sans à-coup : on glisse d'un tirage au hasard au suivant
  float shiver(float z, float seed) {
    float t = uTime * 13.0, i = floor(t), f = fract(t);
    return mix(noise(z + hash(i + seed) * 400.0), noise(z + hash(i + 1.0 + seed) * 400.0), f * f * (3.0 - 2.0 * f));
  }
  vec3 path(float z) {
    float thin = step(0.5, aAt.w), calm = step(1.5, aAt.w); // le halo suit l'onde sans se tordre
    float open = smoothstep(0.0, 1.3, z), s = sin(z * ${WAVE.toFixed(2)} - uTime * ${SPEED.toFixed(1)}) * open, side = aAt.z * 2.0 - 1.0;
    vec3 p = vec3(aAt.z * s * ${AMPLITUDE[1].toFixed(2)} + ${TERMINAL[0].toFixed(3)} * side * (1.0 - open),
      mix(${TERMINAL[1].toFixed(3)}, ${AXIS.toFixed(2)}, open) + (1.0 - aAt.z) * s * ${AMPLITUDE[0].toFixed(2)}, -(uStart + z));
    float seed = aAt.z * 7.0 + thin * 31.0, wild = (0.035 + 0.09 * thin) * (1.0 - calm) * smoothstep(0.0, 0.5, z);
    p.x += (shiver(z * 3.1, seed) + 0.45 * shiver(z * 11.0, seed + 3.0)) * wild * 2.0;
    p.y += (shiver(z * 2.7, seed + 11.0) + 0.45 * shiver(z * 12.0, seed + 5.0)) * wild * 2.0;
    return p;
  }
  vec3 at(float z) { return (modelMatrix * vec4(path(z), 1.0)).xyz; }
  void main() {
    float z = aAt.x * uLength, piece = uLength / ${PIECES.toFixed(1)};
    vec3 centre = at(z), eye = normalize(cameraPosition - centre);
    // Morceaux d'avant et d'après, tels que la caméra les voit
    vec3 a = centre - at(z - piece), b = at(z + piece) - centre;
    a -= eye * dot(a, eye);
    b -= eye * dot(b, eye);
    float la = length(a) + 1e-5, lb = length(b) + 1e-5, turn = acos(clamp(dot(a, b) / (la * lb), -1.0, 1.0));
    vec3 side = normalize(cross(a / la + b / lb, eye) + vec3(1e-6));
    // Dans un virage plus serré que sa largeur, un ruban se replierait sur lui-même : il s'amincit
    float wide = min(aAt.w > 1.5 ? 0.15 : 0.07, 0.5 * (la + lb) / max(turn, 1e-3));
    vec4 view = viewMatrix * vec4(centre + side * aAt.y * wide, 1.0);
    vEdge = aAt.y;
    vAcross = aAt.y * wide;
    vRibbon = aAt.w;
    vAlong = z;
    vCut = uFront - z;
    vFar = -view.z;
    gl_Position = projectionMatrix * view;
  }`;
const SIGNAL_FRAGMENT = /* glsl */`
  uniform float uTime, uFade;
  varying float vRibbon, vEdge, vAcross, vAlong, vFar, vCut;
  ${SHINE}
  void main() {
    if (vCut < 0.0) discard;
    float d = abs(vAcross), beat = 0.72 + 0.28 * sin(vAlong * 5.0 - uTime * 31.0) * sin(vAlong * 1.7 + uTime * 9.0);
    float halo = max(0.0, 1.0 - d / 0.15), front = exp(-vCut * 1.6) * 1.5;
    vec3 c = vRibbon > 1.5 ? vec3(0.13, 0.2, 0.8) * halo * halo * 0.48
      : (vec3(0.92, 0.95, 1.0) * exp(-d * d * 14000.0) * 1.5 + vec3(0.3, 0.46, 1.0) * exp(-d * 62.0) * 0.95) * (1.0 - 0.6 * vRibbon);
    gl_FragColor = vec4(shine(c * (beat + front) * uFade * smoothstep(1.0, 0.5, abs(vEdge)) * smoothstep(0.1, 0.8, vFar)), 0.0);
  }`;

// Air ionisé autour du signal (deux voiles croisés) et lueur au sol qui montre la zone dangereuse
const VEIL_VERTEX = /* glsl */`
  varying vec2 vAt;
  varying float vFar;
  void main() {
    vAt = uv;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vFar = -view.z;
    gl_Position = projectionMatrix * view;
  }`;
const VEIL_FRAGMENT = /* glsl */`
  uniform float uTime, uLength, uFront, uFade, uFloor;
  uniform sampler2D uNoise;
  varying vec2 vAt;
  varying float vFar;
  ${SHINE}
  void main() {
    float z = vAt.y * uLength, d = abs(vAt.x * 2.0 - 1.0);
    vec3 n = texture2D(uNoise, vec2(vAt.x * 0.5, z * 0.11 - uTime * 0.55)).rgb;
    float ends = smoothstep(0.0, 0.7, z) * smoothstep(0.0, 0.5, uFront - z);
    float veil = pow(max(0.0, 1.0 - d), 1.6) * (0.35 + 1.1 * n.r * n.g * 2.0) * 0.1;
    // Au sol : bord net mais fin, et l'ombre de l'onde qui défile
    float edge = exp(-abs(d - 0.955) * 60.0) * (0.45 + 0.8 * n.b) + exp(-max(0.0, 0.955 - d) * 6.0) * step(d, 0.955) * 0.2;
    float wave = exp(-abs(vAt.x * 2.0 - 1.0 - sin(z * ${WAVE.toFixed(2)} - uTime * ${SPEED.toFixed(1)}) * 0.9) * 9.0) * 0.3;
    float light = mix(veil, (edge + wave) * 0.42, uFloor) * ends * uFade * smoothstep(0.3, 1.6, vFar);
    gl_FragColor = vec4(shine(mix(vec3(0.36, 0.46, 1.0), vec3(0.6, 0.72, 1.0), uFloor) * light), 0.0);
  }`;
const ADDED = {
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
};

// Rubans du signal : 2 composantes, chacune faite d'un filament, d'un autre plus fin et plus nerveux, et d'un halo
function makeSignal(uniforms) {
  const at = [], index = [];
  for (const [part, ribbon] of [[0, 2], [1, 2], [0, 0], [1, 0], [0, 1], [1, 1]]) {
    for (let i = 0; i <= PIECES; i++) {
      const p = at.length / 4, z = i / PIECES;
      at.push(z, -1, part, ribbon, z, 1, part, ribbon);
      if (i < PIECES) index.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((at.length / 4) * 3), 3));
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 4));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...ADDED, uniforms, vertexShader: SIGNAL_VERTEX, fragmentShader: SIGNAL_FRAGMENT }));
  mesh.renderOrder = 9;
  return mesh;
}

function makeVeil(uniforms, floor, width, length) {
  const g = new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2).translate(0, 0, -length / 2);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...ADDED, uniforms: { ...uniforms, uFloor: { value: floor } }, vertexShader: VEIL_VERTEX, fragmentShader: VEIL_FRAGMENT }));
  mesh.renderOrder = 8;
  return mesh;
}

// Appareil en attendant que le modèle soit chargé : une boîte avec sa photo sur la face avant
let photo = null;
function makeBox() {
  const [w, h, d] = G.size;
  if (!photo) {
    photo = new THREE.TextureLoader().load('assets/generateur.jpeg');
    photo.colorSpace = THREE.SRGBColorSpace;
    photo.repeat.set(0.395, 0.645); // seulement la face avant de l'appareil
    photo.offset.set(0.205, 0.114);
  }
  const metal = new THREE.MeshStandardMaterial({ color: 0x9da3a8, metalness: 0.4, roughness: 0.5 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), [metal, metal, metal, metal, metal, new THREE.MeshStandardMaterial({ map: photo })]);
  box.castShadow = box.receiveShadow = true;
  return box;
}

// Où le poser devant le joueur. blocked : pas de place (mur, meuble), ou un mur entre les deux
export function generatorSpot({ player, colliders }) {
  const pos = player.position.clone().addScaledVector(forward(player.yaw), G.placeDistance);
  const [w, h, d] = G.size, y = supportUnder(pos, colliders);
  const box = new THREE.Box3(new THREE.Vector3(pos.x - w / 2, y + 0.01, pos.z - d / 2), new THREE.Vector3(pos.x + w / 2, y + h, pos.z + d / 2));
  return { pos, y, blocked: colliders.some((c) => c.intersectsBox(box)) || !clearPath(player.position, pos, colliders) };
}

// Avant de le poser : l'appareil en transparence, et la bande balayée par son signal
export function aimGenerator(ctx) {
  const { pos, y, blocked } = generatorSpot(ctx), { yaw } = ctx.player, at = pos.setY(y);
  return {
    ghost: { name: 'Generateur', at, yaw: yaw + Math.PI }, // l'avant du modèle est vers +z
    lane: { from: at.clone().addScaledVector(forward(yaw), G.size[2] / 2), yaw, length: beamLength(at, yaw, ctx.colliders), width: G.beamWidth },
    blocked,
  };
}

// Longueur du signal : jusqu'au premier mur ou meuble haut devant l'appareil (own : sa propre boîte, à ignorer)
function beamLength(pos, yaw, colliders, own = null) {
  const start = pos.clone().addScaledVector(forward(yaw), G.size[2] / 2 + 0.05).setY(pos.y + AXIS); // au-dessus des paillasses
  const ray = new THREE.Ray(start, forward(yaw)), hit = new THREE.Vector3();
  let best = G.beamRange;
  for (const c of colliders) if (c !== own && ray.intersectBox(c, hit)) best = Math.min(best, hit.distanceTo(start));
  return Math.max(0.5, best);
}

export class Generator {
  constructor(scene, colliders, owner, pos, yaw, drop) {
    Object.assign(this, { scene, colliders, owner, pos, yaw, fwd: forward(yaw), right: rightOf(yaw), tickTimer: 0, time: 0, sparkIn: 0, arcIn: 0 });
    this.height = HEIGHT + drop; // lâché d'une table, il tombe de plus haut
    this.fall = LAND * Math.sqrt(this.height / HEIGHT);
    sfx.play('place', pos, { delay: this.fall - LAND });
    const [w, h, d] = G.size;
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    this.group.rotation.y = yaw;
    this.device = new THREE.Group();
    this.group.add(this.device);
    this.dress();

    // Collision : le générateur bloque joueurs et projectiles
    this.collider = new THREE.Box3(
      new THREE.Vector3(pos.x - w / 2, pos.y, pos.z - d / 2),
      new THREE.Vector3(pos.x + w / 2, pos.y + h, pos.z + d / 2));
    colliders.push(this.collider);

    this.length = beamLength(pos, yaw, colliders, this.collider);

    this.uniforms = {
      uTime: { value: 0 }, uLength: { value: this.length }, uFront: { value: 0 }, uFade: { value: 1 }, uStart: { value: d / 2 }, uNoise: { value: sprites.uniforms.uNoise.value },
    };
    const lying = makeVeil(this.uniforms, 0, G.beamWidth, this.length), standing = makeVeil(this.uniforms, 0, G.beamHeight - 0.2, this.length);
    const floor = makeVeil(this.uniforms, 1, G.beamWidth, this.length);
    lying.position.set(0, AXIS, -d / 2);
    standing.position.set(0, AXIS, -d / 2);
    standing.rotation.z = Math.PI / 2;
    floor.position.set(0, 0.015, -d / 2);
    this.beam = [makeSignal(this.uniforms), lying, standing, floor];
    for (const o of this.beam) { o.frustumCulled = false; o.layers.set(FX_LAYER); }
    this.group.add(...this.beam);
    scene.add(this.group);

    this.light = lights.hold(pos.clone().setY(pos.y + AXIS), { color: BLUE, power: 0, reach: 9 });
    this.mouth = sprites.add({ kind: GLOW, pos: this.world(0, TERMINAL[1], 0.06), color: 0x9db8ff, size: 0.34, life: Infinity, opacity: 0 });
    this.findEnd();
  }

  // Le modèle détaillé, ou une boîte tant qu'il n'est pas chargé
  dress() {
    this.device.children.forEach(disposeTree);
    this.device.clear();
    this.real = hasProp('Generateur');
    if (!this.real) return this.device.add(makeBox());
    this.device.add(prop('Generateur'), prop('Ecran'));
    this.device.rotation.y = Math.PI; // l'avant du modèle est vers +z
  }

  // Point du monde : x vers la droite, hauteur, z mètres devant la façade
  world(x, y, z) {
    return this.pos.clone().addScaledVector(this.right, x).addScaledVector(this.fwd, G.size[2] / 2 + z).setY(this.pos.y + y);
  }

  // Là où le signal s'écrase : mur noirci. Rien si le signal se perd au loin
  findEnd() {
    this.end = null;
    if (this.length > G.beamRange - 0.05) return;
    this.end = surfaceAt(this.world(0, AXIS, this.length), this.fwd);
    for (const [x, y] of [[0, 0], [-0.62, 0], [0.62, 0], [0, 0.55], [0, -0.5]]) {
      const s = surfaceAt(this.world(x, AXIS + y, this.length), this.fwd);
      if (Math.abs(s.point.clone().sub(this.end.point).dot(this.fwd)) < 0.3 && !s.detail) decals.mark('burn', s.point, s.normal, rand(0.7, 1), { opacity: 0.8, life: 400, fadeIn: 3.5 });
    }
  }

  update(dt) {
    this.time += dt;
    if (!this.real && hasProp('Generateur')) this.dress();
    // L'appareil tombe lourdement, puis le signal part
    const t = this.time, down = t - this.fall;
    this.device.position.y = down < 0 ? this.height * (1 - (t / this.fall) ** 2) : 0.035 * Math.max(0, Math.sin(down * 22)) * Math.exp(-down * 14);
    if (down >= 0 && !this.landed) this.land();
    const on = THREE.MathUtils.smoothstep(down, 0.15, 0.33);
    this.uniforms.uTime.value = t;
    this.uniforms.uFade.value = on;
    this.uniforms.uFront.value = Math.max(0, down - 0.15) * 26; // il traverse la salle
    this.mouth.opacity = on * (1.1 + 0.25 * Math.sin(t * 23));
    if (!on) return;
    // Il ronronne à 50 Hz, et le signal grésille là où il s'écrase
    this.hum ??= sfx.loop('hum', this.pos.clone().setY(this.pos.y + AXIS));
    if (this.end && this.uniforms.uFront.value > this.length) this.fry ??= sfx.loop('sizzle', this.end.point, { vol: 0.8 });
    this.glow(on);
    if (this.uniforms.uFront.value > this.length) this.crackle(dt);
  }

  land() {
    this.landed = true;
    const [w, , d] = G.size;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 6.283, out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      effects.puff(this.pos.clone().add(new THREE.Vector3(out.x * w * 0.55, 0.08, out.z * d * 0.55)), { tint: 0xc9bfae, size: 0.13, grow: 0.4, life: 1.1, opacity: 0.34, vel: out.multiplyScalar(1.5), rise: 0.05, spread: 0.05 });
    }
    shake.add(this.pos, 0.35, 7);
  }

  // Une seule lampe pour tout le signal : elle suit le point le plus proche de la caméra
  glow(on) {
    const eye = effects.camera.position, z = THREE.MathUtils.clamp(eye.clone().sub(this.pos).dot(this.fwd) - G.size[2] / 2, 0.4, this.length - 0.4);
    this.light.pos.copy(this.world(0, AXIS + 0.1, z));
    this.light.power = on * (7 + 1.2 * Math.sin(this.time * 9) + 0.8 * Math.sin(this.time * 23));
  }

  // Étincelles et petits arcs, au bout et le long du signal
  crackle(dt) {
    const at = new THREE.Vector3();
    this.sparkIn -= dt;
    if (this.end && this.sparkIn < 0) {
      this.sparkIn = rand(0.03, 0.1);
      wavePoint(this.length, Math.random() < 0.5 ? 0 : 1, this.time, this.length, at);
      const hit = this.group.localToWorld(at).addScaledVector(this.end.normal, 0.03);
      effects.sparks(hit, { count: Math.floor(rand(1, 5)), speed: rand(2, 6), dir: this.end.normal, spread: 1, life: 0.55, color: Math.random() < 0.4 ? 0xbfd2ff : 0xffc78a });
      sprites.add({ kind: GLOW, pos: hit, color: 0xb9ccff, size: rand(0.12, 0.3), life: 0.09, opacity: 1.2 });
      if (Math.random() < 0.16) effects.puff(hit, { tint: 0xb9b4ac, size: 0.07, grow: 0.2, life: 1.5, opacity: 0.2, vel: this.end.normal.clone().multiplyScalar(0.25), rise: 0.5, spread: 0.03 });
    }
    this.arcIn -= dt;
    if (this.arcIn < 0) {
      this.arcIn = rand(0.12, 0.45);
      const z = rand(0.6, this.length), part = Math.random() < 0.5 ? 0 : 1;
      this.group.localToWorld(wavePoint(z, part, this.time, this.length, at));
      const to = at.clone().add(new THREE.Vector3(rand(-0.5, 0.5), rand(-0.6, 0.45), rand(-0.5, 0.5)));
      to.y = Math.max(this.pos.y + 0.02, to.y);
      effects.arc(at, to, { color: 0x9fb8ff, size: 0.004, life: 0.09, jag: 0.22, glow: 1.3 });
    }
  }

  // Distance devant le générateur si `p` (des pieds) est dans le signal, sinon null
  beamDistance(p, r = CONFIG.combat.hitRadius) {
    const rel = p.clone().sub(this.pos);
    const along = rel.dot(this.fwd) - G.size[2] / 2;      // distance devant le générateur
    const side = Math.abs(rel.dot(this.right));           // écart sur le côté
    if (along < -r || along > this.length + r) return null;
    if (side > G.beamWidth / 2 + r) return null;
    if (rel.y > G.beamHeight) return null;
    return along;
  }

  // Hôte uniquement : toutes les 0,5 s, blesse les adversaires dans la zone
  damageTick(dt, combat, abilities) {
    this.tickTimer += dt;
    if (this.tickTimer < G.tickInterval) return;
    this.tickTimer -= G.tickInterval;

    for (const id of combat.allPlayerIds()) {
      if (sameTeam(id, this.owner)) continue; // ni le poseur, ni ses coéquipiers
      const p = combat.positionOf(id);
      const along = p ? this.beamDistance(p) : null;
      if (along === null) continue;
      // Dégâts : max au contact, min au bout du signal (égaux par défaut)
      const k = Math.min(1, Math.max(0, along / this.length));
      const dmg = Math.round(G.damagePerTick + (G.minDamagePerTick - G.damagePerTick) * k);
      combat.applyDamage(id, dmg, this.owner);
    }
    // Les enfants de Gaspouille pris dans le signal repartent
    abilities.gaspouille.hitKids(this.owner, (p) => this.beamDistance(p, KID.radius) !== null);
  }

  dispose() {
    this.scene.remove(this.group);
    disposeTree(this.group);
    this.light.stop();
    if (this.mouth) this.mouth.life = 0;
    this.hum?.stop();
    this.fry?.stop();
    const i = this.colliders.indexOf(this.collider);
    if (i >= 0) this.colliders.splice(i, 1);
  }
}
