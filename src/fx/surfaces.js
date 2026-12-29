// Où un tir a-t-il vraiment frappé ? Les murs et les meubles qui bloquent sont des boîtes simples ; ici on cherche
// la surface dessinée juste là (position exacte, orientation) et sa matière : plâtre, bois, métal, verre…

import * as THREE from 'three';
import { room } from '../map.js';

let groupOf = () => null; // salle affichée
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

// ---------- Grille : quels triangles y a-t-il dans chaque cube de 40 cm ? ----------
// La vraie salle en compte 270 000 : les essayer tous à chaque impact figerait l'image. Un tir n'en regarde que les voisins.
const CELL = 0.4;

class TriangleGrid {
  constructor(meshes) {
    // Tous les sommets, à leur place dans la salle, et les triangles de tous les objets à la suite
    const box = new THREE.Box3(), v = new THREE.Vector3();
    this.parts = meshes.map((mesh) => {
      const { index, attributes: { position }, groups } = mesh.geometry, points = new Float32Array(position.count * 3);
      mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < position.count; i++) {
        box.expandByPoint(v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
        v.toArray(points, i * 3);
      }
      return { points, index: index?.array ?? null, count: (index?.count ?? position.count) / 3, groups, materials: [].concat(mesh.material) };
    });
    this.min = box.min;
    this.size = box.getSize(new THREE.Vector3()).toArray().map((s) => Math.floor(s / CELL) + 1);
    // Combien de triangles par cube, puis lesquels : first[c] à first[c + 1] dans la liste
    const first = this.first = new Uint32Array(this.size[0] * this.size[1] * this.size[2] + 1);
    this.each((c) => { first[c + 1]++; });
    for (let c = 1; c < first.length; c++) first[c] += first[c - 1];
    const next = first.slice();
    this.list = new Uint32Array(first.at(-1));
    this.each((c, id) => { this.list[next[c]++] = id; });
  }

  // Appelle fn(cube, triangle) pour chaque cube que touche la boîte de chaque triangle
  each(fn) {
    let id = 0;
    const lo = [0, 0, 0], hi = [0, 0, 0];
    for (const { points, index, count } of this.parts) {
      for (let t = 0; t < count; t++, id++) {
        const a = (index ? index[t * 3] : t * 3) * 3, b = (index ? index[t * 3 + 1] : t * 3 + 1) * 3, c = (index ? index[t * 3 + 2] : t * 3 + 2) * 3;
        for (let k = 0; k < 3; k++) {
          lo[k] = this.cell(Math.min(points[a + k], points[b + k], points[c + k]), k);
          hi[k] = this.cell(Math.max(points[a + k], points[b + k], points[c + k]), k);
        }
        this.cubes(lo, hi, (cube) => fn(cube, id));
      }
    }
  }

  cell(x, k) { return Math.min(this.size[k] - 1, Math.max(0, Math.floor((x - this.min.getComponent(k)) / CELL))); }

  cubes([x0, y0, z0], [x1, y1, z1], fn) {
    const [w, h] = this.size;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fn(x + w * (y + h * z));
  }

  // Premier triangle touché en partant de `from`, dans la direction v (longueur 1), à moins de `far` mètres
  cast(from, v, far) {
    const end = from.clone().addScaledVector(v, far), axes = [0, 1, 2];
    const lo = axes.map((k) => this.cell(Math.min(from.getComponent(k), end.getComponent(k)), k)), hi = axes.map((k) => this.cell(Math.max(from.getComponent(k), end.getComponent(k)), k));
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Vector3();
    let best = null, near = far;
    this.cubes(lo, hi, (cube) => {
      for (let i = this.first[cube]; i < this.first[cube + 1]; i++) {
        let t = this.list[i], p = 0;
        while (t >= this.parts[p].count) t -= this.parts[p++].count;
        const { points, index, groups, materials } = this.parts[p], at = (j) => (index ? index[t * 3 + j] : t * 3 + j) * 3;
        a.fromArray(points, at(0)); b.fromArray(points, at(1)).sub(a); c.fromArray(points, at(2)).sub(a);
        n.crossVectors(b, c);
        const facing = -v.dot(n);
        if (Math.abs(facing) < 1e-12) continue;
        // Point du triangle rencontré par la droite (méthode de Möller et Trumbore)
        a.subVectors(from, a);
        const d = a.dot(n) / facing;
        if (d < 0 || d > near) continue;
        q.crossVectors(a, v);
        const r = c.dot(q) / facing, s = -b.dot(q) / facing;
        if (s < 0 || r < 0 || s + r > 1) continue;
        const material = materials[groups.find((g) => t * 3 >= g.start && t * 3 < g.start + g.count)?.materialIndex ?? 0] ?? materials[0];
        if (facing < 0 && material.side === THREE.FrontSide) continue; // vu de dos : invisible
        near = d;
        best = { point: from.clone().addScaledVector(v, d), normal: n.clone().normalize(), material };
      }
    });
    return best;
  }
}

// Grille de la salle affichée. À refaire quand ses objets changent : autre salle (effects.js), modèle détaillé enfin
// chargé (realRoom.js). Cela prend un dixième de seconde, jamais pendant un tir.
let grid = null;
export function prepareSurfaces() {
  const meshes = [];
  groupOf()?.traverseVisible((o) => { if (o.isMesh) meshes.push(o); });
  grid = meshes.length ? new TriangleGrid(meshes) : null;
}

// point : endroit de l'arrêt · dir : direction du mouvement. Renvoie { point, normal, kind, detail }
// (detail : un petit objet, trop petit pour y laisser une marque)
export function surfaceAt(point, dir) {
  const d = dir.clone().normalize();
  const guess = { point: point.clone(), normal: guessNormal(point, d), kind: 'plaster', detail: false };
  if (!grid) return guess;
  // Au contact, la vitesse peut longer la surface : on essaie aussi droit vers l'obstacle
  for (const v of [d, guess.normal.clone().negate()]) {
    const hit = grid.cast(point.clone().addScaledVector(v, -0.45), v, 1.1);
    if (!hit) continue;
    if (hit.normal.dot(v) > 0) hit.normal.negate();
    return { point: hit.point, normal: hit.normal, kind: kindOf(hit.material, hit.point.y), detail: hit.material.name === 'Details' };
  }
  return guess;
}

function guessNormal(p, d) {
  if (p.y < 0.2) return new THREE.Vector3(0, 1, 0);
  if (p.y > room.wallHeight - 0.2) return new THREE.Vector3(0, -1, 0);
  return Math.abs(d.x) > Math.abs(d.z) ? new THREE.Vector3(-Math.sign(d.x), 0, 0) : new THREE.Vector3(0, 0, -Math.sign(d.z) || 1);
}
