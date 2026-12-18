// Équipes : 'A' (Bleus) et 'B' (Rouges).
// En 1c1 : l'hôte est dans l'équipe A, l'invité dans la B.
// En 2c2 et en 3c3 : chacun choisit son équipe dans le salon (2 ou 3 joueurs maximum par équipe).
// Partagé par le combat, les capacités et le déroulement des manches (pas de tir allié).

export const TEAM_INFO = {
  A: { name: 'Bleus', color: 0x3b82f6, css: '#3b82f6' },
  B: { name: 'Rouges', color: 0xef4444, css: '#ef4444' },
};

export const teams = new Map(); // id joueur → 'A' | 'B' | null (pas encore choisi)

export const teamOf = (id) => teams.get(id) ?? null;

// Même équipe ? (un joueur est toujours dans la même équipe que lui-même)
export function sameTeam(a, b) {
  if (a === b) return true;
  const ta = teams.get(a);
  return !!ta && ta === teams.get(b);
}

export const membersOf = (team) => [...teams].filter(([, t]) => t === team).map(([id]) => id);

export function setTeams(obj) {
  teams.clear();
  for (const [id, t] of Object.entries(obj)) teams.set(id, t);
}
