"""Lecture d'un BVH (CMU, version de B. Hahne) et cinématique directe"""

import numpy as np, re


def lire(f):
    L = open(f).read().split('\n')
    noms = []
    par = []
    off = []
    can = []
    pile = []
    i = 0
    fin = False
    while i < len(L):
        s = L[i].split()
        if not s:
            i += 1
            continue
        if s[0] in ('ROOT', 'JOINT'):
            noms.append(s[1])
            par.append(pile[-1] if pile else -1)
            off.append(None)
            can.append([])
            cour = len(noms) - 1
            fin = False
        elif s[0] == 'End':
            noms.append(noms[pile[-1]] + '_bout')
            par.append(pile[-1])
            off.append(None)
            can.append([])
            cour = len(noms) - 1
        elif s[0] == '{':
            pile.append(cour)
        elif s[0] == '}':
            pile.pop()
        elif s[0] == 'OFFSET':
            off[cour] = [float(v) for v in s[1:4]]
        elif s[0] == 'CHANNELS':
            can[cour] = s[2:]
        elif s[0] == 'Frames:':
            n = int(s[1])
        elif s[0] == 'Frame':
            dt = float(s[2])
            D = np.array([[float(v) for v in l.split()] for l in L[i + 1 : i + 1 + n] if l.strip()])
            break
        i += 1
    return dict(noms=noms, par=np.array(par), off=np.array(off), can=can, D=D, dt=dt)


def rot(axe, a):
    a = np.radians(a)
    c, s = np.cos(a), np.sin(a)
    R = np.zeros(a.shape + (3, 3))
    i = {'X': 0, 'Y': 1, 'Z': 2}[axe]
    j, k = (i + 1) % 3, (i + 2) % 3
    R[..., i, i] = 1
    R[..., j, j] = c
    R[..., k, k] = c
    R[..., j, k] = -s
    R[..., k, j] = s
    return R


def cine(B, pas=1):
    """positions (T,J,3) et rotations globales (T,J,3,3) ; unités du fichier"""
    D = B['D'][::pas]
    T = len(D)
    J = len(B['noms'])
    P = np.zeros((T, J, 3))
    R = np.zeros((T, J, 3, 3))
    c = 0
    for j in range(J):
        t = np.repeat(B['off'][j][None], T, 0)
        r = np.repeat(np.eye(3)[None], T, 0)
        for q in B['can'][j]:
            v = D[:, c]
            c += 1
            if q.endswith('position'):
                t = t.copy()
                t[:, 'XYZ'.index(q[0])] = v + (0 if B['par'][j] < 0 else 0)
            else:
                r = r @ rot(q[0], v)
        p = B['par'][j]
        if p < 0:
            P[:, j] = t
            R[:, j] = r
        else:
            P[:, j] = P[:, p] + np.einsum('tij,tj->ti', R[:, p], t)
            R[:, j] = R[:, p] @ r
    return P, R
