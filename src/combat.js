// Combat : tirer, faire voler les projectiles, gérer la vie et les éliminations.
//
// QUI DÉCIDE QUOI ?
// - Chaque joueur gère ses propres tirs : il crée son projectile et prévient les autres ("fire").
// - Tout le monde affiche tous les projectiles.
// - Seul l'HÔTE (l'"autorité") vérifie les touches, retire les points de vie,
//   compte les éliminations, puis l'annonce à tous ("hit", "kill").
//   Ainsi les deux joueurs ne peuvent jamais être en désaccord sur qui a touché qui.
// - L'hôte tient aussi les statistiques de la partie (dégâts infligés, éliminations, morts),
//   montrées à tous dans le tableau de fin de partie (voir match.js).
//
// Messages :
//   fire    { pid, w, o:[x,y,z], d:[x,y,z], c }          un tir (c = charge du lance-pierre, 0..1)
//   hit     { pid, target, by, dmg, hp, blocked }        hôte → tous : un joueur est touché
//                                                        (blocked : arrêté par la pancarte de Mael, 0 dégât)
//   kill    { victim, killer }                           hôte → tous : élimination
//   boom    { pid, p:[x,y,z] }                           hôte → tous : un condensateur explose ici
//
// Condensateur explosif : chacun le voit exploser chez soi (à 1 m du sol, contre le décor),
// mais c'est l'explosion chez l'hôte qui compte : il blesse les adversaires autour (le plus au centre,
// de moins en moins jusqu'à 3 m) et envoie « boom » pour que tous la voient au même endroit
// (utile quand il explose sur quelqu'un : seul l'hôte sait qui il a touché).

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Projectile, WEAPON_NAMES } from './weapons.js';
import { sfx } from './audio.js';
import { effects } from './effects.js';
import { CHARACTERS } from './characters.js';
import { sameTeam, teams } from './teams.js';
import { nameOf } from './names.js';

// Main qui tient l'arme à la 1re personne, vue depuis la caméra (départ du câble coaxial)
const HAND_OFFSET = new THREE.Vector3(0.27, -0.22, -0.62);

// Distance entre un point et le corps d'un joueur (un cylindre debout : rayon r, hauteur h, pieds en `feet`)
function distanceToBody(c, feet, r, h) {
  const across = Math.max(0, Math.hypot(c.x - feet.x, c.z - feet.z) - r);
  const above = c.y < feet.y ? feet.y - c.y : c.y > feet.y + h ? c.y - feet.y - h : 0;
  return Math.hypot(across, above);
}

// Fait dévier une direction au hasard, d'au plus `angle` radians (dans un cône autour d'elle)
function deviate(dir, angle) {
  if (angle <= 0) return;
  const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0); // visée à la verticale
  side.normalize();
  const up = new THREE.Vector3().crossVectors(side, dir).normalize();
  const turn = Math.random() * Math.PI * 2;
  const amount = Math.tan(angle * Math.sqrt(Math.random())); // réparti dans tout le cône
  dir.addScaledVector(side, Math.cos(turn) * amount).addScaledVector(up, Math.sin(turn) * amount).normalize();
}

export class Combat {
  constructor({ scene, colliders, net, player, camera, remotes, ui, isAuthority, canAct }) {
    Object.assign(this, { scene, colliders, net, player, camera, remotes, ui, isAuthority, canAct });
    this.onKill = null; // branché sur match.onKill
    this.projectiles = new Map(); // pid → Projectile
    this.pidCounter = 0;
    // Branchés sur les capacités (main.js) :
    this.canShoot = () => true;      // le joueur local peut-il tirer ? (figé, endormi, pancarte, pipi…)
    this.isInvincible = () => false; // hôte : ce joueur ignore-t-il les dégâts ? (pancarte de Mael)
    this.aimSpread = () => 0;        // écart de visée au hasard, en radians (Tremblement de Gilles)
    this.damageDealt = () => 1;      // hôte : multiplicateur des dégâts d'un tireur (Auto-tremblement : ×2)
    this.damageTaken = () => 1;      // hôte : multiplicateur des dégâts reçus (ligoté à la chaise : ×0,5)
    this.hitKids = () => {};         // hôte : (lanceur, test) fait partir les enfants de Gaspouille touchés

    // État de l'arme du joueur local
    this.weapon = 'slingshot';
    this.cooldown = 0;       // temps avant de pouvoir retirer
    this.charge = 0;         // charge du lance-pierre (0..1)
    this.charging = false;
    this.boomerangOut = null; // pid du boomerang en vol (null = dans la main)
    this.coaxOut = null;      // pid du bout de câble lancé (null = dans la main)
    this.wasMouseDown = false;

    // État tenu par l'hôte
    this.health = new Map(); // id → points de vie
    this.stats = new Map();  // id → { damage, kills, deaths } : dégâts infligés, éliminations, morts (toute la partie)
    this.alive = new Map();  // id → vivant ? (tenu par tout le monde)

    this.ui.setWeapon(WEAPON_NAMES[this.weapon]);
  }

  get myId() { return this.net.myId; }

  setWeapon(w) {
    this.viewmodel?.setWeapon(w); // arme tenue en main (vue à la 1re personne)
    if (this.weapon === w) return;
    this.weapon = w;
    this.charging = false;
    this.charge = 0;
    this.ui.setWeapon(WEAPON_NAMES[w]);
  }

  // ---------------- Boucle ----------------
  update(dt, input) {
    this.updateLocalWeapon(dt, input);
    this.updateProjectiles(dt);
    this.updateHud();
  }

  updateLocalWeapon(dt, input) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    // On ne tire que pendant une manche, et pas si une capacité nous en empêche
    const alive = this.player.alive && this.canAct() && this.canShoot();
    const down = alive && input.locked && input.mouseDown;
    const pressed = down && !this.wasMouseDown;
    const released = !down && this.wasMouseDown;
    this.wasMouseDown = down;

    if (!alive) { this.charging = false; this.charge = 0; return; }

    if (this.weapon === 'slingshot') {
      const W = CONFIG.weapons.slingshot;
      // Clic maintenu : la charge démarre dès que le lance-pierre est prêt
      // (pas besoin de relâcher puis de rappuyer si on a cliqué pendant le rechargement)
      if (down && !this.charging && this.cooldown === 0) { this.charging = true; this.charge = 0; }
      if (this.charging && down) this.charge = Math.min(1, this.charge + dt / W.fullChargeTime);
      if (this.charging && released) {
        this.fire(this.charge);
        this.charging = false;
        this.charge = 0;
        this.cooldown = W.reload;
      }
    } else if (this.weapon === 'blowgun') {
      // Maintenir le clic tire en continu au rythme de l'arme
      if (down && this.cooldown === 0) {
        this.fire(1);
        this.cooldown = CONFIG.weapons.blowgun.fireInterval;
      }
    } else if (this.weapon === 'boomerang') {
      if (pressed && !this.boomerangOut) this.boomerangOut = this.fire(1);
    } else if (this.weapon === 'capacitor' || this.weapon === 'coax') {
      // Comme la sarbacane : maintenir le clic relance dès que l'arme est prête
      if (down && this.cooldown === 0 && !this.coaxOut) {
        const pid = this.fire(1);
        if (this.weapon === 'coax') this.coaxOut = pid;
        this.cooldown = CONFIG.weapons[this.weapon].fireInterval;
      }
    }
  }

  // L'arme a-t-elle quitté la main ? (boomerang en vol, condensateur tout juste lancé,
  // bout du câble parti) — pour l'arme vue à la 1re personne
  get itemOut() {
    if (this.weapon === 'boomerang') return !!this.boomerangOut;
    if (this.weapon === 'coax') return !!this.coaxOut;
    if (this.weapon === 'capacitor') return this.cooldown > CONFIG.weapons.capacitor.fireInterval - 0.7; // un nouveau 0,7 s après
    return false;
  }

  // Tir du joueur local : on crée le projectile ici et on prévient les autres
  fire(charge) {
    const dir = new THREE.Vector3();
    this.camera.updateMatrixWorld(); // direction de visée exacte à l'instant du tir
    this.camera.getWorldDirection(dir);
    deviate(dir, this.aimSpread());  // arme qui tremble : le tir part un peu de travers
    const lift = CONFIG.weapons[this.weapon].lift;
    if (lift) { dir.y += lift; dir.normalize(); } // condensateur : lancé un peu vers le haut, en cloche
    const origin = this.camera.position.clone().addScaledVector(dir, 0.5);
    origin.y -= 0.1;
    const pid = `${this.myId}-${this.pidCounter++}`;
    const msg = {
      t: 'fire', pid, w: this.weapon, c: +charge.toFixed(3),
      o: origin.toArray().map((v) => +v.toFixed(3)),
      d: dir.toArray().map((v) => +v.toFixed(4)),
    };
    if (this.net.connected) this.net.send(msg);
    this.spawnProjectile({ ...msg, id: this.myId });
    return pid;
  }

  spawnProjectile(msg) {
    const p = new Projectile(this.scene, {
      pid: msg.pid, owner: msg.id, weapon: msg.w,
      origin: new THREE.Vector3(...msg.o), dir: new THREE.Vector3(...msg.d),
      charge: Math.max(0, Math.min(1, msg.c)), // l'hôte borne la charge envoyée
    });
    p.boost = this.damageDealt(msg.id); // décidé au moment du tir
    this.projectiles.set(p.pid, p);
    sfx.play(msg.w, p.pos, { strength: msg.w === 'slingshot' ? 0.45 + 0.6 * p.charge : 1 });
    if (msg.id === this.myId) this.viewmodel?.kick(); // recul de l'arme
    this.remotes.get(msg.id)?.playShot(msg.w);        // animation de tir du tireur
  }

  removeProjectile(pid) {
    const p = this.projectiles.get(pid);
    if (!p) return;
    if (p.weapon === 'boomerang') { // revenu dans la main
      this.remotes.get(p.owner)?.weaponBack();
      if (p.caught) sfx.play('catch', p.pos);
    }
    p.dispose();
    this.projectiles.delete(pid);
    if (pid === this.boomerangOut) this.boomerangOut = null;
    if (pid === this.coaxOut) this.coaxOut = null;
  }

  updateProjectiles(dt) {
    for (const p of this.projectiles.values()) {
      const flying = !p.dead;
      if (flying) p.update(dt, this.colliders, this.positionOf(p.owner), p.weapon === 'coax' ? this.handOf(p.owner) : null);
      // Chez l'hôte : a-t-il touché quelqu'un en chemin, même s'il a fini dans un mur pendant cette même image ?
      const hit = flying && (!p.dead || p.hitWorld) && this.isAuthority() && this.canAct() && this.checkHits(p);
      if (p.dead && p.exploded) this.explode(p);
      else if (p.dead && p.hitWorld && !hit) p.strike(); // impact contre le décor : éclats, marque, fléchette plantée
      if (p.dead) this.removeProjectile(p.pid);
    }
  }

  // Un projectile a touché quelqu'un (ou un enfant de Gaspouille) : il s'arrête… chacun à sa façon
  stopProjectile(p, target = null) {
    if (p.weapon === 'boomerang') { // il repart vers son lanceur
      if (target) p.hitTargets.add(target);
      p.turnBack();
    } else if (p.weapon === 'coax') p.retract(); // le câble revient dans la main
    else if (p.weapon === 'capacitor') p.detonate(); // il explose
    else this.removeProjectile(p.pid);
  }

  // ---------------- Condensateur explosif ----------------
  // L'explosion se voit chez tout le monde ; chez l'hôte, elle blesse aussi les adversaires autour
  explode(p) {
    const W = CONFIG.weapons.capacitor;
    const c = p.pos.clone();
    this.blastEffect(c);
    if (!this.isAuthority() || !this.canAct()) return;
    if (this.net.connected) this.net.send({ t: 'boom', pid: p.pid, p: c.toArray().map((v) => +v.toFixed(2)) });
    const { hitRadius, hitHeight } = CONFIG.combat;
    for (const id of this.allPlayerIds()) {
      if (sameTeam(id, p.owner) || this.alive.get(id) === false) continue; // pas de tir allié, pas le lanceur
      const feet = this.positionOf(id);
      if (!feet) continue;
      // Tous les dégâts au centre, de moins en moins en s'éloignant, 0 à 3 m (distance jusqu'au corps)
      const d = distanceToBody(c, feet, hitRadius, hitHeight);
      const dmg = Math.round(W.damage * Math.max(0, 1 - d / W.blastRadius) * p.boost);
      if (dmg > 0) this.applyDamage(id, dmg, p.owner, p.pid);
    }
    const K = CONFIG.characters.gaspouille.kid;
    this.hitKids(p.owner, (feet) => distanceToBody(c, feet, K.radius, K.height) < W.blastRadius);
  }

  // Éclair bleuté, vapeur, étincelles, lambeaux d'aluminium et de papier jusqu'à 3 m
  blastEffect(c) {
    effects.capacitorBlast(c, CONFIG.weapons.capacitor.blastRadius);
    sfx.play('capBoom', c);
  }

  // Position (pieds) d'un joueur, vue de cette machine
  positionOf(id) {
    if (id === this.myId) return this.player.position;
    return this.remotes.get(id)?.latestPos ?? null;
  }

  // Position de la main d'un joueur (d'où part le câble coaxial)
  handOf(id) {
    if (id === this.myId) return this.viewmodel?.visible ? this.viewmodel.hand : this.camera.localToWorld(HAND_OFFSET.clone());
    const r = this.remotes.get(id);
    if (!r?.group.visible) return null;
    return r.parts.hand.getWorldPosition(new THREE.Vector3());
  }

  allPlayerIds() {
    return [this.myId, ...this.remotes.keys()];
  }

  // ---------------- Autorité (hôte uniquement) ----------------
  // Renvoie true si quelqu'un est touché
  checkHits(p) {
    if (p.harmless) return false; // câble qui revient dans la main
    let hit = false;
    for (const id of this.allPlayerIds()) {
      // On ne se touche pas soi-même, ni ses coéquipiers (2c2, 3c3 : pas de tir allié)
      if (sameTeam(id, p.owner) || p.hitTargets.has(id) || this.alive.get(id) === false) continue;
      const pos = this.positionOf(id);
      if (!pos || !p.hitsPlayer(pos)) continue;

      // Le condensateur explose au contact : l'explosion blesse tout le monde autour (voir explode)
      if (p.weapon === 'capacitor') { p.detonate(); return true; }
      p.hitTargets.add(id);
      hit = true;
      if (this.isInvincible(id)) { // Mael derrière sa pancarte : le tir s'arrête sans dégâts
        const hp = this.health.get(id) ?? CONFIG.player.maxHealth;
        this.broadcast({ t: 'hit', pid: p.pid, target: id, by: p.owner, dmg: 0, hp, blocked: true });
        return true;
      }
      const killed = this.applyDamage(id, p.damage, p.owner, p.pid);
      if (killed || p.weapon !== 'boomerang') return true; // un caillou, une fléchette, un coup de câble : une seule fois
      p.turnBack();                                          // le boomerang rebondit et repart vers son lanceur
    }
    // Il a fini dans un mur, mais un enfant de Gaspouille était sur le chemin
    const K = CONFIG.characters.gaspouille.kid;
    if (p.hitWorld && !hit) hit = this.hitKids(p.owner, (feet) => p.hitsBody(feet, K.radius, K.height));
    return hit;
  }

  // Retire des PV (hôte uniquement). Utilisé par les projectiles ET les capacités.
  // Renvoie true si la cible est éliminée.
  applyDamage(target, dmg, by, pid = null) {
    if (!this.isAuthority() || !this.canAct() || this.alive.get(target) === false) return false;
    if (this.isInvincible(target)) return false; // pancarte de Mael levée
    dmg *= this.damageTaken(target);             // ligoté à la chaise : 2 fois moins
    const before = this.health.get(target) ?? CONFIG.player.maxHealth;
    const hp = Math.max(0, before - dmg);
    this.health.set(target, hp);
    this.addStat(by, 'damage', before - hp);     // dégâts vraiment infligés (pas plus que les PV restants)
    this.broadcast({ t: 'hit', pid, target, by, dmg, hp });
    if (hp > 0) return false;
    this.addStat(by, 'kills', 1);
    this.addStat(target, 'deaths', 1);
    this.broadcast({ t: 'kill', victim: target, killer: by });
    this.onKill?.(target, by); // la manche se termine peut-être (voir match.js)
    return true;
  }

  // Statistiques de la partie (hôte uniquement)
  addStat(id, key, n) {
    if (id == null) return;
    const s = this.stats.get(id) ?? { damage: 0, kills: 0, deaths: 0 };
    s[key] += n;
    this.stats.set(id, s);
  }

  // Envoie à tous les autres ET applique chez soi
  broadcast(msg) {
    if (this.net.connected) this.net.send(msg);
    this.handleMessage({ ...msg, id: this.myId });
  }

  // ---------------- Messages reçus ----------------
  handleMessage(msg) {
    switch (msg.t) {
      case 'fire':
        if (msg.id !== this.myId) this.spawnProjectile(msg);
        break;

      case 'boom': { // l'hôte : le condensateur explose ici (s'il n'a pas déjà explosé chez nous)
        const p = this.projectiles.get(msg.pid);
        if (!p || msg.id === this.myId) break;
        this.blastEffect(new THREE.Vector3(...msg.p));
        this.removeProjectile(msg.pid);
        break;
      }

      case 'hit': {
        const p = this.projectiles.get(msg.pid);
        const at = p?.pos.clone();
        if (p) this.stopProjectile(p, msg.target);
        if (msg.blocked) { // arrêté par la pancarte de Mael : aucun dégât
          // (pas d'éclats chez Mael lui-même : ils lui arriveraient en plein visage)
          if (at && msg.target !== this.myId) effects.cardboard(at, p.vel);
          sfx.play('block', msg.target === this.myId ? null : at ?? null);
          break;
        }
        if (msg.target === this.myId) {
          this.player.health = msg.hp;
          this.ui.flashDamage();
          sfx.play('hurt');
        } else {
          // Poussière de vêtement là où l'adversaire est touché
          const pos = this.positionOf(msg.target);
          const top = CHARACTERS[this.remotes.get(msg.target)?.character]?.top;
          if (pos) effects.hitCloth(at ?? pos.clone().setY(pos.y + 1.2), p?.vel, top);
        }
        if (msg.by === this.myId) { this.ui.hitMarker(msg.hp <= 0); sfx.play('hit'); }
        break;
      }

      case 'kill': {
        // Il part en fumée, dans une dernière décharge
        const pos = this.positionOf(msg.victim);
        if (pos) effects.vanish(pos);
        if (msg.victim === this.myId) sfx.play('death');
        else {
          sfx.play('vanish', pos);
          if (msg.killer === this.myId) sfx.play('kill');
        }
      }
        this.alive.set(msg.victim, false);
        if (msg.victim === this.myId) {
          this.player.alive = false;
          this.player.health = 0;
          // 2c2, 3c3 : si un coéquipier est encore debout, on le regarde jusqu'à la fin de la manche
          const mates = [...teams.keys()].filter((id) => id !== this.myId && sameTeam(id, this.myId) && this.alive.get(id) !== false);
          this.ui.showDeath(true, mates.length ? 'Tu regardes ton coéquipier…' : 'Fin de la manche…');
        } else {
          this.remotes.get(msg.victim)?.setAlive(false);
        }
        // Avec les noms choisis dans le menu (voir names.js)
        const killer = msg.killer && msg.killer !== msg.victim ? nameOf(msg.killer) : null;
        const victim = nameOf(msg.victim);
        this.ui.notice(
          msg.victim === this.myId ? (killer ? `Éliminé par ${killer}` : 'Éliminé')
            : msg.killer === this.myId ? `Tu as éliminé ${victim} !`
              : sameTeam(msg.victim, this.myId) ? `Coéquipier éliminé : ${victim}`
                : killer && sameTeam(msg.killer, this.myId) ? `${killer} a éliminé ${victim}` : '');
        break;
    }
  }

  // Remise à zéro entre deux manches (les statistiques, elles, sont gardées jusqu'à la fin de la partie)
  reset() {
    for (const pid of [...this.projectiles.keys()]) this.removeProjectile(pid);
    this.cooldown = 0;
    this.charge = 0;
    this.charging = false;
    this.boomerangOut = null;
    this.coaxOut = null;
    this.health.clear();
    this.alive.clear();
  }

  updateHud() {
    this.ui.setHealth(this.player.health, CONFIG.player.maxHealth);
    // (le score en haut de l'écran, en manches gagnées, est affiché par match.js)
    let status = '';
    if (this.weapon === 'boomerang') status = this.boomerangOut ? 'en vol…' : 'prêt';
    else if (this.cooldown > 0) status = 'recharge';
    this.ui.setWeaponStatus(status);
    this.ui.setCharge(this.weapon === 'slingshot' ? this.charge : null);
  }
}
