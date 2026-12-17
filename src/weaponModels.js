// Formes 3D (low-poly) du condensateur explosif et du câble coaxial, utilisées à trois endroits :
// en vol (weapons.js), dans la main à la 1re personne (viewmodel.js) et dans la main des autres
// personnages (heldWeapons.js). Formes et matières sont partagées : on ne les supprime jamais.

import * as THREE from 'three';

const mat = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.6 });

const M = {
  sleeve: mat(0x2346a0), // gaine bleue du condensateur
  stripe: mat(0xd5dbe5), // bande claire du côté « moins »
  top: mat(0xc3c8d0),    // dessus en aluminium
  vent: mat(0x5f6670),   // rainures de sécurité sur le dessus
  base: mat(0x1b1b1b),   // bouchon en caoutchouc
  leg: mat(0xb9bcc2),    // pattes métalliques
  cable: mat(0x151515),  // gaine noire du câble
  nut: mat(0xd2d4d8),    // écrou du connecteur
  pin: mat(0xe0bf5a),    // âme en cuivre
};

const G = {
  body: new THREE.CylinderGeometry(0.05, 0.05, 0.13, 12),
  stripe: new THREE.CylinderGeometry(0.0515, 0.0515, 0.126, 12, 1, true, -0.5, 1),
  top: new THREE.CylinderGeometry(0.047, 0.047, 0.008, 12),
  vent: new THREE.BoxGeometry(0.07, 0.004, 0.007),
  base: new THREE.CylinderGeometry(0.046, 0.046, 0.01, 12),
  longLeg: new THREE.CylinderGeometry(0.0045, 0.0045, 0.1, 5),
  shortLeg: new THREE.CylinderGeometry(0.0045, 0.0045, 0.085, 5),
  boot: new THREE.CylinderGeometry(0.02, 0.024, 0.06, 8).rotateX(Math.PI / 2),
  nut: new THREE.CylinderGeometry(0.03, 0.03, 0.03, 6).rotateX(Math.PI / 2),
  pin: new THREE.CylinderGeometry(0.005, 0.005, 0.03, 5).rotateX(Math.PI / 2),
  coil: new THREE.TorusGeometry(0.06, 0.011, 5, 16),
  loose: new THREE.CylinderGeometry(0.011, 0.011, 1, 5).rotateX(Math.PI / 2),
};

// Un tronçon de câble (hauteur 1 le long de y) : on l'étire entre deux points du câble lancé
export const CABLE_SEGMENT = new THREE.CylinderGeometry(0.016, 0.016, 1, 5);
export const CABLE_MATERIAL = M.cable;

function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

// Condensateur chimique de la taille d'une canette : debout, pattes vers le bas, centre en (0, 0, 0)
export function makeCapacitor() {
  const g = new THREE.Group();
  g.add(mesh(G.body, M.sleeve), mesh(G.stripe, M.stripe), mesh(G.top, M.top, 0, 0.068, 0), mesh(G.base, M.base, 0, -0.068, 0));
  for (const turn of [0, Math.PI / 2]) { // rainures en croix sur le dessus
    const v = mesh(G.vent, M.vent, 0, 0.073, 0);
    v.rotation.y = turn;
    g.add(v);
  }
  g.add(mesh(G.longLeg, M.leg, -0.018, -0.123, 0), mesh(G.shortLeg, M.leg, 0.018, -0.115, 0));
  return g;
}

// Bout du câble coaxial : manchon noir, écrou à six pans et âme en cuivre, pointé vers l'avant (+z)
export function makeConnector() {
  const g = new THREE.Group();
  g.add(mesh(G.boot, M.cable, 0, 0, -0.03), mesh(G.nut, M.nut, 0, 0, 0.012), mesh(G.pin, M.pin, 0, 0, 0.04));
  return g;
}

// Câble enroulé tenu en main : trois boucles un peu décalées, vues de biais
export function makeCableCoil() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const loop = mesh(G.coil, M.cable, 0, (i - 1) * 0.005, (i - 1) * 0.014);
    loop.rotation.x = (i - 1) * 0.18;
    g.add(loop);
  }
  g.rotation.y = 0.7;
  return g;
}

// Le bout du câble qui pend de la main, connecteur vers l'avant (caché pendant le coup de fouet)
export function makeCableEnd(length = 0.14) {
  const g = new THREE.Group();
  const loose = mesh(G.loose, M.cable, 0, 0, -length / 2);
  loose.scale.z = length;
  const tip = makeConnector();
  tip.position.z = -length - 0.03;
  tip.rotation.y = Math.PI; // connecteur pointé vers l'avant de l'arme (-z)
  g.add(loose, tip);
  return g;
}
