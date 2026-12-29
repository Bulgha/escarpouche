// Capacités de Victor.
//
// A - Question de merde : chaque adversaire reçoit une question à deux réponses (touches 1 et 2).
//     Il peut bouger et tirer pendant ce temps. Bonne réponse : rien ne se passe.
//     Mauvaise réponse, ou pas de réponse en 5 s : sa vue est aplatie pendant 4 s
//     (l'image du jeu s'écrase en une bande au milieu de l'écran, comme un vieux téléviseur qui lâche).
//     Les questions sont dans src/questions.js.
// E - Coup d'écharpe : l'écharpe part droit devant (12 m, arrêtée par les murs et les meubles)
//     et attrape même si on vise un peu à côté. L'adversaire attrapé est ramené à 1,5 m
//     devant Victor. Aucun dégât.
//
// Messages : question {}   answer { ok }   scarf { o, d, len }   scarfHit { by, target, to, blocked }
// C'est l'hôte qui décide si l'écharpe attrape quelqu'un (comme pour les tirs) ;
// le joueur attrapé se déplace lui-même jusqu'au point d'arrivée.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { room } from '../map.js';
import { sfx } from '../audio.js';
import { sameTeam } from '../teams.js';
import { QUESTIONS } from '../questions.js';
import { effects } from '../effects.js';
import { ScarfRibbon, prepareScarf } from '../fx/scarf.js';
import { now } from './common.js';

const Q = CONFIG.characters.victor.question;
const S = CONFIG.characters.victor.scarf;
const GRAVITY = CONFIG.player.gravity;
const HOP_TIME = (2 * S.pullHop) / GRAVITY; // durée du petit saut de l'adversaire tiré
const round = (v, n = 3) => v.toArray().map((x) => +x.toFixed(n));

export class VictorAbilities {
  constructor(ctx) {
    this.ctx = ctx;
    this.question = null;     // question affichée au joueur local
    this.flatUntil = 0;       // vue aplatie jusqu'à… (après une mauvaise réponse)
    this.recent = [];         // dernières questions posées, pour ne pas retomber dessus tout de suite
    this.scarves = new Map(); // id de Victor → écharpe lancée
    this.pulls = new Map();   // id du joueur attrapé → { to, time, duration } pendant qu'il est tiré
    prepareScarf();
    // Réponse avec les touches 1 et 2 (en haut du clavier ou sur le pavé numérique),
    // sauf pendant qu'on écrit dans un champ du menu (« Ton nom »)
    addEventListener('keydown', (e) => {
      if (e.target.closest?.('input:not([type="checkbox"]), textarea')) return;
      const m = /^(?:Digit|Numpad)([12])$/.exec(e.code);
      if (m && !e.repeat) this.answer(Number(m[1]) - 1);
    });
  }

  // ---------------- Question de merde ----------------
  askQuestion() {
    this.ctx.broadcast({ t: 'ability', a: 'question' });
    return true;
  }

  applyQuestion(caster) {
    const { ctx } = this;
    let asked = false;
    // Les autres adversaires ont « ❓ » au-dessus de la tête
    ctx.hitAllEnemies(caster, 'question', Q.answerTime, () => { asked = this.openQuestion(); });
    // Jingle de jeu télévisé : fort pour celui qui doit répondre, venant de Victor pour les autres
    sfx.play('question', asked ? null : ctx.combat.positionOf(caster)?.clone());
  }

  openQuestion() {
    if (this.question && !this.question.done) return false; // il répond déjà à une question
    const { text, answers } = this.pickQuestion();
    // Les réponses sont mélangées : on retient où est passée la bonne (la première de la liste)
    const mixed = shuffle(answers.map((a, i) => ({ a, right: i === 0 })));
    this.question = {
      answers: mixed.map((m) => m.a),
      correct: mixed.findIndex((m) => m.right),
      until: now() + Q.answerTime,
      done: false,
      hideAt: 0,
      shown: -1, // secondes affichées sur le compte à rebours
    };
    this.ctx.ui.showQuestion(text, this.question.answers);
    return true;
  }

  pickQuestion() {
    // Questions bien écrites seulement : un texte et au moins 2 réponses (on garde les 2 premières)
    const valid = QUESTIONS.filter((q) => typeof q?.question === 'string' && Array.isArray(q.answers) && q.answers.length >= 2);
    if (!valid.length) return { text: 'Aucune question dans src/questions.js… Appuie sur 1', answers: ['1', '2'] };
    const fresh = valid.filter((q) => !this.recent.includes(q));
    const list = fresh.length ? fresh : valid;
    const q = list[Math.floor(Math.random() * list.length)];
    this.recent.push(q);
    while (this.recent.length > Math.min(5, valid.length - 1)) this.recent.shift();
    return { text: q.question, answers: q.answers.slice(0, 2).map(String) };
  }

  // Touche 1 ou 2 appuyée
  answer(i) {
    const q = this.question;
    if (!q || q.done || i >= q.answers.length) return;
    if (!this.ctx.player.alive || !this.ctx.canLook()) return; // endormi : impossible de répondre
    this.finish(i);
  }

  // choice = numéro de la réponse choisie, ou -1 si le temps est écoulé
  finish(choice) {
    const q = this.question;
    const ok = choice === q.correct;
    q.done = true;
    q.hideAt = now() + 1.8; // on laisse voir la bonne réponse un instant
    if (!ok) this.flatUntil = Math.max(this.flatUntil, now() + Q.penalty);
    const text = ok ? 'Bonne réponse ! Ta vue reste normale.'
      : `${choice < 0 ? 'Trop tard' : 'Mauvaise réponse'} ! Vue aplatie pendant ${Q.penalty} s.`;
    this.ctx.ui.questionResult(choice, q.correct, text, ok);
    this.ctx.broadcast({ t: 'ability', a: 'answer', ok });
  }

  closeQuestion() {
    this.question = null;
    this.flatUntil = 0;
    this.ctx.ui.hideQuestion();
  }

  // ---------------- Coup d'écharpe ----------------
  throwScarf() {
    const { o, d, len } = this.scarfThrow();
    this.ctx.broadcast({ t: 'ability', a: 'scarf', o: round(o), d: round(d, 4), len: +len.toFixed(2) });
    return true;
  }

  // Avant de la lancer : jusqu'où elle va, et la bande où elle attrape
  aimScarf() {
    const { o, d, len } = this.scarfThrow(), { player } = this.ctx, end = o.clone().addScaledVector(d, len);
    const across = len * Math.hypot(d.x, d.z), yaw = Math.atan2(-d.x, -d.z);
    return {
      path: [this.handOf(this.ctx.myId) ?? o, end],
      lane: across > 0.5 ? { from: player.position, yaw, length: across, width: S.width + 2 * CONFIG.combat.hitRadius } : null,
    };
  }

  scarfThrow() {
    const { camera, colliders } = this.ctx;
    camera.updateMatrixWorld();
    const d = new THREE.Vector3();
    camera.getWorldDirection(d);
    const o = camera.position.clone(); // part des yeux : elle va pile là où on vise
    return { o, d, len: reach(o, d, colliders) };
  }

  // Le joueur local est-il en train d'être tiré par une écharpe ?
  beingPulled() { return this.pulls.has(this.ctx.myId); }

  // Appelé avant le déplacement du joueur local (main.js) : il file vers Victor, avec les collisions
  updatePull(dt) {
    const pull = this.pulls.get(this.ctx.myId);
    if (!pull) return;
    const { player } = this.ctx;
    pull.time += dt;
    const dx = pull.to.x - player.position.x, dz = pull.to.z - player.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05 && player.alive) {
      const step = Math.min(dist, S.pullSpeed * dt);
      player.moveAxis('x', (dx / dist) * step);
      player.moveAxis('z', (dz / dist) * step);
    }
    // Arrivé, bloqué par un meuble trop longtemps, ou éliminé : c'est fini
    if (dist <= 0.05 || !player.alive || pull.time > pull.duration + 0.4) this.pulls.delete(this.ctx.myId);
  }

  // Mannequin du mode entraînement : où il est tiré, et à quelle hauteur (petit saut)
  pullOf(id) {
    const p = this.pulls.get(id);
    if (!p) return null;
    const t = p.time;
    return { to: p.to, height: Math.max(0, S.pullHop * t - 0.5 * GRAVITY * t * t) };
  }

  // Hôte : l'écharpe vient d'avancer de `from` à `to` mètres le long de la visée. Attrape-t-elle quelqu'un ?
  checkScarf(s, from, to) {
    const { ctx } = this;
    const margin = S.width / 2;                 // zone qui attrape, autour du joueur (côtés, haut et bas)
    const r = CONFIG.combat.hitRadius + margin;
    const p = new THREE.Vector3();
    const steps = Math.max(1, Math.ceil((to - from) / 0.1)); // tous les 10 cm : rien ne passe au travers
    for (let i = 0; i <= steps; i++) {
      p.copy(s.o).addScaledVector(s.d, from + ((to - from) * i) / steps);
      for (const id of ctx.combat.allPlayerIds()) {
        if (sameTeam(id, s.owner) || ctx.combat.alive.get(id) === false) continue;
        const feet = ctx.combat.positionOf(id);
        if (!feet || Math.hypot(p.x - feet.x, p.z - feet.z) > r) continue;
        if (p.y < feet.y - margin || p.y > feet.y + CONFIG.combat.hitHeight + margin) continue;
        s.hit = true;
        this.catchPlayer(s, id, feet);
        return;
      }
    }
  }

  catchPlayer(s, id, feet) {
    const { ctx } = this;
    if (ctx.isInvincible(id)) { // pancarte de Mael levée : l'écharpe rebondit dessus
      ctx.broadcast({ t: 'ability', a: 'scarfHit', by: s.owner, target: id, blocked: true });
      return;
    }
    // Point d'arrivée : à 1,5 m devant Victor, sur la ligne entre lui et l'adversaire
    const victor = ctx.combat.positionOf(s.owner) ?? s.o;
    const dir = new THREE.Vector3(feet.x - victor.x, 0, feet.z - victor.z);
    const dist = dir.length();
    const to = dist <= S.pullDistance ? feet.clone() // déjà tout près : il ne bouge pas
      : victor.clone().addScaledVector(dir.divideScalar(dist), S.pullDistance);
    to.y = feet.y;
    ctx.broadcast({ t: 'ability', a: 'scarfHit', by: s.owner, target: id, to: round(to) });
  }

  // Main gauche de Victor (d'où part l'écharpe), ou null s'il n'est plus là
  handOf(id) {
    const { ctx } = this;
    if (ctx.combat.alive.get(id) === false) return null;
    if (id === ctx.myId) { // vue à la 1re personne : le poing, en bas à gauche de l'écran
      ctx.camera.updateMatrixWorld();
      const view = ctx.combat.viewmodel;
      return view?.visible ? view.fist : ctx.camera.localToWorld(new THREE.Vector3(-0.26, -0.28, -0.5));
    }
    const r = ctx.remotes.get(id);
    return r?.group.visible ? r.leftHand() : null;
  }

  // Ce que fait la main gauche du joueur local, à la première personne : tenir l'écharpe, tirer dessus
  grip() {
    const s = this.scarves.get(this.ctx.myId);
    return { holding: !!s, tug: s?.state === 'hooked' };
  }

  // Milieu du corps d'un joueur, tel qu'on le voit sur cette machine, et vers où il est tourné
  bodyOf(id) {
    const me = id === this.ctx.myId, r = this.ctx.remotes.get(id), feet = me ? this.ctx.player.position : r?.group.position;
    return feet ? { centre: feet.clone().setY(feet.y + 1.12), yaw: me ? this.ctx.player.yaw : r.group.rotation.y } : null;
  }

  // ---------------- Commun ----------------
  handleMessage(msg, at) {
    const { ctx } = this;
    switch (msg.a) {
      case 'question':
        this.applyQuestion(msg.id);
        break;
      case 'answer': // un adversaire de Victor a répondu
        if (msg.id !== ctx.myId) {
          ctx.hideIcon(msg.id, 'question');
          ctx.showIcon(msg.id, msg.ok ? 'right' : 'wrong', msg.ok ? 1.5 : Q.penalty);
        }
        sfx.play(msg.ok ? 'right' : 'wrong', msg.id === ctx.myId ? null : ctx.combat.positionOf(msg.id));
        if (!msg.ok && msg.id === ctx.myId) sfx.play('crt', null, { delay: 0.12 }); // la vue s'écrase comme un vieil écran
        break;
      case 'scarf':
        this.scarves.get(msg.id)?.dispose();
        this.scarves.set(msg.id, new Scarf(ctx.scene, msg.id, at, new THREE.Vector3(...msg.d).normalize(), msg.len));
        sfx.play('scarf', msg.id === ctx.myId ? null : at);
        if (msg.id === ctx.myId) ctx.combat.viewmodel?.toss(); // geste de lancer
        else ctx.remotes.get(msg.id)?.playShot('throw');
        break;
      case 'scarfHit': {
        const s = this.scarves.get(msg.by);
        const feet = ctx.combat.positionOf(msg.target);
        const where = msg.target === ctx.myId ? null : feet?.clone() ?? null;
        if (msg.blocked) {
          s?.retract();
          sfx.play('block', where);
          break;
        }
        s?.hook(msg.target);
        if (feet) effects.hitCloth(feet.clone().setY(feet.y + 1.15), null, 0x3a3a3e);
        const to = new THREE.Vector3(...msg.to);
        const dist = feet ? Math.hypot(to.x - feet.x, to.z - feet.z) : 0;
        this.pulls.set(msg.target, { to, time: 0, duration: dist / S.pullSpeed });
        if (msg.target === ctx.myId) { // c'est moi qui suis attrapé : petit saut, puis je file vers Victor
          ctx.player.velocity.set(0, Math.max(ctx.player.velocity.y, S.pullHop), 0);
          ctx.player.onGround = ctx.player.jumping = false;
        }
        sfx.play('scarfHit', where);
        break;
      }
    }
  }

  update(dt) {
    const { ctx } = this;
    // Question : compte à rebours, « trop tard », puis on range la question
    const q = this.question;
    if (q && !ctx.player.alive) this.closeQuestion();
    else if (q && !q.done) {
      const left = Math.max(0, Math.ceil(q.until - now()));
      if (left !== q.shown) { q.shown = left; ctx.ui.setQuestionTimer(left); }
      if (now() >= q.until) this.finish(-1);
    } else if (q && now() >= q.hideAt) {
      ctx.ui.hideQuestion();
      this.question = null;
    }
    if (!ctx.player.alive) this.flatUntil = 0;

    // Écharpes : elles s'allongent (l'hôte regarde si elles attrapent quelqu'un), puis reviennent
    for (const [id, s] of this.scarves) {
      const seg = s.extend(dt);
      if (seg && !s.hit && ctx.isAuthority() && ctx.canAct()) this.checkScarf(s, seg[0], seg[1]);
      const out = s.update(dt, this);
      if (!out) { s.dispose(); this.scarves.delete(id); }
      if (id !== ctx.myId) ctx.remotes.get(id)?.setHands({ holding: out, tug: out && s.state === 'hooked' });
    }
    // Joueurs tirés vers Victor (le joueur local, lui, est géré par updatePull)
    for (const [id, p] of this.pulls) {
      if (id === ctx.myId) continue;
      p.time += dt;
      if (p.time > Math.max(p.duration, HOP_TIME) || ctx.combat.alive.get(id) === false) this.pulls.delete(id);
    }
  }

  reset() {
    this.closeQuestion();
    for (const [id, s] of this.scarves) { s.dispose(); this.ctx.remotes.get(id)?.setHands({ holding: false, tug: false }); }
    this.scarves.clear();
    this.pulls.clear();
  }
}

// Mélange une liste (chaque ordre a la même chance de sortir)
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Longueur que peut atteindre l'écharpe : sa portée, ou moins si un mur, un meuble, le sol ou le plafond l'arrête
function reach(o, d, colliders) {
  let best = S.range;
  const ray = new THREE.Ray(o, d);
  const hit = new THREE.Vector3();
  for (const c of colliders) if (ray.intersectBox(c, hit)) best = Math.min(best, hit.distanceTo(o));
  if (d.y < -1e-3) best = Math.min(best, -o.y / d.y);
  if (d.y > 1e-3) best = Math.min(best, (room.wallHeight - o.y) / d.y);
  return Math.max(0.3, best);
}

// ---------------- L'écharpe ----------------
// Elle part droit devant (out), s'enroule autour de l'adversaire attrapé pendant qu'il est tiré (hooked), puis
// revient dans la main (back). Le ruban de laine lui-même est dans fx/scarf.js.
class Scarf {
  constructor(scene, owner, o, d, len) {
    this.owner = owner;
    this.o = o;          // départ (les yeux de Victor) et direction de la visée
    this.d = d;
    this.len = len;      // longueur maximale (portée, ou jusqu'au premier obstacle)
    this.reach = 0;      // longueur déjà sortie
    this.state = 'out';
    this.hold = 0;
    this.hit = false;    // l'hôte a trouvé quelqu'un : plus besoin de chercher
    this.target = null;
    this.wrap = 0;       // 0 : elle arrive sur l'adversaire, 1 : enroulée
    this.ribbon = new ScarfRibbon(scene);
  }

  // Allonge l'écharpe ; renvoie le morceau parcouru [de, à] en mètres (null si elle ne s'allonge plus)
  extend(dt) {
    if (this.state !== 'out' || this.reach >= this.len) return null;
    const from = this.reach;
    this.reach = Math.min(this.len, this.reach + S.speed * dt);
    return [from, this.reach];
  }

  hook(id) { this.state = 'hooked'; this.target = id; this.hit = true; }
  retract() { this.state = 'back'; this.hit = true; }

  update(dt, victor) {
    const hand = victor.handOf(this.owner);
    if (!hand) return false; // Victor éliminé : l'écharpe disparaît
    if (this.state === 'out') {
      this.ribbon.fly(dt, hand, this.o.clone().addScaledVector(this.d, this.reach));
      if (this.reach >= this.len && (this.hold += dt) > 0.08) this.state = 'back'; // personne : elle revient
    } else if (this.state === 'hooked') {
      const body = victor.bodyOf(this.target);
      if (body && victor.pulls.has(this.target)) {
        this.wrap = Math.min(1, this.wrap + dt / 0.13);
        this.ribbon.tie(dt, hand, body, this.wrap);
      } else this.state = 'back';
    }
    return this.state !== 'back' || this.ribbon.comeBack(dt, hand, S.speed * 0.6);
  }

  dispose() { this.ribbon.dispose(); }
}
