// Fumée, feu, étincelles, éclairs et gouttes : des images toujours tournées vers la caméra,
// dessinées toutes ensemble (un seul appel à la carte graphique).
//
// La fumée et la boule de feu viennent de vraies simulations de fluides, enregistrées image par image dans
// public/assets/fx/vapeur.webp et boule.webp (8 × 8 images). Dans chacune : rouge = fumée éclairée par le
// plafond, vert = fumée à l'ombre, bleu = feu, transparence = épaisseur. Les couleurs sont mises ici.
//
// Tout se mélange en « additif + transparence » : le feu et les éclairs ajoutent de la lumière, la fumée cache.

import * as THREE from 'three';
import { fxImage } from './props.js';
import { lights } from './lights.js';
import { collide } from './physics.js';
import { room } from '../map.js';
import { SHINE } from './environment.js';

export const GLOW = 0, STREAK = 1, VAPOR = 2, FIREBALL = 3, DROP = 4;
export const FX_LAYER = 1; // couche des effets transparents : ils ne comptent pas dans l'image des distances
const MAX = 700;
// Comparer la sorte avec une marge : entre les coins d'une image, la valeur est interpolée et n'est pas toujours exacte
const is = (kind) => `(abs(kind - ${kind}.0) < 0.5)`;

const VERTEX = /* glsl */`
  attribute vec4 aPos;   // centre, demi-largeur
  attribute vec4 aAxis;  // traînée : demi-longueur orientée ; fumée : angle dans w ; boule : demi-tailles
  attribute vec4 aColor;
  attribute vec4 aData;  // sorte, image de l'animation, feu, hasard
  uniform float uCeiling;
  varying vec2 vP;
  varying vec4 vColor;
  varying vec4 vData;    // …pour une goutte, le feu est remplacé par sa rondeur (1 = ronde, 0 = long filet)
  varying float vFar;
  varying float vUnder;  // distance au plafond
  void main() {
    vec2 p = position.xy;
    vec3 centre = aPos.xyz, world;
    float kind = aData.x;
    vData = aData;
    if (${is(STREAK)} || ${is(DROP)}) {
      vec3 axis = aAxis.xyz;
      float len = max(length(axis), 1e-4);
      vec3 side = normalize(cross(axis / len, cameraPosition - centre) + vec3(1e-6));
      world = centre + axis * p.y * (1.0 + aPos.w / len) + side * p.x * aPos.w;
      if (${is(DROP)}) vData.z = aPos.w / (len + aPos.w);
    } else if (${is(FIREBALL)}) {
      vec3 look = cameraPosition - centre;
      vec3 side = normalize(vec3(look.z, 0.0, -look.x) + vec3(1e-5, 0.0, 0.0));
      world = centre + side * p.x * aAxis.x + vec3(0.0, p.y * aAxis.y, 0.0);
    } else {
      float c = cos(aAxis.w), s = sin(aAxis.w);
      vec2 q = vec2(p.x * c - p.y * s, p.x * s + p.y * c) * aPos.w;
      world = centre + vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * q.x
        + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * q.y;
    }
    vP = p;
    vColor = aColor;
    vUnder = uCeiling - world.y;
    vec4 view = viewMatrix * vec4(world, 1.0);
    vFar = -view.z;
    gl_Position = projectionMatrix * view;
  }`;

const FRAGMENT = /* glsl */`
  uniform sampler2D uVapor, uFire, uNoise, uDepth;
  uniform vec2 uScreen, uRange;
  uniform float uSoft;
  varying vec2 vP;
  varying vec4 vColor;
  varying vec4 vData;
  varying float vFar;
  varying float vUnder;

  vec4 cell(sampler2D sheet, vec2 uv, float f, vec2 edge) {
    vec2 c = vec2(mod(f, 8.0), floor(f / 8.0));
    return texture2D(sheet, (c + clamp(uv, edge, 1.0 - edge)) / 8.0);
  }
  // Deux images voisines fondues : l'animation reste fluide même au ralenti
  vec4 frame(sampler2D sheet, vec2 uv, float f, vec2 edge) {
    f = clamp(f, 0.0, 62.99);
    vec4 c = mix(cell(sheet, uv, floor(f), edge), cell(sheet, uv, floor(f) + 1.0, edge), fract(f));
    c.rgb = pow(c.rgb, vec3(1.0 / 0.7));
    return c;
  }
  ${SHINE}
  // Couleur du feu selon sa chaleur : rouge sombre, orange, puis jaune pâle, sans jamais saturer d'un coup
  vec3 fire(float b) { return 1.0 - exp(-vec3(1.0, 0.22, 0.032) * pow(max(b, 0.0), 1.55) * 8.5); }

  void main() {
    float kind = vData.x, near = smoothstep(0.12, 0.7, vFar), r = length(vP);
    vec4 color = vec4(0.0);
    if (${is(GLOW)}) {
      if (r > 1.0) discard;
      float g = exp(-r * r * 5.0) - 0.0067;
      color = vec4(shine(vColor.rgb * vColor.a * g * near), 0.0);
    } else if (${is(STREAK)}) {
      float across = 1.0 - vP.x * vP.x, tail = 1.0 - pow(abs(vP.y), 3.0);
      float g = across * across * tail;
      color = vec4(shine((vColor.rgb + pow(g, 6.0)) * vColor.a * g), 0.0);
    } else if (${is(DROP)}) {
      // Lente, elle est ronde comme une lentille ; rapide, c'est un filet que la vitesse étire et rend flou aux deux bouts
      float ball = sqrt(max(0.0, 1.0 - r * r)), thread = sqrt(max(0.0, 1.0 - vP.x * vP.x)) * smoothstep(1.0, 0.2, abs(vP.y));
      float is_round = smoothstep(0.3, 0.8, vData.z), h = mix(thread, ball, is_round);
      if (h < 0.01) discard;
      vec3 n = normalize(vec3(vP.x, vP.y * is_round, h));
      float glint = pow(max(dot(n, normalize(vec3(-0.35, 0.55 * is_round, 0.75))), 0.0), mix(18.0, 40.0, is_round)) * h;
      float a = vColor.a * mix(thread * 0.8, mix(0.95, 0.45, ball) * smoothstep(1.0, 0.8, r), is_round) * smoothstep(0.3, 1.0, vFar);
      color = vec4(screen(vColor.rgb * (0.55 + 0.6 * h)) * a + shine(vec3(glint * a * 0.9)), a);
    } else {
      vec2 uv = vec2(vP.x, -vP.y) * 0.5 + 0.5;
      // Un peu de détail en plus de près : la simulation est ondulée et creusée par un bruit
      vec4 n = texture2D(uNoise, uv * (${is(FIREBALL)} ? vec2(2.2, 1.0) : vec2(0.8)) + vData.w + vData.y * 0.002);
      uv += (n.rg - 0.5) * (${is(FIREBALL)} ? vec2(0.022, 0.05) : vec2(0.05));
      vec4 s = ${is(FIREBALL)} ? frame(uFire, uv, vData.y, vec2(0.004, 0.008)) : frame(uVapor, uv, vData.y, vec2(0.006));
      float body = s.a * mix(1.0, smoothstep(0.0, 0.75, s.a + (n.b - 0.5) * 0.7), 0.55);
      float soft = 1.0;
      if (uSoft > 0.0) {
        float z = texture2D(uDepth, gl_FragCoord.xy / uScreen).r;
        float scene = uRange.x * uRange.y / (uRange.y - z * (uRange.y - uRange.x));
        soft = smoothstep(0.0, ${is(FIREBALL)} ? 0.7 : 0.35, scene - vFar);
      }
      // Elle s'étale sous le plafond et s'effiloche au bord de son image : on n'en devine jamais le cadre
      float ragged = (texture2D(uNoise, uv * vec2(1.1, 0.6) + vData.w * 3.0).b - 0.5) * 0.6, inside;
      if (${is(VAPOR)}) inside = (1.0 - smoothstep(0.8, 1.0, r)) * smoothstep(0.0, 0.45, vUnder + ragged * 0.4);
      else inside = smoothstep(1.0, 0.68, abs(vP.x) + ragged) * smoothstep(1.0, 0.62, vP.y + ragged);
      body *= inside;
      float a = body * vColor.a * soft * near;
      vec3 light = 1.05 * s.r + 0.5 * s.g * vec3(0.86, 0.93, 1.0);
      color = vec4(screen(vColor.rgb * light) * a + screen(fire(s.b * (0.75 + 0.5 * n.a) * vData.z) * soft * near * inside), a);
    }
    if (color.a + max(color.r, max(color.g, color.b)) < 0.002) discard;
    gl_FragColor = color;
  }`;

const tmpColor = new THREE.Color();

class Sprites {
  init(scene) {
    this.scene = scene;
    this.list = [];
    this.ambient = new THREE.Color(0.9, 0.9, 0.9); // lumière de la salle, pour la fumée et les gouttes
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.attributes = {};
    for (const name of ['aPos', 'aAxis', 'aColor', 'aData']) {
      this.attributes[name] = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, this.attributes[name]);
    }
    geo.instanceCount = 0;
    this.uniforms = {
      uVapor: { value: fxImage('vapeur.webp', { mipmaps: false }) },
      uFire: { value: fxImage('boule.webp', { mipmaps: false }) },
      uNoise: { value: makeNoise() },
      uDepth: { value: null }, uSoft: { value: 0 },
      uScreen: { value: new THREE.Vector2(1, 1) }, uRange: { value: new THREE.Vector2(0.05, 200) }, uCeiling: { value: 4 },
    };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.layers.set(FX_LAYER);
    scene.add(this.mesh);
  }

  // Ajoute une image. Réglages (tous facultatifs sauf kind et pos) :
  //   size, grow (m/s), life (s), delay, vel, gravity, drag, bounce, color, opacity, additive
  //   frames [début, fin] de l'animation, fire (lumière du feu), stretch (longueur de la traînée, en secondes)
  //   width, height (boule de feu), spin, fadeIn, onHit(particule, axe) quand elle touche quelque chose
  add(p) {
    if (!this.scene) return null;
    if (this.list.length >= MAX) this.list.shift();
    const q = {
      size: 0.1, grow: 0, life: 1, delay: 0, gravity: 0, drag: 0, opacity: 1, frames: [0, 63], fire: 0, stretch: 0.02,
      spin: 0, fadeIn: 0, axis: null, ...p,
    };
    q.pos = p.pos.clone();
    q.vel = p.vel ? p.vel.clone() : null;
    q.color = new THREE.Color(p.color ?? 0xffffff);
    q.age = -q.delay;
    q.angle = q.angle ?? Math.random() * 6.28;
    q.seed = Math.random();
    this.list.push(q);
    return q;
  }

  // Y a-t-il de la fumée ou du feu ? (ils s'estompent près des meubles : il faut l'image des distances)
  get cloudy() { return this.list.some((p) => p.kind === VAPOR || p.kind === FIREBALL); }

  update(dt, camera) {
    let n = 0;
    for (const p of this.list) {
      p.age += dt;
      if (p.age >= p.life) continue;
      this.list[n++] = p;
      if (p.age < 0) continue;
      if (p.vel) {
        p.vel.y -= p.gravity * dt;
        if (p.drag) p.vel.multiplyScalar(Math.exp(-p.drag * dt));
        p.pos.addScaledVector(p.vel, dt);
        if (p.bounce !== undefined) {
          const axis = collide(p.pos, p.vel, 0.01, p.bounce);
          if (axis && p.onHit) p.onHit(p, axis);
        }
      }
      p.size += p.grow * dt;
      p.angle += p.spin * dt;
      p.far = p.pos.distanceToSquared(camera.position);
    }
    this.list.length = n;
    this.list.sort((a, b) => b.far - a.far); // du plus loin au plus près
    this.write();
  }

  write() {
    const { aPos, aAxis, aColor, aData } = this.attributes;
    let i = 0;
    this.uniforms.uCeiling.value = room.wallHeight;
    for (const p of this.list) {
      if (p.age < 0) continue;
      const k = p.age / p.life, o = i * 4;
      let alpha = p.opacity * (p.fadeIn ? Math.min(1, p.age / p.fadeIn) : 1);
      aPos.array.set([p.pos.x, p.pos.y, p.pos.z, p.size], o);
      let f = 0;
      const c = tmpColor.copy(p.color);
      if (p.kind === STREAK || p.kind === DROP) {
        const v = p.axis ?? p.vel, s = p.axis ? 1 : Math.max(p.stretch, 0.002) / 2; // (jamais zéro : sinon une bulle ronde n'aurait pas de hauteur)
        aAxis.array.set([v.x * s, v.y * s, v.z * s, 0], o);
        alpha *= p.kind === DROP ? Math.min(1, (1 - k) * 5) : 1 - k * k;
        if (p.kind === DROP) c.multiply(this.ambient);
      } else if (p.kind === FIREBALL) {
        aAxis.array.set([p.width, p.height, 0, 0], o);
      } else {
        aAxis.array.set([0, 0, 0, p.angle], o);
        if (p.kind === GLOW) alpha *= (1 - k) ** (p.fade ?? 2);
      }
      if (p.kind === VAPOR || p.kind === FIREBALL) {
        // La simulation est rapide au début puis traîne
        const [a, b] = p.frames;
        f = a + (b - a) * (p.ease ? p.ease(k) : k);
        if (p.kind === VAPOR) alpha *= Math.min(1, (1 - k) * 2.5);
        const lit = lights.at(p.pos, new THREE.Color());
        c.setRGB(c.r * (this.ambient.r + lit.r), c.g * (this.ambient.g + lit.g), c.b * (this.ambient.b + lit.b));
      }
      aColor.array.set([c.r, c.g, c.b, alpha], o);
      aData.array.set([p.kind, f, p.fire * (p.kind === FIREBALL || p.kind === VAPOR ? 1 : 0), p.seed], o);
      i++;
    }
    this.mesh.geometry.instanceCount = i;
    this.mesh.visible = i > 0;
    if (!i) return;
    for (const a of [aPos, aAxis, aColor, aData]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, i * 4);
      a.needsUpdate = true;
    }
  }

  clear() { this.list.length = 0; }

  // Le souffle d'une explosion chasse la fumée qui était là
  blow(pos, radius) {
    for (const p of this.list) if (p.kind === VAPOR && p.pos.distanceTo(pos) < radius) p.age = p.life;
  }
}

export const sprites = new Sprites();

// Bruit doux qui se répète, en quatre tailles (une par couche de couleur)
function makeNoise(n = 128) {
  const data = new Uint8Array(n * n * 4);
  const layer = (cells, octaves, seed) => {
    const out = new Float32Array(n * n);
    let s = seed;
    const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    let amp = 1, total = 0;
    for (let o = 0; o < octaves; o++, cells *= 2, amp *= 0.5) {
      const g = Float32Array.from({ length: cells * cells }, random);
      const at = (x, y) => g[(y % cells) * cells + (x % cells)];
      total += amp;
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v);
          let a = u - i, b = v - j;
          a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
          out[y * n + x] += amp * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
        }
      }
    }
    return out.map((v) => v / total);
  };
  [[4, 4, 11], [4, 4, 23], [6, 4, 37], [16, 3, 51]].forEach(([cells, octaves, seed], k) => {
    layer(cells, octaves, seed).forEach((v, i) => { data[i * 4 + k] = Math.max(0, Math.min(255, ((v - 0.5) * 1.5 + 0.5) * 255)); });
  });
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
