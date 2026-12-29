// La vraie salle de TP : les salles 113 et 112 et leur bout de couloir, refaites d'après un scan 3D.
//
// - L'affichage est dans public/models/salle_tp.glb (murs, paillasses, instruments, mobilier) : 5 Mo,
//   téléchargé seulement quand on va dans cette salle.
// - En attendant (ou si le fichier manque), on voit une version simple, faite de boîtes. On peut jouer
//   tout de suite : les murs et les meubles bloquent exactement aux mêmes endroits (SOLIDS, plus bas).
// - La lumière de la salle est calculée d'avance et rangée dans le modèle : les lampes du jeu ne
//   l'éclairent pas, elles n'y ajoutent que l'ombre des joueurs et des objets.
// - Les fenêtres donnent sur le toit du bâtiment voisin, au soleil. Une fenêtre, la porte de la 113 et celle du
//   bout du couloir s'ouvrent pour de vrai, pendant les happenings (voir happenings/openings.js).
//
// Ici les mesures sont celles du scan, en mètres : x de gauche (tableau blanc de la 113) à droite
// (armoires de la 112), z du couloir vers les fenêtres. Tout est ensuite agrandi (CONFIG.realRoom.scale)
// et centré, comme les autres salles.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { loadRoomModel } from './models.js';
import { setRealReflections } from './fx/environment.js';
import { prepareSurfaces } from './fx/surfaces.js';
import { FX_LAYER } from './fx/sprites.js';
import { Openings } from './happenings/openings.js';

const CENTER = { x: 0.075, z: -0.2 }; // milieu de la salle, couloir compris

const WALL = 0xe0a45c, WOOD = 0xb9793a, TABLE = 0xe9e6de, METAL = 0x2b2d33, BEIGE = 0xcfc48f;
const CARTON = 0xb98d5b, GREY = 0xc4ccc4, WHITE = 0xeeeeea;

// Ce qui bloque joueurs et projectiles : x min, x max, z min, z max, hauteur, couleur (version simple), bas.
// Les tabourets, les poubelles et les objets posés sur les tables ne bloquent pas, comme dans les autres salles.
// Les meubles bloquent quelques centimètres en retrait de leurs bords, pour circuler sans accrocher les coins.
const TOP = 3.27;                         // plafond
const BENCH = 1 / CONFIG.realRoom.scale;  // paillasses : 1 m de haut une fois agrandies, comme les autres (on peut sauter dessus)
const SOLIDS = [
  // Murs
  [-9.4, 9.55, 4.47, 4.9, TOP, WALL],        // fenêtres sur l'extérieur
  [-9, -8.6, -3.1, 4.47, TOP, WALL],         // à gauche : tableau blanc de la 113
  [8.75, 9.15, -3.1, 4.47, TOP, WALL],       // à droite : écran de la 112
  [-9, -6.77, -3.1, -2.7, TOP, WALL],        // côté couloir, avec les deux portes
  [-5.55, 5.74, -3.1, -2.7, TOP, WALL],
  [6.93, 9.15, -3.1, -2.7, TOP, WALL],
  [-6.77, -5.55, -3.1, -2.7, TOP, WALL, 2.2],  // au-dessus de la porte 113
  [5.74, 6.93, -3.1, -2.7, TOP, WALL, 2.2],    // au-dessus de la porte 112
  // Couloir : il relie les deux portes
  [-9.4, 9.55, -5.35, -4.95, TOP, WHITE],
  [-9.4, -9, -4.95, -3.1, TOP, WHITE],
  [9.15, 9.55, -4.95, -3.1, TOP, WHITE],
  // Plafonds : couloir, puis salles
  [-9, 9.15, -4.95, -3.1, TOP, WHITE, 2.75],
  [-9.4, 9.55, -5.35, 4.9, TOP + 0.4, WHITE, TOP],
  // Poteaux
  [-8.6, -8.1, -2.7, -2.33, 3, WALL],
  [8.25, 8.75, -2.7, -2.35, 3, WALL],
  [-8.32, -8.1, 4.28, 4.47, 3, WALL],
  [8.28, 8.49, 4.28, 4.47, 3, WALL],
  [-0.07, 0.2, 4.25, 4.47, 3, WALL],
  // Cloison entre la 113 et la 112 : ouverte à deux endroits
  [-0.18, -0.01, -2.7, -2.32, TOP, WOOD],
  [-0.18, -0.01, 0.65, 2.15, TOP, WOOD],
  [-0.18, -0.01, 3.23, 4.47, TOP, WOOD],
  [-0.18, -0.01, -2.7, 4.47, TOP, WOOD, 2.62], // au-dessus des ouvertures
  // Rangées de trois paillasses, contre les fenêtres : quatre dans la 113, deux dans la 112
  ...[-7.25, -5.29, -3.5, -1.66, 0.81, 2.95].map((x) => [x, x + 0.97, -1.48, 4.47, BENCH, TABLE]),
  [4.79, 5.76, -0.58, 1.13, BENCH, TABLE],     // table de démonstration
  [-7.8, -7.25, 2.92, 4.47, 0.77, TABLE],      // petites tables dans le coin
  // Rangements
  [-8.6, -8.02, -2.31, -1.33, 1.96, BEIGE],    // l'allée est étroite à côté : on le frôle
  [8.12, 8.75, -2.32, 1.36, 2.03, METAL],
  [8.17, 8.75, 1.36, 2.59, 2.03, WHITE],
  [4.83, 5.8, 1.13, 1.82, 1.04, GREY],
  [5.07, 7.05, 3.9, 4.47, 1.05, GREY],
  [0.64, 0.8, 0.68, 1.72, 1.38, METAL],        // porte-cordons
  [7.95, 8.58, 2.69, 3.81, 0.34, CARTON],
  [7.63, 7.97, 4.02, 4.47, 0.3, CARTON],
  [4.6, 5.04, 3.98, 4.47, 0.34, CARTON],
];

// Un endroit du scan (m), à sa place dans le jeu
export const fromScan = (x, y, z) => new THREE.Vector3(x - CENTER.x, y, z - CENTER.z).multiplyScalar(CONFIG.realRoom.scale);

// Construit la salle : { group, colliders } comme les autres (voir map.js), et ce qui s'y ouvre
export function buildRealRoom({ scene, renderer, camera }, conf) {
  const group = new THREE.Group();
  group.scale.setScalar(conf.scale);
  group.position.set(-CENTER.x * conf.scale, 0, -CENTER.z * conf.scale);
  group.updateMatrixWorld(true);
  scene.add(group);

  const colliders = SOLIDS.map(([x0, x1, z0, z1, top, , bottom = 0]) =>
    new THREE.Box3(new THREE.Vector3(x0, bottom, z0), new THREE.Vector3(x1, top, z1)).applyMatrix4(group.matrixWorld));

  const openings = new Openings();
  const simple = simpleRoom();
  group.add(simple);
  loadRoomModel('salle_tp.glb', 'salle_tp_reflets.webp', async ({ scene: model }, reflections) => {
    prepare(model, reflections, group);
    openings.bind(model);
    setRealReflections(reflections.image); // les objets brillants (armes, mains…) reflètent aussi cette salle
    await sendToGPU(model, { scene, renderer, camera });
    group.remove(simple);
    group.add(model);
    prepareSurfaces(); // les impacts se posent maintenant sur les vraies surfaces
  });
  return { group, colliders, openings };
}

// Version simple : une boîte par obstacle, et un sol
function simpleRoom() {
  const group = new THREE.Group();
  const paint = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8 });
  for (const [x0, x1, z0, z1, top, color, bottom = 0] of SOLIDS) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, top - bottom, z1 - z0), paint(color));
    mesh.position.set((x0 + x1) / 2, (top + bottom) / 2, (z0 + z1) / 2);
    mesh.castShadow = top < 2.5; // les meubles ; pas les murs ni les plafonds, ils mettraient toute la salle à l'ombre
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18.95, 9.9).rotateX(-Math.PI / 2), paint(0xc9a184));
  floor.position.set(CENTER.x, 0, CENTER.z);
  floor.receiveShadow = true;
  group.add(floor);
  return group;
}

// ---------- Modèle détaillé ----------

function prepare(model, reflections, group) {
  const uniforms = {
    uReflections: { value: reflections },
    uToScan: { value: group.matrixWorld.clone().invert() }, // du jeu vers les mètres du scan
  };
  model.traverse((o) => {
    if (!o.isMesh) return;
    const outside = o.name.startsWith('Toit_'); // le toit voisin, au soleil
    o.receiveShadow = !outside;
    if (o.material.transparent) { // les vitres avant les effets du jeu (fumée, zones…)
      o.renderOrder = -1;
      o.layers.set(FX_LAYER);
    }
    // Sol et murs nets même vus de biais ; le relief peut l'être moins, ça ne se voit pas
    for (const [key, level] of [['map', 4], ['normalMap', 2], ['roughnessMap', 2]]) {
      if (o.material[key]) o.material[key].anisotropy = level;
    }
    bakedLight(o.material, uniforms, outside);
  });
}

// Envoie d'avance les images et les programmes à la carte graphique : la salle apparaît sans figer le jeu.
// Au bout de 4 s, on l'affiche quoi qu'il arrive (onglet caché, carte graphique occupée…).
async function sendToGPU(model, { scene, renderer, camera }) {
  const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  const send = async () => {
    const images = new Set();
    model.traverse((o) => {
      for (const v of Object.values(o.material ?? {})) if (v?.isTexture) images.add(v);
    });
    for (const image of images) {
      renderer.initTexture(image);
      await wait(16); // une image à la fois
    }
    await renderer.compileAsync(model, camera, scene);
  };
  await Promise.race([send().catch(() => {}), wait(4000)]);
}

// Lumière calculée d'avance (dans Blender) : une image pour les grandes surfaces (rangée dans aoMap),
// une couleur par sommet pour les petits objets (attribut _light). S'y ajoutent les reflets de la salle,
// l'ombre des joueurs, et un rendu « photo » (courbe ACES) propre à cette salle.
// Ce calcul est refait pour chaque point de l'écran : il doit rester léger pour les ordinateurs portables.
const MATTE = ['Crepi_Orange', 'Enduit_Orange', 'Plafond_Dalles', 'Toile_Ecran', 'Carton']; // aucun reflet visible

function bakedLight(material, uniforms, outside) {
  if (MATTE.includes(material.name)) material.defines = { ...material.defines, MATTE: '' };
  if (outside) material.defines = { ...material.defines, OUTSIDE: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform mat4 uToScan;
        varying vec3 vScan;
        #ifndef USE_AOMAP
          attribute vec4 _light;
          varying vec3 vLight;
        #endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vScan = (uToScan * modelMatrix * vec4(transformed, 1.0)).xyz;
        #ifndef USE_AOMAP
          vLight = _light.rgb;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>
        ${FRAGMENT_TOOLS}`)
      .replace('#include <lights_fragment_begin>', FRAGMENT_LIGHT)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <aomap_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = filmic(gl_FragColor.rgb);');
  };
}

const FRAGMENT_TOOLS = /* glsl */`
  uniform sampler2D uReflections;
  varying vec3 vScan;
  #ifndef USE_AOMAP
    varying vec3 vLight;
  #endif

  // Ombre des joueurs et des objets du jeu, de 0 (à l'ombre) à 1. Celle de Three.js fait 17 mesures partout ;
  // ici 5 suffisent, sauf sur le bord d'une ombre.
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && !defined(OUTSIDE)
    float lit(vec2 p, float depth) {
      return step(depth, unpackRGBAToDepth(textureLod(directionalShadowMap[0], p, 0.0)));
    }
    float gameShadow() {
      vec3 p = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
      p.z += directionalLightShadows[0].shadowBias;
      vec2 r = directionalLightShadows[0].shadowRadius / directionalLightShadows[0].shadowMapSize;
      float n = lit(p.xy, p.z) + lit(p.xy - r, p.z) + lit(p.xy + r, p.z)
        + lit(p.xy + vec2(r.x, -r.y), p.z) + lit(p.xy + vec2(-r.x, r.y), p.z);
      if (n == 0.0 || n == 5.0) return n / 5.0;
      n = 0.0;
      for (int i = 0; i < 16; i++) n += lit(p.xy + r * (vec2(i % 4, i / 4) / 1.5 - 1.0), p.z);
      return n / 16.0;
    }
  #else
    float gameShadow() { return 1.0; }
  #endif

  // Image des reflets : la 113 à gauche, la 112 à droite ; 6 étages, du plus net au plus flou
  vec3 reflectionLevel(vec2 p, float side, float level) {
    p = mix(vec2(0.5 / 512.0, 0.5 / 256.0), vec2(511.5 / 512.0, 255.5 / 256.0), p);
    vec3 c = texture2D(uReflections, vec2((p.x + side) / 2.0, (level + p.y) / 6.0)).rgb;
    return pow(c, vec3(2.2)) * 6.0;
  }

  // Ce qu'on voit dans la direction dir depuis ce point : on cherche où le rayon touche les murs
  vec3 reflections(vec3 dir, float rough) {
    #ifdef OUTSIDE // dehors : le ciel, et le gravier en dessous
      return mix(vec3(0.62, 0.6, 0.55), mix(vec3(0.95, 1.05, 1.15), vec3(0.4, 0.62, 1.0), max(dir.y, 0.0)), smoothstep(-0.25 - rough, 0.1 + rough, dir.y));
    #endif
    bool corridor = vScan.z < -2.72;
    float side = !corridor && vScan.x > -0.1 ? 1.0 : 0.0;
    vec3 lo = corridor ? vec3(-9.0, 0.0, -4.95) : vec3(side > 0.5 ? -0.1 : -8.6, 0.0, -2.7);
    vec3 hi = corridor ? vec3(9.15, 2.8, -2.7) : vec3(side > 0.5 ? 8.75 : -0.1, 3.27, 4.7);
    vec3 eye = corridor ? vec3(0.0, 1.4, -3.8) : side > 0.5 ? vec3(4.35, 1.75, 1.55) : vec3(-3.85, 1.75, 1.0);
    vec3 r = normalize(dir) + vec3(1e-5);
    vec3 p = clamp(vScan, lo + 0.01, hi - 0.01);
    vec3 t = max((hi - p) / r, (lo - p) / r);
    vec3 d = normalize(p + r * min(min(t.x, t.y), t.z) - eye);
    vec2 uv = vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
    float level = clamp(rough, 0.0, 1.0) * 5.0, a = floor(level);
    return mix(reflectionLevel(uv, side, a), reflectionLevel(uv, side, min(a + 1.0, 5.0)), level - a);
  }

  vec3 filmic(vec3 c) {
    c = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c * (1.4 / 0.6);
    c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.432951) + 0.238081);
    c = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c;
    return clamp(c, 0.0, 1.0);
  }`;

const FRAGMENT_LIGHT = /* glsl */`
  vec3 geometryPosition = -vViewPosition;
  vec3 geometryNormal = normal;
  vec3 geometryViewDir = normalize(vViewPosition);
  vec3 geometryClearcoatNormal = vec3(0.0);
  #ifdef USE_AOMAP
    vec3 light = texture2D(aoMap, vAoMapUv).rgb;
  #else
    vec3 light = vLight;
  #endif
  light = pow(light, vec3(2.2)) * 3.0;
  // Le relief des matières prend un peu mieux la lumière quand il regarde vers le haut
  vec3 up = vec3(viewMatrix[1]);
  float relief = clamp(1.0 + 1.1 * dot(normal - nonPerturbedNormal, up), 0.45, 1.6);
  float shadow = mix(0.5, 1.0, gameShadow());
  vec3 irradiance = light * PI * relief * shadow;
  vec3 iblIrradiance = vec3(0.0);
  vec3 clearcoatRadiance = vec3(0.0);
  #ifdef MATTE
    vec3 radiance = light;
  #else
    float r2 = material.roughness * material.roughness;
    vec3 bounce = normalize(mix(reflect(-geometryViewDir, normal), normal, r2));
    vec3 radiance = reflections(inverseTransformDirection(bounce, viewMatrix), material.roughness)
      * smoothstep(0.0, 0.42, dot(light, vec3(0.3, 0.5, 0.2)));
  #endif
  // Lampes des attaques (explosion, arc électrique…), la plus forte en premier, éteintes la plupart du temps
  #if NUM_POINT_LIGHTS > 0
    if (pointLights[0].color != vec3(0.0)) for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      IncidentLight beam;
      getPointLightInfo(pointLights[i], geometryPosition, beam);
      RE_Direct(beam, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }
  #endif`;
