// Déroulement d'une partie : choix → manche → fin de manche → choix → … → victoire.
//
// C'est l'HÔTE qui fait avancer les phases et les annonce à tous :
//   phase { phase, dur, round, scores, picks, winner }
//     phase : 'waiting' (attente adversaire) | 'pick' (choix 10 s) | 'play' | 'roundEnd' | 'victory'
//     dur   : durée de la phase en secondes (chacun lance son propre compte à rebours)
//     picks : { id: { character, weapon } } choix de chaque joueur (appliqués au début de 'play')
// Les invités envoient :
//   pick    { character, weapon }   leur choix
//   rematch {}                      "Rejouer" après une victoire

import { CONFIG } from './config.js';
import { DEFAULT_CHARACTER } from './characters.js';
import { sfx } from './audio.js';

const DEFAULT_PICK = { character: DEFAULT_CHARACTER, weapon: 'slingshot' };

export class Match {
  constructor({ net, combat, player, remotes, ui, getRemote, spawnFor, isAuthority, playerCount }) {
    Object.assign(this, { net, combat, player, remotes, ui, getRemote, spawnFor, isAuthority, playerCount });
    this.phase = 'waiting';
    this.round = 0;
    this.deadline = 0;        // fin de la phase en cours (secondes, horloge locale)
    this.picks = new Map();   // id → { character, weapon } (tenu par l'hôte, puis diffusé)
    this.myPick = { ...DEFAULT_PICK };
    this.winner = null;
  }

  get myId() { return this.net.myId; }
  get canAct() { return this.phase === 'play'; }
  get timeLeft() { return Math.max(0, this.deadline - performance.now() / 1000); }

  // ================= Côté hôte =================

  // Lance la partie dès qu'il y a assez de joueurs
  tryStart() {
    if (!this.isAuthority() || this.phase !== 'waiting') return;
    if (this.playerCount() < CONFIG.match.maxPlayers) return;
    this.startPick();
  }

  startPick() {
    this.round++;
    this.broadcastPhase('pick', CONFIG.match.pickTime);
  }

  // Appelé par le combat (sur l'hôte) à chaque élimination
  onKill(victim, killer) {
    if (!this.isAuthority() || this.phase !== 'play') return;
    const score = this.combat.scores.get(killer) ?? 0;
    if (score >= CONFIG.match.killsToWin) {
      this.broadcastPhase('victory', 0, { winner: killer });
    } else {
      this.broadcastPhase('roundEnd', CONFIG.match.roundEndTime, { winner: killer });
    }
  }

  rematch() {
    if (!this.isAuthority()) return;
    this.combat.scores.clear();
    this.round = 0;
    this.startPick();
  }

  // Un joueur est parti : retour en attente
  playerLeft() {
    if (!this.isAuthority()) return;
    this.combat.scores.clear();
    this.round = 0;
    this.broadcastPhase('waiting', 0);
  }

  update() {
    if (!this.isAuthority() || this.timeLeft > 0) return;
    if (this.phase === 'pick') this.broadcastPhase('play', 0);
    else if (this.phase === 'roundEnd') this.startPick();
  }

  broadcastPhase(phase, dur, extra = {}) {
    const msg = {
      t: 'phase', phase, dur, round: this.round,
      scores: Object.fromEntries(this.combat.scores),
      picks: Object.fromEntries(this.picks),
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

  requestRematch() {
    if (this.isAuthority()) this.rematch();
    else this.net.send({ t: 'rematch' });
  }

  handleMessage(msg) {
    if (msg.t === 'phase') this.applyPhase(msg);
    if (!this.isAuthority()) return;
    if (msg.t === 'pick') this.picks.set(msg.id, { character: msg.character, weapon: msg.weapon });
    if (msg.t === 'rematch' && this.phase === 'victory') this.rematch();
  }

  applyPhase(msg) {
    this.phase = msg.phase;
    this.round = msg.round;
    this.deadline = performance.now() / 1000 + msg.dur;
    this.winner = msg.winner ?? null;
    this.combat.scores = new Map(Object.entries(msg.scores));
    if (!this.isAuthority()) this.picks = new Map(Object.entries(msg.picks));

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
        break;

      case 'roundEnd':
        this.ui.banner(this.winner === this.myId ? 'Manche gagnée !' : 'Manche perdue', 2000);
        break;

      case 'victory':
        document.exitPointerLock?.();
        this.ui.showVictory(this.winner === this.myId, this.combat.scores.get(this.myId) ?? 0,
          [...this.combat.scores].filter(([id]) => id !== this.myId).reduce((s, [, n]) => s + n, 0));
        sfx.play(this.winner === this.myId ? 'victory' : 'defeat');
        break;

      case 'waiting':
        this.ui.hidePick();
        this.ui.hideVictory();
        this.resetRound();
        this.ui.setLobbyMessage('En attente de l\'adversaire…');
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

  // Applique les choix : notre arme, l'apparence des adversaires
  applyPicks() {
    const pickOf = (id) => this.picks.get(id) ?? DEFAULT_PICK;
    this.myPick = { ...pickOf(this.myId) };
    this.combat.setWeapon(this.myPick.weapon);
    this.ui.setCharacter(this.myPick.character);
    this.abilities?.setCharacter(this.myPick.character);
    this.combat.viewmodel?.setCharacter(this.myPick.character); // couleur des mains / manches
    for (const [id, r] of this.remotes) r.setCharacter(pickOf(id).character);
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
