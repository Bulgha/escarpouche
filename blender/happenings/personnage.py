"""Personnage complet à partir des données MakeHuman (CC0) : corps, habits, squelette, expressions,
une seule texture regroupée → objets Blender, puis .glb"""

from makehuman_blender import *
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

OS = [b['name'] for b in donnees()['meta']['bones']]


def vers(nom):
    """os d'origine → os du jeu [(nom, part)]"""
    c = '_' + nom[-1] if nom.endswith(('.L', '.R')) else ''
    n = nom[:-2] if c else nom
    if n in ('root', 'spine05', 'spine04', 'pelvis'):
        return [('hips', 1)]
    if n == 'spine03':
        return [('spine', 1)]
    if n in ('spine02', 'spine01', 'breast'):
        return [('chest', 1)]
    if n.startswith('neck'):
        return [('neck', 1)]
    if n == 'clavicle':
        return [('shoulder' + c, 1)]
    if n == 'shoulder01':
        return [('shoulder' + c, 0.45), ('upper_arm' + c, 0.55)]
    if n.startswith('upperarm'):
        return [('upper_arm' + c, 1)]
    if n.startswith('lowerarm'):
        return [('forearm' + c, 1)]
    if n == 'wrist' or n.startswith('metacarpal'):
        return [('hand' + c, 1)]
    if n.startswith('finger'):
        a, b = n[6:].split('-')
        return [(f'doigt{a}_{b}{c}', 1)]
    if n.startswith('upperleg'):
        return [('thigh' + c, 1)]
    if n.startswith('lowerleg'):
        return [('shin' + c, 1)]
    if n == 'foot' or n.startswith('toe'):
        return [('foot' + c, 1)]
    return [('head', 1)]


def poids_jeu(doigts, epaules):
    M = poids()
    W = {}
    for i, n in enumerate(OS):
        for m, k in vers(n):
            if not doigts and m.startswith('doigt'):
                m = 'hand' + m[-2:]
            if not epaules and m.startswith('shoulder'):
                m = 'chest'
            W[m] = W.get(m, 0) + M[:, i] * k
    return W


def segments(V, doigts, epaules):
    """(nom, parent, tête, bout) des os du jeu, en décimètres"""
    j = lambda n, b='head': joint(f'{n}____{b}', V)
    S = [
        ('hips', None, j('spine05'), j('spine03')),
        ('spine', 'hips', j('spine03'), j('spine02')),
        ('chest', 'spine', j('spine02'), j('neck01')),
        ('neck', 'chest', j('neck01'), j('head')),
        ('head', 'neck', j('head'), j('head', 'tail')),
    ]
    for c in 'LR':
        d = '.' + c
        e = '_' + c
        p = 'chest'
        if epaules:
            S.append(('shoulder' + e, 'chest', j('clavicle' + d), j('shoulder01' + d, 'tail')))
            p = 'shoulder' + e
        S += [
            ('upper_arm' + e, p, j('upperarm01' + d), j('lowerarm01' + d)),
            ('forearm' + e, 'upper_arm' + e, j('lowerarm01' + d), j('wrist' + d)),
            (
                'hand' + e,
                'forearm' + e,
                j('wrist' + d),
                (j('metacarpal2' + d, 'tail') + j('metacarpal1' + d, 'tail')) / 2,
            ),
        ]
        if doigts:
            for a in range(1, 6):
                for b in range(1, 4):
                    S.append(
                        (
                            f'doigt{a}_{b}{e}',
                            'hand' + e if b == 1 else f'doigt{a}_{b-1}{e}',
                            j(f'finger{a}-{b}{d}'),
                            j(f'finger{a}-{b}{d}', 'tail'),
                        )
                    )
        S += [
            ('thigh' + e, 'hips', j('upperleg01' + d), j('lowerleg01' + d)),
            ('shin' + e, 'thigh' + e, j('lowerleg01' + d), j('foot' + d)),
            ('foot' + e, 'shin' + e, j('foot' + d), j('foot' + d, 'tail')),
        ]
    return S


def charge(f, teinte=None, taille=None):
    im = Image.open(f if '/' in f else TX + f).convert('RGBA')
    if taille and im.width != taille:
        im = im.resize((taille, round(im.height * taille / im.width)), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255
    if teinte is not None:
        a = a.copy()
        a[..., :3] = np.clip(a[..., :3] * np.array(teinte, np.float32), 0, 1)
    return a


class Perso:
    def __init__(s, V, taille, doigts=True, epaules=True):
        vide()
        s.V = V
        s.taille = taille
        s.doigts = doigts
        s.epaules = epaules
        s.W = poids_jeu(doigts, epaules)
        s.garde = np.zeros(len(V), bool)
        s.garde[:13380] = True
        s.expr = {}
        s.pieces = []

    # ---- pièces : dict(nom,P,F,U,UV,image|couleur,W,morphs,groupe,dens,reduit)
    def piece(
        s, nom, groupe, P, F, U=None, UV=None, image=None, couleur=None, W=None, morphs=None, dens=1.0, reduit=1.0
    ):
        s.pieces.append(
            dict(
                nom=nom,
                groupe=groupe,
                P=np.asarray(P, float),
                F=F,
                U=U,
                UV=UV,
                image=image,
                couleur=couleur,
                W=W,
                morphs=morphs or {},
                dens=dens,
                reduit=reduit,
            )
        )
        return s.pieces[-1]

    def expression(s, nom, **k):
        D = np.zeros_like(s.V)
        for n, f in k.items() if not 'cibles' in k else k['cibles'].items():
            i, v = cible(n if n in donnees()['T'] else 'expression/units/caucasian/' + n)
            D[i] += v * f
        s.expr[nom] = D

    def habit(s, f, groupe, image=None, nom=None, morphs=False, faces=None, cache=True, **k):
        P, o = ajuste(f'proxies/{f}.pack', s.V)
        if cache:
            s.garde[o['cache']] = False
        W = {b: (w[o['R']] * o['W']).sum(1) for b, w in s.W.items()}
        t = sum(W.values())
        W = {b: w / np.maximum(t, 1e-6) for b, w in W.items()}
        F, U = o['F'], o['FU']
        if faces is not None:
            q = [i for i in range(len(F)) if faces(P[F[i]], np.array([o['UV'][j] for j in U[i]]))]
            F = [F[i] for i in q]
            U = [U[i] for i in q]
        M = {n: ajuste(f'proxies/{f}.pack', s.V + D)[0] - P for n, D in s.expr.items()} if morphs else {}
        return s.piece(
            nom or f,
            groupe,
            P,
            F,
            U,
            o['UV'],
            image if image is not None or 'couleur' in k else charge(o['meta']['material']['diffuse']),
            W=W,
            morphs=M,
            **k,
        )

    def peau(s, nom, groupe, image, faces, morphs=False, **k):
        d = donnees()
        q = [
            i
            for i, f in enumerate(d['F'].tolist())
            if all(s.garde[v] for v in f) and faces(s.V[f], d['UV'][d['FU'][i]])
        ]
        return s.piece(
            nom,
            groupe,
            s.V,
            [d['F'][i].tolist() for i in q],
            [d['FU'][i].tolist() for i in q],
            d['UV'],
            image,
            W=s.W,
            morphs=s.expr if morphs else {},
            **k,
        )

    def rigide(s, nom, groupe, P, F, os='head', **k):
        return s.piece(nom, groupe, P, F, W={os: np.ones(len(P))}, **k)

    # ---- texture regroupée
    def atlas(s, N=1024, marge=3):
        R = []  # rectangles : [pièce, bornes source en pixels, faces]
        for p in s.pieces:
            if p['image'] is None:
                R.append(dict(p=p, src=None, w=10, h=10, f=None))
                continue
            H, L = p['image'].shape[:2]
            a = [u for f in p['U'] for u in f]
            b = [u for f in p['U'] for u in f[1:] + f[:1]]
            n = len(p['UV'])
            _, l = connected_components(coo_matrix((np.ones(len(a)), (a, b)), (n, n)), False)
            I = {}
            for i, f in enumerate(p['U']):
                I.setdefault(l[f[0]], []).append(i)
            boites = []
            for fs in I.values():
                u = np.array([p['UV'][j] for i in fs for j in p['U'][i]])
                x0, x1 = u[:, 0].min() * L, u[:, 0].max() * L
                y0, y1 = (1 - u[:, 1].max()) * H, (1 - u[:, 1].min()) * H
                boites.append([x0, y0, x1, y1, fs])
            boites.sort(key=lambda t: -(t[2] - t[0]) * (t[3] - t[1]))
            gard = []
            for q in boites:  # une île contenue dans une autre partage son rectangle
                for g in gard:
                    if q[0] >= g[0] - 2 and q[1] >= g[1] - 2 and q[2] <= g[2] + 2 and q[3] <= g[3] + 2:
                        g[4] = g[4] + q[4]
                        break
                else:
                    gard.append(q)
            for x0, y0, x1, y1, fs in gard:
                x0 = max(0, x0 - 2)
                y0 = max(0, y0 - 2)
                x1 = min(L, x1 + 2)
                y1 = min(H, y1 + 2)
                R.append(dict(p=p, src=(x0, y0, x1, y1), w=(x1 - x0) * p['dens'], h=(y1 - y0) * p['dens'], f=fs))

        def range_(k):
            T = [
                (
                    max(4, int(np.ceil(r['w'] * k)) if r['src'] else 10),
                    max(4, int(np.ceil(r['h'] * k)) if r['src'] else 10),
                )
                for r in R
            ]
            o = sorted(range(len(R)), key=lambda i: -T[i][1])
            ciel = [(0, 0, N)]
            pos = [None] * len(R)  # algorithme de l'horizon
            for i in o:
                w, h = T[i][0] + 2 * marge, T[i][1] + 2 * marge
                mieux = None
                for a in range(len(ciel)):
                    x = ciel[a][0]
                    if x + w > N:
                        break
                    y = 0
                    b = a
                    r = w
                    while r > 0:
                        y = max(y, ciel[b][1])
                        r -= ciel[b][2]
                        b += 1
                    if y + h <= N and (mieux is None or (y + h, x) < mieux[:2]):
                        mieux = (y + h, x, y)
                if mieux is None:
                    return None
                _, x, y = mieux
                pos[i] = (x + marge, y + marge)
                neuf = []
                for cx, cy, cw in ciel:
                    if cx + cw <= x or cx >= x + w:
                        neuf.append((cx, cy, cw))
                        continue
                    if cx < x:
                        neuf.append((cx, cy, x - cx))
                    if cx + cw > x + w:
                        neuf.append((x + w, cy, cx + cw - x - w))
                neuf.append((x, y + h, w))
                neuf.sort()
                ciel = []
                for c in neuf:
                    if ciel and ciel[-1][1] == c[1] and ciel[-1][0] + ciel[-1][2] == c[0]:
                        ciel[-1] = (ciel[-1][0], c[1], ciel[-1][2] + c[2])
                    else:
                        ciel.append(c)
            return T, pos

        a, b = 0.02, 4.0
        for _ in range(22):
            m = (a + b) / 2
            a, b = (m, b) if range_(m) else (a, m)
        T, pos = range_(a)
        s.echelle_atlas = a
        A = np.zeros((N, N, 4), np.float32)
        pose = np.zeros((N, N), bool)
        for r, (w, h), (x, y) in zip(R, T, pos):
            p = r['p']
            g = marge
            if r['src'] is None:
                A[y - g : y + h + g, x - g : x + w + g] = (*p['couleur'], 1)
                pose[y - g : y + h + g, x - g : x + w + g] = True
                p['nuv'] = np.array([[(x + w / 2) / N, 1 - (y + h / 2) / N]])
                p['U'] = [[0] * len(f) for f in p['F']]
                continue
            x0, y0, x1, y1 = r['src']
            im = p['image']
            c = [
                Image.fromarray(im[..., k]).resize(
                    (w, h), Image.LANCZOS if w < x1 - x0 else Image.BICUBIC, box=(x0, y0, x1, y1)
                )
                for k in range(4)
            ]
            B = np.clip(np.stack([np.asarray(k) for k in c], -1), 0, 1)
            A[y - g : y + h + g, x - g : x + w + g] = np.pad(B, ((g, g), (g, g), (0, 0)), 'edge')
            pose[y - g : y + h + g, x - g : x + w + g] = True
            H, L = im.shape[:2]
            p.setdefault('neufs', {})
            for i in r['f']:
                p['neufs'][i] = [
                    (
                        (x + (p['UV'][j][0] * L - x0) * w / (x1 - x0)) / N,
                        1 - (y + ((1 - p['UV'][j][1]) * H - y0) * h / (y1 - y0)) / N,
                    )
                    for j in p['U'][i]
                ]
        s.A = A
        s.libre = 1 - pose.mean()
        return A

    # ---- objets Blender
    def construit(s, dossier, nom, matieres):
        im = Image.fromarray((s.A * 255).round().astype(np.uint8))
        f = f'{dossier}/{nom}_atlas.png'
        im.save(f)
        fo = f'{dossier}/{nom}_atlas_rgb.png'
        im.convert('RGB').save(fo)
        k = s.taille * 10 / (s.hauteur())
        s.k = 0.1 * k
        s.sol = min(p['P'][[v for q in p['F'] for v in q]][:, 1].min() for p in s.pieces)
        G = {}
        M = {
            g: matiere(g, f if o.get('alpha') else fo, rug=o.get('rug', 0.6), alpha=o.get('alpha', False))
            for g, o in matieres.items()
        }
        for p in s.pieces:
            us = sorted({v for q in p['F'] for v in q})
            ix = {v: i for i, v in enumerate(us)}
            Q = s.b3(p['P'][us])
            me = bpy.data.meshes.new(p['nom'])
            me.from_pydata(Q.tolist(), [], [[ix[v] for v in q] for q in p['F']])
            me.update()
            l = me.uv_layers.new(name='UVMap')
            uv = (
                [t for i in range(len(p['F'])) for t in p['neufs'][i]]
                if 'neufs' in p
                else [p['nuv'][0] for q in p['F'] for _ in q]
            )
            l.data.foreach_set('uv', np.array(uv, np.float32).ravel())
            me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
            me.materials.append(M[p['groupe']])
            o = bpy.data.objects.new(p['nom'], me)
            bpy.context.scene.collection.objects.link(o)
            for b, w in p['W'].items():
                w = np.asarray(w)[us]
                z = np.where(w > 0.004)[0]
                if len(z):
                    g = o.vertex_groups.new(name=b)
                    for i in z:
                        g.add([int(i)], float(w[i]), 'REPLACE')
            if p['morphs']:
                o.shape_key_add(name='Basis', from_mix=False)
                for n, D in p['morphs'].items():
                    sk = o.shape_key_add(name=n, from_mix=False)
                    D = np.asarray(D)[us]
                    sk.data.foreach_set('co', (Q + np.stack([D[:, 0], -D[:, 2], D[:, 1]], 1) * s.k).ravel())
                    sk.value = 0
            if p['reduit'] < 1:
                m = o.modifiers.new('d', 'DECIMATE')
                m.ratio = p['reduit']
                bpy.context.view_layer.objects.active = o
                bpy.ops.object.select_all(action='DESELECT')
                o.select_set(True)
                bpy.ops.object.modifier_apply(modifier='d')
            G.setdefault((p['groupe'], bool(p['morphs'])), []).append(o)
        s.objs = []
        for (g, mo), L in G.items():
            bpy.ops.object.select_all(action='DESELECT')
            [o.select_set(True) for o in L]
            bpy.context.view_layer.objects.active = L[0]
            if len(L) > 1:
                bpy.ops.object.join()
            L[0].name = g + ('_visage' if mo else '')
            L[0].data.name = L[0].name
            s.objs.append(L[0])
        s.squelette()
        return s.objs

    def hauteur(s):
        y = np.concatenate([p['P'][[v for q in p['F'] for v in q]][:, 1] for p in s.pieces])
        return np.ptp(y)

    def b3(s, P):
        P = np.atleast_2d(P)
        return np.stack([P[:, 0], -P[:, 2], P[:, 1] - s.sol], 1) * s.k

    def squelette(s):
        ad = bpy.data.armatures.new('Squelette')
        rig = bpy.data.objects.new('Squelette', ad)
        bpy.context.scene.collection.objects.link(rig)
        bpy.context.view_layer.objects.active = rig
        bpy.ops.object.mode_set(mode='EDIT')
        E = ad.edit_bones
        for n, p, a, b in segments(s.V, s.doigts, s.epaules):
            e = E.new(n)
            e.head = Vector(s.b3(a)[0])
            e.tail = Vector(s.b3(b)[0])
            e.roll = 0
            if p:
                e.parent = E[p]
        if s.doigts:  # mains : doigts vers +y, dos de la main vers +z
            for c, sg in (('L', 1), ('R', -1)):
                h = E['hand_' + c]
                i = E['doigt2_1_' + c].head
                q = E['doigt5_1_' + c].head
                y = (h.tail - h.head).normalized()
                x = i - q
                x = (x - x.dot(y) * y).normalized() * sg
                h.align_roll(x.cross(y))
                for a in range(1, 6):
                    for b in range(1, 4):
                        E[f'doigt{a}_{b}_{c}'].align_roll(x.cross(y))
        bpy.ops.object.mode_set(mode='OBJECT')
        s.rig = rig
        for o in s.objs:
            o.parent = rig
            m = o.modifiers.new('Squelette', 'ARMATURE')
            m.object = rig

    def exporte(s, f):
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.export_scene.gltf(
            filepath=f,
            export_format='GLB',
            use_selection=True,
            export_apply=False,
            export_animations=False,
            export_morph=True,
            export_morph_normal=False,
            export_skins=True,
            export_yup=True,
            export_image_format='AUTO',
            export_def_bones=False,
        )


def grille(nu, nv, f):
    return np.array([f(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]), [
        [j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i]
        for j in range(nv)
        for i in range(nu)
    ]


def tube(pts, r, n=8, ferme=False, plat=1.0):
    """tube le long d'une ligne (décimètres)"""
    pts = np.array(pts, float)
    m = len(pts)
    P = []
    F = []
    haut = np.array([0, 1.0, 0])
    for i in range(m):
        t = pts[(i + 1) % m if ferme else min(i + 1, m - 1)] - pts[(i - 1) % m if ferme else max(i - 1, 0)]
        t /= np.linalg.norm(t)
        u = np.cross(t, [0, 0, 1.0]) if abs(t[2]) < 0.9 else np.cross(t, haut)
        u /= np.linalg.norm(u)
        v = np.cross(t, u)
        for k in range(n):
            a = 2 * np.pi * k / n
            P.append(pts[i] + r * (np.cos(a) * u + plat * np.sin(a) * v))
    for i in range(m if ferme else m - 1):
        for k in range(n):
            F.append([i * n + k, ((i + 1) % m) * n + k, ((i + 1) % m) * n + (k + 1) % n, i * n + (k + 1) % n])
    if not ferme:
        F += [list(range(n)), [(m - 1) * n + k for k in range(n)][::-1]]
    return np.array(P), F


def boule(c, r, n=8, m=6, et=(1, 1, 1)):
    P = [
        c + r * np.array(et) * np.array([np.sin(b) * np.cos(a), np.cos(b), np.sin(b) * np.sin(a)])
        for b in np.linspace(0.02, np.pi - 0.02, m)
        for a in np.linspace(0, 2 * np.pi, n, endpoint=False)
    ]
    return np.array(P), [
        [j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i]
        for j in range(m - 1)
        for i in range(n)
    ]


def assemble(L):
    P = []
    F = []
    n = 0
    for p, f in L:
        P.append(p)
        F += [[i + n for i in q] for q in f]
        n += len(p)
    return np.concatenate(P), F
