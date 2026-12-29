"""Mouvements de Mme Roux, en coordonnées du jeu (la porte de la 113 est à x=-8.19…-6.77, z=-3.28)
roux.py <modèle.glb> <sortie.glb>"""

from squelette import *

GLB, OUT = sys.argv[1], sys.argv[2]
rig = Rig(GLB)
s = lambda x: int(round(x * FPS))
hy = rig.P0[0, 1]
HAND = lambda f, d: np.stack(
    [
        np.cross(
            norme(np.array(f, float)),
            norme(np.array(d, float))
            - np.dot(norme(np.array(d, float)), norme(np.array(f, float))) * norme(np.array(f, float)),
        ),
        norme(np.array(f, float)),
        norme(
            norme(np.array(d, float))
            - np.dot(norme(np.array(d, float)), norme(np.array(f, float))) * norme(np.array(f, float))
        ),
    ],
    -1,
)  # orientation d'une main : doigts vers f, dos vers d


def mainR(f, d):
    h = HAND(f, d)
    h[:, 0] = norme(h[:, 0])
    return h


marcheur = cycle(transfere(rig, '07_12', 3), 9, 35)
# appuis dans l'embrasure : elle penche la tête dans la salle, la main gauche sur le battant fermé
CAP = np.radians(16)
PG, PD = (-7.44, 0, -3.60, 6), (-7.70, 0, -3.10, -4)
BASS = np.array([-7.60, hy * 0.955, -3.30])
BORD = np.array([-7.262, 1.20, -3.285])
debout = transfere(rig, '19_08', 4, 8)
debout.tourne(-np.median(cadre(debout)))
debout.H = debout.H * [0, 1, 0]


def base(n, cap, H):
    C = immobile(debout, 0, n)
    C.G = np.einsum('tij,tkjl->tkil', RY(np.asarray(cap, float) * np.ones(n)), C.G)
    C.H = np.asarray(H, float) * np.ones((n, 3))
    return C


def accroche(C, w, t0=0):
    """main gauche posée sur le bord du petit battant"""
    main_vers(
        C,
        'L',
        BORD,
        w,
        coude=[0.12, -1, -0.35],
        orient=np.repeat(mainR([0.12, 0.97, 0.20], [-0.97, 0.12, 0.16])[None], C.n, 0),
    )
    return C


# ---- Parle : 30 s de tunnel, en boucle
A = transfere(rig, '19_08', 14, 500)
B = transfere(rig, '18_10', 26, 430)
M = enchaine([A.tourne(-np.median(cadre(A))), B.tourne(-np.median(cadre(B)))], 12)
n = M.n
C = base(n, CAP, BASS)
T = np.arange(n) / FPS
sw = filtre((M.H - filtre(M.H, 45)) * [1, 0.0, 1], 3)
C.H += np.clip(sw, -0.05, 0.05)
av = filtre(cles(T, {0: 0, 3: 0.6, 6: 0.1, 9: 1, 12: 0.2, 16: 0.8, 19: 0, 23: 1, 27: 0.3, n / FPS: 0})[:, 0], 8)
C.H += np.stack([0.03 * av, -0.012 * av, 0.06 * av], 1)
penche(C, 'hips', tangage=9 + 5 * av, roulis=-3, cap=CAP)
greffe(C, M, balance=0.35)
penche(C, 'spine', tangage=7 + 5 * av, cap=CAP)
penche(C, 'neck', tangage=-9 - 5 * av, cap=CAP)
penche(C, 'head', tangage=-6 - 3 * av, cap=CAP)
F = pas_ecrits(rig, T, {'L': [(0, *PG)], 'R': [(0, *PD)]})
pose_pieds(C, F)
w = np.ones(n)
for a, b in ((8.6, 13.4), (20.5, 24.5)):
    w *= 1 - lisse((T - a) / 0.35) * lisse((b - T) / 0.45)
doigts(
    C,
    'R',
    {
        0: 'ouverte',
        1.4: 'pointe',
        5.2: 'ouverte',
        7.0: 'pointe',
        8.8: 'ouverte',
        11: 'plate',
        13.6: 'pince',
        16.2: 'pointe',
        19: 'ouverte',
        21: 'poing',
        22.6: 'ouverte',
        25: 'pointe',
        28: 'ouverte',
    },
)
doigts(C, 'L', {0: 'repos', 8.7: 'ouverte', 13.2: 'repos', 20.6: 'poing', 22.4: 'ouverte', 24.3: 'repos'})
accroche(C, w)
parle = boucle(C, 14)
# ---- Arrive : couloir, trois coups, elle ouvre et passe la tête
ch = Chemin([(-12.0, -4.64), (-8.7, -4.62), (-7.35, -4.45), (-7.05, -4.02)], 0.55)
v = 1.95
t1 = ch.L / v + 0.28
nm = s(t1)
tt = np.arange(nm) / FPS
d = np.minimum(ch.L, np.where(tt < t1 - 0.56, v * tt, ch.L - v / (2 * 0.56) * np.maximum(0, t1 - tt) ** 2))
W = suit(marcheur, ch, d, 0.1)
W = pieds(W)
pl, pr = W.P[-1, rig.i['foot_L']], W.P[-1, rig.i['foot_R']]
c0 = np.degrees(cadre(W)[-1])
tk = t1 + 0.30
to = tk + 0.72
tb = to + 0.55
te = tb + 1.15
n = s(te - t1 + 0.25)
T = t1 + np.arange(n) / FPS
F = pas_ecrits(
    rig,
    T,
    {
        'L': [
            (0, pl[0], 0, pl[2], c0),
            (t1 + 0.36, -6.93, 0, -4.05, 4),
            (tb + 0.42, -7.22, 0, -3.80, -22),
            (te + 0.02, *PG),
        ],
        'R': [
            (0, pr[0], 0, pr[2], c0),
            (t1 + 0.62, -7.17, 0, -3.98, -8),
            (tb + 0.06, -7.24, 0, -4.10, -14),
            (tb + 0.76, *PD, 0.40),
        ],
    },
)
hx = cles(
    T,
    {
        t1: W.H[-1],
        t1 + 0.55: (-7.05, hy * 0.985, -4.03),
        tb: (-7.06, hy * 0.98, -4.06),
        tb + 0.5: (-7.28, hy * 0.97, -3.86),
        te + 0.1: BASS,
    },
)
cap = np.radians(cles(T, {t1: c0, t1 + 0.5: -6, tb: -14, tb + 0.5: -20, te + 0.1: np.degrees(CAP)})[:, 0])
C = base(n, cap, hx)
a = lisse((T - tb - 0.35) / 0.8)
penche(C, 'hips', tangage=9 * a, roulis=-3 * a, cap=cap)
penche(C, 'spine', tangage=7 * a, cap=cap)
penche(C, 'neck', tangage=-9 * a, cap=cap)
penche(C, 'head', tangage=-6 * a, cap=cap)
pose_pieds(C, F)
# coups à la porte (main droite, poing), puis poignée
ouv = np.radians(50) * lisse((T - to) / 0.62)
U = np.stack([np.cos(ouv), 0 * ouv, -np.sin(ouv)], 1)
N = np.stack([np.sin(ouv), 0 * ouv, np.cos(ouv)], 1)
CH = np.array([-8.191, 0, -3.276])
poignee = CH + 0.885 * U - 0.13 * N + [0, 1.24, 0]
toc = np.array([-7.34, 1.50, -3.42])
k = np.zeros(n)
for q in range(3):
    k += np.exp(-(((T - tk - 0.06 - 0.19 * q) / 0.042) ** 2))
cib = toc + np.stack([0 * k, -0.02 * (1 - k), -0.13 * (1 - k)], 1)
g = lisse((T - tk - 0.50) / 0.22)[:, None]
cib = cib * (1 - g) + poignee * g
wR = lisse((T - tk + 0.28) / 0.26) * (1 - lisse((T - to - 0.62) / 0.30))
of = mainR([0.1, 0.75, 0.65], [0.0, 0.55, -0.83])
op = mainR([-0.75, 0.1, 0.66], [-0.5, 0.3, -0.8])
O = slerp(np.repeat(of[None], n, 0), np.repeat(op[None], n, 0), g[:, 0])
doigts(C, 'R', {t1: 'repos', tk - 0.2: 'poing', tk + 0.56: 'pince', to + 0.7: 'repos'})
C.mains['R'] = C.mains['R']
main_vers(C, 'R', cib, wR, coude=[-0.5, -1, -0.2], orient=O)
doigts(C, 'L', {0: 'repos'})
accroche(C, lisse((T - te + 0.42) / 0.38))
W.mains = {c: np.repeat(np.array(MAINS['repos'], float).ravel()[None], W.n, 0) for c in 'LR'}
doigts(W, 'L', None)
doigts(W, 'R', None)
f = 8
w0 = lisse((np.arange(f) + 0.5) / f)
a_ = immobile(W, W.n - 1, f)
b_ = C.extrait(0, f)
c_ = b_.copie()
a_.melange(b_, w0)
C.G[:f] = a_.G
pose_pieds(C, F)
arrive = Clip(rig, np.concatenate([W.G, C.G]), np.concatenate([W.H, C.H]))
# ---- Scotch : elle se fige, écarquille les yeux, porte les mains à sa bouche
n = s(2.3)
T = np.arange(n) / FPS
C = base(n, CAP, BASS)
r = lisse(T / 0.14) * (1 - lisse((T - 0.28) / 0.5))
m = lisse((T - 0.42) / 0.34)
tr = np.sin(T * 2 * np.pi * 3.1) * np.exp(-(((T - 1.45) / 0.42) ** 2))
C.H += np.stack([0 * T, 0.012 * r, -0.07 * r - 0.05 * m], 1)
penche(C, 'hips', tangage=9 - 7 * r - 6 * m, roulis=-3, lacet=3 * tr, cap=CAP)
penche(C, 'spine', tangage=7 - 10 * r - 3 * m, cap=CAP)
penche(C, 'neck', tangage=-9 - 6 * r + 9 * m, lacet=9 * tr, cap=CAP)
penche(C, 'head', tangage=-6 - 7 * r + 10 * m, lacet=8 * tr, cap=CAP)
F = pas_ecrits(rig, T, {'L': [(0, *PG)], 'R': [(0, *PD)]})
pose_pieds(C, F)
P = C.P
R = C.G[:, rig.i['head']] @ rig.R0[rig.i['head']].T
bouche = P[:, rig.i['head']] + np.einsum('tij,j->ti', R, np.array([0, -0.032, 0.125]))


def bouche_main(C, c, w, ec=0.045):
    q = 1 if c == 'L' else -1
    P = C.P
    R = C.G[:, rig.i['head']] @ rig.R0[rig.i['head']].T
    b = P[:, rig.i['head']] + np.einsum('tij,j->ti', R, np.array([q * ec, -0.035, 0.118]))
    f = np.einsum('tij,j->ti', R, norme(np.array([-q * 0.62, 0.76, -0.16])))
    d = np.einsum('tij,j->ti', R, norme(np.array([q * 0.55, 0.30, 0.78])))
    O = np.stack([mainR(f[i], d[i]) for i in range(C.n)])
    y = O[:, :, 1]
    main_vers(
        C,
        c,
        b - y * 0.115 + np.einsum('tij,j->ti', R, np.array([0, 0, 0.018])),
        w,
        coude=np.einsum('tij,j->ti', R, np.array([q * 0.75, -1, 0.12])),
        orient=O,
    )
    return C


l = 1 - lisse(T / 0.3)
doigts(C, 'L', {0: 'repos', 0.35: 'plate'})
accroche(C, np.where(T < 0.45, 1 - lisse((T - 0.2) / 0.25), 0))
doigts(C, 'R', {0: 'ouverte', 0.5: 'plate'})
bouche_main(C, 'R', m * 0.98)
bouche_main(C, 'L', lisse((T - 0.55) / 0.34) * 0.98, 0.052)
scotch = C
# ---- Part : demi-tour, elle repart dans le couloir en tirant sur le ruban
c1 = Chemin([(-7.25, -4.18), (-8.3, -4.56), (-12.6, -4.64)], 0.5)
te = 1.35
v = 1.75
tm = c1.L / v + 0.25
nm = s(tm)
tt = np.arange(nm) / FPS
d = np.where(tt < 0.5, v * tt**2 / 1.0, v * (tt - 0.25))
W = suit(marcheur, c1, d, 0.46)
W = pieds(W)
pl, pr = W.P[0, rig.i['foot_L']], W.P[0, rig.i['foot_R']]
cw = np.degrees(cadre(W)[0])
print('cap de départ', cw.round(), 'pieds', pl.round(2), pr.round(2), 'bassin', W.H[0].round(2))
n = s(te)
T = np.arange(n) / FPS
F = pas_ecrits(
    rig,
    T,
    {
        'L': [(0, *PG), (0.42, -7.30, 0, -3.92, -40), (1.30, pl[0], 0, pl[2], cw, 0.40)],
        'R': [(0, *PD), (0.80, -7.42, 0, -3.78, -72, 0.36), (te + 0.3, pr[0], 0, pr[2], cw, 0.30)],
    },
)
hx = cles(T, {0: BASS + [0, 0, -0.05], 0.45: (-7.46, hy * 0.97, -3.60), 0.9: (-7.34, hy * 0.97, -3.98), te: W.H[0]})
cap = np.radians(cles(T, {0: np.degrees(CAP), 0.42: -22, 0.85: -62, te: cw})[:, 0])
C = base(n, cap, hx)
q = 1 - lisse(T / 0.5)
penche(C, 'hips', tangage=3 * q, roulis=-3 * q, cap=cap)
penche(C, 'spine', tangage=4 * q, cap=cap)
penche(C, 'neck', tangage=0 * q, lacet=14 * np.sin(np.pi * lisse(T / 1.1)), cap=cap)
pose_pieds(C, F)
f = 9
a_ = C.extrait(n - f, n)
a_.melange(immobile(W, 0, f), lisse((np.arange(f) + 0.5) / f))
C.G[n - f :] = a_.G
C.H[n - f :] = a_.H
Z = Clip(rig, np.concatenate([C.G, W.G]), np.concatenate([C.H, W.H]))
T = np.arange(Z.n) / FPS
doigts(Z, 'R', {0: 'plate', 0.5: 'pince'})
doigts(Z, 'L', {0: 'plate', 0.8: 'poing'})
bouche_main(Z, 'R', np.ones(Z.n) * 0.98, 0.07)
bouche_main(Z, 'L', 0.98 * (1 - lisse((T - 0.5) / 0.45)), 0.052)
penche(Z, 'neck', tangage=6, cap=cadre(Z, 2))
part = Z
clips = dict(Arrive=arrive, Parle=parle, Scotch=scotch, Part=part)
print(
    {k: round(c.n / FPS, 2) for k, c in clips.items()},
    'toc',
    round(tk + 0.06, 2),
    'ouvre',
    round(to, 2),
    'parle',
    round(te, 2),
)


def salle(d, pr):
    for x, z in ((-8.19, -3.28), (-7.22, -3.28)):
        d.line([pr(np.array([x, 0, z])), pr(np.array([x, 1.9, z]))], fill=(210, 170, 120))


D = travail('roux')
for k, c in clips.items():
    dessine(
        c,
        D + f'clip_{k}.png',
        np.linspace(0, c.n - 1, 16),
        (0, 90),
        w=120,
        h=240,
        ech=100,
        decor=salle if k != 'x' else None,
    )
ecrit(GLB, clips, OUT)
json.dump(dict(toc=tk + 0.06, ouvre=to, arrive=arrive.n / FPS), open(D + 'temps.json', 'w'))
