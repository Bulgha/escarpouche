// Capacités de Mael.
//
// A - Manifestation : il lève une pancarte. Tant qu'elle est levée, il est invincible
//     mais très lent et ne peut pas tirer. Il la baisse en réappuyant sur A,
//     sinon elle se baisse toute seule au bout de 8 s. La recharge part quand elle est baissée.
// E - Tiers temps : tous les adversaires sont figés 1,5 s (ni bouger, ni tirer : ils peuvent
//     seulement tourner la tête), couverts de givre dans une brume glacée. Mais Mael se bave dessus :
//     il voit tout flou pendant 1,5 s, avec de la bave qui coule devant ses yeux.
//
// Messages : signUp {}   signDown {}   tiersTemps {}
// L'hôte sait qui tient une pancarte : c'est lui qui refuse les dégâts (voir combat.js).

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { sfx } from '../audio.js';
import { effects } from '../effects.js';
import { sameTeam } from '../teams.js';
import { decals } from '../fx/decals.js';
import { lights } from '../fx/lights.js';
import { prop, hasProp, fxImage } from '../fx/props.js';
import { surfaceAt } from '../fx/surfaces.js';
import { Glow, flat } from '../fx/glow.js';
import { now, forward, mat, disposeTree } from './common.js';

const M = CONFIG.characters.mael;
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const rand = (a, b) => a + Math.random() * (b - a);

export class MaelAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.signs = new Map();    // id du joueur → { until, mesh } : pancartes levées (la sienne est dans fx/rigs.js)
    this.drooling = new Map(); // id → heure de fin de la bave (effet visuel)
    this.droolTimer = 0;
    this.frosts = [];          // givre au sol sous les joueurs figés
  }

  // ---------------- Manifestation ----------------
  signUp(id) {
    const s = this.signs.get(id);
    return !!s && now() < s.until;
  }

  // Touche A : lever la pancarte, ou la baisser si elle est déjà levée
  toggleSign() {
    this.ctx.broadcast({ t: 'ability', a: this.signUp(this.ctx.myId) ? 'signDown' : 'signUp' });
    return false; // la recharge démarre seulement quand la pancarte est baissée (voir lowerSign)
  }

  hudSign() {
    const s = this.signs.get(this.ctx.myId);
    return s ? `levée · ${Math.max(1, Math.ceil(s.until - now()))} s` : null;
  }

  raiseSign(id) {
    this.lowerSign(id, false);
    let mesh = null;
    const remote = this.ctx.remotes.get(id);
    if (id !== this.ctx.myId && remote) {
      mesh = makeSign();
      remote.setSign(mesh); // tenue à deux mains, le panneau au-dessus de la tête (avatarArms.js)
    }
    this.signs.set(id, { until: now() + M.sign.maxDuration, mesh });
    sfx.play('sign', this.ctx.combat.positionOf(id)?.clone());
  }

  lowerSign(id, withCooldown = true) {
    const s = this.signs.get(id);
    if (!s) return;
    if (s.mesh) {
      this.ctx.remotes.get(id)?.setSign(null);
      s.mesh.removeFromParent();
      disposeTree(s.mesh);
    }
    this.signs.delete(id);
    if (id === this.ctx.myId && withCooldown) this.ctx.startCooldown('sign', M.sign.cooldown);
  }

  // ---------------- Tiers temps ----------------
  tiersTemps() {
    this.ctx.broadcast({ t: 'ability', a: 'tiersTemps' });
    return true;
  }

  applyTiersTemps(caster) {
    const T = M.tiersTemps;
    const { ctx } = this;
    ctx.hitAllEnemies(caster, 'frozen', T.freeze, () => ctx.freeze(T.freeze));
    for (const id of ctx.combat.allPlayerIds()) {
      if (sameTeam(id, caster) || ctx.combat.alive.get(id) === false) continue;
      this.frosts.push(new Frost(ctx.scene, () => (id === ctx.myId ? ctx.player.position : ctx.remotes.get(id)?.group.position), T.freeze));
    }
    this.coldWave(ctx.combat.positionOf(caster));
    ctx.gaspouille.freezeKids(caster, T.freeze); // les enfants de Gaspouille aussi
    if (caster === ctx.myId) {
      ctx.blurUntil = now() + T.blur;
      ctx.droolUntil = now() + T.drool; // de la bave coule devant ses yeux
    }
    this.drooling.set(caster, now() + T.blur);
    sfx.play('tiersTemps', ctx.combat.positionOf(caster)?.clone());
  }

  // Une vague d'air glacé part de Mael et court au ras du sol
  coldWave(feet) {
    if (!feet) return;
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rand(-0.1, 0.1), dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      effects.puff(feet.clone().addScaledVector(dir, 0.4).setY(feet.y + rand(0.08, 0.25)), {
        tint: 0xd6e6f2, size: 0.2, grow: 0.7, life: 1.3, opacity: 0.34, vel: dir.multiplyScalar(rand(5, 8.5)), rise: 0, spread: 0.05, frames: [10, 62], drag: 2.4, fadeIn: 0.06,
      });
    }
  }

  // ---------------- Commun ----------------
  handleMessage(msg) {
    switch (msg.a) {
      case 'signUp': this.raiseSign(msg.id); break;
      case 'signDown': this.lowerSign(msg.id); break;
      case 'tiersTemps': this.applyTiersTemps(msg.id); break;
    }
  }

  update(dt) {
    const { ctx } = this;
    // Pancarte levée depuis 8 s : elle se baisse (le propriétaire prévient les autres)
    for (const [id, s] of this.signs) {
      if (now() < s.until && ctx.combat.alive.get(id) !== false) continue;
      if (id === ctx.myId) ctx.broadcast({ t: 'ability', a: 'signDown' });
      else this.lowerSign(id, false);
    }
    this.frosts = this.frosts.filter((f) => f.update(dt));
    // Bave : elle goutte de la bouche de Mael
    this.droolTimer += dt;
    if (this.droolTimer < 0.07) return;
    this.droolTimer = 0;
    for (const [id, until] of this.drooling) {
      if (now() > until) { this.drooling.delete(id); continue; }
      if (id === ctx.myId) continue; // on ne se voit pas baver
      const r = ctx.remotes.get(id);
      if (!r?.group.visible) continue;
      const front = forward(r.group.rotation.y), mouth = r.group.position.clone().addScaledVector(front, 0.24);
      mouth.y += 1.54;
      effects.drops(mouth, {
        count: 2, speed: 0.5, dir: front.setY(-0.3), spread: 0.6, color: 0xeaf1f3, size: 0.007, opacity: 0.7, life: 1, stretch: 0.045,
        onHit: (at, axis) => axis === 'y+' && decals.puddle(at, UP, rand(0.04, 0.09), { color: 0xdfe8ea, opacity: 0.3, life: 5, spread: 0.2 }),
      });
    }
  }

  reset() {
    for (const id of [...this.signs.keys()]) this.lowerSign(id, false);
    this.drooling.clear();
    for (const f of this.frosts) f.dispose();
    this.frosts = [];
  }
}

// ---------------- Le froid autour d'un joueur figé ----------------
// Des fougères de givre poussent au sol depuis ses pieds, une brume lourde coule le long de lui ; à la fin, tout fond.
// L'image du givre part des bords de l'écran : ici, on l'enroule autour des pieds.
const FROST = /* glsl */`
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p), a = atan(p.y, p.x) / 6.2831853 + 0.5;
  if (r > 1.0) return 0.0;
  float v = r * 0.42 + 0.004;
  vec4 one = textureLod(uFrost, vec2(a * 0.92 + 0.04, v), 1.0), two = textureLod(uFrost, vec2(fract(a + 0.5) * 0.92 + 0.04, 1.0 - v), 1.0);
  vec4 f = mix(two, one, smoothstep(0.0, 0.14, min(a, 1.0 - a)));
  float grown = 1.0 - smoothstep(uGrow - 0.14, uGrow, r + (f.a - 0.6) * 0.3);
  float relief = dot(f.rg * 2.0 - 1.0, vec2(0.5, 0.8));
  return clamp(max(f.b, 0.35 * smoothstep(0.5, 0.0, r)) * grown * (0.78 + 0.9 * relief), 0.0, 1.0);`;

class Frost {
  constructor(scene, feetOf, seconds) {
    Object.assign(this, { scene, feetOf, seconds, age: 0, mist: 0 });
    const feet = feetOf();
    this.patch = new Glow(flat(1.05), 0xe4f0fa, FROST, { cover: 0.88, order: 4, uniforms: { uFrost: { value: fxImage('givre.webp', { flipY: true }) }, uGrow: { value: 0 } } });
    if (feet) {
      const floor = surfaceAt(feet.clone().setY(feet.y + 0.05), DOWN).point;
      this.floor = Math.min(floor.y, feet.y + 0.02) + 0.008;
      this.patch.position.set(feet.x, this.floor, feet.z);
      lights.flash(feet.clone().setY(this.floor + 0.3), { color: 0x9fcbff, power: 3.5, life: 0.5, reach: 4 });
    }
    this.patch.rotation.y = Math.random() * 6;
    scene.add(this.patch);
  }

  update(dt) {
    this.age += dt;
    const left = this.seconds - this.age, feet = this.feetOf();
    this.patch.time = this.age;
    this.patch.set('uGrow', 1.15 * (1 - (1 - Math.min(1, this.age / 0.55)) ** 2.4));
    this.patch.fade = Math.min(1, 1 + left / 1.1);
    if (left > 0 && feet) {
      // Air froid : plus lourd que l'air, il descend le long du corps et s'étale au sol
      for (this.mist += dt * 34; this.mist > 1; this.mist--) {
        const a = Math.random() * 6.283, out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), low = Math.random() < 0.5;
        effects.puff(new THREE.Vector3(feet.x, feet.y + (low ? 0.1 : rand(0.7, 1.45)), feet.z).addScaledVector(out, low ? 0.35 : 0.3), {
          tint: 0xdde9f3, size: low ? 0.16 : 0.09, grow: low ? 0.5 : 0.2, life: low ? 1.3 : 0.8, opacity: low ? 0.26 : 0.2, vel: out.multiplyScalar(low ? 0.9 : 0.12).setY(low ? 0 : -1.1), rise: 0, spread: 0.05,
          frames: [14, 62], drag: 1.2, fadeIn: 0.12,
        });
      }
    }
    if (left > 0 || this.melted) { if (left > -1.1) return true; this.dispose(); return false; }
    this.melted = true; // il fond : un peu d'eau reste par terre
    if (this.floor !== undefined) decals.puddle(this.patch.position.clone().setY(this.floor), UP, 0.55, { color: 0xcfdbe2, opacity: 0.34, life: 6, spread: 0.6 });
    return true;
  }

  dispose() {
    this.scene.remove(this.patch);
    this.patch.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }
}

// ---------------- Pancarte de manifestation ----------------
// Un carton écrit au gros feutre noir, comme sur l'illustration de Mael : « + DE CAVU », scotché sur un manche en
// bois. Le bas du manche est à y = 0 et l'avant du personnage vers -z : l'endroit sans le manche va vers les autres.
function makeSign() {
  const root = new THREE.Group();
  if (hasProp('Pancarte')) {
    const model = prop('Pancarte');
    model.rotation.y = Math.PI;
    root.add(model);
  } else root.add(simpleSign());
  return root;
}

// Forme simple, tant que le modèle n'est pas chargé
let signTexture = null;
function getSignTexture() {
  if (signTexture) return signTexture;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#d9b98c'; // carton
  g.fillRect(0, 0, 256, 160);
  g.fillStyle = '#151515';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 54px "Comic Sans MS", "Chalkboard SE", system-ui, sans-serif';
  g.fillText('+ DE', 128, 50, 232);
  g.fillText('CAVU', 128, 112, 232);
  signTexture = new THREE.CanvasTexture(c);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  return signTexture;
}

function simpleSign() {
  const group = new THREE.Group();
  const text = new THREE.MeshStandardMaterial({ map: getSignTexture(), roughness: 0.9 }), edge = mat(0xc9a676);
  // ordre des faces d'une boîte : +x, -x, +y, -y, +z (arrière), -z (avant)
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.56, 0.03), [edge, edge, edge, edge, text, text]);
  board.position.y = 1;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 6), mat(0x8b5a2b));
  pole.position.y = 0.5;
  group.add(board, pole);
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}
