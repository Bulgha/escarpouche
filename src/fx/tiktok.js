// Le morceau du TikTok de Victor (happenings/victor.js) : original, écrit note par note, à 132 battements par minute.
// Il suit sa danse : twist, bras balancés, charleston, puis les coups de pied accroupis, façon bal, et la pose finale.

import { hold } from './synth.js';

export const BEAT = 60 / 132;    // durée d'un temps (s)
export const BEATS = 24;
const hz = (n) => 440 * 2 ** ((n - 69) / 12); // numéro de touche (69 = la du diapason) → hauteur

// [temps, touche] : la mélodie
const HOOK = [[2, 76], [2.75, 74], [3.5, 72], [4, 76], [4.75, 74], [5.5, 72], [6, 69], [6.75, 72], [7.5, 74], [8, 76], [8.75, 79], [9.5, 76], [10, 74], [10.75, 71], [11.5, 68]];
const DANCE = [[13, 69], [13.5, 72], [14, 76], [14.5, 72], [15, 68], [15.5, 71], [16, 76], [16.5, 71], [17, 69], [17.5, 72], [18, 77], [18.5, 76], [19, 74], [19.25, 72], [19.5, 71], [19.75, 68]];
// Accords, par morceaux de 2 temps : la mineur, fa, sol, mi
const CHORDS = [[45, 60, 64], [45, 60, 64], [41, 60, 65], [41, 60, 65], [43, 59, 62], [40, 59, 64], [45, 60, 64], [40, 59, 62], [45, 60, 64], [40, 59, 62]];

const kick = (s, at, vol = 1) => s.tone(at, 0.2, vol, { f: 165, to: 44, attack: 0.001 }).noise(at, 0.012, vol * 0.5, { type: 'band', f: 2600, attack: 0.0004 });
const clap = (s, at, vol = 0.5) => { for (const d of [0, 0.011, 0.023]) s.noise(at + d, d ? 0.13 : 0.03, vol, { type: 'band', f: 1550, q: 0.9, attack: 0.0008 }); };
const hat = (s, at, vol, last = 0.045) => s.noise(at, last, vol, { type: 'high', f: 7200, attack: 0.0006 });
const bass = (s, at, note, last, vol = 0.5) => s.tone(at, last, vol, { f: hz(note), warm: 0.9, attack: 0.004 });
const pluck = (s, at, note, vol, last = 0.3) => s.tone(at, last, vol, { f: hz(note), warm: 1.1, attack: 0.002 }).tone(at, last, vol * 0.6, { f: hz(note) * 1.006, warm: 0.8, attack: 0.002 }).tone(at + BEAT * 0.75, last, vol * 0.22, { f: hz(note), warm: 0.6, attack: 0.002 });
const hey = (s, at, vol = 0.3) => { for (const k of [1, 1.19, 0.76]) s.vowel(at, 0.2, vol, { f: 290 * k, to: 232 * k, mouth: [540, 1850, 2550], shape: hold(0.08, 0.6) }); };

export function tiktok(s) {
  const b = (n) => n * BEAT;
  for (let n = 0; n < 12; n++) { // twist, bras balancés, charleston
    const [low, ...high] = CHORDS[Math.floor(n / 2)];
    kick(s, b(n));
    if (n % 2) clap(s, b(n), 0.65);
    hat(s, b(n + 0.5), 0.36);
    hat(s, b(n + 0.25), 0.14);
    hat(s, b(n + 0.75), 0.18);
    bass(s, b(n + 0.5), low, 0.19);
    bass(s, b(n + 0.75), low + 12, 0.13, 0.34);
    if (n > 1) for (const note of high) s.tone(b(n + 0.5), 0.12, 0.1, { f: hz(note), warm: 1.3 });
  }
  for (const [n, note] of HOOK) pluck(s, b(n), note, 0.24);
  // Il s'accroupit : tout s'arrête, un roulement monte
  for (let i = 0; i < 8; i++) s.noise(b(12 + i / 8), 0.05, 0.12 + 0.05 * i, { type: 'band', f: 1700 + 130 * i, q: 0.8, attack: 0.0008 });
  s.noise(b(12), b(1), 0.3, { type: 'band', f: 500, to: 4200, q: 1.2, shape: (k) => k ** 2 });
  for (let n = 13; n < 20; n++) { // coups de pied : basse sur le temps, accord à contretemps
    const [low, ...high] = CHORDS[Math.floor(n / 2)];
    kick(s, b(n));
    bass(s, b(n), low + (n % 2 ? 0 : 7), 0.2, 0.55);
    for (const note of high) s.tone(b(n + 0.5), 0.1, 0.17, { f: hz(note), warm: 1.6 });
    clap(s, b(n + 0.5), 0.42);
    hat(s, b(n + 0.5), 0.3);
    if (n % 2 === 0) hey(s, b(n + 0.5));
  }
  for (const [n, note] of DANCE) pluck(s, b(n), note, 0.26, 0.22).tone(b(n), 0.16, 0.08, { f: hz(note + 12), warm: 0.5 });
  // La pose
  kick(s, b(20), 1.1);
  clap(s, b(20), 0.6);
  hey(s, b(20), 0.42);
  for (const note of [45, 57, 60, 64, 69, 76]) s.tone(b(20), 1.3, 0.2, { f: hz(note), warm: 0.9, attack: 0.003 });
  s.noise(b(20), 1.6, 0.35, { type: 'high', f: 5200, attack: 0.001 });
  return s.drive(1.5).filter('low', 11000, 0.6);
}
