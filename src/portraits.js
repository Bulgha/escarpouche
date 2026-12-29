// Images de l'écran de choix : le jeu photographie lui-même ses personnages et ses armes, en 3D, sur fond
// transparent. Ils apparaissent ainsi debout devant le tableau, éclairés par la même lumière chaude que les menus,
// et une nouvelle arme ou un nouveau modèle a son image sans rien préparer.
//
// Une photo par image de jeu au plus, et seulement pendant les menus : jamais en pleine manche.

import * as THREE from 'three';
import { CHARACTERS } from './characters.js';
import { WEAPON_LIST } from './weapons.js';
import { buildAvatar, setAvatarWeaponVisible, animateAvatar, faceReady } from './avatar.js';
import { makeHeldWeapon } from './heldWeapons.js';
import { hasModel } from './models.js';
import { hasProp } from './fx/props.js';

const SIZE = { character: [312, 416], weapon: [436, 160] };
// Angle sous lequel chaque arme est la plus lisible : [rotation x, y, z]
const POSES = {
  slingshot: [0.1, 0.5, 0.5],
  blowgun: [0.12, 1.25, 0.1],
  boomerang: [1.05, 0.25, 0.1],
  capacitor: [0.35, 0.5, 1.15],
  coax: [0.35, 0.55, -1.35],
};

export class Portraits {
  constructor(renderer, onPicture) {
    this.renderer = renderer;
    this.onPicture = onPicture; // (genre, nom, canevas)
    this.done = new Map();      // nom → avec ou sans modèle détaillé
    this.scene = new THREE.Scene();
    // La lumière chaude du titre d'un côté, la nuit bleue de l'autre, un peu de lumière partout
    const lamp = (color, power, x, y, z) => {
      const l = new THREE.DirectionalLight(color, power);
      l.position.set(x, y, z);
      this.scene.add(l);
    };
    lamp(0xffc48a, 3.4, -3, 2.6, 3);
    lamp(0x8fb4ff, 2.2, 3.4, 2.4, -2.2);
    this.scene.add(new THREE.HemisphereLight(0xffe9d2, 0x3a2c22, 0.9));
    this.camera = new THREE.PerspectiveCamera(20, 1, 0.05, 30);
    // Second passage : lumière ramenée à l'écran, et fond transparent sans liseré
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { picture: { value: null } },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D picture; varying vec2 at;
        void main() {
          vec4 p = texture2D(picture, at);
          vec3 c = p.a > 0.0 ? p.rgb / p.a : vec3(0.0);
          c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
          gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), p.a);
        }`,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    }));
    this.screen.frustumCulled = false;
  }

  // À appeler à chaque image tant qu'un menu cache le jeu
  update() {
    for (const [key, ch] of Object.entries(CHARACTERS)) {
      if (ch.illustration || this.done.get(key) === hasModel(key)) continue;
      if (!hasModel(key) && !faceReady(key)) continue; // forme simple : son visage n'est pas encore chargé
      this.done.set(key, hasModel(key));
      return this.shootCharacter(key);
    }
    for (const w of WEAPON_LIST) {
      if (this.done.get(w) === hasProp('Fronde')) continue;
      this.done.set(w, hasProp('Fronde')); // refaite quand le modèle réaliste arrive
      return this.shootWeapon(w);
    }
  }

  shootCharacter(key) {
    const parts = buildAvatar(key);
    setAvatarWeaponVisible(parts, false);
    parts.grip.pose = 'hanging'; // les bras le long du corps
    animateAvatar(parts, 0.4, 0);
    // De trois quarts, tourné vers le milieu du tableau (forme simple : presque de face, pour voir son visage)
    parts.root.rotation.y = Math.PI - (parts.simple ? 0.2 : 0.42);
    const [w, h] = SIZE.character, tall = parts.simple ? 2.1 : 1.92;
    this.camera.aspect = w / h;
    this.camera.position.set(0, 1.12, tall / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.camera.lookAt(0, tall / 2 - 0.05, 0);
    this.onPicture('character', key, this.shoot(parts.root, w, h));
  }

  shootWeapon(type) {
    const item = new THREE.Group();
    item.add(makeHeldWeapon(type));
    item.rotation.set(...(POSES[type] ?? [0, 0, 0]));
    item.updateMatrixWorld(true);
    // On recule juste assez pour que l'arme remplisse le cadre
    const box = new THREE.Box3().setFromObject(item, true), size = box.getSize(new THREE.Vector3());
    item.position.sub(box.getCenter(new THREE.Vector3()));
    const [w, h] = SIZE.weapon, half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.aspect = w / h;
    this.camera.position.set(0, 0, Math.max(size.y, (size.x * h) / w) / 2 / half * 1.08 + size.z / 2);
    this.camera.lookAt(0, 0, 0);
    this.onPicture('weapon', type, this.shoot(item, w, h));
  }

  // Photographie un objet et renvoie un canevas transparent de w × h
  shoot(object, w, h) {
    const { renderer, scene, camera, screen } = this;
    const light = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    const image = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    const shadows = renderer.shadowMap.enabled, clearColor = renderer.getClearColor(new THREE.Color()), clearAlpha = renderer.getClearAlpha();
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(0x000000, 0);
    scene.add(object);
    camera.updateProjectionMatrix();
    renderer.setRenderTarget(light);
    renderer.clear();
    renderer.render(scene, camera);
    scene.remove(object);
    screen.material.uniforms.picture.value = light.texture;
    renderer.setRenderTarget(image);
    renderer.render(screen, camera);
    const pixels = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(image, 0, 0, w, h, pixels);
    renderer.setRenderTarget(null);
    renderer.setClearColor(clearColor, clearAlpha);
    renderer.shadowMap.enabled = shadows;
    light.dispose();
    image.dispose();

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d'), out = g.createImageData(w, h);
    for (let y = 0; y < h; y++) out.data.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); // l'image arrive à l'envers
    g.putImageData(out, 0, 0);
    return canvas;
  }
}
