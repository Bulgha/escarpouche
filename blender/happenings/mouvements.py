"""Mouvements : transfert d'une capture (CMU, BVH) sur un squelette du jeu, cinématique inverse,
marche le long d'un chemin, écriture dans un .glb. Repère : mètres, y en haut, le personnage regarde +z."""

import numpy as np, json, struct, sys
import bvh
from chemins import CMU as MOCAP, travail

FPS = 30
norme = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def q2m(q):
    x, y, z, w = np.moveaxis(np.asarray(q, float), -1, 0)
    return np.stack(
        [
            np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
            np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
            np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1),
        ],
        -2,
    )


def m2q(M):
    M = np.asarray(M, float)
    m = M.reshape(-1, 3, 3)
    t = np.stack(
        [
            1 + m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2],
            1 - m[:, 0, 0] + m[:, 1, 1] - m[:, 2, 2],
            1 - m[:, 0, 0] - m[:, 1, 1] + m[:, 2, 2],
            1 + m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2],
        ],
        1,
    )
    k = t.argmax(1)
    q = np.zeros((len(m), 4))
    s = np.sqrt(np.maximum(t[np.arange(len(m)), k], 1e-12)) * 2
    for i in range(4):
        a = k == i
        if not a.any():
            continue
        A = m[a]
        S = s[a]
        if i == 3:
            q[a] = np.stack(
                [(A[:, 2, 1] - A[:, 1, 2]) / S, (A[:, 0, 2] - A[:, 2, 0]) / S, (A[:, 1, 0] - A[:, 0, 1]) / S, S / 4], 1
            )
        else:
            j, l = (i + 1) % 3, (i + 2) % 3
            r = np.zeros((a.sum(), 4))
            r[:, i] = S / 4
            r[:, j] = (A[:, j, i] + A[:, i, j]) / S
            r[:, l] = (A[:, l, i] + A[:, i, l]) / S
            r[:, 3] = (A[:, l, j] - A[:, j, l]) / S
            q[a] = r
    return (q / np.linalg.norm(q, axis=1, keepdims=True)).reshape(M.shape[:-2] + (4,))


def slerp(a, b, t):
    """a, b : matrices ; t : nombre ou tableau (T)"""
    qa, qb = m2q(a), m2q(b)
    d = (qa * qb).sum(-1, keepdims=True)
    qb = np.where(d < 0, -qb, qb)
    d = np.clip(np.abs(d), 0, 1)
    t = np.asarray(t, float)
    t = t.reshape(t.shape + (1,) * (qa.ndim - t.ndim)) if t.ndim else t
    o = np.arccos(d)
    s = np.sin(o)
    k = s < 1e-4
    w0 = np.where(k, 1 - t, np.sin((1 - t) * o) / np.where(k, 1, s))
    w1 = np.where(k, t, np.sin(t * o) / np.where(k, 1, s))
    q = w0 * qa + w1 * qb
    return q2m(q / np.linalg.norm(q, axis=-1, keepdims=True))


def axe(v, a):
    """matrice de rotation d'angle a (radians) autour de v"""
    v = norme(np.asarray(v, float))
    a = np.asarray(a, float)
    h = a / 2
    s = np.sin(h)
    return q2m(np.stack([v[..., 0] * s, v[..., 1] * s, v[..., 2] * s, np.cos(h) * np.ones_like(v[..., 0] * s)], -1))


def entre(a, b):
    """plus petite rotation qui amène a sur b"""
    a, b = norme(a), norme(b)
    c = np.cross(a, b)
    w = 1 + (a * b).sum(-1, keepdims=True)
    q = np.concatenate([c, np.maximum(w, 1e-6)], -1)
    return q2m(q / np.linalg.norm(q, axis=-1, keepdims=True))


def repere(d, n):
    """repère (colonnes) : direction d, normale n rendue perpendiculaire"""
    d = norme(np.asarray(d, float))
    n = norme(n - (n * d).sum(-1, keepdims=True) * d)
    return np.stack([d, n, np.cross(d, n)], -1)


RY = lambda a: axe(np.array([0, 1.0, 0]), a)
lisse = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))


def filtre(X, s):
    """lissage gaussien le long du temps (s en images)"""
    from scipy.ndimage import gaussian_filter1d

    return gaussian_filter1d(np.asarray(X, float), s, axis=0, mode='nearest') if s > 0 else X


class Rig:
    def __init__(s, glb):
        b = open(glb, 'rb').read()
        n = struct.unpack('<I', b[12:16])[0]
        j = json.loads(b[20 : 20 + n])
        N = j['nodes']
        pere = {c: i for i, x in enumerate(N) for c in x.get('children', [])}
        r = next(i for i, x in enumerate(N) if x.get('name') == 'hips')
        s.noms = []
        s.par = []
        T = []
        Q = []

        def va(i, p):
            k = len(s.noms)
            s.noms.append(N[i]['name'])
            s.par.append(p)
            T.append(N[i].get('translation', [0, 0, 0]))
            Q.append(N[i].get('rotation', [0, 0, 0, 1]))
            for c in N[i].get('children', []):
                va(c, k)

        va(r, -1)
        s.i = {n: k for k, n in enumerate(s.noms)}
        s.t = np.array(T, float)
        s.q = q2m(np.array(Q, float))
        J = len(s.noms)
        s.P0 = np.zeros((J, 3))
        s.R0 = np.zeros((J, 3, 3))
        for k, p in enumerate(s.par):
            s.R0[k] = s.q[k] if p < 0 else s.R0[p] @ s.q[k]
            s.P0[k] = s.t[k] if p < 0 else s.P0[p] + s.R0[p] @ s.t[k]
        s.jambe = np.linalg.norm(s.P0[s.i['shin_L']] - s.P0[s.i['thigh_L']]) + np.linalg.norm(
            s.P0[s.i['foot_L']] - s.P0[s.i['shin_L']]
        )

    def positions(s, G, H):
        """positions des articulations à partir des orientations globales G (T,J,3,3) et du bassin H (T,3)"""
        P = np.zeros(G.shape[:2] + (3,))
        P[:, 0] = H
        for k in range(1, len(s.noms)):
            p = s.par[k]
            P[:, k] = P[:, p] + np.einsum('tij,j->ti', G[:, p], s.t[k])
        return P

    def repos(s, T):
        return np.repeat(s.R0[None], T, 0), np.repeat(s.P0[:1], T, 0)

    def locales(s, G):
        L = G.copy()
        [
            L.__setitem__((slice(None), k), np.einsum('tji,tjk->tik', G[:, p], G[:, k]))
            for k, p in enumerate(s.par)
            if p >= 0
        ]
        return L

    def globales(s, L):
        G = L.copy()
        for k, p in enumerate(s.par):
            if p >= 0:
                G[:, k] = G[:, p] @ L[:, k]
        return G


class Clip:
    """G : orientations globales (T,J,3,3) ; H : position du bassin (T,3)"""

    def __init__(s, rig, G, H):
        s.rig, s.G, s.H = rig, G, H

    n = property(lambda s: len(s.G))
    P = property(lambda s: s.rig.positions(s.G, s.H))

    def copie(s):
        return Clip(s.rig, s.G.copy(), s.H.copy())

    def extrait(s, a, b):
        return Clip(s.rig, s.G[a:b].copy(), s.H[a:b].copy())

    def tourne(s, a, centre=(0, 0, 0)):
        R = RY(np.asarray(a, float) * np.ones(s.n))
        c = np.asarray(centre, float)
        s.G = np.einsum('tij,tkjl->tkil', R, s.G)
        s.H = np.einsum('tij,tj->ti', R, s.H - c) + c
        return s

    def bouge(s, d):
        s.H = s.H + np.asarray(d, float)
        return s

    def melange(s, o, t):
        """mélange vers le clip o (même durée), t de 0 à 1 (nombre ou tableau)"""
        A, B = s.rig.locales(s.G), s.rig.locales(o.G)
        t = np.asarray(t, float) * np.ones(s.n)
        L = slerp(A, B, t[:, None] * np.ones(A.shape[1]))
        s.G = s.rig.globales(L)
        s.H = s.H * (1 - t[:, None]) + o.H * t[:, None]
        return s

    def reechantillonne(s, x):
        """valeurs aux instants x (en images, avec virgule)"""
        x = np.clip(np.asarray(x, float), 0, s.n - 1)
        a = np.floor(x).astype(int)
        b = np.minimum(a + 1, s.n - 1)
        f = x - a
        L = s.rig.locales(s.G)
        L = slerp(L[a], L[b], f[:, None] * np.ones(L.shape[1]))
        return Clip(s.rig, s.rig.globales(L), s.H[a] * (1 - f[:, None]) + s.H[b] * f[:, None])

    def os(s, n, R):
        s.G[:, s.rig.i[n]] = R

    def tourne_os(s, n, R):
        """applique la rotation globale R (T,3,3) à l'os n et à tout ce qu'il porte"""
        k = s.rig.i[n]
        d = {k}
        for j in range(k + 1, len(s.rig.par)):
            if s.rig.par[j] in d:
                d.add(j)
        for j in d:
            s.G[:, j] = R @ s.G[:, j]
        return s

    def membre(s, a, b, c, cible, poids=1.0, pole=None):
        """cinématique inverse à deux os (cuisse, tibia, pied…) : amène l'articulation c sur la cible (T,3)"""
        i, j, k = (s.rig.i[x] for x in (a, b, c))
        P = s.P
        A, B, C = P[:, i], P[:, j], P[:, k]
        w = np.asarray(poids, float) * np.ones(s.n)
        X = C + (cible - C) * w[:, None]
        l1 = np.linalg.norm(B - A, axis=1)
        l2 = np.linalg.norm(C - B, axis=1)
        v = X - A
        d = np.clip(np.linalg.norm(v, axis=1), abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995)
        u = norme(v)
        m = (B - A) if pole is None else pole
        m = m - (m * u).sum(1, keepdims=True) * u
        m = norme(m)
        ca = np.clip((l1**2 + d**2 - l2**2) / (2 * l1 * d), -1, 1)
        B2 = A + u * (l1 * ca)[:, None] + m * (l1 * np.sqrt(1 - ca**2))[:, None]
        X = A + u * d[:, None]
        fin = s.G[:, k].copy()
        R1 = entre(B - A, B2 - A)
        enf = [q for q in range(k, len(s.rig.par))]
        bas = {k}
        [bas.add(q) for q in range(k + 1, len(s.rig.par)) if s.rig.par[q] in bas]
        s.G[:, i] = R1 @ s.G[:, i]
        Bm = R1 @ s.G[:, j]
        dm = np.einsum('tij,tj->ti', R1, C - B)
        s.G[:, j] = entre(dm, X - B2) @ Bm
        return s  # l'orientation du pied (ou de la main) est gardée


# ---------------------------------------------------------------- transfert
_src = {}
CORR = {'hips': 'Hips', 'spine': 'Spine', 'chest': 'Spine1', 'neck': 'Neck1', 'head': 'Head'}
for c, C in (('L', 'Left'), ('R', 'Right')):
    CORR.update(
        {
            'shoulder_' + c: C + 'Shoulder',
            'upper_arm_' + c: C + 'Arm',
            'forearm_' + c: C + 'ForeArm',
            'hand_' + c: C + 'FingerBase',
            'thigh_' + c: C + 'UpLeg',
            'shin_' + c: C + 'Leg',
            'foot_' + c: C + 'Foot',
        }
    )


def capture(nom):
    if nom not in _src:
        B = bvh.lire(MOCAP + nom + '.bvh')
        f = round(1 / B['dt'])
        P, R = bvh.cine(B, 1)
        k = f / FPS
        x = np.arange(1, len(P) - 1, k)
        a = np.floor(x).astype(int)
        P = P * 0.0564
        _src[nom] = (B, {n: i for i, n in enumerate(B['noms'])}, P[a], R[a])
    return _src[nom]


def rig_axes(rig, Tpose=None):
    """repères anatomiques du squelette cible : R0^T · repère, un par os transféré"""
    P = rig.P0
    i = rig.i
    A = {}
    av = np.array([0, 0, 1.0])
    haut = np.array([0, 1.0, 0])
    for c, s in (('L', 1), ('R', -1)):
        ua, fa, ha = (P[i[x + c]] for x in ('upper_arm_', 'forearm_', 'hand_'))
        d1, d2 = norme(fa - ua), norme(ha - fa)
        n = np.cross(d1, d2)
        n = norme(n) if np.linalg.norm(n) > 0.05 else np.array([0, -s, 0.0])
        A['upper_arm_' + c] = repere(d1, n)
        A['forearm_' + c] = repere(d2, n)
        h = rig.R0[i['hand_' + c]]
        A['hand_' + c] = repere(h[:, 1], h[:, 2])
        t, k, f = (P[i[x + c]] for x in ('thigh_', 'shin_', 'foot_'))
        A['thigh_' + c] = repere(k - t, np.array([1.0, 0, 0]))
        A['shin_' + c] = repere(f - k, np.array([1.0, 0, 0]))
        y = rig.R0[i['foot_' + c]][:, 1] * [1, 0, 1]
        A['foot_' + c] = repere(y, haut)
        if 'shoulder_' + c in i:
            A['shoulder_' + c] = repere(ua - P[i['shoulder_' + c]], haut)
    return A


def transfere(rig, nom, a=0, b=None, poignet=0.7, buste=1.0):
    """clip du squelette cible à partir de la capture nom, images a à b (30 par seconde)"""
    B, ix, P, R = capture(nom)
    P = P[a:b]
    R = R[a:b]
    T = len(P)
    G, _ = rig.repos(T)
    A = rig_axes(rig)
    av = np.array([0, 0, 1.0])
    haut = np.array([0, 1.0, 0])
    src = {}
    for c, C, s in (('L', 'Left', 1), ('R', 'Right', -1)):
        o = lambda n: norme(B['off'][ix[C + n]])
        X = o('ForeArm')
        f = np.einsum(
            'tji,tj->ti',
            capture(nom)[3][:, ix[C + 'Arm']],
            norme(capture(nom)[2][:, ix[C + 'Hand']] - capture(nom)[2][:, ix[C + 'ForeArm']]),
        )
        p = f - (f @ X)[:, None] * X
        m = (
            norme((p * (np.linalg.norm(p, axis=1) > 0.4)[:, None]).sum(0))
            if (np.linalg.norm(p, axis=1) > 0.4).sum() > 5
            else norme(np.array([0, 0.47, 0.85]))
        )
        N = np.cross(X, m)  # sens de pliage du coude, mesuré dans la capture
        D = o('Leg')
        src.update(
            {
                'upper_arm_' + c: repere(X, N),
                'forearm_' + c: repere(o('Hand'), N),
                'hand_' + c: repere(X, haut),
                'thigh_' + c: repere(D, np.cross(D, -av)),
                'shin_' + c: repere(o('Foot'), np.cross(o('Foot'), -av)),
                'foot_' + c: repere(o('ToeBase') * [1, 0, 1], haut),
                'shoulder_' + c: repere(o('Arm'), haut),
            }
        )
    for n, k in rig.i.items():
        if n not in CORR:
            continue
        S = R[:, ix[CORR[n]]]
        if n in A:
            G[:, k] = np.einsum('tij,jk->tik', S, src[n] @ A[n].T @ rig.R0[k])
        else:
            G[:, k] = np.einsum('tij,jk->tik', S, rig.R0[k])
    for c in 'LR':  # avant-bras : la moitié de la torsion du poignet ; poignet : amplitude réduite
        f, h = rig.i['forearm_' + c], rig.i['hand_' + c]
        Lh = np.einsum('tji,tjk->tik', G[:, f], G[:, h])
        L0 = rig.R0[f].T @ rig.R0[h]
        D = np.einsum('tij,jk->tik', Lh, L0.T)
        q = m2q(D)
        q = np.where(q[:, 3:] < 0, -q, q)
        tw = q * [0, 1, 0, 1]
        tw /= np.linalg.norm(tw, axis=1, keepdims=True) + 1e-9
        half = slerp(np.repeat(np.eye(3)[None], T, 0), q2m(tw), 0.5)
        sw = np.einsum('tij,tkj->tik', D, q2m(tw))
        sw = slerp(np.repeat(np.eye(3)[None], T, 0), sw, poignet)
        G[:, f] = G[:, f] @ half
        G[:, h] = np.einsum(
            'tij,tjk,kl->til',
            G[:, f],
            np.einsum('tij,tjk->tik', np.einsum('tji,tjk->tik', half, sw), np.einsum('tij,tjk->tik', half, half)),
            L0,
        )
    L = rig.locales(G)
    Lr = rig.locales(rig.repos(1)[0])[0]
    for k, n in enumerate(rig.noms):
        if n not in CORR:
            L[:, k] = Lr[k]  # doigts : au repos, traités à part
    G = rig.globales(L)
    js = np.linalg.norm(B['off'][ix['LeftLeg']]) * 0.0564 + np.linalg.norm(B['off'][ix['LeftFoot']]) * 0.0564
    e = rig.jambe / js
    h0 = js + 0
    H = P[:, ix['Hips']] * e
    sol = min(np.percentile(P[:, ix['LeftToeBase'], 1], 3), np.percentile(P[:, ix['RightToeBase'], 1], 3))
    C = Clip(rig, G, H)
    pc = C.P
    bas = np.minimum(pc[:, rig.i['foot_L'], 1], pc[:, rig.i['foot_R'], 1])
    C.H[:, 1] += rig.P0[rig.i['foot_L'], 1] - np.percentile(bas, 8)
    C.e = e
    return C


# ---------------------------------------------------------------- marche le long d'un chemin
def cadre(C, lisse_=12):
    """cap du personnage (radians, 0 = +z) à chaque image, d'après le bassin et la poitrine"""
    i = C.rig.i
    f = sum(np.einsum('tij,j->ti', C.G[:, i[n]] @ C.rig.R0[i[n]].T, np.array([0, 0, 1.0])) for n in ('hips', 'chest'))
    return filtre(np.unwrap(np.arctan2(f[:, 0], f[:, 2])), lisse_)


def cycle(C, a, b, fondu=6):
    """rend cyclique l'extrait a…b (même phase aux deux bouts) d'une marche en ligne droite : cap 0, départ à l'origine"""
    C = C.extrait(a, b + fondu + 1)
    d = C.H[b - a] - C.H[0]
    cap = np.arctan2(d[0], d[2])
    C.tourne(-cap)
    C.H -= C.H[0] * [1, 0, 1]
    n = b - a
    L = C.H[n, 2]
    D = C.extrait(0, n)
    t = np.zeros(n)
    F = C.extrait(n, n + fondu)
    F.H = F.H - [0, 0, L]
    t = 1 - lisse((np.arange(n) + 0.5) / fondu)
    E_ = C.extrait(0, n)
    E_.G[:fondu] = F.G
    E_.H[:fondu] = F.H
    D.melange(E_, t)
    D.L = L
    return D


class Chemin:
    """courbe lisse passant par des points (x,z)"""

    def __init__(s, pts, arrondi=0.35):
        P = np.array(pts, float)
        Q = [P[0]]
        for i in range(1, len(P) - 1):
            a, b = P[i - 1] - P[i], P[i + 1] - P[i]
            r = min(arrondi, 0.48 * np.linalg.norm(a), 0.48 * np.linalg.norm(b))
            A, B = P[i] + norme(a) * r, P[i] + norme(b) * r
            Q += [(1 - t) ** 2 * A + 2 * t * (1 - t) * P[i] + t * t * B for t in np.linspace(0, 1, 12)]
        Q.append(P[-1])
        Q = np.array(Q)
        d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]
        s.L = d[-1]
        u = np.linspace(0, s.L, max(8, int(s.L / 0.02)))
        s.u = u
        s.X = np.stack([np.interp(u, d, Q[:, k]) for k in (0, 1)], 1)
        v = np.gradient(s.X, axis=0)
        s.a = filtre(np.unwrap(np.arctan2(v[:, 0], v[:, 1])), 6)

    def __call__(s, d):
        return np.stack([np.interp(d, s.u, s.X[:, k]) for k in (0, 1)], -1)

    def cap(s, d):
        return np.interp(d, s.u, s.a)


def suit(cyc, chemin, dist, phase=0.0):
    """le cycle de marche suit le chemin ; dist : distance parcourue à chaque image"""
    n = cyc.n
    dist = np.asarray(dist, float)
    ph = (phase + dist / cyc.L) % 1 * n
    ref = np.arange(n) * cyc.L / n
    E_ = Clip(cyc.rig, np.concatenate([cyc.G, cyc.G[:1]]), np.concatenate([cyc.H, cyc.H[:1] + [0, 0, cyc.L]]))
    C = E_.reechantillonne(ph)
    dz = C.H[:, 2] - ph / n * cyc.L
    dx = C.H[:, 0]
    a = chemin.cap(dist)
    X = chemin(dist)
    C.H[:, 0] = dx
    C.H[:, 2] = dz
    R = RY(a)
    C.G = np.einsum('tij,tkjl->tkil', R, C.G)
    C.H = np.einsum('tij,tj->ti', R, C.H) + np.stack([X[:, 0], 0 * a, X[:, 1]], 1)
    return C


def pieds(C, sol=0.0, vit=0.45, haut_=0.035, marge=3, plat=None):
    """verrouille les pieds posés (plus de glissade) et les garde au-dessus du sol ; sol : hauteur, ou fonction (x,z)"""
    rig = C.rig
    P = C.P
    h = sol if callable(sol) else (lambda x, z: np.full(np.shape(x), float(sol)))
    out = {}
    for c in 'LR':
        k = rig.i['foot_' + c]
        X = P[:, k].copy()
        y0 = rig.P0[k, 1]
        v = np.linalg.norm(np.gradient(X[:, [0, 2]], axis=0), axis=1) * FPS
        bas = X[:, 1] - h(X[:, 0], X[:, 2]) - y0
        pose = (v < vit) & (bas < haut_)
        pose = np.convolve(pose, np.ones(3), 'same') >= 2
        Y = X.copy()
        a = None
        W = np.zeros(C.n)
        seg = []
        for t in range(C.n + 1):
            if t < C.n and pose[t]:
                if a is None:
                    a = t
            elif a is not None:
                if t - a >= 3:
                    seg.append((a, t))
                a = None
        cible = X.copy()
        for a, b in seg:
            m = np.median(X[a:b], 0)
            m[1] = h(m[0], m[2]) + y0 + max(0, np.median(X[a:b, 1]) - h(m[0], m[2]) - y0) * 0.0
            for t in range(max(0, a - marge), min(C.n, b + marge)):
                w = 1.0 if a <= t < b else lisse(1 - (a - t if t < a else t - b + 1) / (marge + 1))
                if w > W[t]:
                    W[t] = w
                    cible[t] = m
        Y = X * (1 - W[:, None]) + cible * W[:, None]
        Y[:, 1] = np.maximum(Y[:, 1], h(Y[:, 0], Y[:, 2]) + y0 * 0.96)
        out[c] = (Y, W)
    for c in 'LR':
        C.membre('thigh_' + c, 'shin_' + c, 'foot_' + c, out[c][0])
    P = C.P
    for c in 'LR':  # la pointe ne traverse pas le sol
        k = rig.i['foot_' + c]
        L = 0.62 * rig.P0[k, 1] + 0.14
        T = P[:, k] + np.einsum('tij,j->ti', C.G[:, k], np.array([0, L, 0]))
        sol_ = h(T[:, 0], T[:, 2]) + 0.028
        m = np.maximum(0, sol_ - T[:, 1])
        ax = np.einsum('tij,j->ti', C.G[:, k] @ rig.R0[k].T, np.array([1.0, 0, 0]))
        R = axe(ax, -np.arcsin(np.clip(m / L, 0, 0.9)))
        C.G[:, k] = R @ C.G[:, k]
    return C


def enchaine(L, fondu=6):
    """met des clips bout à bout, avec un fondu"""
    A = L[0]
    for B in L[1:]:
        f = min(fondu, A.n - 1, B.n - 1)
        a = A.extrait(A.n - f, A.n)
        b = B.extrait(0, f)
        a.melange(b, lisse((np.arange(f) + 0.5) / f))
        A = Clip(A.rig, np.concatenate([A.G[:-f], a.G, B.G[f:]]), np.concatenate([A.H[:-f], a.H, B.H[f:]]))
    return A


def cles(t, K):
    """interpolation douce (Hermite) de valeurs clés {temps: valeur}"""
    from scipy.interpolate import PchipInterpolator

    T = sorted(K)
    V = np.array([np.atleast_1d(K[x]) for x in T], float)
    t = np.clip(t, T[0], T[-1])
    return PchipInterpolator(T, V, axis=0)(t)


# ---------------------------------------------------------------- pas écrits à la main
def pas_ecrits(rig, T, appuis, haut=None, avance=0.0):
    """appuis : {'L':[(t, x,y,z, cap°)…], 'R':…} : chaque appui commence à t ; durée de vol : 5e valeur facultative.
    Renvoie {côté: (positions de la cheville (T,3), cap, tangage)} aux instants T"""
    out = {}
    for c, A in appuis.items():
        X = np.zeros((len(T), 3))
        cap = np.zeros(len(T))
        tan = np.zeros(len(T))
        y0 = rig.P0[rig.i['foot_' + c], 1]
        for i, t in enumerate(T):
            k = max([j for j, a in enumerate(A) if a[0] <= t], default=0)
            a = A[k]
            X[i] = a[1:4]
            cap[i] = a[4]
            if k + 1 < len(A):
                b = A[k + 1]
                d = b[5] if len(b) > 5 else 0.36
                h = b[6] if len(b) > 6 else 0.07
                u = (t - (b[0] - d)) / d
                if u > 0:
                    e = lisse(u)
                    X[i] = np.array(a[1:4]) * (1 - e) + np.array(b[1:4]) * e
                    dy = b[2] - a[2]
                    X[i, 1] = (
                        a[2]
                        + dy * lisse(min(1, u * 1.5) if dy > 0 else max(0, u * 1.5 - 0.5))
                        + h * np.sin(np.pi * min(1, u))
                    )
                    cap[i] = a[4] + (b[4] - a[4]) * e
                    tan[i] = -28 * np.sin(np.pi * min(1, u * 1.6)) * (u < 0.625) + 14 * np.sin(
                        np.pi * (u - 0.55) / 0.45
                    ) * (u > 0.55)
        X[:, 1] += y0
        out[c] = (X, np.radians(cap), np.radians(tan))
    return out


def pose_pieds(C, F, genou=0.0):
    """applique des appuis écrits : cinématique inverse, pied à plat ou basculé, genou vers l'avant"""
    rig = C.rig
    for c, (X, cap, tan) in F.items():
        k = rig.i['foot_' + c]
        s = 1 if c == 'L' else -1
        R = RY(cap) @ axe(np.array([1.0, 0, 0]), -tan)
        C.G[:, k] = R @ rig.R0[k]
        p = np.einsum('tij,j->ti', RY(cap), np.array([s * (0.12 + genou), 0.0, 1.0]))
        a = np.einsum('tij,j->ti', R, np.array([0, -rig.P0[k, 1], 0])) + [0, rig.P0[k, 1], 0]
        C.membre('thigh_' + c, 'shin_' + c, 'foot_' + c, X, pole=p)
    return C


def main_vers(C, c, cible, poids=1.0, coude=None, orient=None):
    """amène le poignet c ('L','R') sur la cible (T,3) ; orient : orientation globale de la main (T,3,3)"""
    k = C.rig.i['hand_' + c]
    w = np.asarray(poids, float) * np.ones(C.n)
    av = C.G[:, k].copy()
    C.membre(
        'upper_arm_' + c,
        'forearm_' + c,
        'hand_' + c,
        np.asarray(cible, float) * np.ones((C.n, 3)),
        w,
        None if coude is None else np.asarray(coude, float) * np.ones((C.n, 3)),
    )
    C.G[:, k] = slerp(av, orient, w) if orient is not None else av
    doigts(C, c, None)
    return C


# ---------------------------------------------------------------- doigts : angles de pliage (3 phalanges) par pose
MAINS = {
    'repos': [(8, 18, 12)] + [(12 + 3 * i, 22 + 3 * i, 14) for i in range(4)],
    'ouverte': [(-6, 2, 2)] + [(-4, 5, 3)] * 4,
    'pointe': [(28, 34, 24)] + [(-2, 3, 2)] + [(72, 86, 48)] * 3,
    'poing': [(34, 42, 30)] + [(74, 88, 50)] * 4,
    'pince': [(24, 30, 18), (44, 52, 22), (30, 40, 20), (24, 34, 18), (18, 28, 16)],
    'plate': [(4, 4, 4)] + [(0, 2, 2)] * 4,
    'v': [(30, 40, 30), (0, 2, 2), (0, 2, 2), (74, 88, 50), (74, 88, 50)],
}


def doigts(C, c, K):
    """K : None (garde les angles) ou {temps: pose}. Les angles s'ajoutent au repos"""
    rig = C.rig
    if 'doigt1_1_' + c not in rig.i:
        return C
    if not hasattr(C, 'mains'):
        C.mains = {}
    if K is not None:
        T = np.arange(C.n) / FPS
        ks = sorted(K)
        V = np.array([np.array(MAINS[K[k]]).ravel() for k in ks], float)
        d = 0.16
        A = np.zeros((C.n, 15))
        for i, t in enumerate(T):
            j = max([q for q, k in enumerate(ks) if k <= t], default=0)
            A[i] = V[j]
            if j > 0:
                A[i] = V[j - 1] + (V[j] - V[j - 1]) * lisse((t - ks[j]) / d)
        C.mains[c] = A
    if c not in C.mains:
        C.mains[c] = np.repeat(np.array(MAINS['repos'], float).ravel()[None], C.n, 0)
    A = np.radians(C.mains[c])
    s = 1 if c == 'L' else -1
    h = rig.i['hand_' + c]
    M0 = rig.R0[h]
    lat = M0[:, 0] * s  # axe pouce : pliage autour de l'axe en travers de la paume
    D = C.G[:, h] @ M0.T
    for f in range(5):
        R = np.repeat(np.eye(3)[None], C.n, 0)
        for b in range(3):
            k = rig.i[f'doigt{f+1}_{b+1}_{c}']
            ax = -lat * 0 + (M0[:, 0]) if f else norme(M0[:, 0] * 0.25 + M0[:, 2] * (0.9 * s) + M0[:, 1] * 0.25)
            a = -A[:, f * 3 + b]
            R = R @ axe(np.repeat(ax[None], C.n, 0), a)
            C.G[:, k] = D @ R @ rig.R0[k]
    return C


# ---------------------------------------------------------------- écriture dans un .glb
def ecrit(glb, clips, sortie, garde=lambda n: True, tol=0.0004):
    """ajoute les clips {nom: Clip} au fichier glb (pistes rotation de chaque os + translation du bassin)"""
    b = open(glb, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20 : 20 + n])
    m = struct.unpack('<I', b[20 + n : 24 + n])[0]
    B = bytearray(b[28 + n : 28 + n + m])
    ix = {x.get('name'): i for i, x in enumerate(j['nodes'])}
    j['animations'] = []

    def acc(A, typ):
        while len(B) % 4:
            B.append(0)
        A = np.asarray(A, np.float32)
        j['bufferViews'].append(dict(buffer=0, byteOffset=len(B), byteLength=A.nbytes))
        B.extend(A.tobytes())
        a = dict(bufferView=len(j['bufferViews']) - 1, componentType=5126, count=len(A), type=typ)
        if typ == 'SCALAR':
            a.update(min=[float(A.min())], max=[float(A.max())])
        j['accessors'].append(a)
        return len(j['accessors']) - 1

    for nom, C in clips.items():
        rig = C.rig
        L = rig.locales(C.G)
        an = dict(name=nom, samplers=[], channels=[])
        T = np.arange(C.n) / FPS
        temps = acc(T, 'SCALAR')
        court = {}

        def piste(noeud, chemin, V, typ):
            if np.abs(V - V[0]).max() < tol:
                V = V[:1]
                t = court.setdefault(1, acc(T[:1], 'SCALAR') if 1 not in court else court[1])
            else:
                t = temps
            an['samplers'].append(dict(input=t, output=acc(V, typ), interpolation='LINEAR'))
            an['channels'].append(dict(sampler=len(an['samplers']) - 1, target=dict(node=ix[noeud], path=chemin)))

        for k, o in enumerate(rig.noms):
            if not garde(o):
                continue
            q = m2q(L[:, k])
            for t in range(1, len(q)):
                if q[t] @ q[t - 1] < 0:
                    q[t] = -q[t]
            piste(o, 'rotation', q, 'VEC4')
        piste('hips', 'translation', C.H, 'VEC3')
        j['animations'].append(an)
    while len(B) % 4:
        B.append(0)
    j['buffers'][0]['byteLength'] = len(B)
    J = json.dumps(j, separators=(',', ':')).encode()
    J += b' ' * (-len(J) % 4)
    open(sortie, 'wb').write(
        b'glTF'
        + struct.pack('<II', 2, 28 + len(J) + len(B))
        + struct.pack('<I', len(J))
        + b'JSON'
        + J
        + struct.pack('<I', len(B))
        + b'BIN\0'
        + bytes(B)
    )
    print(sortie.split('/')[-1], len(B) // 1024, 'Ko', {k: round(c.n / FPS, 2) for k, c in clips.items()})


# ---------------------------------------------------------------- outils de mise en scène
def penche(C, n, lacet=0, tangage=0, roulis=0, cap=0.0):
    """tourne l'os n (et ce qu'il porte), en degrés, dans le repère du personnage : lacet vers sa gauche, tangage vers l'avant, roulis vers sa droite"""
    o = np.ones(C.n)
    f = lambda v: np.radians(np.asarray(v, float)) * o
    X, Z = np.array([1.0, 0, 0]), np.array([0, 0, 1.0])
    R = RY(f(lacet)) @ axe(np.repeat(X[None], C.n, 0), f(tangage)) @ axe(np.repeat(Z[None], C.n, 0), f(roulis))
    K = RY(np.asarray(cap, float) * o)
    return C.tourne_os(n, K @ R @ np.swapaxes(K, 1, 2))


def greffe(C, M, cap=0.0, balance=0.4):
    """pose sur le bassin de C le haut du corps du clip M (mêmes images), avec une part du balancement du bassin de M"""
    rig = C.rig
    h = 0
    c0 = float(np.median(cadre(M)))
    K = RY(np.full(C.n, -c0))
    Hm = K @ M.G[:, h] @ rig.R0[h].T
    Id = np.repeat(np.eye(3)[None], C.n, 0)
    B = C.G[:, h] @ rig.R0[h].T
    S = slerp(Id, Hm, balance)
    dessous = {h} | {k for k, n in enumerate(rig.noms) if n.startswith(('thigh', 'shin', 'foot'))}
    for k in range(len(rig.noms)):
        if k not in dessous:
            C.G[:, k] = B @ S @ np.swapaxes(Hm, 1, 2) @ K @ M.G[:, k]
    C.G[:, h] = B @ S @ rig.R0[h]
    return C


def immobile(C, t, n):
    return Clip(C.rig, np.repeat(C.G[t : t + 1], n, 0), np.repeat(C.H[t : t + 1], n, 0))


def boucle(C, f=14):
    """referme le clip sur lui-même : les f dernières images se fondent dans les f premières"""
    n = C.n - f
    a = C.extrait(0, f)
    b = C.extrait(n, C.n)
    b.melange(a, lisse((np.arange(f) + 0.5) / f))
    m = None
    if hasattr(C, 'mains'):
        m = {}
        w = lisse((np.arange(f) + 0.5) / f)[:, None]
        for c, A in C.mains.items():
            m[c] = np.concatenate([A[n:] * (1 - w) + A[:f] * w, A[f:n]])
    D = Clip(C.rig, np.concatenate([b.G, C.G[f:n]]), np.concatenate([b.H, C.H[f:n]]))
    if m:
        D.mains = m
        doigts(D, 'L', None)
        doigts(D, 'R', None)
    return D
