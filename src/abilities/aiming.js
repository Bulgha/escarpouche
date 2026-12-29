// Viser une capacité avant de la lancer (réglage « Voir la trajectoire avant de lancer »).
//
// La touche de la capacité (A ou E) montre où elle va ; un clic la lance ; la même touche annule.
// Le trajet affiché vient du calcul qui sert au vrai lancer : ce qu'on voit est ce qui part.
// Les capacités qui ne visent rien (Tremblement, Question de merde…) n'ont pas de trajet : elles partent tout de suite.
// Rien n'est envoyé aux autres joueurs tant que la capacité n'est pas lancée.

import { Preview } from '../fx/preview.js';

const KEYS = ['A', 'E'];

export class Aiming {
  constructor(ctx) {
    this.ctx = ctx;
    this.index = null;     // capacité visée : 0 (A), 1 (E) ou null
    this.blocked = false;  // pas la place de la lancer ici
    this.holdFire = false; // le clic qui a lancé est encore enfoncé : l'arme ne tire pas
    this.preview = new Preview(ctx.scene);
  }

  get active() { return this.index !== null; }
  get holdsFire() { return this.active || this.holdFire; }

  // Consigne sous le viseur
  get hint() {
    if (!this.active) return null;
    return `${this.blocked ? 'Pas de place ici' : 'Clic pour lancer'}, ${KEYS[this.index]} pour annuler`;
  }

  toggle(i) { this.index = this.index === i ? null : i; }
  stop() { this.index = null; }

  // able : le joueur peut agir · clicks : clics depuis l'image précédente. Renvoie les clics dont on ne s'est pas servi
  update(dt, { able, clicks, mouseDown }) {
    const { ctx } = this;
    if (this.holdFire && !mouseDown) this.holdFire = false;
    if (!able || !ctx.defs[this.index]?.aim) this.stop(); // éliminé, figé, fin de manche, autre personnage…
    if (!this.active) { this.preview.hide(); return clicks; }
    const shapes = ctx.defs[this.index].aim(ctx);
    this.blocked = !!shapes.blocked;
    if (clicks > 0 && !this.blocked) {
      this.holdFire = mouseDown;
      ctx.tryUse(this.index);
      this.stop();
      this.preview.hide();
    } else this.preview.show(shapes, ctx.camera.position, dt);
    return 0;
  }
}
