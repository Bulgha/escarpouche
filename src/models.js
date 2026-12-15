// Modèles 3D facultatifs (.glb).
//
// Dépose un fichier .glb dans public/models/ avec l'un des noms ci-dessous :
// le jeu l'utilise automatiquement à la place de la forme simple.
// S'il manque (ou ne se charge pas), la forme simple dessinée par le code est gardée.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const MODEL_FILES = {
  hugues: 'models/hugues.glb',
  arthur: 'models/arthur.glb',
  gaspouille: 'models/gaspouille.glb',
  generator: 'models/generateur.glb',
  pince: 'models/pince.glb',
  shield: 'models/bouclier.glb',
};

const loaded = {}; // nom → scène chargée (ou absent)

// Charge en arrière-plan tous les modèles présents. Ne bloque jamais le jeu.
export function preloadModels() {
  const loader = new GLTFLoader();
  for (const [name, url] of Object.entries(MODEL_FILES)) {
    loader.load(url,
      (gltf) => { loaded[name] = gltf.scene; console.info(`Modèle chargé : ${url}`); },
      undefined,
      () => { /* fichier absent : on garde la forme simple */ });
  }
}

// Renvoie une copie du modèle, mise à l'échelle pour que sa plus grande
// dimension (ou sa hauteur si fitHeight) vaille `size`, posée sur y = 0 et centrée.
// Renvoie null si le modèle n'est pas disponible.
export function getModel(name, size, { fitHeight = false } = {}) {
  const src = loaded[name];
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
