// La carte : salle de TP d'électronique, low-poly.
// Chaque meuble qui bloque le joueur est ajouté à `colliders` (boîtes alignées sur les axes).
// La salle est symétrique par rotation de 180° autour du centre : les deux spawns sont équitables.

import * as THREE from 'three';
import { CONFIG } from './config.js';

const COLORS = {
  floor: 0xb9c4c9,
  wall: 0xe8e2d0,
  ceiling: 0xf2f2f2,
  benchTop: 0x2f6f8f,
  benchLeg: 0x444a52,
  cabinet: 0xd98c3c,
  scope: 0x3a4250,
  screen: 0x33ff99,
  supply: 0x9aa3ad,
  stool: 0xc23b3b,
  board: 0x1f4d3a,
};

const mat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8, ...extra });

export function buildArena(scene) {
  const { width: W, length: L, wallHeight: H } = CONFIG.arena;
  const colliders = [];
  const group = new THREE.Group();
  scene.add(group);

  // Ajoute une boîte visible ; si solid=true, elle bloque le joueur.
  function box(w, h, d, x, y, z, material, solid = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (solid) colliders.push(new THREE.Box3().setFromObject(mesh));
    return mesh;
  }

  // ---------- Sol, plafond, murs ----------
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), mat(COLORS.floor));
  floor.material.map = makeTileTexture(W, L);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshBasicMaterial({ color: 0xcfd6da }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  group.add(ceiling);

  const wallMat = mat(COLORS.wall);
  const t = 0.4; // épaisseur des murs
  box(W + 2 * t, H, t, 0, H / 2, -L / 2 - t / 2, wallMat);
  box(W + 2 * t, H, t, 0, H / 2, L / 2 + t / 2, wallMat);
  box(t, H, L, -W / 2 - t / 2, H / 2, 0, wallMat);
  box(t, H, L, W / 2 + t / 2, H / 2, 0, wallMat);

  // Néons au plafond (décor)
  const neonMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const z of [-9, -3, 3, 9]) {
    for (const x of [-5, 5]) box(3, 0.08, 0.4, x, H - 0.05, z, neonMat, false);
  }

  // Tableaux sur les deux murs latéraux (un de chaque côté → équitable)
  box(0.08, 1.6, 5, -W / 2 + 0.05, 2, 0, mat(COLORS.board), false);
  box(0.08, 1.6, 5, W / 2 - 0.05, 2, 0, mat(COLORS.board), false);

  // ---------- Meubles ----------
  // Paillasse : plateau + pieds + équipement posé dessus.
  function bench(x, z, w, d, rotY = 0) {
    const h = 1.0;
    const top = box(w, 0.1, d, x, h - 0.05, z, mat(COLORS.benchTop), false);
    // bloc plein sous le plateau (couverture)
    box(w - 0.1, h - 0.1, d - 0.2, x, (h - 0.1) / 2, z, mat(COLORS.benchLeg), false);
    colliders.push(new THREE.Box3(
      new THREE.Vector3(x - w / 2, 0, z - d / 2),
      new THREE.Vector3(x + w / 2, h, z + d / 2),
    ));
    return top;
  }

  function oscilloscope(x, z, facing) {
    box(0.6, 0.4, 0.45, x, 1.2, z, mat(COLORS.scope), false);
    const screen = box(0.32, 0.24, 0.02, x - 0.08, 1.22, z + facing * 0.235,
      new THREE.MeshBasicMaterial({ color: COLORS.screen }), false);
    screen.userData.blink = true;
  }

  function supply(x, z, facing) {
    box(0.35, 0.3, 0.35, x, 1.15, z, mat(COLORS.supply), false);
    box(0.2, 0.08, 0.02, x, 1.2, z + facing * 0.18,
      new THREE.MeshBasicMaterial({ color: 0x88ccff }), false);
  }

  function stool(x, z) {
    box(0.4, 0.06, 0.4, x, 0.65, z, mat(COLORS.stool), false);
    box(0.08, 0.62, 0.08, x, 0.31, z, mat(COLORS.benchLeg), false);
  }

  function cabinet(x, z, w, d) {
    box(w, 2.2, d, x, 1.1, z, mat(COLORS.cabinet));
  }

  // Une moitié de la salle (z > 0). Tout est copié en miroir (x → -x, z → -z).
  function half(s) {
    // s = +1 pour la moitié A, -1 pour la moitié B
    const X = (x) => x * s;
    const Z = (z) => z * s;

    // Petite paillasse devant le spawn
    bench(X(0), Z(8.5), 3, 1);
    stool(X(-1), Z(9.5));
    stool(X(1), Z(9.5));

    // Paillasses latérales
    bench(X(-5.5), Z(5.5), 4.5, 1.4);
    oscilloscope(X(-6.5), Z(5.5), -s);
    supply(X(-4.8), Z(5.5), -s);
    stool(X(-6), Z(4.3));

    bench(X(5.5), Z(2.5), 4.5, 1.4);
    oscilloscope(X(5), Z(2.5), -s);
    supply(X(6.7), Z(2.5), -s);
    stool(X(4.5), Z(3.7));

    // Armoires contre les murs
    cabinet(X(-9.2), Z(11), 1.2, 2.5);
    cabinet(X(9.2), Z(6), 1.2, 2);
  }
  half(1);
  half(-1);

  // Paillasse centrale (déjà symétrique)
  bench(0, 0, 1.4, 5);
  oscilloscope(0, 1.2, 1);
  oscilloscope(0, -1.2, -1);

  return { group, colliders };
}

// Petite texture de carrelage générée par code (aucun fichier nécessaire)
function makeTileTexture(W, L) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#d7dde0';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#9aa5ab';
  g.lineWidth = 2;
  g.strokeRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(W, L);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
