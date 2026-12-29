// Bras et mains des personnages, vus par les autres joueurs.
//
// Les mains tiennent vraiment l'arme : elles se referment dessus, les coudes plient, et la main gauche aide la droite
// (elle arme l'élastique du lance-pierre, elle soutient la sarbacane). Les prises sont celles du joueur à la première
// personne (HOLD dans fx/rigs.js). Le même code sert aux modèles animés et aux formes simples (avatar.js) : il ne
// demande que des os nommés upper_arm, forearm et hand, _R et _L, posés le long de leur axe y.

import * as THREE from 'three';
import { HOLD, TOWING, hand, mirror, mix, place, throwing } from './fx/rigs.js';
import { pouchAt } from './heldWeapons.js';

// Forme des mains, en mètres depuis le poignet : début des doigts, début du pouce (de côté), jusqu'où il va vers
// l'avant ; et place de la bouche (hauteur, distance), où se porte la sarbacane
const SHAPES = {
  hugues: { fingers: 0.055, thumb: 0.05, thumbTop: 0.045, mouth: [1.575, 0.3] },
  arthur: { fingers: 0.02, thumb: 0.047, thumbTop: 0.012, mouth: [1.565, 0.225] },
  gaspouille: { fingers: 0.045, thumb: 0.036, thumbTop: 0.05, mouth: [1.575, 0.165] },
  victor: { fingers: 0.11, thumb: 0.05, thumbTop: 0.155, mouth: [1.446, 0.255] },
  julien: { fingers: 0.105, thumb: 0.055, thumbTop: 0.135, mouth: [1.515, 0.18] },
  mael: { fingers: 0.1, thumb: 0.05, thumbTop: 0.125, mouth: [1.53, 0.18] },
  simple: { fingers: 0.03, mouth: [1.6, 0.215] },
};
const CURL = 0.035;         // rayon de l'enroulement des doigts autour de l'arme
const FIRST_PERSON = 0.088; // du poignet au creux de la main, dans HOLD
const EYES = 1.6;
const UP = new THREE.Vector3(0, 1, 0);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (k) => k * k * (3 - 2 * k);

// ---------- Refermer les mains d'un modèle (une seule fois : la forme est partagée par toutes ses copies) ----------
export function closeHands(model, key) {
  const shape = SHAPES[key];
  if (!shape) return;
  model.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || mesh.geometry.userData.fists) return;
    mesh.geometry.userData.fists = true;
    const { position, normal, skinIndex, skinWeight } = mesh.geometry.attributes, { bones, boneInverses } = mesh.skeleton;
    for (const side of [1, -1]) { // 1 : main droite, pouce vers -x dans le repère de l'os ; -1 : la gauche, son reflet
      const b = bones.findIndex((bone) => bone.name === (side > 0 ? 'hand_R' : 'hand_L'));
      if (b < 0) continue;
      const into = boneInverses[b], out = into.clone().invert(), p = new THREE.Vector3(), n = new THREE.Vector3();
      for (let i = 0; i < position.count; i++) {
        let w = 0;
        for (let j = 0; j < 4; j++) if (skinIndex.getComponent(i, j) === b) w += skinWeight.getComponent(i, j);
        if (w < 0.5) continue;
        p.fromBufferAttribute(position, i).applyMatrix4(into);
        n.fromBufferAttribute(normal, i).transformDirection(into);
        p.x *= side; n.x *= side;
        if (p.x < -shape.thumb && p.y < shape.thumbTop && p.z < -0.004) curl(p, n, 'x', -1, -shape.thumb, -0.02, 0.032, 1.75);
        else curl(p, n, 'y', 1, shape.fingers, 0.004, CURL, 2.6);
        p.x *= side; n.x *= side;
        p.applyMatrix4(out); n.transformDirection(out);
        position.setXYZ(i, p.x, p.y, p.z);
        normal.setXYZ(i, n.x, n.y, n.z);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  });
}

// Enroule ce qui dépasse de `from` le long d'un axe (sens : 1 ou -1) vers la paume (-z)
function curl(p, n, axis, sense, from, middle, radius, most) {
  const along = (p[axis] - from) * sense;
  if (along <= 0) return;
  const a = Math.min(most, along / radius), rest = along - a * radius, r = radius + p.z - middle, s = Math.sin(a), c = Math.cos(a);
  p[axis] = from + sense * (r * s + rest * c);
  p.z = middle - radius + r * c - rest * s;
  const u = n[axis] * sense, z = n.z;
  n[axis] = sense * (u * c + z * s);
  n.z = z * c - u * s;
}

// ---------- Un bras : épaule, coude, poignet ----------
const m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), m3 = new THREE.Matrix4();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
const S = new THREE.Vector3(), T = new THREE.Vector3(), D = new THREE.Vector3(), E = new THREE.Vector3(), P = new THREE.Vector3(), v = new THREE.Vector3();

// Place d'un os dans le repère du personnage (avant : -z, comme la caméra)
function within(obj, root, out) {
  out.identity();
  for (let o = obj; o && o !== root; o = o.parent) out.premultiply(m3.compose(o.position, o.quaternion, o.scale));
  return out;
}

class Arm {
  constructor(parts, side) {
    this.root = parts.root;
    const name = side > 0 ? 'R' : 'L';
    this.bones = ['upper_arm', 'forearm', 'hand'].map((n) => parts.root.getObjectByName(`${n}_${name}`));
    this.rest = this.bones.map((b) => b.quaternion.clone());
    this.pole = new THREE.Vector3(0.45 * side, -1, 0.25).normalize(); // le coude pend vers le bas et l'extérieur
  }

  // Amène le poignet à une place (matrice, repère du personnage). pole : de quel côté va le coude
  reach(target, pole = this.pole) {
    const [upper, fore, wrist] = this.bones, base = within(upper.parent, this.root, m1);
    S.copy(upper.position).applyMatrix4(base);
    T.setFromMatrixPosition(target);
    const a = fore.position.length(), b = wrist.position.length();
    D.subVectors(T, S);
    const d = Math.min(Math.max(D.length(), 0.08), (a + b) * 0.998);
    D.normalize();
    T.copy(S).addScaledVector(D, d);
    const x = (a * a - b * b + d * d) / (2 * d);
    P.copy(pole).addScaledVector(D, -pole.dot(D)).normalize();
    E.copy(S).addScaledVector(D, x).addScaledVector(P, Math.sqrt(Math.max(0, a * a - x * x)));
    this.aim(upper, 0, fore.position, base, v.subVectors(E, S));
    m2.copy(base).multiply(m3.compose(upper.position, upper.quaternion, upper.scale));
    E.copy(fore.position).applyMatrix4(m2);
    this.aim(fore, 1, wrist.position, m2, v.subVectors(T, E));
    // Poignet : l'avant-bras prend la moitié de la torsion
    const wanted = q2.setFromRotationMatrix(target), seen = () => q1.setFromRotationMatrix(m3.compose(fore.position, fore.quaternion, fore.scale).premultiply(m2)).invert().multiply(wanted);
    q3.copy(this.rest[2]).invert().premultiply(seen());
    const twist = 2 * Math.atan2(q3.y, q3.w);
    fore.quaternion.multiply(q3.setFromAxisAngle(UP, Math.atan2(Math.sin(twist), Math.cos(twist)) / 2));
    wrist.quaternion.copy(seen());
  }

  // Tourne un os pour que son bout aille dans une direction, sans le tordre
  aim(bone, i, child, parent, direction) {
    const from = P.copy(child).normalize().applyQuaternion(this.rest[i]);
    direction.normalize().applyQuaternion(q2.setFromRotationMatrix(parent).invert());
    bone.quaternion.setFromUnitVectors(from, direction).multiply(this.rest[i]);
  }
}

// ---------- Gestes ----------
// Repère : les yeux du personnage, -z devant. Poses de l'arme (lance-pierre) ou de la main droite (les autres)
const READY = {
  slingshot: place([0.13, -0.33, -0.42], [-6, 10, -10]),
  boomerang: place([0.27, -0.22, -0.27], [34, 8, 74]),
  capacitor: place([0.27, -0.26, -0.3], [22, 14, 84]),
  coax: hand([0.25, -0.29, -0.33], [-0.17, -0.1, -1], [0.07, -1, 0.1]),
};
const FLICK = hand([0.16, -0.2, -0.5], [-0.22, -0.62, -0.8], [0, -0.8, 0.6]);
const GUARD = mirror(hand([0.22, -0.56, -0.25], [-0.3, -0.2, -1], [-1, -0.25, 0.1])); // main gauche au repos
const TIED = hand([0.13, -0.8, 0.13], [-0.35, -1, 0.2], [0.2, 0, 1]);                  // mains liées dans le dos
const HANGING = hand([0.32, -0.84, -0.06], [0, -1, -0.12], [-1, 0, 0]);                // bras ballants
const SIGN = place([0.03, -0.64, -0.3], [-5, 0, 3]);                                   // bas du manche de la pancarte
const DRAWING = new THREE.Vector3(-1, -0.5, 0).normalize(); // lance-pierre : le coude gauche se lève, le bras passe devant la poitrine
const undo = Object.fromEntries(Object.entries(HOLD).map(([k, m]) => [k, m.clone().invert()]));
const SPOT = { right: place([0, 0, -0.05], [0, -38, -38]), left: place([0, 0, -0.17], [0, 34, 34]) }; // mains sur la sarbacane

export class AvatarArms {
  constructor(parts, key) {
    this.shape = SHAPES[parts.simple ? 'simple' : key] ?? SHAPES.gaspouille;
    this.right = new Arm(parts, 1);
    this.left = new Arm(parts, -1);
    this.since = 9;   // secondes depuis le dernier tir
    this.gesture = 9; // … depuis le dernier geste de la main gauche (bouteille, écharpe, élève désigné…)
    this.pose = null; // 'tied' (ligoté), 'asleep' (endormi), 'hanging' (photo des menus), 'frozen' (figé) ou null
    this.sign = null;       // pancarte tenue à deux mains (Mael)
    this.holding = false;   // l'écharpe est dans la main gauche (Victor)…
    this.tug = false;       // … et il tire dessus
    this.shaking = false;   // les mains tremblent (Tremblement de Gilles)
    this.tow = { hold: 0, tug: 0 };
    this.time = 0;
    // Du repère d'une main (doigts vers -z, paume vers +y) à celui de l'os (doigts vers +y, paume vers -z)
    this.bone = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0));
    this.unbone = this.bone.clone().invert().premultiply(m1.makeTranslation(0, 0, this.shape.fingers - FIRST_PERSON));
  }

  // Place de l'arme dans la main droite, une fois pour toutes : elle la suit partout
  weaponInHand(type) {
    const out = this.bone.clone().multiply(m1.makeTranslation(0, 0, FIRST_PERSON - this.shape.fingers)).multiply(HOLD[type === 'coax' ? 'coil' : type]);
    return type === 'blowgun' ? out.multiply(m1.copy(SPOT.right).invert()) : out;
  }

  shoot(weapon) { if (weapon === 'throw') this.gesture = 0; else this.since = 0; }

  put(arm, matrix, pole) { arm.reach(matrix.multiply(this.unbone), pole); }

  // Comment le buste accompagne le geste : rotation (vers la gauche) en radians
  get twist() {
    if (this.pose === 'tied') return Math.sin(this.time * 15) * 0.13 * Math.max(0, Math.sin(this.time * 2.3)); // il se débat
    const swing = (t) => (t < 0.09 ? smooth(t / 0.09) : 1 - smooth(clamp01((t - 0.12) / 0.4)));
    return (this.thrown ? 0.34 * swing(this.since) : 0) - 0.34 * swing(this.gesture);
  }

  // weapon : { type, item } (l'arme tenue) · pitch : visée haut/bas · step : phase du pas · move : 0 à l'arrêt, 1 en marche
  update(dt, { type, item }, pitch, step, move) {
    this.time += dt;
    this.since += dt;
    this.gesture += dt;
    this.thrown = type === 'boomerang' || type === 'capacitor';
    const t = this.since;
    if (this.pose && this.pose !== 'frozen') {
      const right = (this.pose === 'tied' ? TIED : HANGING).clone(), left = mirror(right);
      this.put(this.right, right.premultiply(m1.makeTranslation(0, EYES, 0)));
      this.put(this.left, left.premultiply(m1.makeTranslation(0, EYES, 0)));
      return;
    }
    if (this.sign) { this.carry(step, move); return; }
    const eyes = new THREE.Matrix4().makeRotationX(pitch * 0.85).setPosition(0, EYES, -0.06);
    eyes.multiply(m1.makeTranslation(Math.cos(step) * 0.008 * move, -Math.abs(Math.sin(step)) * 0.012 * move, 0));
    const swing = new THREE.Matrix4().makeTranslation(0, EYES + 0.02 * move, Math.sin(step) * 0.11 * move - 0.06);
    if (this.shaking) {
      const n = (f, k) => Math.sin(this.time * f + k) * 0.6 + Math.sin(this.time * f * 1.71 + k * 2) * 0.4;
      const jolt = place([n(67, 0) * 0.016, n(79, 1) * 0.018, n(59, 2) * 0.008], [n(71, 3) * 3.5, n(61, 4) * 3.5, n(83, 5) * 4]);
      eyes.multiply(jolt);
      swing.multiply(jolt);
    }
    let left = swing.multiply(GUARD);

    if (type === 'slingshot') {
      // La main gauche lâche la poche, descend chercher un caillou, reprend la poche et tire
      const kick = Math.exp(-t * 13) * Math.sin(Math.min(1, t * 16) * Math.PI);
      const W = eyes.clone().multiply(READY.slingshot).multiply(m1.makeTranslation(0, 0, 0.03 * kick));
      const pull = t < 0.045 ? 1 - 1.2 * (t / 0.045) : t < 0.42 ? -0.2 * Math.exp(-(t - 0.045) * 14) * Math.cos((t - 0.045) * 62) : smooth(clamp01((t - 0.42) / 0.25));
      item?.userData.setPull?.(pull);
      const at = pouchAt(t < 0.42 ? 1 - smooth(t / 0.42) : pull);
      if (t < 0.42) at.addScaledVector(v.set(-0.13, -0.2, 0.05), Math.sin((Math.PI * t) / 0.42));
      left = W.clone().multiply(place(at.toArray(), [16, -30, 0])).multiply(undo.pouch);
      this.put(this.right, W.multiply(undo.slingshot));
    } else if (type === 'blowgun') {
      const up = smooth(clamp01(t / 0.05)) * (1 - smooth(clamp01((t - 0.45) / 0.4))), puff = Math.exp(-t * 16) * Math.min(1, t * 60);
      const [high, face] = this.shape.mouth; // un rien baissée entre deux souffles
      const W = eyes.clone().multiply(place([0, high - EYES - 0.06 * (1 - up), 0.06 - face - 0.02 * (1 - up) + 0.02 * puff], [-6 * (1 - up), 4 * (1 - up), 0]));
      left = W.clone().multiply(SPOT.left).multiply(undo.blowgunLeft);
      this.put(this.right, W.multiply(SPOT.right).multiply(undo.blowgun));
    } else if (type === 'coax') {
      const k = t < 0.06 ? smooth(t / 0.06) : 1 - smooth(clamp01((t - 0.16) / 0.4));
      this.put(this.right, eyes.clone().multiply(mix(READY.coax, FLICK, k)));
    } else {
      const idle = READY[type] ?? READY.capacitor, back = smooth(clamp01((t - 0.48) / 0.3));
      this.put(this.right, eyes.clone().multiply(t > 0.78 ? idle : back > 0 ? mix(throwing(idle, 0.48), idle, back) : throwing(idle, t)));
    }
    if (this.gesture < 0.85) { // geste de lancer de la main gauche, par-dessus tout le reste
      const from = eyes.clone().invert().multiply(left), g = this.gesture;
      const thrown = mirror(throwing(mirror(from), Math.min(g, 0.34)));
      left = eyes.multiply(mix(thrown, from, smooth(clamp01((g - 0.34) / 0.45))));
    }
    const { tow } = this, k = 1 - Math.exp(-18 * dt);
    tow.hold += ((this.holding ? 1 : 0) - tow.hold) * k;
    tow.tug += ((this.tug ? 1 : 0) - tow.tug) * k;
    if (tow.hold > 0.02) { // bras tendu qui tient l'écharpe, puis qui la ramène
      const pull = new THREE.Matrix4().makeTranslation(-0.02, 0.02, -0.14 + 0.26 * tow.tug);
      left = mix(left, eyes.clone().multiply(pull).multiply(TOWING), smooth(tow.hold));
    }
    this.put(this.left, left, type === 'slingshot' ? DRAWING : undefined);
  }

  // Pancarte levée : le manche dans les deux mains, le panneau au-dessus de la tête, qui se balance avec les pas
  carry(step, move) {
    const t = this.time, W = new THREE.Matrix4().makeTranslation(0, EYES - Math.abs(Math.sin(step)) * 0.02 * move, 0).multiply(SIGN);
    W.multiply(place([0, 0, 0], [1.2 * Math.sin(t * 1.1) + 2 * move * Math.sin(step * 2), 0, 1.6 * Math.sin(t * 1.4) + 4 * move * Math.sin(step)]));
    W.decompose(this.sign.position, this.sign.quaternion, this.sign.scale);
    this.put(this.right, W.clone().multiply(m1.makeTranslation(0, 0.1, 0)).multiply(undo.pole));
    this.put(this.left, W.multiply(m1.makeTranslation(0, 0.38, 0)).multiply(undo.poleLeft));
  }
}
