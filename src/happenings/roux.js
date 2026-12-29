// Happening : Mme Roux entrouvre la porte et fait la leçon à toute la salle. Elle ne s'arrête jamais toute seule :
// il faut aller lui coller un ruban de scotch sur la bouche. Alors elle s'en va, et chacun retrouve sa caméra.
//
// Déroulé, en secondes depuis le début (les mouvements sont dans roux.glb, faits avec blender/happenings/roux.py) :
//   elle arrive par le bout du couloir, la porte de la 113 claque dans le courant d'air → trois coups → elle
//   entrouvre et passe la tête → elle parle… → scotch → elle repart dans le couloir, la porte se rouvre

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { sfx } from '../audio.js';
import { Speech } from './speech.js';
import { tunnel } from './tunnel.js';

const { clamp, smoothstep } = THREE.MathUtils;
const H = CONFIG.happenings;
const ENTER = 0.45;                                            // la porte du couloir s'ouvre avant elle
const SLAM = 0.62;                                             // la porte de la 113 a claqué
const KNOCK = ENTER + 3.283, AJAR = ENTER + 3.944, TALK = ENTER + 5.9; // moments du mouvement « Arrive »
const AJAR_FOR = 0.62, GAP = 50 / 180;                         // elle ouvre de 50° (180° : grande ouverte)
const STICK = 0.28;                                            // du clic au ruban collé
const RETRY = 1;                                               // sans réponse de l'hôte, on peut recliquer
const LEAVE = 2.1;                                             // elle se retourne, tant de secondes après
const DOOR = new THREE.Vector3(-7.4, 1.55, -3.2), EXIT = new THREE.Vector3(-10.96, 1.2, -4.64);
const DOORWAY = new THREE.Box3(new THREE.Vector3(-8.3, 0, -3.85), new THREE.Vector3(-6.7, 2.7, -2.76)); // la porte et elle
const EYES = 1.6;
const face = new THREE.Vector3(), step = new THREE.Vector3();

export class RouxScene {
  static file = 'roux.glb';

  // host : le gestionnaire (happenings.js)
  constructor(host, random) {
    this.host = host;
    this.actor = host.actors.roux;
    this.t = 0;
    this.head = DOOR.clone();   // là où on la regarde
    this.stuckAt = null;        // moment où le ruban est collé
    this.reached = null;        // secondes depuis mon clic
    this.frame = 3;             // hauteur de salle visible autour d'elle, vue de loin (m)
    this.speech = new Speech({
      lines: tunnel(random), pitch: 1.25, rate: 1.12,
      show: (text) => { this.text = text; this.tone(text); },
    });
    this.solid = false;
  }

  get talking() { return this.t >= TALK - 0.3 && this.stuckAt === null; }
  get watched() { return this.t >= KNOCK - 0.15 && (this.stuckAt === null || this.t < this.stuckAt + 1); }
  get focus() { return this.watched ? this.head : null; }
  get over() { return this.stuckAt !== null && this.t > this.stuckAt + LEAVE + 5.4; }
  // Le ruban tendu entre les mains, prêt à coller (viewmodel.js) : { since } depuis le clic, ou null
  get tape() {
    if (!this.watched || (!this.near && this.reached === null)) return null;
    if (this.reached !== null ? this.reached > 0.75 : this.stuckAt !== null) return null; // collé, ou quelqu'un l'a fait avant
    return { since: this.reached };
  }

  update(dt, t) {
    const { actor, host } = this, was = this.t;
    this.t = t;
    const at = (when) => was < when && t >= when && t - when < 0.5; // on vient de passer cet instant
    this.doors(t, at);
    this.block(t);
    if (!actor.ready) return;
    // Ses mouvements
    const gone = this.stuckAt === null ? Infinity : this.stuckAt + LEAVE;
    actor.show(t >= ENTER && t < gone + 4.6);
    if (t >= gone) actor.play('Part', { at: t - gone, fade: 0.25 });
    else if (t >= this.stuckAt && this.stuckAt !== null) actor.play('Scotch', { at: t - this.stuckAt, fade: 0.08 });
    else if (t >= TALK) actor.play('Parle', { at: (t - TALK) % actor.duration.Parle, loop: true, fade: 0.3 });
    else if (t >= ENTER) actor.play('Arrive', { at: t - ENTER, fade: 0 });
    actor.gaze = this.talking ? this.nearest() : null;
    this.talk(dt, t);
    actor.update(dt, { ghost: this.watched && t > AJAR && host.hides(this.head) ? 1 : 0 });
    actor.steps((pos) => sfx.play('heel', pos, { strength: t < TALK || t > gone + 1 ? 1 : 0.5 }));
    // On regarde la porte, puis son visage
    if (t > AJAR + 0.25 && actor.headAt(face)) this.head.copy(face).setY(face.y - 0.1);
    if (this.reached !== null) this.reached += dt;
    if (this.reached > RETRY && this.stuckAt === null) this.reached = null;
    this.lunge(dt);
  }

  // La porte du bout du couloir, et celle de la 113
  doors(t, at) {
    const { openings } = this.host.arena, gone = this.stuckAt === null ? Infinity : this.stuckAt + LEAVE;
    const between = (a, b) => smoothstep(t, a, b);
    openings.set('exit', Math.max(between(0, 0.42) * (1 - between(ENTER + 1.2, ENTER + 2)), between(gone + 2.8, gone + 3.3) * (1 - between(gone + 4.3, gone + 5))));
    let door = 1;
    if (t < SLAM) door = 1 - clamp((t - 0.2) / (SLAM - 0.2), 0, 1) ** 2;
    else if (t < SLAM + 0.3) door = 0.012 * Math.sin((Math.PI * (t - SLAM)) / 0.3);  // elle rebondit à peine
    else door = GAP * between(AJAR, AJAR + AJAR_FOR);
    const reopen = between(gone + 3.1, gone + 4.3);
    openings.set('door', door + (1 - door) * reopen);
    openings.set('leaf', t < SLAM ? Math.min(1, door * 1.15) : reopen);

    if (at(0.02)) sfx.play('doorOpen', EXIT, { strength: 0.7 });
    if (at(SLAM - 0.02)) sfx.play('doorSlam', DOOR);
    if (at(ENTER + 1.9)) sfx.play('doorClose', EXIT, { strength: 0.6 });
    [0, 0.19, 0.38].forEach((d) => { if (at(KNOCK + d)) sfx.play('knock', DOOR); });
    if (at(AJAR - 0.06)) sfx.play('doorOpen', DOOR);
    if (at(gone + 2.8)) sfx.play('doorOpen', EXIT, { strength: 0.7 });
    if (at(gone + 4.9)) sfx.play('doorClose', EXIT, { strength: 0.8 });
  }

  // Tant qu'elle est là, on ne passe pas par la porte ; qui s'y trouve est poussé dans la salle, ou dans le couloir
  block(t) {
    const { colliders, player } = this.host, wanted = t > 0.3 && !(this.stuckAt !== null && t > this.stuckAt + LEAVE + 3.1);
    if (wanted === this.solid) return;
    this.solid = wanted;
    if (!wanted) { this.host.unblock(DOORWAY); return; }
    colliders.push(DOORWAY);
    const { position: p } = player, r = CONFIG.player.radius + 0.01;
    if (p.x + r < DOORWAY.min.x || p.x - r > DOORWAY.max.x || p.z + r < DOORWAY.min.z || p.z - r > DOORWAY.max.z) return;
    p.z = p.z < DOORWAY.min.z - 0.1 ? DOORWAY.min.z - r : DOORWAY.max.z + r;
  }

  talk(dt, t) {
    const { actor, speech, host } = this, { face: shape } = actor;
    if (this.stuckAt === null) {
      if (this.talking) speech.update(dt, this.head);
      Object.assign(shape, speech.mouth);
    } else if (t >= this.stuckAt) { // bâillonnée : les joues se gonflent, les sourcils se lèvent
      const m = t - this.stuckAt;
      Object.assign(shape, { A: 0, E: 0, O: 0, M: 1, Fronce: 0, Leve: m < 2 ? 1 : 0.35 });
      shape.Joues = m < 0.3 ? m / 0.3 : 0.65 + 0.35 * Math.sin(t * 17) * Math.max(0, Math.sin(t * 3.1));
    }
    if (actor.tape) actor.tape.visible = this.stuckAt !== null && t >= this.stuckAt;
    const taped = this.stuckAt !== null && t >= this.stuckAt;
    if (taped && !this.taped) { // le ruban vient de se coller
      this.taped = true;
      speech.stop();
      this.text = null;
      sfx.play('tapeStick', this.head);
      sfx.play('mumble', this.head, { delay: 0.3 });
      sfx.play('mumble', this.head, { delay: 1.9, strength: 0.8, rate: 1.05 });
      sfx.play('mumble', EXIT, { delay: LEAVE + 1.6, strength: 0.6, rate: 0.95 });
    }
    const seen = t > AJAR + 0.3; // avant, on ne sait pas encore qui frappe
    host.ui.setTalk(this.watched ? {
      who: seen ? 'Mme Roux' : 'On frappe à la porte', hint: this.hint(taped),
      text: taped ? 'Mmmh ! Mmmh mmh !' : this.text ?? (seen ? '…' : 'Toc, toc, toc.'),
    } : null);
  }

  hint(taped) {
    if (taped) return 'Le silence, enfin.';
    if (!this.talking || !this.host.player.alive) return '';
    return this.near ? '*Clic* pour lui coller du scotch sur la bouche' : 'Approche-toi pour lui coller du scotch sur la bouche';
  }

  // Ses sourcils suivent ce qu'elle dit
  tone(text) {
    this.actor.face.Leve = /\?/.test(text) ? 0.9 : /…/.test(text) ? 0.45 : 0.1;
    this.actor.face.Fronce = /!|interdit|règlement|pas une|Pas sur/.test(text) ? 0.85 : 0.15;
  }

  // Tête du joueur le plus proche : c'est à lui qu'elle parle
  nearest() {
    const { player, remotes } = this.host;
    let best = null, least = Infinity;
    const see = (p) => { const d = p.distanceToSquared(this.head); if (d < least) { least = d; best = p; } };
    if (player.alive) see(player.position);
    for (const r of remotes.values()) if (r.alive && r.group.visible) see(r.group.position);
    return best && step.copy(best).setY(best.y + EYES);
  }

  // Le joueur : assez près, un clic lui colle le ruban
  act({ able, clicks }) {
    const { player, net } = this.host, d = Math.hypot(player.position.x - this.head.x, player.position.z - this.head.z);
    this.near = able && this.talking && d < H.reach;
    if (!this.near || !clicks || this.reached !== null) return;
    this.reached = 0;
    sfx.play('tapePull');
    this.host.send({ ev: 'tape', id: net.myId });
  }

  // On se penche vers elle pour coller le ruban
  lunge(dt) {
    if (this.reached === null || this.reached > STICK) return;
    const { player } = this.host;
    step.copy(this.head).sub(player.position).setY(0);
    const d = step.length(), move = Math.min(6 * dt, d - 0.72);
    if (move <= 0) return;
    step.multiplyScalar(move / d);
    player.moveAxis('x', step.x);
    player.moveAxis('z', step.z);
  }

  // Chez l'hôte : un joueur a cliqué. Est-il vraiment assez près ? L'hôte le voit avec un peu de retard :
  // s'il arrive en courant, il lui semble encore à deux ou trois mètres de là
  accepts(id) {
    const feet = this.host.positionOf(id);
    return this.talking && !!feet && Math.hypot(feet.x - this.head.x, feet.z - this.head.z) < H.reach + 3;
  }

  // Message de l'hôte : le ruban est collé par ce joueur
  onTaped(by) {
    if (this.stuckAt !== null) return;
    const mine = by === this.host.net.myId;
    this.stuckAt = this.t + (mine && this.reached !== null ? Math.max(0.02, STICK - this.reached) : STICK);
    if (!mine) this.host.remotes.get(by)?.playShot('throw');
  }

  // Tout remettre en place (fin de la scène, ou de la manche)
  dispose() {
    this.speech.stop();
    this.host.unblock(DOORWAY);
    this.host.arena.openings?.reset();
    this.host.ui.setTalk(null);
    this.actor.show(false);
  }
}
