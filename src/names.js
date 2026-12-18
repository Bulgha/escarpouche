// Noms des joueurs. Chacun choisit le sien dans le menu (« Ton nom ») : le navigateur le garde
// d'une fois sur l'autre, et il est envoyé aux autres joueurs. Sans nom choisi : « Joueur 2 », « Joueur 3 »…
// Partagé comme les équipes (teams.js) : salon, messages d'élimination, caméra du joueur éliminé,
// tableau de fin de partie.
//
// Réseau (voir match.js) : chaque joueur envoie  name { name }  en arrivant et quand il change de nom ;
// l'hôte joint la liste complète à ses messages  lobby  et  phase  (pour ceux qui arrivent après).

export const NAME_MAX = 16; // caractères au plus

export const names = new Map(); // id joueur → nom choisi

// Nom tapé, ou reçu d'un autre joueur : sans caractères invisibles, espaces simples, 16 caractères au plus
export function cleanName(text) {
  const s = String(text ?? '').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, NAME_MAX).join('').trim();
}

// Nom affiché : celui que le joueur a choisi, sinon « Joueur N » (p0 → Joueur 1, p1 → Joueur 2…)
export const nameOf = (id) => names.get(id) || `Joueur ${parseInt(String(id).slice(1)) + 1}`;

// Liste complète envoyée par l'hôte
export function setNames(obj) {
  names.clear();
  for (const [id, text] of Object.entries(obj ?? {})) {
    const name = cleanName(text);
    if (name) names.set(id, name);
  }
}

// Mon nom, gardé par le navigateur
const KEY = 'escarpouche.name';
export const loadMyName = () => cleanName(localStorage.getItem(KEY));
export const saveMyName = (name) => localStorage.setItem(KEY, name);
