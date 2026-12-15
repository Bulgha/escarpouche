// Point d'entrée : crée la scène, la carte, le joueur, le réseau, le combat, et lance la boucle de jeu.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { buildArena } from './map.js';
import { Input } from './input.js';
import { Player, NO_INPUT } from './player.js';
import { Network } from './network.js';
import { RemotePlayer } from './remotePlayer.js';
import { DEFAULT_CHARACTER } from './characters.js';
import { UI } from './ui.js';
import { Combat } from './combat.js';
import { Match } from './match.js';
import { Abilities } from './abilities.js';
import { Viewmodel } from './viewmodel.js';
import { preloadModels } from './models.js';
import { particles } from './effects.js';
import { sfx } from './audio.js';

// Modèles .glb facultatifs (public/models/) : chargés en arrière-plan
preloadModels();

// ---------- Rendu ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202830);

const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.05, 200);
scene.add(camera); // nécessaire pour afficher l'arme tenue en main (accrochée à la caméra)
const viewmodel = new Viewmodel(camera);
particles.init(scene);
sfx.init(camera);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- Lumières ----------
scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(6, 12, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
scene.add(sun);

// ---------- Carte + joueur ----------
const arena = buildArena(scene);
const input = new Input(renderer.domElement);
const player = new Player(camera, arena.colliders, CONFIG.arena.spawns[0]);

// Point d'apparition d'un joueur selon son numéro ("p0" → 0, "p1" → 1…)
const spawnFor = (id) => CONFIG.arena.spawns[parseInt(id.slice(1)) % CONFIG.arena.spawns.length];

// ---------- Réseau ----------
const net = new Network();
const remotes = new Map(); // id → RemotePlayer

function getRemote(id) {
  if (!remotes.has(id)) remotes.set(id, new RemotePlayer(scene, id, DEFAULT_CHARACTER));
  return remotes.get(id);
}

net.onWelcome = ({ id }) => player.respawn(spawnFor(id));

net.onMessage = (msg) => {
  if (msg.id === net.myId) return;
  if (msg.t === 'state') return getRemote(msg.id).pushState(msg);
  if (msg.t === 'leave') {
    remotes.get(msg.id)?.dispose();
    remotes.delete(msg.id);
    return;
  }
  if (msg.t === 'phase' || msg.t === 'pick' || msg.t === 'rematch') return match.handleMessage(msg);
  if (msg.t === 'ability') return abilities.handleMessage(msg);
  combat.handleMessage(msg); // fire, hit, kill
};

net.onStatus = (status, info) => {
  switch (status) {
    case 'hosting':
      ui.showInGame(`Donne ce code à ton ami :<br><b>${info}</b><br>En attente de l'adversaire…`);
      ui.setNetStatus(`Hôte · code ${info} · en attente`);
      break;
    case 'connected':
      ui.setLobbyMessage('Adversaire connecté !');
      ui.setNetStatus(net.isHost ? 'Hôte · adversaire connecté' : 'Connecté à l\'hôte');
      match.tryStart(); // l'hôte lance la première manche
      break;
    case 'opponent-left':
      ui.setLobbyMessage('L\'adversaire s\'est déconnecté.');
      ui.setNetStatus('Adversaire déconnecté');
      match.playerLeft();
      break;
    case 'error':
      ui.error(info === 'introuvable'
        ? 'Partie introuvable : vérifie le code.'
        : `Erreur réseau (${info}).`);
      break;
  }
};

// Envoi régulier de notre position
let sendTimer = 0;
function sendState(dt) {
  if (!net.connected) return;
  sendTimer += dt;
  if (sendTimer < 1 / CONFIG.network.sendRate) return;
  sendTimer = 0;
  const p = player.position;
  net.send({
    t: 'state',
    p: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)],
    yaw: +player.yaw.toFixed(3),
    pitch: +player.pitch.toFixed(3),
  });
}

// ---------- Mode entraînement : pas de réseau, un mannequin qui bouge ----------
let solo = false;
let dummy = null;
function startSolo() {
  solo = true;
  net.myId = 'p0';
  player.respawn(spawnFor('p0'));
  dummy = getRemote('p1');
  match.tryStart();
}
function updateDummy(t) {
  // Le mannequin fait des allers-retours de l'autre côté de la salle
  if (!dummy || !dummy.alive) return;
  dummy.pushState({ p: [Math.sin(t * 0.8) * 6, 0, -7], yaw: Math.PI, pitch: 0 });
}

// ---------- Menu ----------
const ui = new UI({
  onHost: () => { ui.error(''); ui.showInGame('Création de la partie…'); net.host(); },
  onJoin: (code) => { ui.error(''); ui.showInGame('Connexion…'); net.join(code); },
  onSolo: () => { ui.showInGame('Entraînement : un mannequin bouge en face'); startSolo(); },
  onPlay: () => input.lock(),
  onChoose: (kind, value) => match.choose(kind, value),
  onReady: () => input.lock(),
  onRematch: () => match.requestRematch(),
});
input.onLockChange = (locked) => ui.setLocked(locked);
ui.setCharacter('hugues');

// ---------- Combat et manches ----------
const isAuthority = () => net.isHost || solo; // seul l'hôte (ou le mode solo) décide

const combat = new Combat({
  scene, colliders: arena.colliders, net, player, camera, remotes, ui, isAuthority,
  canAct: () => match.canAct,
});

const match = new Match({
  net, combat, player, remotes, ui, getRemote, spawnFor, isAuthority,
  playerCount: () => (solo ? 2 : net.conns.size + 1),
});
combat.onKill = (victim, killer) => match.onKill(victim, killer);
combat.viewmodel = viewmodel;

const abilities = new Abilities({
  scene, colliders: arena.colliders, net, player, camera, remotes, combat, ui, isAuthority,
  canAct: () => match.canAct,
});
match.abilities = abilities;

// ---------- Boucle de jeu ----------
const debug = document.getElementById('debug');
const clock = new THREE.Clock();
let fpsTimer = 0, frames = 0;

function loop() {
  const dt = Math.min(clock.getDelta(), 0.05); // évite les gros sauts si l'onglet a été en pause
  // La physique continue en pause (gravité), mais sans lire les touches.
  // Pendant l'écran de choix et la victoire, on ne bouge pas.
  const frozen = match.phase === 'pick' || match.phase === 'victory';
  player.update(dt, input.locked && !frozen ? input : NO_INPUT);
  sendState(dt);
  updateDummy(clock.elapsedTime);
  for (const r of remotes.values()) r.update(dt);
  match.update();
  match.tick();
  combat.update(dt, input);
  abilities.update(dt, input);
  particles.update(dt);
  sfx.update();
  viewmodel.update(dt, {
    speed: Math.hypot(player.velocity.x, player.velocity.z) * (player.onGround ? 1 : 0.2),
    charge: combat.charge,
    boomerangOut: !!combat.boomerangOut,
    visible: player.alive && match.phase !== 'pick',
  });

  renderer.render(scene, camera);

  frames++;
  fpsTimer += dt;
  if (fpsTimer > 0.5) {
    const p = player.position;
    debug.textContent = `${Math.round(frames / fpsTimer)} FPS · x ${p.x.toFixed(1)} y ${p.y.toFixed(1)} z ${p.z.toFixed(1)}`;
    frames = 0; fpsTimer = 0;
  }
  requestAnimationFrame(loop);
}
loop();

// Accès depuis la console du navigateur pour déboguer
window.game = { scene, player, arena, net, remotes, combat, input, match, camera, abilities, viewmodel, particles, sfx };
