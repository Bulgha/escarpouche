// Tous les sons du jeu, fabriqués avec synth.js. Pour en régler un : changer son volume (premier nombre) ou sa recette.
//
// son(volume, durée en secondes, recette, options)
//   n : nombre de versions différentes (tirées au hasard) · vary : écart de hauteur d'une fois sur l'autre
//   wet : part d'écho de la salle (0 pour les menus) · loop : tourne en boucle tant qu'on ne l'arrête pas
// Dans une recette, chaque ligne ajoute un morceau de son : (moment, durée, force, réglages).

import { Track, hump, hold, rand, pick, reseed } from './synth.js';
import { tiktok, BEAT, BEATS } from './tiktok.js';

const son = (vol, seconds, make, { n = 1, vary = 0.04, wet = 1, loop = false } = {}) => ({ vol, seconds, make, n, vary, wet, loop });
const menu = (vol, seconds, make, options) => son(vol, seconds, make, { wet: 0, vary: 0, ...options });
const cloth = (s, at, vol) => s.noise(at, 0.045, vol, { type: 'band', f: 1700, to: 900, q: 0.5, attack: 0.002 });
// Un coup sourd, sur un corps ou un gros objet
const thud = (s, at, vol, f = 110) => s.tone(at, 0.09, vol * 0.7, { f, to: f * 0.55, attack: 0.002 }).noise(at, 0.06, vol * 0.8, { f: 620, to: 180, attack: 0.001 }).noise(at, 0.035, vol * 0.75, { type: 'band', f: 1050, to: 700, q: 0.6, attack: 0.0008 });

// Le secteur : 50 Hz et ses harmoniques, comme un transformateur qui ronronne
const mains = (s, vol, parts) => {
  for (const [f, force] of parts) { const phase = rand(0, 6.28); s.add(0, s.seconds, (i, t) => vol * force * (1 + 0.12 * Math.sin(Math.PI * 2 * t / s.seconds * (1 + (f % 3)) + phase)) * Math.sin(Math.PI * 2 * f * t + phase)); }
  return s;
};

// Un choc sur chaque matière du décor
const impact = (vol, make) => son(vol, 0.75, make, { n: 3, vary: 0.07 });

export const SOUNDS = {
  // ---------------- Armes ----------------
  // Les élastiques claquent, le cuir de la poche bat, la fourche en bois vibre, le caillou file
  slingshot: son(1.1, 0.45, (s) => s
    .noise(0, 0.035, 0.9, { type: 'band', f: 2300, to: 900, q: 0.8, attack: 0.0005 }).noise(0, 0.08, 0.7, { f: 850, to: 240, attack: 0.001 })
    .ring(0.001, [[196, 0.6, 0.08], [410, 0.7, 0.055], [780, 0.45, 0.035], [1240, 0.25, 0.025]], 0.4)
    .noise(0.017, 0.03, 0.5, { type: 'band', f: 1700 }).noise(0.036, 0.026, 0.3, { type: 'band', f: 1350 }).noise(0.058, 0.022, 0.16, { type: 'band', f: 1100 })
    .noise(0.01, 0.34, 0.24, { type: 'band', f: 760, to: 250, q: 1.6, shape: hump(0.45) }), { n: 3 }),
  // On souffle : la colonne d'air du tube sonne, la fléchette sort, l'air la suit
  blowgun: son(1, 0.35, (s) => s
    .ring(0, [[92, 0.5, 0.09], [184, 1, 0.09], [276, 0.7, 0.08], [368, 0.6, 0.07], [460, 0.4, 0.06], [552, 0.35, 0.05], [736, 0.2, 0.04], [920, 0.12, 0.03]], 0.55)
    .noise(0, 0.05, 0.6, { type: 'band', f: 520, to: 260, attack: 0.003 }).noise(0.003, 0.17, 0.55, { type: 'band', f: 2700, to: 1500, q: 0.5, attack: 0.006 })
    .noise(0, 0.012, 0.4, { type: 'high', f: 3500 }), { n: 3 }),
  // Le bras fend l'air ; en vol, chaque pale souffle à son tour (boucle)
  boomerang: son(0.36, 0.36, (s) => cloth(s.noise(0, 0.32, 1, { type: 'band', f: 260, to: 900, q: 1.4, shape: hump(0.8) }), 0.02, 0.2), { n: 2 }),
  boomerangFly: son(0.34, 1, (s) => {
    for (let i = 0; i < 10; i++) s.noise(i / 10, 0.13, i % 2 ? 0.78 : 1, { type: 'band', f: 620, to: 330, q: 1.5, shape: hump(0.75) }).noise(i / 10, 0.1, 0.16, { type: 'band', f: 2100, to: 1300, q: 0.7, shape: hump(0.7) });
    return s;
  }, { loop: true }),
  catch: son(0.74, 0.2, (s) => cloth(s.noise(0, 0.045, 1, { f: 1700, to: 500, attack: 0.0008 }).ring(0, [[420, 0.6, 0.05], [890, 0.4, 0.035], [1500, 0.25, 0.02]], 0.4), 0.02, 0.25), { n: 2 }),
  // Le condensateur part en grésillant ; en vol, de petits arcs sautent entre ses pattes (boucle)
  capacitor: son(0.37, 0.4, (s) => s.noise(0, 0.32, 1, { type: 'band', f: 240, to: 700, q: 1.2, shape: hump(0.8) }).noise(0.03, 0.34, 0.1, { type: 'high', f: 3000, rate: 900, beat: [100, 0.7] }), { n: 2 }),
  sizzle: son(0.47, 1.6, (s) => {
    s.noise(0, 1.6, 0.05, { type: 'high', f: 4200, shape: () => 1 });
    return s.scatter(0, 1.6, 26, (at) => s.noise(at, rand(0.015, 0.07), rand(0.3, 1), { type: 'high', f: rand(2200, 4200), rate: rand(1500, 5000), beat: [100, 0.6], shape: hold(0.05, 0.4) }));
  }, { loop: true }),
  // Détonation sèche, arc électrique, vapeur, lambeaux de papier qui retombent
  capBoom: son(1.2, 1.7, (s) => {
    s.pulse(0, 0.0012, 1.2).noise(0, 0.05, 1, { type: 'high', f: 1300, attack: 0.0002 }).noise(0.0005, 0.3, 1, { f: 5200, to: 480, attack: 0.0006 });
    s.tone(0.001, 0.28, 0.95, { f: 120, to: 42, attack: 0.001 }).strike(0.002, 'can', 0.5, { size: 1.2 }).drive(2.4);
    s.noise(0.012, 0.24, 0.3, { type: 'high', f: 2800, rate: 9000, beat: [100, 0.8] }).noise(0.05, 1.3, 0.09, { type: 'band', f: 4200, to: 2500, q: 0.6, attack: 0.05 });
    return s.scatter(0.3, 1.1, 16, (at) => s.noise(at, 0.025, rand(0.015, 0.05), { type: 'band', f: rand(2500, 6000) }));
  }, { n: 2 }),
  // Le câble fouette l'air ; au bout, le claquement : une onde de choc très brève
  coax: son(0.39, 0.26, (s) => s.noise(0, 0.19, 1, { type: 'band', f: 280, to: 1900, q: 1.3, shape: hump(1.5) }).noise(0, 0.18, 0.2, { type: 'high', f: 2500, shape: hump(1.8) }), { n: 2 }),
  coaxCrack: son(0.85, 0.25, (s) => s.pulse(0, 0.0003, 1).noise(0, 0.03, 1, { type: 'high', f: 1500, attack: 0.0001 }).noise(0.0004, 0.09, 0.7, { type: 'band', f: 3100, to: 1500, q: 0.5, attack: 0.0004 }).tone(0, 0.035, 0.25, { f: 210, to: 90 }).drive(2), { n: 2 }),

  // ---------------- Chocs sur le décor ----------------
  impact_plaster: impact(1.2, (s) => s.strike(0, 'plaster', 1, { soft: 0.5 }).scatter(0.07, 0.55, 9, (at) => s.noise(at, 0.006, rand(0.02, 0.09), { type: 'band', f: rand(2600, 7000), attack: 0.0004 }), 1.4)),
  impact_wood: impact(1.2, (s) => s.strike(0, 'wood', 1).scatter(0.08, 0.3, 3, (at) => s.strike(at, 'wood', rand(0.02, 0.06), { size: 0.3 }))),
  impact_laminate: impact(1.1, (s) => s.strike(0, 'laminate', 1).scatter(0.08, 0.3, 3, (at) => s.strike(at, 'laminate', rand(0.02, 0.06), { size: 0.35 }))),
  impact_metal: impact(0.53, (s) => s.strike(0, 'metal', 1, { soft: 0.06 })),
  impact_glass: impact(0.62, (s) => s.strike(0, 'glass', 1, { soft: 0.05 })),
  impact_tile: impact(1.3, (s) => s.strike(0, 'tile', 1, { soft: 0.04 }).scatter(0.09, 0.4, 3, (at, k) => s.strike(at, 'tile', 0.16 * (1 - k), { size: 0.8 }))),
  impact_cloth: impact(0.4, (s) => cloth(s.noise(0, 0.09, 1, { f: 750, to: 260, attack: 0.003 }), 0.01, 0.4)),
  impact_can: impact(0.65, (s) => s.strike(0, 'can', 1)),

  // ---------------- Combat ----------------
  hit: son(0.85, 0.22, (s) => cloth(thud(s, 0, 0.9, 135), 0, 0.5).tone(0.004, 0.05, 0.2, { f: 2350, attack: 0.002 }), { wet: 0.3, n: 2 }),
  kill: son(0.43, 0.42, (s) => cloth(thud(s, 0, 1, 115), 0, 0.5).tone(0.05, 0.09, 0.22, { f: 2350, shape: hold(0.1, 0.3) }).tone(0.17, 0.16, 0.24, { f: 2350, shape: hold(0.06, 0.6) }), { wet: 0.3 }),
  hurt: son(1.7, 0.36, (s) => cloth(thud(s, 0, 1, 92), 0, 0.55).noise(0, 0.13, 0.7, { f: 420, to: 140 }).noise(0.05, 0.2, 0.07, { type: 'band', f: 950, to: 600, shape: hump(0.6) }), { wet: 0.3, n: 2 }),
  death: son(1.8, 1.7, (s) => {
    cloth(thud(s, 0, 1, 90), 0, 0.5);
    cloth(thud(s, 0.34, 0.55, 80), 0.34, 0.3);
    cloth(thud(s, 0.6, 0.9, 66).noise(0.6, 0.16, 0.6, { f: 380, to: 120 }), 0.62, 0.4);
    return s.tone(0, 1.6, 0.035, { f: 3700, attack: 0.25 });
  }, { wet: 0.5 }),
  // Éliminé : une dernière décharge, puis il part en fumée
  vanish: son(0.95, 0.8, (s) => s.noise(0, 0.2, 1, { type: 'high', f: 2400, rate: 7000, beat: [100, 0.8], shape: hold(0.02, 0.5) }).tone(0, 0.18, 0.4, { f: 100, warm: 1.4, shape: hold(0.03, 0.5) }).noise(0.08, 0.6, 0.9, { f: 1300, to: 240, attack: 0.03 })),
  // Un tir arrêté par le carton de la pancarte
  block: son(1.5, 0.34, (s) => s.noise(0, 0.045, 1, { f: 1200, to: 320, attack: 0.0008 }).ring(0, [[118, 0.9, 0.08], [205, 0.8, 0.07], [338, 0.5, 0.05], [590, 0.3, 0.03]], 0.6).noise(0.01, 0.24, 0.3, { type: 'band', f: 620, beat: [37, 0.9] }), { n: 2 }),

  // ---------------- Hugues ----------------
  // L'appareil tombe (0,17 s après la pose), sa tôle vibre, il rebondit, puis le disjoncteur claque
  place: son(1.6, 1.1, (s) => {
    for (const [at, k] of [[0.17, 1], [0.313, 0.32], [0.456, 0.1]]) {
      s.tone(at, 0.24, k, { f: 74, to: 40, attack: 0.002 }).noise(at, 0.14, 0.9 * k, { f: 640, to: 120, attack: 0.001 });
      s.ring(at, [[88, 0.9, 0.3], [151, 0.8, 0.28], [236, 0.7, 0.24], [372, 0.6, 0.2], [541, 0.45, 0.17], [803, 0.4, 0.14], [1190, 0.3, 0.11], [1760, 0.2, 0.08], [2630, 0.12, 0.06]], 0.4 * k);
    }
    s.scatter(0.19, 0.4, 14, (at, k) => s.strike(at, 'metal', 0.1 * (1 - k), { size: 0.35 }), 1.5);
    return breaker(s, 0.5, 0.45);
  }),
  hum: son(0.28, 2, (s) => mains(s, 0.4, [[50, 0.25], [100, 1], [200, 0.55], [300, 0.5], [400, 0.22], [500, 0.26], [600, 0.13], [700, 0.12], [900, 0.06], [1100, 0.04]])
    .noise(0, 2, 0.06, { type: 'band', f: 3000, q: 0.5, beat: [100, 0.95], shape: () => 1 }), { loop: true, vary: 0 }),
  // Sonnerie électrique de fin de cours : le marteau frappe le timbre 22 fois par seconde
  bell: son(0.28, 2, (s) => {
    for (let i = 0; i < 26; i++) s.ring(i / 22 + rand(0, 0.004), [[1180, 0.7, 0.7], [2210, 0.5, 0.5], [2870, 1, 0.55], [4590, 0.6, 0.35], [6320, 0.3, 0.2]], 0.16 * rand(0.7, 1)).noise(i / 22, 0.006, 0.3, { type: 'band', f: 4200 });
    return s.noise(0, 1.2, 0.05, { type: 'band', f: 700, beat: [44, 0.9], shape: hold(0.02, 0.03) });
  }),
  plierFall: son(0.43, 0.3, (s) => s.strike(0, 'steel', 1, { soft: 0.02 }).strike(0, 'tile', 0.35, { size: 0.7 }), { n: 3, vary: 0.08 }),
  plier: son(0.37, 0.3, (s) => s.noise(0, 0.05, 0.35, { type: 'high', f: 5200, rate: 6000, shape: hump() }).strike(0.045, 'steel', 1).strike(0.1, 'steel', 0.4, { size: 0.9 }), { n: 2 }),
  // La chaise glisse sur le carrelage, puis la corde se serre en crissant
  tied: son(0.54, 0.75, (s) => {
    s.tone(0, 0.16, 0.35, { f: 390, to: 520, warm: 1.2, trill: [63, 0.05, 0.5], shape: hold(0.1, 0.2) }).noise(0, 0.17, 0.5, { type: 'band', f: 1500, to: 2100, q: 1.5, shape: hold(0.1, 0.2) });
    s.strike(0.16, 'wood', 0.8, { size: 1.3 });
    s.noise(0.12, 0.3, 1, { type: 'band', f: 700, to: 1700, q: 1.6, rate: 420, shape: hump(1.4) }).noise(0.14, 0.26, 0.35, { f: 500, to: 900, shape: hump(1.3) });
    return cloth(thud(s, 0.4, 0.8, 105), 0.4, 0.4).noise(0.45, 0.25, 0.3, { type: 'band', f: 420, q: 3, rate: 90 });
  }),
  untie: son(0.44, 0.17, (s) => s.noise(0, 0.15, 1, { type: 'band', f: 1000, to: 1600, q: 1.5, rate: 700, shape: hump(0.8) }).noise(0, 0.12, 0.4, { type: 'band', f: 600, shape: hump(0.8) }), { n: 3, vary: 0.12, wet: 0.4 }),
  untied: son(0.67, 0.85, (s) => {
    s.noise(0, 0.2, 0.7, { type: 'band', f: 1500, to: 700, q: 1.4, rate: 500, shape: hump(0.6) });
    for (const [at, k] of [[0.24, 1], [0.31, 0.7], [0.4, 0.55], [0.52, 0.3]]) cloth(thud(s, at, k * 0.7, 125), at, k * 0.5);
    return s.strike(0.12, 'wood', 0.35, { size: 1.2 });
  }),

  // ---------------- Arthur ----------------
  // Le fumigène s'allume et siffle (coupé quand l'obus tombe)
  flare: son(0.25, 4, (s) => s.noise(0, 0.05, 1, { f: 1800, attack: 0.001 }).noise(0, 0.5, 1, { type: 'band', f: 1500, to: 3200, q: 0.5, attack: 0.05 })
    .noise(0.05, 3.9, 0.55, { type: 'high', f: 2100, beat: [9, 0.25], shape: hold(0.05, 0.05) }).noise(0.05, 3.9, 0.12, { type: 'band', f: 3200, rate: 160, shape: hold(0.05, 0.05) })),
  // Petit avion à hélice (boucle : il passe vraiment, avec l'effet Doppler)
  plane: son(0.97, 1, (s) => {
    for (let h = 1; h <= 26; h++) {
      const f = 90 * h, body = 1 / h ** 0.75 * (1 + 1.6 * Math.exp(-(((f - 270) / 130) ** 2)) + 0.8 * Math.exp(-(((f - 950) / 260) ** 2))), phase = rand(0, 6.28);
      s.add(0, 1, (i, t) => 0.16 * body * Math.sin(Math.PI * 2 * f * t + phase) * (1 + 0.28 * Math.sin(Math.PI * 2 * 45 * t) + 0.1 * Math.sin(Math.PI * 2 * 7 * t)));
    }
    return s.noise(0, 1, 0.45, { type: 'band', f: 700, q: 0.4, beat: [90, 0.7], shape: () => 1 });
  }, { loop: true, vary: 0 }),
  bomb: son(0.18, 0.55, (s) => s.tone(0, 0.52, 0.6, { f: 2050, to: 1240, shape: (k) => k ** 0.8 * Math.min(1, (1 - k) * 12) }).noise(0, 0.52, 1, { type: 'band', f: 2050, to: 1240, q: 9, shape: (k) => k ** 1.2 * Math.min(1, (1 - k) * 12) })),
  // Détonation, souffle, grondement, et une pluie de gravats
  explosion: son(1.4, 3, (s) => {
    s.pulse(0, 0.002, 1.3).noise(0, 0.04, 1, { type: 'high', f: 900, attack: 0.0002 }).noise(0.001, 0.55, 1.1, { f: 7000, to: 360, attack: 0.0008 });
    s.noise(0.01, 1.7, 0.9, { f: 420, to: 90, attack: 0.012 }).tone(0.002, 0.75, 1.2, { f: 92, to: 30, attack: 0.002 }).tone(0.03, 1.3, 0.8, { f: 54, to: 25, attack: 0.02 }).drive(2.8);
    s.noise(0.1, 2.3, 0.035, { type: 'band', f: 2600, to: 1500, q: 0.5, attack: 0.3 });
    return s.scatter(0.2, 2.3, 54, (at, k) => s.strike(at, pick(['plaster', 'plaster', 'tile', 'wood', 'metal']), 0.16 * rand(0.2, 1) * (1 - 0.7 * k), { size: rand(0.3, 0.9) }), 1.6);
  }, { n: 1 }),
  hair: son(0.36, 0.5, (s) => s.noise(0, 0.42, 1, { type: 'band', f: 3800, q: 0.6, rate: 5200, shape: hump(0.6) }).noise(0.03, 0.07, 0.35, { f: 500 })),
  wigGrab: son(0.56, 0.5, (s) => cloth(s.noise(0, 0.17, 0.6, { type: 'band', f: 480, to: 1500, q: 1.3, shape: hump(1.3) }).noise(0.16, 0.07, 1, { f: 900, to: 300, attack: 0.002 }), 0.16, 0.5).noise(0.14, 0.32, 0.6, { type: 'band', f: 3600, q: 0.6, rate: 5200, shape: hump(0.5) })),

  // ---------------- Gaspouille ----------------
  // Un verre plein posé sur le carrelage : il tinte à peine, le liquide bouge
  glass: son(0.44, 0.55, (s) => {
    for (const [at, k] of [[0, 1], [0.075, 0.4]]) s.ring(at, [[640, 0.5, 0.09], [1430, 1, 0.12], [2480, 0.7, 0.1], [3710, 0.45, 0.07], [5200, 0.3, 0.05]], 0.5 * k).strike(at, 'tile', 0.4 * k);
    return s.scatter(0.09, 0.3, 6, (at) => s.bubble(at, rand(480, 950), rand(0.05, 0.14)));
  }, { n: 2 }),
  glassBreak: son(0.86, 1.2, (s) => {
    s.shatter(0, 1, { pieces: 34, span: 0.75 }).noise(0.01, 0.16, 0.4, { f: 1200, to: 400 });
    return s.scatter(0.03, 0.4, 9, (at) => s.bubble(at, rand(500, 1300), rand(0.04, 0.1)));
  }, { n: 2 }),
  // Endormi : la respiration devient lente et profonde
  sleep: son(0.21, 3, (s) => s.noise(0.1, 1, 0.6, { type: 'band', f: 900, to: 1500, q: 0.8, shape: hump(1.2) }).noise(0.25, 0.8, 0.5, { type: 'band', f: 330, q: 3, beat: [29, 0.95], shape: hump(1.2) })
    .noise(1.35, 1.4, 0.7, { type: 'band', f: 1000, to: 480, q: 0.6, shape: hump(0.6) }), { wet: 0.2, vary: 0 }),
  // L'enfant déballe sa sucette : le papier crisse
  kid: son(0.88, 0.85, (s) => { for (const [at, dur] of [[0, 0.22], [0.27, 0.12], [0.45, 0.3]]) s.noise(at, dur, 1, { type: 'high', f: 2600, rate: 750, shape: hump(0.7) }).noise(at, dur, 0.12, { type: 'high', f: 5000, shape: hump(0.7) }); return s; }),
  kidStep: son(0.49, 0.1, (s) => s.noise(0, 0.025, 1, { f: 1500, to: 500, attack: 0.001 }).tone(0, 0.03, 0.4, { f: 130, to: 80 }).strike(0, 'tile', 0.25, { size: 0.8, soft: 0.3 }), { n: 3, vary: 0.1 }),
  lollipop: son(0.72, 0.2, (s) => thud(s.ring(0, [[640, 1, 0.045], [1270, 0.8, 0.035], [2150, 0.5, 0.02], [3400, 0.25, 0.012]], 0.7).noise(0, 0.005, 0.5, { type: 'band', f: 3200, attack: 0.0004 }), 0, 0.5, 150), { n: 2 }),
  // La sucette casse
  candy: son(0.6, 0.6, (s) => s.noise(0, 0.015, 1, { type: 'high', f: 2300, attack: 0.0003 }).scatter(0.004, 0.42, 15, (at, k) => s.ring(at, [[rand(2100, 5800), 1, rand(0.015, 0.04)]], 0.5 * (1 - 0.8 * k)).noise(at, 0.004, 0.3 * (1 - k), { type: 'high', f: 4000 }), 1.8)),

  // ---------------- Julien ----------------
  // Un filet qui coule : le souffle du jet et mille petites bulles (boucle)
  stream: son(0.26, 2, (s) => s.noise(0, 2, 0.45, { type: 'band', f: 2100, q: 0.5, rate: 14000, shape: () => 1 }).noise(0, 2, 0.12, { type: 'band', f: 700, q: 0.7, shape: () => 1 })
    .scatter(0, 2, 230, (at) => s.bubble(at, rand(420, 2600), rand(0.04, 0.3))), { loop: true }),
  // La bouteille part en tournoyant : le goulot chante à chaque tour
  jagerThrow: son(0.36, 0.7, (s) => { for (let i = 0; i < 4; i++) s.noise(i * 0.15, 0.19, 1 - i * 0.2, { type: 'band', f: 420, to: 820, q: 1.8, shape: hump() }).noise(i * 0.15 + 0.03, 0.12, 0.8 - i * 0.18, { type: 'band', f: 196, q: 14, shape: hump() }); return s; }),
  jagerBreak: son(1.1, 1.7, (s) => {
    s.tone(0, 0.09, 0.7, { f: 190, to: 95 }).shatter(0, 1, { pieces: 52, span: 1.1, size: 1.35 }).noise(0.008, 0.3, 0.7, { f: 1500, to: 320, attack: 0.004 });
    return s.scatter(0.03, 0.7, 22, (at) => s.bubble(at, rand(350, 1300), rand(0.04, 0.13)), 1.5);
  }, { n: 1 }),
  // Bourré : un verre qui trinque, on avale, ça pétille
  jagerbomb: son(0.28, 1.7, (s) => {
    s.ring(0, [[1640, 1, 0.4], [2720, 0.7, 0.3], [4100, 0.4, 0.2], [6100, 0.2, 0.1]], 0.4);
    for (let i = 0; i < 4; i++) s.tone(0.2 + i * 0.17, 0.1, 0.9 - i * 0.12, { f: 165, to: 330, attack: 0.012 }).bubble(0.23 + i * 0.17, 420, 0.3);
    return s.scatter(0.3, 1.3, 150, (at, k) => s.bubble(at, rand(3800, 8800), 0.12 * (1 - 0.6 * k))).noise(0.3, 1.3, 0.05, { type: 'high', f: 5000, attack: 0.1 });
  }, { wet: 0.3 }),

  // ---------------- Mael ----------------
  // Coups de sifflet de manif (la bille roule dans le sifflet), le carton ondule
  sign: son(0.32, 0.95, (s) => {
    s.noise(0, 0.3, 0.5, { type: 'band', f: 420, beat: [24, 0.9], shape: hump(0.6) });
    for (const [at, dur] of [[0.14, 0.13], [0.36, 0.44]]) {
      const shape = hold(0.012 / dur, 0.05 / dur);
      s.tone(at, dur, 0.5, { f: 2420, trill: [41, 0.02, 0.7], shape }).tone(at, dur, 0.34, { f: 2790, trill: [41, 0.024, 0.8], shape }).tone(at, dur, 0.08, { f: 4840, trill: [41, 0.02, 0.7], shape }).noise(at, dur, 0.5, { type: 'band', f: 2600, q: 2, shape });
    }
    return s;
  }),
  // Une rafale glacée, et la glace qui prend en craquant
  tiersTemps: son(0.6, 2.2, (s) => {
    s.noise(0, 1.7, 0.9, { type: 'band', f: 620, to: 2500, q: 0.8, shape: hump(0.5) }).noise(0, 1.4, 0.3, { type: 'high', f: 5200, shape: hump(0.5) }).tone(0, 0.6, 0.5, { f: 66, to: 38, attack: 0.03 });
    s.scatter(0.12, 1.9, 95, (at, k) => { const f = rand(2800, 9500); s.ring(at, [[f, 1, rand(0.008, 0.05)], [f * 1.47, 0.5, 0.02]], 0.34 * rand(0.2, 1) * (1 - 0.6 * k)).noise(at, 0.003, 0.3 * (1 - 0.6 * k), { type: 'high', f: 5000, attack: 0.0003 }); }, 1.3);
    return s.noise(0.2, 1.3, 0.5, { type: 'band', f: 1900, to: 3400, q: 1.4, rate: 130, shape: hump(0.6) });
  }),

  // ---------------- Victor ----------------
  question: son(0.26, 1.5, (s) => { [784, 988, 1175, 1568].forEach((f, i) => s.key(i * 0.1, f, 0.8, 0.9)); return breaker(s, 0, 0.3); }, { wet: 0.6, vary: 0 }),
  right: son(0.22, 1.2, (s) => s.key(0, 1047, 0.8, 0.7).key(0.11, 1568, 0.9, 1), { wet: 0.5, vary: 0 }),
  // Buzzer mécanique : une lame qui vibre à 100 Hz contre sa tôle
  wrong: son(0.52, 0.75, (s) => s.tone(0, 0.6, 0.6, { f: 100, warm: 2.6, shape: hold(0.02, 0.06) }).noise(0, 0.6, 0.6, { type: 'band', f: 1750, q: 3, rate: 5000, beat: [100, 0.95], shape: hold(0.02, 0.06) }).noise(0, 0.6, 0.35, { type: 'band', f: 3100, q: 4, beat: [100, 0.95], shape: hold(0.02, 0.06) }).drive(1.5), { wet: 0.6, vary: 0 }),
  // Le vieil écran lâche : la bobine cogne, l'électricité statique crépite, le sifflement s'éteint
  crt: son(1.3, 1.2, (s) => s.tone(0, 0.45, 1, { f: 96, to: 62, attack: 0.002, trill: [50, 0.03, 0.5] }).noise(0, 0.03, 0.8, { type: 'band', f: 1800, attack: 0.0006 }).tone(0, 0.4, 0.09, { f: 9000, to: 1500 })
    .noise(0.02, 1.1, 0.24, { type: 'high', f: 2600, rate: 900, attack: 0.01 }).noise(0.02, 0.6, 0.2, { type: 'high', f: 4200, attack: 0.02 }), { wet: 0.2, vary: 0 }),
  // L'écharpe se déroule d'un coup et bat dans l'air
  scarf: son(0.42, 0.42, (s) => s.noise(0, 0.3, 1, { type: 'band', f: 260, to: 1000, q: 1.1, shape: hump(0.7) }).noise(0.04, 0.34, 0.8, { f: 850, beat: [23, 0.95], shape: hump(0.6) }), { n: 2 }),
  scarfHit: son(1.2, 0.45, (s) => { for (const [at, k] of [[0, 1], [0.085, 0.75], [0.16, 0.5]]) cloth(s.noise(at, 0.07, k, { f: 800, to: 260, attack: 0.002 }).noise(at + 0.02, 0.09, 0.3 * k, { type: 'band', f: 500, to: 900, shape: hump() }), at, 0.6 * k); return thud(s, 0, 0.6, 120); }, { n: 2 }),

  // ---------------- Gilles ----------------
  // Il frappe le sol, tout gronde, les meubles et les vitres s'entrechoquent
  tremor: son(1.8, 5, (s) => rumble(thud(s, 0, 1.6, 74).noise(0, 0.3, 1, { f: 300, to: 80 }), 5, 1, 260), { vary: 0.02 }),
  selfTremor: son(0.8, 5, (s) => rumble(s, 5, 0.6, 150), { vary: 0.02 }),

  // ---------------- Happenings ----------------
  // On frappe à la porte : une phalange sur du bois creux
  knock: son(1.15, 0.4, (s) => s.strike(0, 'wood', 1, { size: 1.35, soft: 0.2 }).tone(0, 0.11, 0.55, { f: 168, to: 112, attack: 0.001 }).noise(0, 0.05, 0.3, { f: 520, to: 200 }), { n: 3, vary: 0.05 }),
  // La porte claque : le battant, le mur qui sonne, la serrure
  doorSlam: son(1.5, 1.3, (s) => {
    s.noise(0, 0.16, 0.35, { type: 'band', f: 340, to: 900, q: 0.8, shape: hump(1.6) });
    s.tone(0.02, 0.32, 1, { f: 92, to: 44, attack: 0.002 }).noise(0.02, 0.2, 0.9, { f: 900, to: 160, attack: 0.001 }).strike(0.02, 'wood', 0.8, { size: 2.1 }).strike(0.035, 'plaster', 0.5, { size: 1.6 });
    return latch(s, 0.05, 0.5).scatter(0.08, 0.4, 7, (at, k) => s.strike(at, 'metal', 0.05 * (1 - k), { size: 0.5 }), 1.5);
  }),
  // La poignée, puis les gonds
  doorOpen: son(0.62, 1, (s) => latch(latch(s, 0, 0.8), 0.09, 0.5).noise(0.12, 0.5, 0.35, { type: 'band', f: 240, to: 380, q: 1, shape: hump(0.8) })
    .tone(0.2, 0.55, 0.2, { f: 560, to: 830, warm: 1.4, trill: [38, 0.03, 0.85], shape: hump(0.8) }).noise(0.2, 0.55, 0.5, { type: 'band', f: 1300, to: 1900, q: 7, rate: 95, shape: hump(0.8) })),
  doorClose: son(0.95, 0.7, (s) => latch(s.tone(0, 0.18, 0.8, { f: 105, to: 60, attack: 0.002 }).noise(0, 0.11, 0.6, { f: 620, to: 180 }).strike(0, 'wood', 0.45, { size: 1.8 }), 0.03, 0.6), { n: 2 }),
  // Talon de Mme Roux sur le carrelage
  heel: son(0.42, 0.14, (s) => s.strike(0, 'tile', 0.8, { size: 0.75, soft: 0.05 }).strike(0.001, 'wood', 0.4, { size: 0.5 }).tone(0, 0.03, 0.4, { f: 170, to: 100 }).noise(0.045, 0.03, 0.12, { type: 'band', f: 1400 }), { n: 4, vary: 0.08 }),
  // Le scotch : on le déroule (il crisse et saute), on le coupe, puis on le plaque
  tapePull: son(0.5, 0.42, (s) => s.noise(0, 0.32, 1, { type: 'high', f: 1900, to: 3100, rate: 2600, beat: [61, 0.65], shape: hold(0.06, 0.05) }).noise(0, 0.32, 0.45, { type: 'band', f: 900, to: 1500, q: 1.4, rate: 900, shape: hold(0.06, 0.05) }).noise(0.33, 0.03, 0.9, { type: 'high', f: 2600, attack: 0.0004 }), { wet: 0.4, n: 2 }),
  tapeStick: son(0.8, 0.28, (s) => cloth(thud(s, 0, 0.8, 170), 0, 0.6).noise(0.05, 0.16, 0.35, { type: 'band', f: 2300, to: 1500, q: 0.8, rate: 2600, shape: hump(0.6) })),
  // « Mmmh ! Mmh mmh ! » : bouche fermée, il ne reste que le nez
  mumble: son(0.75, 1.5, (s) => {
    let at = 0.02;
    for (const [dur, f, to] of pick([[[0.34, 235, 330], [0.14, 260, 240], [0.4, 300, 205]], [[0.13, 250, 270], [0.13, 285, 270], [0.52, 340, 210]], [[0.5, 215, 350], [0.16, 300, 250], [0.2, 270, 215]]])) {
      s.vowel(at, dur, 1, { f, to, mouth: [270, 1050, 2200], shape: hold(0.12, 0.25) });
      at += dur + rand(0.04, 0.09);
    }
    return s.filter('low', 620, 0.8);
  }, { n: 3, vary: 0.03 }),
  // Syllabes : la voix de Mme Roux quand le navigateur n'a pas de voix française (happenings/speech.js)
  voiceA: syllable([[760, 1450, 2590], [650, 1000, 2700]]),
  voiceE: syllable([[420, 2350, 3100], [310, 2650, 3380], [560, 1950, 2800]]),
  voiceO: syllable([[480, 900, 2700], [320, 780, 2700], [430, 1560, 2700]]),
  // Victor : ses baskets, ses sauts (sur le tabouret, puis par terre)
  sneaker: son(0.36, 0.11, (s) => s.noise(0, 0.03, 1, { f: 1100, to: 380, attack: 0.001 }).tone(0, 0.04, 0.5, { f: 120, to: 70 }).noise(0.02, 0.03, 0.12, { type: 'band', f: 2600, q: 3 }), { n: 4, vary: 0.1 }),
  land: son(0.95, 0.4, (s) => cloth(thud(s, 0, 1, 88), 0.01, 0.4).noise(0.05, 0.12, 0.25, { type: 'band', f: 900, to: 500, shape: hump(0.6) }), { n: 2, vary: 0.06 }),
  landStool: son(0.95, 0.6, (s) => { thud(s, 0, 0.7, 105).strike(0, 'wood', 0.9, { size: 1.3 }); for (const [at, k] of [[0.06, 0.5], [0.13, 0.35], [0.24, 0.2]]) s.strike(at, 'metal', 0.3 * k, { size: 0.5 }).strike(at, 'tile', 0.4 * k, { size: 0.8 }); return s; }),
  // Le vantail de la fenêtre roule dans son rail et cogne au bout
  slide: son(0.6, 1.5, (s) => s.noise(0, 1.15, 0.8, { type: 'band', f: 520, to: 300, q: 1.2, beat: [27, 0.5], shape: hump(0.45) }).noise(0, 1.1, 0.3, { type: 'high', f: 2600, rate: 500, shape: hump(0.45) })
    .scatter(0.05, 0.9, 9, (at, k) => s.strike(at, 'metal', 0.1 * (1 - k), { size: 0.7 })).strike(1.16, 'metal', 0.5, { size: 1.1 }).strike(1.17, 'glass', 0.25, { size: 1.6 })),
  // Son téléphone : posé sur le rebord ; le compte à rebours ; le morceau
  phoneSet: son(0.6, 0.2, (s) => s.strike(0, 'laminate', 0.7, { size: 0.5 }).strike(0.02, 'glass', 0.45, { size: 0.9 }).strike(0.09, 'laminate', 0.2, { size: 0.4 })),
  beep: son(0.2, 0.2, (s) => s.tone(0, 0.13, 1, { f: 1180, warm: 0.2, shape: hold(0.04, 0.2) }), { wet: 0.7, vary: 0 }),
  tiktok: son(0.95, BEATS * BEAT, tiktok, { wet: 0.5, vary: 0 }),

  // ---------------- Menus et manches ----------------
  // Le fil sous la souris se tend, un petit arc saute, un relais claque
  wire: menu(0.099, 0.15, (s) => s.noise(0, 0.02, 0.8, { type: 'band', f: 5200, q: 3, attack: 0.001 }).tone(0, 0.13, 0.8, { f: 100, warm: 0.8, attack: 0.02 })),
  spark: menu(0.18, 0.12, (s) => s.scatter(0, 0.06, 4, (at) => s.noise(at, rand(0.008, 0.025), rand(0.4, 1), { type: 'high', f: rand(2800, 6500), attack: 0.0005 })), { n: 4, vary: 0.1 }),
  relay: menu(0.35, 0.25, (s) => breaker(s, 0, 1).noise(0.02, 0.17, 0.25, { type: 'high', f: 3200, rate: 900 }), { n: 2, vary: 0.05 }),
  tick: menu(0.29, 0.2, (s) => breaker(s, 0, 0.7).tone(0, 0.07, 0.4, { f: 1000, attack: 0.002 })),
  // La manche démarre : le disjoncteur s'enclenche, les tubes s'allument en tintant
  go: menu(0.3, 1.5, (s) => {
    breaker(s, 0, 1).tone(0, 0.2, 0.8, { f: 88, to: 50 });
    for (const [at, k] of [[0.16, 0.5], [0.25, 0.35], [0.4, 0.7]]) s.ring(at, [[2350, 1, 0.07], [3900, 0.6, 0.05], [6100, 0.3, 0.03]], 0.35 * k).noise(at, 0.05, 0.2 * k, { type: 'band', f: 1500, beat: [100, 0.8] });
    return s.key(0.18, 660, 0.4, 0.5).key(0.3, 880, 0.45, 0.5).key(0.42, 1320, 0.6, 1).tone(0.4, 0.9, 0.12, { f: 100, warm: 1.2, shape: hold(0.1, 0.7) });
  }),
  victory: menu(0.32, 2, (s) => { [523, 659, 784, 1047].forEach((f, i) => s.key(i * 0.13, f, 0.8, 1.2)); return s.key(0.52, 1318, 0.4, 1.4).key(0.52, 523, 0.4, 1.4); }),
  // Défaite : le courant tombe
  defeat: menu(0.38, 2, (s) => { [392, 330, 262].forEach((f, i) => s.key(i * 0.23, f, 0.8, 1.1)); return breaker(s, 0.7, 0.4).tone(0.7, 1.1, 0.4, { f: 100, to: 28, warm: 1.2, shape: hold(0.03, 0.8) }); }),
};

// Un disjoncteur, ou un relais : deux contacts qui se ferment presque ensemble
function breaker(s, at, vol) {
  for (const [d, k] of [[0, 0.7], [0.009, 1]]) s.ring(at + d, [[640, 0.5, 0.03], [1150, 0.7, 0.022], [2300, 0.9, 0.016], [3900, 0.6, 0.011]], 0.5 * vol * k).noise(at + d, 0.007, 0.8 * vol * k, { type: 'band', f: 2600, attack: 0.0004 });
  return s;
}

// Le pêne d'une serrure : deux petits chocs de métal
function latch(s, at, vol) {
  return s.strike(at, 'steel', 0.35 * vol, { size: 1.6, soft: 0.05 }).strike(at + 0.035, 'metal', 0.4 * vol, { size: 0.55, soft: 0.05 }).noise(at, 0.02, 0.3 * vol, { type: 'band', f: 2100, attack: 0.0006 });
}

// Une syllabe dite d'une voix pressée ; mouths : formes de bouche possibles (voir Track.vowel)
function syllable(mouths) {
  return son(0.5, 0.2, (s) => {
    const f = rand(205, 265);
    s.noise(0, rand(0.012, 0.03), rand(0.05, 0.3), { type: 'band', f: rand(1800, 5200), attack: 0.002 }); // la consonne
    return s.vowel(0.012, rand(0.13, 0.17), 1, { f, to: f * rand(0.86, 1.08), mouth: pick(mouths), shape: hold(0.12, 0.45) });
  }, { n: 5, vary: 0.03 });
}

// La salle qui tremble pendant `seconds` : grondement sourd par vagues, objets qui s'entrechoquent
function rumble(s, seconds, force, rattles) {
  const waves = (t) => 0.62 + 0.38 * Math.sin(t * 7.1) * Math.sin(t * 2.3 + 1);
  s.noise(0, seconds, 1.1 * force, { f: 74, q: 1.2, shape: (k) => Math.min(1, k * 60) * waves(k * seconds) }).noise(0, seconds, 0.75 * force, { f: 260, shape: (k) => Math.min(1, k * 40) * waves(k * seconds) });
  s.noise(0, seconds, 0.3 * force, { type: 'band', f: 420, q: 0.6, beat: [11, 0.6], shape: (k) => Math.min(1, k * 40) * waves(k * seconds) });
  s.tone(0, seconds, 0.3 * force, { f: 31, warm: 0.8, trill: [6.3, 0.05, 0.6], shape: (k) => Math.min(1, k * 40) });
  return s.scatter(0.05, seconds - 0.1, rattles, (at) => s.strike(at, pick(['metal', 'glass', 'wood', 'laminate', 'metal', 'can']), 0.3 * rand(0.1, 1) ** 1.5 * waves(at) * force, { size: rand(0.35, 1.1) }));
}

// Calcule un son : une ou plusieurs versions (tableaux de nombres entre -1 et 1)
export function build(name, i = 0) {
  const { seconds, make, loop } = SOUNDS[name];
  reseed([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 99991, 7) + i * 7919);
  return make(new Track(seconds, { loop })).finish();
}
