// Réglages du joueur (écran « Réglages »), gardés par le navigateur.
//   volume       0 à 100
//   sensitivity  sensibilité de la souris, en % de CONFIG.player.mouseSensitivity
//   electric     arcs, étincelles et surtensions dans les menus ; coupés d'office si le système demande moins d'animations
//   counter      en jeu, images par seconde et position, en haut à gauche
//   preview      A et E montrent la trajectoire de la capacité, un clic la lance (abilities/aiming.js)
// (« Inverser l'axe Y » est géré par input.js)

const KEY = 'escarpouche.';
const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const DEFAULTS = { volume: 50, sensitivity: 100, electric: calm ? 0 : 1, counter: 0, preview: 0 };
const listeners = [];

export const settings = {};
for (const [name, value] of Object.entries(DEFAULTS)) {
  const saved = localStorage.getItem(KEY + name);
  settings[name] = saved !== null && Number.isFinite(+saved) ? +saved : value;
}

export function setSetting(name, value) {
  settings[name] = value;
  localStorage.setItem(KEY + name, value);
  for (const fn of listeners) fn(name, value);
}

// Appelle fn(nom, valeur) à chaque changement
export const onSetting = (fn) => listeners.push(fn);
