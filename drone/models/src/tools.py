import sys, json, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
mm = 0.001
steel = lambda: mat('steel', srgb('#c9ccd0'), 1.0, 0.22)
# all tools lie along +Y (tip at +Y), resting on Z=0
def driver(name, color, tip='hex', size=2.0):
    reset()
    h = mat('handle_' + name, srgb(color), 0.0, 0.45)
    rub = mat('grip', srgb('#1b1b1b'), 0.0, 0.85)
    prof = [(0, 0), (9 * mm, 0), (11 * mm, 6 * mm), (11.5 * mm, 40 * mm), (10.5 * mm, 70 * mm), (8 * mm, 86 * mm), (5 * mm, 90 * mm), (0, 90 * mm)]
    obs = [lathe(prof, h, n=6 if tip == 'phillips' else 32, name='handle')]
    for k in range(8):   # grip ridges
        a = 2 * math.pi * k / 8
        obs.append(box(2.4 * mm, 2.4 * mm, 50 * mm, rub, loc=(math.cos(a) * 11.2 * mm, math.sin(a) * 11.2 * mm, 40 * mm), rot=(0, 0, a), bevel=0.8 * mm))
    obs.append(cyl(2.2 * mm, 70 * mm, steel(), n=12, loc=(0, 0, 125 * mm)))
    if tip == 'hex': obs.append(cyl(size / 2 / math.cos(math.pi / 6) * mm, 20 * mm, steel(), n=6, loc=(0, 0, 170 * mm)))
    else:
        obs.append(cyl(2.2 * mm, 12 * mm, steel(), n=12, loc=(0, 0, 166 * mm), r2=0.4 * mm))
    ob = merge(obs, name)
    ob.rotation_euler = (-math.pi / 2, 0, 0)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    ob.location = (0, 0, 11.5 * mm)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    export(name, [ob])
driver('hex15', '#d23a3a', 'hex', 1.5)
driver('hex20', '#2f6fd6', 'hex', 2.0)
driver('hex25', '#2fa35a', 'hex', 2.5)
driver('phillips', '#f2b632', 'phillips')

def iron():
    reset()
    h = mat('iron_handle', srgb('#1f2a36'), 0.0, 0.5)
    grip = mat('grip', srgb('#1b1b1b'), 0.0, 0.85)
    obs = [lathe([(0, 0), (6 * mm, 0), (7.5 * mm, 8 * mm), (8 * mm, 90 * mm), (7 * mm, 110 * mm), (5.5 * mm, 118 * mm), (0, 118 * mm)], h, n=24),
           lathe([(8.2 * mm, 70 * mm), (8.6 * mm, 72 * mm), (8.6 * mm, 106 * mm), (8.2 * mm, 108 * mm)], grip, n=24),
           lathe([(0, 118 * mm), (4 * mm, 118 * mm), (3.6 * mm, 150 * mm), (2.2 * mm, 162 * mm), (0.5 * mm, 172 * mm), (0, 172.5 * mm)], steel(), n=16),
           lathe([(0, 162 * mm), (2.3 * mm, 162 * mm), (0.5 * mm, 172 * mm), (0, 172.4 * mm)], mat('iron_tip', srgb('#8a6a40'), 1.0, 0.4), n=16),
           rod((0, 0, 0), (0, 0, -60 * mm), 2.5 * mm, mat('cable', srgb('#20262e'), 0, 0.6), n=8)]
    ob = merge(obs, 'iron')
    ob.rotation_euler = (-math.pi / 2, 0, 0)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    ob.location = (0, 0, 8.6 * mm)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(location=True)
    export('iron', [ob])
iron()

def iron_stand():
    reset()
    base = mat('stand_base', srgb('#2a2d31'), 0.6, 0.4)
    obs = [box(90 * mm, 70 * mm, 14 * mm, base, loc=(0, 0, 7 * mm), bevel=3 * mm),
           cyl(22 * mm, 6 * mm, mat('sponge', srgb('#d6b23a'), 0, 0.9), n=20, loc=(-18 * mm, 0, 16 * mm)),
           sphere(14 * mm, mat('brass_wool', srgb('#b8913b'), 0.8, 0.7), loc=(24 * mm, 0, 18 * mm), scale=(1, 1, 0.6))]
    # coil holder at 40°
    for k in range(10):
        a = k * 0.9
        obs.append(rod((0, -10 * mm + k * 5 * mm, 20 * mm + k * 4 * mm), (0, -10 * mm + (k + 1) * 5 * mm, 20 * mm + (k + 1) * 4 * mm), 7 * mm, steel(), n=10))
    ob = merge(obs, 'iron_stand'); export('iron_stand', [ob])
iron_stand()

def propwrench():
    reset()
    m = mat('wrench', srgb('#c8cdd3'), 1.0, 0.25)
    obs = [lathe([(0, 0), (6.5 * mm, 0), (6.5 * mm, 28 * mm), (4 * mm, 32 * mm), (4 * mm, 60 * mm), (0, 60 * mm)], m, n=6),
           rod((-35 * mm, 0, 56 * mm), (35 * mm, 0, 56 * mm), 4 * mm, mat('handle_wrench', srgb('#e06a2a'), 0, 0.5), n=12)]
    ob = merge(obs, 'propwrench')
    ob.rotation_euler = (-math.pi / 2, 0, 0)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(rotation=True)
    ob.location = (0, 0, 6.5 * mm)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(location=True)
    export('propwrench', [ob])
propwrench()

def zipties():
    reset()
    m = mat('ziptie', srgb('#151515'), 0, 0.5)
    obs = []
    for k in range(7):
        a = (k - 3) * 0.08
        obs.append(box(3.6 * mm, 150 * mm, 1.2 * mm, m, loc=(math.sin(a) * 60 * mm + k * 0.5 * mm, 0, 0.6 * mm + k * 1.2 * mm), rot=(0, 0, a)))
        obs.append(box(6 * mm, 6 * mm, 4 * mm, m, loc=(math.sin(a) * 60 * mm - math.sin(a) * 75 * mm + k * 0.5 * mm, -75 * mm * math.cos(a), 2 * mm + k * 1.2 * mm), rot=(0, 0, a), bevel=0.5 * mm))
    ob = merge(obs, 'zipties'); export('zipties', [ob])
zipties()

def strap():
    reset()
    m = mat('strap', srgb('#c93030'), 0, 0.8)
    pts = []
    for k in range(20):
        a = 2 * math.pi * k / 20
        pts.append((math.cos(a) * 32 * mm, math.sin(a) * 24 * mm))
    inner = [(x * 0.9, y * 0.88) for x, y in pts]
    # band as loft of two rings (outer/inner) extruded in Z
    bm_obs = []
    secs = [[(x, y, 0) for x, y in pts], [(x, y, 20 * mm) for x, y in pts], [(x, y, 20 * mm) for x, y in inner], [(x, y, 0) for x, y in inner]]
    ob = loft(secs + [secs[0]], m, cap=False)
    buckle = box(24 * mm, 6 * mm, 22 * mm, mat('buckle', srgb('#26292e'), 0.8, 0.35), loc=(0, 25 * mm, 10 * mm), bevel=1 * mm)
    ob = merge([ob, buckle], 'strap')
    ob.rotation_euler = (math.pi / 2, 0, 0)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(rotation=True)
    export('strap', [ob])
strap()

def gluegun():
    reset()
    body = mat('glue_body', srgb('#2f9e5a'), 0, 0.5)
    prof = [(-60, 10), (60, 10), (75, 28), (70, 48), (-60, 50), (-70, 30)]
    obs = [extrude_poly([(x * mm, y * mm) for x, y in prof], 34 * mm, body, z0=-17 * mm, bevel=3 * mm, name='body', smooth=False),
           extrude_poly([(x * mm, y * mm) for x, y in [(-10, 10), (20, 10), (10, -70), (-22, -70)]], 28 * mm, body, z0=-14 * mm, bevel=3 * mm, name='grip'),
           extrude_poly([(x * mm, y * mm) for x, y in [(22, 8), (32, 8), (30, -25), (24, -25)]], 10 * mm, mat('trigger', srgb('#f2c200'), 0, 0.5), z0=-5 * mm),
           cyl(5 * mm, 30 * mm, mat('brass_tip', srgb('#c09a4a'), 1, 0.3), n=16, loc=(90 * mm, 30 * mm, 0), rot=(0, math.pi / 2, 0), r2=1.5 * mm),
           cyl(5.5 * mm, 60 * mm, mat('glue_stick', srgb('#f2efe6'), 0, 0.4), n=16, loc=(-85 * mm, 30 * mm, 0), rot=(0, math.pi / 2, 0))]
    ob = merge(obs, 'gluegun')
    ob.rotation_euler = (math.pi / 2, 0, math.pi / 2)
    with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
        bpy.ops.object.transform_apply(rotation=True)
    export('gluegun', [ob])
gluegun()

def pliers():
    reset()
    m = steel(); h = mat('plier_handle', srgb('#d23a3a'), 0, 0.55)
    obs = []
    for s in (-1, 1):
        jaw = [(0, 0), (s * 3, 60), (s * 1.2, 62), (s * -1, 6)]
        obs.append(extrude_poly([(x * mm, y * mm) for x, y in jaw], 6 * mm, m, z0=0))
        han = [(s * -1, 0), (s * 14, -100), (s * 22, -98), (s * 8, 2)]
        obs.append(extrude_poly([(x * mm, y * mm) for x, y in han], 9 * mm, h, z0=-1.5 * mm, bevel=2 * mm))
    obs.append(cyl(5 * mm, 9 * mm, m, n=16, loc=(0, 0, 3 * mm)))
    ob = merge(obs, 'pliers'); export('pliers', [ob])
pliers()

def threadlock():
    reset()
    obs = [lathe([(0, 0), (11 * mm, 0), (11.5 * mm, 3 * mm), (11.5 * mm, 30 * mm), (7 * mm, 38 * mm), (0, 38 * mm)], mat('bottle_blue', srgb('#2a63c7'), 0, 0.35), n=24),
           lathe([(0, 38 * mm), (4 * mm, 38 * mm), (1.5 * mm, 58 * mm), (0, 58 * mm)], mat('nozzle_red', srgb('#c42a2a'), 0, 0.4), n=16),
           lathe([(11.6 * mm, 8 * mm), (11.6 * mm, 24 * mm)], mat('label_white', srgb('#f0f0f0'), 0, 0.5), n=24)]
    ob = merge(obs, 'threadlock'); export('threadlock', [ob])
threadlock()

def smoke():
    reset()
    obs = [box(40 * mm, 30 * mm, 3 * mm, mat('pcb_#1f6f3a', srgb('#1f6f3a'), 0.1, 0.45), loc=(0, 0, 1.5 * mm), bevel=0.5 * mm),
           lathe([(0, 3 * mm), (9 * mm, 3 * mm), (9 * mm, 16 * mm), (0, 16 * mm)], mat('bulb_socket', srgb('#bdbdbd'), 0.9, 0.3), n=20),
           lathe([(9 * mm, 16 * mm), (6 * mm, 20 * mm), (13 * mm, 32 * mm), (13 * mm, 42 * mm), (8 * mm, 52 * mm), (0, 54 * mm)], mat('bulb_glass', srgb('#fff3d0'), 0, 0.05, alpha=0.45), n=24),
           box(16 * mm, 8 * mm, 16 * mm, mat('xt60', srgb('#f2c200'), 0.0, 0.45), loc=(-28 * mm, 0, 8 * mm), bevel=1 * mm),
           box(16 * mm, 8 * mm, 16 * mm, mat('xt60', srgb('#f2c200'), 0.0, 0.45), loc=(28 * mm, 0, 8 * mm), bevel=1 * mm),
           box(7 * mm, 12 * mm, 6 * mm, mat('switch', srgb('#111111'), 0, 0.5), loc=(0, -10 * mm, 6 * mm), bevel=0.5 * mm)]
    for k in range(4): obs.append(sphere(1.2 * mm, mat('filament', srgb('#ffcf7a'), 0, 0.3), loc=(0, 0, (26 + k * 3) * mm)))
    ob = merge(obs, 'smoke'); export('smoke', [ob])
smoke()

# ---------------- workbench, pegboard, lamp, parts bins ----------------
def bench():
    reset()
    wood = mat('wood', srgb('#9a6b43'), 0.0, 0.6)
    leg = mat('bench_steel', srgb('#3a4048'), 0.7, 0.45)
    obs = [box(2.4, 1.1, 0.05, wood, loc=(0, 0, -0.025), bevel=0.004),
           box(2.36, 0.02, 0.1, leg, loc=(0, 0.53, -0.1)), box(2.36, 0.02, 0.1, leg, loc=(0, -0.53, -0.1))]
    for sx in (-1, 1):
        for sy in (-1, 1): obs.append(box(0.06, 0.06, 0.86, leg, loc=(sx * 1.14, sy * 0.5, -0.48), bevel=0.004))
    obs.append(box(2.3, 1.0, 0.03, wood, loc=(0, 0, -0.72), bevel=0.003))
    # pegboard backboard
    obs.append(box(2.4, 0.03, 1.1, mat('pegboard', srgb('#c9b089'), 0.0, 0.8), loc=(0, 0.58, 0.55), bevel=0.003))
    obs.append(box(2.44, 0.05, 0.05, leg, loc=(0, 0.58, 1.12)))
    # cutting mat
    obs.append(box(1.0, 0.62, 0.003, mat('cutmat', srgb('#1f6b4c'), 0.0, 0.7), loc=(0, -0.08, 0.0015)))
    # parts bins on a shelf
    obs.append(box(2.3, 0.22, 0.02, wood, loc=(0, 0.46, 0.82), bevel=0.003))
    bincols = ['#2f6fd6', '#d23a3a', '#f2b632', '#2fa35a', '#7d5bd6', '#e06a2a']
    for k in range(10):
        c = mat('bin_' + str(k % 6), srgb(bincols[k % 6]), 0, 0.5)
        x = -1.03 + k * 0.229
        bm = bmesh.new()
        obs.append(box(0.18, 0.2, 0.1, c, loc=(x, 0.46, 0.88), bevel=0.006))
    # desk lamp (arm lamp, left)
    lampm = mat('lamp', srgb('#2b2f35'), 0.6, 0.4)
    obs += [cyl(0.09, 0.03, lampm, n=24, loc=(-0.95, 0.35, 0.015)), rod((-0.95, 0.35, 0.03), (-0.85, 0.15, 0.5), 0.01, lampm), rod((-0.85, 0.15, 0.5), (-0.55, -0.05, 0.62), 0.01, lampm),
            lathe([(0.0, 0.0), (0.03, 0.0), (0.11, -0.12), (0.10, -0.125), (0.025, -0.01), (0, -0.01)], lampm, n=28, loc=(-0.55, -0.05, 0.62)),
            sphere(0.035, mat('lamp_bulb', srgb('#fff6e0'), 0, 0.2, emit=srgb('#fff3d6')), loc=(-0.55, -0.05, 0.53), scale=(1, 1, 0.6))]
    # tool tray
    obs.append(box(0.6, 0.18, 0.02, mat('tray', srgb('#30353c'), 0.3, 0.6), loc=(0.62, 0.32, 0.01), bevel=0.004))
    ob = merge(obs, 'bench'); export('bench', [ob], angle=40)
bench()
