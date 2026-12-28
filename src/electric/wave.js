// Une jauge en forme de signal : le fil ondule sur la partie remplie, puis reste plat et éteint.
// Utilisée en jeu pour la vie et pour la charge de l'arme.

import { SIGNALS } from './scope.js';

const DARK = 'rgba(12, 9, 7, 0.55)';

export class Wave {
  // kind : forme du signal ; periods : périodes sur toute la longueur ; flip : se remplit de droite à gauche
  constructor(canvas, { kind = 'sine', periods = 9, speed = 1.1, flip = false } = {}) {
    Object.assign(this, { canvas, kind, periods, speed, flip });
    this.g = canvas.getContext('2d');
    this.value = this.shown = 1; // remplissage, de 0 à 1
    this.color = '#fff3e0';
    this.jolt = 0;               // secousse après un choc : 1 → 0
    this.phase = 0;
    this.resize();
  }

  resize() {
    const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
    this.w = this.canvas.clientWidth; this.h = this.canvas.clientHeight; this.ratio = ratio;
    this.canvas.width = Math.round(this.w * ratio);
    this.canvas.height = Math.round(this.h * ratio);
  }

  update(dt) {
    if (this.canvas.clientWidth !== this.w) this.resize();
    if (!this.w) return;
    this.shown += (this.value - this.shown) * (1 - Math.exp(-14 * dt));
    this.jolt = Math.max(0, this.jolt - dt * 2.4);
    this.phase += dt * this.speed * (1 + this.jolt * 3);
    const { g, w, h, ratio } = this, unit = h / 46, mid = h / 2, end = this.shown * w, signal = SIGNALS[this.kind];
    g.setTransform(this.flip ? -ratio : ratio, 0, 0, ratio, this.flip ? w * ratio : 0, 0);
    g.clearRect(0, 0, w, h);
    g.lineJoin = g.lineCap = 'round';
    // Partie vide : un fil plat
    if (end < w - 1) {
      for (const [width, color] of [[3.5, DARK], [1, 'rgba(244, 237, 226, 0.45)']]) {
        g.beginPath(); g.moveTo(end, mid); g.lineTo(w, mid);
        g.lineWidth = width; g.strokeStyle = color; g.stroke();
      }
    }
    if (end < 1) return;
    g.beginPath();
    for (let x = 0; x <= end; x += 1.5) {
      const edge = Math.min(1, x / (14 * unit), (end - x) / (14 * unit));
      const noise = this.jolt * (Math.random() - 0.5) * 0.9;
      g.lineTo(x, mid - (signal(this.phase + (x / w) * this.periods, {}) + noise) * edge * h * 0.31);
    }
    for (const [width, color, alpha] of [[5 * unit, DARK, 1], [7 * unit, this.color, 0.16], [1.9 * unit, this.color, 1]]) {
      g.globalAlpha = alpha; g.lineWidth = width; g.strokeStyle = color; g.stroke();
    }
    g.globalAlpha = 1;
  }
}
