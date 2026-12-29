"""Lecture des données MakeHuman (CC0) : fichiers .pack = 'MHP1' + taille de l'entête + JSON + tableaux"""

import gzip, json, struct, numpy as np, os
from chemins import MAKEHUMAN as A

T = {
    'Uint32Array': np.uint32,
    'Float32Array': np.float32,
    'Uint8Array': np.uint8,
    'Uint16Array': np.uint16,
    'Int16Array': np.int16,
    'Int32Array': np.int32,
    'Int8Array': np.int8,
}


def lire(f):
    b = gzip.open(A + f, 'rb').read()
    assert b[:4] == b'MHP1'
    n = struct.unpack('<I', b[4:8])[0]
    h = json.loads(b[8 : 8 + n])
    o = 8 + n
    o += (-o) % 4 if False else 0
    out = {}
    for a in h['arrays']:
        t = T[a['type']]
        out[a['name']] = np.frombuffer(b, t, a['length'], o + a['offset']).copy()
    return h['meta'], out


# ---------------------------------------------------------------- corps
_c = {}


def donnees():
    if not _c:
        m, a = lire('base.pack')
        t, b = lire('targets.pack')
        _c.update(meta=m, base=a, T=t['targets'], B=b, V=a['positions'].reshape(-1, 3).astype(np.float64))
        F = a['faceVerts'].reshape(-1, 4)
        _c['F'] = F
        _c['FU'] = a['faceUVs'].reshape(-1, 4)
        _c['UV'] = a['uvs'].reshape(-1, 2)
    return _c


def cible(n):
    d = donnees()
    o, c, k = d['T'][n]
    B = d['B']
    s = slice(o, o + c)
    v = np.stack(
        [
            (B[a + 'lo'][s].astype(np.uint16) | (B[a + 'hi'][s].astype(np.uint16) << 8))
            .astype(np.int16)
            .astype(np.int64)
            for a in 'xyz'
        ],
        1,
    )
    v = np.cumsum(v, 0) * k  # valeurs codées en écarts successifs, comme les numéros
    return np.cumsum(B['idx'][s].astype(int)), v


def corps(genre=0.0, age=0.6, muscle=0.5, poids=0.5, taille=0.5, prop=0.6, race='caucasian', details={}):
    """genre 0 femme, 1 homme ; age .5 = 25 ans, 1 = 90 ans ; details : {cible: force}"""
    d = donnees()
    V = d['V'].copy()
    G = {'female': 1 - genre, 'male': genre}
    o = max(0, age * 2 - 1) if age >= 0.5 else 0
    A = (
        {'old': o, 'young': 1 - o}
        if age >= 0.5
        else {'young': max(0, (age - 0.1875) * 3.2), 'child': 1 - max(0, (age - 0.1875) * 3.2)}
    )
    tri = lambda v, a, b, c: {a: max(0, 1 - v * 2), b: 1 - abs(v * 2 - 1), c: max(0, v * 2 - 1)}
    M = tri(muscle, 'minmuscle', 'averagemuscle', 'maxmuscle')
    W = tri(poids, 'minweight', 'averageweight', 'maxweight')
    H = tri(taille, 'minheight', '', 'maxheight')
    P = tri(prop, 'uncommonproportions', '', 'idealproportions')
    L = {}
    for g, wg in G.items():
        for a, wa in A.items():
            L[f'macrodetails/{race}-{g}-{a}'] = wg * wa
            for m, wm in M.items():
                for w, ww in W.items():
                    k = wg * wa * wm * ww
                    L[f'macrodetails/universal-{g}-{a}-{m}-{w}'] = k
                    for h, wh in H.items():
                        if h:
                            L[f'macrodetails/height/{g}-{a}-{m}-{w}-{h}'] = k * wh
                    for p, wp in P.items():
                        if p:
                            L[f'macrodetails/proportions/{g}-{a}-{m}-{w}-{p}'] = k * wp
    L.update(details)
    manque = []
    for n, k in L.items():
        if abs(k) < 1e-4:
            continue
        if n not in d['T']:
            manque.append(n)
            continue
        i, v = cible(n)
        V[i] += v * k
    if manque:
        print('cibles absentes :', manque[:6])
    return V


def ajuste(f, V):
    """pose un vêtement (cheveux, yeux…) sur le corps V : (sommets, données)"""
    m, a = lire(f)
    R = a['refs'].reshape(-1, 3).astype(int)
    W = a['weights'].reshape(-1, 3).astype(np.float64)
    O = a['offsets'].reshape(-1, 3).astype(np.float64)
    s = (
        [1.0, 1.0, 1.0]
        if not any(m.get('scale') or [])
        else [abs(V[q[0], i] - V[q[1], i]) / q[2] if q else 1.0 for i, q in enumerate(m['scale'])]
    )
    P = (V[R] * W[..., None]).sum(1) + O * np.array(s)
    F = []
    U = []
    j = 0
    for n in a['faceSizes']:
        F.append(a['faceVerts'][j : j + 4][: n if n < 4 else 4].tolist())
        U.append(a['faceUVs'][j : j + 4][: n if n < 4 else 4].tolist())
        j += 4
    return P, dict(meta=m, R=R, W=W, F=F, FU=U, UV=a['uvs'].reshape(-1, 2), cache=a['deleteVerts'].astype(int))


def joint(n, V):
    return V[donnees()['meta']['joints'][n]].mean(0)


def poids(n=163):
    """poids des os d'origine : matrice (sommets, os)"""
    a = donnees()['base']
    M = np.zeros((len(a['wOff']) - 1, n))
    for i in range(len(a['wOff']) - 1):
        s = slice(a['wOff'][i], a['wOff'][i + 1])
        np.add.at(M[i], a['wBone'][s], a['wVal'][s])
    return M
