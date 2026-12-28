// Modèles 3D (.glb) rangés dans public/models/.
//
// - Personnages (hugues, arthur, gaspouille) : modèles animés, fabriqués par blender/animer.ps1
//   à partir des modèles d'origine (squelette + animations Repos, Marche, Tir, Lancer).
// - Julien, Mael, Victor et Gilles n'ont pas (encore) de modèle : forme simple avec leur visage.
// - Objets facultatifs (générateur, pince à ramasser de « Fin de séance ») : s'ils sont absents,
//   la forme simple dessinée par le code est gardée.
// - Vraie salle de TP (salle_tp.glb) : chargée seulement quand on y va (voir realRoom.js).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const BASE = 'models/';
export const MODEL_FILES = {
  hugues: 'hugues.glb',
  arthur: 'arthur.glb',
  gaspouille: 'gaspouille.glb',
  generator: 'generateur.glb',
  pince: 'pince.glb',
};

const loaded = {}; // nom → { scene, animations }
const CHARACTERS = ['hugues', 'arthur', 'gaspouille'];

// La peau et les vêtements des personnages n'indiquent pas s'ils sont en métal : le format .glb
// les considère alors comme 100 % métal, ce qui les rend presque noirs (un métal ne fait que
// refléter son entourage, et le jeu n'en a pas). On les rend mats, comme le reste de la carte.
function makeMatte(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (m.metalness === 1 && !m.metalnessMap) m.metalness = 0;
    }
  });
}

// Charge en arrière-plan tous les modèles présents. Ne bloque jamais le jeu.
export function preloadModels() {
  const loader = new GLTFLoader();
  for (const [name, file] of Object.entries(MODEL_FILES)) loadModel(loader, name, file, 1);
}

function loadModel(loader, name, file, attempt) {
  loader.load(BASE + file,
    (gltf) => {
      // Le navigateur refuse parfois de décoder les images (mémoire pleine, onglet caché) :
      // le personnage serait gris. On recharge le modèle un peu plus tard, onglet affiché.
      if (!hasAllTextures(gltf) && attempt < 5) {
        console.warn(`Textures de ${file} non chargées, nouvel essai…`);
        whenVisible(1500 * attempt, () => loadModel(loader, name, file, attempt + 1));
        return;
      }
      gltf.animations = gltf.animations.map(withoutStillTracks);
      if (CHARACTERS.includes(name)) makeMatte(gltf.scene);
      loaded[name] = gltf;
      console.info(`Modèle chargé : ${file}`);
    },
    undefined,
    () => { /* fichier absent : on garde la forme simple */ });
}

// Charge une salle détaillée et l'image de ses reflets, avec les mêmes précautions, puis appelle
// onLoad(gltf, reflets). Si un fichier manque, onLoad n'est pas appelé : la salle garde sa version simple.
export function loadRoomModel(file, reflectionsFile, onLoad, attempt = 1) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // le fichier est compressé (meshopt)
  const images = new THREE.TextureLoader();
  Promise.all([loader.loadAsync(BASE + file), images.loadAsync(BASE + reflectionsFile)]).then(([gltf, reflections]) => {
    if (!hasAllTextures(gltf) && attempt < 5) {
      console.warn(`Textures de ${file} non chargées, nouvel essai…`);
      whenVisible(1500 * attempt, () => loadRoomModel(file, reflectionsFile, onLoad, attempt + 1));
      return;
    }
    reflections.flipY = false;
    reflections.generateMipmaps = false;
    reflections.minFilter = THREE.LinearFilter;
    console.info(`Salle chargée : ${file}`);
    onLoad(gltf, reflections);
  }, () => console.warn(`${file} n'a pas pu être chargé : la salle reste en version simple.`));
}

// Vrai si chaque matériau qui doit avoir une image (texture) l'a bien reçue
function hasAllTextures(gltf) {
  const defs = gltf.parser.json.materials ?? [];
  let ok = true;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      const def = defs[gltf.parser.associations.get(m)?.materials];
      if (def?.pbrMetallicRoughness?.baseColorTexture && !m.map) ok = false;
      if (def?.occlusionTexture && !m.aoMap) ok = false; // la lumière de la salle
    }
  });
  return ok;
}

// Lance fn après `ms` millisecondes, et seulement quand l'onglet est affiché
function whenVisible(ms, fn) {
  setTimeout(() => {
    if (!document.hidden) return fn();
    document.addEventListener('visibilitychange', function once() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', once);
      fn();
    });
  }, ms);
}

export const hasModel = (name) => !!loaded[name];

// Renvoie une copie (non animée) du modèle, mise à l'échelle pour que sa plus grande
// dimension (ou sa hauteur si fitHeight) vaille `size`, posée sur y = 0 et centrée.
// Renvoie null si le modèle n'est pas disponible.
export function getModel(name, size, { fitHeight = false } = {}) {
  const src = loaded[name]?.scene;
  if (!src) return null;
  const obj = src.clone(true);
  const box = new THREE.Box3().setFromObject(obj);
  const dims = box.getSize(new THREE.Vector3());
  const ref = fitHeight ? dims.y : Math.max(dims.x, dims.y, dims.z);
  if (ref > 0) obj.scale.multiplyScalar(size / ref);
  const box2 = new THREE.Box3().setFromObject(obj);
  const center = box2.getCenter(new THREE.Vector3());
  obj.position.sub(new THREE.Vector3(center.x, box2.min.y, center.z));
  obj.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  const wrapper = new THREE.Group();
  wrapper.add(obj);
  return wrapper;
}

// Renvoie une copie d'un personnage animé : { scene, clips } (déjà à la bonne taille, pieds en y = 0),
// ou null s'il n'est pas (encore) chargé.
export function getCharacterModel(name) {
  const g = loaded[name];
  if (!g || !g.animations.length) return null;
  return { scene: cloneSkinned(g.scene), clips: g.animations };
}

// Retire d'une animation les os qui ne bougent pas : ainsi "Tir" (bras) peut se jouer
// en même temps que "Marche" (jambes) sans la figer.
function withoutStillTracks(clip) {
  clip.tracks = clip.tracks.filter((t) => {
    const n = t.getValueSize();
    for (let i = n; i < t.values.length; i++) {
      if (Math.abs(t.values[i] - t.values[i % n]) > 1e-4) return true;
    }
    return false;
  });
  return clip;
}
