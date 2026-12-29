// Ce que les capacités font aux yeux du joueur : bave, flou, givre, vision double, vue écrasée, paupières lourdes,
// mèches de perruque. L'image du jeu est dessinée dans une texture, puis retouchée d'un seul coup.
// Quand il n'y a rien à montrer, cette étape est sautée : elle ne coûte rien.
//
// Rien ne clignote : au plus un éclat bref quand la vue s'écrase (personnes épileptiques), et l'image
// ne tangue pas si le système demande moins d'animations.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { fxImage } from './props.js';

const FLATTEN = CONFIG.characters.victor.question.flatten; // hauteur de la bande quand la vue est écrasée
const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const size = new THREE.Vector2();
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };

const FRAGMENT = /* glsl */`
  uniform sampler2D uImage, uDroolMap, uFrostMap, uHairMap;
  uniform vec2 uSize, uSway;
  uniform float uTime, uBlur, uDrool, uFrost, uDrunk, uMove, uHair, uLids, uHeight, uSpark;
  varying vec2 vUv;

  // L'image, floue ou non (rayon en pixels) : les points clairs s'étalent en disques, comme hors de la mise au point.
  // Un petit flou se contente de quelques lectures ; le nombre varie en douceur (la dernière compte en partie)
  vec3 look(vec2 uv, float blur) {
    if (blur < 0.6) return textureLod(uImage, uv, 0.0).rgb;
    vec3 sum = vec3(0.0);
    float level = max(0.0, log2(blur * 0.32)), count = clamp(blur * 1.6, 5.0, 18.0);
    for (float i = 0.0; i < count; i++) {
      float r = sqrt((i + 0.5) / count), a = i * 2.399963;
      vec3 c = textureLod(uImage, clamp(uv + vec2(cos(a), sin(a)) * r * blur / uSize, 0.001, 0.999), level).rgb;
      sum += c * c * min(1.0, count - i);
    }
    return sqrt(sum / count);
  }

  // Ivresse : les deux yeux ne regardent plus au même endroit, et la salle tangue
  vec3 see(vec2 uv, float blur) {
    if (uDrunk < 0.003) return look(uv, blur);
    float t = uTime * uMove, k = uDrunk;
    vec2 p = (uv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
    float turn = sin(t * 1.3) * 0.045 * k;
    p = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p * (1.0 - 0.07 * k);
    p += vec2(sin(p.y * 5.0 + t * 1.9), sin(p.x * 4.0 - t * 1.5)) * 0.011 * k;
    uv = p * vec2(uSize.y / uSize.x, 1.0) + 0.5;
    vec2 gap = vec2(0.03 + 0.012 * sin(t * 1.7), 0.009 * sin(t * 1.1 + 0.8)) * k;
    float edge = length(p), scale = uSize.y / 1080.0;
    float soft = blur + (1.5 + 5.0 * edge * edge) * k * scale;
    vec3 left = look(uv - gap, soft), right = look(uv + gap, soft);
    float fringe = 0.12 * smoothstep(8.0, 5.0, soft / scale); // franges colorées, perdues dans un grand flou
    if (fringe > 0.0) {
      left.b = look(uv - gap * (1.0 + fringe), soft).b;
      right.r = look(uv + gap * (1.0 + fringe), soft).r;
    }
    vec3 c = left * 0.54 + right * 0.46;
    float grey = dot(c, vec3(0.3, 0.6, 0.1));
    c = mix(vec3(grey), c, 1.0 + 0.3 * k) * mix(vec3(1.0), vec3(1.07, 0.97, 0.82), k);
    return c * (1.0 - 0.6 * k * smoothstep(0.45, 1.1, edge + 0.05 * sin(t * 2.1)));
  }

  // Vue écrasée : le balayage vertical lâche, l'image s'effondre en une bande, comme sur un vieil écran.
  // y : hauteur dans la bande (de -0.5 à 0.5)
  vec3 crushed(float y) {
    float off = max(0.0, abs(y) - 0.5) * uHeight, inside = 1.0 - smoothstep(0.5, 0.5 + 1.5 / (uSize.y * uHeight), abs(y));
    vec3 color = vec3(0.012, 0.010, 0.009);
    if (inside < 1.0) color += look(vec2(vUv.x, 0.5), 60.0 * uSize.y / 1080.0) * (exp(-off * 26.0) * 0.2 + exp(-off * 90.0) * 0.25);
    if (inside > 0.0) {
      vec2 fringe = vec2(1.6 / uSize.x * (1.0 + 2.0 * abs(vUv.x - 0.5)), 0.0);
      vec3 c = vec3(0.0);
      float rows = uBlur > 0.6 || uDrunk > 0.003 ? 1.0 : 4.0; // chaque ligne de l'écran en résume plusieurs de l'image
      for (float i = 0.5; i < rows; i++) {
        vec2 q = vec2(vUv.x, clamp(y + 0.5 + (i / rows - 0.5) / (uSize.y * uHeight), 0.004, 0.996));
        c += vec3(see(q + fringe, uBlur).r, see(q, uBlur).g, see(q - fringe, uBlur).b) / rows;
      }
      float lines = 0.9 + 0.1 * cos(vUv.y * uSize.y * 2.0944);
      color = mix(color, c * lines * (1.02 + uSpark * 1.6) + uSpark * 0.25, inside);
    }
    return color;
  }

  // Givre : des fougères de glace gagnent l'écran depuis les bords ; on voit trouble au travers
  vec3 frosted(vec3 color, vec2 uv) {
    vec4 f = texture2D(uFrostMap, vUv);
    float order = (f.a - 0.25) / 0.75, there = smoothstep(order, order + 0.16, uFrost * 0.92);
    if (there > 0.0) {
      float ice = f.b * there;
      vec2 n = (f.rg * 2.0 - 1.0) * there;
      vec3 through = see(uv + n * 0.02, uBlur + 14.0 * smoothstep(0.0, 0.5, there * smoothstep(0.75, 0.2, order)) * uSize.y / 1080.0);
      float glint = pow(clamp(dot(normalize(vec3(n, 0.55)), normalize(vec3(-0.4, 0.7, 0.55))), 0.0, 1.0), 26.0) * ice;
      color = mix(color, through, min(1.0, there * smoothstep(0.85, 0.3, order) * 1.4));
      color = mix(color, vec3(0.80, 0.89, 0.97) * (0.62 + 0.45 * dot(through, vec3(0.33))), ice * 0.72) + glint * 0.5;
    }
    return mix(color, color * vec3(0.86, 0.97, 1.1), uFrost * 0.7);
  }

  // Bave : un film épais coule du haut et déforme ce qu'il y a derrière, comme une lentille (couleur, opacité)
  vec4 drool(vec2 uv) {
    vec4 d = texture2D(uDroolMap, vUv + vec2(0.0, 0.035 * uDrool));
    float order = (d.a - 0.25) / 0.75, there = smoothstep(order * 0.8, order * 0.8 + 0.1, uDrool);
    float thick = d.b * there, body = smoothstep(0.02, 0.22, thick);
    if (body == 0.0) return vec4(0.0);
    vec2 n = (d.rg * 2.0 - 1.0) * there;
    vec3 through = see(clamp(uv - n * 0.11 * (0.4 + thick), 0.0, 1.0), uBlur * 0.5 + 2.0);
    vec3 normal = normalize(vec3(n, sqrt(max(0.05, 1.0 - dot(n, n)))));
    float glint = pow(max(0.0, dot(normal, normalize(vec3(-0.35, 0.75, 0.56)))), 48.0);
    float rim = smoothstep(0.35, 0.95, length(n));
    vec3 spit = through * mix(1.03, 0.6, rim) * 0.9 + vec3(0.085, 0.092, 0.09) * (1.0 - rim) + rim * smoothstep(0.1, 0.9, -n.y) * 0.32;
    return vec4(spit + glint * 0.85, body);
  }

  void main() {
    vec2 uv = vUv;
    bool flattened = uHeight < 0.999;
    float y = (uv.y - 0.5) / uHeight;
    if (flattened) uv.y = clamp(y + 0.5, 0.0, 1.0);

    vec4 spit = uDrool > 0.003 ? drool(uv) : vec4(0.0);
    vec3 color = vec3(0.0);
    if (spit.a < 1.0) { // inutile de calculer ce que la bave cache
      if (flattened) color = crushed(y); else color = see(uv, uBlur);
      if (uFrost > 0.003) color = frosted(color, uv);
    }
    color = mix(color, spit.rgb, spit.a);

    // Perruque : des mèches pendent devant les yeux, trop près pour être nettes
    if (uHair > 0.003) {
      vec2 h = (vUv - vec2(0.5, 1.0)) / 1.08 + vec2(0.5, 1.0);
      h += uSway * (1.1 - vUv.y) + vec2(0.0, -(1.0 - uHair) * 0.62);
      vec4 lock = h.y > 1.0 ? vec4(textureLod(uHairMap, vec2(h.x, 0.995), 1.5).rgb, 1.0) : textureLod(uHairMap, clamp(h, 0.002, 0.998), 1.1);
      float shade = h.y > 1.0 ? 1.0 : textureLod(uHairMap, clamp(h + vec2(0.0, 0.03), 0.002, 0.998), 5.0).a;
      color *= 1.0 - 0.42 * shade;
      color = mix(color, lock.rgb * (0.72 + 0.2 * vUv.y), lock.a);
    }

    // Paupières : elles tombent, deux arcs sombres et flous
    if (uLids > 0.003) {
      vec2 p = vUv * 2.0 - 1.0;
      float open = (1.0 - uLids) * 1.55, arc = 1.0 - 0.42 * p.x * p.x;
      float top = open * arc - uLids * 0.12, bottom = -open * 0.8 * arc - uLids * 0.12;
      float edge = 0.1 + 0.2 * (1.0 - uLids);
      float seen = smoothstep(top + edge * 0.3, top - edge, p.y) * smoothstep(bottom - edge * 0.3, bottom + edge, p.y);
      seen *= 1.0 - smoothstep(0.93, 1.0, uLids);
      color = mix(vec3(0.030, 0.013, 0.010) * (1.0 - 0.5 * length(p)), color * (1.0 - 0.35 * uLids), seen);
    }
    gl_FragColor = vec4(color, 1.0);
  }`;

export class ScreenEffects {
  constructor(renderer) {
    this.renderer = renderer;
    this.level = { blur: 0, drool: 0, frost: 0, drunk: 0, hair: 0, lids: 0 };
    this.since = { sleep: 9, wake: 9, flat: 9, flatEnd: 9 }; // secondes depuis le début ou la fin de chaque état
    this.was = {};
    this.sway = { x: 0, y: 0, vx: 0, vy: 0, yaw: null, pitch: 0 };
    this.time = 0;
    this.lidsAtWake = 0;
    const image = (file) => ({ value: fxImage(file, { flipY: true }) });
    this.uniforms = {
      uImage: { value: null }, uDroolMap: image('bave.webp'), uFrostMap: image('givre.webp'), uHairMap: image('meches.webp'),
      uSize: { value: new THREE.Vector2(1, 1) }, uSway: { value: new THREE.Vector2() },
    };
    for (const name of ['uTime', 'uBlur', 'uDrool', 'uFrost', 'uDrunk', 'uMove', 'uHair', 'uLids', 'uHeight', 'uSpark']) this.uniforms[name] = { value: 0 };
    this.uniforms.uHeight.value = 1;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.uniforms, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    }));
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  // state : secondes restantes de chaque effet ({ blur, drool, frozen, drunk, sleep, flat }, wig : vrai ou faux),
  // ou null (éliminé, dans un menu) : tout s'arrête net
  update(dt, state, camera) {
    this.time += dt;
    const L = this.level, U = this.uniforms, S = this.since;
    for (const k of Object.keys(S)) S[k] += dt;
    if (!state) {
      for (const k of Object.keys(L)) L[k] = 0;
      for (const k of Object.keys(S)) S[k] = 9;
      this.was = {};
      U.uHeight.value = 1;
      U.uSpark.value = 0;
      return;
    }
    const toward = (key, goal, up, down) => { L[key] += Math.max(-dt / down, Math.min(dt / up, goal - L[key])); };
    L.blur = state.blur > 0 ? smooth(state.blur / 0.6) : 0;
    toward('frost', state.frozen > 0 ? 1 : 0, 0.32, 0.7);
    toward('drunk', state.drunk > 0 ? 1 : 0, 0.35, 0.45);
    toward('hair', state.wig ? 1 : 0, 0.32, 0.25);
    // Bave : elle coule pendant toute la durée, puis s'en va d'un coup d'essuie
    if (state.drool > 0) L.drool = Math.min(1, L.drool + dt / 1.15); else toward('drool', 0, 1, 0.3);

    // Paupières : deux clignements lourds, puis fermées ; au réveil, elles se rouvrent avec peine
    const asleep = state.sleep > 0;
    if (asleep && !this.was.sleep) S.sleep = 0;
    if (!asleep && this.was.sleep) { S.wake = 0; this.lidsAtWake = L.lids; }
    if (asleep) {
      const t = S.sleep;
      L.lids = t < 0.28 ? 0.86 * smooth(t / 0.28) : t < 0.55 ? 0.86 - 0.5 * smooth((t - 0.28) / 0.27) : 0.36 + 0.64 * smooth((t - 0.55) / 0.42);
    } else {
      const t = S.wake;
      L.lids = this.lidsAtWake * (t < 0.22 ? 1 - 0.55 * smooth(t / 0.22) : t < 0.36 ? 0.45 + 0.2 * smooth((t - 0.22) / 0.14) : 0.65 * (1 - smooth((t - 0.36) / 0.34)));
    }

    // Vue écrasée : elle tombe à une ligne, rebondit jusqu'à la bande, puis se rouvre à la fin
    const flat = state.flat > 0;
    if (flat && !this.was.flat) S.flat = 0;
    if (!flat && this.was.flat) S.flatEnd = 0;
    let height = 1, spark = 0;
    if (flat) {
      const t = S.flat;
      height = t < 0.13 ? 1 - 0.985 * smooth(t / 0.13) : FLATTEN * (1 - Math.exp(-(t - 0.13) * 13) * Math.cos((t - 0.13) * 34) * 0.94);
      spark = Math.max(0, 1 - Math.abs(t - 0.14) / 0.12) * clamp(1.15 - height * 5); // éclat bref, seulement quand l'image n'est plus qu'une ligne
    } else if (S.flatEnd < 0.6) height = 1 - (1 - FLATTEN) * Math.exp(-S.flatEnd * 15) * Math.cos(S.flatEnd * 9);
    U.uHeight.value = Math.max(0.012, Math.min(1, height));
    U.uSpark.value = spark;
    this.was = { sleep: asleep, flat };

    this.swing(dt, camera);
    const px = this.renderer.getPixelRatio() * innerHeight / 1080;
    U.uTime.value = this.time;
    U.uBlur.value = L.blur * 17 * this.renderer.getPixelRatio() + L.lids * 16 * px;
    U.uDrool.value = L.drool;
    U.uFrost.value = smooth(L.frost);
    U.uDrunk.value = smooth(L.drunk);
    U.uMove.value = calm?.matches ? 0 : 1;
    U.uHair.value = state.wig ? 1 - (1 - L.hair) ** 3 : L.hair;
    U.uLids.value = L.lids;
  }

  // Les mèches ont du retard sur la tête : un ressort amorti, poussé par les mouvements du regard
  swing(dt, camera) {
    const s = this.sway, e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    s.yaw ??= e.y;
    let turn = (e.y - s.yaw) % (Math.PI * 2);
    if (turn > Math.PI) turn -= Math.PI * 2; else if (turn < -Math.PI) turn += Math.PI * 2;
    const tilt = e.x - s.pitch;
    Object.assign(s, { yaw: e.y, pitch: e.x });
    const move = calm?.matches ? 0 : 1, h = Math.min(dt, 1 / 30);
    s.vx += (-s.x * 90 - s.vx * 7) * h + turn * 1.5 * move;
    s.vy += (-s.y * 110 - s.vy * 8) * h - tilt * 1.1 * move;
    s.x = Math.max(-0.12, Math.min(0.12, s.x + s.vx * h));
    s.y = Math.max(-0.08, Math.min(0.08, s.y + s.vy * h));
    this.uniforms.uSway.value.set(s.x + move * 0.006 * Math.sin(this.time * 2.3), s.y + move * 0.004 * Math.sin(this.time * 3.1));
  }

  // Y a-t-il quelque chose à montrer ? Renvoie alors l'image où dessiner le jeu, sinon null
  begin() {
    const L = this.level, U = this.uniforms;
    if (Object.values(L).every((v) => v < 0.003) && U.uHeight.value > 0.999) {
      if (this.target && (this.idle = (this.idle ?? 0) + 1) > 600) this.release(); // plus servi depuis longtemps
      return null;
    }
    this.idle = 0;
    this.renderer.getDrawingBufferSize(size);
    if (!this.target) {
      // Mêmes couleurs que si le jeu était dessiné directement à l'écran : three.js réserve ce réglage aux casques
      // de réalité virtuelle (isXRRenderTarget), avec une image rangée telle quelle (RGBA8)
      this.target = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
      this.target.isXRRenderTarget = true;
      this.target.texture.colorSpace = THREE.SRGBColorSpace;
      this.target.texture.internalFormat = 'RGBA8';
      U.uImage.value = this.target.texture;
    }
    if (this.target.width !== size.x || this.target.height !== size.y) this.target.setSize(size.x, size.y);
    U.uSize.value.copy(size);
    return this.target;
  }

  finish() {
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }

  release() {
    this.target.dispose();
    this.target = null;
  }
}
