// Traces laissées par les attaques : brûlures, éclats dans le plâtre, petits impacts, suie, flaques.
// Des images posées à plat sur les surfaces, un peu devant elles, qui s'effacent avec le temps.

import * as THREE from 'three';
import { fxImage } from './props.js';
import { FX_LAYER } from './sprites.js';
import { reflective, SHINE } from './environment.js';

const MAX_MARKS = 90, MAX_PUDDLES = 70;
const CELLS = { burn: [0, 0], chip: [1, 0], dent: [0, 1], soot: [1, 1] }; // place dans marques.webp
const Z = new THREE.Vector3(0, 0, 1);
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpT = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3();

function instanced(max, material, renderOrder, twin = null) {
  const geometry = twin?.geometry ?? new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  if (!twin) for (const name of ['aCell', 'aTone']) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage));
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  if (twin) mesh.instanceMatrix = twin.instanceMatrix;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.renderOrder = renderOrder;
  mesh.layers.set(FX_LAYER);
  return mesh;
}

const OFFSET = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 };

class Decals {
  init(scene) {
    this.light = { value: new THREE.Color(0.9, 0.9, 0.9) };
    this.marks = this.pool(scene, instanced(MAX_MARKS, new THREE.ShaderMaterial({
      ...OFFSET,
      uniforms: { uSheet: { value: fxImage('marques.webp') }, uLight: this.light },
      vertexShader: /* glsl */`
        attribute vec4 aCell, aTone;
        varying vec2 vCell;
        varying vec4 vTone;
        void main() {
          vCell = (vec2(uv.x, 1.0 - uv.y) + aCell.xy) * 0.5;
          vTone = aTone;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uSheet;
        uniform vec3 uLight;
        varying vec2 vCell;
        varying vec4 vTone;
        void main() {
          vec4 c = texture2D(uSheet, vCell);
          gl_FragColor = vec4(c.rgb * vTone.rgb * uLight, c.a * vTone.a);
          if (gl_FragColor.a < 0.004) discard;
          #include <colorspace_fragment>
        }`,
    }), 1), MAX_MARKS);
    const wet = instanced(MAX_PUDDLES, wetness(), 2);
    this.puddles = this.pool(scene, wet, MAX_PUDDLES, instanced(MAX_PUDDLES, reflections(), 3, wet));
  }

  // twin : deuxième dessin aux mêmes endroits
  pool(scene, mesh, max, twin = null) {
    scene.add(mesh);
    if (twin) scene.add(twin);
    return { mesh, twin, max, list: [] };
  }

  // Marque sur une surface. kind : 'burn', 'chip', 'dent' ou 'soot' · size en mètres · fadeIn : apparition, en secondes
  mark(kind, point, normal, size, { opacity = 1, tone = 0xffffff, life = 40, fadeIn = 0 } = {}) {
    return this.add(this.marks, { cell: CELLS[kind], point, normal, size, opacity, tone, life, fadeIn, grow: 0 });
  }

  // Flaque de liquide : elle s'étale en `spread` secondes, puis sèche à la fin de sa vie.
  // S'il y a déjà là une flaque du même liquide, c'est elle qui grandit (jusqu'à `most` mètres).
  puddle(point, normal, size, { color = 0xffffff, opacity = 0.4, life = 12, spread = 0.5, cell = null, most = 1.5 } = {}) {
    const same = this.puddles?.list.find((d) => d.tone === color && d.normal.dot(normal) > 0.9 && d.point.distanceTo(point) < d.size * 0.4);
    if (same) {
      same.target = Math.max(same.target, Math.min(most, Math.hypot(same.target, size * 0.6)));
      same.age = Math.min(same.age, same.grow);
      return same;
    }
    return this.add(this.puddles, {
      cell: cell ?? [Math.floor(Math.random() * 2), Math.floor(Math.random() * 2)], point, normal, size, opacity, tone: color, life, grow: spread,
    });
  }

  add(pool, d) {
    if (!pool) return null;
    if (pool.list.length >= pool.max) pool.list.shift();
    const item = { ...d, age: 0, target: d.size, turn: Math.random() * 6.28, color: new THREE.Color(d.tone), point: d.point.clone().addScaledVector(d.normal, 0.004), normal: d.normal.clone() };
    pool.list.push(item);
    return item;
  }

  update(dt) {
    for (const pool of [this.marks, this.puddles]) {
      if (!pool || (!pool.list.length && !pool.mesh.count)) continue;
      const { mesh } = pool, cell = mesh.geometry.attributes.aCell, tone = mesh.geometry.attributes.aTone;
      pool.list = pool.list.filter((d) => d.age < d.life);
      pool.list.forEach((d, i) => {
        d.age += dt;
        d.size += (d.target - d.size) * (1 - Math.exp(-3 * dt));
        const fade = Math.min(1, (d.life - d.age) / Math.min(4, d.life / 3)) * (d.fadeIn ? Math.min(1, d.age / d.fadeIn) : 1) * d.opacity;
        const grown = d.grow ? 1 - (1 - Math.min(1, d.age / d.grow)) ** 3 : 1;
        tmpQ.setFromUnitVectors(Z, d.normal).multiply(tmpT.setFromAxisAngle(Z, d.turn));
        const s = d.size * (0.35 + 0.65 * grown);
        mesh.setMatrixAt(i, tmpM.compose(tmpP.copy(d.point), tmpQ, tmpS.set(s, s, 1)));
        // Flaque : le seuil d'épaisseur monte quand elle sèche (elle rétrécit par les bords)
        const dry = Math.max(0, 1 - (d.life - d.age) / (d.life * 0.35));
        cell.setXYZW(i, d.cell[0], d.cell[1], 0.05 + 0.5 * (1 - grown) + dry * 0.9, 0);
        tone.setXYZW(i, d.color.r, d.color.g, d.color.b, fade);
      });
      for (const m of [mesh, pool.twin]) if (m) { m.count = pool.list.length; m.visible = m.count > 0; }
      mesh.instanceMatrix.needsUpdate = cell.needsUpdate = tone.needsUpdate = true;
    }
  }

  clear() { for (const pool of [this.marks, this.puddles]) if (pool) pool.list = []; }
}

// Une flaque se dessine en deux fois. D'abord le liquide lui-même : il laisse passer sa couleur et assombrit le sol…
function wetness() {
  return new THREE.ShaderMaterial({
    ...OFFSET, uniforms: { uPuddles: { value: fxImage('flaques.webp') } },
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
    vertexShader: /* glsl */`
      attribute vec4 aCell, aTone;
      varying vec4 vTone;
      varying vec3 vCell;
      void main() {
        vCell = vec3((vec2(uv.x, 1.0 - uv.y) + aCell.xy) * 0.5, aCell.z);
        vTone = aTone;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uPuddles;
      varying vec4 vTone;
      varying vec3 vCell;
      ${SHINE}
      void main() {
        float depth = texture2D(uPuddles, vCell.xy).b, wet = smoothstep(vCell.z, vCell.z + 0.3, depth);
        float rim = wet * (1.0 - wet) * 1.2; // le bord, bombé, paraît plus foncé
        float k = min(1.0, vTone.a * wet * (0.7 + 0.3 * depth) + rim * vTone.a * 0.5);
        if (k < 0.004) discard;
        gl_FragColor = vec4(screen(mix(vec3(1.0), vTone.rgb, k)), 1.0);
      }`,
  });
}

// … puis ses reflets : la salle et les lampes, sur une surface aux bords bombés
function reflections() {
  const material = reflective(new THREE.MeshStandardMaterial({ ...OFFSET, color: 0x000000, roughness: 0.03, metalness: 0 }), 1);
  const base = material.onBeforeCompile, sheet = { value: fxImage('flaques.webp') };
  material.defines = { ...material.defines, GLASSY: '' };
  material.premultipliedAlpha = true;
  material.onBeforeCompile = (shader) => {
    base(shader);
    shader.uniforms.uPuddles = sheet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aCell, aTone;
        varying vec3 vCell, vSideX, vSideY;
        varying float vStrength;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCell = vec3((vec2(uv.x, 1.0 - uv.y) + aCell.xy) * 0.5, aCell.z);
        vStrength = min(1.0, aTone.a * 1.6);
        vSideX = normalize(mat3(modelViewMatrix) * instanceMatrix[0].xyz);
        vSideY = normalize(mat3(modelViewMatrix) * instanceMatrix[1].xyz);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uPuddles;
        varying vec3 vCell, vSideX, vSideY;
        varying float vStrength;`)
      .replace('#include <map_fragment>', `
        vec3 puddle = texture2D(uPuddles, vCell.xy).rgb;
        float wet = smoothstep(vCell.z, vCell.z + 0.3, puddle.b) * vStrength;
        if (wet < 0.01) discard;`)
      .replace('#include <normal_fragment_maps>', `
        vec2 slope = (puddle.rg * 2.0 - 1.0) * wet;
        normal = normalize(vSideX * slope.x + vSideY * slope.y + normal * sqrt(max(0.05, 1.0 - dot(slope, slope))));`)
      .replace('gl_FragColor.rgb = gl_FragColor.rgb * gl_FragColor.a +', 'gl_FragColor = vec4(0.0); gl_FragColor.rgb = wet *')
      .replace('* min(1.0, gl_FragColor.a * 12.0);', ';');
  };
  material.customProgramCacheKey = () => 'flaque';
  return material;
}

export const decals = new Decals();
