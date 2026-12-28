// Clavier + souris.
// On utilise event.code = position PHYSIQUE de la touche.
// Sur un clavier AZERTY : Z = "KeyW", Q = "KeyA", S = "KeyS", D = "KeyD",
// A = "KeyQ" (capacité 1), E = "KeyE" (capacité 2).

import { settings } from './settings.js';

export const KEYS = {
  forward: 'KeyW',   // Z en AZERTY
  left: 'KeyA',      // Q en AZERTY
  back: 'KeyS',      // S
  right: 'KeyD',     // D
  jump: 'Space',
  ability1: 'KeyQ',  // A en AZERTY
  ability2: 'KeyE',  // E
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.mouseDown = false;
    this.clicks = 0; // clics gauches depuis la dernière lecture (voir consumeClicks)
    this.locked = false;

    // Option "Inverser l'axe Y" : case à cocher du menu, mémorisée dans le navigateur
    const box = document.getElementById('opt-invert-y');
    this.invertY = localStorage.getItem('escarpouche.invertY') === '1';
    if (box) {
      box.checked = this.invertY;
      box.onchange = () => {
        this.invertY = box.checked;
        localStorage.setItem('escarpouche.invertY', box.checked ? '1' : '0');
      };
    }

    addEventListener('keydown', (e) => {
      if (!this.locked) return;
      this.down.add(e.code);
      if (e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());

    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    addEventListener('mousedown', (e) => {
      if (this.locked && e.button === 0) { this.mouseDown = true; this.clicks++; }
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) { this.down.clear(); this.mouseDown = false; }
      this.onLockChange?.(this.locked);
    });
  }

  lock() {
    // Certains navigateurs intégrés refusent la capture de la souris : on l'ignore sans planter
    Promise.resolve(this.canvas.requestPointerLock()).catch((e) => console.warn('Pointer lock refusé :', e.message));
  }

  isDown(action) { return this.down.has(KEYS[action]); }

  // Récupère le mouvement de souris accumulé depuis la dernière image, selon la sensibilité choisie
  consumeMouse() {
    const k = settings.sensitivity / 100; // écran « Réglages »
    const d = { x: this.mouseDX * k, y: this.mouseDY * k };
    this.mouseDX = this.mouseDY = 0;
    return d;
  }

  // Nombre de clics gauches depuis la dernière lecture (même très rapides : aucun n'est perdu)
  consumeClicks() {
    const n = this.clicks;
    this.clicks = 0;
    return n;
  }
}
