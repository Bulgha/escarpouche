// Petits signes lumineux au-dessus des joueurs (endormi, figé, bourré, dégâts doublés, équipe…) : un fil de lampe
// à incandescence plié en forme de dessin, comme le titre du jeu.

import * as THREE from 'three';

const WARM = ['#fff3e0', '#ff9e4a'], COLD = ['#eef5ff', '#6fa4ff'], RED = ['#ffe9e4', '#ff6a50'], PLAIN = ['#fffaf0', '#d8c6a8'];

// Chaque signe : un tracé dans un carré de 64 (syntaxe SVG) et ses couleurs [fil, halo]
const wave = () => { // vibration qui s'amortit
  let d = 'M4 32';
  for (let x = 5; x <= 60; x++) d += ` L${x} ${(32 - 21 * Math.sin((x - 4) * 0.62) * Math.min(1, (x - 4) / 7) * Math.exp(-(x - 4) / 34)).toFixed(1)}`;
  return d;
};
const SIGNS = {
  sleep: ['M6 26 H25 L6 48 H25 M31 17 H45 L31 33 H45 M50 9 H60 L50 20 H60', COLD],
  frozen: ['M17 7 H47 M17 57 H47 M21 7 C21 26 43 38 43 57 M43 7 C43 26 21 38 21 57 M28 51 H36 M29 17 H35', COLD],
  question: ['M21 21 C21 12 27 7 33 7 C41 7 46 13 46 20 C46 30 33 31 33 44 M33 55 V56', WARM],
  right: ['M10 34 L26 50 L55 14', WARM],
  wrong: ['M14 14 L50 50 M50 14 L14 50', RED],
  drunk: ['M10 13 H54 L32 37 Z M32 37 V56 M21 56 H43 M17 20 H47 M41 6 V7 M48 3 V4', WARM],
  tremor: [wave(), WARM],
  boost: ['M6 28 L22 46 M22 28 L6 46 M31 21 C31 5 55 6 55 21 C55 34 37 39 31 55 H57', WARM],
  task: ['M25 57 C22 46 27 39 33 32 C38 26 40 17 34 7 C33 14 33 20 32 25 C31 20 31 14 30 7 C24 17 26 26 31 32 C37 39 42 46 39 57 M32 29 V30', WARM],
  tied: ['M27 37 L20 44 A8 8 0 0 1 9 33 L20 22 A8 8 0 0 1 31 22 M37 27 L44 20 A8 8 0 0 1 55 31 L44 42 A8 8 0 0 1 33 42 M25 39 L39 25', PLAIN],
  team: ['M14 22 L32 42 L50 22', null], // au-dessus d'un coéquipier ou d'un adversaire, à la couleur de son équipe
};

const SIZE = 192, images = new Map();

// Le fil et sa lueur, sur une ombre très douce qui le garde lisible devant un mur clair
function draw(kind, color) {
  const key = kind + (color ?? '');
  if (images.has(key)) return images.get(key);
  const [path, colors] = SIGNS[kind], [wire, halo] = colors ?? ['#ffffff', color];
  const c = document.createElement('canvas'), g = c.getContext('2d'), shape = new Path2D(path);
  c.width = c.height = SIZE;
  const dark = g.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE / 2);
  dark.addColorStop(0, 'rgba(12, 9, 7, 0.46)');
  dark.addColorStop(0.5, 'rgba(12, 9, 7, 0.24)');
  dark.addColorStop(1, 'rgba(12, 9, 7, 0)');
  g.fillStyle = dark;
  g.fillRect(0, 0, SIZE, SIZE);
  g.translate(SIZE * 0.17, SIZE * 0.17);
  g.scale((SIZE * 0.66) / 64, (SIZE * 0.66) / 64);
  g.lineCap = g.lineJoin = 'round';
  g.shadowColor = g.strokeStyle = halo;
  for (const [width, blur, alpha] of [[5.5, 34, 0.5], [4.6, 16, 0.75], [4.2, 5, 1]]) {
    Object.assign(g, { lineWidth: width, shadowBlur: blur, globalAlpha: alpha });
    g.stroke(shape);
  }
  Object.assign(g, { strokeStyle: wire, shadowColor: wire, lineWidth: 2.4, shadowBlur: 3, globalAlpha: 1 });
  g.stroke(shape);
  const image = new THREE.CanvasTexture(c);
  image.colorSpace = THREE.SRGBColorSpace;
  image.anisotropy = 4;
  images.set(key, image);
  return image;
}

// Signe toujours tourné vers la caméra. through : visible aussi à travers les murs et les meubles
export function filament(kind, { color = null, height = 0.42, through = true } = {}) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: draw(kind, color), depthTest: !through, depthWrite: false, transparent: true, toneMapped: false }));
  sprite.scale.setScalar(height / 0.66);
  sprite.renderOrder = 20;
  return sprite;
}

// Allumage : le fil rougit, dépasse un peu, puis se stabilise ; ensuite sa lumière frémit à peine
export function glowing(sprite, age) {
  const on = Math.min(1, age / 0.22);
  sprite.material.opacity = on * on * (1 - 0.05 * (1 + Math.sin(age * 9) * Math.sin(age * 23)));
  sprite.material.color.setScalar(0.72 + 0.28 * on);
}
