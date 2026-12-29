// Quelqu'un qui parle : le sous-titre, la voix et la bouche.
//
// La voix est la voix française du navigateur. S'il n'en a pas, on entend des syllabes fabriquées par le jeu : on ne
// comprend rien, mais on voit bien que ça n'en finit pas. Les sous-titres, eux, sont toujours là.

import { sfx } from '../audio.js';
import { settings } from '../settings.js';
import { CONFIG } from '../config.js';

const LIKED = /am[ée]lie|audrey|aur[ée]lie|marie|julie|hortense|denise|[ée]lo[iï]se|google fran/i; // voix de femme connues
const VOWELS = { A: 'aàâ', E: 'eéèêëiîïy', O: 'oôöuùûü' };
const PAUSES = { ',': 0.18, ';': 0.25, ':': 0.28, '.': 0.42, '!': 0.42, '?': 0.45, '…': 0.55 };
const synth = globalThis.speechSynthesis;
globalThis.addEventListener?.('pagehide', () => synth?.cancel()); // sinon, Chrome continue de parler après la page

// Découpe un texte en mouvements de la bouche : [{ at, to, shape, char }] et la durée totale (s)
export function mouthOf(text) {
  const moves = [];
  let t = 0;
  [...text.toLowerCase()].forEach((c, char) => {
    const shape = Object.keys(VOWELS).find((k) => VOWELS[k].includes(c)) ?? ('mbp'.includes(c) ? 'M' : null);
    const last = moves[moves.length - 1];
    if (PAUSES[c]) t += PAUSES[c];
    else if (shape && last?.shape === shape && last.to === t) t = last.to += 0.03; // deux voyelles qui se suivent : une seule syllabe
    else if (shape) moves.push({ at: t, to: t += shape === 'M' ? 0.07 : 0.115, shape, char });
    else t += /[a-zçñ0-9]/.test(c) ? 0.032 : 0.02;
  });
  return { moves, seconds: t };
}

export class Speech {
  // lines : générateur de phrases, sans fin (ou rien : on appelle say) · show(texte) affiche le sous-titre
  // like : noms de voix préférés · tune : hauteur des syllabes fabriquées
  constructor({ lines = null, show, pitch = 1.2, rate = 1.12, like = LIKED, tune = 1 }) {
    Object.assign(this, { lines, show, pitch, rate, like, tune });
    this.pause = 0;     // secondes avant la phrase suivante
    this.line = null;
    this.mouth = { A: 0, E: 0, O: 0, M: 0 };
    this.stopped = false;
  }

  // Voix française du navigateur
  voice() {
    if (!synth || Speech.broken) return null;
    const french = synth.getVoices().filter((v) => /^fr/i.test(v.lang));
    return french.find((v) => this.like.test(v.name)) ?? french[0] ?? null;
  }

  // at : d'où vient la voix
  say(text, at) {
    const { moves, seconds } = mouthOf(text), voice = this.voice();
    const line = this.line = { text, moves, seconds: seconds / this.rate * 1.12, t: 0, next: 0, spoken: false };
    this.show(text);
    if (!voice || sfx.muted || settings.volume <= 0 || !sfx.on) return;
    const u = new SpeechSynthesisUtterance(text.replace(/[«»]/g, ''));
    const far = at ? at.distanceTo(sfx.camera.position) : 0;
    Object.assign(u, { voice, lang: voice.lang, pitch: this.pitch, rate: this.rate });
    u.volume = Math.min(1, (settings.volume / 50) * Math.max(0.4, 1 / (1 + far * CONFIG.audio.falloff * 0.7)));
    line.spoken = true;
    line.waiting = 1.5; // si rien ne démarre d'ici là, cette voix ne marche pas : syllabes
    u.onstart = () => { line.waiting = null; line.t = 0; };
    u.onboundary = (e) => { // le navigateur dit où il en est : la bouche se recale
      const move = line.moves.find((m) => m.char >= e.charIndex);
      if (move) line.t = move.at;
    };
    u.onend = () => { if (this.line === line) this.finish(); };
    u.onerror = (e) => { if (!/cancel|interrupt/.test(e.error)) Speech.broken = true; line.spoken = false; };
    this.utterance = u; // gardé : sinon le navigateur peut l'oublier avant la fin
    synth.speak(u);
  }

  finish() {
    this.line = null;
    this.pause = 0.35;
  }

  update(dt, at) {
    const { mouth, line } = this;
    mouth.A = mouth.E = mouth.O = mouth.M = 0;
    if (this.stopped) return;
    if (!line) {
      this.pause -= dt;
      if (this.pause <= 0 && this.lines) this.say(this.lines.next().value, at);
      return;
    }
    if (line.waiting != null) {
      line.waiting -= dt;
      if (line.waiting > 0) return;
      line.waiting = null;
      line.spoken = false;
      Speech.broken = true;
      synth.cancel();
    }
    line.t += dt;
    const move = line.moves.find((m) => line.t < m.to);
    if (move && line.t >= move.at) mouth[move.shape] = 1;
    if (!line.spoken) { // syllabes fabriquées
      while (line.next < line.moves.length && line.moves[line.next].at <= line.t) {
        const m = line.moves[line.next++];
        if (m.shape !== 'M') sfx.play(`voice${m.shape}`, at, { rate: this.tune * (1 + 0.13 * Math.sin(m.char * 2.4) + (/\?\s*$/.test(line.text) ? 0.25 * (m.at / line.seconds) ** 2 : 0)) });
      }
      if (line.t > line.seconds) this.finish();
    } else if (line.t > line.seconds * 2.5 + 3) this.finish(); // la fin n'a jamais été annoncée
    if (sfx.muted && line.spoken) { synth.cancel(); line.spoken = false; line.next = line.moves.length; }
  }

  // Coupée net
  stop() {
    this.stopped = true;
    this.line = null;
    if (this.utterance) synth.cancel();
  }
}
