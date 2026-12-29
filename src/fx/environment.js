// Reflets des objets brillants : aluminium du condensateur, connecteur, bouteille, pinces, mains…
//
// Chaque salle a son image de reflets : la vraie salle, celle calculée avec sa lumière (une pour la 113,
// une pour la 112) ; les autres, une pièce simplifiée avec ses néons et ses fenêtres.
// Seuls les reflets en viennent : la lumière d'ambiance est déjà donnée par les lampes du jeu.

import * as THREE from 'three';
import { room } from '../map.js';

// Les transparences se mélangent sur l'image déjà convertie pour l'écran : une matière (screen) est convertie elle aussi,
// alors qu'une lumière qui s'ajoute (shine) est laissée telle quelle, sinon le moindre reflet serait éblouissant.
export const SHINE = /* glsl */`
  vec3 screen(vec3 c) { return linearToOutputTexel(vec4(c, 1.0)).rgb; }
  vec3 shine(vec3 c) { return screen(vec3(0.5)).r > 0.6 ? c : pow(c, vec3(2.2)); }`;

const materials = new Set();  // matières qui reflètent la salle
const maps = new Map();       // nom de la salle → image prête pour la carte graphique
let renderer = null, current = null, realImage = null;

export function initEnvironment(r) {
  renderer = r;
  // Affichage 3D coupé puis revenu : les images calculées sont perdues, on les refait
  r.domElement.addEventListener('webglcontextrestored', () => { maps.clear(); current = null; });
}

// Matière qui reflète la salle. strength : force des reflets (1 = normale)
export function reflective(material, strength = 1) {
  material.envMap = current;
  material.envMapIntensity = strength;
  material.userData.gloss = strength;
  material.onBeforeCompile = specularOnly;
  materials.add(material);
  material.addEventListener('dispose', () => materials.delete(material));
  return material;
}

// Verre et liquides (GLASSY) : la transparence n'efface pas les reflets
function specularOnly(shader) {
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `#ifdef GLASSY\n${SHINE}\n#endif\nvoid main() {`)
    .replace('#include <lights_fragment_maps>', `
      #if defined(RE_IndirectSpecular) && defined(USE_ENVMAP)
        radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness);
      #endif`)
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      #ifdef GLASSY
        gl_FragColor.rgb = totalDiffuse;
      #endif`)
    .replace('#include <premultiplied_alpha_fragment>', `
      #ifdef GLASSY
        gl_FragColor.rgb = gl_FragColor.rgb * gl_FragColor.a + shine(min(totalSpecular, 1.0)) * min(1.0, gl_FragColor.a * 12.0);
      #endif`);
}

// Image de la vraie salle (donnée par realRoom.js) : 113 à gauche, 112 à droite, le plus net en haut
export function setRealReflections(image) {
  realImage = image;
  for (const key of ['realRoom0', 'realRoom1']) { maps.get(key)?.dispose(); maps.delete(key); }
  current = null;
}

// À chaque image : la bonne image de reflets, selon la salle et l'endroit où l'on est
export function updateEnvironment(camera) {
  if (!renderer || renderer.getContext().isContextLost()) return;
  const key = room.key === 'realRoom' ? (realImage ? `realRoom${camera.position.x > -0.2 ? 1 : 0}` : 'arena') : room.key;
  if (!key) return;
  if (!maps.has(key)) maps.set(key, key.startsWith('realRoom') ? fromRealRoom(+key.at(-1)) : fromSimpleRoom());
  const texture = maps.get(key).texture;
  if (texture === current) return;
  const first = current === null;
  current = texture;
  for (const m of materials) {
    if (first && !m.envMap) m.needsUpdate = true;
    m.envMap = texture;
  }
}

function fromRealRoom(side) {
  const w = 512, h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(realImage, side * w, 0, w, h, 0, 0, w, h);
  const src = g.getImageData(0, 0, w, h).data;
  const data = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4; // l'image du jeu commence en bas
      for (let k = 0; k < 3; k++) data[o + k] = ((src[i + k] / 255) ** 2.2) * 6 * 0.75;
      data[o + 3] = 1;
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromEquirectangular(t);
  pmrem.dispose();
  t.dispose();
  return target;
}

// Pièce claire, rangées de néons au plafond, fenêtres d'un côté : de quoi faire briller un objet.
// Même taille d'image (128) que pour la vraie salle : sinon, changer de salle ferait refaire toutes les matières.
function fromSimpleRoom() {
  const scene = new THREE.Scene();
  const box = new THREE.BoxGeometry();
  const used = [box];
  const add = (color, level, x, y, z, w, h, d, side = THREE.FrontSide) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(level), side });
    const mesh = new THREE.Mesh(box, m);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    scene.add(mesh);
    used.push(m);
  };
  add(0xd8d2c2, 0.42, 0, 0.4, 0, 20, 4, 26, THREE.BackSide); // murs
  add(0x9aa3a8, 0.3, 0, -1.55, 0, 20, 0.1, 26);              // sol
  add(0xcfd6da, 0.6, 0, 2.35, 0, 20, 0.1, 26);               // plafond
  for (const x of [-5, 0, 5]) for (const z of [-8, -2.7, 2.7, 8]) add(0xffffff, 9, x, 2.26, z, 0.4, 0.05, 2.4);
  add(0x2f6f8f, 0.35, -4, -0.6, -4, 5, 0.12, 2);
  add(0x2f6f8f, 0.35, 4, -0.6, 4, 5, 0.12, 2);
  add(0xcfe4ff, 3, 9.9, 0.7, -3, 0.1, 1.5, 7);
  const cube = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.1, 60, cube).update(renderer, scene);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromCubemap(cube.texture);
  pmrem.dispose();
  cube.dispose();
  used.forEach((o) => o.dispose());
  return target;
}
