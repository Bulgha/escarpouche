// Traces laissées par les attaques : brûlures, éclats dans le plâtre, petits impacts, suie, flaques.
// Des images posées à plat sur les surfaces, un peu devant elles, qui s'effacent avec le temps.

import * as THREE from 'three';
import { fxImage } from './props.js';
import { FX_LAYER } from './sprites.js';
import { reflective } from './environment.js';

const MAX_MARKS = 90, MAX_PUDDLES = 70;
const CELLS = { burn: [0, 0], chip: [1, 0], dent: [0, 1], soot: [1, 1] }; // place dans marques.webp
const Z = new THREE.Vector3(0, 0, 1);
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpT = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3();

function instanced(max, material, renderOrder) {
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const tone = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aCell', cell);
  geometry.setAttribute('aTone', tone);
  const mesh = new THREE.InstancedMesh(geometry, material, max);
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
    this.puddles = this.pool(scene, instanced(MAX_PUDDLES, liquid(), 2), MAX_PUDDLES);
  }

  pool(scene, mesh, max) {
    scene.add(mesh);
    return { mesh, max, list: [], dirty: false };
  }

  // Marque sur une surface. kind : 'burn', 'chip', 'dent' ou 'soot' · size en mètres · fadeIn : apparition, en secondes
  mark(kind, point, normal, size, { opacity = 1, tone = 0xffffff, life = 40, fadeIn = 0 } = {}) {
    return this.add(this.marks, { cell: CELLS[kind], point, normal, size, opacity, tone, life, fadeIn, grow: 0 });
  }

  // Flaque de liquide : elle s'étale en `spread` secondes, puis sèche à la fin de sa vie
  puddle(point, normal, size, { color = 0xffffff, opacity = 0.4, life = 12, spread = 0.5, cell = null } = {}) {
    return this.add(this.puddles, {
      cell: cell ?? [Math.floor(Math.random() * 2), Math.floor(Math.random() * 2)], point, normal, size, opacity, tone: color, life, grow: spread,
    });
  }

  add(pool, d) {
    if (!pool) return null;
    if (pool.list.length >= pool.max) pool.list.shift();
    const item = { ...d, age: 0, turn: Math.random() * 6.28, color: new THREE.Color(d.tone), point: d.point.clone().addScaledVector(d.normal, 0.004), normal: d.normal.clone() };
    pool.list.push(item);
    pool.dirty = true;
    return item;
  }

  update(dt) {
    for (const pool of [this.marks, this.puddles]) {
      if (!pool || (!pool.list.length && !pool.mesh.count)) continue;
      const { mesh } = pool, cell = mesh.geometry.attributes.aCell, tone = mesh.geometry.attributes.aTone;
      pool.list = pool.list.filter((d) => d.age < d.life);
      pool.list.forEach((d, i) => {
        d.age += dt;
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
      mesh.count = pool.list.length;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = cell.needsUpdate = tone.needsUpdate = true;
    }
  }

  clear() { for (const pool of [this.marks, this.puddles]) if (pool) pool.list = []; }
}

// Liquide : bords bombés, reflets de la salle, couleur transparente
function liquid() {
  const material = reflective(new THREE.MeshStandardMaterial({ ...OFFSET, roughness: 0.03, metalness: 0 }), 1.5);
  const reflections = material.onBeforeCompile;
  const sheet = { value: fxImage('flaques.webp') };
  material.defines = { ...material.defines, GLASSY: '' };
  material.premultipliedAlpha = true;
  material.onBeforeCompile = (shader) => {
    reflections(shader);
    shader.uniforms.uPuddles = sheet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aCell, aTone;
        varying vec4 vTone;
        varying vec3 vCell, vSideX, vSideY;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCell = vec3((vec2(uv.x, 1.0 - uv.y) + aCell.xy) * 0.5, aCell.z);
        vTone = aTone;
        vSideX = normalize(mat3(modelViewMatrix) * instanceMatrix[0].xyz);
        vSideY = normalize(mat3(modelViewMatrix) * instanceMatrix[1].xyz);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uPuddles;
        varying vec4 vTone;
        varying vec3 vCell, vSideX, vSideY;`)
      .replace('#include <map_fragment>', `
        vec3 puddle = texture2D(uPuddles, vCell.xy).rgb;
        float wet = smoothstep(vCell.z, vCell.z + 0.3, puddle.b);
        if (wet * vTone.a < 0.01) discard;
        diffuseColor = vec4(vTone.rgb, vTone.a * wet * (0.75 + 0.25 * puddle.b));`)
      .replace('#include <normal_fragment_maps>', `
        vec2 slope = (puddle.rg * 2.0 - 1.0) * wet;
        normal = normalize(vSideX * slope.x + vSideY * slope.y + normal * sqrt(max(0.05, 1.0 - dot(slope, slope))));`);
  };
  material.customProgramCacheKey = () => 'flaque';
  return material;
}

export const decals = new Decals();
