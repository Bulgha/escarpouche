// Capacités de Mael.
//
// A - Manifestation : il lève une pancarte. Tant qu'elle est levée, il est invincible
//     mais très lent et ne peut pas tirer. Il la baisse en réappuyant sur A,
//     sinon elle se baisse toute seule au bout de 8 s. La recharge part quand elle est baissée.
// E - Tiers temps : tous les adversaires sont figés 3 s (ni bouger, ni tirer : ils peuvent
//     seulement tourner la tête), mais Mael se bave dessus : il voit tout flou pendant 3 s,
//     avec de la bave sur son écran pendant 1,5 s.
//
// Messages : signUp {}   signDown {}   tiersTemps {}
// L'hôte sait qui tient une pancarte : c'est lui qui refuse les dégâts (voir combat.js).

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { sfx } from '../audio.js';
import { particles } from '../effects.js';
import { now, forward, mat, disposeTree } from './common.js';

const M = CONFIG.characters.mael;

export class MaelAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.signs = new Map();    // id du joueur → { until, mesh } : pancartes levées
    this.drooling = new Map(); // id → heure de fin de la bave (effet visuel)
    this.droolTimer = 0;
    // Pancarte vue à la première personne : on en voit le bas, en haut de l'écran
    this.viewSign = makeSign({ stick: false, oneLine: true });
    this.viewSign.position.set(0, 1.0, -1.3);
    this.viewSign.rotation.x = 0.3;
    this.viewSign.visible = false;
    ctx.camera.add(this.viewSign);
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
      mesh = makeSign({ stick: true });
      mesh.position.set(0, 1.3, -0.42); // tenue à deux mains, le panneau au-dessus de la tête
      remote.group.add(mesh);
    }
    if (id === this.ctx.myId) this.viewSign.visible = true;
    this.signs.set(id, { until: now() + M.sign.maxDuration, mesh });
    sfx.play('sign', this.ctx.combat.positionOf(id)?.clone());
  }

  lowerSign(id, withCooldown = true) {
    const s = this.signs.get(id);
    if (!s) return;
    if (s.mesh) { s.mesh.removeFromParent(); disposeTree(s.mesh); }
    this.signs.delete(id);
    if (id === this.ctx.myId) {
      this.viewSign.visible = false;
      if (withCooldown) this.ctx.startCooldown('sign', M.sign.cooldown);
    }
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
    ctx.gaspouille.freezeKids(caster, T.freeze); // les enfants de Gaspouille aussi
    if (caster === ctx.myId) {
      ctx.blurUntil = now() + T.blur;
      ctx.ui.drool(T.drool * 1000); // de la bave coule sur son écran
    }
    this.drooling.set(caster, now() + T.blur);
    sfx.play('tiersTemps', ctx.combat.positionOf(caster)?.clone());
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
    // Bave : quelques gouttes tombent de la bouche de Mael
    this.droolTimer += dt;
    if (this.droolTimer < 0.15) return;
    this.droolTimer = 0;
    for (const [id, until] of this.drooling) {
      if (now() > until) { this.drooling.delete(id); continue; }
      if (id === ctx.myId) continue; // on ne se voit pas baver
      const r = ctx.remotes.get(id);
      if (!r?.group.visible) continue;
      const mouth = r.group.position.clone().addScaledVector(forward(r.group.rotation.y), 0.22);
      mouth.y += 1.55;
      particles.burst(mouth, { color: 0xcfeeff, count: 3, speed: 0.5, size: 0.045, life: 0.7, gravity: 7, up: 0.2 });
    }
  }

  reset() {
    for (const id of [...this.signs.keys()]) this.lowerSign(id, false);
    this.drooling.clear();
    this.viewSign.visible = false;
  }
}

// ---------------- Pancarte de manifestation ----------------
// Carton écrit au gros feutre noir, comme sur l'illustration de Mael : « + DE CAVU ».
// À la première personne, Mael ne voit que le bas du panneau : le texte y tient sur une ligne.
const signTextures = {};
const MARKER = '"Comic Sans MS", "Chalkboard SE", system-ui, sans-serif';
function getSignTexture(oneLine) {
  const key = oneLine ? 'oneLine' : 'twoLines';
  if (signTextures[key]) return signTextures[key];
  const c = document.createElement('canvas');
  c.width = 256; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#d9b98c'; // carton
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = 'rgba(120, 85, 45, 0.45)'; // bords plus sombres
  g.lineWidth = 8;
  g.strokeRect(4, 4, 248, 152);
  g.fillStyle = '#151515';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Texte écrit en gros, réduit s'il dépasse du carton (la police change selon l'ordinateur)
  const write = (text, size, y) => {
    g.font = `900 ${size}px ${MARKER}`;
    const width = g.measureText(text).width;
    if (width > 232) g.font = `900 ${Math.floor(size * 232 / width)}px ${MARKER}`;
    g.fillText(text, 128, y);
  };
  if (oneLine) write('+ DE CAVU', 46, 120);
  else { write('+ DE', 54, 50); write('CAVU', 64, 112); }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  signTextures[key] = texture;
  return texture;
}

// Panneau (texte des deux côtés) + manche. Le bas du manche est à y = 0.
function makeSign({ stick, oneLine = false }) {
  const group = new THREE.Group();
  const text = new THREE.MeshStandardMaterial({ map: getSignTexture(oneLine), roughness: 0.9 });
  const edge = mat(0xc9a676);
  // ordre des faces d'une boîte : +x, -x, +y, -y, +z (arrière), -z (avant)
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.56, 0.03), [edge, edge, edge, edge, text, text]);
  board.position.y = stick ? 1.0 : 0;
  group.add(board);
  if (stick) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.0, 6), mat(0x8b5a2b));
    pole.position.y = 0.5;
    group.add(pole);
  }
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}
