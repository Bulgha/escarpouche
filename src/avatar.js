// Avatar 3D d'un personnage (vu par les autres).
//
// - Si le modèle animé du personnage est chargé (public/models/*.glb, fait avec Blender) :
//   il joue "Repos" ou "Marche" selon la vitesse, "Tir" / "Lancer" à chaque tir,
//   le buste et la tête suivent la visée, et l'arme est tenue dans la main droite.
// - Sinon (chargement en cours, fichier absent) : forme low-poly dessinée par le code.

import * as THREE from 'three';
import { CHARACTERS } from './characters.js';
import { getCharacterModel } from './models.js';
import { makeHeldWeapon } from './heldWeapons.js';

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
  const parts = model ? buildAnimated(model) : buildSimple(key);
  setAvatarWeapon(parts, weapon);
  return parts;
}

// ---------------------------------------------------------------- modèle animé
const X_AXIS = new THREE.Vector3(1, 0, 0);
const tmpQ = new THREE.Quaternion();

// Orientation d'un objet par rapport au modèle (en pose de repos)
function modelSpaceQuat(obj, model) {
  const q = new THREE.Quaternion();
  for (let o = obj; o && o !== model; o = o.parent) q.premultiply(o.quaternion);
  return q;
}
function modelSpaceMatrix(obj, model) {
  const m = new THREE.Matrix4();
  for (let o = obj; o && o !== model; o = o.parent) {
    o.updateMatrix();
    m.premultiply(o.matrix);
  }
  return m;
}

function buildAnimated({ scene, clips }) {
  const root = new THREE.Group();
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
  return { root, model: scene, mixer, actions, pitchBones, move: 0, hand: scene.getObjectByName('hand_R') };
}

// Arme tenue en main (modèle animé uniquement)
export function setAvatarWeapon(parts, type) {
  if (!parts.hand || parts.weaponType === type) return;
  parts.weapon?.removeFromParent();
  parts.weaponType = type;
  const w = makeHeldWeapon(type);
  // On place l'arme dans la main, pointée vers l'avant du personnage (+z du modèle)
  const handM = modelSpaceMatrix(parts.hand, parts.model);
  const handPos = new THREE.Vector3().setFromMatrixPosition(handM);
  const wanted = new THREE.Matrix4().compose(
    handPos.add(new THREE.Vector3(0, 0.02, 0.05)),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
    new THREE.Vector3(1, 1, 1));
  w.matrix.copy(handM.invert().multiply(wanted));
  w.matrix.decompose(w.position, w.quaternion, w.scale);
  parts.hand.add(w);
  parts.weapon = w;
}

export function setAvatarWeaponVisible(parts, v) {
  if (parts.weapon) parts.weapon.visible = v;
}

// Joue l'animation de tir : 'throw' (boomerang, écharpe, bouteille…) ou 'shoot' (lance-pierre, sarbacane)
export function playShot(parts, kind) {
  const a = parts.actions?.[kind === 'throw' ? 'Lancer' : 'Tir'];
  if (!a) return;
  a.reset();
  a.setLoop(THREE.LoopOnce, 1);
  a.play();
}

// ---------------------------------------------------------------- forme simple (secours)
function buildSimple(key) {
  const ch = CHARACTERS[key];
  const root = new THREE.Group();
  const parts = { root, legs: [], arms: [], head: null, walk: 0, simple: true };
  const top = mat(ch.top), legs = mat(ch.legs), skin = mat(ch.skin), shoes = mat(ch.shoes);

  // Jambes (pivot à la hanche pour la marche)
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.13, 0.85, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.78, 0.22), legs);
    leg.position.y = -0.39;
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.32), shoes);
    shoe.position.set(0, -0.8, -0.04);
    hip.add(leg, shoe);
    parts.legs.push(hip);
    root.add(hip);
  }

  // Torse (couleur personnage en liseré pour reconnaître qui est qui)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.3), top);
  torso.position.y = 1.16;
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.32), mat(ch.color));
  belt.position.y = 0.87;
  root.add(torso, belt);

  // Bras tendus vers l'avant (en position de visée), pivot à l'épaule.
  // Haut du bras couleur du haut, avant-bras couleur des manches (peau si t-shirt).
  const sleeve = mat(ch.sleeve ?? ch.top);
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.34, 1.4, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.22), top);
    upper.position.set(-s * 0.06, -0.05, -0.105);
    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.33), sleeve);
    forearm.position.set(-s * 0.06, -0.05, -0.38);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), skin);
    hand.position.set(-s * 0.1, -0.05, -0.58);
    shoulder.add(upper, forearm, hand);
    parts.arms.push(shoulder);
    root.add(shoulder);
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
  return parts;
}

// ---------------------------------------------------------------- animation
// speed : vitesse au sol (m/s) · pitch : visée haut/bas · dir : 1 en avançant, -1 en reculant
export function animateAvatar(parts, dt, speed, pitch = 0, dir = 1) {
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
    return;
  }
  const moving = Math.min(1, speed / 6);
  parts.walk += dt * (4 + speed * 1.6);
  const swing = Math.sin(parts.walk) * 0.7 * moving;
  if (parts.legs.length === 2) {
    parts.legs[0].rotation.x = swing;
    parts.legs[1].rotation.x = -swing;
  }
  for (const a of parts.arms) a.rotation.x = pitch;
  if (parts.head) parts.head.rotation.x = pitch * 0.6;
}
