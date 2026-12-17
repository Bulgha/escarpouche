// Capacités de Gilles Roux.
//
// A - Tremblement : pendant 5 s, l'arme de chaque adversaire tremble et ses tirs partent de travers.
// E - Écran cassé : pendant 5 s, l'écran de chaque adversaire est fissuré.
//
// Messages : tremor {}   crack {}
// Gilles et ses coéquipiers ne sont pas touchés.

import { CONFIG } from '../config.js';
import { sfx } from '../audio.js';

const G = CONFIG.characters.gilles;

export class GillesAbilities {
  constructor(ctx) {
    this.ctx = ctx;
  }

  tremor() {
    this.ctx.broadcast({ t: 'ability', a: 'tremor' });
    return true;
  }

  crack() {
    this.ctx.broadcast({ t: 'ability', a: 'crack' });
    return true;
  }

  handleMessage(msg) {
    const { ctx } = this;
    let me = false; // le joueur local fait-il partie des victimes ?
    switch (msg.a) {
      case 'tremor':
        ctx.hitAllEnemies(msg.id, 'tremor', G.tremor.duration, () => { ctx.shake(G.tremor.duration); me = true; });
        break;
      case 'crack':
        ctx.hitAllEnemies(msg.id, 'cracked', G.crack.duration, () => { ctx.crackScreen(G.crack.duration); me = true; });
        break;
      default:
        return;
    }
    // Le son vient de Gilles ; pour une victime il résonne fort, partout
    sfx.play(msg.a, me ? null : ctx.combat.positionOf(msg.id)?.clone());
  }

  update() {}
  reset() {}
}
