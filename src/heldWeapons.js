// Armes tenues en main par les personnages vus de l'extérieur (troisième personne), et photographiées pour
// l'écran de choix (portraits.js). Poignée en (0, 0, 0), avant vers -z. La main se referme dessus : voir avatarArms.js.

import * as THREE from 'three';
import { hasProp, prop } from './fx/props.js';
import { Tube } from './fx/cable.js';
import { SHEATH, STONE, makePouch } from './fx/rigs.js';
import { makeBoomerang, makeCapacitor, makeCableCoil, makeConnector } from './weaponModels.js';

const SCALE = 1.15; // un peu plus grandes que nature, pour les reconnaître de loin
const mat = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7 });
const LATEX = new THREE.MeshStandardMaterial({ color: 0xb9813f, roughness: 0.42 });

// ---------- Lance-pierre : l'élastique suit la main gauche ----------
const RELAXED = new THREE.Vector3(0, 0.1, 0.03), DRAWN = new THREE.Vector3(0, 0.062, 0.2), BAND = 9;
// Place de la poche, par rapport à la fourche. pull : 0 au repos, 1 armé (un peu négatif : elle part en avant)
export const pouchAt = (pull, out = new THREE.Vector3()) => out.lerpVectors(RELAXED, DRAWN, pull).multiplyScalar(SCALE);

function makeSlingshot() {
  const g = new THREE.Group(), fork = prop('Fronde'), pouch = makePouch();
  if (!fork || !pouch) return makeSimpleSlingshot();
  const stone = prop('Galet'), bands = [-1, 1].map((side) => ({ side, tube: new Tube(BAND, 0.003, LATEX, 6) }));
  stone.scale.setScalar(STONE);
  g.add(fork, pouch, stone, ...bands.map((b) => b.tube.mesh));
  const points = Array.from({ length: BAND }, () => new THREE.Vector3()), a = new THREE.Vector3(), b = new THREE.Vector3();
  g.userData.setPull = (pull) => {
    const k = Math.max(0, pull);
    pouch.position.lerpVectors(RELAXED, DRAWN, pull);
    pouch.rotation.x = -0.12 - 0.12 * k;
    pouch.morphTargetInfluences[0] = Math.min(1, k * 4);
    stone.position.copy(pouch.position);
    stone.visible = pull > 0.12;
    for (const { side, tube } of bands) {
      a.set(side * 0.0424, 0.1235, 0.004);
      b.set(side * 0.0115, 0, -0.0185).applyEuler(pouch.rotation).add(pouch.position);
      const slack = Math.max(0, 0.06 - a.distanceTo(b));
      points.forEach((p, i) => {
        p.lerpVectors(a, b, i / (BAND - 1));
        p.y -= Math.sin((Math.PI * i) / (BAND - 1)) * slack * 0.75;
      });
      tube.radius = 0.0034 / Math.sqrt(1 + 1.6 * k);
      tube.draw(points);
    }
  };
  g.userData.setPull(0);
  return g;
}

function makeSimpleSlingshot() {
  const g = new THREE.Group(), wood = mat(0x8b5a2b);
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.12, 6), wood));
  for (const s of [-1, 1]) {
    const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.013, 0.1, 6), wood);
    prong.position.set(s * 0.028, 0.095, 0);
    prong.rotation.z = -s * 0.4;
    g.add(prong);
  }
  return g;
}

// ---------- Câble coaxial : enroulé dans la main, le bout pend ----------
// Le bas est vers +y : la main tient le rouleau paume vers le sol. Le bout est caché pendant le coup de fouet
// (remotePlayer.js) : c'est lui qui part.
function makeCoil() {
  const end = new THREE.Group(), plug = makeConnector(), tube = new Tube(14, 0.003, SHEATH, 6);
  const drop = [[0, 0.066, 0.006], [0.004, 0.085, -0.03], [0.006, 0.13, -0.05], [0.006, 0.2, -0.052]];
  tube.draw(new THREE.CatmullRomCurve3(drop.map((p) => new THREE.Vector3(...p))).getPoints(13));
  plug.position.set(0.006, 0.215, -0.052);
  plug.rotation.x = Math.PI / 2;
  end.name = 'cableEnd';
  end.add(tube.mesh, plug);
  return new THREE.Group().add(makeCableCoil(), end);
}

const MAKERS = {
  slingshot: makeSlingshot,
  blowgun: () => prop('Sarbacane') ?? new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.98, 8).rotateX(Math.PI / 2).translate(0, 0, -0.49), mat(0xc2a25a)),
  boomerang: () => prop('Boomerang') ?? makeBoomerang(),
  capacitor: makeCapacitor,
  coax: makeCoil,
};

export function makeHeldWeapon(type) {
  const item = MAKERS[type](), wrapper = new THREE.Group();
  if (type !== 'blowgun') item.scale.multiplyScalar(type === 'capacitor' ? 1 : SCALE);
  item.traverse((o) => { if (o.isMesh && !o.layers.isEnabled(1)) o.castShadow = true; });
  wrapper.add(item);
  wrapper.userData.setPull = item.userData.setPull; // lance-pierre : tend l'élastique
  wrapper.userData.real = hasProp('Fronde');        // sinon, à refaire quand les modèles seront chargés
  return wrapper;
}
