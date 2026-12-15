// Avatar 3D d'un personnage (vu par les autres) : low-poly, avec le visage du portrait.
// Si un modèle .glb du personnage est fourni (voir models.js), il remplace la forme simple.

import * as THREE from 'three';
import { CHARACTERS } from './characters.js';
import { getModel } from './models.js';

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

const mat = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85 });

// Crée l'avatar. L'avant du personnage est -z (comme la caméra).
export function buildAvatar(key) {
  const ch = CHARACTERS[key];
  const root = new THREE.Group();
  const parts = { root, legs: [], arms: [], head: null, walk: 0 };

  const model = getModel(key, 1.85, { fitHeight: true });
  if (model) {
    root.add(model);
  } else {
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

    // Bras tendus vers l'avant (en position de visée), pivot à l'épaule
    for (const s of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.34, 1.4, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.55), top);
      arm.position.set(-s * 0.06, -0.05, -0.27);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), skin);
      hand.position.set(-s * 0.1, -0.05, -0.58);
      shoulder.add(arm, hand);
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
  }

  root.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return parts;
}

// Animation : jambes qui balancent selon la vitesse, bras/tête qui suivent la visée
export function animateAvatar(parts, dt, speed, pitch = 0) {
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
