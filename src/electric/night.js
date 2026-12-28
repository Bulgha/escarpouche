// La salle, la nuit : le décor des menus.
//
// Chaque lumière est une image à part (la pièce, le titre, un éclair…), calculée d'avance ; on les additionne et on
// règle leur intensité. L'électricité des menus éclaire donc vraiment la pièce : le titre s'allume, faiblit,
// et un arc éclaire le mur et les appareils autour de lui.
//
// Dans la page, un élément contient :
//   <img data-light="…">  room : la pièce ; bare : le mur, quand on a décroché le titre ; title : « Escarpouche » ; win, lose : « Victoire », « Défaite » ;
//                         surge : le mot allumé une deuxième fois, pour ses surtensions ; flash : un éclair ;
//                         sign : la lueur des petits titres sur le mur, au-dessus du tableau
//   <canvas data-scope>   les écrans des oscilloscopes
// Les positions sont celles d'un écran de 1440 × 810 (1 rem = 16 unités).

import { Scope } from './scope.js';

// Où regarde la caméra : point du décor au milieu de l'écran, et agrandissement
export const VIEWS = {
  home: [720, 405, 1],      // le titre et le début du tableau
  board: [1430, 398, 1.17], // le tableau blanc, de face
  end: [925, 405, 1],       // fin de partie : un bout de mur pour « Victoire », et le tableau
};
const WORDS = ['title', 'win', 'lose'];

const near = (value, goal, step) => (value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step));

export class Night {
  constructor(root, { still = false } = {}) {
    this.root = root;
    this.still = still;
    this.lights = Object.fromEntries([...root.querySelectorAll('[data-light]')].map((el) => [el.dataset.light, el]));
    this.scopes = [...root.querySelectorAll('[data-scope]')].map((el) => new Scope(el, { grid: false, split: true }));
    this.word = 'title'; // le mot allumé sur le mur (voir WORDS)
    this.warm = { title: +still, win: 0, lose: 0 }; // allumage de chaque mot, de 0 à 1
    this.surge = 0;      // surtension du mot : 1 → 0
    this.flashing = 0;   // éclair : 1 → 0
    this.glow = 0;       // lueur du petit titre
    this.time = 0;
    this.look('home', true);
  }

  // Change de cadrage (voir VIEWS)
  look(name, now = false) {
    const [x, y, zoom] = this.view = VIEWS[name] ?? VIEWS.home;
    this.root.style.transition = now || this.still ? 'none' : '';
    this.root.style.transform = `translate(${(720 - x * zoom) / 16}rem, ${(405 - y * zoom) / 16}rem) scale(${zoom})`;
  }

  // Le petit titre (élément .sign) éclaire le mur sur sa longueur ; null : éteint
  sign(el) {
    const { sign } = this.lights;
    this.signed = !!el;
    if (!sign || !el) return;
    const style = getComputedStyle(el), rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const width = (el.offsetWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / rem / this.view[2];
    sign.style.setProperty('--sign', `${width.toFixed(2)}rem`);
  }

  // Un point de l'écran (unités 1440 × 810) dans le décor
  toRoom(x, y) {
    const [cx, cy, zoom] = this.view;
    return [cx + (x - 720) / zoom, cy + (y - 405) / zoom];
  }

  // Un arc éclaire le mur autour du point (x, y)
  flash(x, y, power = 1) {
    const [rx, ry] = this.toRoom(x, y), style = this.lights.flash?.style;
    if (!style || this.still) return;
    style.setProperty('--x', `${rx / 16 + 15}rem`); // l'image commence 15 rem à gauche et 8,4 rem au-dessus de l'écran
    style.setProperty('--y', `${ry / 16 + 8.4375}rem`);
    this.flashing = Math.max(this.flashing, power);
  }

  show(kind, options) { for (const s of this.scopes) s.show(kind, options); }
  probe(x, y) { for (const s of this.scopes) s.probe(x, y); }

  update(dt) {
    this.time += dt;
    this.surge = Math.max(0, this.surge - dt * 2.2);
    this.flashing = Math.max(0, this.flashing - dt * 4.5);
    this.glow = this.still ? +this.signed : near(this.glow, +!!this.signed, dt * 1.4);
    // Un filament chauffe avec deux hésitations, respire à peine, et refroidit vite. « Défaite » tient mal.
    const breath = 1 + 0.018 * Math.sin(this.time * 1.7) + 0.012 * Math.sin(this.time * 4.3);
    const faint = Math.sin(this.time * 2.3) + Math.sin(this.time * 3.7) > 1.72 ? 0.45 : 1;
    for (const word of WORDS) {
      const on = word === this.word, warm = this.warm[word] = this.still ? +on : near(this.warm[word], +on, dt * (on ? 0.9 : 3));
      const start = warm < 1 ? warm ** 2 * (on && warm > 0.35 && warm < 0.42 ? 0.3 : 1) : 1;
      const light = this.still ? start : 0.97 * start * breath * (word === 'lose' ? faint : 1);
      this.set(word, light);
      if (on) this.level = light;
    }
    this.set('bare', this.word === 'title' ? 0 : 1);
    this.set('surge', this.word === 'title' ? 0.55 * this.surge ** 1.5 * this.level : 0);
    this.set('flash', this.flashing ** 1.5);
    this.set('sign', this.glow * breath);
    for (const s of this.scopes) s.update(dt, this.still);
  }

  // Une lumière éteinte ne coûte rien : elle n'est plus dessinée du tout
  set(name, value) {
    const el = this.lights[name];
    if (!el) return;
    el.style.visibility = value > 0.002 ? 'visible' : 'hidden';
    el.style.opacity = Math.min(1, value).toFixed(3);
  }
}
