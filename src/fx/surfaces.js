// Où un tir a-t-il vraiment frappé ? Les murs et les meubles qui bloquent sont des boîtes simples ; ici on cherche
// la surface dessinée juste là (position exacte, orientation) et sa matière : plâtre, bois, métal, verre…

import * as THREE from 'three';
import { room } from '../map.js';

const ray = new THREE.Raycaster();
ray.layers.enableAll();
let groupOf = () => null;
export const useSurfaces = (fn) => { groupOf = fn; };

// Matières de la vraie salle (nom dans le modèle), puis couleurs des salles simples (voir map.js)
const REAL = [
  [/Crepi|Enduit|Plafond|Mur_/, 'plaster'], [/Bois|Contreplaque|Porte|Carton/, 'wood'], [/Stratifie|Tableau|Plastique|Chant|Plinthe|Volet/, 'laminate'],
  [/Alu|Metal|Tole|Armoire|Convecteur|Peinture_Blanche|Tube/, 'metal'], [/Verre|Ecrans/, 'glass'], [/Sol/, 'tile'], [/Toile|Tapis/, 'cloth'],
];
const SIMPLE = { e8e2d0: 'plaster', cfd6da: 'plaster', b9c4c9: 'tile', d98c3c: 'wood', '2f6f8f': 'laminate', '1f4d3a': 'laminate', c23b3b: 'laminate' };

// Couleurs des éclats de chaque matière
export const CHIPS = {
  plaster: [0xe9e2d2, 0xd8d0be, 0xf2eee4], wood: [0xc9965a, 0xa87440, 0xdcb27a], laminate: [0xe6e2d8, 0xb08a5c, 0xcfcabd],
  metal: [0x9a9ea4, 0x7c8086], glass: [0xcfe6ea, 0xe8f6f8], tile: [0xcdbba6, 0xb9a48c], cloth: [0xd9d6cf],
};

function kindOf(material, y) {
  if (room.key !== 'realRoom') return SIMPLE[material.color?.getHexString()] ?? 'metal';
  for (const [name, kind] of REAL) if (name.test(material.name)) return kind;
  return y < 0.05 ? 'tile' : 'metal';
}

// point : endroit de l'arrêt · dir : direction du mouvement. Renvoie { point, normal, kind, detail }
// (detail : un petit objet, trop petit pour y laisser une marque)
export function surfaceAt(point, dir) {
  const d = dir.clone().normalize();
  const guess = { point: point.clone(), normal: guessNormal(point, d), kind: 'plaster', detail: false };
  const group = groupOf();
  if (!group) return guess;
  // Au contact, la vitesse peut longer la surface : on essaie aussi droit vers l'obstacle
  for (const v of [d, guess.normal.clone().negate()]) {
    ray.set(point.clone().addScaledVector(v, -0.45), v);
    ray.far = 1.1;
    const hit = ray.intersectObject(group, true).find((h) => h.object.visible && h.face);
    if (!hit) continue;
    const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (normal.dot(v) > 0) normal.negate();
    const material = [].concat(hit.object.material)[hit.face.materialIndex ?? 0] ?? hit.object.material;
    return { point: hit.point, normal, kind: kindOf(material, hit.point.y), detail: material.name === 'Details' };
  }
  return guess;
}

function guessNormal(p, d) {
  if (p.y < 0.2) return new THREE.Vector3(0, 1, 0);
  if (p.y > room.wallHeight - 0.2) return new THREE.Vector3(0, -1, 0);
  return Math.abs(d.x) > Math.abs(d.z) ? new THREE.Vector3(-Math.sign(d.x), 0, 0) : new THREE.Vector3(0, 0, -Math.sign(d.z) || 1);
}
