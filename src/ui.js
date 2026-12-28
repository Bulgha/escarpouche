// Interface : menu d'accueil (créer / rejoindre), écran de choix, victoire, HUD de combat.

import { CHARACTERS } from './characters.js';
import { WEAPON_LIST, WEAPON_NAMES } from './weapons.js';
import { TEAM_INFO } from './teams.js';
import { nameOf, cleanName, loadMyName, saveMyName } from './names.js';

const $ = (id) => document.getElementById(id);
// Texte choisi par un joueur (son nom) placé dans du HTML : affiché tel quel, jamais interprété
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const WEAPON_DESC = {
  slingshot: 'Maintenir pour charger · 25 à 80',
  blowgun: '40 dégâts · 1 tir / 0,8 s',
  boomerang: '20 dégâts · revient dans la main',
  capacitor: 'Lancé en cloche · explose : 35 au centre',
  coax: '35 dégâts · coup de fouet à 6 m',
};

export class UI {
  constructor({ onHost, onJoin, onSolo, onPlay, onChoose, onRematch, onTeam, onStart, onQuit, onRename, onTrain }) {
    this.menu = $('menu');
    this.locked = false;
    this.paused = false; // Échap pendant une manche
    this.phase = 'waiting';
    this.fx = {};        // effets affichés à l'écran (figé, endormi, bourré)
    this.unlockedAt = -Infinity; // dernier moment où la souris a été libérée (secondes × 1000)

    // « Ton nom » : gardé par le navigateur à chaque lettre, envoyé aux autres une fois fini
    // (Entrée, ou clic ailleurs)
    const nameBox = $('name-input');
    nameBox.value = loadMyName();
    nameBox.addEventListener('input', () => saveMyName(cleanName(nameBox.value)));
    nameBox.addEventListener('change', () => { nameBox.value = cleanName(nameBox.value); onRename(nameBox.value); });
    nameBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameBox.blur(); });

    // "Créer une partie" affiche le choix de la salle et du mode, puis on crée la partie
    $('btn-host').onclick = () => { $('mode-choice').classList.toggle('hidden'); $('solo-choice').classList.add('hidden'); };
    const chosenRoom = () => ($('opt-real-room').checked ? 'realRoom' : null); // null : la salle habituelle du mode
    $('btn-1v1').onclick = () => onHost('1v1', chosenRoom());
    $('btn-2v2').onclick = () => onHost('2v2', chosenRoom());
    $('btn-3v3').onclick = () => onHost('3v3', chosenRoom()); // sinon dans la grande salle
    $('btn-start').onclick = onStart;
    this.onTeam = onTeam;
    $('btn-join').onclick = () => {
      const code = $('code-input').value.trim();
      if (code.length < 5) return this.error('Entre le code à 5 caractères.');
      onJoin(code);
    };
    $('code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
    // "Entraînement solo" affiche le choix de la salle
    $('btn-solo').onclick = () => { $('solo-choice').classList.toggle('hidden'); $('mode-choice').classList.add('hidden'); };
    $('btn-solo-small').onclick = () => onSolo('arena');
    $('btn-solo-big').onclick = () => onSolo('bigArena');
    $('btn-solo-real').onclick = () => onSolo('realRoom');
    $('btn-play').onclick = onPlay;
    $('btn-train').onclick = onTrain;     // entraînement : le choix n'a pas de compte à rebours
    $('btn-rematch').onclick = onRematch; // fin de partie : seul l'hôte a ce bouton
    // « Retour au menu » (entraînement : menu pause ; fin de partie) : on demande d'abord confirmation
    $('btn-quit').onclick = () => this.confirmQuit();
    $('btn-leave').onclick = () => this.confirmQuit();
    $('btn-quit-yes').onclick = onQuit;
    // « Non, rester » : si la question est venue d'Échap en pleine manche, on reprend le jeu directement
    $('btn-quit-no').onclick = () => {
      this.closeConfirmQuit();
      if (this.resumeOnStay && this.inRound) onPlay();
    };
    addEventListener('keydown', (e) => {
      // La touche Échap qui vient de libérer la souris est déjà traitée (voir main.js : onLockChange)
      if (e.key !== 'Escape' || this.locked || performance.now() - this.unlockedAt < 300) return;
      if (!$('confirm-quit').classList.contains('hidden')) this.closeConfirmQuit();
      else if (this.solo) this.confirmQuit(this.inRound); // entraînement : Échap propose de retourner au menu
    });

    // Cartes de l'écran de choix
    for (const [key, ch] of Object.entries(CHARACTERS)) {
      const card = makeCard(`${cardArt(ch)}<b>${ch.name}</b><span>${ch.abilities.join(' · ')}</span>`);
      card.dataset.kind = 'character';
      card.dataset.value = key;
      card.onclick = () => onChoose('character', key);
      $('pick-characters').append(card);
    }
    for (const w of WEAPON_LIST) {
      const card = makeCard(`<b>${WEAPON_NAMES[w]}</b><span>${WEAPON_DESC[w]}</span>`);
      card.dataset.kind = 'weapon';
      card.dataset.value = w;
      card.onclick = () => onChoose('weapon', w);
      $('pick-weapons').append(card);
    }
  }

  // ---------- Menu ----------
  showInGame(html) {
    $('lobby').classList.add('hidden');
    $('ingame').classList.remove('hidden');
    $('lobby-msg').innerHTML = html;
    this.error('');
  }

  setLobbyMessage(html) { $('lobby-msg').innerHTML = html; }
  get myName() { return cleanName($('name-input').value); } // vide : « Joueur N »
  setNetStatus(text) { $('netstatus').textContent = text; }
  error(text) { $('error').textContent = text; }

  // Le menu s'affiche dans le salon, et en pause (Échap) pendant une manche.
  // En début de manche, si le navigateur n'a pas pu reprendre la souris tout seul,
  // on affiche seulement "Clique pour viser" (un clic n'importe où suffit).
  setLocked(locked) {
    this.locked = locked;
    if (locked) this.paused = false;
    else this.unlockedAt = performance.now();
    this.refresh();
  }
  setPaused(paused) { this.paused = paused; this.refresh(); }
  setPhaseVisible(phase) { this.phase = phase; if (phase !== 'play' && phase !== 'roundEnd') this.paused = false; this.refresh(); }
  get inRound() { return this.phase === 'play' || this.phase === 'roundEnd'; }
  refresh() {
    const overlay = this.phase === 'pick' || this.phase === 'victory';
    this.menu.classList.toggle('hidden', this.locked || overlay || (this.inRound && !this.paused));
    $('click-hint').classList.toggle('show', this.inRound && !this.locked && !this.paused && !this.dead);
    // Pas de bouton "Jouer" dans le salon (la manche démarre toute seule) : seulement "Reprendre" en pause
    $('btn-play').classList.toggle('hidden', !this.inRound);
    $('btn-quit').classList.toggle('hidden', !this.solo); // entraînement : retour au menu d'accueil
  }

  setSolo(solo) { this.solo = solo; this.refresh(); }

  // Fenêtre « Êtes-vous sûr de vouloir retourner au menu ? » (« Non, rester » est choisi par défaut).
  // resumeOnStay : « Non, rester » relance aussi le jeu (question posée par Échap en pleine manche)
  confirmQuit(resumeOnStay = false) {
    this.resumeOnStay = resumeOnStay;
    $('confirm-quit').classList.remove('hidden');
    $('btn-quit-no').focus();
  }
  closeConfirmQuit() { $('confirm-quit').classList.add('hidden'); }

  // Salon : 1c1 (rien à choisir), 2c2 ou 3c3 (deux équipes de `size` joueurs, au choix)
  showTeams({ size, teams, myId, isHost, canStart }) {
    const teamMode = size > 1;
    const box = $('teams');
    box.classList.toggle('hidden', !teamMode);
    $('btn-start').classList.toggle('hidden', !teamMode || !isHost);
    $('btn-start').disabled = !canStart;
    if (!teamMode) return;
    const label = (id) => `${escapeHtml(nameOf(id))}${id === 'p0' ? ' (hôte)' : ''}${id === myId ? ' — toi' : ''}`;
    const ids = Object.keys(teams).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)));
    box.innerHTML = '';
    for (const team of ['A', 'B']) {
      const info = TEAM_INFO[team];
      const members = ids.filter((id) => teams[id] === team);
      const col = document.createElement('div');
      col.className = 'team';
      col.style.setProperty('--team', info.css);
      col.innerHTML = `<h4>${info.name}</h4><ul>${members.map((id) => `<li class="${id === myId ? 'me' : ''}">${label(id)}</li>`).join('')}</ul>`;
      const btn = document.createElement('button');
      btn.textContent = teams[myId] === team ? 'Tu es ici' : 'Rejoindre';
      btn.disabled = teams[myId] === team || members.length >= size;
      btn.onclick = () => this.onTeam(team);
      col.append(btn);
      box.append(col);
    }
    const waiting = ids.filter((id) => !teams[id]);
    const total = ids.length;
    this.setLobbyMessage(`${this._code ? `Code de la partie :<br><b>${this._code}</b><br>` : ''}` +
      `Joueurs : ${total} / ${size * 2}${waiting.length ? ` · sans équipe : ${waiting.map(label).join(', ')}` : ''}<br>` +
      (canStart ? (isHost ? 'Tout le monde est prêt !' : 'En attente du lancement par l\'hôte…')
        : `Il faut ${size === 3 ? 'trois' : 'deux'} joueurs dans chaque équipe.`));
  }
  setCode(code) { this._code = code; }

  // ---------- Écran de choix ----------
  // training : entraînement, pas de compte à rebours mais le bouton « Lancer l'entraînement »
  showPick(round, pick, training = false) {
    $('pick-title').textContent = `Manche ${round}`;
    $('pick-timer').classList.toggle('hidden', training);
    $('btn-train').classList.toggle('hidden', !training);
    $('pick-note').textContent = training
      ? 'Prends le temps de lire les capacités, puis lance l\'entraînement. Échap : retour au menu.'
      : 'Ton choix est validé à la fin du compte à rebours. Sans choix, tu gardes ton personnage et ton arme précédents.';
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
    t.textContent = won ? 'VICTOIRE' : 'DÉFAITE';
    t.className = won ? 'win' : 'lose';
    $('victory-score').textContent = `${me} — ${them}`;
    const table = $('victory-stats');
    table.innerHTML = '<thead><tr><th>Joueur</th><th>Personnage</th><th>Dégâts</th><th>Éliminations</th><th>Morts</th></tr></thead>';
    const body = document.createElement('tbody');
    for (const r of rows) {
      const tr = document.createElement('tr');
      tr.classList.toggle('me', r.me);
      tr.style.setProperty('--team', TEAM_INFO[r.team]?.css ?? '#888');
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

  banner(text, ms) {
    $('banner').textContent = text;
    flash($('banner'), ms);
  }

  // ---------- HUD de combat ----------
  setHealth(hp, max) {
    $('health-fill').style.width = `${(100 * hp) / max}%`;
    $('health-fill').style.background = hp > 50 ? '#2fbf71' : hp > 25 ? '#f0b429' : '#e5484d';
    $('health-text').textContent = Math.ceil(hp);
  }

  setScore(me, them) {
    $('score-me').textContent = me;
    $('score-them').textContent = them;
  }

  setWeapon(name) { $('weapon-name').textContent = name; }
  setWeaponStatus(text) { $('weapon-status').textContent = text; }
  setCharacter(key) { $('character-name').textContent = CHARACTERS[key]?.name ?? ''; }

  // charge : 0..1, ou null pour cacher la jauge
  setCharge(charge) {
    $('charge').style.visibility = charge === null ? 'hidden' : 'visible';
    $('charge-fill').style.width = `${(charge ?? 0) * 100}%`;
  }

  // Petite croix blanche quand on touche (rouge si c'est une élimination)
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
  // color : couleur du cadre et du texte (ex. couleur de l'équipe), jaune si absente
  setTask(text, urgent = false, color = null) {
    const key = `${text}|${urgent}|${color}`;
    if (key === this._task) return;
    this._task = key;
    const el = $('task');
    el.textContent = text ?? '';
    el.style.setProperty('--task-color', color ?? '#ffd23f');
    el.classList.toggle('show', !!text);
    el.classList.toggle('urgent', !!text && urgent);
  }

  // Ligoté à une chaise : barre verticale qui monte à chaque clic et redescend toute seule.
  // state : { progress: 0..1, left: secondes avant d'être libéré de toute façon }, ou null pour la cacher
  setUntie(state) {
    const key = state ? `${Math.round(state.progress * 100)}|${Math.max(0, Math.ceil(state.left))}` : '';
    if (key === this._untie) return;
    this._untie = key;
    $('untie').classList.toggle('show', !!state);
    if (!state) return;
    const k = Math.max(0, Math.min(1, state.progress));
    const fill = $('untie-fill');
    fill.style.height = `${Math.round(k * 100)}%`;
    fill.style.background = `hsl(${Math.round(k * 125)}, 75%, 48%)`; // rouge (loin) → vert (presque libre)
    $('untie-pct').textContent = `${Math.round(k * 100)} %`;
    $('untie-text').textContent = `Clique vite pour te détacher ! (libéré dans ${Math.max(0, Math.ceil(state.left))} s au plus tard)`;
  }

  // Petit sursaut de la barre à chaque clic
  untieClick() {
    const bar = $('untie-bar');
    bar.classList.remove('kick');
    void bar.offsetWidth; // relance l'animation
    bar.classList.add('kick');
  }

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
  setQuestionTimer(s) { $('q-timer').textContent = `${s} s`; }
  // choice : réponse choisie (-1 = trop tard) ; la bonne réponse s'affiche en vert
  questionResult(choice, correct, text, ok) {
    const items = $('q-answers').children;
    items[correct]?.classList.add('right');
    if (choice >= 0 && choice !== correct) items[choice]?.classList.add('wrong');
    $('q-note').textContent = text;
    $('question').classList.add(ok ? 'ok' : 'ko');
  }
  hideQuestion() { $('question').classList.add('hidden'); }

  killMessage(text) {
    if (!text) return;
    $('killmsg').textContent = text;
    flash($('killmsg'), 1200);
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

// Image d'une carte de personnage (format 2:3) : son illustration si elle existe,
// sinon une étiquette à son nom (aussi affichée si l'illustration n'arrive pas à se charger)
function cardArt(ch) {
  const color = `#${ch.color.toString(16).padStart(6, '0')}`;
  const img = ch.illustration ? `<img src="${ch.illustration}" alt="" onerror="this.remove()">` : '';
  return `<div class="art" style="--c: ${color}"><div class="tag"><small>Bonjour, je suis</small>${ch.name}</div>${img}</div>`;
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

function makeCard(html) {
  const el = document.createElement('button');
  el.className = 'card';
  el.innerHTML = html;
  return el;
}

// Affiche un élément (classe "show") pendant `ms` millisecondes
function flash(el, ms) {
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms);
}
