// Interface : menu d'accueil (créer / rejoindre), écran de choix, victoire, HUD de combat.

import { CHARACTERS } from './characters.js';
import { WEAPON_LIST, WEAPON_NAMES } from './weapons.js';

const $ = (id) => document.getElementById(id);

const WEAPON_DESC = {
  slingshot: 'Maintenir pour charger · 25 à 80',
  blowgun: '40 dégâts · 1 tir / 0,8 s',
  boomerang: '20 dégâts · revient dans la main',
};

export class UI {
  constructor({ onHost, onJoin, onSolo, onPlay, onChoose, onReady, onRematch }) {
    this.menu = $('menu');
    this.locked = false;
    this.phase = 'waiting';

    $('btn-host').onclick = onHost;
    $('btn-join').onclick = () => {
      const code = $('code-input').value.trim();
      if (code.length < 5) return this.error('Entre le code à 5 caractères.');
      onJoin(code);
    };
    $('code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
    $('btn-solo').onclick = onSolo;
    $('btn-play').onclick = onPlay;
    $('btn-ready').onclick = onReady;
    $('btn-rematch').onclick = () => {
      onRematch();
      $('victory-note').textContent = 'Demande envoyée…';
    };

    // Cartes de l'écran de choix
    for (const [key, ch] of Object.entries(CHARACTERS)) {
      const card = makeCard(`<img src="${ch.portrait}" alt=""><b>${ch.name}</b><span>${ch.abilities.join(' · ')}</span>`);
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
  setNetStatus(text) { $('netstatus').textContent = text; }
  error(text) { $('error').textContent = text; }

  // Le menu "pause" s'affiche quand la souris est libre, sauf sur l'écran de choix ou de victoire
  setLocked(locked) { this.locked = locked; this.refresh(); }
  setPhaseVisible(phase) { this.phase = phase; this.refresh(); }
  refresh() {
    const overlay = this.phase === 'pick' || this.phase === 'victory';
    this.menu.classList.toggle('hidden', this.locked || overlay);
  }

  // ---------- Écran de choix ----------
  showPick(round, pick) {
    $('pick-title').textContent = `Manche ${round}`;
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

  // ---------- Victoire ----------
  showVictory(won, me, them) {
    const t = $('victory-title');
    t.textContent = won ? 'VICTOIRE' : 'DÉFAITE';
    t.className = won ? 'win' : 'lose';
    $('victory-score').textContent = `${me} — ${them}`;
    $('victory-note').textContent = '';
    $('victory').classList.remove('hidden');
  }
  hideVictory() { $('victory').classList.add('hidden'); }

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

  killMessage(text) {
    if (!text) return;
    $('killmsg').textContent = text;
    flash($('killmsg'), 1200);
  }

  showDeath(v) { $('death').classList.toggle('show', v); }

  // list : [{ key:'A', name, state, ready }]
  setAbilities(list) {
    const html = list.map((a) =>
      `<div class="ability${a.ready ? ' ready' : ''}"><kbd>${a.key}</kbd>${a.name}<small>${a.state}</small></div>`).join('');
    if (html !== this._abilitiesHtml) $('abilities').innerHTML = this._abilitiesHtml = html;
  }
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
