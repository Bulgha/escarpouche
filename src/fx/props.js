// Objets et images des attaques réalistes : armes, mains, générateur, avion, fumées simulées…
//
// - Objets : public/models/ (mains, armes, capacites, generateur), chargés en arrière-plan. Tant qu'un
//   fichier n'est pas arrivé (ou s'il manque), prop() renvoie null et le jeu garde la forme simple.
// - Images : public/assets/fx/. Une image pas encore chargée est simplement transparente.
//
// Formes et matières sont partagées entre toutes les copies : disposeTree() les garde (userData.shared).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { reflective } from './environment.js';

const PACKS = ['mains.glb', 'armes.glb', 'capacites.glb', 'generateur.glb'];
const props = new Map(); // nom de l'objet dans le fichier → modèle
const waiting = [];      // fonctions à appeler dès que des objets arrivent

// Matières à finir par le code : le fichier ne sait pas dire « du verre » ou « des cheveux »
const FINISH = {
  Cheveux: { alphaTest: 0.42, transparent: false, depthWrite: true, side: THREE.DoubleSide, alphaToCoverage: true, roughness: 0.62 },
  MVerre: { transparent: true, opacity: 0.2, roughness: 0.04, metalness: 0, depthWrite: false, side: THREE.DoubleSide },
  MGlace: { transparent: true, opacity: 0.42, roughness: 0.08, metalness: 0, depthWrite: false },
  MLiquide: { transparent: true, opacity: 0.8, roughness: 0.06, metalness: 0 },
};
const GLOSS = { MVerre: 2.2, MGlace: 1.8, MLiquide: 1.4 }; // reflets plus marqués

export function loadProps() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const file of PACKS) loadPack(loader, file, 1);
}

function loadPack(loader, file, attempt) {
  loader.load(`models/${file}`, (gltf) => {
    // Image refusée par le navigateur (mémoire pleine, onglet caché) : on recommence plus tard
    if (missingImage(gltf) && attempt < 5) {
      setTimeout(() => loadPack(loader, file, attempt + 1), 1500 * attempt);
      return;
    }
    const done = new Set();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.userData.shared = true;
      o.castShadow = o.receiveShadow = true;
      if (done.has(o.material)) return;
      done.add(o.material);
      const name = o.material.name.replace(/\.\d+$/, '');
      Object.assign(o.material, FINISH[name]);
      if (GLOSS[name]) { // verre, glace, liquide : transparents, mais les reflets restent nets
        o.material.defines = { ...o.material.defines, GLASSY: '' };
        o.material.premultipliedAlpha = true;
        o.layers.set(1);
        o.castShadow = false;
      }
      for (const key of ['map', 'normalMap', 'roughnessMap']) if (o.material[key]) o.material[key].anisotropy = 4;
      reflective(o.material, GLOSS[name] ?? 1);
      o.material.userData.shared = true;
    });
    for (const o of [...gltf.scene.children]) props.set(o.name.replace(/\.\d+$/, ''), o);
    console.info(`Objets chargés : ${file}`);
    for (const fn of waiting) fn();
  }, undefined, () => console.warn(`${file} n'a pas pu être chargé : formes simples gardées.`));
}

function missingImage(gltf) {
  const defs = gltf.parser.json.materials ?? [];
  let missing = false;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const def = defs[gltf.parser.associations.get(o.material)?.materials];
    if (def?.pbrMetallicRoughness?.baseColorTexture && !o.material.map) missing = true;
  });
  return missing;
}

export const hasProp = (name) => props.has(name);

// Copie d'un objet (ex. prop('Fronde')), ou null s'il n'est pas là. On peut la déplacer, la tourner et changer sa
// taille librement : le modèle, dont la position et l'échelle servent à la compression, est à l'intérieur.
const CENTERED = ['Poche', 'Galet', 'Rouleau']; // rangés à côté des autres dans le fichier : on les ramène au centre
export function prop(name) {
  const src = props.get(name);
  if (!src) return null;
  let skinned = false;
  src.traverse((o) => { skinned ||= o.isSkinnedMesh; });
  const wrapper = new THREE.Group(), copy = skinned ? cloneSkinned(src) : src.clone(true);
  if (skinned) copy.position.set(0, 0, 0);
  if (CENTERED.includes(name)) copy.position.sub(new THREE.Box3().setFromObject(copy).getCenter(new THREE.Vector3()));
  wrapper.add(copy);
  return wrapper;
}

// fn est appelée à chaque arrivée d'objets (pour remplacer une forme simple déjà affichée)
export function onProps(fn) {
  waiting.push(fn);
  if (props.size) fn();
}

// Donne à un objet sa propre matière, d'une autre couleur (main de chaque personnage, pince de chaque équipe)
export function tint(root, name, color) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material.name.startsWith(name)) return;
    if (o.material.userData.shared) {
      const { gloss } = o.material.userData;
      o.material = reflective(o.material.clone(), gloss);
      o.material.userData = { gloss };
    }
    o.material.color.set(color);
  });
}

// ---------- Images ----------
const images = new Map();
const loader = new THREE.TextureLoader();

// color : image de couleurs (sinon : relief, simulation… lue telle quelle) · repeat : elle se répète
export function fxImage(file, { color = false, repeat = false, flipY = false, mipmaps = true } = {}) {
  if (images.has(file)) return images.get(file);
  const t = loader.load(`assets/fx/${file}`);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.flipY = flipY;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (!mipmaps) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  images.set(file, t);
  return t;
}
