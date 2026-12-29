// Le téléphone de Victor : un peu plus grand qu'un vrai, pour qu'on le voie de loin.
// Il est dans sa main, ou debout contre la vitre, l'écran tourné vers le toit ; dos à la salle, sa lampe et un point rouge.

import * as THREE from 'three';

const SIZE = { x: 0.098, y: 0.2, z: 0.012 };
const HAND = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.1, -0.035), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0)), new THREE.Vector3(1, 1, 1)); // dans la paume, écran vers l'extérieur
const STAND = { position: new THREE.Vector3(-1.42, 1.284 + SIZE.y / 2 + 0.002, 6.055), quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, -0.2, 0, 'YXZ')) }; // tourné vers la danse
const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();

// L'écran : l'image filmée (le toit, le ciel), le bouton rouge et le temps qui défile
function screen() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 264;
  const g = canvas.getContext('2d'), sky = g.createLinearGradient(0, 0, 0, 264);
  sky.addColorStop(0, '#9fb9d4');
  sky.addColorStop(0.55, '#e6e2d8');
  sky.addColorStop(0.56, '#8f8a82');
  sky.addColorStop(1, '#5d5953');
  g.fillStyle = sky;
  g.fillRect(0, 0, 128, 264);
  g.strokeStyle = '#fff';
  g.lineWidth = 5;
  g.beginPath(); g.arc(64, 226, 19, 0, 7); g.stroke();
  g.fillStyle = '#ff3b3b';
  g.beginPath(); g.arc(64, 226, 13, 0, 7); g.fill();
  g.fillStyle = '#fff';
  for (const y of [120, 146, 172]) { g.beginPath(); g.arc(112, y, 7, 0, 7); g.fill(); }
  g.fillRect(12, 244, 56, 5);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export class Phone extends THREE.Group {
  constructor() {
    super();
    const shell = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.32, metalness: 0.5 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x6f747c, roughness: 0.3, metalness: 0.9 });
    const lens = new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.08, metalness: 0.2 });
    this.red = new THREE.MeshBasicMaterial({ color: 0x2a0504 });
    this.lamp = new THREE.MeshBasicMaterial({ color: 0x2b2b28 });
    const add = (geometry, material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      this.add(mesh);
      return mesh;
    };
    const outline = new THREE.Shape(), w = SIZE.x / 2, h = SIZE.y / 2, r = 0.013;
    outline.moveTo(-w + r, -h).lineTo(w - r, -h).absarc(w - r, -h + r, r, -Math.PI / 2, 0).lineTo(w, h - r).absarc(w - r, h - r, r, 0, Math.PI / 2)
      .lineTo(-w + r, h).absarc(-w + r, h - r, r, Math.PI / 2, Math.PI).lineTo(-w, -h + r).absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
    add(new THREE.ExtrudeGeometry(outline, { depth: SIZE.z, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -SIZE.z / 2), [shell, edge]).castShadow = true;
    add(new THREE.PlaneGeometry(SIZE.x * 0.93, SIZE.y * 0.95), new THREE.MeshBasicMaterial({ map: screen() }), 0, 0, SIZE.z / 2 + 0.0004); // écran : +z
    // Dos : le bloc photo, trois objectifs, la lampe et le point rouge
    add(new THREE.BoxGeometry(0.044, 0.046, 0.003), shell, 0.021, 0.07, -SIZE.z / 2 - 0.0015);
    for (const [x, y] of [[0.031, 0.08], [0.031, 0.06], [0.013, 0.07]]) add(new THREE.CylinderGeometry(0.0085, 0.0085, 0.003, 16).rotateX(Math.PI / 2), lens, x, y, -SIZE.z / 2 - 0.0042);
    const dot = (radius, material, x, y) => add(new THREE.CircleGeometry(radius, 16).rotateY(Math.PI), material, x, y, -SIZE.z / 2 - 0.0034);
    dot(0.0045, this.lamp, 0.012, 0.086);
    dot(0.0055, this.red, -0.03, 0.078);
    this.visible = false;
    this.time = 0;
  }

  // set : 0 dans la main, 1 posé contre la vitre
  follow(hand, set) {
    matrix.multiplyMatrices(hand.matrixWorld, HAND).decompose(this.position, this.quaternion, scale);
    if (set <= 0) return;
    this.position.lerp(STAND.position, set);
    this.quaternion.slerp(STAND.quaternion, set);
  }

  // Il filme : la lampe est allumée, le point rouge respire
  film(dt, on) {
    this.time += dt;
    this.lamp.color.setHex(on ? 0xfff4dc : 0x2b2b28);
    this.red.color.setHex(0x2a0504);
    if (on) this.red.color.lerp(new THREE.Color(0xff2a1f), 0.5 + 0.5 * Math.sin(this.time * 5));
  }
}
