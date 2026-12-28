// La régie des menus : elle met les boutons sous tension.
//
// Un élément avec data-signal="square" est branché : la ligne fine posée dessous (ou sous son enfant data-wire) est un fil. Quand la souris
// (ou le clavier) arrive dessus, son signal circule dans le fil, les oscilloscopes de la salle l'affichent,
// et de petits arcs sautent du fil vers la souris. Un clic décharge le fil et éclaire la pièce.

import { Arcs } from './arcs.js';
import { SIGNALS, serialBits } from './scope.js';
import { TITLE } from './title.js';

const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Stage {
  // root : les écrans ; canvas : les effets, par-dessus ; night : le décor (facultatif)
  // onSpark(kind) : pour jouer un son ('hover', 'arc', 'press') ; still : sans mouvement
  constructor({ root, canvas, night = null, onSpark = null, still = false }) {
    Object.assign(this, { root, canvas, night, onSpark, still });
    this.arcs = new Arcs(canvas);
    this.wires = new Map(); // élément → { heat, phase }
    this.hot = null;
    this.mouse = null;
    this.next = { arc: 0, title: 2.5 };
    this.idle = 'sine'; // signal affiché quand rien n'est survolé
    this.listeners = [
      ['pointermove', (e) => this.move(e)],
      ['pointerover', (e) => this.heat(e.target.closest?.('[data-signal]'))],
      ['pointerdown', (e) => this.press(e)],
      ['focusin', (e) => { if (e.target.matches?.(':focus-visible')) this.heat(e.target.closest('[data-signal]')); }],
      ['pointerleave', () => { this.mouse = null; this.heat(null); }],
    ];
    for (const [type, fn] of this.listeners) root.addEventListener(type, fn);
    this.resize();
  }

  dispose() {
    this.stop();
    for (const [type, fn] of this.listeners) this.root.removeEventListener(type, fn);
  }

  start() {
    if (this.frame) return;
    this.last = performance.now();
    const loop = (now) => {
      this.frame = requestAnimationFrame(loop);
      this.update(Math.min(0.05, (now - this.last) / 1000));
      this.last = now;
    };
    this.frame = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  // Plus de menu à l'écran : on efface tout, et plus rien ne tourne
  rest() {
    if (!this.frame) return;
    this.stop();
    this.heat(null);
    this.wires.clear();
    this.arcs.clear();
  }

  resize() {
    this.arcs.resize();
    const { offsetWidth: w, offsetHeight: h } = this.canvas;
    this.unit = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16; // pixels par unité d'écran
    this.arcs.unit = this.unit;
    this.origin = { x: (w - 1440 * this.unit) / 2, y: (h - 810 * this.unit) / 2 };
    for (const s of this.night?.scopes ?? []) s.resize();
  }

  // Position d'un élément dans le canevas des effets (même si la page qui le contient est agrandie)
  rectOf(el) {
    const a = this.canvas.getBoundingClientRect(), r = el.getBoundingClientRect(), k = this.canvas.offsetWidth / a.width || 1;
    const left = (r.left - a.left) * k, top = (r.top - a.top) * k, width = r.width * k, height = r.height * k;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }

  move(e) {
    const a = this.canvas.getBoundingClientRect(), k = this.canvas.offsetWidth / a.width || 1;
    this.mouse = { x: (e.clientX - a.left) * k, y: (e.clientY - a.top) * k };
    this.night?.probe((e.clientX - a.left) / a.width, (e.clientY - a.top) / a.height);
  }

  // Un élément branché passe sous tension (null : plus aucun)
  heat(el) {
    if (el?.disabled) el = null;
    if ((this.hot ?? null) === (el ?? null)) return;
    this.hot?.removeAttribute('data-hot');
    this.hot = el ?? null;
    if (el) {
      el.setAttribute('data-hot', '');
      if (!this.wires.has(el)) this.wires.set(el, { heat: 0, phase: 0 });
      this.next.arc = 0.12;
      this.onSpark?.('hover');
    }
    this.showSignal();
  }

  optionsOf(el) {
    const { duty, text } = el?.dataset ?? {};
    const typed = text !== undefined ? text || this.root.querySelector('[data-code]')?.value : '';
    return { duty: duty ? +duty : 0.5, bits: serialBits(typed) };
  }

  showSignal() { this.night?.show(this.hot?.dataset.signal ?? this.idle, this.optionsOf(this.hot)); }

  press(e) {
    const el = e.target.closest?.('[data-signal]');
    if (!el || el.disabled) return;
    if (!this.still && this.arcs.power) this.discharge(el);
    this.onSpark?.('press');
  }

  // Décharge du fil : il se vide vers la souris, puis dans la pièce
  discharge(el) {
    const r = this.rectOf(el.querySelector('[data-wire]') ?? el), { arcs, unit: u } = this, m = this.mouse ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    for (const x of [r.left, r.right, Math.max(r.left, Math.min(r.right, m.x + (Math.random() - 0.5) * 160 * u))]) {
      arcs.bolt(x, r.bottom, m.x, m.y, { life: 0.1 + Math.random() * 0.1, size: 1.1, forks: 2 });
    }
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, l = (50 + Math.random() * 90) * u;
      arcs.bolt(m.x, m.y, m.x + Math.cos(a) * l, m.y + Math.sin(a) * l * 0.7, { life: 0.08 + Math.random() * 0.1, size: 0.7, forks: 1 });
    }
    arcs.spray(m.x, m.y, 16);
    if (this.night) {
      this.night.flash((m.x - this.origin.x) / u, (m.y - this.origin.y) / u);
      this.night.surge = 1;
    }
    this.lightTitle(2600);
  }

  // Le courant parcourt le titre, d'un bout à l'autre du fil
  lightTitle(speed = 620) {
    if (this.night?.word !== 'title' || this.still || !this.arcs.power) return;
    const [cx, cy, zoom] = this.night.view, { unit: u, origin: o } = this;
    if (720 + (400 - cx) * zoom < 0) return; // le titre n'est pas dans le cadre
    const path = TITLE.map(([x, y]) => [o.x + (720 + (x - cx) * zoom) * u, o.y + (405 + (y - cy) * zoom) * u]);
    this.arcs.pulse(path, { speed: speed * u, length: 210 * u, width: 2.2 * u, alpha: 0.75 });
  }

  update(dt) {
    if (this.hot && !this.hot.offsetParent) this.heat(null); // l'écran a changé sous la souris
    this.night?.update(dt);
    this.arcs.update(dt);
    for (const [el, wire] of this.wires) {
      const goal = el === this.hot ? 1 : 0;
      wire.heat += (goal - wire.heat) * (this.still ? 1 : 1 - Math.exp(-(goal ? 11 : 7) * dt));
      if (!this.still) wire.phase += dt * 0.62;
      if (wire.heat < 0.01 && !goal) { this.wires.delete(el); continue; }
      this.drawWire(el, wire);
    }
    if (this.still) return;
    for (const key in this.next) this.next[key] -= dt;
    if (this.hot && this.mouse && this.next.arc <= 0 && this.arcs.power) {
      this.next.arc = 0.16 + Math.random() * 0.75;
      this.strike();
    }
    if (this.next.title <= 0) {
      this.next.title = 5 + Math.random() * 3;
      this.lightTitle();
    }
  }

  // Un petit arc saute du fil vers la souris
  strike() {
    const r = this.rectOf(this.hot.querySelector('[data-wire]') ?? this.hot), { mouse: m, unit: u } = this;
    const x = Math.max(r.left, Math.min(r.right, m.x + (Math.random() - 0.5) * 90 * u));
    if (Math.hypot(x - m.x, r.bottom - m.y) > 130 * u) return;
    this.arcs.bolt(x, r.bottom, m.x, m.y, { life: 0.08 + Math.random() * 0.07, size: 0.9 });
    this.onSpark?.('arc');
  }

  // Le fil sous tension : il ondule selon son signal, plus chaud près de la souris
  drawWire(el, { heat, phase }) {
    const r = this.rectOf(el.querySelector('[data-wire]') ?? el), { unit: u, mouse: m } = this, g = this.arcs.g, ratio = this.arcs.ratio;
    if (!r.width) return;
    const at = m ? Math.max(0, Math.min(1, (m.x - r.left) / r.width)) : 0.5, periods = 2.5 + 5 * at, signal = SIGNALS[el.dataset.signal] ?? SIGNALS.sine;
    const options = this.optionsOf(el), amplitude = 8.5 * u * heat, y0 = r.bottom - 0.5, n = Math.max(40, Math.round(r.width / (1.6 * u)));
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const t = i / n, hold = ease(0, 0.14, t) * ease(1, 0.86, t); // le fil est attaché à ses deux bouts
      g.lineTo(r.left + t * r.width, y0 - amplitude * hold * signal(phase + t * periods, options));
    }
    const color = g.createLinearGradient(r.left, 0, r.right, 0);
    color.addColorStop(0, 'rgba(255, 176, 100, 0.55)');
    color.addColorStop(Math.max(0.02, at - 0.3), 'rgba(255, 190, 120, 0.85)');
    color.addColorStop(Math.max(0.03, Math.min(0.97, at)), 'rgba(255, 244, 224, 1)');
    color.addColorStop(Math.min(0.98, at + 0.3), 'rgba(255, 190, 120, 0.85)');
    color.addColorStop(1, 'rgba(255, 176, 100, 0.55)');
    g.strokeStyle = color;
    g.lineJoin = g.lineCap = 'round';
    for (const [width, alpha] of [[9, 0.07], [4, 0.16], [1.5, 1]]) {
      g.lineWidth = width * u;
      g.globalAlpha = alpha * heat;
      g.stroke();
    }
    g.globalAlpha = 1;
  }
}
