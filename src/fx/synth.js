// Fabrique de sons : souffles, chocs, objets qui résonnent, bulles, grésillements, écho d'une salle.
//
// Rien à télécharger : chaque son est calculé une fois, échantillon par échantillon, dans un tableau de nombres,
// puis rejoué autant de fois qu'il faut (voir audio.js). La liste des sons est dans sounds.js.

export const RATE = 44100; // échantillons par seconde

// Hasard reproductible : un son est toujours fabriqué de la même façon
let seed = 1;
export const reseed = (n) => { seed = 1 + (n % 2147483646); };
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
export const rand = (a, b) => a + rnd() * (b - a);
export const pick = (list) => list[Math.floor(rnd() * list.length)];

// Formes de volume (k de 0 à 1) : une bosse, pour un souffle qui passe ; skew < 1 : il arrive plus tôt
export const hump = (skew = 1) => (k) => Math.sin(Math.PI * k ** skew) ** 2;
export const hold = (rise, fall) => (k) => Math.min(1, k / rise) * Math.min(1, (1 - k) / fall);

const TAU = Math.PI * 2;
const slide = (a, b, k) => (a === b ? a : a * (b / a) ** k);

export class Track {
  // loop : son qui tourne en boucle. Ce qui dépasse de la fin revient au début : aucun raccord audible
  constructor(seconds, { loop = false } = {}) {
    this.data = new Float32Array(Math.round(seconds * RATE));
    this.loop = loop;
  }

  get seconds() { return this.data.length / RATE; }

  // Ajoute fn(i, t) pendant `dur` secondes à partir de `at`
  add(at, dur, fn) {
    const { data, loop } = this, start = Math.round(at * RATE), n = Math.round(dur * RATE);
    for (let i = 0; i < n; i++) {
      let j = start + i;
      if (loop) j %= data.length; else if (j >= data.length) return this;
      if (j >= 0) data[j] += fn(i, i / RATE);
    }
    return this;
  }

  // Souffle : du bruit filtré, qui meurt en `dur` secondes (ou suit `shape`).
  // type : low, band ou high · f → to : hauteur du filtre, qui glisse · q : plus c'est grand, plus il siffle
  // rate : au lieu d'un souffle lisse, des grains au hasard (nombre par seconde) : craquements, crépitement
  // beat : [battements par seconde, profondeur] : le volume bat (tissu qui claque, ronflement du secteur)
  noise(at, dur, vol, { type = 'low', f = 1000, to = f, q = 0.7, attack = 0.002, shape = null, rate = 0, beat = null } = {}) {
    let low = 0, band = 0, a1, a2, a3;
    const k = 1 / q, chance = rate / RATE, grain = rate ? Math.min(12, 1 / Math.sqrt(chance)) : 1;
    return this.add(at, dur, (i, t) => {
      if (i % 32 === 0) {
        const g = Math.tan(Math.PI * Math.min(0.45, slide(f, to, t / dur) / RATE));
        a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
      }
      const x = !rate ? rnd() * 2 - 1 : rnd() < chance ? grain * rnd() ** 2 * (rnd() < 0.5 ? -1 : 1) : 0;
      const v3 = x - low, v1 = a1 * band + a2 * v3, v2 = low + a2 * band + a3 * v3;
      band = 2 * v1 - band; low = 2 * v2 - low;
      const y = type === 'low' ? v2 : type === 'band' ? v1 * k : x - k * v1 - v2;
      const e = shape ? shape(t / dur) : Math.min(1, t / attack) * Math.exp((-6.9 * Math.max(0, t - attack)) / dur);
      return y * vol * e * (beat ? 1 - beat[1] * (0.5 + 0.5 * Math.cos(TAU * beat[0] * t)) : 1);
    });
  }

  // Objet frappé : il résonne à plusieurs hauteurs à la fois. modes : [[hauteur (Hz), force, durée (s)]…]
  // soft : durée du contact (ms) ; un choc mou n'éveille pas les aigus
  ring(at, modes, vol, { soft = 0, tune = 1 } = {}) {
    for (const [f0, force, last] of modes) {
      const f = f0 * tune;
      if (f > RATE * 0.45) continue;
      const amp = vol * force * Math.exp(-((f * soft * 0.0009) ** 2)), r = Math.exp(-6.9 / (last * RATE)), w = (TAU * f) / RATE;
      const a = 2 * r * Math.cos(w), b = -r * r;
      let y1 = 0, y2 = -amp * Math.sin(w) / r; // y1 = y[n-1], y2 = y[n-2] : part de zéro, sans claquement parasite
      this.add(at, last * 1.4, () => { const y = a * y1 + b * y2; y2 = y1; y1 = y; return y; });
    }
    return this;
  }

  // Note qui glisse de f à to en s'éteignant. warm : un peu d'harmoniques
  tone(at, dur, vol, { f = 440, to = f, attack = 0.003, shape = null, warm = 0, trill = null } = {}) {
    let phase = 0;
    return this.add(at, dur, (i, t) => {
      let now = slide(f, to, Math.min(1, t / dur)), v = shape ? shape(t / dur) : Math.min(1, t / attack) * Math.exp((-6.9 * Math.max(0, t - attack)) / dur);
      if (trill) { const s = Math.sin(TAU * trill[0] * t); now *= 1 + trill[1] * s; v *= 1 - trill[2] * (0.5 + 0.5 * s); }
      phase += (TAU * now) / RATE;
      return vol * v * (Math.sin(phase) + (warm ? warm * (Math.sin(2 * phase) * 0.6 + Math.sin(3 * phase) * 0.35 + Math.sin(5 * phase) * 0.12) : 0));
    });
  }

  // Note de piano électrique (menus, manches)
  key(at, f, vol, dur = 0.9) {
    return this.add(at, dur, (i, t) => {
      const body = Math.sin(TAU * f * t + 1.1 * Math.exp(-t * 9) * Math.sin(TAU * f * t));
      const tine = 0.16 * Math.exp(-t * 26) * Math.sin(TAU * f * 7.02 * t);
      return vol * Math.min(1, t / 0.002) * Math.exp((-5.5 * t) / dur) * (body + tine) * Math.min(1, (dur - t) * 40);
    });
  }

  // Voyelle : la voix (une note riche, qui tremble un peu) résonne dans la bouche à trois hauteurs (mouth, en Hz)
  vowel(at, dur, vol, { f = 215, to = f, mouth = [760, 1450, 2590], shape = hold(0.15, 0.4) } = {}) {
    const many = Math.floor(4500 / Math.max(f, to)), gains = new Float32Array(many + 1);
    let phase = 0, note = f;
    return this.add(at, dur, (i, t) => {
      if (i % 64 === 0) {
        note = slide(f, to, t / dur) * (1 + 0.012 * Math.sin(TAU * 5.6 * t));
        for (let h = 1; h <= many; h++) gains[h] = mouth.reduce((sum, m, k) => sum + [1, 0.6, 0.3][k] / (1 + ((note * h - m) / [90, 130, 220][k]) ** 2), 0.02) / h ** 0.6;
      }
      phase += (TAU * note) / RATE;
      let y = 0;
      for (let h = 1; h <= many; h++) y += gains[h] * Math.sin(h * phase);
      return vol * shape(t / dur) * y;
    });
  }

  // Onde de pression très brève : détonation, claquement de fouet
  pulse(at, width, vol) {
    return this.add(at, width * 3, (i, t) => { const k = t / width; return k < 1 ? vol * (1 - 2 * k) : -vol * Math.exp((1 - k) * 4); });
  }

  // Bulle qui éclate dans un liquide : une goutte de son qui monte
  bubble(at, f, vol) {
    let phase = 0;
    const dur = 26 / f;
    return this.add(at, dur, (i, t) => { phase += (TAU * f * (1 + 0.5 * (t / dur))) / RATE; return vol * Math.min(1, t * 900) * Math.exp((-6 * t) / dur) * Math.sin(phase); });
  }

  // Suite d'événements au hasard : fn(moment, avancée de 0 à 1). lean > 1 : surtout au début
  scatter(at, dur, count, fn, lean = 1) {
    for (let i = 0; i < count; i++) { const k = rnd() ** lean; fn(at + k * dur, k); }
    return this;
  }

  // Tout le son passe dans un filtre
  filter(type, f, q = 0.7) {
    let low = 0, band = 0;
    const g = Math.tan((Math.PI * f) / RATE), k = 1 / q, a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2, { data } = this;
    for (let i = 0; i < data.length; i++) {
      const x = data[i], v3 = x - low, v1 = a1 * band + a2 * v3, v2 = low + a2 * band + a3 * v3;
      band = 2 * v1 - band; low = 2 * v2 - low;
      data[i] = type === 'low' ? v2 : type === 'band' ? v1 * k : x - k * v1 - v2;
    }
    return this;
  }

  // Saturation douce : une explosion trop forte pour l'oreille
  drive(k) {
    const { data } = this, top = this.peak() || 1;
    for (let i = 0; i < data.length; i++) data[i] = Math.tanh((data[i] / top) * k);
    return this;
  }

  peak() { let m = 0; for (const v of this.data) m = Math.max(m, Math.abs(v)); return m; }

  // Mis au même niveau que les autres (sommet à 1) ; la fin s'éteint sans claquer
  finish() {
    const { data } = this, top = this.peak() || 1, n = this.loop ? 0 : Math.min(data.length, 260);
    for (let i = 0; i < data.length; i++) data[i] /= top;
    for (let i = 0; i < n; i++) data[data.length - 1 - i] *= i / n;
    return data;
  }
}

// ---------- Matières frappées ----------
// Hauteurs où elles résonnent, le petit bruit sec du contact et le bruit sourd du panneau (hauteur, durée, force)
const M = {
  plaster: { modes: [[128, 1, 0.11], [212, 0.7, 0.09], [365, 0.45, 0.06], [640, 0.25, 0.04], [1120, 0.12, 0.025]], tick: [2400, 0.022, 0.8], body: [520, 0.09, 0.7] },
  wood: { modes: [[185, 0.7, 0.13], [331, 1, 0.1], [544, 0.8, 0.08], [865, 0.5, 0.055], [1270, 0.35, 0.04], [1930, 0.2, 0.028], [2800, 0.1, 0.02]], tick: [3000, 0.009, 0.6], body: [620, 0.11, 0.4] },
  laminate: { modes: [[162, 0.5, 0.12], [298, 0.8, 0.1], [438, 1, 0.085], [760, 0.8, 0.06], [1210, 0.6, 0.045], [1890, 0.45, 0.032], [2950, 0.3, 0.022], [4300, 0.15, 0.015]], tick: [4200, 0.007, 0.7], body: [780, 0.1, 0.4] },
  metal: { modes: [[143, 0.35, 0.35], [318, 0.6, 0.42], [517, 0.9, 0.46], [842, 0.8, 0.4], [1290, 0.75, 0.34], [1987, 0.6, 0.27], [2810, 0.5, 0.21], [4120, 0.35, 0.16], [5930, 0.22, 0.11], [8040, 0.12, 0.08]], tick: [5000, 0.006, 0.8], body: [1500, 0.12, 0.25] },
  glass: { modes: [[410, 0.35, 0.08], [1180, 0.8, 0.12], [1960, 1, 0.11], [2890, 0.7, 0.09], [4230, 0.5, 0.07], [5870, 0.35, 0.055], [7900, 0.2, 0.04]], tick: [6000, 0.005, 0.7], body: [2200, 0.05, 0.2] },
  tile: { modes: [[96, 0.7, 0.08], [165, 0.4, 0.06], [1620, 0.5, 0.032], [2740, 0.75, 0.028], [3980, 0.7, 0.024], [5630, 0.5, 0.019], [7820, 0.3, 0.014]], tick: [5200, 0.008, 1], body: [1900, 0.035, 0.45] },
  can: { modes: [[410, 0.4, 0.07], [620, 0.6, 0.08], [1130, 1, 0.1], [1870, 0.8, 0.09], [2760, 0.6, 0.07], [3890, 0.4, 0.05], [5200, 0.25, 0.04]], tick: [4500, 0.006, 0.7], body: [1500, 0.06, 0.3] },
  steel: { modes: [[2140, 0.7, 0.16], [3480, 1, 0.14], [5230, 0.8, 0.11], [7710, 0.5, 0.08], [9900, 0.35, 0.06]], tick: [6500, 0.004, 0.6], body: [5000, 0.03, 0.15] },
};

// Un choc sur une matière. size : 1 = normal, plus grand = plus grave et plus long
Track.prototype.strike = function strike(at, kind, vol, { size = 1, soft = 0.1 } = {}) {
  const { modes, tick: [f, dur, force], body: [low, last, dull] } = M[kind], tune = rand(0.94, 1.06) / size;
  // Un vrai panneau a bien plus de résonances que la liste : chacune a une voisine, un peu à côté
  const near = modes.flatMap(([a, b, c]) => [[a * rand(0.98, 1.02), b * rand(0.7, 1.2), c * size], [a * rand(1.08, 1.24), b * rand(0.2, 0.6), c * size * 0.8]]);
  this.ring(at, near, vol * 0.42, { soft, tune }).noise(at, last * size, vol * dull, { type: 'band', f: low / size, q: 0.45, attack: 0.0006 });
  return this.noise(at, dur * size, vol * force, { type: 'band', f: f / size, q: 0.6, attack: 0.0004 });
};

// Du verre qui casse : le choc, puis les morceaux qui retombent et rebondissent
Track.prototype.shatter = function shatter(at, vol, { pieces = 34, span = 0.7, size = 1 } = {}) {
  this.noise(at, 0.05 * size, vol, { type: 'high', f: 2600 / size, attack: 0.0003 });
  this.noise(at, 0.16 * size, vol * 0.5, { type: 'band', f: 5200 / size, to: 3400 / size, q: 0.5, attack: 0.001 });
  this.ring(at, [[690, 0.5, 0.05], [1410, 0.8, 0.07], [2630, 0.7, 0.06]], vol * 0.5, { tune: 1 / size });
  return this.scatter(at + 0.006, span, pieces, (t, k) => {
    const f = rand(2300, 8600) / size, last = rand(0.02, 0.12) * size, loud = vol * 0.5 * rnd() ** 1.4 * Math.exp(-k * 1.8);
    for (let i = 0, gap = rand(0.03, 0.09); i < 3 && loud * 0.4 ** i > 0.012; i++, t += gap * 0.55 ** i) {
      this.ring(t, [[f, 1, last], [f * 1.58, 0.6, last * 0.7], [f * 2.31, 0.35, last * 0.5]], loud * 0.4 ** i);
      this.noise(t, 0.004, loud * 0.5 * 0.4 ** i, { type: 'high', f: 5000 });
    }
  }, 2);
};

// ---------- Écho de la salle ----------
// seconds : temps que met l'écho à disparaître · size : distance moyenne aux murs (m). Renvoie [gauche, droite].
export function roomEcho(seconds, size) {
  const sides = [0, 1].map((side) => {
    reseed(77 + side);
    const s = new Track(seconds * 1.1);
    for (let i = 1; i <= 9; i++) { // premiers rebonds, bien séparés
      const at = (size * (0.7 + i * 0.55) * rand(0.85, 1.15)) / 343;
      s.noise(at, 0.004, 0.9 / i ** 0.8, { type: 'band', f: rand(1200, 2600), q: 0.4, attack: 0.0002 });
    }
    return s.noise(size / 343, seconds, 0.32, { type: 'low', f: 9000, to: 1100, attack: 0.012 }).noise(size / 343, seconds * 1.1, 0.2, { type: 'low', f: 420, attack: 0.02 }).data;
  });
  let energy = 0;
  for (const d of sides) for (const v of d) energy += v * v;
  const k = Math.sqrt(2 / energy); // énergie de 1 par oreille
  for (const d of sides) for (let i = 0; i < d.length; i++) d[i] *= k;
  return sides;
}
