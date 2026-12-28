// Les oscilloscopes de la salle : la voie 1 montre le signal du bouton survolé, la voie 2 le même signal
// après un filtre RC (calculé pour de vrai). La souris est la sonde : elle règle la fréquence et l'amplitude.

const TAU = Math.PI * 2;
const frac = (x) => x - Math.floor(x);

// Chaque signal : une valeur entre -1 et 1 selon la phase p (1 = une période). `o` : réglages du signal.
export const SIGNALS = {
  sine: (p) => Math.sin(TAU * p),
  square: (p) => Math.tanh(9 * Math.sin(TAU * p)) * (1 + 0.16 * Math.exp(-14 * frac(2 * p)) * Math.cos(60 * frac(2 * p))),
  triangle: (p) => 1 - 4 * Math.abs(frac(p + 0.25) - 0.5),
  saw: (p) => 2 * frac(p) - 1,
  pwm: (p, o) => (frac(p) < (o.duty ?? 0.5) ? 0.8 : -0.8),
  rectified: (p) => 1.6 * Math.abs(Math.sin(Math.PI * p)) - 0.8,
  damped: (p) => Math.exp(-3.2 * frac(p / 4)) * Math.sin(TAU * p),
  am: (p) => (0.55 + 0.45 * Math.sin(TAU * p / 8)) * Math.sin(TAU * p),
  // Charge puis décharge d'un condensateur
  charge: (p) => { const f = frac(p); return f < 0.5 ? 1.7 * (1 - Math.exp(-9 * f)) - 0.85 : 1.7 * Math.exp(-9 * (f - 0.5)) - 0.85; },
  flat: () => 0,
  // Trame série : le texte envoyé bit par bit (bit de départ, 8 bits, bit d'arrêt)
  serial: (p, o) => {
    const bits = o.bits ?? '1';
    return bits[Math.floor(frac(p / 4) * bits.length)] === '1' ? 0.8 : -0.8;
  },
};

export const serialBits = (text) => (text ? [...text].map((c) => `0${[...c.charCodeAt(0).toString(2).padStart(8, '0').slice(-8)].reverse().join('')}1`).join('') + '1111' : '1');

export class Scope {
  // options : couleurs des voies, graticule (carreaux) ; split : une voie en haut, l'autre en bas
  constructor(canvas, { ch1 = '#ffd98a', ch2 = '#7db8ff', columns = 12, rows = 8, grid = true, split = false } = {}) {
    Object.assign(this, { canvas, ch1, ch2, columns, rows, grid, split });
    this.g = canvas.getContext('2d');
    this.kind = this.previous = 'sine';
    this.options = {};
    this.mix = 1;         // fondu entre le signal d'avant et le nouveau
    this.periods = 3;     // périodes visibles
    this.amplitude = 0.62;
    this.target = { periods: 3, amplitude: 0.62 };
    this.phase = 0;
    this.noise = 0.006;
    this.glitch = 0;      // parasites (clic sur un bouton) : 1 → 0
    this.cutoff = 6;      // coupure du filtre, en périodes par écran
    this.resize();
  }

  resize(pixelRatio = Math.min(globalThis.devicePixelRatio || 1, 2)) {
    const w = this.canvas.clientWidth || this.canvas.width, h = this.canvas.clientHeight || this.canvas.height;
    this.w = w; this.h = h; this.ratio = pixelRatio;
    this.canvas.width = Math.round(w * pixelRatio);
    this.canvas.height = Math.round(h * pixelRatio);
  }

  show(kind, options = {}) {
    this.options = options;
    if (kind === this.kind) return;
    this.previous = this.kind;
    this.kind = SIGNALS[kind] ? kind : 'sine';
    this.mix = 0;
  }

  // x, y entre 0 et 1 : position de la sonde
  probe(x, y) {
    this.target.periods = 1.5 + 7.5 * Math.max(0, Math.min(1, x));
    this.target.amplitude = 0.9 - 0.62 * Math.max(0, Math.min(1, y));
  }

  // Ce qu'affiche la voie 2 : gain (dB) et déphasage (degrés) du filtre RC
  get measures() {
    const r = this.periods / this.cutoff;
    return {
      frequency: Math.round(this.periods * 50), volts: this.amplitude * 10,
      gain: -10 * Math.log10(1 + r * r), shift: (-Math.atan(r) * 180) / Math.PI,
    };
  }

  update(dt, still = false) {
    const k = still ? 1 : 1 - Math.exp(-7 * dt);
    this.periods += (this.target.periods - this.periods) * k;
    this.amplitude += (this.target.amplitude - this.amplitude) * k;
    this.mix = still ? 1 : Math.min(1, this.mix + dt * 5);
    this.glitch = Math.max(0, this.glitch - dt * 2.6);
    if (!still) this.phase += dt * 0.55;
    this.draw(still);
  }

  value(p) {
    const a = SIGNALS[this.kind](p, this.options);
    return this.mix >= 1 ? a : a * this.mix + SIGNALS[this.previous](p, this.options) * (1 - this.mix);
  }

  draw(still) {
    const { g, w, h, ratio } = this;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    if (this.grid) this.drawGrid();
    const n = Math.max(120, Math.min(900, Math.round(w))), size = h * (this.split ? 0.27 : 0.46);
    const mid = this.split ? h * 0.3 : h / 2, low = this.split ? h * 0.72 : mid;
    const one = new Float32Array(n + 1), two = new Float32Array(n + 1);
    const step = this.periods / n, a = 1 - Math.exp(-TAU * (this.cutoff / this.periods) * step);
    let y = this.value(this.phase - this.periods);
    for (let i = -n; i <= n; i++) { // un écran d'avance, pour que le filtre soit établi
      const v = this.value(this.phase + i * step);
      y += (v - y) * a;
      if (i < 0) continue;
      const hiss = still ? 0 : (Math.random() - 0.5) * (this.noise + this.glitch * 0.5 * Math.random());
      one[i] = v * this.amplitude + hiss;
      two[i] = y * this.amplitude + hiss * 0.4;
    }
    if (this.ch2) this.line(two, this.ch2, low, size, 0.85);
    this.line(one, this.ch1, mid, size, 1);
  }

  drawGrid() {
    const { g, w, h, columns, rows } = this;
    g.lineWidth = 1;
    for (let i = 1; i < columns; i++) {
      const x = Math.round((i * w) / columns) + 0.5;
      g.strokeStyle = i === columns / 2 ? 'rgba(190, 205, 230, 0.34)' : 'rgba(190, 205, 230, 0.13)';
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
    for (let i = 1; i < rows; i++) {
      const y = Math.round((i * h) / rows) + 0.5;
      g.strokeStyle = i === rows / 2 ? 'rgba(190, 205, 230, 0.34)' : 'rgba(190, 205, 230, 0.13)';
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    }
    g.fillStyle = 'rgba(190, 205, 230, 0.4)';
    for (let i = 0; i <= columns * 5; i++) g.fillRect((i * w) / (columns * 5) - 0.5, h / 2 - 3, 1, 6);
    for (let i = 0; i <= rows * 5; i++) g.fillRect(w / 2 - 3, (i * h) / (rows * 5) - 0.5, 6, 1);
  }

  // Trait lumineux : un halo large, puis un trait net (plus fin sur un petit écran)
  line(values, color, mid, size, alpha) {
    const { g, w, h } = this, n = values.length - 1, thick = Math.min(1, 0.35 + h / 320);
    g.beginPath();
    for (let i = 0; i <= n; i++) g.lineTo((i * w) / n, mid - values[i] * size);
    g.lineJoin = 'round';
    g.strokeStyle = color;
    for (const [width, a] of [[9, 0.09], [4.5, 0.22], [1.9, 1]]) {
      g.globalAlpha = a * alpha;
      g.lineWidth = width * thick;
      g.stroke();
    }
    g.globalAlpha = 1;
  }
}
