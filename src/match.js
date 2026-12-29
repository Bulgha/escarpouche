// Déroulement d'une partie : salon → choix → manche → fin de manche → choix → … → victoire.
//
// C'est l'HÔTE qui fait avancer les phases et les annonce à tous :
//   phase { phase, dur, round, wins, picks, teams, names, mode, winner, stats }
//     phase  : 'waiting' (salon) | 'pick' (choix 5 s) | 'play' | 'roundEnd' | 'victory'
//     dur    : durée de la phase en secondes (chacun lance son propre compte à rebours)
//     wins   : { A: n, B: n } manches gagnées par chaque équipe (le score en haut de l'écran)
//     picks  : { id: { character, weapon } } choix de chaque joueur (appliqués au début de 'play')
//     names  : { id: nom } noms choisis par les joueurs (voir names.js)
//     winner : équipe gagnante de la manche / de la partie ('A' ou 'B')
//     stats  : fin de partie seulement : { id: { damage, kills, deaths } } pour le tableau
//   lobby { mode, teams, names }     composition des équipes dans le salon
// Les invités envoient :
//   pick    { character, weapon }    leur choix
//   team    { team }                 l'équipe qu'ils veulent rejoindre (2c2, 3c3)
// Tout le monde envoie :
//   name    { name }                 son nom, en arrivant et quand il en change (l'hôte le relaie)
//
// Entraînement : l'écran de choix n'a pas de compte à rebours, le joueur lance la manche
// avec le bouton « Lancer l'entraînement ».
//
// Règles : en 1c1 la manche s'arrête à la première élimination ; en 2c2 et en 3c3 quand toute
// une équipe est éliminée (pas de tir allié). Chaque manche gagnée rapporte 1 point à l'équipe ;
// la première à 10 manches gagnées remporte la partie. Le jeu ne relance pas tout seul :
// le tableau de fin de partie reste affiché jusqu'à ce que l'hôte clique sur « Rejouer ».

import { CONFIG } from './config.js';
import { CHARACTERS, DEFAULT_CHARACTER } from './characters.js';
import { sfx } from './audio.js';
import { effects } from './effects.js';
import { teams, teamOf, sameTeam, membersOf, setTeams, TEAM_INFO } from './teams.js';
import { names, nameOf, setNames, cleanName } from './names.js';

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
    this.onReset = null;      // appelé à chaque remise à zéro, avant une manche ou au salon (voir happenings.js)
    this.truce = false;
  }

  get myId() { return this.net.myId; }
  // truce : un happening occupe tout le monde (voir happenings.js), ni tir, ni capacité, ni dégâts
  get canAct() { return this.phase === 'play' && !this.truce; }
  get timeLeft() { return Math.max(0, this.deadline - performance.now() / 1000); }
  get myTeam() { return teamOf(this.myId); }
  get otherTeam() { return this.myTeam === 'B' ? 'A' : 'B'; }
  // Joueurs par équipe : 1 en 1c1, 2 en 2c2, 3 en 3c3
  get teamSize() { return (CONFIG.match.players[this.mode] ?? 2) / 2; }
  // 2c2, 3c3 : chacun choisit son équipe dans le salon, l'hôte lance la partie
  get teamMode() { return this.teamSize > 1; }

  // ================= Côté hôte =================

  // L'hôte choisit le mode en créant la partie (et le mode solo est un 1c1)
  setMode(mode) {
    this.mode = mode;
    teams.clear();
    teams.set(this.myId, this.teamMode ? null : 'A');
    names.clear();
    this.keepMyName();
  }

  // Un invité vient d'arriver
  playerJoined(id) {
    if (!this.isAuthority()) return;
    teams.set(id, this.teamMode ? null : (membersOf('A').length ? 'B' : 'A'));
    this.broadcastLobby();
    this.tryStart();
  }

  // Un joueur veut rejoindre une équipe (2c2, 3c3 : dans le salon)
  assignTeam(id, team) {
    if (!this.isAuthority() || !this.teamMode || this.phase !== 'waiting') return;
    if (!TEAM_INFO[team] || teamOf(id) === team || membersOf(team).length >= this.teamSize) return;
    teams.set(id, team);
    this.broadcastLobby();
  }

  // 2c2, 3c3 : on peut lancer quand les deux équipes sont complètes (2 ou 3 joueurs chacune)
  get canStart() {
    return this.teamMode && membersOf('A').length === this.teamSize && membersOf('B').length === this.teamSize;
  }

  broadcastLobby() {
    const msg = { t: 'lobby', mode: this.mode, teams: Object.fromEntries(teams), names: Object.fromEntries(names) };
    if (this.net.connected) this.net.send(msg);
    this.applyLobby(msg);
  }

  // 1c1 : la partie démarre toute seule dès que l'adversaire est là
  tryStart() {
    if (!this.isAuthority() || this.phase !== 'waiting' || this.teamMode) return;
    if (this.playerCount() < CONFIG.match.players['1v1']) return;
    this.startPick();
  }

  // 2c2, 3c3 : bouton "Lancer la partie" de l'hôte
  startGame() {
    if (!this.isAuthority() || this.phase !== 'waiting' || !this.canStart) return;
    this.startPick();
  }

  startPick() {
    this.round++;
    this.broadcastPhase('pick', this.solo ? 0 : CONFIG.match.pickTime); // entraînement : pas de compte à rebours
  }

  // Entraînement : bouton « Lancer l'entraînement » de l'écran de choix
  launchTraining() {
    if (!this.solo || this.phase !== 'pick') return;
    this.broadcastPhase('play', 0);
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
    names.delete(id);
    this.picks.delete(id);
    this.clearScores();
    this.broadcastPhase('waiting', 0);
    this.broadcastLobby();
  }

  update() {
    if (!this.isAuthority() || this.timeLeft > 0) return;
    if (this.phase === 'pick' && !this.solo) this.broadcastPhase('play', 0); // entraînement : on attend le bouton
    else if (this.phase === 'roundEnd') this.startPick();
  }

  broadcastPhase(phase, dur, extra = {}) {
    const msg = {
      t: 'phase', phase, dur, round: this.round, mode: this.mode,
      wins: { ...this.wins },
      picks: Object.fromEntries(this.picks),
      teams: Object.fromEntries(teams),
      names: Object.fromEntries(names),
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

  // Le joueur local a changé de nom dans le menu (ou vient d'arriver dans la partie) : on le dit aux autres
  rename(name) {
    if (!this.myId) return; // pas encore dans une partie : le nom servira en arrivant
    this.keepMyName(name);
    if (this.net.connected) this.net.send({ t: 'name', name });
    this.refreshLobby();
  }

  // Mon nom dans la liste (vide : « Joueur N »)
  keepMyName(name = this.ui.myName) {
    if (!this.myId) return;
    if (name) names.set(this.myId, name);
    else names.delete(this.myId);
  }

  handleMessage(msg) {
    if (msg.t === 'phase') this.applyPhase(msg);
    if (msg.t === 'lobby' && !this.isAuthority()) this.applyLobby(msg);
    if (msg.t === 'name') {
      const name = cleanName(msg.name);
      if (name) names.set(msg.id, name);
      else names.delete(msg.id);
      this.refreshLobby();
    }
    if (!this.isAuthority()) return;
    if (msg.t === 'pick') this.picks.set(msg.id, { character: msg.character, weapon: msg.weapon });
    if (msg.t === 'team') this.assignTeam(msg.id, msg.team);
  }

  // Noms envoyés par l'hôte. On garde le sien tel qu'on vient de le taper
  // (l'hôte ne l'a peut-être pas encore reçu).
  takeNames(obj) {
    if (!obj) return;
    setNames(obj);
    this.keepMyName();
  }

  applyLobby(msg) {
    this.mode = msg.mode;
    if (!this.isAuthority()) {
      setTeams(msg.teams);
      this.takeNames(msg.names);
    }
    this.showLobby();
  }

  showLobby() {
    this.ui.showTeams({
      size: this.teamSize, teams: Object.fromEntries(teams), myId: this.myId,
      isHost: this.isAuthority(), canStart: this.canStart,
    });
  }

  // Un nom a changé : on met à jour la liste des équipes si on est dans le salon
  refreshLobby() {
    if (this.phase === 'waiting' && !this.solo && teams.has(this.myId)) this.showLobby();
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
      this.takeNames(msg.names);
    }
    this.ui.setScore(this.wins[this.myTeam] ?? 0, this.wins[this.otherTeam] ?? 0, this.myTeam); // manches gagnées
    const won = this.winner === this.myTeam;

    switch (msg.phase) {
      case 'pick':
        this.resetRound();
        document.exitPointerLock?.();
        this.ui.showPick(this.round, this.myPick, this.solo); // entraînement : bouton au lieu du compte à rebours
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
        this.ui.showDeath(false); // « Éliminé » ne doit pas rester derrière le tableau de fin de partie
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
        if (!this.teamMode) this.ui.setLobbyMessage('En attente de l\'adversaire…');
        break;
    }
    this.ui.setPhaseVisible(msg.phase);
  }

  // Remise à zéro entre deux manches : vie, position, projectiles, capacités, objets posés
  resetRound() {
    this.onReset?.();
    this.combat.reset();
    this.abilities?.reset();
    effects.clear(); // ni fumée, ni éclats, ni marques de la manche d'avant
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

  // Apparence d'un autre joueur : personnage, arme, et en 2c2 / 3c3 repère bleu ou rouge au-dessus de la tête.
  // Appelé au début de chaque manche, et quand un joueur apparaît en cours de manche.
  decorate(id, r) {
    const pick = this.picks.get(id) ?? DEFAULT_PICK;
    r.setCharacter(pick.character);
    r.setWeapon(pick.weapon);
    r.setMarker(this.teamMode ? TEAM_INFO[teamOf(id)]?.color ?? null : null);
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

  // Nom d'un joueur dans le tableau (comme dans le salon) : « Léa », « Joueur 1 (hôte) », « Mannequin »…
  playerName(id) {
    if (this.solo) return id === this.myId ? 'Toi' : 'Mannequin';
    const name = `${nameOf(id)}${id === 'p0' ? ' (hôte)' : ''}`;
    return id === this.myId ? `${name}, toi` : name;
  }

  // Coéquipiers encore en vie (pour la caméra du joueur éliminé en 2c2 et 3c3)
  aliveTeammates() {
    return [...teams.keys()].filter((id) => id !== this.myId && sameTeam(id, this.myId) && this.combat.alive.get(id) !== false);
  }

  // Appelé à chaque image : compte à rebours de l'écran de choix (pas en entraînement)
  tick() {
    if (this.phase !== 'pick' || this.solo) return;
    const s = Math.ceil(this.timeLeft);
    this.ui.setPickTimer(s);
    if (s !== this.lastTick && s <= 3 && s > 0) sfx.play('tick'); // bip des 3 dernières secondes
    this.lastTick = s;
  }
}
