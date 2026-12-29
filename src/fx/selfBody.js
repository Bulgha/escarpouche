// Le corps du joueur local, vu par lui-même quand il baisse les yeux (d'habitude, on ne voit que ses mains).
// Il ne sert que quand une capacité le montre : assis et ligoté à une chaise, les bras dans le dos.
//
// Le corps est modelé par le code : des coupes ovales (buste, bras, jambes, chaussures) reliées par une surface
// lisse, avec les plis du tissu, serré là où passe la corde. Repère : origine entre les pieds de la chaise, avant vers -z.

import * as THREE from 'three';
import { CHARACTERS } from '../characters.js';
import { fxImage } from './props.js';

const ROPE = [[1.012, 0.034], [0.795, 0.05]]; // hauteur et demi-épaisseur des deux tours de corde sur le buste
const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

// Surface qui passe par rows + 1 coupes de `around` points ; at(v, u, out) donne chaque point (v le long, u autour,
// de 0 à 1) et renvoie son ombre (1 : en pleine lumière) ; size : largeur du motif du tissu (m)
function surface(rows, around, size, at) {
  const W = around + 1, position = new Float32Array((rows + 1) * W * 3), color = position.slice(), uv = new Float32Array((rows + 1) * W * 2), index = [];
  const p = new THREE.Vector3(), last = new THREE.Vector3();
  let along = 0;
  for (let i = 0; i <= rows; i++) {
    let turn = 0;
    for (let j = 0; j <= around; j++) {
      const k = i * W + j, shade = at(i / rows, j / around, p);
      if (j) turn += p.distanceTo(last);
      last.copy(p);
      p.toArray(position, k * 3);
      color.fill(shade, k * 3, k * 3 + 3);
      if (i && j === Math.floor(around / 2)) along += p.distanceTo(new THREE.Vector3().fromArray(position, (k - W) * 3));
      uv[k * 2] = turn / size;
      if (j === around) for (let q = 0; q <= around; q++) uv[(k - q) * 2] -= turn / 2 / size; // le motif part de l'avant
      if (i < rows && j < around) index.push(k, k + 1, k + W, k + 1, k + W + 1, k + W);
    }
    for (let j = 0; j <= around; j++) uv[(i * W + j) * 2 + 1] = along / size;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // Même lumière des deux côtés de la couture (premier et dernier points de chaque tour)
  const n = g.attributes.normal;
  for (let i = 0; i <= rows; i++) {
    const a = i * W, b = a + around, v = new THREE.Vector3().fromBufferAttribute(n, a).add(new THREE.Vector3().fromBufferAttribute(n, b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

// Lit un tableau de coupes [position, valeur, valeur…] à une position donnée, en douceur
function read(table, x) {
  let i = 0;
  while (i < table.length - 2 && x > table[i + 1][0]) i++;
  const a = table[i], b = table[i + 1], k = smooth(0, 1, (x - a[0]) / (b[0] - a[0]));
  return a.map((v, j) => v + (b[j] - v) * k);
}

// ---------- Buste : hauteur, demi-largeur, avant, arrière ----------
const BUST = [
  [0.46, 0.158, -0.14, 0.17], [0.58, 0.174, -0.178, 0.18], [0.7, 0.178, -0.19, 0.18], [0.82, 0.187, -0.2, 0.18], [0.92, 0.198, -0.205, 0.18], [1.0, 0.203, -0.194, 0.178],
  [1.06, 0.19, -0.158, 0.17], [1.105, 0.15, -0.105, 0.16], [1.14, 0.1, -0.05, 0.14], [1.165, 0.074, -0.028, 0.122], [1.185, 0.07, -0.026, 0.12], [1.186, 0.058, -0.012, 0.106], [1.16, 0.052, -0.004, 0.1],
];
function bust() {
  const n = BUST.length - 1;
  return surface(96, 72, 0.13, (v, u, out) => {
    const f = v * n, i = Math.min(n - 1, Math.floor(f)), k = f - i, s = (j) => { // coupes reliées par une courbe (Catmull-Rom)
      const [a, b, c, d] = [-1, 0, 1, 2].map((o) => BUST[Math.min(n, Math.max(0, i + o))][j]);
      return 0.5 * (2 * b + (c - a) * k + (2 * a - 5 * b + 4 * c - d) * k * k + (3 * b - a - 3 * c + d) * k * k * k);
    };
    const y = s(0), w = s(1), front = s(2), back = s(3), a = u * 2 * Math.PI, x = Math.sin(a), z = Math.cos(a);
    const e = 1 / (Math.abs(x) ** 2.8 + Math.abs(z) ** 2.8) ** (1 / 2.8); // un peu plus carré qu'un ovale
    let dent = 0, shade = 1;
    if (v < 0.8) {
      for (const [h, r] of ROPE) { // la corde serre : creux dessous, bourrelet de tissu de part et d'autre
        const d = (y - h) / r;
        dent += -0.014 * Math.exp(-d * d) + 0.008 * Math.exp(-((Math.abs(d) - 1.9) ** 2) * 1.6);
        shade *= 1 - 0.55 * Math.exp(-(d * d) * 0.55);
        dent += 0.0035 * Math.exp(-((Math.abs(d) - 1.6) ** 2)) * Math.sin(a * 13 + h * 40 + Math.sin(a * 5) * 2); // fronces
      }
      dent += 0.006 * smooth(0.72, 0.5, y) * Math.sin(y * 95 + 2.2 * Math.sin(a * 2 + 1)) * (0.6 + 0.4 * z); // plis du ventre, assis
      shade *= 0.72 + 0.28 * smooth(0.46, 0.62, y);
    }
    if (y > 1.13) shade *= i >= n - 2 ? 0.35 : 1; // l'intérieur du col est à l'ombre
    out.set(x * e * (w + dent), y, z * e < 0 ? z * e * (-front + dent) : z * e * (back + dent));
    return shade;
  });
}

// ---------- Tubes : bras et jambes, le long d'une courbe ----------
// points : [x, y, z, rayon] ; side : 1 à droite, -1 à gauche ; fold(v, a) → [décalage, ombre]
function limb(points, side, size, fold) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x * side, y, z))), radius = points.map((p, i) => [i / (points.length - 1), p[3]]);
  const t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  return surface(64, 28, size, (v, u, out) => {
    curve.getPoint(v, c);
    curve.getTangent(v, t);
    a.set(1, 0, 0).addScaledVector(t, -t.x).normalize();
    b.crossVectors(t, a);
    const w = u * 2 * Math.PI, [dent, shade] = fold(v, w), r = read(radius, v)[1] + dent;
    out.copy(c).addScaledVector(a, Math.cos(w) * r).addScaledVector(b, Math.sin(w) * r);
    return shade;
  });
}
const ARM = [[0.155, 1.055, 0.03, 0.05], [0.2, 1.0, 0.04, 0.064], [0.21, 0.88, 0.07, 0.056], [0.216, 0.75, 0.12, 0.051], [0.17, 0.7, 0.25, 0.045], [0.06, 0.7, 0.36, 0.036]];
const LEG = [[0.085, 0.5, 0.1, 0.092], [0.105, 0.51, -0.12, 0.086], [0.13, 0.515, -0.35, 0.071], [0.137, 0.46, -0.44, 0.063], [0.14, 0.32, -0.5, 0.055], [0.142, 0.19, -0.56, 0.051], [0.143, 0.085, -0.6, 0.06]];
const sleeve = (v, a) => {
  let shade = 0.8 + 0.2 * smooth(0, 0.25, v), dent = 0.0028 * Math.sin(v * 58 + 2 * Math.sin(a + 1)) * smooth(0.45, 0.6, v);
  const y = 1.05 - 0.6 * v;
  for (const [h, r] of ROPE) { const d = (y - h) / r; dent -= 0.007 * Math.exp(-d * d); shade *= 1 - 0.5 * Math.exp(-d * d * 0.6); }
  return [dent, shade];
};
const trouser = (v, a) => [
  0.0045 * Math.sin(v * 70 + 2.6 * Math.sin(a * 2 + 0.6)) * (Math.exp(-((v - 0.47) ** 2) * 120) + 0.7 * smooth(0.8, 1, v) + 0.6 * smooth(0.3, 0.05, v)) + 0.002 * Math.sin(a * 3 + v * 9),
  (0.7 + 0.3 * smooth(0.02, 0.3, v)) * (v > 0.985 ? 0.4 : 1),
];

// ---------- Chaussure : le long du pied (z, centre en hauteur, demi-largeur, demi-hauteur) ----------
const FOOT = [0.145, -0.255]; // place du pied : écart sur le côté, avancée
const SHOE = [[-0.275, 0.05, 0.004, 0.02], [-0.285, 0.053, 0.03, 0.038], [-0.33, 0.06, 0.038, 0.048], [-0.385, 0.057, 0.04, 0.045], [-0.44, 0.045, 0.044, 0.032], [-0.495, 0.038, 0.047, 0.025], [-0.535, 0.035, 0.04, 0.021], [-0.556, 0.033, 0.022, 0.014], [-0.56, 0.032, 0.002, 0.004]];
const SOLE = [[-0.272, 0.012, 0.004, 0.011], [-0.28, 0.012, 0.034, 0.012], [-0.34, 0.012, 0.042, 0.012], [-0.42, 0.012, 0.045, 0.012], [-0.5, 0.012, 0.051, 0.012], [-0.545, 0.013, 0.042, 0.012], [-0.566, 0.014, 0.022, 0.011], [-0.57, 0.014, 0.002, 0.01]];
const along = (table, side, square) => surface(40, 28, 0.05, (v, u, out) => {
  const f = v * (table.length - 1), i = Math.min(table.length - 2, Math.floor(f)), k = f - i, mid = table[i].map((q, j) => q + (table[i + 1][j] - q) * k);
  const a = u * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a), e = 1 / (Math.abs(x) ** square + Math.abs(y) ** square) ** (1 / square);
  out.set(side * (FOOT[0] - 0.012 * smooth(-0.4, -0.55, mid[0])) + x * e * mid[2], Math.max(0.002, mid[1] + y * e * mid[3]), mid[0] + FOOT[1]);
  return 0.75 + 0.25 * smooth(0.02, 0.06, out.y);
});
function laces(side) { // quatre tours de lacet sur le cou-de-pied
  return [0, 1, 2, 3].map((i) => {
    const z = -0.392 - i * 0.021, top = 0.1 - i * 0.0085, w = 0.021 - i * 0.001;
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map((k) => new THREE.Vector3(side * (FOOT[0] - 0.003) + k * w, top - 0.006 * k * k, z - 0.004 * k + FOOT[1]))), 12, 0.0024, 6);
  });
}

// Les formes sont les mêmes pour tous les personnages : calculées une seule fois, puis gardées
let shapes = null;
const allShapes = () => (shapes ??= {
  bust: bust(),
  sides: [1, -1].map((side) => ({ arm: limb(ARM, side, 0.13, sleeve), leg: limb(LEG, side, 0.09, trouser), shoe: along(SHOE, side, 2.3), sole: along(SOLE, side, 4), laces: laces(side) })),
});

export class SelfBody {
  constructor(scene, character) {
    this.scene = scene;
    this.time = 0;
    const ch = CHARACTERS[character];
    const cloth = (color, relief, lift = 0.05) => new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), lift), roughness: 0.93, vertexColors: true,
      normalMap: fxImage('tricot_relief.webp', { repeat: true }), normalScale: new THREE.Vector2(relief, relief),
    });
    const top = cloth(ch.top, 0.8), legs = cloth(ch.legs, 0.18, 0.04);
    const leather = new THREE.MeshStandardMaterial({ color: new THREE.Color(ch.shoes).lerp(new THREE.Color(0xffffff), 0.03), roughness: 0.55, vertexColors: true });
    const rubber = new THREE.MeshStandardMaterial({ color: 0xcfcbc2, roughness: 0.8, vertexColors: true }), lace = new THREE.MeshStandardMaterial({ color: 0xd8d4cb, roughness: 0.9 });
    this.group = new THREE.Group();
    const add = (geometry, material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = mesh.castShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    const { bust, sides } = allShapes();
    this.bust = add(bust, top);
    for (const s of sides) {
      add(s.arm, top);
      add(s.leg, legs);
      add(s.shoe, leather);
      add(s.sole, rubber);
      for (const g of s.laces) add(g, lace);
    }
    for (const m of [top, legs, leather, rubber]) m.side = THREE.DoubleSide;
    scene.add(this.group);
  }

  // back : recul du corps par rapport aux yeux (m)
  update(dt, player, back = 0) {
    this.time += dt;
    this.group.position.copy(player.position).add(new THREE.Vector3(Math.sin(player.yaw) * back, 0, Math.cos(player.yaw) * back));
    this.group.rotation.y = player.yaw;
    this.bust.scale.z = 1 + 0.012 * Math.sin(this.time * 2.6); // essoufflé
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o.isMesh) o.material.dispose(); });
  }
}
