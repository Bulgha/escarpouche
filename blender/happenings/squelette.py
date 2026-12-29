"""planche de bonshommes en bâtons d'un clip : dessine(clip, sortie, images, vues)"""

from mouvements import *
from PIL import Image, ImageDraw


def dessine(C, f, im, vues=(0, 90), w=150, h=250, ech=112, suit=True, decor=None):
    P = C.P
    rig = C.rig
    W = Image.new('RGB', (w * len(im), h * len(vues)), 'white')
    d = ImageDraw.Draw(W)
    G = C.G
    bout = {n: 0.18 * np.array([0, 1, 0]) for n in ('head', 'hand_L', 'hand_R')}
    bout.update({'foot_L': np.array([0, 0.2, 0]), 'foot_R': np.array([0, 0.2, 0])})
    for v, az in enumerate(vues):
        a = np.radians(az)
        ex = np.array([np.cos(a), 0, -np.sin(a)])
        for q, t in enumerate(im):
            t = min(int(t), C.n - 1)
            c = P[t, 0] * [1, 0, 1] if suit else np.zeros(3)
            x0 = w * (q + 0.5)
            y0 = h * (v + 1) - 22
            pr = lambda p: (x0 + (p - c) @ ex * ech, y0 - p[1] * ech)
            d.line([(w * q, y0), (w * (q + 1), y0)], fill=(200, 200, 200))
            if decor:
                decor(d, pr)
            for k, n in enumerate(rig.noms):
                if n.startswith('doigt'):
                    continue
                col = (200, 40, 40) if n.endswith('_L') else (40, 70, 200) if n.endswith('_R') else (30, 30, 30)
                if rig.par[k] >= 0:
                    d.line([pr(P[t, rig.par[k]]), pr(P[t, k])], fill=col, width=3)
                if n in bout:
                    d.line([pr(P[t, k]), pr(P[t, k] + G[t, k] @ bout[n])], fill=col, width=3)
            p = pr(P[t, rig.i['head']] + G[t, rig.i['head']] @ np.array([0, 0.12, 0]))
            d.ellipse([p[0] - 10, p[1] - 13, p[0] + 10, p[1] + 13], outline=(30, 30, 30), width=2)
            n = pr(
                P[t, rig.i['head']]
                + G[t, rig.i['head']] @ np.array([0, 0.1, 0])
                + norme(G[t, rig.i['head']] @ rig.R0[rig.i['head']].T @ np.array([0, 0, 1.0])) * 0.17
            )
            d.line([p, n], fill=(0, 140, 0), width=2)
            d.text((w * q + 4, h * v + 4), f'{t/FPS:.1f}s', fill=(120, 120, 120))
    W.save(f)
