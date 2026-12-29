// Petits outils partagés par les capacités des personnages.

import * as THREE from 'three';

// Heure locale en secondes (pour les durées : figé, endormi, pancarte…)
export const now = () => performance.now() / 1000;

// Directions au sol à partir de l'orientation d'un joueur (l'avant est -z quand yaw = 0)
export const forward = (yaw) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
export const rightOf = (yaw) => new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

// Interpolation d'angle par le chemin le plus court
export function lerpAngle(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

// Matière low-poly simple
export const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.75, ...extra });

// Libère la mémoire graphique d'un objet qu'on vient de retirer de la scène
// (ses formes et ses matières ; celles que des copies partagent, voir fx/props.js, et les textures sont gardées)
export function disposeTree(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry?.userData.shared) o.geometry?.dispose();
    for (const m of [].concat(o.material)) if (!m?.userData.shared) m?.dispose();
  });
}

// Hauteur de ce qui porte un objet lâché en `pos` : le dessus du meuble juste en dessous, ou le sol
export function supportUnder(pos, colliders) {
  let y = 0;
  for (const { min, max } of colliders) {
    if (max.y <= pos.y + 0.05 && pos.x > min.x && pos.x < max.x && pos.z > min.z && pos.z < max.z) y = Math.max(y, max.y);
  }
  return y;
}

// Rien entre deux points, à hauteur de poitrine ? (une cloison, même mince, arrête ce qu'on pose)
export function clearPath(a, b, colliders) {
  const from = a.clone().setY(a.y + 1.2), way = b.clone().sub(a).setY(0), length = way.length(), hit = new THREE.Vector3();
  const ray = new THREE.Ray(from, way.divideScalar(length || 1));
  return !colliders.some((c) => ray.intersectBox(c, hit) && hit.distanceTo(from) < length);
}

// Où poser un objet devant le joueur, à `ahead` mètres. S'il y a un meuble ou un mur : un peu à gauche ou à droite
// (`aside`, dans l'ordre à essayer), sinon à ses pieds.
export function spotAhead({ player, colliders }, ahead, aside = [0], height = 0.1) {
  for (const right of aside) {
    const pos = player.position.clone().addScaledVector(forward(player.yaw), ahead).addScaledVector(rightOf(player.yaw), right);
    const middle = pos.clone().setY(pos.y + height);
    if (clearPath(player.position, pos, colliders) && !colliders.some((c) => c.containsPoint(middle))) return pos;
  }
  return player.position.clone();
}

// Trajet d'un objet qu'on pose devant soi, de la main jusqu'à l'endroit où il arrive (pour le montrer avant de le poser)
export function layPath({ camera }, at) {
  const from = camera.localToWorld(new THREE.Vector3(0.12, -0.3, -0.35)), path = [];
  for (let i = 0; i <= 12; i++) path.push(new THREE.Vector3().lerpVectors(from, at, i / 12).setY(from.y + (at.y - from.y) * (i / 12) ** 2));
  return path;
}

// Temps (s) pour tomber de h mètres, en partant à la vitesse v (m/s)
export const fallTime = (h, v = 0) => (Math.sqrt(v * v + 2 * GRAVITY * h) - v) / GRAVITY;
export const GRAVITY = 9.8;

// Déplacement avec collisions contre les meubles (boîtes), axe par axe, comme le joueur.
// pos = position des pieds, vel = vitesse (m/s). Renvoie true si le corps est posé.
// gravity : la chute est comptée ici, à la même hauteur quel que soit le nombre d'images par seconde.
const EPS = 1e-4;
function overlaps(a, b) {
  return a.min.x < b.max.x - EPS && a.max.x > b.min.x + EPS &&
         a.min.y < b.max.y - EPS && a.max.y > b.min.y + EPS &&
         a.min.z < b.max.z - EPS && a.max.z > b.min.z + EPS;
}
const tmpBox = new THREE.Box3();
export function moveBody(pos, vel, r, h, colliders, dt, gravity = 0) {
  const bounds = () => {
    tmpBox.min.set(pos.x - r, pos.y, pos.z - r);
    tmpBox.max.set(pos.x + r, pos.y + h, pos.z + r);
  };
  let onGround = false;
  for (const axis of ['x', 'z', 'y']) {
    let amount = vel[axis] * dt;
    if (axis === 'y') { amount -= (gravity * dt * dt) / 2; vel.y -= gravity * dt; }
    if (amount === 0) continue;
    pos[axis] += amount;
    bounds();
    for (const c of colliders) {
      if (!overlaps(tmpBox, c)) continue;
      if (axis === 'y') {
        if (amount < 0) { pos.y = c.max.y; onGround = true; } else pos.y = c.min.y - h;
        vel.y = 0;
      } else {
        pos[axis] = amount > 0 ? c.min[axis] - r - 0.001 : c.max[axis] + r + 0.001;
        vel[axis] = 0;
      }
      bounds();
    }
  }
  if (pos.y <= 0) { pos.y = 0; vel.y = 0; onGround = true; }
  return onGround;
}
