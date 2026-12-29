// Fabrique les sons à côté du jeu (dans un « worker »), pendant l'écran de choix : l'image ne saccade pas.
import { SOUNDS, build } from './sounds.js';

for (const [name, { n }] of Object.entries(SOUNDS)) {
  for (let i = 0; i < n; i++) {
    const data = build(name, i);
    postMessage({ name, i, data }, [data.buffer]);
  }
}
postMessage({ done: true });
