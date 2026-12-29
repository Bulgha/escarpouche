// La carte : salles de TP d'électronique, low-poly.
//  - la salle de TP (CONFIG.arena) : 1c1, 2c2 et entraînement ;
//  - la grande salle (CONFIG.bigArena) : 3c3. Trois allées séparées par de grandes étagères,
//    un abri devant chaque zone de départ et une baie de serveurs au centre ;
//  - la vraie salle de TP (CONFIG.realRoom) : au choix, dans tous les modes. Elle est dans realRoom.js.
// Les deux premières sont symétriques par demi-tour autour du centre : les équipes sont à égalité.
// Dans la vraie salle, qui ne l'est pas, les équipes changent de côté à chaque manche.
// Une seule salle est affichée à la fois, et elle n'est construite que la première fois qu'on y va.
// Les murs et les meubles qui bloquent sont des boîtes alignées sur les axes, rangées dans
// `arena.colliders` : un seul tableau, partagé par tout le jeu, mis à jour quand on change de salle.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { TEAM_INFO } from './teams.js';
import { buildRealRoom } from './realRoom.js';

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
  shelf: 0x7d8794,   // grandes étagères (grande salle)
  rack: 0x1c2127,    // baie de serveurs (grande salle)
};

// Matériaux partagés : un par couleur (ils ne changent jamais ensuite)
const materials = new Map();
function mat(color) {
  if (!materials.has(color)) {
    materials.set(color, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8 }));
  }
  return materials.get(color);
}
const NEON = new THREE.MeshBasicMaterial({ color: 0xffffff });
const SCREEN = new THREE.MeshBasicMaterial({ color: COLORS.screen });
const PANEL = new THREE.MeshBasicMaterial({ color: 0x88ccff });

// La salle en cours : une copie de CONFIG.arena, CONFIG.bigArena ou CONFIG.realRoom (dimensions, points
// d'apparition, trajet du mannequin), avec `key`, son nom dans CONFIG. Le reste du jeu lit la salle ici.
export const room = {};

export class Arena {
  // renderer et camera : pour préparer l'affichage de la vraie salle sans figer le jeu
  constructor({ scene, renderer, camera }) {
    Object.assign(this, { scene, renderer, camera });
    this.colliders = [];    // murs et meubles qui bloquent, dans la salle en cours
    this.rooms = new Map(); // salles déjà construites : nom dans CONFIG → { group, colliders, openings }
    this.onChange = null;   // appelé après chaque changement de salle (zone couverte par les ombres)
  }

  // Passe dans la salle demandée : 'arena' (salle de TP), 'bigArena' (grande salle) ou 'realRoom' (vraie salle)
  use(key) {
    if (!FURNISH[key] && key !== 'realRoom') key = 'arena';
    if (room.key === key) return;
    if (!this.rooms.has(key)) {
      this.rooms.set(key, key === 'realRoom' ? buildRealRoom(this, CONFIG.realRoom)
        : buildRoom(this.scene, CONFIG[key], FURNISH[key]));
    }
    for (const [k, r] of this.rooms) r.group.visible = k === key;
    this.colliders.splice(0, this.colliders.length, ...this.rooms.get(key).colliders);
    this.openings = this.rooms.get(key).openings ?? null; // portes et fenêtres qui s'ouvrent (vraie salle seulement)
    for (const k of Object.keys(room)) delete room[k];
    Object.assign(room, CONFIG[key], { key });
    this.onChange?.(room);
  }
}

// Construit une salle : sol, plafond, murs, puis les meubles placés par `furnish`
function buildRoom(scene, { width: W, length: L, wallHeight: H }, furnish) {
  const colliders = [];
  const group = new THREE.Group();
  scene.add(group);

  // Ajoute une boîte visible ; si solid=true, elle bloque le joueur.
  // `material` peut être une liste de 6 matériaux, un par face : +x, -x, +y (dessus), -y, +z, -z.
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
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({
    color: COLORS.floor, flatShading: true, roughness: 0.8, map: makeTileTexture(W, L),
  }));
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

  // ---------- Meubles ----------
  // Paillasse : plateau + pieds + équipement posé dessus.
  function bench(x, z, w, d) {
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

  // Oscilloscope posé sur une paillasse, écran tourné vers +z ou -z (facing = 1 ou -1),
  // ou vers +x ou -x avec alongX
  function oscilloscope(x, z, facing, alongX = false) {
    if (alongX) {
      box(0.45, 0.4, 0.6, x, 1.2, z, mat(COLORS.scope), false);
      box(0.02, 0.24, 0.32, x + facing * 0.235, 1.22, z - 0.08, SCREEN, false);
    } else {
      box(0.6, 0.4, 0.45, x, 1.2, z, mat(COLORS.scope), false);
      box(0.32, 0.24, 0.02, x - 0.08, 1.22, z + facing * 0.235, SCREEN, false);
    }
  }

  // Alimentation de labo (même principe)
  function supply(x, z, facing, alongX = false) {
    box(0.35, 0.3, 0.35, x, 1.15, z, mat(COLORS.supply), false);
    if (alongX) box(0.02, 0.08, 0.2, x + facing * 0.18, 1.2, z, PANEL, false);
    else box(0.2, 0.08, 0.02, x, 1.2, z + facing * 0.18, PANEL, false);
  }

  function stool(x, z) {
    box(0.4, 0.06, 0.4, x, 0.65, z, mat(COLORS.stool), false);
    box(0.08, 0.62, 0.08, x, 0.31, z, mat(COLORS.benchLeg), false);
  }

  function cabinet(x, z, w, d) {
    box(w, 2.2, d, x, 1.1, z, mat(COLORS.cabinet));
  }

  // Grande étagère de rangement (2,2 m : trop haute pour sauter dessus),
  // avec des bacs de composants sur ses deux grands côtés
  function shelf(x, z, w, d) {
    const side = shelfMaterial(Math.max(w, d));
    const plain = mat(COLORS.shelf);
    const faces = d > w ? [side, side, plain, plain, plain, plain] : [plain, plain, plain, plain, side, side];
    box(w, 2.2, d, x, 1.1, z, faces);
  }

  // Baie de serveurs : grande armoire noire couverte de voyants
  function rack(x, z, w, d) {
    const side = rackMaterial();
    box(w, 2.2, d, x, 1.1, z, [side, side, mat(COLORS.rack), mat(COLORS.rack), side, side]);
  }

  // Zone peinte au sol (le départ d'une équipe, à sa couleur) : fond léger et bord bien visible
  function floorZone(x, z, w, d, color) {
    const paint = (opacity) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const flat = (pw, pd, px, pz, material) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd).rotateX(-Math.PI / 2), material);
      mesh.position.set(px, 0.01, pz);
      group.add(mesh);
    };
    flat(w, d, x, z, paint(0.16));
    const edge = paint(0.75), e = 0.15;
    flat(w, e, x, z - d / 2 + e / 2, edge);
    flat(w, e, x, z + d / 2 - e / 2, edge);
    flat(e, d - 2 * e, x - w / 2 + e / 2, z, edge);
    flat(e, d - 2 * e, x + w / 2 - e / 2, z, edge);
  }

  furnish({ box, bench, oscilloscope, supply, stool, cabinet, shelf, rack, floorZone, W, L, H });
  return { group, colliders };
}

// ---------- Salle de TP (1c1, 2c2, entraînement) ----------
function furnishLab({ box, bench, oscilloscope, supply, stool, cabinet, W, H }) {
  // Néons au plafond (décor)
  for (const z of [-9, -3, 3, 9]) {
    for (const x of [-5, 5]) box(3, 0.08, 0.4, x, H - 0.05, z, NEON, false);
  }

  // Tableaux sur les deux murs latéraux (un de chaque côté → équitable)
  box(0.08, 1.6, 5, -W / 2 + 0.05, 2, 0, mat(COLORS.board), false);
  box(0.08, 1.6, 5, W / 2 - 0.05, 2, 0, mat(COLORS.board), false);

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
}

// ---------- Grande salle (3c3) ----------
// 30 × 40 m (voir CONFIG.bigArena). Les Bleus partent de z > 0, les Rouges de z < 0.
// Au milieu de la salle, deux rangées d'étagères (x = ±5,5) font trois allées : gauche, centre, droite.
// On passe d'une allée à l'autre au centre (z entre -3 et 3), par un passage étroit au milieu
// de chaque rangée, ou près des zones de départ.
function furnishBigLab({ box, bench, oscilloscope, supply, stool, cabinet, shelf, rack, floorZone, W, L, H }) {
  // Néons au plafond (décor)
  for (const z of [-15, -9, -3, 3, 9, 15]) {
    for (const x of [-10, 0, 10]) box(3, 0.08, 0.4, x, H - 0.05, z, NEON, false);
  }

  // Tableaux au milieu des deux murs latéraux
  box(0.08, 1.6, 6, -W / 2 + 0.05, 2, 0, mat(COLORS.board), false);
  box(0.08, 1.6, 6, W / 2 - 0.05, 2, 0, mat(COLORS.board), false);

  // Une moitié de la salle (z > 0, côté Bleus). Tout est copié en miroir (x → -x, z → -z).
  function half(s) {
    const X = (x) => x * s;
    const Z = (z) => z * s;

    // Zone de départ, peinte au sol à la couleur de l'équipe, et son abri : une grande étagère
    // devant elle, pour que les deux équipes ne se voient pas en début de manche
    floorZone(X(0), Z(17.1), 12, 5.8, (s > 0 ? TEAM_INFO.A : TEAM_INFO.B).color);
    shelf(X(0), Z(13.6), 6, 0.8);
    stool(X(-1.5), Z(15));
    stool(X(1.8), Z(15.3));
    box(5, 1.6, 0.08, X(0), 2, Z(L / 2 - 0.05), mat(COLORS.board), false); // tableau au mur du fond
    cabinet(X(-14.4), Z(16.5), 1.2, 3);  // armoire dans le coin
    cabinet(X(9), Z(19.4), 3, 1.2);      // armoire contre le mur du fond

    // Les deux rangées d'étagères qui séparent les allées, avec un passage de 1 m au milieu
    for (const x of [-5.5, 5.5]) {
      shelf(X(x), Z(4.75), 0.8, 3.5);
      shelf(X(x), Z(9.25), 0.8, 3.5);
    }

    // Allée du centre : une paillasse pour se couvrir
    bench(X(-2.5), Z(7.5), 3, 1.2);
    oscilloscope(X(-3.2), Z(7.5), -s);
    supply(X(-1.6), Z(7.5), -s);
    stool(X(-2.5), Z(8.6));

    // Allée de gauche (x < 0 pour les Bleus) : longue paillasse contre le mur, une autre en travers
    bench(X(-13.3), Z(7), 1.4, 6);
    oscilloscope(X(-13.3), Z(8.6), s, true);
    oscilloscope(X(-13.3), Z(5.6), s, true);
    supply(X(-13.3), Z(7.1), s, true);
    stool(X(-12.1), Z(8.2));
    stool(X(-12.1), Z(5.4));
    bench(X(-9.5), Z(2.6), 4, 1.2);
    supply(X(-10.6), Z(2.6), -s);
    oscilloscope(X(-8.6), Z(2.6), -s);

    // Allée de droite : une paillasse au milieu de l'allée, une armoire contre le mur
    bench(X(10), Z(6), 1.4, 4);
    oscilloscope(X(10), Z(5), -s);
    supply(X(10), Z(7), -s);
    stool(X(11.1), Z(4.6));
    cabinet(X(14.4), Z(9), 1.2, 3);
  }
  half(1);
  half(-1);

  // Centre (déjà symétrique) : une baie de serveurs entre deux paillasses
  rack(0, 0, 1.2, 1.2);
  bench(-2.6, 0, 1.4, 4);
  bench(2.6, 0, 1.4, 4);
  oscilloscope(-2.6, 0.9, -1, true);
  oscilloscope(2.6, -0.9, 1, true);
  supply(-2.6, -1.1, -1, true);
  supply(2.6, 1.1, 1, true);
}

const FURNISH = { arena: furnishLab, bigArena: furnishBigLab };

// ---------- Textures dessinées par code (aucun fichier nécessaire) ----------

// Petite texture de carrelage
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

// Côté d'une grande étagère : un motif de 1,2 m de large (montants, 4 planches, bacs de composants),
// répété sur toute la longueur. Un matériau par longueur d'étagère.
let shelfCanvas = null;
const shelfMaterials = new Map();
function shelfMaterial(length) {
  if (!shelfMaterials.has(length)) {
    shelfCanvas ??= drawShelf();
    const tex = new THREE.CanvasTexture(shelfCanvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, Math.round(length / 1.2)), 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    shelfMaterials.set(length, new THREE.MeshStandardMaterial({ map: tex, flatShading: true, roughness: 0.8 }));
  }
  return shelfMaterials.get(length);
}

function drawShelf() {
  const c = document.createElement('canvas');
  c.width = 128;  // 1,2 m
  c.height = 256; // 2,2 m
  const g = c.getContext('2d');
  g.fillStyle = '#3b424b'; // fond de l'étagère
  g.fillRect(0, 0, 128, 256);
  const bins = ['#d64545', '#f2b134', '#3b82f6', '#2fbf71', '#e8e2d0', '#f2b134', '#3b82f6', '#d64545'];
  for (let level = 0; level < 4; level++) {
    const y = 250 - level * 62; // planche de cet étage
    for (let i = 0; i < 2; i++) {
      const x = 10 + i * 56;
      g.fillStyle = bins[(level * 2 + i) % bins.length]; // bac de composants
      g.fillRect(x, y - 34, 50, 34);
      g.fillStyle = 'rgba(255, 255, 255, 0.85)';         // son étiquette
      g.fillRect(x + 15, y - 24, 20, 9);
    }
    g.fillStyle = '#9aa5b1';
    g.fillRect(0, y, 128, 6);
  }
  g.fillStyle = '#9aa5b1'; // montants et dessus
  g.fillRect(0, 0, 6, 256);
  g.fillRect(122, 0, 6, 256);
  g.fillRect(0, 0, 128, 6);
  return c;
}

// Façade de la baie de serveurs : des serveurs empilés et leurs voyants, qui brillent un peu
let rackMat = null;
function rackMaterial() {
  if (!rackMat) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#15191e';
    g.fillRect(0, 0, 128, 256);
    const leds = ['#33ff99', '#33ff99', '#ffb020', '#4da3ff'];
    for (let i = 0; i < 11; i++) {
      const y = 12 + i * 22;
      g.fillStyle = '#2b323b'; // un serveur
      g.fillRect(10, y, 108, 17);
      g.fillStyle = '#1d2228'; // sa grille d'aération
      g.fillRect(14, y + 4, 60, 9);
      for (let k = 0; k < 3; k++) {
        g.fillStyle = leds[(i + k * 3) % leds.length];
        g.fillRect(84 + k * 10, y + 6, 5, 5);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    rackMat = new THREE.MeshStandardMaterial({
      map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, flatShading: true, roughness: 0.6,
    });
  }
  return rackMat;
}
