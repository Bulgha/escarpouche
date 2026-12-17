// Combat : tirer, faire voler les projectiles, gérer la vie, les éliminations et le score.
//
// QUI DÉCIDE QUOI ?
// - Chaque joueur gère ses propres tirs : il crée son projectile et prévient les autres ("fire").
// - Tout le monde affiche tous les projectiles.
// - Seul l'HÔTE (l'"autorité") vérifie les touches, retire les points de vie,
//   compte les éliminations et le score, puis l'annonce à tous ("hit", "kill").
//   Ainsi les deux joueurs ne peuvent jamais être en désaccord sur qui a touché qui.
//
// Messages :
//   fire    { pid, w, o:[x,y,z], d:[x,y,z], c }          un tir (c = charge du lance-pierre, 0..1)
//   hit     { pid, target, by, dmg, hp, blocked }        hôte → tous : un joueur est touché
//                                                        (blocked : arrêté par la pancarte de Mael, 0 dégât)
//   kill    { victim, killer, scores:{id:n} }            hôte → tous : élimination

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Projectile, WEAPON_NAMES } from './weapons.js';
import { sfx } from './audio.js';
import { particles } from './effects.js';
import { CHARACTERS } from './characters.js';
import { sameTeam, teams } from './teams.js';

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
    this.aimSpread = () => 0;        // écart de visée au hasard, en radians (Tremblement de Gilles Roux)
    this.damageDealt = () => 1;      // hôte : multiplicateur des dégâts d'un tireur (Auto-tremblement : ×2)
    this.damageTaken = () => 1;      // hôte : multiplicateur des dégâts reçus (ligoté à la chaise : ×0,5)

    // État de l'arme du joueur local
    this.weapon = 'slingshot';
    this.cooldown = 0;       // temps avant de pouvoir retirer
    this.charge = 0;         // charge du lance-pierre (0..1)
    this.charging = false;
    this.boomerangOut = null; // pid du boomerang en vol (null = dans la main)
    this.wasMouseDown = false;

    // État tenu par l'hôte
    this.health = new Map(); // id → points de vie
    this.scores = new Map(); // id → éliminations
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
    }
  }

  // Tir du joueur local : on crée le projectile ici et on prévient les autres
  fire(charge) {
    const dir = new THREE.Vector3();
    this.camera.updateMatrixWorld(); // direction de visée exacte à l'instant du tir
    this.camera.getWorldDirection(dir);
    deviate(dir, this.aimSpread());  // arme qui tremble : le tir part un peu de travers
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
    sfx.play(msg.w, p.pos.clone());
    if (msg.id === this.myId) this.viewmodel?.kick(); // recul de l'arme
    this.remotes.get(msg.id)?.playShot(msg.w);        // animation de tir du tireur
  }

  removeProjectile(pid) {
    const p = this.projectiles.get(pid);
    if (!p) return;
    if (p.weapon === 'boomerang') this.remotes.get(p.owner)?.weaponBack(); // revenu dans la main
    p.dispose();
    this.projectiles.delete(pid);
    if (pid === this.boomerangOut) this.boomerangOut = null;
  }

  updateProjectiles(dt) {
    for (const p of this.projectiles.values()) {
      p.update(dt, this.colliders, this.positionOf(p.owner));
      if (!p.dead && this.isAuthority() && this.canAct()) this.checkHits(p);
      if (p.dead && p.hitWorld) {
        // Impact contre le décor : petits éclats
        particles.burst(p.pos, { color: 0xb0b0b0, count: 8, speed: 3, size: 0.05, life: 0.4 });
        sfx.play('impact', p.pos);
      }
      if (p.dead) this.removeProjectile(p.pid);
    }
  }

  // Position (pieds) d'un joueur, vue de cette machine
  positionOf(id) {
    if (id === this.myId) return this.player.position;
    return this.remotes.get(id)?.latestPos ?? null;
  }

  allPlayerIds() {
    return [this.myId, ...this.remotes.keys()];
  }

  // ---------------- Autorité (hôte uniquement) ----------------
  checkHits(p) {
    for (const id of this.allPlayerIds()) {
      // On ne se touche pas soi-même, ni ses coéquipiers (2c2 : pas de tir allié)
      if (sameTeam(id, p.owner) || p.hitTargets.has(id) || this.alive.get(id) === false) continue;
      const pos = this.positionOf(id);
      if (!pos || !p.hitsPlayer(pos)) continue;

      p.hitTargets.add(id);
      if (this.isInvincible(id)) { // Mael derrière sa pancarte : le tir s'arrête sans dégâts
        const hp = this.health.get(id) ?? CONFIG.player.maxHealth;
        this.broadcast({ t: 'hit', pid: p.pid, target: id, by: p.owner, dmg: 0, hp, blocked: true });
        return;
      }
      const killed = this.applyDamage(id, p.damage, p.owner, p.pid);
      if (killed || p.weapon !== 'boomerang') return; // un caillou / une fléchette ne touche qu'une fois
      p.returning = true;                               // le boomerang repart vers son lanceur
    }
  }

  // Retire des PV (hôte uniquement). Utilisé par les projectiles ET les capacités.
  // Renvoie true si la cible est éliminée.
  applyDamage(target, dmg, by, pid = null) {
    if (!this.isAuthority() || !this.canAct() || this.alive.get(target) === false) return false;
    if (this.isInvincible(target)) return false; // pancarte de Mael levée
    dmg *= this.damageTaken(target);             // ligoté à la chaise : 2 fois moins
    const hp = Math.max(0, (this.health.get(target) ?? CONFIG.player.maxHealth) - dmg);
    this.health.set(target, hp);
    this.broadcast({ t: 'hit', pid, target, by, dmg, hp });
    if (hp > 0) return false;
    this.scores.set(by, (this.scores.get(by) ?? 0) + 1);
    this.broadcast({ t: 'kill', victim: target, killer: by, scores: Object.fromEntries(this.scores) });
    this.onKill?.(target, by); // la manche se termine (voir match.js)
    return true;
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

      case 'hit': {
        const p = this.projectiles.get(msg.pid);
        const at = p?.pos.clone();
        if (p && p.weapon !== 'boomerang') this.removeProjectile(msg.pid);
        if (p && p.weapon === 'boomerang') { p.hitTargets.add(msg.target); p.returning = true; }
        if (msg.blocked) { // arrêté par la pancarte de Mael : aucun dégât
          // (pas d'éclats chez Mael lui-même : ils lui arriveraient en plein visage)
          if (at && msg.target !== this.myId) particles.burst(at, { color: 0xffffff, count: 12, speed: 4 });
          sfx.play('block', msg.target === this.myId ? null : at ?? null);
          break;
        }
        if (msg.target === this.myId) {
          this.player.health = msg.hp;
          this.ui.flashDamage();
          sfx.play('hurt');
        } else {
          // Éclats rouges sur l'adversaire touché
          const pos = this.positionOf(msg.target);
          if (pos) particles.burst(pos.clone().setY(pos.y + 1.2), { color: 0xe5484d, count: 10, speed: 3 });
        }
        if (msg.by === this.myId) { this.ui.hitMarker(msg.hp <= 0); sfx.play('hit'); }
        break;
      }

      case 'kill': {
        // Nuage aux couleurs du personnage éliminé
        const pos = this.positionOf(msg.victim);
        const ch = CHARACTERS[this.remotes.get(msg.victim)?.character];
        if (pos) particles.burst(pos.clone().setY(pos.y + 1), { color: ch?.color ?? 0xffffff, count: 30, speed: 5, size: 0.12, life: 0.9, up: 2 });
        sfx.play(msg.victim === this.myId ? 'death' : msg.killer === this.myId ? 'kill' : 'impact', pos);
      }
        this.alive.set(msg.victim, false);
        for (const [id, n] of Object.entries(msg.scores)) this.scores.set(id, n);
        if (msg.victim === this.myId) {
          this.player.alive = false;
          this.player.health = 0;
          // 2c2 : si un coéquipier est encore debout, on le regarde jusqu'à la fin de la manche
          const mates = [...teams.keys()].filter((id) => id !== this.myId && sameTeam(id, this.myId) && this.alive.get(id) !== false);
          this.ui.showDeath(true, mates.length ? 'Tu regardes ton coéquipier…' : 'Fin de la manche…');
        } else {
          this.remotes.get(msg.victim)?.setAlive(false);
        }
        this.ui.killMessage(
          msg.killer === this.myId ? 'Élimination !'
            : msg.victim === this.myId ? 'Éliminé'
              : sameTeam(msg.victim, this.myId) ? 'Coéquipier éliminé'
                : sameTeam(msg.killer, this.myId) ? 'Ton coéquipier a éliminé un adversaire' : '');
        break;
    }
  }

  // Remise à zéro entre deux manches (les scores, eux, sont gardés)
  reset() {
    for (const pid of [...this.projectiles.keys()]) this.removeProjectile(pid);
    this.cooldown = 0;
    this.charge = 0;
    this.charging = false;
    this.boomerangOut = null;
    this.health.clear();
    this.alive.clear();
  }

  updateHud() {
    this.ui.setHealth(this.player.health, CONFIG.player.maxHealth);
    // Score de mon équipe — score de l'équipe adverse
    let mine = 0, theirs = 0;
    for (const [id, n] of this.scores) {
      if (sameTeam(id, this.myId)) mine += n;
      else theirs += n;
    }
    this.ui.setScore(mine, theirs);

    let status = '';
    if (this.weapon === 'boomerang') status = this.boomerangOut ? 'en vol…' : 'prêt';
    else if (this.cooldown > 0) status = 'recharge';
    this.ui.setWeaponStatus(status);
    this.ui.setCharge(this.weapon === 'slingshot' ? this.charge : null);
  }
}
