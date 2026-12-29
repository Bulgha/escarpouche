// Le corps du joueur local, vu par lui-même quand il baisse les yeux (d'habitude, on ne voit que ses mains).
// Il ne sert que quand une capacité le montre : ligoté à une chaise.

import * as THREE from 'three';
import { buildAvatar, animateAvatar, hideHead, setAvatarWeaponVisible } from '../avatar.js';
import { hasModel } from '../models.js';
import { CHARACTERS } from '../characters.js';
import { fxImage } from './props.js';

export class SelfBody {
  constructor(scene, character, pose) {
    Object.assign(this, { character, pose });
    this.group = new THREE.Group();
    scene.add(this.group);
    this.build();
  }

  build() {
    this.parts?.root.removeFromParent();
    this.parts = buildAvatar(this.character);
    hideHead(this.parts);
    setAvatarWeaponVisible(this.parts, false);
    this.parts.grip.pose = this.pose;
    this.group.add(this.parts.root);
    // Sans tête, le haut du modèle est creux : le buste est remplacé par une forme pleine, à la couleur du haut
    this.parts.model?.getObjectByName('chest')?.scale.setScalar(0.001);
    this.bust ??= new THREE.Mesh(bustShape(), new THREE.MeshStandardMaterial({ roughness: 0.92, normalMap: fxImage('tricot_relief.webp', { repeat: true }) }));
    this.bust.material.color.set(CHARACTERS[this.character].top).lerp(new THREE.Color(0xffffff), 0.05);
    this.bust.position.set(0, 0.87, 0.01);
    this.bust.visible = !this.parts.simple;
    this.group.add(this.bust);
  }

  // back : recul du corps par rapport aux yeux (m)
  update(dt, player, back = 0) {
    if (this.parts.simple && hasModel(this.character)) this.build();
    this.group.position.copy(player.position).add(new THREE.Vector3(Math.sin(player.yaw) * back, 0, Math.cos(player.yaw) * back));
    this.group.rotation.y = player.yaw;
    animateAvatar(this.parts, dt, 0, Math.max(0, player.pitch) * 0.3);
  }

  dispose() {
    this.group.removeFromParent();
    this.bust.geometry.dispose();
    this.bust.material.dispose();
  }
}

// Buste : une sphère écrasée, plus carrée aux épaules
function bustShape() {
  const g = new THREE.SphereGeometry(1, 48, 32), p = g.attributes.position, uv = g.attributes.uv;
  const square = (v, k) => Math.sign(v) * Math.abs(v) ** k;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, square(p.getX(i), 0.8) * 0.245, square(p.getY(i), 0.75) * 0.31, square(p.getZ(i), 0.9) * 0.185);
    uv.setXY(i, uv.getX(i) * 5, uv.getY(i) * 3);
  }
  g.computeVertexNormals();
  return g;
}
