// Sons simples, fabriqués par le code (Web Audio) : aucun fichier audio nécessaire.
// Les sons qui ont une position sont plus faibles de loin et placés à gauche/droite.
//
// Utilisation : sfx.play('slingshot', position)   (position facultative)
// Le navigateur n'autorise le son qu'après un premier clic : c'est géré automatiquement.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { settings, onSetting } from './settings.js';

class Sfx {
  init(camera) {
    this.camera = camera;
    this.ctx = null;
    this.hums = new Set();
    onSetting((name) => name === 'volume' && this.setVolume());
    const unlock = () => this.unlock();
    addEventListener('pointerdown', unlock);
    addEventListener('keydown', unlock);
    // M : couper / remettre le son (sauf pendant qu'on écrit son nom ou le code d'une partie)
    addEventListener('keydown', (e) => {
      if (e.target.closest?.('input:not([type="checkbox"]), textarea')) return;
      if (e.code === 'Semicolon' || e.key === 'm' || e.key === 'M') this.toggleMute();
    });
  }

  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.setVolume();
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this.makeNoise();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggleMute() {
    if (!this.master) return;
    this.muted = !this.muted;
    this.setVolume();
  }

  // Volume de l'écran « Réglages » (50 % : le volume prévu)
  setVolume() {
    if (this.master) this.master.gain.value = this.muted ? 0 : CONFIG.audio.volume * 2 * (settings.volume / 100);
  }

  makeNoise() {
    const len = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Sortie d'un son : volume selon la distance + gauche/droite
  output(pos, vol = 1) {
    const g = this.ctx.createGain();
    const pan = this.ctx.createStereoPanner();
    this.place(g, pan, pos, vol);
    g.connect(pan).connect(this.master);
    return g;
  }

  place(g, pan, pos, vol) {
    let gain = vol, p = 0;
    if (pos && this.camera) {
      const d = pos.distanceTo(this.camera.position);
      gain = vol / (1 + d * CONFIG.audio.falloff);
      const local = this.camera.worldToLocal(pos.clone());
      p = THREE.MathUtils.clamp(local.x / (Math.abs(local.z) + Math.abs(local.x) + 1), -0.8, 0.8);
    }
    g.gain.value = gain;
    pan.pan.value = p;
  }

  // Note simple (bip, sweep…)
  tone(freq, dur, { type = 'sine', to = freq, vol = 0.3, delay = 0, pos = null, attack = 0.005 } = {}) {
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(this.output(pos, vol));
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  // Bruit filtré (souffle, impact, explosion…)
  noise(dur, { filter = 'lowpass', freq = 1000, to = freq, q = 1, vol = 0.3, delay = 0, pos = null, attack = 0.005 } = {}) {
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(env).connect(this.output(pos, vol));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  play(name, pos = null) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const o = { pos };
    switch (name) {
      // Armes
      case 'slingshot':
        this.noise(0.12, { ...o, filter: 'bandpass', freq: 900, to: 200, vol: 0.6 });
        this.tone(180, 0.1, { ...o, type: 'square', to: 70, vol: 0.15 });
        break;
      case 'blowgun':
        this.noise(0.09, { ...o, filter: 'highpass', freq: 1800, to: 3000, vol: 0.5 });
        break;
      case 'boomerang':
        this.noise(0.4, { ...o, filter: 'bandpass', freq: 300, to: 1400, q: 3, vol: 0.5, attack: 0.1 });
        break;
      case 'capacitor': // le condensateur part en grésillant
        this.noise(0.25, { ...o, filter: 'bandpass', freq: 500, to: 1600, q: 2, vol: 0.45, attack: 0.03 });
        this.tone(120, 0.2, { ...o, type: 'square', to: 180, vol: 0.06 });
        break;
      case 'capBoom': // le condensateur explose : « pop » électrique puis détonation et grésillement
        this.tone(1400, 0.05, { ...o, type: 'square', to: 300, vol: 0.25 });
        this.noise(0.8, { ...o, freq: 1500, to: 90, vol: 1.3, delay: 0.02 });
        this.tone(85, 0.5, { ...o, to: 32, vol: 0.8, delay: 0.02 });
        this.noise(0.35, { ...o, filter: 'highpass', freq: 3000, to: 7000, vol: 0.35, delay: 0.05 });
        break;
      case 'coax': // le câble fouette l'air
        this.noise(0.16, { ...o, filter: 'bandpass', freq: 400, to: 2800, q: 2.5, vol: 0.5, attack: 0.01 });
        break;
      case 'coaxCrack': // claquement du fouet (câble tendu, ou bout qui frappe)
        this.noise(0.05, { ...o, filter: 'highpass', freq: 2500, vol: 0.9 });
        this.tone(1900, 0.04, { ...o, type: 'triangle', to: 700, vol: 0.2 });
        break;
      case 'impact':
        this.noise(0.07, { ...o, freq: 700, to: 200, vol: 0.35 });
        break;
      // Retours de combat
      case 'hit':
        this.tone(1300, 0.06, { vol: 0.25 });
        break;
      case 'kill':
        this.tone(880, 0.08, { vol: 0.3 });
        this.tone(1320, 0.2, { vol: 0.3, delay: 0.08 });
        break;
      case 'hurt':
        this.tone(160, 0.15, { type: 'sawtooth', to: 70, vol: 0.2 });
        this.noise(0.1, { freq: 400, vol: 0.3 });
        break;
      case 'death':
        this.tone(420, 0.7, { type: 'sawtooth', to: 60, vol: 0.25 });
        break;
      // Capacités
      case 'place':
        this.noise(0.18, { ...o, freq: 300, to: 80, vol: 0.8 });
        this.tone(90, 0.25, { ...o, to: 50, vol: 0.5 });
        break;
      case 'marker':
        for (let i = 0; i < 3; i++) this.tone(1000, 0.07, { ...o, type: 'square', vol: 0.12, delay: i * 0.15 });
        break;
      case 'plane':
        this.tone(70, 1.6, { ...o, type: 'sawtooth', to: 120, vol: 0.3, attack: 0.5 });
        this.noise(1.6, { ...o, freq: 400, vol: 0.2, attack: 0.5 });
        break;
      case 'explosion':
        this.noise(1.3, { ...o, freq: 900, to: 60, vol: 1.6 });
        this.tone(70, 0.9, { ...o, to: 28, vol: 1.0 });
        break;
      case 'hair': // perruque posée par terre : froissement de cheveux
        this.noise(0.6, { ...o, filter: 'bandpass', freq: 2500, to: 4000, q: 0.7, vol: 0.4, attack: 0.25 });
        break;
      case 'wigGrab': // la perruque saute sur la tête : « flop » rigolo
        this.noise(0.25, { ...o, filter: 'bandpass', freq: 1800, to: 3500, q: 0.8, vol: 0.5, attack: 0.02 });
        this.tone(300, 0.18, { ...o, type: 'triangle', to: 700, vol: 0.3 });
        this.tone(700, 0.2, { ...o, type: 'triangle', to: 350, vol: 0.25, delay: 0.16 });
        break;
      case 'pop':
        this.tone(300, 0.09, { ...o, to: 900, vol: 0.3 });
        break;
      case 'sign': // Mael lève sa pancarte : coups de sifflet de manif
        this.tone(2100, 0.12, { ...o, type: 'square', vol: 0.1 });
        this.tone(2100, 0.25, { ...o, type: 'square', vol: 0.1, delay: 0.18 });
        this.noise(0.2, { ...o, filter: 'bandpass', freq: 700, to: 300, vol: 0.3 });
        break;
      case 'tiersTemps': // le temps ralentit
        this.tone(700, 1.0, { ...o, type: 'sawtooth', to: 110, vol: 0.18, attack: 0.05 });
        this.tone(1050, 1.0, { ...o, type: 'triangle', to: 160, vol: 0.12, attack: 0.05 });
        break;
      case 'glass': // verre posé par terre
        this.tone(3200, 0.1, { ...o, type: 'triangle', vol: 0.2 });
        this.tone(4300, 0.08, { ...o, type: 'triangle', vol: 0.12, delay: 0.03 });
        break;
      case 'glassBreak':
        this.noise(0.3, { ...o, filter: 'highpass', freq: 2500, to: 6000, vol: 0.5 });
        this.tone(2700, 0.06, { ...o, type: 'triangle', vol: 0.2 });
        break;
      case 'sleep': // on s'endort (entendu seulement par le dormeur)
        this.tone(520, 1.1, { type: 'sine', to: 110, vol: 0.25, attack: 0.05 });
        this.noise(0.9, { freq: 320, vol: 0.2, attack: 0.4, delay: 0.6 });
        break;
      case 'kid': // l'enfant arrive : « youpi ! »
        this.tone(700, 0.14, { ...o, type: 'triangle', to: 1100, vol: 0.3 });
        this.tone(900, 0.22, { ...o, type: 'triangle', to: 1500, vol: 0.3, delay: 0.15 });
        break;
      case 'lollipop': // coup de sucette
        this.tone(520, 0.09, { ...o, type: 'square', to: 190, vol: 0.18 });
        this.noise(0.06, { ...o, freq: 900, vol: 0.3 });
        break;
      case 'question': // Victor pose sa question : jingle de jeu télévisé
        [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.12, { ...o, type: 'triangle', vol: 0.25, delay: i * 0.09 }));
        break;
      case 'right': // bonne réponse
        this.tone(1047, 0.1, { ...o, type: 'triangle', vol: 0.3 });
        this.tone(1568, 0.25, { ...o, type: 'triangle', vol: 0.3, delay: 0.1 });
        break;
      case 'wrong': // mauvaise réponse : buzzer
        this.tone(110, 0.55, { ...o, type: 'sawtooth', vol: 0.3 });
        this.tone(117, 0.55, { ...o, type: 'square', vol: 0.12 });
        break;
      case 'jagerThrow': // la bouteille part en tournoyant
        this.noise(0.35, { ...o, filter: 'bandpass', freq: 450, to: 1500, q: 2.5, vol: 0.45, attack: 0.04 });
        break;
      case 'jagerBreak': // la bouteille éclate : verre brisé, éclaboussure
        this.noise(0.45, { ...o, filter: 'highpass', freq: 2500, to: 6500, vol: 1.0 });
        this.tone(2900, 0.07, { ...o, type: 'triangle', vol: 0.3 });
        this.tone(3700, 0.06, { ...o, type: 'triangle', vol: 0.22, delay: 0.04 });
        this.tone(2300, 0.08, { ...o, type: 'triangle', vol: 0.2, delay: 0.09 });
        this.noise(0.35, { ...o, freq: 700, to: 150, vol: 0.7, delay: 0.02 });
        break;
      case 'jagerbomb': // on est bourré : tchin, glouglou, ça pétille
        this.tone(2600, 0.08, { ...o, type: 'triangle', vol: 0.25 });
        this.tone(3400, 0.06, { ...o, type: 'triangle', vol: 0.18, delay: 0.03 });
        this.tone(190, 0.1, { ...o, to: 120, vol: 0.35, delay: 0.18 });
        this.tone(170, 0.1, { ...o, to: 110, vol: 0.35, delay: 0.32 });
        this.noise(0.6, { ...o, filter: 'highpass', freq: 3500, to: 6500, vol: 0.18, delay: 0.4, attack: 0.05 });
        break;
      case 'tremor': // grondement du sol
        this.noise(1.0, { ...o, freq: 140, to: 60, vol: 1.0, attack: 0.05 });
        this.tone(42, 1.0, { ...o, type: 'sawtooth', vol: 0.3, attack: 0.05 });
        break;
      case 'selfTremor': // Gilles se met à trembler… de plus en plus fort
        this.noise(0.9, { ...o, freq: 160, to: 70, vol: 0.9, attack: 0.05 });
        this.tone(55, 0.9, { ...o, type: 'sawtooth', to: 110, vol: 0.3, attack: 0.05 });
        break;
      case 'bell': // Fin de séance : la sonnerie de fin de cours
        for (let i = 0; i < 9; i++) {
          this.tone(1250, 0.09, { ...o, type: 'square', vol: 0.12, delay: i * 0.1 });
          this.tone(1870, 0.08, { ...o, type: 'triangle', vol: 0.08, delay: i * 0.1 + 0.02 });
        }
        break;
      case 'plier': // une pince ramassée : petit cliquetis métallique
        this.tone(3200, 0.05, { ...o, type: 'triangle', vol: 0.25 });
        this.tone(4100, 0.09, { ...o, type: 'triangle', vol: 0.2, delay: 0.05 });
        break;
      case 'tied': // ligoté : la corde se serre
        this.noise(0.35, { ...o, filter: 'bandpass', freq: 500, to: 180, q: 2, vol: 0.6, attack: 0.03 });
        this.tone(140, 0.2, { ...o, type: 'square', to: 60, vol: 0.2, delay: 0.25 });
        break;
      case 'untie': // on tire sur la corde (à chaque clic)
        this.noise(0.07, { filter: 'bandpass', freq: 900 + Math.random() * 500, q: 2, vol: 0.35 });
        break;
      case 'untied': // libéré
        this.tone(520, 0.1, { ...o, type: 'triangle', vol: 0.25 });
        this.tone(780, 0.18, { ...o, type: 'triangle', vol: 0.25, delay: 0.08 });
        break;
      case 'scarf': // l'écharpe fouette l'air
        this.noise(0.22, { ...o, filter: 'bandpass', freq: 600, to: 2400, q: 2, vol: 0.5, attack: 0.02 });
        break;
      case 'scarfHit': // attrapé !
        this.tone(260, 0.16, { ...o, type: 'square', to: 820, vol: 0.18 });
        this.noise(0.08, { ...o, freq: 1500, vol: 0.35 });
        break;
      case 'block':
        this.tone(2000, 0.18, { ...o, type: 'triangle', vol: 0.25 });
        this.tone(3100, 0.12, { ...o, type: 'triangle', vol: 0.15 });
        break;
      // Menus : le fil sous la souris se tend, un petit arc saute, un relais claque
      case 'wire':
        this.noise(0.03, { filter: 'bandpass', freq: 5200, q: 4, vol: 0.05 });
        this.tone(100, 0.12, { type: 'triangle', to: 104, vol: 0.05, attack: 0.02 });
        break;
      case 'spark':
        for (let i = 0; i < 3; i++) this.noise(0.012 + Math.random() * 0.02, { filter: 'highpass', freq: 3000 + Math.random() * 4000, vol: 0.05 + Math.random() * 0.07, delay: i * 0.014 + Math.random() * 0.02, attack: 0.001 });
        break;
      case 'relay':
        this.noise(0.014, { filter: 'bandpass', freq: 2600, q: 2, vol: 0.4, attack: 0.001 });
        this.noise(0.03, { filter: 'bandpass', freq: 900, q: 3, vol: 0.4, delay: 0.012, attack: 0.001 });
        for (let i = 0; i < 6; i++) this.noise(0.015, { filter: 'highpass', freq: 2500 + Math.random() * 5000, vol: 0.12 * (1 - i / 7), delay: 0.02 + i * 0.022 + Math.random() * 0.02, attack: 0.001 });
        break;
      // Manches
      case 'tick':
        this.tone(800, 0.05, { vol: 0.15 });
        break;
      case 'go':
        this.tone(660, 0.12, { vol: 0.25 });
        this.tone(880, 0.12, { vol: 0.25, delay: 0.14 });
        this.tone(1320, 0.3, { vol: 0.25, delay: 0.28 });
        break;
      case 'victory':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, { type: 'triangle', vol: 0.3, delay: i * 0.13 }));
        break;
      case 'defeat':
        [392, 330, 262].forEach((f, i) => this.tone(f, 0.45, { type: 'triangle', vol: 0.3, delay: i * 0.22 }));
        break;
    }
  }

  // Son continu placé dans l'espace. build(sortie) crée les sources reliées à `sortie`
  // et les renvoie. Renvoie un objet { pos, stop() } : on peut déplacer pos, le son suit.
  loop(pos, vol, build) {
    const handle = { pos, vol, stop: () => {} };
    if (!this.ctx || this.ctx.state !== 'running') return handle;
    const g = this.ctx.createGain();
    const pan = this.ctx.createStereoPanner();
    g.connect(pan).connect(this.master);
    this.place(g, pan, pos, vol);
    const sources = build(g);
    sources.forEach((s) => s.start());
    handle.g = g; handle.pan = pan;
    handle.stop = () => { sources.forEach((s) => s.stop()); g.disconnect(); this.hums.delete(handle); };
    this.hums.add(handle);
    return handle;
  }

  // Tremblement du volume (oscillateur lent branché sur un gain)
  wobble(gainNode, rate, depth) {
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = rate;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = depth;
    lfo.connect(lfoGain).connect(gainNode.gain);
    return lfo;
  }

  // Bourdonnement continu (générateur de Hugues)
  hum(pos) {
    return this.loop(pos, 0.15, (out) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 100;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 500;
      const trem = this.ctx.createGain();
      trem.gain.value = 0.6;
      osc.connect(f).connect(trem).connect(out);
      return [osc, this.wobble(trem, 8, 0.4)];
    });
  }

  // Bruit d'eau continu (pipi de Julien)
  stream(pos) {
    return this.loop(pos, 0.3, (out) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 2300; f.Q.value = 0.9;
      const trem = this.ctx.createGain();
      trem.gain.value = 0.7;
      src.connect(f).connect(trem).connect(out);
      return [src, this.wobble(trem, 13, 0.3)];
    });
  }

  // Met à jour le volume des sons continus selon notre position
  update() {
    for (const h of this.hums) this.place(h.g, h.pan, h.pos, h.vol);
  }
}

export const sfx = new Sfx();
