// Dessin de chaque image : la salle, puis les mains du joueur par-dessus, puis les effets d'écran
// (bave, givre, ivresse, vue aplatie, paupières…, voir screenEffects.js) quand il y en a.
//
// La fumée doit s'estomper là où elle touche un meuble, sans arête nette : quand il y en a, on dessine d'abord
// la salle en petit, sans couleurs, pour connaître la distance de chaque point.

import * as THREE from 'three';
import { sprites, FX_LAYER } from './sprites.js';
import { shake } from './shake.js';
import { updateEnvironment } from './environment.js';
import { ScreenEffects } from './screenEffects.js';

const size = new THREE.Vector2();

export class Screen {
  constructor(renderer, scene, camera, viewmodel) {
    Object.assign(this, { renderer, scene, camera, viewmodel });
    camera.layers.enable(FX_LAYER);
    viewmodel.camera.layers.enable(FX_LAYER);
    this.distance = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.distance.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.plain = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    sprites.uniforms.uDepth.value = this.distance.depthTexture;
    sprites.uniforms.uRange.value.set(camera.near, camera.far);
    this.effects = new ScreenEffects(renderer);
  }

  render() {
    const { renderer, scene, camera, viewmodel } = this;
    if (renderer.getContext().isContextLost()) return;
    updateEnvironment(camera);
    const settle = shake.apply(camera);
    renderer.autoClear = true;
    this.measure();
    const target = this.effects.begin(); // image à retoucher, ou null : directement à l'écran
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    if (viewmodel.visible) {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(viewmodel.scene, viewmodel.camera);
      renderer.autoClear = true;
    }
    if (target) this.effects.finish();
    renderer.setRenderTarget(null);
    settle();
  }

  // Distances de la salle, en demi-taille, seulement s'il y a de la fumée ou du feu
  measure() {
    const { renderer, scene, camera, distance } = this, U = sprites.uniforms;
    const cloudy = sprites.mesh?.visible && sprites.cloudy;
    U.uSoft.value = cloudy ? 1 : 0;
    renderer.getDrawingBufferSize(size);
    U.uScreen.value.copy(size);
    if (!cloudy) return;
    const w = Math.ceil(size.x / 2), h = Math.ceil(size.y / 2);
    if (distance.width !== w || distance.height !== h) distance.setSize(w, h);
    const shadows = renderer.shadowMap.autoUpdate, background = scene.background;
    renderer.shadowMap.autoUpdate = false;
    scene.background = null;
    scene.overrideMaterial = this.plain;
    camera.layers.disable(FX_LAYER);
    renderer.setRenderTarget(distance);
    renderer.render(scene, camera);
    camera.layers.enable(FX_LAYER);
    scene.overrideMaterial = null;
    scene.background = background;
    renderer.shadowMap.autoUpdate = shadows;
  }
}
