// Le personnage d'un happening : un modèle, ses mouvements, un visage qui parle et un regard.
//
// Ses mouvements sont en coordonnées du jeu (voir blender/happenings/) : le modèle reste à l'origine et ce sont ses os
// qui l'emmènent. Ses pieds, ses mains et les portes tombent donc juste, et il n'y a rien à déplacer ici.

import * as THREE from 'three';
import { loadActorModel, sendToGPU } from '../models.js';

const { clamp, degToRad } = THREE.MathUtils;
const FACE = ['A', 'E', 'O', 'M', 'Cligne', 'Leve', 'Fronce', 'Joues']; // formes du visage, dans le modèle
const TURN = { side: degToRad(52), up: degToRad(24) };                  // la tête ne tourne pas plus que ça
const FORWARD = new THREE.Vector3(0, 0, 1);                              // le modèle regarde vers +z
const CUT = 0.42; // les cheveux sont découpés dans l'image, là où elle est assez opaque

const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), chest = new THREE.Vector3();

// Silhouette vue à travers les murs et les tables : on sait toujours où regarder et où aller
const ghost = new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color(0xfff0dc) }, uAlpha: { value: 0 } },
  vertexShader: /* glsl */`
    varying float vEdge;
    #include <common>
    #include <morphtarget_pars_vertex>
    #include <skinning_pars_vertex>
    void main() {
      #include <beginnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <defaultnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      #include <project_vertex>
      vEdge = 1.0 - abs(dot(normalize(transformedNormal), normalize(mvPosition.xyz)));
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 uColor;
    uniform float uAlpha;
    varying float vEdge;
    void main() { gl_FragColor = vec4(uColor, uAlpha * (0.2 + 0.8 * vEdge * vEdge)); }`,
  depthFunc: THREE.GreaterDepth, depthWrite: false,
  // Dessinée avec les objets opaques, juste avant le personnage : elle ne se voit que derrière la salle et les joueurs
  blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
});

export class Actor {
  // props : objets de la scène { nom: objet 3D }, préparés et affichés avec lui
  constructor(file, props = {}) {
    this.file = file;
    this.props = props;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.ready = false;
    this.face = Object.fromEntries(FACE.map((name) => [name, 0])); // forme du visage voulue
    this.shape = { ...this.face };                                  // … et celle qu'on voit, qui la rejoint en douceur
    this.gaze = null;    // point regardé, ou null : la tête suit le mouvement
    this.attention = 0;  // 1 : la tête est tournée vers ce point
    this.look = new THREE.Vector2();
    this.blink = 2;
    this.feet = [];
  }

  async load({ scene, renderer, camera }) {
    const { scene: model, animations } = await loadActorModel(this.file);
    this.model = model;
    this.meshes = [];
    const ghosts = [];
    model.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const { name, transparent, alphaTest } = o.material;
      const solid = !transparent && name !== 'Ruban'; // ni les cils, ni les verres de lunettes, ni le ruban adhésif
      o.frustumCulled = false; // ses os l'emmènent loin de l'origine
      o.castShadow = solid;
      o.receiveShadow = true;
      o.renderOrder = 2;
      if (alphaTest) Object.assign(o.material, { alphaTest: CUT, alphaToCoverage: true });
      if (o.morphTargetDictionary) this.meshes.push(o);
      if (solid && !alphaTest) ghosts.push(o);
    });
    for (const o of ghosts) {
      const copy = new THREE.SkinnedMesh(o.geometry, ghost);
      copy.bind(o.skeleton, o.bindMatrix);
      copy.frustumCulled = false;
      copy.renderOrder = 1;
      o.parent.add(copy);
    }
    this.tape = model.getObjectByName('Ruban');
    this.bones = Object.fromEntries(['hips', 'spine', 'chest', 'neck', 'head', 'foot_L', 'foot_R', 'hand_L', 'hand_R'].map((n) => [n, model.getObjectByName(n)]));
    model.updateMatrixWorld(true);
    // Orientation des os au repos : la tête regarde alors droit devant
    this.rest = Object.fromEntries(['chest', 'head'].map((n) => [n, this.bones[n].getWorldQuaternion(new THREE.Quaternion()).invert()]));
    this.feet = ['foot_L', 'foot_R'].map((n) => ({ bone: this.bones[n], low: this.bones[n].getWorldPosition(v1).y, up: false }));
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = Object.fromEntries(animations.map((clip) => [clip.name, this.mixer.clipAction(clip)]));
    this.duration = Object.fromEntries(animations.map((clip) => [clip.name, clip.duration]));
    this.group.add(model, ...Object.values(this.props));
    await sendToGPU(this.group, { scene, renderer, camera });
    scene.add(this.group);
    this.ready = true;
  }

  show(on) {
    this.group.visible = on && this.ready;
    if (on) return;
    this.gaze = null;
    this.attention = this.fade = 0;
    ghost.uniforms.uAlpha.value = 0;
    this.playing = null;
    this.mixer?.stopAllAction();
    for (const name of FACE) this.face[name] = this.shape[name] = 0;
  }

  // À appeler à chaque image : il en est à l'instant `at` du mouvement `name`, qui prend la suite du précédent en `fade`
  // secondes. Le mouvement suit donc l'horloge de la scène, même quand l'image saccade.
  play(name, { at = 0, loop = false, fade = 0.2 } = {}) {
    this.at = at;
    if (!this.ready || this.playing === name) return;
    const next = this.actions[name], before = this.actions[this.playing];
    next.reset().setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity).play();
    next.clampWhenFinished = true;
    if (before && fade > 0) next.crossFadeFrom(before, fade, false);
    else before?.stop();
    this.playing = name;
  }

  // ghost : à quel point montrer sa silhouette à travers ce qui le cache (de 0 à 1)
  update(dt, { ghost: shown = 0 } = {}) {
    if (!this.group.visible) return;
    if (this.playing) this.actions[this.playing].time = Math.min(this.at, this.duration[this.playing]) - dt;
    this.mixer.update(dt);
    this.group.updateMatrixWorld(true);
    this.turnHead(dt);
    // Le visage
    this.blink -= dt;
    if (this.blink < -0.16) this.blink = 1.6 + Math.random() * 3.4;
    const wink = this.blink < 0 ? Math.sin((Math.PI * -this.blink) / 0.16) : 0;
    for (const name of FACE) {
      const wanted = name === 'Cligne' ? Math.max(this.face.Cligne, wink) : this.face[name];
      this.shape[name] += (wanted - this.shape[name]) * (name === 'Cligne' ? 1 : 1 - Math.exp(-(name === 'Leve' || name === 'Fronce' ? 9 : 24) * dt));
    }
    for (const mesh of this.meshes) for (const name of FACE) {
      const i = mesh.morphTargetDictionary[name];
      if (i !== undefined) mesh.morphTargetInfluences[i] = this.shape[name];
    }
    const { uAlpha } = ghost.uniforms;
    uAlpha.value += (0.7 * shown - uAlpha.value) * (1 - Math.exp(-5 * dt));
  }

  // Tourne le cou et la tête vers `gaze`, par-dessus le mouvement
  turnHead(dt) {
    const { neck, head } = this.bones;
    this.attention += ((this.gaze ? 1 : 0) - this.attention) * (1 - Math.exp(-4 * dt));
    if (this.attention < 0.01) return;
    // Direction du buste, puis celle du regard par rapport à lui
    chest.copy(FORWARD).applyQuaternion(this.bones.chest.getWorldQuaternion(q1).multiply(this.rest.chest));
    const heading = Math.atan2(chest.x, chest.z);
    if (this.gaze) {
      head.getWorldPosition(v1);
      v2.copy(this.gaze).sub(v1);
      const side = Math.atan2(v2.x, v2.z) - heading, k = 1 - Math.exp(-5 * dt);
      this.look.x += (clamp(Math.atan2(Math.sin(side), Math.cos(side)), -TURN.side, TURN.side) - this.look.x) * k;
      this.look.y += (clamp(Math.atan2(v2.y - 0.08, Math.hypot(v2.x, v2.z)), -TURN.up, TURN.up) - this.look.y) * k;
    }
    const yaw = heading + this.look.x, flat = Math.cos(this.look.y);
    v2.set(Math.sin(yaw) * flat, Math.sin(this.look.y), Math.cos(yaw) * flat);
    // Rotation qui manque, partagée entre le cou et la tête
    v1.copy(FORWARD).applyQuaternion(head.getWorldQuaternion(q1).multiply(this.rest.head));
    q3.setFromUnitVectors(v1, v2);
    for (const [bone, share] of [[neck, 0.4], [head, 0.6]]) {
      q2.identity().slerp(q3, share * this.attention);
      bone.parent.getWorldQuaternion(q1);
      bone.quaternion.premultiply(q1).premultiply(q2).premultiply(q1.invert());
      bone.updateMatrixWorld(true);
    }
  }

  // Milieu de la tête, dans la salle
  headAt(out) {
    if (!this.group.visible) return null;
    this.bones.head.getWorldPosition(out);
    out.y += 0.06;
    return out;
  }

  // Milieu du corps, et hauteur de son pied le plus bas
  middleAt(out) {
    if (!this.group.visible) return null;
    this.bones.hips.getWorldPosition(out);
    return out.lerp(this.bones.head.getWorldPosition(v1), 0.5);
  }

  lowest() { return Math.min(...this.feet.map((foot) => foot.bone.getWorldPosition(v1).y - foot.low)); }

  // Pieds qui viennent de se poser : fn(position) pour chaque pas. floor : hauteur du sol
  steps(fn, floor = 0) {
    if (!this.group.visible) return;
    for (const foot of this.feet) {
      foot.bone.getWorldPosition(v1);
      const height = v1.y - foot.low - floor;
      if (height > 0.05) foot.up = true;
      else if (foot.up && height < 0.022) { foot.up = false; fn(v1.clone().setY(floor + 0.05)); }
    }
  }
}
