// Capacités de Gilles.
//
// A - Tremblement : la salle tremble autour des adversaires, la poussière tombe du plafond. Pendant 3 s, l'arme de
//     chacun tremble et ses tirs partent de travers.
// E - Auto-tremblement : pendant 3 s, c'est l'arme de Gilles qui tremble (ses tirs partent
//     de travers, comme pour ses adversaires)… mais ils font 2 fois plus de dégâts.
//
// Messages : tremor {}   selfTremor {}
// Tremblement ne touche ni Gilles ni ses coéquipiers.
// Les dégâts doublés sont appliqués par l'hôte (voir damageDealt dans combat.js).

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { room } from '../map.js';
import { sfx } from '../audio.js';
import { sameTeam } from '../teams.js';
import { effects } from '../effects.js';
import { debris } from '../fx/debris.js';
import { shake } from '../fx/shake.js';
import { now } from './common.js';

const G = CONFIG.characters.gilles;
const DUST = 0xd8d0c2, PLASTER = [0xe6dfd0, 0xd4ccbc, 0xf0ebe0], FLOOR = [0xb9a48c, 0xcdbba6, 0x9a8c7a];
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const rand = (a, b) => a + Math.random() * (b - a);

export class GillesAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.boostUntil = new Map(); // id de Gilles → heure de fin de son Auto-tremblement
    this.quakes = [];            // endroits où ça tremble : { feetOf, until, strength, dust, crumbs }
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
        this.stomp(msg.id);
        for (const id of ctx.combat.allPlayerIds()) {
          if (!sameTeam(id, msg.id) && ctx.combat.alive.get(id) !== false) this.quake(id, G.tremor.duration, 1);
        }
        break;
      case 'selfTremor': {
        const d = G.selfTremor.duration;
        this.boostUntil.set(msg.id, now() + d);
        if (msg.id === ctx.myId) { ctx.shake(d); me = true; }
        else ctx.showIcon(msg.id, 'boost', d);
        this.quake(msg.id, d, 0.4);
        break;
      }
      default:
        return;
    }
    sfx.play(msg.a, me ? null : ctx.combat.positionOf(msg.id), { seconds: G[msg.a].duration });
  }

  feetOf(id) { return id === this.ctx.myId ? this.ctx.player.position : this.ctx.remotes.get(id)?.group.position; }

  // Gilles frappe le sol : la poussière saute et court tout autour de lui
  stomp(id) {
    const feet = this.feetOf(id);
    if (!feet) return;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + rand(-0.12, 0.12), dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      effects.puff(feet.clone().addScaledVector(dir, 0.3).setY(feet.y + 0.08), {
        tint: 0xb8a994, size: 0.13, grow: 0.6, life: 1.2, opacity: 0.42, vel: dir.multiplyScalar(rand(3, 5)), rise: 0.12, spread: 0.04, frames: [8, 60], drag: 3, fadeIn: 0.04,
      });
    }
    debris.throw('chunk', feet.clone().setY(feet.y + 0.05), { count: 18, speed: 3.4, size: [0.004, 0.014], colors: FLOOR, dir: UP, spread: 0.8, rest: 5 });
    shake.add(feet, 0.8, 11);
  }

  // Ça tremble autour d'un joueur pendant `seconds` : poussière et miettes de plafond (strength : 1 = fort)
  quake(id, seconds, strength) {
    this.quakes.push({ feetOf: () => this.feetOf(id), until: now() + seconds, strength, dust: 0, crumbs: 0 });
  }

  updateQuake(q, dt) {
    const feet = q.feetOf(), left = q.until - now();
    if (!feet || left <= 0) return left > 0;
    const top = room.wallHeight - 0.04, k = q.strength * Math.min(1, left * 1.5);
    const above = () => { const a = rand(0, 6.283), r = 2.6 * Math.sqrt(Math.random()); return new THREE.Vector3(feet.x + Math.cos(a) * r, top, feet.z + Math.sin(a) * r); };
    for (q.dust += dt * 7 * k; q.dust > 1; q.dust--) { // filets de poussière qui coulent du plafond
      const at = above(), fall = new THREE.Vector3(rand(-0.1, 0.1), rand(-2.4, -1.9), rand(-0.1, 0.1));
      for (let i = 0; i < 9; i++) {
        effects.puff(at, { tint: DUST, size: rand(0.035, 0.055), grow: 0.15 + 0.012 * i, life: 1.5, opacity: 0.5 - 0.03 * i, vel: fall, rise: 0, spread: 0.012, frames: [6, 58], drag: 0.25, fadeIn: 0.05, delay: i * 0.055 });
      }
      effects.puff(feet.clone().setY(feet.y + 0.06).add(new THREE.Vector3(rand(-1.4, 1.4), 0, rand(-1.4, 1.4))), { tint: 0xb8a994, size: 0.1, grow: 0.35, life: 0.9, opacity: 0.26, rise: 0.35, spread: 0.05 });
    }
    for (q.crumbs += dt * 34 * k; q.crumbs > 1; q.crumbs--) {
      debris.throw('chunk', above(), { count: 1, speed: 0.8, size: [0.004, Math.random() < 0.12 ? 0.045 : 0.014], colors: PLASTER, dir: DOWN, spread: 0.5, rest: 6 });
    }
    return true;
  }

  update(dt) {
    this.quakes = this.quakes.filter((q) => this.updateQuake(q, dt));
    // Le joueur local tremble : l'image aussi (l'arme, elle, tremble dans viewmodel.js)
    const left = this.ctx.shakeUntil - now();
    shake.hold = left > 0 && this.ctx.player.alive ? 0.34 * Math.min(1, left * 2) : 0;
    // Gilles éliminé : son Auto-tremblement s'arrête
    for (const id of this.boostUntil.keys()) {
      if (this.ctx.combat.alive.get(id) === false) this.boostUntil.delete(id);
    }
  }

  reset() {
    this.boostUntil.clear();
    this.quakes = [];
    shake.hold = 0;
  }
}
