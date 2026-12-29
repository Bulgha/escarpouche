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

// Texte flottant toujours tourné vers la caméra (ex. « Zzz » au-dessus d'un joueur endormi)
export function textSprite(text, { color = '#ffffff', bg = 'rgba(10, 15, 25, 0.6)', height = 0.4 } = {}) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(8, 8, 240, 112, 40);
  g.fill();
  g.fillStyle = color;
  g.font = 'bold 72px system-ui, "Segoe UI Emoji", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(height * 2, height, 1);
  sprite.renderOrder = 20;
  return sprite;
}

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
