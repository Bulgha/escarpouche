// Arcs électriques, étincelles et courant, dessinés sur un canevas transparent posé par-dessus les menus.
// Un vrai arc est fin, très bref, blanc avec un bord violet : on reste dans ces proportions.

const rand = (a, b) => a + Math.random() * (b - a);

// Trajet d'un arc entre deux points : on casse la ligne en deux, encore et encore
export function boltPath(x0, y0, x1, y1, rough = 0.2) {
  let points = [[x0, y0], [x1, y1]];
  let shift = Math.hypot(x1 - x0, y1 - y0) * rough;
  while (shift > 1.2 && points.length < 200) {
    const next = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i];
      const dx = bx - ax, dy = by - ay, n = Math.hypot(dx, dy) || 1, s = rand(-shift, shift) * 0.6;
      next.push([(ax + bx) / 2 - (dy / n) * s, (ay + by) / 2 + (dx / n) * s], [bx, by]);
    }
    points = next;
    shift *= 0.5;
  }
  return points;
}

const trace = (g, path) => {
  g.beginPath();
  path.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
};

export class Arcs {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.bolts = [];
    this.sparks = [];
    this.pulses = [];
    this.power = 1; // 0 : aucun arc (réglage « Effets électriques »)
    this.unit = 1;  // taille d'un pixel de l'écran de référence (1440 × 810)
    this.resize();
  }

  resize(pixelRatio = Math.min(globalThis.devicePixelRatio || 1, 2)) {
    this.w = this.canvas.clientWidth || this.canvas.width;
    this.h = this.canvas.clientHeight || this.canvas.height;
    this.ratio = pixelRatio;
    this.canvas.width = Math.round(this.w * pixelRatio);
    this.canvas.height = Math.round(this.h * pixelRatio);
  }

  clear() {
    this.bolts = []; this.sparks = []; this.pulses = [];
    this.g.clearRect(0, 0, this.w * this.ratio, this.h * this.ratio);
  }

  get busy() { return this.bolts.length + this.sparks.length + this.pulses.length > 0; }

  // Un arc, avec ses petites branches qui meurent dans l'air. size : grosseur du trait
  bolt(x0, y0, x1, y1, { life = 0.08, size = 1, forks = 1 } = {}) {
    if (!this.power) return;
    const path = boltPath(x0, y0, x1, y1);
    this.bolts.push({ path, age: 0, life, size });
    const length = Math.hypot(x1 - x0, y1 - y0), main = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < forks; i++) {
      const [fx, fy] = path[Math.floor(rand(0.2, 0.8) * (path.length - 1))];
      const angle = main + rand(-0.8, 0.8), l = length * rand(0.12, 0.34);
      this.bolts.push({ path: boltPath(fx, fy, fx + Math.cos(angle) * l, fy + Math.sin(angle) * l), age: 0, life: life * 0.7, size: size * 0.45 });
    }
  }

  // Gouttes de métal en fusion : elles partent vite, retombent et refroidissent (blanc, jaune, orange, rouge)
  spray(x, y, count, speed = 220) {
    if (!this.power) return;
    for (let i = 0; i < count; i++) {
      const a = rand(-Math.PI, 0) * 0.86 - 0.22, v = rand(0.15, 1) ** 1.6 * speed * this.unit;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rand(0.25, 0.9), size: rand(0.6, 1.4) });
    }
  }

  // Un paquet de courant qui parcourt un trajet (liste de points), à `speed` pixels par seconde
  pulse(path, { color = '#fff1d8', speed = 900, length = 160, width = 3, alpha = 1, onEnd = null } = {}) {
    const at = [0];
    for (let i = 1; i < path.length; i++) at.push(at[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    this.pulses.push({ path, at, total: at[at.length - 1], head: 0, color, speed, length, width, alpha, onEnd });
  }

  update(dt) {
    const { g, ratio, unit } = this;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    if (!this.busy) return;
    g.globalCompositeOperation = 'lighter';
    g.lineCap = g.lineJoin = 'round';

    for (const p of this.pulses) {
      p.head += dt * p.speed;
      this.drawPulse(p);
      if (p.head - p.length > p.total) { p.done = true; p.onEnd?.(); }
    }
    this.pulses = this.pulses.filter((p) => !p.done);

    for (const b of this.bolts) {
      b.age += dt;
      const k = Math.max(0, 1 - b.age / b.life) ** 0.7;
      trace(g, b.path);
      for (const [width, color, alpha] of [[11, '#7f84ff', 0.08], [4, '#aab6ff', 0.3], [1.3, '#ffffff', 1]]) {
        g.lineWidth = width * b.size * unit;
        g.strokeStyle = color;
        g.globalAlpha = alpha * k;
        g.stroke();
      }
    }
    this.bolts = this.bolts.filter((b) => b.age < b.life);

    for (const s of this.sparks) {
      s.age += dt;
      s.vy += 780 * unit * dt;
      s.vx *= 1 - 0.8 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const k = 1 - s.age / s.life;
      g.globalAlpha = Math.max(0, Math.min(1, k * 1.6));
      g.strokeStyle = k > 0.72 ? '#fff6e0' : k > 0.45 ? '#ffd089' : k > 0.2 ? '#ff9340' : '#c8481c';
      g.lineWidth = 1.2 * s.size * unit;
      g.beginPath();
      g.moveTo(s.x, s.y);
      g.lineTo(s.x - s.vx * 0.016, s.y - s.vy * 0.016);
      g.stroke();
    }
    this.sparks = this.sparks.filter((s) => s.age < s.life);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  // Le paquet est plus lumineux au milieu qu'à ses bouts
  drawPulse({ path, at, total, head, length, color, width, alpha }) {
    const { g } = this, pieces = 10;
    let i = 1;
    const point = (d) => {
      while (i < at.length - 1 && at[i] < d) i++;
      const k = (d - at[i - 1]) / (at[i] - at[i - 1] || 1);
      return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * k, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * k];
    };
    g.strokeStyle = color;
    for (let n = 0; n < pieces; n++) {
      const a = Math.max(0, head - length + (length * n) / pieces), b = Math.min(total, head - length + (length * (n + 1)) / pieces);
      if (b <= a) continue;
      g.beginPath();
      g.moveTo(...point(a));
      for (let j = i; j < at.length && at[j] < b; j++) g.lineTo(...path[j]);
      g.lineTo(...point(b));
      const k = Math.sin((Math.PI * (n + 0.5)) / pieces) * alpha;
      for (const [w, o] of [[4, 0.1], [2, 0.22], [1, 0.8]]) {
        g.lineWidth = width * w;
        g.globalAlpha = o * k;
        g.stroke();
      }
    }
  }
}
