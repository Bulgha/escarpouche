// Réseau pair-à-pair avec PeerJS.
//
// Organisation "en étoile" : l'HÔTE est au centre, chaque invité est connecté à lui.
// - En 1c1 : un seul invité.
// - En 2c2 : trois invités, en 3c3 : cinq ; l'hôte relaie les messages entre eux.
// L'hôte fait autorité (vie, dégâts, score, équipes).
//
// Messages échangés (objets JSON avec un champ "t" = type) :
//   welcome { id, slot, mode, room }  hôte → invité : ton identifiant, le mode ('1v1', '2v2' ou '3v3')
//                            et la salle choisie par l'hôte ('realRoom', ou null : la salle habituelle du mode)
//   state   { id, p:[x,y,z], yaw, pitch }  position d'un joueur (20 fois par seconde)
//   leave   { id }           un joueur est parti

import Peer from 'peerjs';
import { CONFIG } from './config.js';

const PREFIX = 'escarpouche-';                 // évite les collisions avec d'autres applis PeerJS
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O ni 1/I pour éviter les confusions

function randomCode(n = 5) {
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

export class Network {
  constructor() {
    this.peer = null;
    this.isHost = false;
    this.myId = null;          // identifiant de joueur dans la partie ("p0", "p1"…)
    this.conns = new Map();    // côté hôte : id joueur → connexion ; côté invité : 'host' → connexion
    this.joining = new Set();  // côté hôte : invités acceptés, dont la connexion n'est pas encore ouverte
    this.nextSlot = 1;
    // Fonctions à brancher depuis main.js
    this.onWelcome = () => {};
    this.onMessage = () => {};
    this.onStatus = () => {};
  }

  // Crée la partie et renvoie (via onStatus) le code à donner à l'ami
  host(mode = '1v1', room = null) {
    this.isHost = true;
    this.myId = 'p0';
    this.mode = mode;
    this.room = room;
    this.maxPlayers = CONFIG.match.players[mode];
    const code = randomCode();
    this.peer = new Peer(PREFIX + code);
    this.peer.on('open', () => {
      this.onStatus('hosting', code);
      this.onWelcome({ id: 'p0', slot: 0, mode, room });
    });
    this.peer.on('connection', (conn) => this.acceptGuest(conn));
    this.peer.on('error', (e) => {
      // Code déjà pris (très rare) : on en tire un autre
      if (e.type === 'unavailable-id') { this.peer.destroy(); this.host(mode, room); return; }
      this.onStatus('error', e.type);
    });
  }

  acceptGuest(conn) {
    // Partie pleine (en comptant ceux qui sont en train d'arriver, s'ils rejoignent en même temps) :
    // on le dit à l'invité, puis on coupe
    if (this.conns.size + this.joining.size >= this.maxPlayers - 1) {
      conn.on('open', () => { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 500); });
      return;
    }
    const slot = this.nextSlot++;
    const id = 'p' + slot;
    this.joining.add(conn);
    // Connexion qui n'aboutit pas en 10 s : on libère sa place
    const giveUp = setTimeout(() => { if (this.joining.delete(conn)) conn.close(); }, 10000);
    conn.on('open', () => {
      clearTimeout(giveUp);
      this.joining.delete(conn);
      this.conns.set(id, conn);
      conn.send({ t: 'welcome', id, slot, mode: this.mode, room: this.room });
      this.onStatus('connected', id);
    });
    conn.on('data', (msg) => {
      msg.id = id; // l'hôte ne fait pas confiance à l'id envoyé par l'invité
      this.onMessage(msg);
      this.relay(msg, id);
    });
    conn.on('close', () => {
      this.joining.delete(conn);
      if (!this.conns.has(id)) return; // jamais arrivé dans la partie : rien à annoncer
      this.conns.delete(id);
      this.onMessage({ t: 'leave', id });
      this.relay({ t: 'leave', id }, id);
      this.onStatus('opponent-left', id);
    });
  }

  // Rejoint une partie avec le code donné par l'hôte
  join(code) {
    this.isHost = false;
    this.peer = new Peer();
    this.peer.on('open', () => {
      const conn = this.peer.connect(PREFIX + code.trim().toUpperCase(), { reliable: true });
      const timeout = setTimeout(() => this.onStatus('error', 'introuvable'), 8000);
      conn.on('open', () => {
        clearTimeout(timeout);
        this.conns.set('host', conn);
        this.onStatus('connected');
      });
      let refused = false; // partie pleine : l'hôte coupe ensuite la connexion, ce n'est pas un départ
      conn.on('data', (msg) => {
        if (msg.t === 'welcome') { this.myId = msg.id; this.mode = msg.mode ?? '1v1'; this.onWelcome(msg); return; }
        if (msg.t === 'full') { refused = true; this.onStatus('error', 'partie pleine'); return; }
        this.onMessage(msg);
      });
      conn.on('close', () => {
        this.conns.delete('host');
        if (!refused) this.onStatus('opponent-left');
      });
    });
    this.peer.on('error', (e) => this.onStatus('error', e.type === 'peer-unavailable' ? 'introuvable' : e.type));
  }

  // Envoie un message à tout le monde (hôte → tous les invités, invité → hôte)
  send(msg) {
    msg.id = this.myId;
    for (const conn of this.conns.values()) if (conn.open) conn.send(msg);
  }

  // Côté hôte : renvoie le message d'un invité aux autres invités (utile en 2c2 et 3c3)
  relay(msg, fromId) {
    for (const [id, conn] of this.conns) if (id !== fromId && conn.open) conn.send(msg);
  }

  get connected() { return this.conns.size > 0; }
}
