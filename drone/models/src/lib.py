# Blender helpers for the Drone Workshop models: bmesh primitives, materials, merge, triangulate, GLB export.
# Coordinates: Blender Z up, +Y forward (exports to glTF/three.js as Y up, -Z forward). Units: metres.
import bpy, bmesh, math, os
from mathutils import Vector, Matrix, Euler

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
MATS = {}

def reset():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)
    for c in list(bpy.data.curves): bpy.data.curves.remove(c)

def mat(name, color=(0.5, 0.5, 0.5), metal=0.0, rough=0.5, alpha=1.0, emit=None):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 3.0
    MATS[name] = m; return m

def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

def link(bm, name, m, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    me.materials.append(m)
    if smooth:
        for p in me.polygons: p.use_smooth = True
    return ob

def xf(bm, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), verts=None):
    M = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
    bmesh.ops.transform(bm, matrix=M, verts=verts if verts is not None else bm.verts)

def cyl(r, h, m, n=24, loc=(0, 0, 0), rot=(0, 0, 0), r2=None, caps=True, name='cyl', bevel=0, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=h)
    if bevel > 0:
        edges = [e for e in bm.edges if not e.is_manifold or abs(e.calc_face_angle(0)) > 0.8]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect='EDGES', profile=0.5)
    xf(bm, loc, rot)
    return link(bm, name, m, smooth)

def box(sx, sy, sz, m, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0, seg=2, name='box', smooth=True):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    xf(bm, scale=(sx, sy, sz))
    if bevel > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5)
    xf(bm, loc, rot)
    return link(bm, name, m, smooth)

def sphere(r, m, loc=(0, 0, 0), seg=16, rings=8, scale=(1, 1, 1), name='sph'):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    xf(bm, loc, scale=scale)
    return link(bm, name, m)

def extrude_poly(pts, h, m, z0=0, bevel=0, name='plate', uv_scale=None, smooth=False):
    """2D outline (x, y) extruded along Z from z0 to z0+h. Optional edge bevel. Planar UVs from the top."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, z0)) for x, y in pts]
    f = bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=[f])
    if f.normal.z > 0: f.normal_flip()
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    top = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(0, 0, h), verts=top)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        cap_edges = [e for e in bm.edges if all(abs(v.co.z - z0) < 1e-6 or abs(v.co.z - z0 - h) < 1e-6 for v in e.verts) and (abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6)]
        bmesh.ops.bevel(bm, geom=cap_edges, offset=bevel, segments=1, affect='EDGES', profile=0.5, clamp_overlap=True)
    if uv_scale:
        uv = bm.loops.layers.uv.new('UVMap')
        for fc in bm.faces:
            for lp in fc.loops:
                co = lp.vert.co
                if abs(fc.normal.z) > 0.5: lp[uv].uv = (co.x * uv_scale, co.y * uv_scale)
                else: lp[uv].uv = ((co.x + co.y) * uv_scale, co.z * uv_scale)
    return link(bm, name, m, smooth)

def loft(sections, m, name='loft', closed=True, cap=True, smooth=True):
    """sections: list of lists of (x,y,z) with the same count; skinned in order."""
    bm = bmesh.new(); rings = []
    for s in sections: rings.append([bm.verts.new(p) for p in s])
    n = len(sections[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap:
        for ring in (rings[0], rings[-1]):
            try: bm.faces.new(ring)
            except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link(bm, name, m, smooth)

def naca(t=0.12, mm=0.02, p=0.4, n=12):
    """NACA 4-digit airfoil, chord 1, returns closed loop (x,z) from TE over the top to LE and back underneath."""
    xs = [0.5 * (1 - math.cos(math.pi * i / n)) for i in range(n + 1)]
    up, lo = [], []
    for x in xs:
        yt = 5 * t * (0.2969 * math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
        yc = mm / p ** 2 * (2 * p * x - x * x) if x < p else mm / (1 - p) ** 2 * ((1 - 2 * p) + 2 * p * x - x * x)
        up.append((x, yc + yt)); lo.append((x, yc - yt))
    loop = list(reversed(up)) + lo[1:-1]
    return loop

def merge(obs, name):
    obs = [o for o in obs if o]
    with bpy.context.temp_override(active_object=obs[0], selected_editable_objects=obs, selected_objects=obs, object=obs[0]):
        bpy.ops.object.join()
    ob = obs[0]; ob.name = name; ob.data.name = name
    return ob

def finish(ob, angle=35, uv_scale=40.0):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    # box-projected UVs (1 unit = 1/uv_scale m) on any face missing them, so tiled textures (carbon weave, foam) work
    uv = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        n = f.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for lp in f.loops:
            if lp[uv].uv.length > 0: continue
            c = lp.vert.co
            u, v = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[ax]
            lp[uv].uv = (u * uv_scale + 0.001, v * uv_scale + 0.001)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='BEAUTY', ngon_method='BEAUTY')
    bm.to_mesh(ob.data); bm.free()
    try: ob.data.set_sharp_from_angle(angle=math.radians(angle))
    except Exception: pass
    return ob

def export(name, obs=None, angle=35):
    obs = obs or [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in obs: finish(o, angle)
    for o in bpy.context.scene.objects: o.select_set(o in obs)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_texcoords=True, export_normals=True, export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
    tris = sum(len(o.data.polygons) for o in obs)
    print(f'EXPORT {name}: {tris} tris, {os.path.getsize(path) / 1024:.1f} KB')
    return tris

def lathe(profile, m, n=32, name='lathe', loc=(0, 0, 0), rot=(0, 0, 0), cap_axis=True, smooth=True):
    """Revolve a (r, z) profile around Z. Points with r==0 collapse onto the axis."""
    bm = bmesh.new(); rings = []
    for r, z in profile:
        if r <= 1e-9: rings.append([bm.verts.new((0, 0, z))])
        else: rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1: continue
        if len(a) == 1:
            for i in range(n): bm.faces.new((a[0], b[i], b[(i + 1) % n]))
        elif len(b) == 1:
            for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[0]))
        else:
            for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    xf(bm, loc, rot)
    return link(bm, name, m, smooth)

def blade(R0, R1, chord, twist, m, n_st=10, t=0.09, camber=0.04, name='blade', rot_z=0.0, sweep=0.0, z=0.0):
    """Propeller blade from R0 to R1 along +X. chord(f) and twist(r) in radians. Airfoil thickness t, camber."""
    af = naca(t=t, mm=camber, p=0.4, n=6)
    secs = []
    for k in range(n_st + 1):
        f = k / n_st
        r = R0 + (R1 - R0) * f
        c = chord(f)
        th = twist(r)
        sw = sweep * f * f * (R1 - R0)
        sec = []
        for (x, y) in af:
            px, pz = (x - 0.35) * c, y * c       # chord along Y (forward), thickness Z
            # rotate the section by the pitch angle about the radial (X) axis
            yy = px * math.cos(th) - pz * math.sin(th)
            zz = px * math.sin(th) + pz * math.cos(th)
            sec.append((r, yy - sw, zz + z))
        secs.append(sec)
    ob = loft(secs, m, name=name)
    ob.rotation_euler = (0, 0, rot_z)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return ob

def rod(p0, p1, r, m, n=12, name='rod'):
    """Cylinder from point p0 to p1."""
    p0, p1 = Vector(p0), Vector(p1); d = p1 - p0
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=n, radius1=r, radius2=r, depth=d.length)
    q = d.to_track_quat('Z', 'Y')
    M = Matrix.Translation((p0 + p1) / 2) @ q.to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    return link(bm, name, m)

def export_groups(name, groups, angle=35, center=True):
    """Merge each list in `groups` (ordered dict name -> [objects]) into one object named after its key,
    put its origin at its bounding-box centre (so it drags and pivots naturally), and export them all as
    separate nodes of one GLB. Returns {group: centre in three.js coords}."""
    out, cen = [], {}
    for g, obs in groups.items():
        obs = [o for o in obs if o]
        if not obs: continue
        ob = merge(obs, g)
        with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if center:
            vs = [v.co for v in ob.data.vertices]
            c = Vector(((min(v.x for v in vs) + max(v.x for v in vs)) / 2, (min(v.y for v in vs) + max(v.y for v in vs)) / 2, (min(v.z for v in vs) + max(v.z for v in vs)) / 2))
            ob.data.transform(Matrix.Translation(-c)); ob.location = c
            cen[g] = [round(c.x, 5), round(c.z, 5), round(-c.y, 5)]
        out.append(ob)
    export(name, out, angle)
    return cen
