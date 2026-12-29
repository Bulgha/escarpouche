// Formes 3D des armes, utilisées à trois endroits : en vol (weapons.js), dans la main des autres personnages
// (heldWeapons.js) et sur l'écran de choix (portraits.js).
// Ce sont les modèles réalistes de public/models/armes.glb ; s'ils ne sont pas (encore) chargés, des formes simples.

import * as THREE from 'three';
import { prop } from './fx/props.js';
import { SHEATH } from './fx/rigs.js';

const mat = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7 });
const WOOD = mat(0xb9793a), STONE = mat(0x8a8580), BLUE = mat(0x2346a0), STEEL = mat(0xc3c8d0), PINK = mat(0xe58aa8);

function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
const group = (...parts) => new THREE.Group().add(...parts);

// Caillou du lance-pierre
export const makePebble = () => prop('Galet') ?? mesh(new THREE.IcosahedronGeometry(0.014, 0), STONE);

// Fléchette de la sarbacane, pointe vers l'avant (-z)
export const makeDart = () => prop('Flechette') ?? group(
  mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.12, 5).rotateX(Math.PI / 2), STEEL, 0, 0, -0.06), mesh(new THREE.SphereGeometry(0.014, 6, 4), PINK, 0, 0, 0.02));

// Boomerang à plat, la pointe du V vers l'avant
export function makeBoomerang() {
  const real = prop('Boomerang');
  if (real) {
    real.children[0].position.z += 0.13; // tourne autour de son centre de gravité
    return group(real);
  }
  return group(...[1, -1].map((s) => {
    const arm = mesh(new THREE.BoxGeometry(0.26, 0.012, 0.05), WOOD, s * 0.11, 0, 0.02);
    arm.rotation.y = -s * 0.5;
    return arm;
  }));
}

// Condensateur chimique : debout, pattes vers le bas, centre en (0, 0, 0)
export const makeCapacitor = () => prop('Condensateur') ?? group(
  mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.11, 14), BLUE), mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.006, 14), STEEL, 0, 0.058, 0),
  mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.06, 5), STEEL, -0.012, -0.085, 0), mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.05, 5), STEEL, 0.012, -0.08, 0));

// Connecteur au bout du câble, pointé vers l'avant (-z)
export const makeConnector = () => prop('Connecteur') ?? group(mesh(new THREE.CylinderGeometry(0.008, 0.007, 0.05, 8).rotateX(Math.PI / 2), STEEL));

// Câble enroulé
export const makeCableCoil = () => prop('Rouleau') ?? group(...[-1, 0, 1].map((i) => mesh(new THREE.TorusGeometry(0.066, 0.003, 6, 28), SHEATH, 0, 0, i * 0.007)));
