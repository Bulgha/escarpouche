// Avatar 3D d'un personnage (vu par les autres).
//
// - Si le modèle animé du personnage est chargé (public/models/*.glb, fait avec Blender) :
//   il joue "Repos" ou "Marche" selon la vitesse, le buste et la tête suivent la visée.
// - Sinon (chargement en cours, fichier absent) : forme low-poly dessinée par le code.
// Dans les deux cas, les bras tiennent l'arme et font les gestes de tir (avatarArms.js), et une capacité
// peut imposer une attitude : assis et ligoté, endormi, figé (avatarPosture.js).

import * as THREE from 'three';
import { CHARACTERS } from './characters.js';
import { getCharacterModel } from './models.js';
import { makeHeldWeapon } from './heldWeapons.js';
import { AvatarArms, closeHands } from './avatarArms.js';
import { Posture } from './avatarPosture.js';
import { hasProp } from './fx/props.js';

const loader = new THREE.TextureLoader();
const faceTextures = {};

// Texture du visage : on ne garde que la tête dans l'image du portrait
function faceTexture(key) {
  if (faceTextures[key]) return faceTextures[key];
  const ch = CHARACTERS[key];
  const tex = loader.load(ch.portrait);
  tex.colorSpace = THREE.SRGBColorSpace;
  const f = ch.face;
  tex.repeat.set(f.u1 - f.u0, f.v1 - f.v0);
  tex.offset.set(f.u0, f.v0);
  faceTextures[key] = tex;
  return tex;
}

// Le visage de la forme simple est-il chargé ? (portraits.js attend qu'il le soit pour prendre sa photo)
export const faceReady = (key) => !!faceTexture(key).image?.complete;

const mat = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85 });

// Crée l'avatar. L'avant du personnage est -z (comme la caméra).
export function buildAvatar(key, weapon = 'slingshot') {
  const model = getCharacterModel(key);
  const parts = model ? buildAnimated(key, model) : buildSimple(key);
  parts.hand = parts.root.getObjectByName('hand_R');
  if (parts.hand) parts.grip = new AvatarArms(parts, key);
  setAvatarWeapon(parts, weapon);
  return parts;
}

// ---------------------------------------------------------------- modèle animé
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion();

// Orientation d'un objet par rapport au modèle (en pose de repos)
function modelSpaceQuat(obj, model) {
  const q = new THREE.Quaternion();
  for (let o = obj; o && o !== model; o = o.parent) q.premultiply(o.quaternion);
  return q;
}

function buildAnimated(key, { scene, clips }) {
  const root = new THREE.Group();
  closeHands(scene, key);
  scene.rotation.y = Math.PI; // le modèle regarde vers +z, le jeu vers -z
  root.add(scene);
  scene.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
  });
  const mixer = new THREE.AnimationMixer(scene);
  const actions = {};
  for (const clip of clips) actions[clip.name] = mixer.clipAction(clip);
  actions.Repos?.play();
  actions.Marche?.play().setEffectiveWeight(0);
  // Visée : le buste et le cou s'inclinent avec le regard (en plus des animations)
  const pitchBones = [['chest', 0.55], ['neck', 0.45]]
    .map(([name, k]) => ({ bone: scene.getObjectByName(name), k }))
    .filter((p) => p.bone)
    .map((p) => ({ ...p, rest: p.bone.quaternion.clone(), parentQ: modelSpaceQuat(p.bone.parent, scene) }));
  return { root, model: scene, mixer, actions, pitchBones, move: 0, posture: new Posture(scene, root, 1) };
}

// Arme tenue dans la main droite (refaite quand son modèle réaliste a fini de charger)
export function setAvatarWeapon(parts, type) {
  if (!parts.grip || (parts.weaponType === type && parts.weapon.userData.real === hasProp('Fronde'))) return;
  const visible = parts.weapon?.visible ?? true;
  parts.weapon?.removeFromParent();
  parts.weaponType = type;
  parts.weapon = makeHeldWeapon(type);
  parts.weapon.visible = visible;
  parts.grip.weaponInHand(type).decompose(parts.weapon.position, parts.weapon.quaternion, parts.weapon.scale);
  parts.hand.add(parts.weapon);
}

export function setAvatarWeaponVisible(parts, v) {
  if (parts.weapon) parts.weapon.visible = v;
}

// Geste de tir : avec son arme ('slingshot', 'boomerang'…) ou de la main gauche ('throw' : bouteille, écharpe…)
export const playShot = (parts, weapon) => parts.grip?.shoot(weapon);

// ---------------------------------------------------------------- forme simple (secours)
function buildSimple(key) {
  const ch = CHARACTERS[key];
  const root = new THREE.Group();
  const parts = { root, legs: [], head: null, walk: 0, simple: true };
  const top = mat(ch.top), legs = mat(ch.legs), skin = mat(ch.skin), shoes = mat(ch.shoes);

  const joint = (name, y, parent) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.y = y;
    parent.add(g);
    return g;
  };

  // Jambes (pivot à la hanche pour la marche, au genou pour s'asseoir)
  for (const [s, side] of [[-1, 'L'], [1, 'R']]) {
    const hip = joint(`thigh_${side}`, 0.85, root), knee = joint(`shin_${side}`, -0.4, hip), ankle = joint(`foot_${side}`, -0.35, knee);
    hip.position.x = s * 0.13;
    hip.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.44, 0.22).translate(0, -0.21, 0), legs));
    knee.add(new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.38, 0.215).translate(0, -0.19, 0), legs));
    ankle.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.32).translate(0, -0.05, -0.04), shoes));
    parts.legs.push(hip);
  }

  // Torse (couleur personnage en liseré pour reconnaître qui est qui)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.3), top);
  torso.position.y = 1.16;
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.32), mat(ch.color));
  belt.position.y = 0.87;
  root.add(torso, belt);

  // Bras articulés : les mêmes os que les modèles animés, chacun le long de son axe y (voir avatarArms.js).
  // Haut du bras couleur du haut, avant-bras couleur des manches (peau si t-shirt).
  const body = new THREE.Group(), sleeve = mat(ch.sleeve ?? ch.top);
  body.rotation.y = Math.PI; // comme les modèles : l'avant vers +z
  root.add(body);
  for (const [s, side] of [[-1, 'R'], [1, 'L']]) {
    const upper = joint(`upper_arm_${side}`, 1.37, body), fore = joint(`forearm_${side}`, 0.27, upper), hand = joint(`hand_${side}`, 0.26, fore);
    upper.position.x = s * 0.3;
    upper.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.32, 0.15).translate(0, 0.12, 0), top));
    fore.add(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.27, 0.13).translate(0, 0.115, 0), sleeve));
    hand.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.105, 0.09).translate(0, 0.035, -0.012), skin));
  }

  // Tête : visage du portrait devant, cheveux dessus et derrière
  const hair = mat(ch.hair);
  const face = new THREE.MeshStandardMaterial({ map: faceTexture(key), roughness: 0.9 });
  // ordre des faces d'un cube : +x, -x, +y, -y, +z (arrière), -z (avant)
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.42), [skin, skin, hair, skin, hair, face]);
  head.position.y = 1.73;
  parts.head = head;
  root.add(head);

  // Écharpe autour du cou (Victor), avec un pan rayé qui pend devant
  if (ch.scarf) {
    const wool = mat(ch.scarf), stripes = mat(ch.scarfStripe ?? ch.scarf);
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.38), wool);
    collar.position.y = 1.47;
    const end = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.05), wool);
    end.position.set(0.12, 1.22, -0.18);
    root.add(collar, end);
    for (const y of [1.3, 1.16]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.05, 0.055), stripes);
      stripe.position.set(0.12, y, -0.18);
      root.add(stripe);
    }
  }

  root.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  parts.posture = new Posture(root, root, -1);
  return parts;
}

// Cache la tête : c'est son propre corps que le joueur voit en baissant les yeux
export function hideHead(parts) {
  if (parts.head) parts.head.visible = false;
  parts.model?.traverse((o) => { if (o.isMesh && ['Tete', 'Monture', 'Branches', 'Verres'].includes(o.material.name)) o.visible = false; });
}

// ---------------------------------------------------------------- animation
// speed : vitesse au sol (m/s) · pitch : visée haut/bas · dir : 1 en avançant, -1 en reculant
const held = { type: '', item: null };
export function animateAvatar(parts, dt, speed, pitch = 0, dir = 1) {
  held.type = parts.weaponType;
  held.item = parts.weapon;
  const pose = parts.grip?.pose ?? null, { posture } = parts;
  posture.update(dt, pose);
  pitch = posture.look(pitch);
  if (pose === 'frozen') dt = 0; // figé en plein mouvement
  if (parts.mixer) {
    const target = Math.min(1, speed / 2.5);
    parts.move += (target - parts.move) * Math.min(1, dt * 10);
    const { Repos, Marche } = parts.actions;
    Repos?.setEffectiveWeight(1 - parts.move);
    if (Marche) {
      Marche.setEffectiveWeight(parts.move);
      Marche.timeScale = dir * THREE.MathUtils.clamp(speed / 4.5, 0.6, 1.9);
    }
    for (const p of parts.pitchBones) p.bone.quaternion.copy(p.rest);
    parts.mixer.update(dt);
    // Rotation de visée exprimée dans le repère du modèle, convertie dans celui de l'os
    for (const p of parts.pitchBones) {
      tmpQ.setFromAxisAngle(X_AXIS, -pitch * p.k);
      tmpQ.premultiply(p.parentQ.clone().invert()).multiply(p.parentQ);
      p.bone.quaternion.premultiply(tmpQ);
    }
    posture.apply();
    if (!parts.grip) return;
    // Le buste accompagne le geste de lancer, puis les bras prennent leur place
    const chest = parts.pitchBones[0];
    if (chest) chest.bone.quaternion.multiply(tmpQ.setFromAxisAngle(Y_AXIS, parts.grip.twist));
    parts.grip.update(dt, held, pitch, Marche ? (Marche.time / Marche.getClip().duration) * Math.PI * 2 : 0, parts.move);
    return;
  }
  const moving = Math.min(1, speed / 6);
  parts.walk += dt * (4 + speed * 1.6);
  const swing = Math.sin(parts.walk) * 0.7 * moving;
  if (parts.legs.length === 2) {
    parts.legs[0].rotation.x = swing;
    parts.legs[1].rotation.x = -swing;
  }
  if (parts.head) parts.head.rotation.x = pitch * 0.6;
  posture.apply();
  parts.grip.update(dt, held, pitch, parts.walk, moving);
}
