"""Mme Roux : personnage inventé (aucune personne réelle). roux_modele.py <sortie.glb> [aperçu]"""

from personnage import *
from chemins import travail
from scipy.interpolate import LinearNDInterpolator

D = {
    'head/head-oval': 0.35,
    'nose/nose-point-up': 0.25,
    'nose/nose-scale-horiz-decr': 0.45,
    'nose/nose-scale-depth-incr': 0.25,
    'mouth/mouth-upperlip-volume-decr': 0.35,
    'mouth/mouth-scale-horiz-incr': 0.25,
    'chin/chin-prominent-incr': 0.3,
    'neck/neck-double-incr': 0.35,
    'mouth/mouth-laugh-lines-in': 0.5,
    'head/head-age-incr': 0.7,
    'cheek/l-cheek-bones-incr': 0.45,
    'cheek/r-cheek-bones-incr': 0.45,
    'eyes/l-eye-bag-incr': 0.45,
    'eyes/r-eye-bag-incr': 0.45,
    'eyes/l-eye-scale-incr': 0.35,
    'eyes/r-eye-scale-incr': 0.35,
    'forehead/forehead-temple-decr': 0.2,
}
V = corps(genre=0, age=0.74, poids=0.60, muscle=0.42, taille=0.5, details=D)
p = Perso(V, 1.80)
d = donnees()
UV = d['UV']
E = p.expression
E('A', cibles={'mouth-open': 0.85, 'mouth-parling': 0.2})
E('E', cibles={'mouth-open': 0.35, 'mouth-retraction': 0.7, 'mouth-upward-retraction': 0.35})
E('O', cibles={'mouth-open': 0.45, 'mouth-protusion': 0.7, 'mouth-pursing': 0.45})
E('M', cibles={'mouth-compression': 0.75, 'mouth-depression': 0.35})
E('Cligne', cibles={'eye-left-closure': 1.0, 'eye-right-closure': 1.0})
E(
    'Leve',
    cibles={'eyebrows-left-up': 1.1, 'eyebrows-right-up': 1.1, 'eye-left-opened-up': 0.9, 'eye-right-opened-up': 0.9},
)
E(
    'Fronce',
    cibles={
        'eyebrows-left-down': 1.1,
        'eyebrows-right-down': 1.1,
        'nose-compression': 0.4,
        'eye-left-slit': 0.35,
        'eye-right-slit': 0.35,
    },
)
E(
    'Joues',
    cibles={
        'mouth-compression': 0.6,
        'cheek/l-cheek-volume-incr': 1.0,
        'cheek/r-cheek-volume-incr': 1.0,
        'cheek/l-cheek-inner-incr': 1.0,
        'cheek/r-cheek-inner-incr': 1.0,
        'mouth-protusion': 0.35,
    },
)
# ---- peau : entre deux âges, rouge à lèvres et un peu de fard, seulement le visage, le cou et les mains
peau = charge('skin_middleage_caucasian_female.jpg') * 0.45 + charge('skin_old_caucasian_female.jpg') * 0.55
N = peau.shape[0]


def masque(poids, flou):
    im = Image.new('L', (N, N), 0)
    q = ImageDraw.Draw(im)
    for f, u in zip(d['F'], d['FU']):
        w = poids[f].mean() if f.max() < 13380 else 0
        if w > 0.02:
            q.polygon([(UV[i][0] * N, (1 - UV[i][1]) * N) for i in u], fill=int(255 * min(1, w)))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(flou))).astype(np.float32)[..., None] / 255


def zone(cibles, seuil, filtre=lambda v: True):
    w = np.zeros(len(V))
    for c in cibles:
        i, v = cible(c)
        a = np.linalg.norm(v, axis=1)
        w[i] = np.maximum(w[i], a)
    w /= w[:13380].max()
    return np.array([min(1, max(0, (x - seuil) / (0.3 * (1 - seuil)))) if filtre(V[i]) else 0 for i, x in enumerate(w)])


hl = [q for q in cible('mouth/mouth-upperlip-volume-incr')[0] if q < 13380 and V[q][2] > 1.1]
bl = [q for q in cible('mouth/mouth-lowerlip-volume-incr')[0] if q < 13380 and V[q][2] > 1.1]
Y0 = float((V[bl][:, 1].max() + V[hl][:, 1].min()) / 2)
levres = masque(
    zone(['mouth/mouth-upperlip-volume-incr', 'mouth/mouth-lowerlip-volume-incr'], 0.22, lambda v: v[2] > 1), 2.2
)
peau[..., :3] = peau[..., :3] * (1 - levres * 0.85) + peau[..., :3] * np.array([0.86, 0.36, 0.38]) * levres * 0.85
joue = np.exp(-(((np.abs(V[:, 0]) - 0.42) / 0.17) ** 2 + ((V[:, 1] - Y0 - 0.36) / 0.15) ** 2)) * (V[:, 2] > 0.8)
fard = masque(joue, 14)
peau[..., :3] *= 1 - fard * np.array([0.02, 0.13, 0.12])
col = lambda f, t=None, w=None: charge(f, t, w)
H = p.habit
H('outfit_female_elegantsuit01', 'Opaque', col('outfit_female_elegantsuit01.jpg'), nom='Habits', dens=0.62)
sP, so = ajuste('proxies/shoes_shoes03.pack', V)
sF = so['F']
e = [(f[i], f[(i + 1) % len(f)]) for f in sF for i in range(len(f))]
_, sl = connected_components(
    coo_matrix((np.ones(len(e)), ([a for a, b in e], [b for a, b in e])), (len(sP), len(sP))), False
)
haut = {c: sP[sl == c][:, 1].max() for c in set(sl)}
top = max(haut.values())
chaussette = {c for c in haut if haut[c] > top - 0.4}
ouverture = max(h for c, h in haut.items() if c not in chaussette)
quel = {tuple(sP[i].round(5)): sl[i] for i in range(len(sP))}
H(
    'shoes_shoes03',
    'Opaque',
    col('outfit_shoes03.jpg', (0.75, 0.42, 0.38), 512),
    nom='Chaussures',
    dens=0.3,
    reduit=0.42,
    cache=False,
    faces=lambda P, U: quel[tuple(P[0].round(5))] not in chaussette,
)
p.garde[[v for v in so['cache'] if V[v][1] < ouverture - 0.28]] = False
print('chaussure', round(ouverture, 2), 'chaussette', round(top, 2))
H(
    'hair_rehmanpolanski_hair_bun_brown',
    'Cheveux',
    col('hair_rehmanpolanski_hair_bun_brown.png', (1.05, 0.56, 0.40)),
    nom='Chignon',
    dens=0.5,
    reduit=0.85,
)
ya = charge('eyes_green.png')[..., 3]
H(
    'eyes_high-poly',
    'Opaque',
    col('eyes_brownlight.png', (1.1, 1.1, 1.1), 512),
    nom='Yeux',
    dens=0.4,
    faces=lambda P, U: max(
        ya[min(ya.shape[0] - 1, int((1 - v) * ya.shape[0])), min(ya.shape[1] - 1, int(u * ya.shape[1]))] for u, v in U
    )
    > 0.15,
)
H(
    'eyebrows_eyebrow002',
    'Poils',
    col('eyebrows_eyebrow002.png', None, 512) * np.array([0, 0, 0, 1], np.float32)
    + np.array([0.30, 0.13, 0.08, 0], np.float32),
    nom='Sourcils',
    morphs=True,
    dens=0.45,
)
H(
    'eyelashes_eyelashes01',
    'Poils',
    col('eyelashes_eyelashes01.png', None, 512) * np.array([0, 0, 0, 1], np.float32)
    + np.array([0.05, 0.03, 0.03, 0], np.float32),
    nom='Cils',
    morphs=True,
    dens=0.35,
)
yd = ajuste('proxies/teeth_teeth_base.pack', V)[0]
za = yd[:, 2].max()


def devant(P, U):
    n = np.cross(P[1] - P[0], P[2] - P[0])
    n /= np.linalg.norm(n) + 1e-9
    return P[:, 2].mean() > za - 0.42 and n[2] > -0.05


H(
    'teeth_teeth_base',
    'Opaque',
    col('teeth_teeth_base.png', (1.3, 1.24, 1.12), 1024),
    nom='Dents',
    morphs=True,
    dens=0.22,
    faces=devant,
)
H('tongue_tongue01', 'Opaque', col('tongue_tongue01.jpg', None, 256), nom='Langue', morphs=True, dens=0.4)
# le visage a le plus de détail ; l'arrière de la tête et l'intérieur de la bouche en ont peu
dehors = lambda U: U[:, 0].mean() > 0.64 and U[:, 1].mean() > 0.14
devt = lambda P, U: dehors(U) and 5.55 < P[:, 1].mean() < 7.45 and P[:, 2].mean() > 0.62
haut = lambda P: P[:, 1].mean() > 5.2
p.peau('Visage', 'Opaque', peau, devt, morphs=True, dens=1.9)
p.peau('Tete', 'Opaque', peau, lambda P, U: haut(P) and dehors(U) and not devt(P, U), morphs=True, dens=0.42)
p.peau('Bouche', 'Opaque', peau, lambda P, U: haut(P) and not dehors(U), morphs=True, dens=0.22)
p.peau('Mains', 'Opaque', peau, lambda P, U: 0.4 < P[:, 1].mean() <= 5.2, dens=0.7, reduit=0.8)
p.peau('Jambes', 'Opaque', None, lambda P, U: P[:, 1].mean() <= 0.4, couleur=(0.075, 0.06, 0.07))
# ---- lunettes : deux verres un peu relevés vers l'extérieur, un pont, deux branches posées sur les oreilles
oe, _ = ajuste('proxies/eyes_high-poly.pack', V)
og = oe[oe[:, 0] > 0]
cx, cy = (og[:, 0].min() + og[:, 0].max()) / 2 + 0.01, (og[:, 1].min() + og[:, 1].max()) / 2 - 0.03
T = V[:13380]
zf = T[(abs(T[:, 0]) < 0.1) & (abs(T[:, 1] - cy - 0.05) < 0.1)][:, 2].max()
lx, ly = 0.225, 0.15
zoeil = lambda x: zf - 0.03 - 0.17 * (abs(x) / 0.62) ** 2.2


def cercle(s, n=26):
    return [
        (
            s * (cx + lx * np.sign(np.cos(a)) * abs(np.cos(a)) ** 0.75),
            cy
            + ly * np.sign(np.sin(a)) * abs(np.sin(a)) ** 0.8
            + 0.05 * np.cos(a) * (np.sin(a) > -0.2) * abs(np.cos(a)),
            zoeil(cx + lx * np.cos(a)),
        )
        for a in np.linspace(0, 2 * np.pi, n, endpoint=False)
    ]


or_ = T[(T[:, 0] > 0.735) & (T[:, 1] > cy - 0.72) & (T[:, 1] < cy + 0.22) & (T[:, 2] > 0.15) & (T[:, 2] < 0.80)]
xo, yo, zo = or_[:, 0].max(), or_[:, 1].max(), or_[:, 2].max()
print('oreille', or_.min(0).round(2), or_.max(0).round(2), 'œil', cx.round(2), cy.round(2), 'bouche', round(Y0, 2))
L = [tube(cercle(s), 0.0155, 6, True) for s in (1, -1)] + [
    tube(
        [(x, cy + 0.055 + 0.025 * np.cos(x * 12), zoeil(x) + 0.02) for x in np.linspace(-(cx - lx), (cx - lx), 7)],
        0.0155,
        6,
    )
]
xb = T[(abs(T[:, 1] - cy - 0.22) < 0.06) & (abs(T[:, 2] - 0.55) < 0.12)][:, 0].max()
xt = max(T[(abs(T[:, 1] - cy - 0.05) < 0.06) & (abs(T[:, 2] - z) < 0.06)][:, 0].max() for z in (zo + 0.1, zo + 0.25))
for s in (1, -1):
    L.append(
        tube(
            [
                (s * (cx + lx), cy + 0.06, zoeil(cx + lx)),
                (s * (cx + lx + 0.04), cy + 0.065, zoeil(cx + lx) - 0.07),
                (s * (xt + 0.025), cy + 0.07, zo + 0.20),
                (s * (xb + 0.025), cy + 0.115, zo - 0.04),
                (s * (xb + 0.03), cy + 0.09, zo - 0.24),
                (s * (xb + 0.02), cy - 0.03, zo - 0.34),
            ],
            0.0125,
            6,
        )
    )
p.rigide('Lunettes', 'Opaque', *assemble(L), couleur=(0.20, 0.045, 0.055))
lb = or_[np.argmin(or_[:, 1] - 0.3 * or_[:, 0])]
p.rigide(
    'Boucles',
    'Opaque',
    *assemble([boule(np.array([s * (lb[0] + 0.015), lb[1] - 0.02, lb[2]]), 0.034) for s in (1, -1)]),
    couleur=(0.80, 0.60, 0.24),
)
# ---- ruban de scotch, plaqué sur la bouche fermée
Vm = V + p.expr['M'] + p.expr['Joues']
idx = np.unique(
    [
        q
        for q in d['F']
        if Vm[q][:, 1].mean() > Y0 - 0.55 and Vm[q][:, 1].mean() < Y0 + 0.5 and Vm[q][:, 2].mean() > 0.55
    ]
)
zi = LinearNDInterpolator(Vm[idx][:, :2], Vm[idx][:, 2])
from scipy.ndimage import maximum_filter, gaussian_filter

gx = np.linspace(-0.7, 0.7, 141)
gy = np.linspace(Y0 - 0.4, Y0 + 0.4, 81)
GZ = zi(*np.meshgrid(gx, gy))
GZ = np.where(np.isnan(GZ), np.nanmin(GZ), GZ)
GZ = gaussian_filter(maximum_filter(GZ, 9), 3)


def bande(u, v):
    x = (u - 0.5) * 0.92
    y = Y0 + (v - 0.5) * 0.34 + 0.010 * np.sin(u * 23) + 0.03 * (u - 0.5)
    return (
        x,
        y,
        GZ[int(round((y - gy[0]) / 0.01)), int(round((x - gx[0]) / 0.01))] + 0.018 + 0.005 * np.sin(u * 41 + v * 9),
    )


P, F = grille(20, 7, bande)
ruban = np.ones((64, 160, 4), np.float32)
g = np.random.default_rng(3)
yy, xx = np.mgrid[0:64, 0:160]
ruban[..., :3] = np.array([0.60, 0.61, 0.63]) * (
    1
    + 0.05 * np.sin(xx * 1.6)[..., None] * np.sin(yy * 1.6)[..., None]
    + 0.10 * np.exp(-(((yy - 22 - 6 * np.sin(xx / 19)) / 2.2) ** 2))[..., None]
    - 0.10 * np.exp(-(((yy - 40 - 5 * np.sin(xx / 13 + 1)) / 1.8) ** 2))[..., None]
    + g.normal(0, 0.015, (64, 160))[..., None]
)
u = [[(i % 21) / 20, (i // 21) / 7] for i in range(21 * 8)]
p.rigide('Bande', 'Ruban', P, F, U=F, UV=u, image=ruban, dens=1.6)
p.atlas(1024)
O = travail('roux').rstrip('/')
p.construit(
    O,
    'roux',
    {
        'Opaque': dict(rug=0.6),
        'Cheveux': dict(rug=0.5, alpha=True),
        'Poils': dict(rug=0.8, alpha=True),
        'Ruban': dict(rug=0.35),
    },
)
print(
    'échelle',
    round(p.echelle_atlas, 3),
    'vide',
    round(p.libre, 2),
    {o.name: sum(len(x.vertices) - 2 for x in o.data.polygons) for o in p.objs},
)
bpy.ops.wm.save_as_mainfile(filepath=O + '/roux.blend')
p.exporte(sys.argv[1])
print('glb', os.path.getsize(sys.argv[1]) // 1024, 'Ko')
if len(sys.argv) > 2:
    r = bpy.data.objects['Ruban']
    r.hide_render = True
    sc = bpy.context.scene
    T = [
        {},
        {'A': 1},
        {'E': 1, 'Leve': 0.6},
        {'O': 1, 'Leve': 1},
        {'Fronce': 1, 'M': 1},
        {'Cligne': 1},
        {'M': 1, 'Joues': 1, 'Leve': 1},
    ]
    hy = (cy - p.sol) * p.k
    ap = sys.argv[2]

    def fixe(K):
        for o in p.objs:
            if o.data.shape_keys:
                for sk in o.data.shape_keys.key_blocks[1:]:
                    sk.value = K.get(sk.name, 0)

    studio(420, 460, (0, 0, hy - 0.03), 3, hy, 0.36, ap + '_0.png', 16, az=20)
    for i, K in enumerate(T[1:], 1):
        fixe(K)
        r.hide_render = i != 6
        sc.render.filepath = f'{ap}_{i}.png'
        bpy.ops.render.render(write_still=True)
    fixe({})
    r.hide_render = True
    c = sc.camera
    c.data.ortho_scale = 1.95
    c.location = (1.2, -3.4, 1.1)
    c.rotation_euler = (Vector((0, 0, 0.92)) - c.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_y = 920
    sc.render.filepath = ap + '_7.png'
    bpy.ops.render.render(write_still=True)
