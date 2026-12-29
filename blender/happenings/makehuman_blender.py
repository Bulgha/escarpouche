"""Objets Blender à partir des données MakeHuman, et petit studio de rendu"""

import bpy, numpy as np, math, os, sys
from makehuman import *

TX = A + 'textures/'


def vide():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def matiere(nom, image=None, couleur=(1, 1, 1), rug=0.7, alpha=False, teinte=None, normale=None, recto=False):
    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rug
    b.inputs['Base Color'].default_value = (*couleur, 1)
    m.use_backface_culling = recto
    if image is not None:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image if not isinstance(image, str) else bpy.data.images.load(image, check_existing=True)
        s = t.outputs[0]
        if teinte is not None:
            x = nt.nodes.new('ShaderNodeMix')
            x.data_type = 'RGBA'
            x.blend_type = 'MULTIPLY'
            x.inputs[0].default_value = 1
            nt.links.new(s, x.inputs[6])
            x.inputs[7].default_value = (*teinte, 1)
            s = x.outputs[2]
        nt.links.new(s, b.inputs['Base Color'])
        if alpha:
            nt.links.new(t.outputs[1], b.inputs['Alpha'])
    if normale:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(normale, check_existing=True)
        t.image.colorspace_settings.name = 'Non-Color'
        n = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(t.outputs[0], n.inputs[1])
        nt.links.new(n.outputs[0], b.inputs['Normal'])
    return m


def maille(nom, P, F, U=None, UV=None, mat=None, garde=None, dx=0, lisse=True):
    """P en décimètres, y en haut (MakeHuman) → Blender en mètres, z en haut, personnage face à -y"""
    if garde is not None:
        q = [i for i, f in enumerate(F) if all(garde[v] for v in f)]
        F = [F[i] for i in q]
        U = [U[i] for i in q] if U is not None else None
    us = sorted({v for f in F for v in f})
    k = {v: i for i, v in enumerate(us)}
    Q = np.array(P)[us] * 0.1
    me = bpy.data.meshes.new(nom)
    me.from_pydata([(p[0] + dx, -p[2], p[1]) for p in Q], [], [[k[v] for v in f] for f in F])
    me.update()
    if U is not None:
        l = me.uv_layers.new(name='UVMap')
        l.data.foreach_set('uv', np.array([UV[i] for f in U for i in f], np.float32).ravel())
    if lisse:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if mat:
        me.materials.append(mat)
    o = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(o)
    o['origine'] = us
    return o


def studio(L, H, cible, dist, haut, larg, sortie, spp=24, az=20, fond=(0.8, 0.8, 0.82)):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = spp
    sc.cycles.use_denoising = True
    sc.cycles.device = 'CPU'
    sc.render.resolution_x = L
    sc.render.resolution_y = H
    sc.view_settings.view_transform = 'Standard'
    sc.cycles.max_bounces = 4
    w = bpy.data.worlds.new('m')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*fond, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.75
    l = bpy.data.objects.new('S', bpy.data.lights.new('S', 'SUN'))
    l.data.energy = 2.2
    l.data.angle = 0.3
    l.rotation_euler = (math.radians(50), 0, math.radians(-35))
    sc.collection.objects.link(l)
    c = bpy.data.objects.new('C', bpy.data.cameras.new('C'))
    sc.collection.objects.link(c)
    sc.camera = c
    c.data.type = 'ORTHO'
    c.data.ortho_scale = larg
    a = math.radians(az)
    from mathutils import Vector

    p = Vector((cible[0] + dist * math.sin(a), -dist * math.cos(a), haut))
    c.location = p
    c.rotation_euler = (Vector(cible) - p).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = sortie
    bpy.ops.render.render(write_still=True)
