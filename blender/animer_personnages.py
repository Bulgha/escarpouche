# Rigging + animations des personnages d'Escarpouche, automatiquement dans Blender.
#
# Pour chaque modèle (statique, en T-pose) :
#   1. import du .glb, mise à la taille du jeu (1,85 m), pieds au sol ;
#   2. mesure de la silhouette (bras, jambes, tête) et création d'un squelette de 15 os ;
#   3. "skinning" : chaque sommet du maillage suit les os les plus proches ;
#   4. pose "arme en main" (bras vers l'avant) appliquée comme pose de repos ;
#   5. animations : Repos, Marche, Tir, Lancer ;
#   6. textures réduites à 1024 px au plus, puis export .glb dans public/models/.
#
# Utilisation (depuis le dossier du projet) :
#   blender -b --factory-startup --python blender/animer_personnages.py -- <entrée.glb> <sortie.glb> <journal.txt> [dossier_rendus]
# Les fichiers d'origine ne sont jamais modifiés : on lit l'entrée, on écrit la sortie.

import bpy, sys, os, math, traceback
import numpy as np
from mathutils import Vector, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST, LOG_PATH = argv[0], argv[1], argv[2]
RENDER_DIR = argv[3] if len(argv) > 3 else None

HEIGHT = 1.85   # taille du personnage dans le jeu (mètres)
FPS = 30
MAX_TEXTURE = 1024  # côté maximal des textures (en pixels) : économise la mémoire de la carte graphique
LOG = []


def log(*a):
    LOG.append(' '.join(str(x) for x in a))
    with open(LOG_PATH, 'w', encoding='utf-8') as f:
        f.write('\n'.join(LOG))


def Rx(d): return Quaternion((1, 0, 0), math.radians(d))
def Ry(d): return Quaternion((0, 1, 0), math.radians(d))
def Rz(d): return Quaternion((0, 0, 1), math.radians(d))


# ---------------------------------------------------------------- import
def import_model():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    scene = bpy.context.scene
    meshes = [o for o in scene.objects if o.type == 'MESH']
    for o in meshes:  # détache du nœud "world" en gardant la position
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in list(scene.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    body = max(meshes, key=lambda o: len(o.data.vertices))
    bpy.context.view_layer.objects.active = body
    if len(meshes) > 1:
        bpy.ops.object.join()  # ex. les lunettes de Hugues rejoignent le corps
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    body.name = 'Personnage'
    return body


def vertex_array(me):
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def normalize(body):
    """Taille 1,85 m, pieds à z = 0, centré en x / y."""
    me = body.data
    co = vertex_array(me)
    zmin, zmax = co[:, 2].min(), co[:, 2].max()
    s = HEIGHT / (zmax - zmin)
    mid = (co[:, 2] > zmin + 0.4 * (zmax - zmin)) & (co[:, 2] < zmin + 0.6 * (zmax - zmin))
    cx = (co[:, 0].min() + co[:, 0].max()) / 2
    cy = np.median(co[mid, 1])
    co = (co - np.array([cx, cy, zmin])) * s
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    log('échelle', round(s, 4))
    return co


def head_mask(me):
    """Sommets de la tête : matériau "Tete" (visage photo) et lunettes."""
    names = ('Tete', 'Monture', 'Branches', 'Verres')
    idx = {i for i, m in enumerate(me.materials) if m and m.name.split('.')[0] in names}
    mask = np.zeros(len(me.vertices), bool)
    for p in me.polygons:
        if p.material_index in idx:
            mask[list(p.vertices)] = True
    return mask


# ---------------------------------------------------------------- mesures
def measure(co, is_head):
    H = HEIGHT
    X, Y, Z = co[:, 0], co[:, 1], co[:, 2]
    ax = np.abs(X)
    body = ~is_head
    m = {}
    m['xtip'] = ax[body].max()                                  # bout des mains (T-pose)
    arm = body & (ax > 0.6 * m['xtip'])
    m['arm_z'] = float(np.median(Z[arm]))
    m['arm_y'] = float(np.median(Y[arm]))
    m['arm_r'] = float((np.percentile(Z[arm], 95) - np.percentile(Z[arm], 5)) / 2)
    band = body & (Z > m['arm_z'] - m['arm_r'] - 0.07 * H) & (Z < m['arm_z'] - m['arm_r'] - 0.015 * H)
    m['torso_half'] = float(np.percentile(ax[band], 97))
    m['shoulder_x'] = m['torso_half'] * 0.95
    m['torso_y'] = float(np.median(Y[band]))
    m['neck_z'] = float(np.percentile(Z[is_head], 1.5))
    m['head_y'] = float(np.median(Y[is_head]))
    # Entrejambe : première tranche (en partant du bas) où le maillage passe au centre
    m['crotch_z'] = 0.33 * H
    for k in range(6, 60):
        z0 = k * 0.01 * H
        if (body & (Z >= z0) & (Z < z0 + 0.02 * H) & (ax < 0.012 * H)).sum() >= 2:
            m['crotch_z'] = z0
            break
    legs = body & (Z > 0.08 * H) & (Z < m['crotch_z'] - 0.03 * H)
    m['leg_x'] = float(np.median(ax[legs]))
    m['leg_y'] = float(np.median(Y[legs]))
    feet = body & (Z < 0.05 * H)
    m['toe_y'] = float(np.percentile(Y[feet], 3))  # l'avant du personnage est -Y
    log('mesures', {k: round(v, 3) for k, v in m.items()})
    return m


# ---------------------------------------------------------------- squelette
def build_armature(m):
    H = HEIGHT
    arm_data = bpy.data.armatures.new('Squelette')
    rig = bpy.data.objects.new('Squelette', arm_data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    def bone(name, head, tail, parent=None, connect=False):
        b = eb.new(name)
        b.head, b.tail, b.roll = Vector(head), Vector(tail), 0
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    ty, hy = m['torso_y'], m['head_y']
    hip_z = m['crotch_z'] + 0.04 * H
    nz = m['neck_z']
    bone('hips', (0, ty, hip_z), (0, ty, hip_z + (nz - hip_z) * 0.3))
    bone('spine', (0, ty, hip_z + (nz - hip_z) * 0.3), (0, ty, hip_z + (nz - hip_z) * 0.65), 'hips', True)
    bone('chest', (0, ty, hip_z + (nz - hip_z) * 0.65), (0, ty, nz), 'spine', True)
    bone('neck', (0, ty, nz), (0, hy, nz + 0.05 * H), 'chest', True)
    bone('head', (0, hy, nz + 0.05 * H), (0, hy, H), 'neck', True)

    sx, xt, az, ay = m['shoulder_x'], m['xtip'], m['arm_z'], m['arm_y']
    wx = xt - 0.2 * (xt - sx)
    ex = sx + 0.5 * (wx - sx)
    ankle_z = 0.06 * H
    for side, s in (('L', 1), ('R', -1)):
        bone(f'upper_arm_{side}', (s * sx, ay, az), (s * ex, ay + 0.005, az), 'chest')
        bone(f'forearm_{side}', (s * ex, ay + 0.005, az), (s * wx, ay, az), f'upper_arm_{side}', True)
        bone(f'hand_{side}', (s * wx, ay, az), (s * xt, ay, az), f'forearm_{side}', True)
        lx, ly = m['leg_x'], m['leg_y']
        bone(f'thigh_{side}', (s * lx, ly, hip_z), (s * lx, ly - 0.01 * H, (hip_z + ankle_z) / 2), 'hips')
        bone(f'shin_{side}', (s * lx, ly - 0.01 * H, (hip_z + ankle_z) / 2), (s * lx, ly + 0.01 * H, ankle_z), f'thigh_{side}', True)
        bone(f'foot_{side}', (s * lx, ly + 0.01 * H, ankle_z), (s * lx, m['toe_y'] + 0.02 * H, 0.015 * H), f'shin_{side}', True)

    segs = {b.name: (np.array(b.head[:]), np.array(b.tail[:])) for b in eb}
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig, segs


# ---------------------------------------------------------------- skinning
def seg_dist(P, a, b):
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)


def skin(body, rig, segs, co, is_head, m):
    H = HEIGHT
    X, Z = co[:, 0], co[:, 2]
    body_v = ~is_head
    hip_z = m['crotch_z'] + 0.04 * H
    names = list(segs)
    allowed = {}
    for n in names:
        if n in ('head',):
            a = is_head | (Z > m['neck_z'] + 0.02 * H)
        elif n == 'neck':
            a = is_head | (Z > m['arm_z'])
        elif n == 'chest':
            a = body_v & (Z > hip_z)
        elif n == 'spine':
            a = body_v & (Z > m['crotch_z'])
        elif n == 'hips':
            a = body_v & (Z < m['neck_z'] - 0.08 * H)
        else:
            s = 1 if n.endswith('_L') else -1
            if n.startswith(('upper_arm', 'forearm', 'hand')):
                a = body_v & (s * X > m['shoulder_x'] * 0.7) & (Z > m['arm_z'] - m['arm_r'] * 3)
            else:  # jambes
                a = body_v & (s * X > -0.015 * H) & (Z < hip_z + 0.03 * H)
        allowed[n] = a

    D = np.stack([seg_dist(co, *segs[n]) for n in names], axis=1)
    A = np.stack([allowed[n] for n in names], axis=1)
    W = np.where(A, 1.0 / (D + 0.004) ** 6, 0.0)
    orphan = W.sum(1) == 0
    W[orphan] = 1.0 / (D[orphan] + 0.004) ** 6
    # 3 os au maximum par sommet
    top = np.argsort(-W, axis=1)[:, 3:]
    np.put_along_axis(W, top, 0.0, axis=1)
    W /= W.sum(1, keepdims=True)

    groups = {n: body.vertex_groups.new(name=n) for n in names}
    for j, n in enumerate(names):
        idx = np.nonzero(W[:, j] > 0.01)[0]
        for i in idx:
            groups[n].add([int(i)], float(W[i, j]), 'REPLACE')
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig
    body.parent = rig
    log('skinning ok, sommets orphelins :', int(orphan.sum()))
    return mod


# ---------------------------------------------------------------- poses
def local(pb, W):
    """Rotation W exprimée dans les axes de la scène → rotation locale de l'os."""
    R = pb.bone.matrix_local.to_quaternion()
    return R.inverted() @ W @ R


def local_vec(pb, v):
    return pb.bone.matrix_local.to_3x3().inverted() @ Vector(v)


def reset_pose(rig):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)


def aim_pose(rig):
    """Bras vers l'avant, mains devant la poitrine : la pose « arme en main »."""
    P = rig.pose.bones
    # (rotation de l'avant-bras exprimée comme si le bras était encore en T : Ry = lever, Rz = vers l'avant)
    for side, s in (('L', 1), ('R', -1)):
        P[f'upper_arm_{side}'].rotation_quaternion = local(P[f'upper_arm_{side}'], Rx(20) @ Rz(-s * 94))
        P[f'forearm_{side}'].rotation_quaternion = local(P[f'forearm_{side}'], Ry(-s * 28) @ Rz(-s * 12))
    # bras gauche un peu plus bas : il soutient l'arme
    P['upper_arm_L'].rotation_quaternion = local(P['upper_arm_L'], Rx(26) @ Rz(-96))


def apply_pose_as_rest(body, rig, mod):
    vl = bpy.context.view_layer
    vl.update()
    bpy.ops.object.select_all(action='DESELECT')
    vl.objects.active = body
    body.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.select_all(action='DESELECT')
    vl.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.select_all(action='SELECT')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig
    reset_pose(rig)
    return mod


# ---------------------------------------------------------------- animations
def make_action(rig, name, n_frames, key, rot_bones, loc_bones=()):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    P = rig.pose.bones
    for f in range(n_frames + 1):
        reset_pose(rig)
        key(P, f, n_frames)
        for n in rot_bones:
            P[n].keyframe_insert('rotation_quaternion', frame=f, group=n)
        for n in loc_bones:
            P[n].keyframe_insert('location', frame=f, group=n)
    reset_pose(rig)
    log('animation', name, n_frames, 'images')
    return act


def walk_key(P, f, n):
    """Course : jambes qui alternent, genoux qui plient, bassin qui oscille."""
    H = HEIGHT
    ph = 2 * math.pi * f / n
    for side, off in (('L', 0), ('R', math.pi)):
        a = 34 * math.sin(ph + off)                      # cuisse : + = vers l'avant
        lift = max(0.0, math.cos(ph + off))             # jambe en l'air quand elle revient vers l'avant
        bend = 8 + 62 * lift ** 1.5
        P[f'thigh_{side}'].rotation_quaternion = local(P[f'thigh_{side}'], Rx(-a))
        P[f'shin_{side}'].rotation_quaternion = local(P[f'shin_{side}'], Rx(bend))
        P[f'foot_{side}'].rotation_quaternion = local(P[f'foot_{side}'], Rx(0.6 * (a - bend) + 10 * lift))
    bob = 0.018 * H * math.cos(2 * ph)                   # plus haut quand les jambes se croisent
    P['hips'].location = local_vec(P['hips'], (0, 0, bob - 0.01 * H))
    P['hips'].rotation_quaternion = local(P['hips'], Rz(9 * math.sin(ph)))
    P['spine'].rotation_quaternion = local(P['spine'], Rx(7) @ Rz(-12 * math.sin(ph)))
    P['neck'].rotation_quaternion = local(P['neck'], Rx(-6) @ Rz(3 * math.sin(ph)))


def idle_key(P, f, n):
    """Respiration légère."""
    ph = 2 * math.pi * f / n
    P['spine'].rotation_quaternion = local(P['spine'], Rx(1.5 * math.sin(ph)))
    P['neck'].rotation_quaternion = local(P['neck'], Rx(-1.5 * math.sin(ph)) @ Rz(2 * math.sin(ph / 2)))
    P['hips'].location = local_vec(P['hips'], (0, 0, 0.004 * HEIGHT * math.sin(ph)))


def env(f, points):
    """Courbe par morceaux (lissée) : points = [(image, valeur), ...]."""
    for (f0, v0), (f1, v1) in zip(points, points[1:]):
        if f0 <= f <= f1:
            t = (f - f0) / (f1 - f0) if f1 > f0 else 1
            t = t * t * (3 - 2 * t)
            return v0 + (v1 - v0) * t
    return points[-1][1]


def shoot_key(P, f, n):
    """Tir : les bras donnent un coup vers le haut (recul), le buste recule un peu."""
    k = env(f, [(0, 0), (2, 1), (n, 0)])
    P['chest'].rotation_quaternion = local(P['chest'], Rx(-7 * k))
    for side in ('L', 'R'):
        P[f'upper_arm_{side}'].rotation_quaternion = local(P[f'upper_arm_{side}'], Rx(-16 * k))
        P[f'forearm_{side}'].rotation_quaternion = local(P[f'forearm_{side}'], Rx(-10 * k))
        P[f'hand_{side}'].rotation_quaternion = local(P[f'hand_{side}'], Rx(-25 * k))


def throw_key(P, f, n):
    """Lancer (boomerang, pince) : le bras droit arme derrière la tête puis jette vers l'avant."""
    arm = env(f, [(0, 0), (5, -150), (9, 25), (n, 0)])      # rotation de l'épaule droite
    bend = env(f, [(0, 0), (5, -70), (9, 0), (n, 0)])       # coude
    twist = env(f, [(0, 0), (5, -22), (9, 18), (n, 0)])     # buste
    P['chest'].rotation_quaternion = local(P['chest'], Rz(twist))
    P['upper_arm_R'].rotation_quaternion = local(P['upper_arm_R'], Rx(arm))
    P['forearm_R'].rotation_quaternion = local(P['forearm_R'], Rx(bend))
    P['hand_R'].rotation_quaternion = local(P['hand_R'], Rx(env(f, [(0, 0), (5, -30), (9, 30), (n, 0)])))
    P['upper_arm_L'].rotation_quaternion = local(P['upper_arm_L'], Rx(env(f, [(0, 0), (5, 15), (9, -10), (n, 0)])))


def build_actions(rig):
    legs = [f'{b}_{s}' for b in ('thigh', 'shin', 'foot') for s in ('L', 'R')]
    arms = [f'{b}_{s}' for b in ('upper_arm', 'forearm', 'hand') for s in ('L', 'R')]
    acts = {
        'Repos': make_action(rig, 'Repos', 60, idle_key, ['spine', 'neck'], ['hips']),
        'Marche': make_action(rig, 'Marche', 20, walk_key, legs + ['hips', 'spine', 'neck'], ['hips']),
        'Tir': make_action(rig, 'Tir', 10, shoot_key, arms + ['chest']),
        'Lancer': make_action(rig, 'Lancer', 16, throw_key, ['chest', 'upper_arm_R', 'forearm_R', 'hand_R', 'upper_arm_L']),
    }
    rig.animation_data.action = None
    return acts


# ---------------------------------------------------------------- rendus de contrôle
def render_sheet(rig, acts, path):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'
    scene.render.resolution_x, scene.render.resolution_y = 300, 380
    scene.render.film_transparent = False
    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 2.3
    cam = bpy.data.objects.new('cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    views = {'face': ((0, -6, 0.95), (90, 0, 0)), 'profil': ((6, 0, 0.95), (90, 0, 90)), '3/4': ((4.2, -4.2, 1.1), (85, 0, 45))}
    shots = [('repos', None, 0, 'face'), ('repos', None, 0, 'profil'), ('marche', 'Marche', 5, 'profil'), ('marche', 'Marche', 15, '3/4'),
             ('tir', 'Tir', 2, 'profil'), ('lancer', 'Lancer', 5, 'profil'), ('lancer', 'Lancer', 9, '3/4'), ('marche', 'Marche', 0, 'face')]
    tiles = []
    tmp = os.path.join(os.path.dirname(path), '_tile.png')
    for label, act, frame, view in shots:
        rig.animation_data.action = acts[act] if act else None
        if not act:
            reset_pose(rig)
        scene.frame_set(frame)
        loc, rot = views[view]
        cam.location = loc
        cam.rotation_euler = [math.radians(r) for r in rot]
        scene.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(tmp)
        px = np.array(img.pixels[:]).reshape(img.size[1], img.size[0], 4)
        tiles.append(px)
        bpy.data.images.remove(img)
    rig.animation_data.action = None
    reset_pose(rig)
    rows = [np.concatenate(tiles[i:i + 4], axis=1) for i in range(0, len(tiles), 4)]
    sheet = np.concatenate(rows[::-1], axis=0)  # les pixels Blender partent du bas
    out = bpy.data.images.new('planche', sheet.shape[1], sheet.shape[0])
    out.pixels = sheet.ravel()
    out.filepath_raw = path
    out.file_format = 'PNG'
    out.save()
    os.remove(tmp)
    log('planche de contrôle :', path)


# ---------------------------------------------------------------- textures
def shrink_textures(body):
    """Réduit les textures trop grandes (ex. la photo du visage en 2048 px → 1024 px).
    Dans le jeu, un personnage n'occupe jamais assez de place à l'écran pour en profiter,
    et chaque texture 2048 px coûte 4 fois plus de mémoire graphique qu'une 1024 px."""
    images = {n.image for s in body.material_slots if s.material and s.material.use_nodes
              for n in s.material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image}
    for img in images:
        w, h = img.size
        if max(w, h) <= MAX_TEXTURE:
            continue
        k = MAX_TEXTURE / max(w, h)
        img.scale(max(1, round(w * k)), max(1, round(h * k)))
        log('texture réduite :', img.name, f'{w}x{h} ->', f'{img.size[0]}x{img.size[1]}')


# ---------------------------------------------------------------- export
def export(body, rig):
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    os.makedirs(os.path.dirname(DST), exist_ok=True)
    opts = dict(filepath=DST, export_format='GLB', use_selection=True, export_animations=True,
                export_animation_mode='ACTIONS', export_skins=True, export_yup=True, export_apply=False)
    # Options utiles mais facultatives (selon la version de Blender) :
    # images en JPEG (fichier plus léger), et pas de pistes pour les os immobiles d'une animation
    # (sinon "Tir" figerait les jambes pendant "Marche" dans le jeu).
    optional = dict(export_image_format='JPEG', export_optimize_animation_size=True,
                    export_optimize_animation_keep_anim_armature=False)
    while True:
        try:
            bpy.ops.export_scene.gltf(**opts, **optional)
            break
        except TypeError as e:  # option inconnue dans cette version de Blender
            if not optional:
                raise
            name = next((k for k in optional if k in str(e)), next(iter(optional)))
            log('export : option ignorée', name)
            optional.pop(name)
    log('export ok', DST, os.path.getsize(DST), 'octets')


def main():
    body = import_model()
    co = normalize(body)
    is_head = head_mask(body.data)
    m = measure(co, is_head)
    rig, segs = build_armature(m)
    mod = skin(body, rig, segs, co, is_head, m)
    aim_pose(rig)
    apply_pose_as_rest(body, rig, mod)
    acts = build_actions(rig)
    if RENDER_DIR:
        render_sheet(rig, acts, os.path.join(RENDER_DIR, os.path.splitext(os.path.basename(DST))[0] + '_planche.png'))
    shrink_textures(body)
    export(body, rig)


try:
    main()
except Exception:
    log(traceback.format_exc())
log('FIN')
