"""Le happening de Victor, en coordonnées du jeu : il traverse la salle, passe par la
fenêtre, danse sur le toit et repart en sprintant.
victor.py <modèle en T.glb> <sortie.glb> [vite] (vite : sans les images de contrôle)"""

from squelette import *

GLB, OUT = sys.argv[1], sys.argv[2]
rig = Rig(GLB)
hy = rig.P0[0, 1]
ix = rig.i
D = travail('victor')
im = lambda t: int(round(t * FPS))
V = lambda *a: np.array(a, float)
BPM = 132
B = 60 / BPM
# ---- le décor
TAB = V(-3.15, 0.658, 5.09)
APPUI = V(-2.45, 1.30, 5.76)
TOIT = 1.134


def sol(x, z):
    x, z = np.asarray(x, float), np.asarray(z, float)
    h = np.zeros(np.shape(x))
    h = np.where((np.abs(x - TAB[0]) < 0.26) & (np.abs(z - 5.12) < 0.27), TAB[1], h)
    h = np.where(z > 5.6, APPUI[1], h)
    return np.where(z > 6.2, TOIT, h)


# ---- petits outils
def depuis(nom, a=3, b=None, cap=0.0):
    C = transfere(rig, nom, a, b)
    return C.tourne(np.radians(cap) - np.median(cadre(C)))


def pose_en(C, p, cap, ref=0):
    """amène le milieu des pieds de l'image ref au point p, le personnage tourné vers cap (degrés)"""
    C.tourne(np.radians(cap))
    P = C.P
    m = (P[ref, ix['foot_L']] + P[ref, ix['foot_R']]) / 2
    return C.bouge([p[0] - m[0], p[1] - m[1] + rig.P0[ix['foot_L'], 1], p[2] - m[2]])


def temps(C, K):
    """change la vitesse : K = [(temps voulu, image du clip)…]"""
    t = np.arange(im(K[-1][0]) + 1) / FPS
    from scipy.interpolate import PchipInterpolator

    return C.reechantillonne(PchipInterpolator([k[0] for k in K], [k[1] for k in K])(t))


SAUT = depuis('16_09')
PS = SAUT.P
I0, I1, I2, I3 = 52, 70, 85, 99


def saut(A_, B_, ca, cb, d0=0.30, df=0.48, d1=0.30, i0=I0, i3=I3, replie=0.40, avant=0.10, g=9.8):
    """saut à pieds joints de A_ à B_ : flexion d0, vol df, réception d1 (corps : capture 16_09 ; trajectoire et pieds : ici)"""
    A_, B_ = np.array(A_, float), np.array(B_, float)
    K = [0, d0, d0 + df, d0 + df + d1]
    n = im(K[-1]) + 1
    t = np.arange(n) / FPS
    C = SAUT.reechantillonne(np.interp(t, K, [i0, I1, I2, i3]))
    P = C.P
    y0 = rig.P0[ix['foot_L'], 1]
    fm = lambda i: np.array(
        [
            *(PS[i, ix['foot_L']] + PS[i, ix['foot_R']])[[0]] / 2,
            0,
            *(PS[i, ix['foot_L']] + PS[i, ix['foot_R']])[[2]] / 2,
        ]
    )
    Fa, Fb = fm(I0), fm(I3)
    u = np.clip((t - d0) / df, 0, 1)
    a = np.radians(ca) + (np.radians(cb) - np.radians(ca)) * lisse(u)
    Ra, Rb = RY(np.radians(ca)), RY(np.radians(cb))
    HA = A_ + np.einsum('ij,tj->ti', Ra, C.H - Fa)
    HB = B_ + np.einsum('ij,tj->ti', Rb, C.H - Fb)
    k1, k2 = im(d0), im(d0 + df)
    H = np.where((u <= 0)[:, None], HA, HB)
    p, q = HA[k1], HB[k2]
    tv = t - d0
    v = (q[1] - p[1]) / df + g * df / 2
    vol = (u > 0) & (u < 1)
    L = p + (q - p) * u[:, None]
    L[:, 1] = p[1] + v * tv - g * tv**2 / 2
    H[vol] = L[vol]
    R = RY(a)
    G = np.einsum('tij,tkjl->tkil', R, C.G)
    E = Clip(rig, G, H)
    wa = 1 - lisse(u / 0.38)
    wb = lisse((u - 0.58) / 0.42)
    for c, s in (('L', 1), ('R', -1)):
        k = ix['foot_' + c]
        XA = A_ + np.einsum('ij,tj->ti', Ra, P[:, k] - Fa)
        XB = B_ + np.einsum('ij,tj->ti', Rb, P[:, k] - Fb)
        XM = H + np.einsum('tij,j->ti', R, V(s * 0.12, -replie, avant))
        X = wa[:, None] * XA + wb[:, None] * XB + (1 - wa - wb)[:, None] * XM
        E.membre('thigh_' + c, 'shin_' + c, 'foot_' + c, X)
    E.k = (k1, k2)
    return E


def bout(C, n):
    return immobile(C, C.n - 1, n)


# ---- 1. il traverse la salle, l'air de rien
marche = cycle(transfere(rig, '142_04', 3), 774, 806)
print('cycle de marche', round(marche.L, 2), 'm')
ch = Chemin(
    [
        (-12.0, -4.64),
        (-8.45, -4.60),
        (-7.50, -4.05),
        (-7.42, -2.95),
        (-6.75, -2.28),
        (-3.35, -2.25),
        (-2.52, -1.65),
        (-2.50, 3.35),
        (-2.70, 4.18),
    ],
    0.5,
)
v = 1.95
print('chemin', round(ch.L, 2), 'm')
fin = 0.45
t1 = ch.L / v + fin / 2
tt = np.arange(im(t1) + 1) / FPS
d = np.minimum(ch.L, np.where(tt < t1 - fin, v * tt, ch.L - v / (2 * fin) * np.maximum(0, t1 - tt) ** 2))
W = suit(marche, ch, d, 0.1)
# ---- 2. le tabouret, la fenêtre, le toit
A0 = V(-2.70, 0, 4.20)
s1 = saut(A0, TAB, -14, -22, d0=0.34, df=0.50, d1=0.30)
s2 = saut(TAB, APPUI, 30, 44, d0=0.20, df=0.38, d1=0.16, i0=I0 + 7, i3=I2 + 5, replie=0.34)
ATT = V(-2.32, TOIT, 7.0)
s3 = saut(APPUI, ATT, 34, 10, d0=0.12, df=0.31, d1=0.42, i0=I1 - 7, replie=0.36)
HAND = lambda f, d: (lambda f, d: np.stack([np.cross(f, norme(d - (d @ f) * f)), f, norme(d - (d @ f) * f)], -1))(
    norme(np.array(f, float)), np.array(d, float)
)  # main : doigts vers f, dos vers d
debout = depuis('19_08', 4, 8)


def base(n, cap, H):
    C = immobile(debout, 0, n)
    C.G = np.einsum('tij,tkjl->tkil', RY(np.radians(cap) * np.ones(n)), C.G)
    C.H = np.asarray(H, float) * np.ones((n, 3))
    return C


def local(C, cap, v):
    return np.einsum('tij,tj->ti', RY(np.radians(cap) * np.ones(C.n)), np.asarray(v, float) * np.ones((C.n, 3)))


def neutre(C):
    for c in 'LR':
        if 'doigt1_1_' + c in ix:
            doigts(C, c, {0: 'repos'})
    return C


# debout sur le tabouret : il pousse le vantail de la main gauche
n = im(0.78) + 1
T = np.arange(n) / FPS
H0 = s1.H[-1]
o = lisse(T / 0.2) * (1 - lisse((T - 0.52) / 0.24))
cap = cles(T, {0: -22, 0.3: -6, 0.5: 14, 0.78: 30})[:, 0]
C = base(n, cap, H0 + np.stack([0.03 * o, -0.06 * o, 0.10 * o], 1))
C.H[:, 1] += (hy * 0.97 + TAB[1] - H0[1]) * lisse(T / 0.25)
penche(C, 'hips', tangage=16 * o, cap=np.radians(cap))
penche(C, 'spine', tangage=16 * o, lacet=10 * o, cap=np.radians(cap))
penche(C, 'neck', tangage=-14 * o, cap=np.radians(cap))
G0 = V(-2.93, 2.02, 5.87)
main_g = G0 + np.stack([0.62 * lisse((T - 0.20) / 0.36), 0 * T, -0.05 * lisse((T - 0.5) / 0.1)], 1)
F = pas_ecrits(
    rig,
    T,
    {'L': [(0, TAB[0] + 0.11, TAB[1], TAB[2] + 0.03, -10)], 'R': [(0, TAB[0] - 0.11, TAB[1], TAB[2] + 0.01, -20)]},
)
pose_pieds(C, F)
(
    main_vers(
        C,
        'L',
        main_g,
        o,
        coude=[0.3, -1, -0.5],
        orient=np.repeat(HAND([0.05, 0.95, 0.25], [-0.95, 0.05, 0.2])[None], n, 0),
    )
    if False
    else C.membre('upper_arm_L', 'forearm_L', 'hand_L', main_g, o, np.repeat(V(0.6, -1, -0.4)[None], n, 0))
)
fen = C
print('fenêtre : écart main', round(float(np.abs(np.linalg.norm(C.P[:, ix['hand_L']] - main_g, axis=1)[im(0.3)])), 3))
# ---- 3. demi-tour, il sort son téléphone et le cale contre la vitre
TEL = V(-1.42, 1.38, 6.10)
PL = V(-1.64, TOIT, 6.60)
PR = V(-1.40, TOIT, 6.62)
tp = 3.0 - 0.45
n = im(tp) + 1
T = np.arange(n) / FPS
P = s3.P[-1]
fl, fr = P[ix['foot_L']], P[ix['foot_R']]
c0 = float(np.degrees(cadre(s3)[-1]))
q = TOIT
F = pas_ecrits(
    rig,
    T,
    {
        'L': [(0, fl[0], q, fl[2], c0), (0.42, -2.02, q, 6.98, 62), (1.02, *PL, 178, 0.30)],
        'R': [(0, fr[0], q, fr[2], c0), (0.73, -1.70, q, 7.10, 125, 0.30), (1.28, *PR, 183, 0.28)],
    },
)
bas = q + 0.30
cap = cles(T, {0: c0, 0.42: 52, 0.75: 122, 1.12: 176, tp: 180})[:, 0]
hx = cles(
    T,
    {
        0: s3.H[-1],
        0.42: (-2.14, q + hy * 0.955, 7.01),
        0.75: (-1.84, q + hy * 0.955, 7.04),
        1.12: (-1.55, q + hy * 0.93, 6.72),
        1.55: (-1.53, bas, 6.60),
        1.85: (-1.53, bas, 6.60),
        2.3: (-1.52, q + hy * 0.965, 6.72),
        tp: (-1.52, q + hy * 0.97, 6.74),
    },
)
C = base(n, cap, hx)
a = lisse((T - 1.10) / 0.42) * (1 - lisse((T - 1.88) / 0.42))
r = np.radians(cap)
penche(C, 'hips', tangage=30 * a, cap=r)
penche(C, 'spine', tangage=16 * a, lacet=12 * a, cap=r)
penche(C, 'neck', tangage=-10 * a, cap=r)
penche(C, 'head', tangage=10 * lisse((T - 0.45) / 0.2) * (1 - a), cap=r)
pose_pieds(C, F)
poche = C.H + local(C, cap, (-0.19, -0.03, 0.05))
devant = C.H + local(C, cap, (-0.12, 0.40, 0.33))
g = lisse((T - 0.52) / 0.34)[:, None]
g2 = lisse((T - 1.16) / 0.40)[:, None]
cib = (poche * (1 - g) + devant * g) * (1 - g2) + (TEL + [0.02, -0.02, 0.10]) * g2
w = lisse((T - 0.14) / 0.26) * (1 - lisse((T - 1.86) / 0.36))
C.membre('upper_arm_R', 'forearm_R', 'hand_R', cib, w, local(C, cap, (-0.8, -1, -0.35)))
tel = C
print('téléphone : écart main', round(float(np.linalg.norm(C.P[im(1.7), ix['hand_R']] - cib[im(1.7)])), 3))
# ---- 4. il recule en vérifiant le cadre
CD = V(-2.05, TOIT, 8.85)
cr = Chemin([(CD[0], CD[2]), (-1.52, 6.74)], 0.1)
tr = 1.45
T = np.arange(im(tr) + 1) / FPS
rec = suit(marche, cr, cr.L * (1 - lisse(T / tr) * 0.985 - 0.0075), 0.0)
rec.H[:, 1] += TOIT


# ---- 5. la danse, un geste par temps
def danse(nom, a, b, ancres, cap=180, centre=CD):
    """ancres : [(temps de la musique, instant de la capture en secondes)…]"""
    C = transfere(rig, nom, a, b)
    C.tourne(np.radians(cap) - np.median(cadre(C)))
    C = temps(C, [(k * B, x * FPS) for k, x in ancres])
    m = np.median(C.H, 0)
    C.bouge([centre[0] - m[0], TOIT, centre[2] - m[2]])
    return pieds(C, TOIT, vit=0.6)


f = 5
e = f / FPS / B  # chaque morceau déborde de f images pour le fondu
twist = danse('141_12', 3, None, [(0, 0.70), (4 + e, 0.70 + 0.327 * (4 + e))])
charl = danse('93_08', 3, None, [(0, 0.33), (1, 0.67), (2, 1.0), (3, 1.3), (4, 1.77), (4 + e, 1.77 + 0.40 * e)])
koza = danse(
    '90_30',
    103,
    330,
    [
        (0, 0.50),
        (1, 1.03),
        (2, 1.7),
        (3, 2.3),
        (4, 2.87),
        (5, 3.43),
        (6, 4.0),
        (7, 4.53),
        (8, 5.13),
        (8 + e, 5.13 + 0.55 * e),
    ],
)
# bras tendus balancés d'un côté puis de l'autre, le bassin à l'opposé : un balancement par demi-temps
n = im((4 + e) * B) + 1
T = np.arange(n) / FPS
q_ = T / (B / 2)
cote = np.tanh(1.5 * np.cos(np.pi * q_)) / np.tanh(1.5)
num = np.floor(q_ + 0.5).astype(int)
derriere = (num % 4 > 1)[:, None]
C = base(n, 180, (CD[0], TOIT + hy * 0.945, CD[2]))
C.H += local(C, 180, np.stack([-0.075 * cote, 0.018 * np.cos(2 * np.pi * q_), 0 * T], 1))
r = np.pi
penche(C, 'hips', roulis=7 * cote, cap=r)
penche(C, 'spine', roulis=-11 * cote, lacet=9 * cote, cap=r)
penche(C, 'neck', roulis=4 * cote, lacet=-6 * cote, cap=r)
F = pas_ecrits(rig, T, {'L': [(0, CD[0] - 0.17, TOIT, CD[2], 168)], 'R': [(0, CD[0] + 0.17, TOIT, CD[2] + 0.02, 192)]})
pose_pieds(C, F)
P = C.P
LB = float(np.linalg.norm(rig.P0[ix['hand_L']] - rig.P0[ix['upper_arm_L']])) * 0.975
for c, sg in (('L', 1), ('R', -1)):
    w = (cote * sg + 1) / 2
    dx = sg * (-0.33 * (1 - w) + 0.36 * w + 0.05 * np.sin(np.pi * w))
    dz = np.where((num % 4 > 1), -0.20, 0.27) * (1 - w) + 0.07 * w
    dy = -np.sqrt(np.maximum(LB**2 - dx**2 - dz**2, 0.01))
    C.membre(
        'upper_arm_' + c,
        'forearm_' + c,
        'hand_' + c,
        P[:, ix['upper_arm_' + c]] + local(C, 180, np.stack([dx, dy, dz], 1)),
        np.ones(n),
        local(C, 180, (sg * 0.6, -0.6, -0.6)),
    )
bras = C
# pose finale : il se relève et finit bras tendus
n = im(3 * B + 0.1) + 1
T = np.arange(n) / FPS
u = lisse((T - 0.02) / (0.8 * B))
K = transfere(rig, '90_30', 103, 330)
K.tourne(np.pi - np.median(cadre(K)))
k0 = im(5.13)
C = base(n, 180, (CD[0], TOIT + hy * 0.93, CD[2]))
y0 = float(koza.H[-f - 1, 1])
C.H[:, 1] = y0 + (TOIT + hy * 0.93 - y0) * u
C.H[:, 1] += 0.012 * np.sin(T / B * 2 * np.pi) * u
F = pas_ecrits(rig, T, {'L': [(0, CD[0] - 0.20, TOIT, CD[2], 168)], 'R': [(0, CD[0] + 0.20, TOIT, CD[2] + 0.02, 196)]})
r = np.pi
penche(C, 'spine', lacet=-6 * u, roulis=-9 * u, cap=r)
penche(C, 'neck', tangage=16 * u, lacet=18 * u, cap=r)
penche(C, 'head', tangage=20 * u, lacet=14 * u, cap=r)
pose_pieds(C, F)
P = C.P
ep = lambda c: P[:, ix['upper_arm_' + c]]
C.membre(
    'upper_arm_L', 'forearm_L', 'hand_L', ep('L') + local(C, 180, (0.385, 0.27, 0.05)), u, local(C, 180, (0, -1, 0.1))
)
C.membre(
    'upper_arm_R', 'forearm_R', 'hand_R', ep('R') + local(C, 180, (0.36, 0.17, 0.22)), u, local(C, 180, (-1, 0.35, 0.7))
)
fin_ = C
D5 = enchaine([twist, bras, charl, koza, fin_], f)
print('danse', D5.n / FPS, 's soit', round(D5.n / FPS / B, 2), 'temps')
# ---- 6. il reprend son téléphone, repasse par la fenêtre et file
course = cycle(transfere(rig, '09_01', 3), 2, 24)
print('cycle de course', round(course.L, 2), 'm')
PH = V(-1.74, TOIT, 6.62)
c1 = Chemin([(CD[0], CD[2]), (PH[0], PH[2])], 0.1)
tc = 0.86
T = np.arange(im(tc) + 1) / FPS
r1 = suit(course, c1, c1.L * lisse(T / tc) ** 1.05, 0.2)
r1.H[:, 1] += TOIT
n = im(0.42) + 1
T = np.arange(n) / FPS
a = lisse(T / 0.18) * (1 - lisse((T - 0.24) / 0.2))
C = base(n, 182, np.stack([PH[0] + 0.08 * a, TOIT + hy * (0.95 - 0.48 * a), PH[2] - 0.03 * a], 1))
r = np.radians(182.0)
penche(C, 'hips', tangage=8 + 28 * a, lacet=-8 * a, cap=r)
penche(C, 'spine', tangage=6 + 18 * a, lacet=16 * a, cap=r)
penche(C, 'neck', tangage=-10 * a, cap=r)
F = pas_ecrits(
    rig, T, {'L': [(0, PH[0] - 0.12, TOIT, PH[2] - 0.02, 180)], 'R': [(0, PH[0] + 0.12, TOIT, PH[2] + 0.04, 186)]}
)
pose_pieds(C, F)
C.membre(
    'upper_arm_R',
    'forearm_R',
    'hand_R',
    np.repeat((TEL + [-0.03, 0, 0.10])[None], n, 0),
    a,
    local(C, 180, (-0.8, -1, -0.3)),
)
prend = C
print('reprise : écart main', round(float(np.linalg.norm(C.P[im(0.2), ix['hand_R']] - (TEL + [-0.03, 0, 0.10]))), 3))
R1 = V(-2.22, 1.30, 5.86)
SOLF = V(-2.50, 0, 4.28)
s4 = saut(PH, R1, 182, 204, d0=0.16, df=0.30, d1=0.10, i0=I0 + 9, i3=I2 + 3, replie=0.36)
s5 = saut(R1, SOLF, 196, 184, d0=0.12, df=0.52, d1=0.20, i0=I1 - 7, i3=I2 + 6, replie=0.42)
c2 = Chemin(
    [
        (-2.50, 4.28),
        (-2.50, -1.55),
        (-3.35, -2.28),
        (-6.55, -2.30),
        (-7.42, -2.95),
        (-7.52, -4.02),
        (-8.45, -4.60),
        (-12.6, -4.64),
    ],
    0.62,
)
vs = 4.7
tau = 0.24
ts = c2.L / vs + tau
T = np.arange(im(ts) + 1) / FPS
dist = np.minimum(c2.L, vs * (T - tau * (1 - np.exp(-T / tau))))
spr = suit(course, c2, dist, 0.25)
pn = np.gradient(filtre(cadre(spr, 3), 3)) * FPS
penche(spr, 'spine', tangage=8, cap=cadre(spr, 3))
penche(spr, 'hips', roulis=np.clip(-pn * 6, -14, 14), cap=cadre(spr, 3))
print('sprint', round(c2.L, 2), 'm', round(ts, 2), 's')


# ---- tout ensemble
def colle(L, f):
    """enchaîne et renvoie aussi l'instant de départ de chaque morceau"""
    A = L[0][1]
    dep = {L[0][0]: 0.0}
    for nom, C in L[1:]:
        dep[nom] = (A.n - f) / FPS
        A = enchaine([A, C], f)
    return A, dep


tout, dep = colle(
    [
        ('marche', W),
        ('saut1', s1),
        ('fenetre', fen),
        ('saut2', s2),
        ('saut3', s3),
        ('telephone', tel),
        ('recule', rec),
        ('danse', D5),
        ('revient', r1),
        ('prend', prend),
        ('saut4', s4),
        ('saut5', s5),
        ('sprint', spr),
    ],
    4,
)
pieds(tout, sol, vit=0.5)
tout.H = filtre(tout.H, 0.6)
zt = tout.P[:, ix['head'], 2]
baisse = filtre(np.exp(-(((zt - 5.95) / 0.42) ** 2)), 3)
ct = cadre(tout, 3)
penche(tout, 'spine', tangage=9 * baisse, cap=ct)
penche(tout, 'neck', tangage=13 * baisse, cap=ct)
penche(tout, 'head', tangage=6 * baisse, cap=ct)
print({k: round(v, 2) for k, v in dep.items()}, 'total', round(tout.n / FPS, 2))
E = dict(dep)
E['porte'] = float(np.interp(-3.2, -0 + W.H[im(1.0) : im(4.0), 2], np.arange(im(1.0), im(4.0)) / FPS))
E['total'] = tout.n / FPS
E['temps_musique'] = B
json.dump(E, open(D + 'temps.json', 'w'))
P = tout.P
tete = P[:, ix['head']]
z = (P[:, 0, 2] > 5.78) & (P[:, 0, 2] < 6.12)
print('hauteur du crâne sous la fenêtre', round(float((tete[z, 1] + 0.47).max()), 2), '(ouverture 3.09)')


def murs(d, pr):
    for a, b in (
        ((-3.37, 0.658, 4.92), (-3.37, 0.658, 5.32)),
        ((-3.37, 0, 4.92), (-3.37, 0.658, 4.92)),
        ((-3.37, 0, 5.32), (-3.37, 0.658, 5.32)),
        ((-2.5, 0, 5.6), (-2.5, 1.284, 5.6)),
        ((-2.5, 1.284, 5.6), (-2.5, 1.284, 6.2)),
        ((-2.5, 1.284, 6.2), (-2.5, 1.134, 6.24)),
        ((-2.5, 1.134, 6.24), (-2.5, 1.134, 10)),
        ((-2.5, 3.09, 5.86), (-2.5, 3.09, 6.0)),
        ((-2.5, 3.09, 5.86), (-2.5, 3.4, 5.86)),
        ((-2.5, 3.09, 6.0), (-2.5, 3.4, 6.0)),
        ((-1.42, 1.284, 6.10), (-1.42, 1.47, 6.06)),
        ((-1.34, 1.284, 6.10), (-1.34, 1.47, 6.06)),
    ):
        d.line([pr(V(*a)), pr(V(*b))], fill=(210, 150, 90), width=2)


if len(sys.argv) < 4 or sys.argv[3] != 'vite':

    def planche(a, b, f, n=18, vues=(90, 0)):
        dessine(
            tout.extrait(im(a), min(tout.n, im(b) + 1)),
            D + f,
            np.linspace(0, min(tout.n, im(b) + 1) - im(a) - 1, n),
            vues,
            w=110,
            h=330,
            ech=88,
            decor=murs,
        )

    planche(dep['saut1'] - 0.1, dep['saut3'] + 0.9, 'p1.png')
    planche(dep['telephone'], dep['danse'], 'p2.png')
    planche(dep['danse'], dep['danse'] + 9.8, 'p3.png', 22, (180,))
    planche(dep['danse'] + 9.4, dep['sprint'] + 0.6, 'p4.png', 20)
    planche(dep['sprint'], dep['sprint'] + 1.0, 'p5.png', 16, (90, 0))
    from PIL import Image

    for k, L in (('etape_a', ('p1', 'p2')), ('etape_b', ('p3', 'p4', 'p5'))):
        L = [Image.open(D + f'{n}.png') for n in L]
        I = Image.new('RGB', (max(i.width for i in L), sum(i.height for i in L)), 'white')
        y = 0
        for i in L:
            I.paste(i, (0, y))
            y += i.height
        I.save(D + k + '.png')
ecrit(GLB, dict(Tiktok=tout), OUT)
