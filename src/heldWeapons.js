// Armes tenues en main par les personnages vus de l'extérieur (troisième personne).
// Chaque arme est construite avec la poignée en (0, 0, 0) et l'avant vers -z.

import * as THREE from 'three';
import { makeCapacitor, makeCableCoil, makeCableEnd } from './weaponModels.js';

const mat = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7 });

export function makeHeldWeapon(type) {
  const g = new THREE.Group();
  if (type === 'slingshot') {
    const wood = mat(0x8b5a2b);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.13, 6), wood);
    g.add(handle);
    for (const s of [-1, 1]) {
      const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.11, 6), wood);
      prong.position.set(s * 0.035, 0.11, 0);
      prong.rotation.z = -s * 0.4;
      g.add(prong);
    }
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.012, 0.012), mat(0x552222));
    band.position.y = 0.16;
    g.add(band);
    g.rotation.x = -0.35; // fourche un peu inclinée vers l'avant
  } else if (type === 'blowgun') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.75, 8).rotateX(Math.PI / 2), mat(0x6e8b3d));
    tube.position.z = -0.25;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 4, 8), mat(0xffd23f));
    ring.position.z = -0.6;
    g.add(tube, ring);
  } else if (type === 'boomerang') {
    const m = mat(0xc8782a);
    for (const s of [1, -1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.06), m);
      arm.position.set(s * 0.1, 0, -0.03);
      arm.rotation.y = s * 0.5;
      g.add(arm);
    }
  } else if (type === 'capacitor') {
    const c = makeCapacitor();
    c.scale.setScalar(0.75);
    c.position.y = 0.06; // tenu par le bas, pattes dans la paume
    g.add(c);
  } else if (type === 'coax') {
    const coil = makeCableCoil();
    coil.scale.setScalar(1.3);
    const end = makeCableEnd(0.16);
    end.name = 'cableEnd'; // caché pendant le coup de fouet (remotePlayer.js)
    end.position.set(0, -0.06, -0.03);
    end.rotation.x = -0.6; // le bout du câble pend devant la main
    g.add(coil, end);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const wrapper = new THREE.Group();
  wrapper.add(g);
  return wrapper;
}
