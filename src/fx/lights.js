// Lumières des attaques : éclair du condensateur, boule de feu, arc du générateur…
//
// Changer le nombre de lampes d'une scène fige le jeu un instant (tous les programmes de la carte graphique
// sont refaits). Il y a donc toujours les mêmes lampes, éteintes au repos, prêtées aux lueurs les plus fortes.
// Elles éclairent aussi les mains et l'arme du joueur, dessinées à part (voir viewmodel.js).

import * as THREE from 'three';

const COUNT = 3;

// Une lampe éteinte ne doit rien coûter : les matières sautent tout le calcul quand la première, la plus forte,
// est éteinte (même test dans realRoom.js)
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  /#pragma unroll_loop_start\s+for \( int i = 0; i < NUM_POINT_LIGHTS;.*?#pragma unroll_loop_end/s,
  (loop) => `if ( pointLights[ 0 ].color != vec3( 0.0 ) ) {\n${loop}\n}`);

class Lights {
  init(scene, camera) {
    this.camera = camera;
    this.glows = new Set();
    this.lamps = this.makeLamps(scene);
    this.copies = [];
  }

  makeLamps(scene) {
    return Array.from({ length: COUNT }, () => {
      const lamp = new THREE.PointLight(0x000000, 0, 14, 2);
      scene.add(lamp);
      return lamp;
    });
  }

  // Les mêmes lampes dans une autre scène (celle des mains)
  copyTo(scene) { this.copies.push(this.makeLamps(scene)); }

  // Lueur qui s'éteint toute seule en `life` secondes. power : intensité au départ
  flash(pos, { color = 0xffffff, power = 40, life = 0.25, reach = 12, fade = 2 } = {}) {
    if (!this.glows) return null;
    const glow = { pos: pos.clone(), color: new THREE.Color(color), power, life, reach, fade, age: 0, level: 1 };
    this.glows.add(glow);
    return glow;
  }

  // Lueur tenue jusqu'à stop() ; on peut changer pos, color et power à chaque image
  hold(pos, opts = {}) {
    const glow = this.flash(pos, { ...opts, life: Infinity });
    if (glow) glow.stop = () => this.glows.delete(glow);
    return glow ?? { pos: pos.clone(), color: new THREE.Color(), stop() {} };
  }

  // Éteint les lueurs passagères (celles qu'on tient s'éteignent avec leur objet)
  clear() { for (const g of this.glows ?? []) if (g.life < Infinity) this.glows.delete(g); }

  update(dt) {
    for (const g of this.glows) {
      g.age += dt;
      if (g.age >= g.life) { this.glows.delete(g); continue; }
      g.level = g.life === Infinity ? 1 : (1 - g.age / g.life) ** g.fade;
      g.seen = (g.power * g.level) / (1 + g.pos.distanceToSquared(this.camera.position) * 0.05);
    }
    const best = [...this.glows].sort((a, b) => b.seen - a.seen).slice(0, COUNT);
    for (const lamps of [this.lamps, ...this.copies]) {
      lamps.forEach((lamp, i) => {
        const g = best[i];
        lamp.intensity = g ? g.power * g.level : 0;
        if (!g) return;
        lamp.color.copy(g.color);
        lamp.position.copy(g.pos);
        lamp.distance = g.reach;
      });
    }
  }

  // Lumière reçue en un point (pour les fumées, que les lampes n'éclairent pas toutes seules)
  at(pos, out) {
    out.setRGB(0, 0, 0);
    if (!this.lamps) return out;
    for (const lamp of this.lamps) {
      if (!lamp.intensity) continue;
      const d2 = Math.max(0.35, pos.distanceToSquared(lamp.position));
      const k = (lamp.intensity / d2) * Math.max(0, 1 - d2 / lamp.distance ** 2) * 0.16;
      out.r += lamp.color.r * k; out.g += lamp.color.g * k; out.b += lamp.color.b * k;
    }
    return out;
  }
}

export const lights = new Lights();
