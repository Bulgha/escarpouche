// Déroulement d'une partie : salon → choix → manche → fin de manche → choix → … → victoire.
//
// C'est l'HÔTE qui fait avancer les phases et les annonce à tous :
//   phase { phase, dur, round, wins, picks, teams, mode, winner, stats }
//     phase  : 'waiting' (salon) | 'pick' (choix 5 s) | 'play' | 'roundEnd' | 'victory'
//     dur    : durée de la phase en secondes (chacun lance son propre compte à rebours)
//     wins   : { A: n, B: n } manches gagnées par chaque équipe (le score en haut de l'écran)
//     picks  : { id: { character, weapon } } choix de chaque joueur (appliqués au début de 'play')
//     winner : équipe gagnante de la manche / de la partie ('A' ou 'B')
//     stats  : fin de partie seulement : { id: { damage, kills, deaths } } pour le tableau
//   lobby { mode, teams }            composition des équipes dans le salon
// Les invités envoient :
//   pick    { character, weapon }    leur choix
//   team    { team }                 l'équipe qu'ils veulent rejoindre (2c2)
//
// Règles : en 1c1 la manche s'arrête à la première élimination ; en 2c2 quand toute une
// équipe est éliminée (pas de tir allié). Chaque manche gagnée rapporte 1 point à l'équipe ;
// la première à 10 manches gagnées remporte la partie. Le jeu ne relance pas tout seul :
// le tableau de fin de partie reste affiché jusqu'à ce que l'hôte clique sur « Rejouer ».

import { CONFIG } from './config.js';
import { CHARACTERS, DEFAULT_CHARACTER } from './characters.js';
import { sfx } from './audio.js';
import { teams, teamOf, sameTeam, membersOf, setTeams, TEAM_INFO } from './teams.js';

const DEFAULT_PICK = { character: DEFAULT_CHARACTER, weapon: 'slingshot' };

export class Match {
  constructor({ net, combat, player, remotes, ui, getRemote, spawnFor, isAuthority, playerCount }) {
    Object.assign(this, { net, combat, player, remotes, ui, getRemote, spawnFor, isAuthority, playerCount });
    this.mode = '1v1';
    this.phase = 'waiting';
    this.round = 0;
    this.deadline = 0;        // fin de la phase en cours (secondes, horloge locale)
    this.picks = new Map();   // id → { character, weapon } (tenu par l'hôte, puis diffusé)
    this.myPick = { ...DEFAULT_PICK };
    this.winner = null;       // équipe gagnante ('A' / 'B')
    this.wins = { A: 0, B: 0 }; // manches gagnées par chaque équipe
    this.solo = false;        // mode entraînement (le 2e joueur est le mannequin)
    this.onPlay = null;       // appelé au début de chaque manche (capture de la souris)
  }

  get myId() { return this.net.myId; }
  get canAct() { return this.phase === 'play'; }
  get timeLeft() { return Math.max(0, this.deadline - performance.now() / 1000); }
  get myTeam() { return teamOf(this.myId); }
  get otherTeam() { return this.myTeam === 'B' ? 'A' : 'B'; }

  // ================= Côté hôte =================

  // L'hôte choisit le mode en créant la partie (et le mode solo est un 1c1)
  setMode(mode) {
    this.mode = mode;
    teams.clear();
    teams.set(this.myId, mode === '1v1' ? 'A' : null);
  }

  // Un invité vient d'arriver
  playerJoined(id) {
    if (!this.isAuthority()) return;
    teams.set(id, this.mode === '1v1' ? (membersOf('A').length ? 'B' : 'A') : null);
    this.broadcastLobby();
    this.tryStart();
  }

  // Un joueur veut rejoindre une équipe (2c2, dans le salon)
  assignTeam(id, team) {
    if (!this.isAuthority() || this.mode !== '2v2' || this.phase !== 'waiting') return;
    if (!TEAM_INFO[team] || teamOf(id) === team || membersOf(team).length >= 2) return;
    teams.set(id, team);
    this.broadcastLobby();
  }

  // 2c2 : on peut lancer quand il y a deux joueurs dans chaque équipe
  get canStart() {
    return this.mode === '2v2' && membersOf('A').length === 2 && membersOf('B').length === 2;
  }

  broadcastLobby() {
    const msg = { t: 'lobby', mode: this.mode, teams: Object.fromEntries(teams) };
    if (this.net.connected) this.net.send(msg);
    this.applyLobby(msg);
  }

  // 1c1 : la partie démarre toute seule dès que l'adversaire est là
  tryStart() {
    if (!this.isAuthority() || this.phase !== 'waiting' || this.mode !== '1v1') return;
    if (this.playerCount() < CONFIG.match.players['1v1']) return;
    this.startPick();
  }

  // 2c2 : bouton "Lancer la partie" de l'hôte
  startGame() {
    if (!this.isAuthority() || this.phase !== 'waiting' || !this.canStart) return;
    this.startPick();
  }

  startPick() {
    this.round++;
    this.broadcastPhase('pick', CONFIG.match.pickTime);
  }

  // Appelé par le combat (sur l'hôte) à chaque élimination
  onKill(victim) {
    if (!this.isAuthority() || this.phase !== 'play') return;
    // Manche finie quand toute l'équipe de la victime est éliminée (1c1 : tout de suite) :
    // l'autre équipe gagne la manche, et la partie si c'est sa 10e manche gagnée
    const left = membersOf(teamOf(victim)).filter((id) => this.combat.alive.get(id) !== false);
    if (left.length > 0) return;
    const team = teamOf(victim) === 'A' ? 'B' : 'A';
    this.wins[team]++;
    if (this.wins[team] >= CONFIG.match.roundsToWin) {
      this.broadcastPhase('victory', 0, { winner: team, stats: Object.fromEntries(this.combat.stats) });
    } else {
      this.broadcastPhase('roundEnd', CONFIG.match.roundEndTime, { winner: team });
    }
  }

  // Nouvelle partie : scores et statistiques à zéro
  clearScores() {
    this.wins = { A: 0, B: 0 };
    this.combat.stats.clear();
    this.round = 0;
  }

  // « Rejouer » : seul l'hôte peut relancer une partie
  rematch() {
    if (!this.isAuthority() || this.phase !== 'victory') return;
    this.clearScores();
    this.startPick();
  }

  // Un joueur est parti : retour au salon
  playerLeft(id) {
    if (!this.isAuthority()) return;
    teams.delete(id);
    this.picks.delete(id);
    this.clearScores();
    this.broadcastPhase('waiting', 0);
    this.broadcastLobby();
  }

  update() {
    if (!this.isAuthority() || this.timeLeft > 0) return;
    if (this.phase === 'pick') this.broadcastPhase('play', 0);
    else if (this.phase === 'roundEnd') this.startPick();
  }

  broadcastPhase(phase, dur, extra = {}) {
    const msg = {
      t: 'phase', phase, dur, round: this.round, mode: this.mode,
      wins: { ...this.wins },
      picks: Object.fromEntries(this.picks),
      teams: Object.fromEntries(teams),
      ...extra,
    };
    if (this.net.connected) this.net.send(msg);
    this.applyPhase(msg);
  }

  // ================= Côté tout le monde =================

  // Le joueur local change son choix (clic sur une carte)
  choose(kind, value) {
    this.myPick[kind] = value;
    this.ui.setPickSelection(this.myPick);
    if (this.isAuthority()) this.picks.set(this.myId, { ...this.myPick });
    else this.net.send({ t: 'pick', ...this.myPick });
  }

  // Le joueur local clique sur une équipe dans le salon
  chooseTeam(team) {
    if (this.isAuthority()) this.assignTeam(this.myId, team);
    else this.net.send({ t: 'team', team });
  }

  handleMessage(msg) {
    if (msg.t === 'phase') this.applyPhase(msg);
    if (msg.t === 'lobby' && !this.isAuthority()) this.applyLobby(msg);
    if (!this.isAuthority()) return;
    if (msg.t === 'pick') this.picks.set(msg.id, { character: msg.character, weapon: msg.weapon });
    if (msg.t === 'team') this.assignTeam(msg.id, msg.team);
  }

  applyLobby(msg) {
    this.mode = msg.mode;
    if (!this.isAuthority()) setTeams(msg.teams);
    this.ui.showTeams({
      mode: this.mode, teams: Object.fromEntries(teams), myId: this.myId,
      isHost: this.isAuthority(), canStart: this.canStart,
    });
  }

  applyPhase(msg) {
    this.phase = msg.phase;
    this.round = msg.round;
    this.mode = msg.mode ?? this.mode;
    this.deadline = performance.now() / 1000 + msg.dur;
    this.winner = msg.winner ?? null;
    this.wins = { A: 0, B: 0, ...msg.wins };
    if (!this.isAuthority()) {
      this.picks = new Map(Object.entries(msg.picks));
      if (msg.teams) setTeams(msg.teams);
    }
    this.ui.setScore(this.wins[this.myTeam] ?? 0, this.wins[this.otherTeam] ?? 0); // manches gagnées
    const won = this.winner === this.myTeam;

    switch (msg.phase) {
      case 'pick':
        this.resetRound();
        document.exitPointerLock?.();
        this.ui.showPick(this.round, this.myPick);
        break;

      case 'play':
        this.applyPicks();
        this.ui.hidePick();
        this.ui.banner(`Manche ${this.round}`, 1200);
        sfx.play('go');
        this.onPlay?.(); // la manche démarre directement : on reprend la souris
        break;

      case 'roundEnd':
        this.ui.banner(won ? 'Manche gagnée !' : 'Manche perdue', 2000);
        break;

      case 'victory':
        document.exitPointerLock?.();
        this.ui.showVictory({
          won, me: this.wins[this.myTeam] ?? 0, them: this.wins[this.otherTeam] ?? 0,
          rows: this.statRows(msg.stats ?? {}),
          canReplay: this.isAuthority(), // seul l'hôte choisit de relancer
        });
        sfx.play(won ? 'victory' : 'defeat');
        break;

      case 'waiting':
        this.ui.hidePick();
        this.ui.hideVictory();
        this.resetRound();
        if (this.mode === '1v1') this.ui.setLobbyMessage('En attente de l\'adversaire…');
        break;
    }
    this.ui.setPhaseVisible(msg.phase);
  }

  // Remise à zéro entre deux manches : vie, position, projectiles, capacités, objets posés
  resetRound() {
    this.combat.reset();
    this.abilities?.reset();
    this.player.respawn(this.spawnFor(this.myId));
    for (const r of this.remotes.values()) r.setAlive(true);
    this.ui.hideVictory();
    this.ui.showDeath(false);
  }

  // Applique les choix : notre arme, l'apparence et l'arme des autres joueurs
  applyPicks() {
    const pickOf = (id) => this.picks.get(id) ?? DEFAULT_PICK;
    this.myPick = { ...pickOf(this.myId) };
    this.combat.setWeapon(this.myPick.weapon);
    this.ui.setCharacter(this.myPick.character);
    this.abilities?.setCharacter(this.myPick.character);
    this.combat.viewmodel?.setCharacter(this.myPick.character); // couleur des mains / manches
    for (const [id, r] of this.remotes) this.decorate(id, r);
  }

  // Apparence d'un autre joueur : personnage, arme, et en 2c2 repère bleu / rouge au-dessus de la tête.
  // Appelé au début de chaque manche, et quand un joueur apparaît en cours de manche.
  decorate(id, r) {
    const pick = this.picks.get(id) ?? DEFAULT_PICK;
    r.setCharacter(pick.character);
    r.setWeapon(pick.weapon);
    r.setMarker(this.mode === '2v2' ? TEAM_INFO[teamOf(id)]?.color ?? null : null);
  }

  // Lignes du tableau de fin de partie : un joueur par ligne, mon équipe d'abord
  statRows(stats) {
    const order = (id) => (teamOf(id) === this.myTeam ? 0 : 100) + parseInt(id.slice(1));
    return [...teams.keys()].sort((a, b) => order(a) - order(b)).map((id) => ({
      team: teamOf(id),
      me: id === this.myId,
      name: this.playerName(id),
      character: CHARACTERS[(this.picks.get(id) ?? DEFAULT_PICK).character]?.name ?? '',
      damage: Math.round(stats[id]?.damage ?? 0),
      kills: stats[id]?.kills ?? 0,
      deaths: stats[id]?.deaths ?? 0,
    }));
  }

  // Nom affiché d'un joueur (comme dans le salon) : « Joueur 2 », « Joueur 1 (hôte) », « Mannequin »…
  playerName(id) {
    if (this.solo) return id === this.myId ? 'Toi' : 'Mannequin';
    const name = `Joueur ${parseInt(id.slice(1)) + 1}${id === 'p0' ? ' (hôte)' : ''}`;
    return id === this.myId ? `${name} — toi` : name;
  }

  // Coéquipiers encore en vie (pour la caméra du joueur éliminé en 2c2)
  aliveTeammates() {
    return [...teams.keys()].filter((id) => id !== this.myId && sameTeam(id, this.myId) && this.combat.alive.get(id) !== false);
  }

  // Appelé à chaque image : compte à rebours de l'écran de choix
  tick() {
    if (this.phase !== 'pick') return;
    const s = Math.ceil(this.timeLeft);
    this.ui.setPickTimer(s);
    if (s !== this.lastTick && s <= 3 && s > 0) sfx.play('tick'); // bip des 3 dernières secondes
    this.lastTick = s;
  }
}
