// Point d'entrée : crée la scène, la carte, le joueur, le réseau, le combat, et lance la boucle de jeu.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Arena, room } from './map.js';
import { Input } from './input.js';
import { Player, NO_INPUT } from './player.js';
import { Network } from './network.js';
import { RemotePlayer } from './remotePlayer.js';
import { DEFAULT_CHARACTER } from './characters.js';
import { UI } from './ui.js';
import { settings } from './settings.js';
import { Combat } from './combat.js';
import { Match } from './match.js';
import { Abilities } from './abilities.js';
import { Happenings } from './happenings.js';
import { Viewmodel } from './viewmodel.js';
import { preloadModels } from './models.js';
import { effects } from './effects.js';
import { loadProps } from './fx/props.js';
import { initEnvironment } from './fx/environment.js';
import { shake } from './fx/shake.js';
import { Screen } from './fx/screen.js';
import { Rehearsal } from './fx/rehearsal.js';
import { sfx } from './audio.js';
import { teams, teamOf, membersOf } from './teams.js';
import { names, nameOf } from './names.js';
import { Portraits } from './portraits.js';

// Modèles .glb facultatifs (public/models/) : chargés en arrière-plan
preloadModels();
loadProps(); // armes, mains, objets des capacités

// ---------- Rendu ----------
// Réglages sobres en mémoire graphique : avec plusieurs onglets du jeu ouverts sur le même PC
// (pour tester le 2c2), la carte graphique peut saturer et le navigateur coupe l'affichage 3D.
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  // Le navigateur refuse la 3D (souvent après des plantages de la carte graphique) : on l'explique
  const box = document.getElementById('gl-lost');
  box.innerHTML = 'La 3D ne peut pas démarrer : le navigateur l\'a désactivée (mémoire graphique pleine).<br>' +
    'Ferme les onglets du jeu, puis <b>ferme et relance complètement le navigateur</b>.';
  box.classList.add('show');
  document.getElementById('screens').classList.add('hidden');
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);

// Onglet caché depuis 2 s : on rend sa mémoire graphique, on la reprend quand on revient dessus.
// Ainsi seul l'onglet affiché occupe la carte graphique (le jeu, lui, continue de tourner).
let releasedGPU = false, hideTimer = null;
document.addEventListener('visibilitychange', () => {
  clearTimeout(hideTimer);
  if (document.hidden) {
    hideTimer = setTimeout(() => {
      if (!document.hidden || renderer.getContext().isContextLost()) return;
      releasedGPU = true;
      renderer.forceContextLoss();
    }, 2000);
  } else if (releasedGPU) {
    releasedGPU = false;
    renderer.forceContextRestore();
  }
});

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202830);

const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.05, 200);
scene.add(camera);
const viewmodel = new Viewmodel(camera); // mains et arme du joueur
initEnvironment(renderer);
shake.init(camera);
sfx.init(camera);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- Lumières ----------
// Réglages habituels ; une salle peut avoir les siens (`light` dans CONFIG). Appliqués avec la salle, plus bas.
// Le soleil : même direction que (6, 12, 4), mais assez loin pour que toute la grande salle fasse de l'ombre
const LIGHT = { ground: 0x667788, ambient: 1.6, sun: 1.4, sunPosition: [15, 30, 10] };
const sky = new THREE.HemisphereLight(0xffffff);
const sun = new THREE.DirectionalLight(0xffffff);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); // zone couverte par les ombres : réglée selon la salle, plus bas
scene.add(sky, sun);

// ---------- Carte + joueur ----------
// La salle dépend du mode (CONFIG.match.rooms) : la salle de TP, ou la grande salle en 3c3 ;
// l'hôte peut aussi choisir la vraie salle de TP, dans tous les modes
const arena = new Arena({ scene, renderer, camera });
effects.init(scene, camera, arena);
viewmodel.init();
const screen3d = new Screen(renderer, scene, camera, viewmodel);
const roomFor = (mode, choice) => (CONFIG[choice]?.spawns ? choice : CONFIG.match.rooms[mode] ?? 'arena');
arena.onChange = (r) => {
  // Le soleil éclaire la salle de biais : sa zone d'ombres doit déborder un peu de la salle
  const s = Math.max(r.width, r.length) * 0.63;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s });
  sun.shadow.camera.updateProjectionMatrix();
  const light = { ...LIGHT, ...r.light };
  sky.groundColor.set(light.ground);
  sky.intensity = light.ambient;
  sun.intensity = light.sun;
  sun.position.set(...light.sunPosition);
  viewmodel.setLight(light);
  effects.setRoom(r);
  sfx.setRoom(); // chaque salle a son écho
};
arena.use('arena');
const input = new Input(renderer.domElement);
const player = new Player(camera, arena.colliders, room.spawns.A[0]);

// Commandes réduites par les capacités adverses :
// - figé (Tiers temps de Mael), ligoté à une chaise (Fin de séance de Hugues)
//   ou tiré par l'écharpe de Victor : on peut seulement tourner la tête ;
// - endormi (GHB de Gaspouille) : plus rien, les mouvements de souris sont perdus.
const LOOK_ONLY = { isDown: () => false, consumeMouse: () => input.consumeMouse(), get invertY() { return input.invertY; } };
const ASLEEP = { isDown: () => false, consumeMouse: () => { input.consumeMouse(); return { x: 0, y: 0 }; } };
// - bourré (Jägerbomb de Julien) : la souris est inversée, de gauche à droite et de haut en bas.
const drunken = (c) => ({
  isDown: (key) => c.isDown(key),
  consumeMouse: () => { const m = c.consumeMouse(); return { x: -m.x, y: -m.y }; },
  get invertY() { return c.invertY; },
});

// Point d'apparition d'un joueur, selon son équipe et sa place dans l'équipe :
// en 1c1 le 1er point de son équipe, en 2c2 les 2 suivants, en 3c3 les 3.
// Salle non symétrique (swapSides) : les équipes échangent leurs côtés une manche sur deux.
function spawnFor(id) {
  const team = teamOf(id) ?? 'A';
  const order = [[0], [1, 2], [0, 1, 2]][match.teamSize - 1] ?? [0, 1, 2];
  const place = Math.max(0, membersOf(team).sort().indexOf(id));
  const swap = room.swapSides && match.round > 0 && match.round % 2 === 0;
  const side = swap ? { A: 'B', B: 'A' }[team] : team;
  return room.spawns[side][order[place % order.length]];
}

// ---------- Réseau ----------
const net = new Network();
const remotes = new Map(); // id → RemotePlayer

function getRemote(id) {
  if (!remotes.has(id)) {
    const r = new RemotePlayer(scene, id, DEFAULT_CHARACTER);
    remotes.set(id, r);
    match.decorate(id, r); // personnage, arme et équipe déjà connus
  }
  return remotes.get(id);
}

net.onWelcome = ({ id, mode, room: choice }) => {
  if (mode) match.mode = mode;
  arena.use(roomFor(match.mode, choice)); // 3c3 : grande salle, sauf si l'hôte a choisi la vraie salle
  player.respawn(spawnFor(id));
  match.rename(ui.myName); // on donne son nom aux autres
};

const MATCH_MESSAGES = ['phase', 'pick', 'lobby', 'team', 'name'];
net.onMessage = (msg) => {
  if (msg.id === net.myId) return;
  if (msg.t === 'state') return getRemote(msg.id).pushState(msg);
  if (msg.t === 'leave') {
    remotes.get(msg.id)?.dispose();
    remotes.delete(msg.id);
    return;
  }
  if (MATCH_MESSAGES.includes(msg.t)) return match.handleMessage(msg);
  if (msg.t === 'ability') return abilities.handleMessage(msg);
  if (msg.t === 'happening') return happenings.handleMessage(msg);
  combat.handleMessage(msg); // fire, hit, kill
};

const MODE_NAMES = { '1v1': '1c1', '2v2': '2c2', '3v3': '3c3' };
net.onStatus = (status, info) => {
  const teamMode = (CONFIG.match.players[net.mode] ?? 2) > 2; // 2c2, 3c3 : équipes choisies dans le salon
  const modeName = MODE_NAMES[net.mode] ?? '';
  switch (status) {
    case 'hosting':
      ui.setCode(info);
      ui.showInGame(teamMode ? '' : 'Donne ce code à ton ami.<br>En attente de l\'adversaire…');
      ui.setNetStatus(`Hôte · ${modeName} · code ${info}`);
      match.broadcastLobby();
      break;
    case 'connected':
      if (net.isHost) {
        ui.setNetStatus(`Hôte · ${modeName} · ${net.conns.size + 1} joueur(s)`);
        if (!teamMode) ui.setLobbyMessage('Adversaire connecté !');
        match.playerJoined(info); // 1c1 : la première manche démarre ; 2c2, 3c3 : place dans le salon
      } else {
        ui.setLobbyMessage('Connecté !');
        ui.setNetStatus('Connecté à l\'hôte');
      }
      break;
    case 'opponent-left':
      if (net.isHost) {
        ui.setNetStatus(`Hôte · un joueur est parti`);
        if (!teamMode) ui.setLobbyMessage('L\'adversaire s\'est déconnecté.');
        match.playerLeft(info);
      } else {
        ui.setLobbyMessage('L\'hôte a quitté la partie.');
        ui.setVictoryNote('L\'hôte a quitté la partie.'); // si le tableau de fin de partie est affiché
        ui.setNetStatus('Hôte déconnecté');
      }
      break;
    case 'error':
      ui.error(info === 'introuvable' ? 'Partie introuvable : vérifie le code.'
        : info === 'partie pleine' ? 'Cette partie est déjà complète.'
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
let dummyTime = 0;
const dummyShift = new THREE.Vector3(); // écart avec son trajet (tiré par l'écharpe de Victor)
function startSolo(roomKey = 'arena') {
  solo = true;
  ui.setSolo(true); // bouton « Retour au menu » dans le menu pause
  match.solo = true; // tableau de fin de partie : « Toi » contre « Mannequin »
  net.myId = 'p0';
  match.setMode('1v1');
  arena.use(roomKey); // la salle de TP, ou une autre salle pour la visiter
  teams.set('p1', 'B');
  names.set('p1', 'le mannequin'); // « Tu as éliminé le mannequin ! »
  player.respawn(spawnFor('p0'));
  dummy = getRemote('p1');
  match.tryStart();
}
function updateDummy(dt) {
  // Le mannequin fait des allers-retours de l'autre côté de la salle
  if (!dummy || !dummy.alive) { dummyShift.set(0, 0, 0); return; }
  // Figé (Tiers temps) ou endormi (GHB) : il s'arrête. Pendant un happening, il va attendre au bout de la salle
  const waits = happenings.current && Math.sin(dummyTime * 0.8) > 0.8;
  if (!waits && !abilities.isStopped('p1')) dummyTime += dt;
  const path = new THREE.Vector3(Math.sin(dummyTime * 0.8) * room.dummy.swing, 0, room.dummy.z);
  // Attrapé par l'écharpe de Victor : il file vers lui, puis revient tranquillement sur son trajet
  const pull = abilities.victor.pullOf('p1');
  const goal = pull ? pull.to.clone().sub(path).setY(0) : new THREE.Vector3();
  const gap = goal.distanceTo(dummyShift);
  const speed = pull ? CONFIG.characters.victor.scarf.pullSpeed : 2;
  if (gap > 1e-3) dummyShift.lerp(goal, Math.min(1, (speed * dt) / gap));
  dummy.pushState({ p: [path.x + dummyShift.x, pull?.height ?? 0, path.z + dummyShift.z], yaw: Math.PI, pitch: 0 });
}

// ---------- Menu ----------
const ui = new UI({
  onHost: (mode, roomKey) => { // roomKey : 'realRoom' (vraie salle), ou null pour la salle habituelle du mode
    ui.showInGame('Création de la partie…');
    net.host(mode, roomKey);
    match.setMode(mode);
  },
  onJoin: (code) => { ui.showInGame('Connexion…'); net.join(code); },
  onSolo: (roomKey) => {
    ui.showInGame('');
    startSolo(roomKey);
  },
  onPlay: () => input.lock(),
  onChoose: (kind, value) => match.choose(kind, value),
  onRematch: () => match.rematch(), // « Rejouer » (l'hôte seulement)
  onTeam: (team) => match.chooseTeam(team),
  onStart: () => match.startGame(),
  onQuit: () => location.reload(), // entraînement ou fin de partie : on recharge la page pour revenir au menu d'accueil
  onRename: (name) => match.rename(name), // « Ton nom » dans le menu
  onTrain: () => match.launchTraining(),  // « Lancer l'entraînement » (écran de choix)
});
input.onLockChange = (locked) => {
  // Souris libérée pendant une manche = le joueur a appuyé sur Échap : menu pause.
  // En entraînement, Échap propose directement de retourner au menu d'accueil
  // (« Non, rester » reprend la manche).
  if (!locked && ui.inRound) {
    ui.setPaused(true);
    if (solo) ui.confirmQuit(true);
  }
  ui.setLocked(locked);
};
ui.setCharacter('hugues');
const rehearsal = new Rehearsal({ renderer, scene, camera, viewmodel, screen: screen3d }); // chaque effet est préparé avant de servir
const portraits = new Portraits(renderer, (kind, name, canvas) => ui.setCardArt(kind, name, canvas));

// Début de manche sans souris capturée (le navigateur peut le refuser sans clic) :
// un clic n'importe où sur le jeu suffit, pas besoin de bouton.
addEventListener('mousedown', (e) => {
  if (ui.inRound && !input.locked && !ui.paused && !e.target.closest('button, input, label')) input.lock();
});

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
match.onPlay = () => input.lock(); // la manche démarre directement après les 5 s de choix

const abilities = new Abilities({
  scene, colliders: arena.colliders, net, player, camera, remotes, combat, ui, isAuthority,
  canAct: () => match.canAct,
});
match.abilities = abilities;
combat.canShoot = () => abilities.canShoot();             // figé, endormi, ligoté, pancarte levée, pipi…
combat.isInvincible = (id) => abilities.isInvincible(id); // pancarte de Mael
combat.damageDealt = (id) => abilities.gilles.damageFactor(id); // Auto-tremblement de Gilles : ×2
combat.damageTaken = (id) => abilities.hugues.damageFactor(id); // ligoté à la chaise : ×0,5
combat.hitKids = (owner, test) => abilities.gaspouille.hitKids(owner, test); // explosion du condensateur
// Tremblement de Gilles : les tirs partent de travers (écart maximal, en radians)
combat.aimSpread = () => (abilities.shaking ? THREE.MathUtils.degToRad(CONFIG.characters.gilles.tremor.spread) : 0);

// ---------- Happenings (vraie salle) : quelqu'un débarque, tout le monde le regarde ----------
const happenings = new Happenings({
  scene, renderer, camera, player, remotes, colliders: arena.colliders, net, ui, arena, match, abilities, input, isAuthority,
  positionOf: (id) => combat.positionOf(id),
});
match.onReset = () => happenings.reset();

// ---------- 2c2, 3c3 : un joueur éliminé regarde un coéquipier (caméra derrière lui) ----------
let watching = null; // coéquipier regardé (son nom est affiché sous « ÉLIMINÉ »)
function spectate() {
  if (player.alive || match.phase !== 'play') { watching = null; return; }
  const id = match.aliveTeammates()[0];
  const mate = remotes.get(id);
  if (!mate || !mate.group.visible) return;
  if (id !== watching) {
    watching = id;
    ui.setDeathText(`Tu regardes ${nameOf(id)}…`);
  }
  const p = mate.group.position, yaw = mate.group.rotation.y;
  // On recule derrière lui, jusqu'au premier mur ou meuble : rien ne doit le cacher
  const maxX = room.width / 2 - 0.3, maxZ = room.length / 2 - 0.3;
  const eye = new THREE.Vector3();
  for (let d = 0.4; d <= 3.2; d += 0.1) {
    eye.set(p.x + Math.sin(yaw) * d, p.y + 1.2 + d * 0.45, p.z + Math.cos(yaw) * d);
    const outside = Math.abs(eye.x) > maxX || Math.abs(eye.z) > maxZ;
    if (d > 0.4 && (outside || arena.colliders.some((c) => c.containsPoint(eye)))) break;
    camera.position.copy(eye);
  }
  camera.lookAt(p.x, p.y + 1.5, p.z);
}

// ---------- Boucle de jeu ----------
const debug = document.getElementById('debug');
const glLostBox = document.getElementById('gl-lost');
let glLostFor = 0;
const clock = new THREE.Clock();
let countedAt = performance.now(), frames = 0, sinceRender = 0;

function loop() {
  const dt = Math.min(clock.getDelta(), 0.05); // évite les gros sauts si l'onglet a été en pause
  // La physique continue en pause (gravité), mais sans lire les touches.
  // Pendant l'écran de choix et la victoire, on ne bouge pas.
  const waiting = match.phase === 'pick' || match.phase === 'victory';
  let controls = input.locked && !waiting ? input : NO_INPUT;
  if (controls === input && !abilities.canLook()) controls = ASLEEP;
  else if (controls === input && !abilities.canMove()) controls = LOOK_ONLY;
  if ((controls === input || controls === LOOK_ONLY) && abilities.drunk) controls = drunken(controls);
  player.speedFactor = abilities.speedFactor(); // très lent avec la pancarte levée
  abilities.applyPull(dt);                      // attrapé par l'écharpe de Victor : on file vers lui
  happenings.update(dt);                        // la scène en cours avance, et nous tourne la tête
  player.update(dt, happenings.controls(controls));
  spectate();
  happenings.look();
  sendState(dt);
  updateDummy(dt);
  for (const r of remotes.values()) r.update(dt);
  match.update();
  match.tick();
  combat.update(dt, input);
  abilities.update(dt, input);
  happenings.act(abilities.clicks);
  effects.update(dt);
  sfx.update(dt);
  viewmodel.update(dt, {
    speed: Math.hypot(player.velocity.x, player.velocity.z) * (player.onGround ? 1 : 0.2),
    charge: combat.charge,
    itemOut: combat.itemOut, // boomerang en vol, condensateur lancé, bout du câble parti
    // arme rangée : pipi, ligoté… ou happening : les mains ne servent alors qu'à tendre le ruban de scotch
    visible: player.alive && match.phase !== 'pick' && (happenings.watching ? !!happenings.tape : abilities.signUp || abilities.pointing || !abilities.handsBusy()),
    tape: happenings.tape,
    sign: abilities.signUp,   // Mael tient sa pancarte à deux mains
    point: abilities.pointing, // Hugues désigne un élève du doigt
    ...abilities.victor.grip(), // écharpe de Victor dans la main gauche
    shake: abilities.shaking, // Tremblement de Gilles (ou son Auto-tremblement)
    down: input.locked && input.mouseDown && combat.canShoot(),
    fallSpeed: player.onGround ? 0 : player.velocity.y,
  });
  // Effets des capacités sur ce qu'on voit : l'image (flou, givre, vue aplatie…) et le message qui l'explique
  const sight = player.alive && !waiting ? abilities.sight() : null;
  screen3d.effects.update(dt, sight, camera);
  ui.setStatus({ frozen: sight?.frozen > 0, sleep: sight?.sleep > 0, drunk: sight?.drunk > 0, wig: !!sight?.wig });

  ui.update(dt);
  if (ui.covered) {
    portraits.update(); // photos des cartes de l'écran de choix, une par image
    rehearsal.update(dt);
  }
  // Un menu cache entièrement le jeu : inutile de dessiner la 3D. Une image par seconde suffit à tout garder
  // prêt sur la carte graphique, pour que la manche commence sans à-coup.
  sinceRender += dt;
  if (!ui.covered || sinceRender > 1) {
    sinceRender = 0;
    screen3d.render();
  }

  // Affichage 3D coupé par le navigateur (mémoire graphique pleine) et pas revenu : on le dit
  glLostFor = renderer.getContext().isContextLost() ? glLostFor + dt : 0;
  glLostBox.classList.toggle('show', glLostFor > 3);

  frames++;
  const seconds = (performance.now() - countedAt) / 1000;
  if (seconds > 0.5) {
    const p = player.position;
    debug.textContent = settings.counter ? `${Math.round(frames / seconds)} images/s, x ${p.x.toFixed(1)} y ${p.y.toFixed(1)} z ${p.z.toFixed(1)}` : '';
    frames = 0; countedAt = performance.now();
  }
  requestAnimationFrame(loop);
}
loop();

// Accès depuis la console du navigateur pour déboguer
window.game = { renderer, scene, player, arena, room, net, remotes, combat, input, match, camera, abilities, viewmodel, effects, sfx, ui, teams, rehearsal, happenings };
