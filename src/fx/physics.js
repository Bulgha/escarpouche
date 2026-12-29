// Rebonds des petits objets (éclats, étincelles, gouttes, bouts de verre) sur le sol, les murs et les meubles.

import { room } from '../map.js';

let colliders = [];
export const usePhysics = (list) => { colliders = list; };

// Sort `pos` de l'obstacle où il vient d'entrer et fait rebondir `vel`.
// bounce : élasticité (0 à 1) · grip : vitesse perdue en frottant (0 à 1)
// Renvoie l'axe touché : 'y+' (posé sur quelque chose), 'y-', 'x', 'z', ou null.
export function collide(pos, vel, r, bounce, grip = 0.35) {
  if (pos.y < r) { pos.y = r; return hit(vel, 'y', 1, bounce, grip); }
  if (pos.y > room.wallHeight - r) { pos.y = room.wallHeight - r; return hit(vel, 'y', -1, bounce, grip); }
  for (const c of colliders) {
    const { min, max } = c;
    if (pos.x < min.x - r || pos.x > max.x + r || pos.y < min.y - r || pos.y > max.y + r || pos.z < min.z - r || pos.z > max.z + r) continue;
    // On ressort par la face la plus proche
    const out = [
      ['x', -1, pos.x - min.x + r], ['x', 1, max.x + r - pos.x],
      ['y', -1, pos.y - min.y + r], ['y', 1, max.y + r - pos.y],
      ['z', -1, pos.z - min.z + r], ['z', 1, max.z + r - pos.z],
    ];
    let best = out[0];
    for (const o of out) if (o[2] < best[2]) best = o;
    const [axis, side, depth] = best;
    pos[axis] += side * depth;
    return hit(vel, axis, side, bounce, grip);
  }
  return null;
}

function hit(vel, axis, side, bounce, grip) {
  for (const a of ['x', 'y', 'z']) if (a !== axis) vel[a] *= 1 - grip;
  if (vel[axis] * side < 0) vel[axis] *= -bounce;
  return axis === 'y' ? (side > 0 ? 'y+' : 'y-') : axis;
}
