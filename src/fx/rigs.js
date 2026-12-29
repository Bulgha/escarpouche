// Gestes de chaque arme à la première personne : comment on la tient, comment on tire.
//
// Repère de la caméra, en mètres : x vers la droite, y vers le haut, -z devant. Une « place » est
// [[x, y, z], [rotation x, y, z en degrés]]. HOLD donne la place de l'objet dans la main (voir fx/hands.js).

import * as THREE from 'three';
import { prop } from './props.js';
import { Rope, Tube } from './cable.js';

const RAD = Math.PI / 180;
export const place = ([x, y, z], [rx, ry, rz]) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx * RAD, ry * RAD, rz * RAD, 'YXZ')), new THREE.Vector3(1, 1, 1));
const hold = ([x, y, z], [rx, ry, rz]) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx * RAD, ry * RAD, rz * RAD)), new THREE.Vector3(1, 1, 1));
const mixPlace = (a, b, k) => [0, 1].map((i) => a[i].map((v, j) => v + (b[i][j] - v) * k));
// Place d'une main d'après la direction des doigts et celle vers où regarde la paume
export function hand(position, fingers, palm) {
  const z = new THREE.Vector3(...fingers).normalize().negate(), x = new THREE.Vector3(...palm).cross(z).normalize();
  return new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z).setPosition(...position);
}
// Passe d'une place à l'autre (0 = a, 1 = b) par le plus court chemin
const pa = new THREE.Vector3(), pb = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
export const mix = (a, b, k) => new THREE.Matrix4().compose(
  pa.setFromMatrixPosition(a).lerp(pb.setFromMatrixPosition(b), k), qa.setFromRotationMatrix(a).slerp(qb.setFromRotationMatrix(b), k), one);
// La même place pour l'autre main, comme dans un miroir
const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1);
export const mirror = (m) => FLIP.clone().multiply(m).multiply(FLIP);
const damp = (from, to, speed, dt) => from + (to - from) * (1 - Math.exp(-speed * dt));
const smooth = (k) => k * k * (3 - 2 * k);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export const HOLD = {
  slingshot: hold([0, 0.03, -0.088], [0, 20, -90]),
  pole: hold([0, 0.034, -0.09], [0, 12, -90]),           // manche de la pancarte, main droite…
  poleLeft: mirror(hold([0, 0.034, -0.09], [0, 12, -90])), // … et main gauche
  pouch: hold([-0.0465, 0.031, -0.097], [0, 0, 180]),    // main gauche, au-dessus, pouce à droite
  blowgun: hold([0, 0.026, -0.09], [0, -90, 0]),         // paume vers le haut, pouce vers l'avant
  blowgunLeft: hold([0, 0.026, -0.09], [0, 90, 0]),
  boomerang: hold([0.2, 0.03, -0.01], [0, 0, 0]),
  capacitor: hold([0.012, 0.05, -0.095], [0, 20, -90]),
  coil: hold([0, 0.09, -0.09], [0, 0, 0]),
};
const undo = Object.fromEntries(Object.entries(HOLD).map(([k, m]) => [k, m.clone().invert()]));

const tmpM = new THREE.Matrix4();

class Rig {
  constructor(view) {
    this.view = view;
    this.group = new THREE.Group(); // l'arme
    this.group.visible = false;
    view.body.add(this.group);
    this.since = 9; // secondes depuis le dernier tir
  }

  // Construit l'arme dès que les objets sont chargés
  load() {
    if (this.ready) return true;
    this.ready = this.build();
    return this.ready;
  }

  show(on) {
    this.group.visible = on;
    if (!on) this.view.left.root.visible = this.view.right.root.visible = false;
  }

  kick() { this.since = 0; }

  add(name, parent = this.group) {
    const o = prop(name);
    if (o) parent.add(o);
    return o;
  }

  // Pose un objet ou une main à une place (matrice)
  put(o, matrix) {
    matrix.decompose(o.position, o.quaternion, o.scale);
    o.visible = true;
  }

  // La main se place toute seule autour de l'objet qu'elle tient. turn : place d'où elle le prend, dans le
  // repère de l'objet (pour incliner le bras, ou tenir un tube plus loin)
  grab(hand, object, holdName, turn = null) {
    tmpM.copy(object);
    if (turn) tmpM.multiply(turn);
    this.put(hand.root, tmpM.multiply(undo[holdName]));
  }
}

// Poche de cuir du lance-pierre. Au repos, c'est une bande un peu creuse ; tirée, elle se plie autour du caillou.
// mesh.morphTargetInfluences[0] : 0 = au repos, 1 = pliée. Le fond de la poche est vers +z, le caillou en (0, 0, 0).
export const STONE = 0.7; // taille du caillou, par rapport au modèle
const FOLD = 0.0096;      // rayon du pli
let pouchShape = null;
export function makePouch() {
  const model = prop('Poche');
  if (!model) return null;
  let leather = null;
  model.updateMatrixWorld(true);
  model.traverse((o) => { if (o.isMesh) leather = o; });
  if (!pouchShape) {
    const src = leather.geometry, p = src.attributes.position, open = [], folded = [], v = new THREE.Vector3();
    const middle = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(leather.matrixWorld).sub(middle);
      const u = v.x / 0.034, across = v.y / (0.0125 * (1 - 0.42 * Math.min(1, Math.abs(u)) ** 3.2));
      const depth = 0.0105 * (1 - u * u) * (1 - 0.25 * across * across);   // creux de la bande dans le modèle (vers -z)
      const out = -(v.z - 0.0053) - depth;                                 // épaisseur du cuir, vers l'extérieur
      open.push(-v.x, v.y, depth + out + FOLD - 0.0105);
      const s = -v.x, turn = Math.min(1, Math.abs(s) / (FOLD * Math.PI / 2)) * Math.PI / 2, side = Math.sign(s) || 1;
      const leg = Math.max(0, Math.abs(s) - FOLD * Math.PI / 2), r = FOLD + out - 0.0012 * across * across;
      folded.push(side * (r * Math.sin(turn) - leg * 0.12), v.y, r * Math.cos(turn) - leg);
    }
    pouchShape = new THREE.BufferGeometry();
    pouchShape.setAttribute('position', new THREE.Float32BufferAttribute(open, 3));
    pouchShape.setAttribute('uv', src.attributes.uv);
    pouchShape.setIndex(src.index);
    const flat = pouchShape.clone();
    flat.setAttribute('position', new THREE.Float32BufferAttribute(folded, 3));
    flat.computeVertexNormals();
    pouchShape.computeVertexNormals();
    pouchShape.morphAttributes.position = [flat.attributes.position];
    pouchShape.morphAttributes.normal = [flat.attributes.normal];
    pouchShape.userData.shared = true;
  }
  const mesh = new THREE.Mesh(pouchShape, leather.material);
  mesh.castShadow = true;
  mesh.updateMorphTargets();
  return mesh;
}

// ---------- Lance-pierre : main droite sur la fourche, main gauche sur la poche de cuir ----------
const LATEX = new THREE.MeshStandardMaterial({ color: 0xb9813f, roughness: 0.42 });
const BAND = 12;
class SlingshotRig extends Rig {
  build() {
    this.fork = this.add('Fronde');
    this.pouch = makePouch();
    this.stone = this.add('Galet');
    if (!this.fork || !this.pouch) return false;
    this.group.add(this.pouch);
    this.stone.scale.setScalar(STONE);
    this.bands = [-1, 1].map((side) => {
      const tube = new Tube(BAND, 0.0026, LATEX);
      this.group.add(tube.mesh);
      return { side, tube, points: Array.from({ length: BAND }, () => new THREE.Vector3()) };
    });
    this.pull = 0; this.aim = 0; this.back = new THREE.Vector3(0, 0.1, 0.06); this.speed = new THREE.Vector3(); this.empty = 0; this.fold = 1;
    return true;
  }

  kick() {
    super.kick();
    this.power = this.pull;
    this.speed.set(0, 0, -9 - 16 * this.pull); // la poche part en avant
    this.empty = 1;
  }

  update(dt, { charge = 0 }) {
    const { left, right } = this.view;
    this.since += dt;
    const reload = this.since < 0.42;
    this.aim = damp(this.aim, charge > 0 || this.since < 0.16 ? 1 : 0, 13, dt);
    this.pull = charge > 0 ? damp(this.pull, 0.12 + 0.88 * smooth(charge), 22, dt) : 0;
    const strain = charge > 0.96 ? Math.sin(this.view.time * 47) * 0.0012 : 0; // élastique tendu à fond : la main fatigue
    const recoil = Math.exp(-this.since * 13) * Math.sin(Math.min(1, this.since * 16) * Math.PI) * (this.power ?? 0);
    const W = place(...mixPlace([[0.15, -0.21, -0.47], [-8, 14, -14]], [[0.062, -0.17, -0.5], [-3, 5, -7]], this.aim));
    W.premultiply(tmpM.makeTranslation(strain, strain * 0.7 - recoil * 0.012, -recoil * 0.03));
    this.put(this.fork, W);
    this.grab(right, W, 'slingshot');
    right.toward('rod', 1);

    // Poche : tenue par la main gauche ; lâchée, elle est rappelée par les élastiques et vibre
    const held = (pull) => new THREE.Vector3(-0.012 * (1 - pull), 0.1 - 0.062 * pull, 0.07 + 0.2 * pull);
    const rest = new THREE.Vector3(0, 0.1, 0.03);
    if (reload) {
      for (let i = 0; i < 4; i++) {
        const h = dt / 4;
        this.speed.addScaledVector(rest.clone().sub(this.back), 5200 * h).multiplyScalar(Math.exp(-13 * h));
        this.back.addScaledVector(this.speed, h);
      }
      this.back.clamp(new THREE.Vector3(-0.1, 0, -0.1), new THREE.Vector3(0.1, 0.2, 0.4));
    } else {
      this.speed.set(0, 0, 0);
      this.back.lerp(held(this.pull), this.empty ? 1 - Math.exp(-14 * dt) : 1);
      if (this.back.distanceTo(held(this.pull)) < 0.012) this.empty = 0;
    }
    this.fold = damp(this.fold, reload ? 0.1 : 1, 26, dt);
    this.pouch.morphTargetInfluences[0] = this.fold;
    // Au repos, la main vient de la gauche ; plus elle tire, plus elle passe derrière la poche
    const turn = reload ? 0 : -34 * (1 - this.pull) ** 2;
    const pouch = new THREE.Matrix4().makeTranslation(this.back).multiply(place([0, 0, 0], [reload ? this.speed.z * 1.5 : -8 - 8 * this.pull, turn, 0])).premultiply(W);
    this.put(this.pouch, pouch);
    this.stone.visible = !reload;
    this.stone.position.setFromMatrixPosition(pouch);
    this.stone.quaternion.copy(this.pouch.quaternion);

    // Main gauche : tient la poche, s'ouvre au tir, redescend chercher un caillou et revient
    const elbow = place([0, 0, 0], [16 + 8 * this.pull, -24, 0]);
    if (!reload) this.grab(left, pouch, 'pouch', elbow);
    else {
      const from = this.power ?? 0, away = smooth(clamp01(this.since / 0.16)), back = smooth(clamp01((this.since - 0.18) / 0.24));
      const at = held(from * (1 - back)).add(new THREE.Vector3(-0.09, -0.15, 0.06).multiplyScalar(away * (1 - back)));
      const wrist = place(at.toArray(), [-8, -34 * (1 - from * (1 - back)) ** 2, 0]).premultiply(W);
      this.grab(left, wrist, 'pouch', elbow);
    }
    left.toward(reload && this.since < 0.2 ? 'open' : 'key', 1 - Math.exp(-(reload ? 34 : 20) * dt));

    // Élastiques : plus ils sont longs, plus ils sont fins ; détendus, ils pendent
    const wide = 0.034 + (0.0115 - 0.034) * this.fold, front = 0.0265 * this.fold;
    for (const { side, tube, points } of this.bands) {
      const a = new THREE.Vector3(side * 0.0424, 0.1235, 0.004).applyMatrix4(W), b = new THREE.Vector3(side * wide, 0, -front + 0.008).applyMatrix4(pouch);
      const length = a.distanceTo(b), slack = Math.max(0, 0.06 - length), stretch = Math.max(1, length / 0.06);
      const hum = reload ? Math.sin(this.since * 260 + side) * 0.006 * Math.exp(-this.since * 11) : 0;
      points.forEach((p, i) => {
        const s = i / (BAND - 1), belly = Math.sin(Math.PI * s);
        p.lerpVectors(a, b, s);
        p.y -= belly * slack * 0.75;
        p.x += belly * hum;
      });
      const r = 0.0037 / Math.sqrt(stretch);
      tube.draw(points, points.map((_, i) => r * (1 + 0.35 * Math.max(0, 1 - Math.min(i, BAND - 1 - i) * 0.9))));
    }
  }
}

// ---------- Sarbacane : tenue à deux mains, portée à la bouche pour souffler ----------
class BlowgunRig extends Rig {
  build() {
    this.tube = this.add('Sarbacane');
    this.aim = 0;
    return !!this.tube;
  }

  update(dt, { down = false }) {
    const { left, right } = this.view;
    this.since += dt;
    this.aim = damp(this.aim, down || this.since < 0.55 ? 1 : 0, down ? 30 : 7, dt);
    const puff = Math.exp(-this.since * 16) * Math.min(1, this.since * 60), k = smooth(this.aim);
    const W = place(...mixPlace([[0.15, -0.21, -0.17], [13, 17, 0]], [[0.004, -0.075, -0.055], [2.2, 0.4, 0]], k));
    W.premultiply(tmpM.makeTranslation(0, -0.004 * puff, 0.016 * puff));
    this.put(this.tube, W);
    this.grab(right, W, 'blowgun', place([0, 0, -0.13], [0, -38, -38]));
    this.grab(left, W, 'blowgunLeft', place([0, 0, -0.44], [0, 34, 34]));
    right.toward('tube', 1);
    left.toward('tube', 1);
    this.tip = new THREE.Vector3(0, 0, -0.98).applyMatrix4(W);
  }
}

// Geste du lancer, le même pour le boomerang et le condensateur : bras tendu vers la cible, puis le poignet se
// rabat et la main descend hors de l'image. t : secondes depuis le tir
const REACHED = hand([0.07, -0.075, -0.5], [-0.12, 0.05, -1], [-0.6, -0.8, 0]);
const FOLLOW = hand([-0.03, -0.235, -0.43], [-0.35, -0.75, -0.6], [-0.35, -0.5, 0.8]);
const AWAY = hand([0.16, -0.5, -0.32], [-0.2, -0.3, -1], [-0.8, -0.5, 0]);
export function throwing(idle, t) {
  if (t < 0.075) return mix(idle, REACHED, 1 - (1 - t / 0.075) ** 2);
  if (t < 0.2) return mix(REACHED, FOLLOW, smooth((t - 0.075) / 0.125));
  return mix(FOLLOW, AWAY, smooth(clamp01((t - 0.2) / 0.28)));
}

// ---------- Boomerang : armé près de l'épaule, lancé d'un coup sec, rattrapé au vol ----------
const BLADE = place([0.2, -0.19, -0.36], [34, 8, 74]);
const CATCH = hand([0.12, -0.2, -0.42], [-0.25, 0.75, -0.6], [-0.3, 0.1, -1]);
class BoomerangRig extends Rig {
  build() {
    this.blade = this.add('Boomerang');
    this.caught = 9;
    return !!this.blade;
  }

  update(dt, { itemOut = false }) {
    const { right, left } = this.view;
    this.since += dt;
    if (this.wasOut && !itemOut) this.caught = 0;
    this.wasOut = itemOut;
    this.caught += dt;
    left.root.visible = false;
    let H = itemOut ? throwing(BLADE, this.since) : BLADE;
    if (!itemOut && this.caught < 0.6) { // la main s'est levée, elle encaisse le choc et ramène le boomerang
      const hit = Math.exp(-this.caught * 9) * Math.sin(Math.min(1, this.caught * 9) * Math.PI);
      H = mix(CATCH, BLADE, smooth(clamp01((this.caught - 0.06) / 0.4)));
      H.premultiply(tmpM.makeTranslation(0, -hit * 0.02, hit * 0.06));
    }
    this.put(right.root, H);
    right.toward(itemOut ? 'open' : 'rod', 1 - Math.exp(-26 * dt));
    this.blade.visible = !itemOut;
    if (!itemOut) this.put(this.blade, tmpM.multiplyMatrices(H, HOLD.boomerang));
  }
}

// ---------- Condensateur : lancé par-dessus l'épaule, un autre arrive dans la main ----------
const CAN = place([0.185, -0.185, -0.33], [22, 14, 84]);
class CapacitorRig extends Rig {
  build() {
    this.can = new THREE.Group();
    const model = this.add('Condensateur', this.can);
    if (!model) return false;
    model.scale.setScalar(0.8);
    this.group.add(this.can);
    this.fresh = 1;
    return true;
  }

  enter() { this.fresh = 1; }

  update(dt, { itemOut = false }) {
    const { right, left } = this.view;
    this.since += dt;
    left.root.visible = false;
    this.fresh = itemOut ? 0 : Math.min(1, this.fresh + dt / 0.34);
    const H = itemOut ? throwing(CAN, this.since) : mix(AWAY, CAN, 1 - (1 - this.fresh) ** 3);
    this.put(right.root, H);
    right.toward(itemOut ? 'open' : 'can', 1 - Math.exp(-24 * dt));
    this.can.visible = !itemOut;
    if (!itemOut) this.put(this.can, tmpM.multiplyMatrices(H, HOLD.capacitor));
  }
}

// ---------- Câble coaxial : enroulé dans la main, le bout pend ; un coup de poignet le fait claquer ----------
export const SHEATH = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.48 });
const COIL = hand([0.185, -0.105, -0.36], [-0.17, -0.1, -1], [0.07, -1, 0.1]);
const FLICK = hand([0.12, -0.15, -0.47], [-0.22, -0.62, -0.8], [0, -0.8, 0.6]);
const LOOSE = 9;
class CoaxRig extends Rig {
  build() {
    this.coil = this.add('Rouleau');
    this.plug = this.add('Connecteur');
    if (!this.coil) return false;
    this.tube = new Tube(LOOSE, 0.003, SHEATH);
    this.group.add(this.tube.mesh);
    this.rope = new Rope(LOOSE, 0.2);
    this.down = new THREE.Vector3();
    return true;
  }

  update(dt, { itemOut = false }) {
    const { right, left } = this.view;
    this.since += dt;
    left.root.visible = false;
    // Le poignet s'arme et claque, puis suit le câble qui revient
    const flick = Math.min(1, this.since / 0.07), back = smooth(clamp01((this.since - 0.2) / 0.32)), k = this.since < 0.6 ? flick * (1 - back) : 0;
    const H = mix(COIL, FLICK, k);
    this.put(right.root, H);
    right.toward('coil', 1);
    this.put(this.coil, tmpM.multiplyMatrices(H, HOLD.coil));
    // Bout libre : sort du poing entre le pouce et l'index, et pend
    const start = new THREE.Vector3(0.045, 0.034, -0.105).applyMatrix4(H);
    this.tip = start;
    const out = new THREE.Vector3(1, 0.35, -0.5).transformDirection(H);
    if (!this.placed || itemOut) {
      this.rope.reset(this.rope.points.map((_, i) => start.clone().addScaledVector(out, (i / (LOOSE - 1)) * 0.2)));
      this.placed = true;
    }
    // La pesanteur, vue depuis la caméra
    this.down.set(0, -1, 0).applyQuaternion(this.view.root.quaternion.clone().invert());
    this.rope.simulate(dt, { start, down: this.down, drag: 3 });
    this.rope.points[1].lerp(start.clone().addScaledVector(out, 0.025), 0.75); // la gaine est raide à la sortie du poing
    this.tube.mesh.visible = this.plug.visible = !itemOut;
    if (itemOut) return;
    this.tube.draw(this.rope.points);
    const P = this.rope.points, dir = P[LOOSE - 1].clone().sub(P[LOOSE - 2]).normalize();
    this.plug.position.copy(P[LOOSE - 1]).addScaledVector(dir, 0.03);
    this.plug.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
  }
}

// ---------- Pancarte de Mael : tenue à deux mains, penchée en avant ; on en voit le bas en haut de l'image ----------
const POLE = [[0.14, -0.35, -0.44], [-32, 3, 5.5]]; // bas du manche
class SignRig extends Rig {
  build() {
    // Mael en voit le dos : le carton écrit sur une seule ligne, en bas, pour qu'il la lise
    const sign = this.add('Pancarte'), text = this.add('PancarteVue');
    if (!sign) return false;
    sign.rotation.y = text.rotation.y = Math.PI;
    text.position.set(0, 1, 0.0045);
    this.sway = new THREE.Vector2();
    return true;
  }

  update(dt, { speed = 0 }) {
    const { left, right } = this.view, t = this.view.time, walk = Math.min(1, speed / 2);
    // Le panneau est lourd : il se balance, et oscille à chaque pas
    this.sway.x = damp(this.sway.x, 1.1 * Math.sin(t * 1.3) + 3.2 * walk * Math.sin(t * 5.2), 6, dt);
    this.sway.y = damp(this.sway.y, 0.9 * Math.sin(t * 0.9 + 1) + 1.6 * walk * Math.sin(t * 10.4), 6, dt);
    const [at, [rx, ry, rz]] = POLE, W = place(at, [rx + this.sway.y, ry, rz + this.sway.x]);
    this.put(this.group, W);
    this.grab(right, W, 'pole', place([0, 0.045, 0], [0, 0, 0]));
    this.grab(left, W, 'poleLeft', place([0, 0.225, 0], [0, 0, 0]));
    right.toward('rod', 1);
    left.toward('rod', 1);
  }
}

// ---------- Hugues désigne un élève : bras tendu, l'index vers le milieu de l'image ----------
const POINT = hand([0.115, -0.135, -0.44], [-0.17, 0.13, -1], [-0.75, -0.65, 0]);
class PointRig extends Rig {
  build() { return true; }

  update(dt) {
    const { right, left } = this.view, t = this.view.time;
    left.root.visible = false;
    this.put(right.root, tmpM.makeTranslation(0.004 * Math.sin(t * 1.4), 0.005 * Math.sin(t * 2.1 + 1), 0).multiply(POINT));
    right.toward('point', 1);
  }
}

// ---------- Ruban de scotch tendu entre les deux mains, pour la bouche de Mme Roux (happenings/roux.js) ----------
const TAPE = { width: 0.15, height: 0.048, stick: 0.28 }; // stick : durée du geste jusqu'à la bouche (s)
const PINCH = new THREE.Vector3(0.05, 0.034, -0.099);    // où se touchent le pouce et l'index, dans la main
class TapeRig extends Rig {
  build() {
    const shape = new THREE.PlaneGeometry(TAPE.width, TAPE.height, 16, 2), at = shape.attributes.position;
    for (let i = 0; i < at.count; i++) at.setZ(i, 0.0014 * Math.sin(at.getX(i) * 190 + at.getY(i) * 40)); // un peu froissé
    shape.computeVertexNormals();
    this.strip = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color: 0x9b9ca2, roughness: 0.34, metalness: 0.2, side: THREE.DoubleSide }));
    this.group.add(this.strip);
    return true;
  }

  update(dt, { tape }) {
    const { left, right } = this.view, t = this.view.time, since = tape?.since ?? 0;
    const go = smooth(clamp01(since / TAPE.stick)), back = smooth(clamp01((since - TAPE.stick - 0.05) / 0.4));
    const W = place([0.004 * Math.sin(t * 1.3), -0.112 + 0.088 * go - 0.33 * back + 0.004 * Math.sin(t * 1.9), -0.42 - 0.13 * go + 0.12 * back], [-14 + 16 * go, 0, 3 * Math.sin(t * 0.9)]);
    this.put(this.group, W);
    this.strip.visible = since < TAPE.stick; // ensuite, il est sur la bouche
    const H = hand([0, 0, 0], [-0.42, 0.42, -0.8], [-0.62, -0.72, -0.05]), end = new THREE.Vector3(TAPE.width / 2 - 0.006, 0, 0);
    H.setPosition(end.sub(PINCH.clone().transformDirection(H).multiplyScalar(PINCH.length())));
    this.put(right.root, tmpM.copy(W).multiply(H));
    this.put(left.root, tmpM.copy(W).multiply(mirror(H)));
    const grip = 1 - Math.exp(-(tape?.since == null ? 30 : 16) * dt);
    for (const h of [left, right]) h.toward(since > TAPE.stick - 0.05 ? 'open' : 'pinch', grip);
  }
}

// ---------- Main gauche qui lance (bouteille de Julien, écharpe de Victor), par-dessus ce que fait l'arme ----------
export const TOWING = mirror(hand([0.2, -0.17, -0.45], [-0.25, 0.22, -1], [-1, -0.35, 0])); // elle tient l'écharpe
export class LeftThrow {
  constructor(view) {
    this.view = view;
    this.since = 9;  // secondes depuis le lancer
    this.hold = 0;   // 1 : l'écharpe est encore dans la main
    this.tug = 0;    // 1 : le bras tire
    this.fist = new THREE.Vector3(-0.19, -0.16, -0.5); // creux de la main (repère de la caméra) : l'écharpe en part
  }

  update(dt, { holding = false, tug = false }) {
    this.since += dt;
    this.hold = damp(this.hold, holding ? 1 : 0, holding ? 22 : 9, dt);
    this.tug = damp(this.tug, tug ? 1 : 0, 14, dt);
    if (this.since > 0.85 && this.hold < 0.02) return;
    const { left } = this.view, t = this.since, rest = left.root.visible
      ? new THREE.Matrix4().compose(left.root.position, left.root.quaternion, one) : mirror(AWAY);
    const thrown = mirror(throwing(mirror(rest), Math.min(t, 0.34)));
    const free = mix(thrown, rest, smooth(clamp01((t - 0.34) / 0.45)));
    const W = mix(free, TOWING, smooth(this.hold)).premultiply(tmpM.makeTranslation(-0.02 * this.tug, -0.03 * this.tug, 0.1 * this.tug));
    this.put(left.root, W);
    this.fist.set(0, 0.03, -0.09).applyMatrix4(W);
    left.toward(this.hold > 0.3 ? 'rod' : 'open', 1 - Math.exp(-30 * dt));
  }

  put(o, m) { m.decompose(o.position, o.quaternion, o.scale); o.visible = true; }
}

export const RIGS = { slingshot: SlingshotRig, blowgun: BlowgunRig, boomerang: BoomerangRig, capacitor: CapacitorRig, coax: CoaxRig, sign: SignRig, point: PointRig, tape: TapeRig };
