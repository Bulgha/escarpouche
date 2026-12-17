// Capacités de Gilles Roux.
//
// A - Tremblement : pendant 3 s, l'arme de chaque adversaire tremble et ses tirs partent de travers.
// E - Auto-tremblement : pendant 3 s, c'est l'arme de Gilles qui tremble (ses tirs partent
//     de travers, comme pour ses adversaires)… mais ils font 2 fois plus de dégâts.
//
// Messages : tremor {}   selfTremor {}
// Tremblement ne touche ni Gilles ni ses coéquipiers.
// Les dégâts doublés sont appliqués par l'hôte (voir damageDealt dans combat.js).

import { CONFIG } from '../config.js';
import { sfx } from '../audio.js';
import { now } from './common.js';

const G = CONFIG.characters.gilles;

export class GillesAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.boostUntil = new Map(); // id de Gilles → heure de fin de son Auto-tremblement
  }

  tremor() {
    this.ctx.broadcast({ t: 'ability', a: 'tremor' });
    return true;
  }

  selfTremor() {
    this.ctx.broadcast({ t: 'ability', a: 'selfTremor' });
    return true;
  }

  // Multiplicateur des dégâts des tirs d'un joueur (2 pendant son Auto-tremblement)
  damageFactor(id) {
    return now() < (this.boostUntil.get(id) ?? 0) ? G.selfTremor.damage : 1;
  }

  // Pour l'affichage des capacités : « en cours · 2 s »
  hudSelfTremor() {
    const left = (this.boostUntil.get(this.ctx.myId) ?? 0) - now();
    return left > 0 ? `×${G.selfTremor.damage} · ${Math.ceil(left)} s` : null;
  }

  handleMessage(msg) {
    const { ctx } = this;
    let me = false; // le son résonne fort pour le joueur local (victime, ou Gilles lui-même)
    switch (msg.a) {
      case 'tremor':
        ctx.hitAllEnemies(msg.id, 'tremor', G.tremor.duration, () => { ctx.shake(G.tremor.duration); me = true; });
        break;
      case 'selfTremor': {
        const d = G.selfTremor.duration;
        this.boostUntil.set(msg.id, now() + d);
        if (msg.id === ctx.myId) { ctx.shake(d); me = true; }
        else ctx.showIcon(msg.id, 'boost', d);
        break;
      }
      default:
        return;
    }
    sfx.play(msg.a, me ? null : ctx.combat.positionOf(msg.id)?.clone());
  }

  update() {
    // Gilles éliminé : son Auto-tremblement s'arrête
    for (const id of this.boostUntil.keys()) {
      if (this.ctx.combat.alive.get(id) === false) this.boostUntil.delete(id);
    }
  }

  reset() {
    this.boostUntil.clear();
  }
}
