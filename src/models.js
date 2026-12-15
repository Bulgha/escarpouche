// Modèles 3D (.glb) rangés dans public/models/.
//
// - Personnages (hugues, arthur, gaspouille) : modèles animés, fabriqués par blender/animer.ps1
//   à partir des modèles d'origine (squelette + animations Repos, Marche, Tir, Lancer).
// - Objets facultatifs (générateur, pince, bouclier) : s'ils sont absents, la forme simple
//   dessinée par le code est gardée.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const BASE = 'models/';
export const MODEL_FILES = {
  hugues: 'hugues.glb',
  arthur: 'arthur.glb',
  gaspouille: 'gaspouille.glb',
  generator: 'generateur.glb',
  pince: 'pince.glb',
  shield: 'bouclier.glb',
};

const loaded = {}; // nom → { scene, animations }

// Charge en arrière-plan tous les modèles présents. Ne bloque jamais le jeu.
export function preloadModels() {
  const loader = new GLTFLoader();
  for (const [name, file] of Object.entries(MODEL_FILES)) {
    loader.load(BASE + file,
      (gltf) => {
        gltf.animations = gltf.animations.map(withoutStillTracks);
        loaded[name] = gltf;
        console.info(`Modèle chargé : ${file}`);
      },
      undefined,
      () => { /* fichier absent : on garde la forme simple */ });
  }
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
