// Sons du jeu. Ils sont fabriqués par le code (recettes dans fx/sounds.js) : aucun fichier audio à télécharger.
// Un son qui a une position est plus faible de loin, placé à gauche ou à droite, et résonne dans la salle.
//
// sfx.play('slingshot', position, { strength })     un son court (position facultative)
//   strength : force, de 0 à 1 et plus (un choc faible est aussi plus sourd) · kind : matière touchée (impact)
//   delay : dans combien de secondes · seconds : coupé au bout de ce temps · rate : 1 = hauteur normale
//   renvoie { stop() } pour le couper plus tôt (un morceau de musique)
// const s = sfx.loop('hum', position); s.pos.copy(…); s.stop();     un son qui dure, et qui suit sa position
//
// Le navigateur n'autorise le son qu'après un premier clic : c'est géré automatiquement.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { room } from './map.js';
import { settings, onSetting } from './settings.js';
import { SOUNDS, build } from './fx/sounds.js';
import { RATE, roomEcho } from './fx/synth.js';

const ECHO = 0.34;                       // part d'écho d'un son joué tout près
const SOUND_SPEED = 343;
const ABSORB = { realRoom: 0.24 };       // ce que les murs et les meubles absorbent (0 à 1) ; 0.17 pour les salles simples
const here = new THREE.Vector3();

// Le navigateur exige que l'écho soit à la fréquence de la carte son (souvent 48 kHz au lieu de 44,1)
function atRate(data, rate) {
  const step = RATE / rate, out = new Float32Array(Math.floor((data.length - 1) / step));
  for (let i = 0; i < out.length; i++) {
    const x = i * step, j = Math.floor(x);
    out[i] = (data[j] + (data[j + 1] - data[j]) * (x - j)) * step;
  }
  return out;
}

class Sfx {
  init(camera) {
    this.camera = camera;
    this.ctx = null;
    this.ready = new Map(); // nom → versions fabriquées
    this.loops = new Set();
    this.prepare();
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

  // Tous les sons sont fabriqués d'avance, à côté du jeu. S'il en manque un, il l'est au moment de le jouer.
  prepare() {
    try {
      const worker = new Worker(new URL('./fx/soundWorker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data: m }) => { if (m.done) worker.terminate(); else this.store(m.name, m.i, m.data); };
      worker.onerror = () => worker.terminate();
    } catch { /* pas de worker : les sons seront fabriqués à la demande */ }
  }

  store(name, i, data) {
    const buffer = new AudioBuffer({ length: data.length, sampleRate: RATE, numberOfChannels: 1 });
    buffer.copyToChannel(data, 0);
    if (!this.ready.has(name)) this.ready.set(name, []);
    this.ready.get(name)[i] ??= buffer;
    return buffer;
  }

  // Une version du son, au hasard
  buffer(name) {
    const made = this.ready.get(name)?.filter(Boolean) ?? [];
    return made.length ? made[Math.floor(Math.random() * made.length)] : this.store(name, 0, build(name));
  }

  unlock() {
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext();
      // Tous les sons → limiteur (rien ne sature quand tout explose en même temps) → volume → haut-parleurs
      this.bus = new GainNode(ctx, { gain: 0.72 });
      const limiter = new DynamicsCompressorNode(ctx, { threshold: -8, knee: 6, ratio: 10, attack: 0.002, release: 0.12 });
      this.master = new GainNode(ctx);
      this.bus.connect(limiter).connect(this.master).connect(ctx.destination);
      this.echo = new ConvolverNode(ctx, { disableNormalization: true });
      this.echo.connect(this.bus);
      this.setVolume();
      this.setRoom();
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

  // Écho de la salle en cours, d'après ses dimensions (formule de Sabine)
  setRoom() {
    if (!this.ctx || this.echoOf === room.key) return;
    this.echoOf = room.key;
    const { width: w, length: l, wallHeight: h } = room, volume = w * l * h, walls = 2 * (w * l + (w + l) * h);
    const seconds = THREE.MathUtils.clamp((0.161 * volume) / (walls * (ABSORB[room.key] ?? 0.17)), 0.35, 1.5);
    const { sampleRate } = this.ctx, sides = roomEcho(seconds, (4 * volume) / walls).map((d) => atRate(d, sampleRate));
    const buffer = new AudioBuffer({ length: sides[0].length, sampleRate, numberOfChannels: 2 });
    sides.forEach((d, i) => buffer.copyToChannel(d, i));
    this.echo.buffer = buffer;
  }

  // silent : pendant la répétition des effets, derrière les menus (fx/rehearsal.js)
  get on() { return !this.silent && this.ctx?.state === 'running'; }

  // Sortie d'un son : volume selon la distance, gauche ou droite, et part d'écho
  output(wet) {
    const { ctx } = this, out = { gain: new GainNode(ctx, { gain: 0 }), pan: new StereoPannerNode(ctx), send: new GainNode(ctx, { gain: 0 }) };
    out.gain.connect(out.pan).connect(this.bus);
    if (wet) out.send.connect(this.echo);
    out.input = (node) => { node.connect(out.gain); if (wet) node.connect(out.send); };
    return out;
  }

  place(out, pos, vol, wet, glide = 0) {
    let near = 1, p = 0;
    if (pos && this.camera) {
      near = 1 / (1 + pos.distanceTo(this.camera.position) * CONFIG.audio.falloff);
      this.camera.worldToLocal(here.copy(pos));
      p = THREE.MathUtils.clamp(here.x / (Math.abs(here.z) + Math.abs(here.x) + 1), -0.8, 0.8);
    }
    const t = this.ctx.currentTime, set = (param, v) => (glide ? param.setTargetAtTime(v, t, glide) : param.setValueAtTime(v, t));
    set(out.gain.gain, vol * near);
    set(out.pan.pan, p);
    set(out.send.gain, vol * wet * ECHO * near ** 0.4); // de loin, on entend surtout l'écho
  }

  play(name, pos = null, { strength = 1, kind = null, rate = 1, delay = 0, seconds = 0 } = {}) {
    if (!this.on) return null;
    if (name === 'impact') name = SOUNDS[`impact_${kind}`] ? `impact_${kind}` : 'impact_plaster';
    const { vol, vary, wet } = SOUNDS[name], { ctx } = this, t = ctx.currentTime + delay;
    const source = new AudioBufferSourceNode(ctx, { buffer: this.buffer(name), playbackRate: rate * (1 + (Math.random() * 2 - 1) * vary) });
    const out = this.output(wet);
    let node = source;
    if (strength < 0.95) node = source.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1500 + 15000 * strength ** 1.6, Q: 0.4 })); // un choc mou est plus sourd
    out.input(node);
    this.place(out, pos, vol * (0.25 + 0.75 * Math.min(1.3, strength)), wet);
    source.start(t);
    const end = (when) => { // il s'arrête avant la fin, en fondu
      out.gain.gain.setTargetAtTime(0, when, 0.12);
      out.send.gain.setTargetAtTime(0, when, 0.12);
      source.stop(when + 0.8);
    };
    if (seconds) end(t + seconds);
    source.onended = () => { out.gain.disconnect(); out.pan.disconnect(); out.send.disconnect(); };
    return { stop: () => end(ctx.currentTime) };
  }

  // Son continu. doppler : plus aigu quand il s'approche, plus grave quand il s'éloigne (avion)
  loop(name, pos, { vol = 1, doppler = false } = {}) {
    const handle = { pos: pos.clone(), vol, stop() {} };
    if (!this.on) return handle;
    const { ctx } = this, { vol: level, wet, vary } = SOUNDS[name], buffer = this.buffer(name), rate = 1 + (Math.random() * 2 - 1) * vary;
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: true, playbackRate: rate }), out = this.output(wet);
    out.input(source);
    source.start(ctx.currentTime, Math.random() * buffer.duration);
    let from = null;
    handle.update = (dt, glide = 0.03) => {
      this.place(out, handle.pos, level * handle.vol, wet, glide);
      const d = handle.pos.distanceTo(this.camera.position);
      if (doppler && from !== null && dt > 0) source.playbackRate.setTargetAtTime(rate * THREE.MathUtils.clamp(SOUND_SPEED / (SOUND_SPEED + (d - from) / dt), 0.8, 1.25), ctx.currentTime, 0.05);
      from = d;
    };
    handle.stop = () => {
      if (!this.loops.delete(handle)) return;
      for (const g of [out.gain.gain, out.send.gain]) { g.cancelScheduledValues(ctx.currentTime); g.setTargetAtTime(0, ctx.currentTime, 0.04); }
      source.stop(ctx.currentTime + 0.3);
      source.onended = () => { out.gain.disconnect(); out.pan.disconnect(); out.send.disconnect(); };
    };
    this.loops.add(handle);
    handle.update(0);
    return handle;
  }

  // Les sons continus suivent leur position
  update(dt) {
    if (!this.on) return;
    for (const h of this.loops) h.update(dt);
  }
}

export const sfx = new Sfx();
