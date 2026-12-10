# Preview renderer: python render.py out.png a.glb [b.glb ...] — imports, frames and renders with Cycles (CPU).
import sys, math, bpy
from mathutils import Vector
out, files = sys.argv[1], sys.argv[2:]
el = float(__import__('os').environ.get('EL', '28')); az = float(__import__('os').environ.get('AZ', '-35'))
for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
xoff = 0
for f in files:
    bpy.ops.import_scene.gltf(filepath=f)
    sel = [o for o in bpy.context.selected_objects]
    mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
    for o in sel:
        if o.type != 'MESH': continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    size = max(mx - mn)
    for o in sel:
        if o.parent is None: o.location.x += xoff - mn.x
    xoff += (mx.x - mn.x) + size * 0.15
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
bpy.context.view_layer.update()
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c); mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
ctr = (mn + mx) / 2; rad = (mx - mn).length / 2
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam)
cam.data.lens = 50; cam.data.clip_start = 0.0005; cam.data.clip_end = 1000
d = rad * 2.6
e, a = math.radians(el), math.radians(az)
cam.location = ctr + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * d
dirv = ctr - cam.location; cam.rotation_euler = dirv.to_track_quat('-Z', 'Y').to_euler()
bpy.context.scene.camera = cam
for (loc, en) in [((1, -1, 1.5), 4), ((-1.5, -0.5, 0.8), 1.5), ((0, 1.5, 1), 2)]:
    L = bpy.data.objects.new('L', bpy.data.lights.new('L', 'SUN')); L.data.energy = en; bpy.context.collection.objects.link(L)
    L.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.06, 0.08, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 24; s.cycles.device = 'CPU'
s.render.resolution_x = int(__import__('os').environ.get('W', '640')); s.render.resolution_y = int(__import__('os').environ.get('H', '420')); s.render.filepath = out
s.view_settings.view_transform = 'AgX' if 'AgX' in [x.identifier for x in s.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
bpy.ops.render.render(write_still=True)
print('rendered', out)
