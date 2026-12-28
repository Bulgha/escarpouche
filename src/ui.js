// Interface : menus (accueil, créer, entraînement, réglages, salon, pause), écran de choix, fin de partie,
// affichage en jeu.
//
// Les menus sont posés sur le tableau de la salle, la nuit (voir electric/night.js), et leurs boutons sont des
// fils sous tension (electric/stage.js). Quand ce décor est affiché, il cache entièrement le jeu : `ui.covered`.

import { CHARACTERS } from './characters.js';
import { WEAPON_LIST, WEAPON_NAMES } from './weapons.js';
import { TEAM_INFO } from './teams.js';
import { nameOf, cleanName, loadMyName, saveMyName } from './names.js';
import { settings, setSetting, onSetting } from './settings.js';
import { sfx } from './audio.js';
import { CONFIG } from './config.js';
import { Night } from './electric/night.js';
import { Stage } from './electric/stage.js';
import { Wave } from './electric/wave.js';
import { planSvg } from './electric/plans.js';

const $ = (id) => document.getElementById(id);
// Texte choisi par un joueur (son nom) placé dans du HTML : affiché tel quel, jamais interprété
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const WEAPON_DESC = {
  slingshot: '25 à 80 dégâts<br>Maintenir pour charger',
  blowgun: '40 dégâts<br>Un tir toutes les 0,8 s',
  boomerang: '20 dégâts<br>Revient dans la main',
  capacitor: '35 dégâts au centre<br>Lancé en cloche, explose',
  coax: '35 dégâts<br>Coup de fouet à 6 m',
};
const ROOM_NAMES = { arena: 'Salle de TP', bigArena: 'Grande salle', realRoom: 'Vraie salle de TP, 113 et 112' };
// Signal de chaque carte de l'écran de choix (sur les oscilloscopes, et dans le fil sous la carte)
const CHARACTER_SIGNALS = ['square', 'triangle', 'sine', 'damped', 'am', 'serial', 'saw'];
const WEAPON_SIGNALS = ['saw', 'pwm', 'sine', 'charge', 'damped'];

// Les écrans de #menu : page demandée → section affichée
const PAGES = { home: 'lobby', create: 'mode-choice', solo: 'solo-choice', settings: 'settings' };
const VIEWS = ['lobby', 'mode-choice', 'solo-choice', 'settings', 'ingame', 'pause'];

export class UI {
  constructor({ onHost, onJoin, onSolo, onPlay, onChoose, onRematch, onTeam, onStart, onQuit, onRename, onTrain }) {
    this.menu = $('menu');
    this.page = 'home';  // page du menu (voir PAGES)
    this.inGame = false; // une partie est créée, rejointe, ou l'entraînement lancé
    this.locked = false;
    this.paused = false; // Échap pendant une manche
    this.phase = 'waiting';
    this.covered = true; // le décor des menus cache le jeu
    this.fx = {};        // effets affichés à l'écran (figé, endormi, bourré)
    this.unlockedAt = -Infinity; // dernier moment où la souris a été libérée (secondes × 1000)

    // Le décor, les fils sous tension, les jauges
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.night = new Night($('night'), { still });
    this.stage = new Stage({
      root: $('screens'), canvas: $('sparks'), night: this.night, still,
      onSpark: (kind) => sfx.play({ hover: 'wire', arc: 'spark', press: 'relay' }[kind]),
    });
    this.healthWave = new Wave($('health-wave'));
    this.chargeWave = new Wave($('charge-wave'), { kind: 'saw', periods: 12, speed: 2.2, flip: true });
    this.untieWave = new Wave($('untie-wave'), { periods: 14, speed: 1.6 });
    this.untieWave.color = '#ffc98a';
    this.chargeWave.value = this.chargeWave.shown = 0;
    addEventListener('resize', () => { this.stage.resize(); this.healthWave.resize(); this.chargeWave.resize(); });

    // « Ton nom » : gardé par le navigateur à chaque lettre, envoyé aux autres une fois fini
    // (Entrée, ou clic ailleurs)
    const nameBox = $('name-input');
    nameBox.value = loadMyName();
    nameBox.addEventListener('input', () => saveMyName(cleanName(nameBox.value)));
    nameBox.addEventListener('change', () => { nameBox.value = cleanName(nameBox.value); onRename(nameBox.value); });
    nameBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameBox.blur(); });

    // Pages du menu
    $('btn-host').onclick = () => this.go('create');
    $('btn-solo').onclick = () => this.go('solo');
    $('btn-settings').onclick = $('btn-pause-settings').onclick = () => this.go('settings');
    for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => this.go('home');

    // Créer une partie : la salle, les équipes, puis on crée
    this.newGame = { mode: '1v1', real: false };
    $('opt-usual-room').onclick = () => this.setNewGame({ real: false });
    $('opt-real-room').onclick = () => this.setNewGame({ real: true });
    for (const mode of ['1v1', '2v2', '3v3']) $(`btn-${mode}`).onclick = () => this.setNewGame({ mode });
    $('btn-create').onclick = () => onHost(this.newGame.mode, this.newGame.real ? 'realRoom' : null); // null : la salle habituelle du mode
    this.setNewGame({});
    $('btn-start').onclick = onStart;
    this.onTeam = onTeam;
    $('btn-join').onclick = () => {
      const code = $('code-input').value.trim();
      if (code.length < 5) { $('code-input').focus(); return this.error('Entre le code à 5 caractères.'); }
      this.setCode(code.toUpperCase());
      onJoin(code);
    };
    $('code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
    $('code-input').addEventListener('input', () => { this.error(''); this.stage.showSignal(); }); // le code tapé passe sur l'oscilloscope

    // Entraînement : une salle par feuille du tableau
    for (const card of document.querySelectorAll('.room-card')) {
      card.querySelector('.card-plan').innerHTML = planSvg(card.dataset.room);
      card.onclick = () => onSolo(card.dataset.room);
    }
    $('btn-play').onclick = onPlay;
    $('btn-train').onclick = onTrain;     // entraînement : le choix n'a pas de compte à rebours
    $('btn-rematch').onclick = onRematch; // fin de partie : seul l'hôte a ce bouton
    // « Retour au menu » (entraînement : menu pause ; fin de partie) : on demande d'abord confirmation
    $('btn-quit').onclick = () => this.confirmQuit();
    $('btn-leave').onclick = () => this.confirmQuit();
    $('btn-quit-yes').onclick = onQuit;
    $('btn-leave-lobby').onclick = onQuit;
    // « Non, rester » : si la question est venue d'Échap en pleine manche, on reprend le jeu directement
    $('btn-quit-no').onclick = () => {
      this.closeConfirmQuit();
      if (this.resumeOnStay && this.inRound) onPlay();
    };
    $('lobby-code').onclick = () => this.copyCode();
    addEventListener('keydown', (e) => {
      // La touche Échap qui vient de libérer la souris est déjà traitée (voir main.js : onLockChange)
      if (e.key !== 'Escape' || this.locked || performance.now() - this.unlockedAt < 300) return;
      if (!$('confirm-quit').classList.contains('hidden')) this.closeConfirmQuit();
      else if (this.page !== 'home') this.go('home');
      else if (this.solo) this.confirmQuit(this.inRound); // entraînement : Échap propose de retourner au menu
    });

    this.setupSettings();

    // Cartes de l'écran de choix
    Object.entries(CHARACTERS).forEach(([key, ch], i) => {
      const card = makeCard(`${cardArt(ch)}<b>${ch.name}</b><span>${ch.abilities.join('<br>')}</span>`, CHARACTER_SIGNALS[i]);
      card.dataset.kind = 'character';
      card.dataset.value = key;
      card.onclick = () => onChoose('character', key);
      $('pick-characters').append(card);
    });
    WEAPON_LIST.forEach((w, i) => {
      const card = makeCard(`<div class="art"></div><b>${WEAPON_NAMES[w]}</b><span>${WEAPON_DESC[w]}</span>`, WEAPON_SIGNALS[i]);
      card.classList.add('weapon');
      card.dataset.kind = 'weapon';
      card.dataset.value = w;
      card.onclick = () => onChoose('weapon', w);
      $('pick-weapons').append(card);
    });
    this.refresh();
  }

  // À chaque image : jauges de vie et de charge
  update(dt) {
    if (this.covered) return;
    this.healthWave.update(dt);
    if (this.charging) this.chargeWave.update(dt);
    if (this._untie) this.untieWave.update(dt);
  }

  // Image d'une carte de l'écran de choix : un canevas dessiné par portraits.js
  setCardArt(kind, value, canvas) {
    document.querySelector(`#pick .card[data-kind="${kind}"][data-value="${value}"] .art`)?.replaceChildren(canvas);
  }

  // ---------- Réglages ----------
  setupSettings() {
    const slider = (name, show) => {
      const input = $(`opt-${name}`), refresh = () => {
        input.style.setProperty('--v', `${(100 * (settings[name] - input.min)) / (input.max - input.min)}%`);
        $(`out-${name}`).textContent = show(settings[name]);
      };
      input.value = settings[name];
      input.addEventListener('input', () => { setSetting(name, +input.value); refresh(); });
      refresh();
    };
    slider('volume', (v) => `${v} %`);
    slider('sensitivity', (v) => `${v} %`);
    $('opt-volume').addEventListener('change', () => sfx.play('spark')); // pour entendre le volume choisi
    for (const name of ['electric', 'counter']) {
      const box = $(`opt-${name}`);
      box.checked = !!settings[name];
      box.addEventListener('change', () => { setSetting(name, box.checked ? 1 : 0); sfx.play('relay'); });
    }
    $('opt-invert-y').addEventListener('change', () => sfx.play('relay'));
    const power = () => { this.stage.arcs.power = settings.electric; };
    onSetting((name) => name === 'electric' && power());
    power();
    // Les touches dessinées s'allument quand on appuie dessus
    const light = (code, on) => { for (const k of document.querySelectorAll(`#settings kbd[data-key="${code}"]`)) k.classList.toggle('on', on); };
    addEventListener('keydown', (e) => { if (this.page === 'settings') light(e.key.toLowerCase() === 'm' ? 'KeyM' : e.code.replace('Numpad', 'Digit'), true); });
    addEventListener('keyup', (e) => light(e.key.toLowerCase() === 'm' ? 'KeyM' : e.code.replace('Numpad', 'Digit'), false));
    addEventListener('mousedown', (e) => { if (this.page === 'settings' && e.button === 0) light('Mouse0', true); });
    addEventListener('mouseup', () => light('Mouse0', false));
  }

  // ---------- Menu ----------
  go(page) {
    this.page = page;
    this.error('');
    this.refresh();
  }

  // Choix de l'écran « Créer une partie », et plan de la salle correspondante
  setNewGame(change) {
    Object.assign(this.newGame, change);
    const { mode, real } = this.newGame, room = real ? 'realRoom' : CONFIG.match.rooms[mode] ?? 'arena';
    const check = (id, on) => $(id).setAttribute('aria-checked', on);
    check('opt-usual-room', !real);
    check('opt-real-room', real);
    for (const m of ['1v1', '2v2', '3v3']) check(`btn-${m}`, m === mode);
    $('plan-name').textContent = ROOM_NAMES[room];
    $('plan').innerHTML = planSvg(room, CONFIG.match.players[mode] / 2);
  }

  showInGame(html) {
    this.inGame = true;
    this.page = 'home';
    $('lobby-msg').innerHTML = html;
    this.error('');
    this.refresh();
  }

  setLobbyMessage(html) { $('lobby-msg').innerHTML = html; }
  get myName() { return cleanName($('name-input').value); } // vide : « Joueur N »
  setNetStatus(text) { $('netstatus').textContent = text; }
  // Sous le menu d'accueil, ou sous le code dans le salon
  error(text) {
    $('error').textContent = text;
    if (text && this.inGame) $('lobby-msg').innerHTML = `<span class="error">${escapeHtml(text)}</span>`;
  }

  // Le menu s'affiche dans le salon, et en pause (Échap) pendant une manche.
  // En début de manche, si le navigateur n'a pas pu reprendre la souris tout seul,
  // on affiche seulement "Clique pour viser" (un clic n'importe où suffit).
  setLocked(locked) {
    this.locked = locked;
    if (locked) { this.paused = false; this.page = 'home'; }
    else this.unlockedAt = performance.now();
    this.refresh();
  }
  setPaused(paused) { this.paused = paused; this.refresh(); }
  setPhaseVisible(phase) { this.phase = phase; if (phase !== 'play' && phase !== 'roundEnd') this.paused = false; this.refresh(); }
  get inRound() { return this.phase === 'play' || this.phase === 'roundEnd'; }
  refresh() {
    const picking = this.phase === 'pick', ended = this.phase === 'victory';
    const menu = !this.locked && !picking && !ended && (!this.inRound || this.paused);
    const paused = menu && this.inRound;
    const view = this.page !== 'home' ? PAGES[this.page] : paused ? 'pause' : this.inGame ? 'ingame' : 'lobby';
    this.menu.classList.toggle('hidden', !menu);
    this.menu.classList.toggle('paused', paused);
    for (const id of VIEWS) $(id).classList.toggle('hidden', id !== view || (paused && !!this.asking)); // « Retourner au menu ? » prend la place
    $('click-hint').classList.toggle('show', this.inRound && !this.locked && !this.paused && !this.dead);
    $('btn-quit').classList.toggle('hidden', !this.solo); // entraînement : retour au menu d'accueil

    // Le décor : devant le titre à l'accueil, face au tableau pour le reste ; en jeu, plus rien à dessiner
    this.covered = picking || ended || (menu && !paused);
    $('backdrop').classList.toggle('hidden', !this.covered);
    this.night.word = ended ? (this.won ? 'win' : 'lose') : 'title'; // ce que le fil lumineux écrit sur le mur
    const look = ended ? 'end' : menu && view === 'lobby' ? 'home' : 'board';
    if (look !== this.look) this.stage.arcs.pulses = []; // le courant qui parcourait le titre
    this.night.look(this.look = look);
    this.night.sign(this.covered && look === 'board' ? document.querySelector('.view:not(.hidden) .sign, #pick:not(.hidden) .sign') : null);
    if (menu || this.covered || this.asking) this.stage.start();
    else this.stage.rest();
  }

  setSolo(solo) { this.solo = solo; this.refresh(); }

  // Fenêtre « Retourner au menu ? » (« Non, rester » est choisi par défaut).
  // resumeOnStay : « Non, rester » relance aussi le jeu (question posée par Échap en pleine manche)
  confirmQuit(resumeOnStay = false) {
    this.resumeOnStay = resumeOnStay;
    this.asking = true;
    $('confirm-quit').classList.remove('hidden');
    $('btn-quit-no').focus();
    this.refresh();
  }
  closeConfirmQuit() {
    this.asking = false;
    $('confirm-quit').classList.add('hidden');
    this.refresh();
  }

  // Salon : 1c1 (rien à choisir), 2c2 ou 3c3 (deux équipes de `size` joueurs, au choix), une équipe par feuille
  showTeams({ size, teams, myId, isHost, canStart }) {
    const teamMode = size > 1;
    $('btn-start').classList.toggle('hidden', !teamMode || !isHost);
    $('btn-start').disabled = !canStart;
    const label = (id) => `${escapeHtml(nameOf(id))}<small>${[id === 'p0' && 'hôte', id === myId && 'toi'].filter(Boolean).join(', ')}</small>`;
    const ids = Object.keys(teams).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)));
    for (const team of ['A', 'B']) {
      const { name } = TEAM_INFO[team], members = ids.filter((id) => teams[id] === team), here = teams[myId] === team;
      const slots = Array.from({ length: size }, (_, i) => members[i]);
      const box = $(`team-${team}`);
      box.innerHTML = `<h3>${name}<span>${members.length} sur ${size}</span></h3>
        <ul>${slots.map((id) => (id ? `<li class="${id === myId ? 'me' : ''}">${label(id)}</li>` : '<li class="free">Place libre</li>')).join('')}</ul>`;
      if (!teamMode) continue;
      const btn = document.createElement('button');
      btn.className = 'row main';
      btn.dataset.signal = team === 'A' ? 'sine' : 'triangle';
      btn.textContent = here ? 'Tu es ici' : members.length >= size ? 'Équipe complète' : `Rejoindre les ${name}`;
      btn.disabled = here || members.length >= size;
      btn.onclick = () => this.onTeam(team);
      box.append(btn);
    }
    if (!teamMode) return;
    const waiting = ids.filter((id) => !teams[id]).map((id) => `<b>${escapeHtml(nameOf(id))}</b>`);
    this.setLobbyMessage(`${ids.length} joueur${ids.length > 1 ? 's' : ''} sur ${size * 2}<br>` +
      (waiting.length ? `Sans équipe : ${waiting.join(', ')}<br>` : '') +
      (canStart ? (isHost ? 'Tout le monde est prêt.' : 'En attente du lancement par l\'hôte…')
        : `Il faut ${size === 3 ? 'trois' : 'deux'} joueurs dans chaque équipe.`));
  }
  setCode(code) { $('lobby-code').textContent = code; }
  async copyCode() {
    try {
      await navigator.clipboard.writeText($('lobby-code').textContent);
      $('code-label').textContent = 'Code copié';
      setTimeout(() => { $('code-label').textContent = 'Code de la partie'; }, 1500);
    } catch { /* presse-papiers refusé : le code reste affiché */ }
  }

  // ---------- Écran de choix ----------
  // training : entraînement, pas de compte à rebours mais le bouton « Lancer l'entraînement »
  showPick(round, pick, training = false) {
    $('pick-title').textContent = training ? 'Entraînement' : `Manche ${round}`;
    $('pick-timer').classList.toggle('hidden', training);
    $('btn-train').classList.toggle('hidden', !training);
    $('pick-note').textContent = training
      ? 'Prends le temps de lire les capacités. Échap : retour au menu.'
      : 'Sans choix, tu gardes ton personnage et ton arme précédents.';
    this.setPickSelection(pick);
    $('pick').classList.remove('hidden');
  }
  hidePick() { $('pick').classList.add('hidden'); }
  setPickTimer(s) { $('pick-timer').textContent = s; }
  setPickSelection(pick) {
    for (const card of document.querySelectorAll('#pick .card')) {
      card.classList.toggle('selected', pick[card.dataset.kind] === card.dataset.value);
    }
  }

  // ---------- Fin de partie ----------
  // me / them : manches gagnées par mon équipe / l'équipe adverse
  // rows : [{ team, me, name, character, damage, kills, deaths }] une ligne par joueur
  // canReplay : bouton « Rejouer » (l'hôte seulement ; les autres attendent son choix)
  showVictory({ won, me, them, rows, canReplay }) {
    const t = $('victory-title');
    t.textContent = won ? 'Victoire' : 'Défaite'; // lu à voix haute ; à l'écran, c'est le fil lumineux du mur
    this.won = won;
    $('victory-score').innerHTML = `${+me}<small>à</small>${+them}<small>en manches gagnées</small>`;
    const table = $('victory-stats');
    table.innerHTML = '<thead><tr><th>Joueur</th><th>Personnage</th><th>Dégâts</th><th>Éliminations</th><th>Morts</th></tr></thead>';
    const body = document.createElement('tbody');
    for (const r of rows) {
      const tr = document.createElement('tr');
      tr.classList.toggle('me', !!r.me);
      tr.style.setProperty('--team', TEAM_COLORS[r.team] ?? 'var(--ink)');
      for (const value of [r.name, r.character, r.damage, r.kills, r.deaths]) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      body.append(tr);
    }
    table.append(body);
    $('btn-rematch').classList.toggle('hidden', !canReplay);
    $('victory-note').textContent = canReplay ? '' : 'L\'hôte choisit s\'il relance une partie…';
    $('victory').classList.remove('hidden');
  }
  hideVictory() { $('victory').classList.add('hidden'); }
  setVictoryNote(text) { $('victory-note').textContent = text; }

  // Grand message lumineux en haut de l'écran (« Manche 3 »)
  banner(text, ms) {
    const sign = $('banner').firstElementChild;
    sign.textContent = text;
    sign.style.setProperty('--length', text.length); // un message long s'écrit plus petit
    flash($('banner'), ms);
  }

  // ---------- Affichage en jeu ----------
  setHealth(hp, max) {
    const k = Math.max(0, hp / max);
    if (k < this.healthWave.value) this.healthWave.jolt = 1; // coup reçu : le signal saute
    this.healthWave.value = k;
    this.healthWave.speed = 1.1 + 2.2 * (1 - k); // plus la vie baisse, plus il s'affole
    this.healthWave.color = k > 0.5 ? '#fff3e0' : k > 0.25 ? '#ffc98a' : '#ff8d76';
    $('health').classList.toggle('low', k <= 0.25);
    $('health-text').textContent = Math.ceil(hp);
  }

  // team : mon équipe ('A' ou 'B'), pour la couleur des deux nombres
  setScore(me, them, team = 'A') {
    $('score-me').textContent = me;
    $('score-them').textContent = them;
    $('score-me').style.setProperty('--team', TEAM_COLORS[team] ?? TEAM_COLORS.A);
    $('score-them').style.setProperty('--team', TEAM_COLORS[team === 'B' ? 'A' : 'B']);
  }

  setWeapon(name) { $('weapon-name').textContent = name; }
  setWeaponStatus(text) { $('weapon-status').textContent = text; }
  setCharacter(key) { $('character-name').textContent = CHARACTERS[key]?.name ?? ''; }

  // charge : 0..1, ou null pour cacher la jauge
  setCharge(charge) {
    this.charging = charge !== null;
    $('charge-wave').style.visibility = this.charging ? 'visible' : 'hidden';
    this.chargeWave.value = charge ?? 0;
    this.chargeWave.color = charge >= 1 ? '#ffd9a6' : '#fff3e0';
  }

  // Petite croix quand on touche (rouge si c'est une élimination)
  hitMarker(kill) {
    flash($('hitmarker'), 120);
    $('hitmarker').classList.toggle('kill', kill);
  }

  flashDamage() { flash($('damage-flash'), 100); }

  // Effets des capacités adverses sur l'écran (élément #fx-<nom>) :
  // frozen = figé (Tiers temps), sleep = endormi (GHB), drunk = bourré (Jägerbomb),
  // wig = perruque d'Arthur sur la tête (Cheveux roux)
  setStatus(states) {
    for (const [name, on] of Object.entries(states)) {
      if (this.fx[name] === on) continue;
      this.fx[name] = on;
      // Les mèches de la perruque sont dessinées la première fois qu'on en a besoin
      if (name === 'wig' && on && !$('fx-wig').querySelector('canvas')) $('fx-wig').prepend(drawWigStrands());
      $(`fx-${name}`).classList.toggle('show', on);
    }
  }

  // Fin de séance (Hugues) : consigne sous le viseur (null = cachée), qui clignote si urgent
  // team : 'A' ou 'B' pour l'écrire à la couleur de l'équipe ; sinon, couleur du fil sous tension
  setTask(text, urgent = false, team = null) {
    const key = `${text}|${urgent}|${team}`;
    if (key === this._task) return;
    this._task = key;
    const el = $('task');
    el.textContent = text ?? '';
    el.style.setProperty('--task-color', TEAM_COLORS[team] ?? 'var(--warm)');
    el.classList.toggle('show', !!text);
    el.classList.toggle('urgent', !!text && urgent);
  }

  // Ligoté à une chaise : le signal monte à chaque clic et redescend tout seul.
  // state : { progress: 0..1, left: secondes avant d'être libéré de toute façon }, ou null pour la cacher
  setUntie(state) {
    const key = state ? `${Math.round(state.progress * 100)}|${Math.max(0, Math.ceil(state.left))}` : '';
    if (key === this._untie) return;
    this._untie = key;
    $('untie').classList.toggle('show', !!state);
    if (!state) return;
    const k = Math.max(0, Math.min(1, state.progress));
    this.untieWave.value = k;
    $('untie-pct').textContent = `${Math.round(k * 100)} %`;
    $('untie-text').textContent = `Libéré dans ${Math.max(0, Math.ceil(state.left))} s au plus tard`;
  }

  // Le signal sursaute à chaque clic
  untieClick() { this.untieWave.jolt = 0.8; }

  // Bave sur l'écran de Mael (Tiers temps) pendant `ms` millisecondes
  drool(ms) {
    const el = $('fx-drool');
    el.classList.remove('show');
    void el.offsetWidth; // relance l'animation depuis le début
    el.style.setProperty('--d', `${ms}ms`);
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), ms);
  }

  // Question de merde (Victor) : la question et ses deux réponses (touches 1 et 2)
  showQuestion(text, answers) {
    $('q-text').textContent = text;
    const list = $('q-answers');
    list.innerHTML = '';
    answers.forEach((answer, i) => {
      const el = document.createElement('div');
      el.className = 'q-answer';
      el.innerHTML = `<kbd>${i + 1}</kbd>`;
      el.append(answer); // texte brut (pas de HTML)
      list.append(el);
    });
    $('q-note').textContent = `Réponds avec les touches ${answers.map((_, i) => i + 1).join(' ou ')} : mauvaise réponse = vue aplatie`;
    $('question').className = '';
  }
  setQuestionTimer(s) {
    $('q-timer').textContent = `${s} s`;
    $('question').style.setProperty('--left', Math.max(0, (s - 1) / Math.max(1, (this.questionTime ??= s) - 1))); // le fil se consume
  }
  // choice : réponse choisie (-1 = trop tard) ; la bonne réponse s'allume
  questionResult(choice, correct, text, ok) {
    const items = $('q-answers').children;
    items[correct]?.classList.add('right');
    if (choice >= 0 && choice !== correct) items[choice]?.classList.add('wrong');
    $('q-note').textContent = text;
    $('question').classList.add(ok ? 'ok' : 'ko');
  }
  hideQuestion() { $('question').classList.add('hidden'); this.questionTime = null; }

  // Petit message au-dessus du viseur : élimination, action impossible…
  notice(text, ms = 1200) {
    if (!text) return;
    $('killmsg').textContent = text;
    flash($('killmsg'), ms);
  }

  showDeath(v, text = 'Fin de la manche…') {
    this.dead = v;
    $('death').classList.toggle('show', v);
    $('death-text').textContent = text;
    this.refresh();
  }
  setDeathText(text) { $('death-text').textContent = text; } // « Tu regardes Léa… »

  // list : [{ key:'A', name, state, ready }]
  setAbilities(list) {
    const html = list.map((a) =>
      `<div class="ability${a.ready ? ' ready' : ''}"><kbd>${a.key}</kbd>${a.name}<small>${a.state}</small></div>`).join('');
    if (html !== this._abilitiesHtml) $('abilities').innerHTML = this._abilitiesHtml = html;
  }
}

// Couleurs des équipes dans l'interface (plus claires que celles de la 3D, pour être lues sur un fond sombre)
const TEAM_COLORS = { A: 'var(--blue)', B: 'var(--red)' };

// Image d'une carte de personnage : son illustration si elle existe. Sinon portraits.js y met le personnage
// lui-même, photographié devant le tableau.
function cardArt(ch) {
  return `<div class="art" data-wire>${ch.illustration ? `<img src="${ch.illustration}" alt="" onerror="this.remove()">` : ''}</div>`;
}

// Mèches de la perruque d'Arthur, vues par celui qui la porte : une frange en haut de l'écran
// et deux rideaux de cheveux sur les côtés. Le milieu de l'écran reste visible.
function drawWigStrands() {
  const W = 1280, H = 720;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const colors = ['#f08a3c', '#c4521d', '#e2743a', '#a8441a', '#d9541e', '#b8481b'];
  const rand = (a, b) => a + Math.random() * (b - a);
  g.lineCap = 'round';
  // Une mèche : une courbe épaisse d'un point à un autre
  const strand = (x0, y0, x1, y1, bend, width, color) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) / 2 + bend, (y0 + y1) / 2, x1, y1);
    g.stroke();
  };
  // Fond plein sous les mèches, pour qu'on ne voie pas au travers
  g.fillStyle = '#a8441a';
  g.fillRect(0, 0, W, H * 0.13);
  g.fillRect(0, 0, W * 0.11, H);
  g.fillRect(W * 0.89, 0, W * 0.11, H);
  // Rideaux sur les côtés : des mèches qui tombent du haut jusqu'en bas de l'écran
  for (let i = 0; i < 520; i++) {
    const left = i % 2 === 0;
    const d = W * 0.22 * Math.pow(Math.random(), 1.5); // distance au bord de l'écran
    const x0 = left ? d - 20 : W - d + 20;
    const x1 = left ? d * rand(0.75, 1.1) - 30 : W - d * rand(0.75, 1.1) + 30;
    strand(x0, rand(-30, H * 0.25), x1, H + 30, rand(-40, 40), rand(4, 11), colors[i % colors.length]);
  }
  // Frange en haut : des mèches plus ou moins longues, en vagues
  for (let i = 0; i < 700; i++) {
    const x = rand(-30, W + 30);
    const wave = Math.sin(x * 0.012) * 0.04 + Math.sin(x * 0.031 + 2) * 0.025;
    strand(x, -20, x + rand(-35, 35), H * (0.15 + wave + Math.random() * 0.09), rand(-25, 25), rand(4, 10), colors[i % colors.length]);
  }
  // Quelques reflets clairs
  g.globalAlpha = 0.55;
  for (let i = 0; i < 160; i++) {
    if (i % 2 === 0) {
      const x = rand(0, W);
      strand(x, -10, x + rand(-20, 20), H * rand(0.05, 0.16), rand(-15, 15), rand(1.5, 3), '#ffb070');
    } else {
      const d = W * 0.16 * Math.random(), x = i % 4 === 1 ? d : W - d;
      strand(x, rand(0, H * 0.2), x + rand(-20, 20), H * rand(0.5, 1), rand(-30, 30), rand(1.5, 3), '#ffb070');
    }
  }
  return c;
}

function makeCard(html, signal) {
  const el = document.createElement('button');
  el.className = 'card';
  el.dataset.signal = signal;
  el.innerHTML = html;
  return el;
}

// Affiche un élément (classe "show") pendant `ms` millisecondes
function flash(el, ms) {
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms);
}
