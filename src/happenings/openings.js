// Ce qui s'ouvre pour de vrai dans la vraie salle : la porte de la 113 (deux battants), la fenêtre qui donne sur le
// toit voisin, et la porte du bout du couloir. Chaque pièce est un objet à part de salle_tp.glb (Mobile_…), dont
// l'origine est sur les charnières. Les joueurs, eux, passent toujours par la porte : elle ne bloque que pendant un
// happening (voir happenings/roux.js).
//
// Chaque ouverture va de 0 (fermée) à 1 (grande ouverte). Au repos, la porte de la 113 est rabattue contre le mur.

import * as THREE from 'three';

const { smoothstep } = THREE.MathUtils;
const SLIDE = 1.13; // course du vantail de la fenêtre (m)

const REST = { door: 1, leaf: 1, window: 0, exit: 0 };
const PIECES = { door: 'Mobile_Porte_113', leaf: 'Mobile_Porte_113_Petit', window: 'Mobile_Fenetre', exit: 'Mobile_Porte_Couloir' };

export class Openings {
  constructor() {
    this.parts = {};          // vide tant que le modèle détaillé n'est pas chargé : la version simple n'a pas de portes
    this.amount = { ...REST };
  }

  get ready() { return !!this.parts.door; }

  // Le modèle de la salle vient d'arriver
  bind(model) {
    for (const [name, node] of Object.entries(PIECES)) {
      const piece = model.getObjectByName(node);
      if (piece) this.parts[name] = { piece, x: piece.position.x, z: piece.position.z, fold: piece.userData.repli ?? 0 };
    }
    for (const name of Object.keys(PIECES)) this.set(name, this.amount[name]);
  }

  set(name, amount) {
    this.amount[name] = amount;
    const part = this.parts[name];
    if (!part) return;
    const { piece, x, z, fold } = part;
    if (name === 'window') { piece.position.x = x + SLIDE * amount; return; }
    if (name === 'exit') { piece.rotation.y = -1.75 * amount; return; } // vers l'extérieur
    // Un demi-tour vers le couloir ; à la fin, le battant se plaque contre le mur
    piece.rotation.y = Math.PI * amount * (name === 'leaf' ? -1 : 1);
    piece.position.z = z + fold * smoothstep(amount, 0.5, 1);
  }

  reset() { for (const [name, amount] of Object.entries(REST)) this.set(name, amount); }
}
