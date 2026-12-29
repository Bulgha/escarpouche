// Happening : Victor traverse la salle l'air de rien, ouvre la fenêtre, fait un TikTok sur le toit d'à côté, puis repasse
// par la fenêtre et sort en sprintant. Personne n'y peut rien : on le regarde jusqu'au bout.
//
// Tout son parcours est un seul mouvement (« Tiktok » dans victor_toit.glb, fait avec blender/happenings/victor.py) : ici,
// il reste à ouvrir les portes et la fenêtre au bon moment, à tenir le téléphone, à lancer la musique et à le filmer.

import * as THREE from 'three';
import { sfx } from '../audio.js';
import { BEAT } from '../fx/tiktok.js';
import { Phone } from './phone.js';
import { Speech } from './speech.js';

const { smoothstep, lerp } = THREE.MathUtils;
const ENTER = 0.45; // la porte du couloir s'ouvre avant lui
// Moments de son mouvement (s), donnés par blender/happenings/victor.py
const AT = { door: 3.4, stool: 8.7, window: 9.73, sill: 10.4, roof: 11.03, phone: 11.8, back: 14.23, dance: 15.6, grab: 26.23, leap: 27.8, sprint: 28.53, end: 32.47 };
const FOUND = AT.phone + 0.42, SET = AT.phone + 1.72, TAKEN = AT.grab + 0.97; // le téléphone : sorti, posé, repris
const GONE = AT.sprint + 2.95;                                               // il a passé la porte de la salle
const FLOOR = 1.134;                                                         // hauteur du toit
const SCREENS = 0.5;                                                         // hauteur des écrans posés sur les tables
const LINES = [ // ce qu'il dit : [moment, texte, pendant combien de temps]
  [AT.door - 0.1, 'Faites comme si j\'étais pas là.', 3.2],
  [AT.stool - 1.4, 'Pardon, pardon… j\'en ai pour deux minutes.', 2.6],
  [FOUND + 0.2, 'Attends, il faut que ça filme bien…', 1.9],
  [AT.back + 0.15, '3… 2… 1…', 1.2],
  [AT.grab + 0.1, 'Ça, c\'est un million de vues !', 2],
  [AT.sprint + 0.3, 'Merci tout le monde, à plus !', 2.4],
];
const ASIDES = [ // ce qu'on voit, en petit : [début, fin, texte]
  [AT.door + 3.6, AT.stool - 1.4, 'Il est poli, au moins.'],
  [AT.window + 0.1, AT.sill + 0.25, 'Il ouvre la fenêtre…'],
  [AT.sill + 0.25, FOUND, '… et il sort. Par la fenêtre.'],
  [AT.grab + 2.2, AT.sprint, 'Ah, il revient.'],
];
const EXIT = new THREE.Vector3(-10.96, 1.2, -4.64), PANE = new THREE.Vector3(-2.3, 2, 5.9), ROOF = new THREE.Vector3(-1.7, 1.13, 8.85);
const MALE = /thomas|nicolas|paul|henri|claude|guillaume|daniel|mathieu|antoine|jacques|r[ée]mi/i;
const body = new THREE.Vector3(), top = new THREE.Vector3();
const count = new Intl.NumberFormat('fr-FR');

// À travers la baie vitrée, on voit le toit : elle ne cache que derrière son allège et son linteau
const through = (box, at) => box.min.z > 5.5 && at.y > 1.3 && at.y < 3.05;

export class VictorScene {
  static file = 'victor_toit.glb';
  static props() { return { phone: new Phone() }; } // préparés en même temps que lui

  // host : le gestionnaire (happenings.js)
  constructor(host) {
    this.host = host;
    this.actor = host.actors.victor;
    this.phone = this.actor.props.phone;
    this.t = 0;
    this.center = new THREE.Vector3(-7.4, 1.1, -3.4); // là où on le regarde
    this.speech = new Speech({ show: (text) => { this.text = text; }, pitch: 0.9, rate: 1.15, like: MALE, tune: 0.6 });
  }

  get watched() { return this.t > ENTER + AT.door - 0.35 && this.t < ENTER + GONE; }
  get focus() { return this.watched ? this.center : null; }
  get over() { return this.t > ENTER + AT.end + 1.2; }
  // Hauteur de salle visible autour de lui (m), et angle de vue le plus serré : de loin, on zoome sur la danse
  get frame() { return lerp(4.2, 3.1, this.dancing); }
  get narrow() { return lerp(32, 17, this.dancing); }
  get dancing() { const k = this.t - ENTER; return smoothstep(k, AT.roof, AT.back) * (1 - smoothstep(k, AT.leap - 0.6, AT.sprint)); }

  // À quel point il est caché : 1 derrière un mur ou une table, 0.5 s'il y a sans doute un écran d'ordinateur devant lui
  get hidden() {
    const { host, center } = this;
    return host.hides(center, { through }) ? 1 : host.hides(center, { through, above: SCREENS }) ? 0.5 : 0;
  }

  update(dt, t) {
    const { actor } = this, was = this.t - ENTER, k = t - ENTER;
    this.t = t;
    const at = (when) => was < when && k >= when && k - when < 0.5; // on vient de passer cet instant
    this.openings(k, at);
    if (!actor.ready) return;
    actor.show(k >= 0 && k < AT.end);
    actor.play('Tiktok', { at: k });
    actor.update(dt, { ghost: this.watched ? this.hidden : 0 });
    actor.steps((pos) => sfx.play('sneaker', pos, { strength: k > AT.sprint ? 1.1 : 0.7 }), this.center.z > 6.2 ? FLOOR : 0);
    this.hold(dt, k);
    this.sounds(k, at);
    this.talk(dt, k, at);
    if (!actor.middleAt(body)) return;
    this.center.lerp(body, this.watched ? 1 - Math.exp(-9 * dt) : 1); // la caméra ne sautille pas avec lui
    this.shove(dt);
  }

  // La porte du bout du couloir et la fenêtre
  openings(k, at) {
    const { openings } = this.host.arena, between = (a, b) => smoothstep(k, a, b);
    openings.set('exit', Math.max(between(-ENTER, -0.03) * (1 - between(1.1, 1.9)), between(AT.end - 0.9, AT.end - 0.5) * (1 - between(AT.end + 0.2, AT.end + 0.9))));
    // Il pousse le vantail, qui finit sa course tout seul. Il ne le referme pas : le vent s'en charge
    const push = k - AT.window - 0.2, half = 0.18;
    const slid = push < 0 ? 0 : push < half ? 0.457 * smoothstep(push, 0, 2 * half) : 1 - 0.771 * Math.exp(-(push - half) / 0.4);
    openings.set('window', slid * (1 - between(GONE - 0.2, GONE + 1.2)));

    if (at(-ENTER + 0.02)) sfx.play('doorOpen', EXIT, { strength: 0.7 });
    if (at(1.8)) sfx.play('doorClose', EXIT, { strength: 0.6 });
    if (at(AT.window + 0.2)) sfx.play('slide', PANE);
    if (at(GONE - 0.2)) sfx.play('slide', PANE, { strength: 0.7, rate: 0.92 });
    if (at(AT.end - 0.85)) sfx.play('doorSlam', EXIT, { strength: 0.7 });
    if (at(AT.end + 0.8)) sfx.play('doorClose', EXIT, { strength: 0.8 });
  }

  // Le téléphone : dans sa main, ou posé contre la vitre
  hold(dt, k) {
    const { phone, actor } = this;
    phone.visible = actor.group.visible && k > FOUND;
    if (!phone.visible) return;
    const set = smoothstep(k, SET - 0.16, SET) * (1 - smoothstep(k, TAKEN, TAKEN + 0.12));
    phone.follow(actor.bones.hand_R, set);
    phone.film(dt, k > SET && k < TAKEN);
  }

  sounds(k, at) {
    const { center } = this;
    for (const jump of [AT.stool + 0.3, AT.sill + 0.16, AT.roof + 0.1, AT.leap + 0.1]) if (at(jump)) sfx.play('boomerang', center, { strength: 0.7 });
    if (at(AT.stool + 0.84)) sfx.play('landStool', center);
    if (at(AT.sill + 0.58)) sfx.play('land', center, { strength: 0.6 });
    if (at(AT.roof + 0.48)) sfx.play('land', center, { strength: 0.9 });
    if (at(AT.leap + 0.64)) sfx.play('land', center, { strength: 1.2 });
    if (at(SET - 0.02)) sfx.play('phoneSet', this.phone.position);
    if (at(TAKEN)) sfx.play('phoneSet', this.phone.position, { strength: 0.6, rate: 1.1 });
    [0.2, 0.62, 1.04].forEach((d, i) => { if (at(AT.back + d)) sfx.play('beep', this.phone.position, { rate: i === 2 ? 1.5 : 1 }); });
    if (at(AT.dance)) this.music = sfx.play('tiktok', ROOF, { strength: 1.2 });
    if (at(AT.grab + 0.3)) this.music?.stop();
  }

  talk(dt, k, at) {
    const { host, speech } = this, dancing = k > AT.dance && k < AT.grab, beat = Math.floor((k - AT.dance) / BEAT);
    for (const [when, line, last] of LINES) if (at(when)) { this.until = when + last; speech.say(line, this.center); }
    speech.update(dt, this.center);
    Object.assign(this.actor.face, speech.mouth);
    if (dancing && beat !== this.beat) { // à chaque temps de la musique, les compteurs montent
      const u = (k - AT.dance) / (AT.grab - AT.dance);
      this.beat = beat;
      this.score = `♥ ${count.format(Math.round(48213 * u ** 2.6))} · ${count.format(Math.round(612400 * u ** 2.2))} vues`;
    }
    const text = dancing ? (beat % 2 ? '♫ ♪ ♫ ♪' : '♪ ♫ ♪ ♫') : k < this.until ? this.text : '';
    host.ui.setTalk(this.watched ? {
      who: dancing ? 'Victor fait un TikTok' : 'Victor', text,
      hint: dancing ? this.score : ASIDES.find(([from, to]) => k > from && k < to)?.[2] ?? '',
    } : null);
  }

  // Il fonce tout droit : le joueur qui est sur son passage est écarté
  shove(dt) {
    const { player } = this.host, { position: p } = player, low = this.actor.lowest();
    const x = p.x - body.x, z = p.z - body.z, d = Math.hypot(x, z), room = 0.8;
    if (!player.alive || d >= room || Math.abs(p.y - low) > 1.2) return;
    const move = Math.min(5 * dt, room - d) / Math.max(d, 0.01);
    player.moveAxis('x', x * move);
    player.moveAxis('z', z * move);
  }

  // Tout remettre en place (fin de la scène, ou de la manche)
  dispose() {
    this.speech.stop();
    this.music?.stop();
    this.host.arena.openings?.reset();
    this.host.ui.setTalk(null);
    this.phone.visible = false;
    this.actor.show(false);
  }
}
