// Modèles 3D (.glb) rangés dans public/models/.
//
// - Personnages : modèles animés, fabriqués par blender/animer_personnages.py (squelette + animations Repos,
//   Marche, Tir, Lancer) à partir des modèles d'origine (hugues, arthur, gaspouille) ou des modèles faits
//   d'après une photo (victor, julien, mael : voir blender/personnages/).
// - Gilles n'a pas (encore) de modèle : forme simple avec son visage.
// - Vraie salle de TP (salle_tp.glb) : chargée seulement quand on y va (voir realRoom.js).
// - Personnages des happenings (roux…) : chargés juste après la vraie salle (voir happenings/actor.js).
// - Objets des attaques (mains, armes, capacites, generateur) : voir fx/props.js.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const BASE = 'models/';
const CHARACTERS = Object.fromEntries(['hugues', 'arthur', 'gaspouille', 'victor', 'julien', 'mael'].map((name) => [name, `${name}.glb`]));

const loaded = {}; // nom → { scene, animations }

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
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // certains fichiers sont compressés (meshopt)
  for (const [name, file] of Object.entries(CHARACTERS)) loadModel(loader, name, file, 1);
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
      makeMatte(gltf.scene);
      loaded[name] = gltf;
      console.info(`Modèle chargé : ${file}`);
    },
    undefined,
    () => { /* fichier absent : on garde la forme simple */ });
}

// Charge une salle détaillée et l'image de ses reflets, avec les mêmes précautions, puis appelle
// onLoad(gltf, reflets). Si un fichier manque, onLoad n'est pas appelé : la salle garde sa version simple.
export function loadRoomModel(file, reflectionsFile, onLoad, attempt = 1) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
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

// Charge le personnage d'un happening (compressé, lui aussi) : { scene, animations }
export async function loadActorModel(file, attempt = 1) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(BASE + file);
  if (!hasAllTextures(gltf) && attempt < 5) {
    await new Promise((done) => { whenVisible(1500 * attempt, done); });
    return loadActorModel(file, attempt + 1);
  }
  console.info(`Personnage chargé : ${file}`);
  return gltf;
}

// Envoie d'avance les images et les programmes à la carte graphique : un modèle apparaît sans figer le jeu.
// Au bout de 4 s, on l'affiche quoi qu'il arrive (onglet caché, carte graphique occupée…).
export async function sendToGPU(model, { scene, renderer, camera }) {
  const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  const send = async () => {
    const images = new Set();
    model.traverse((o) => {
      for (const v of Object.values(o.material ?? {})) if (v?.isTexture) images.add(v);
    });
    for (const image of images) {
      renderer.initTexture(image);
      await wait(16); // une image à la fois
    }
    await renderer.compileAsync(model, camera, scene);
  };
  await Promise.race([send().catch(() => {}), wait(4000)]);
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
