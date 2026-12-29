// Lueurs posées dans la salle : repère de la frappe aérienne, anneaux au sol, projecteur… Des surfaces
// transparentes dont la lumière est calculée point par point.
//
//   new Glow(forme, couleur, programme, { cover, through, order, uniforms })
//   programme : corps d'une fonction GLSL qui renvoie la lumière (0 à 1) à la place vUv, uTime secondes après l'apparition
//   cover     : part de la couleur qui cache ce qu'il y a derrière (sur un mur clair, une lumière seule serait trop pâle)
//   through   : force à travers les murs et les meubles (0 : cachée, comme un vrai objet)
//   uniforms  : réglages du programme, nombres ou images

import * as THREE from 'three';
import { FX_LAYER } from './sprites.js';
import { SHINE } from './environment.js';

const VERTEX = /* glsl */`
  varying vec2 vUv;
  varying vec3 vSide, vEye;
  void main() {
    vUv = uv;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vSide = normalMatrix * normal;
    vEye = -view.xyz;
    gl_Position = projectionMatrix * view;
  }`;

export class Glow extends THREE.Group {
  constructor(geometry, color, light, { cover = 0.4, through = 0, order = 7, uniforms = {} } = {}) {
    super();
    this.shared = { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uFade: { value: 1 }, ...uniforms };
    const layer = (level, seen) => {
      const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        uniforms: { ...this.shared, uLevel: { value: level } },
        vertexShader: VERTEX,
        fragmentShader: /* glsl */`
          uniform vec3 uColor;
          uniform float uTime, uFade, uLevel;
          ${Object.keys(uniforms).map((name) => `uniform ${uniforms[name].value?.isTexture ? 'sampler2D' : 'float'} ${name};`).join('\n')}
          varying vec2 vUv;
          varying vec3 vSide, vEye;
          ${SHINE}
          float light() { ${light} }
          void main() {
            float l = light() * uFade * uLevel * smoothstep(0.1, 0.6, length(vEye));
            if (l < 0.004) discard;
            float a = min(1.0, l) * ${cover.toFixed(2)};
            gl_FragColor = vec4(screen(uColor) * a + shine(uColor * l) * ${(1 - cover).toFixed(2)}, a);
          }`,
        transparent: true, depthWrite: false, depthTest: seen, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }));
      mesh.layers.set(FX_LAYER);
      mesh.renderOrder = seen ? order : order + 8;
      this.add(mesh);
    };
    layer(1 - through * 0.7, true);
    if (through) layer(through, false);
  }

  set time(t) { this.shared.uTime.value = t; }
  set fade(k) { this.shared.uFade.value = k; this.visible = k > 0.003; }
  set(name, value) { this.shared[name].value = value; }
}

// Formes les plus courantes : posée au sol (carré de côté 2 × rayon), ou debout, à tourner vers la caméra
export const flat = (radius) => new THREE.PlaneGeometry(2 * radius, 2 * radius).rotateX(-Math.PI / 2);
export const upright = (width, height) => new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0);

// Rai de lumière vertical qui se perd vers le haut
export const SHAFT = `float d = abs(vUv.x * 2.0 - 1.0), up = vUv.y;
  float rise = 0.75 + 0.25 * sin(up * 18.0 - uTime * 6.0);
  return (exp(-d * d * 190.0) * 0.9 + exp(-d * 7.0) * 0.26) * pow(1.0 - up, 1.25) * smoothstep(0.0, 0.03, up) * rise;`;

// Tourne un rai de lumière vers la caméra, autour de la verticale (son parent ne doit pas être tourné)
export function faceCamera(shaft, camera) {
  const p = shaft.parent.position;
  shaft.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
}
