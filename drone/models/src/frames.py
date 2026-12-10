import sys, json, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
ANCH = {}
def t3(p): return [round(p[0], 5), round(p[2], 5), round(-p[1], 5)]   # Blender → three.js coords

def rrect(w, h, r, n=4, cx=0, cy=0):
    pts = []
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        ccx, ccy = cx + sx * (w / 2 - r), cy + sy * (h / 2 - r)
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n); pts.append((ccx + r * math.cos(a), ccy + r * math.sin(a)))
    return pts

# ---------------- FPV frame (true-X / stretched-X) ----------------
def fpv_frame(name, arm, s, stretch=1.0):
    reset()
    carbon = mat('carbon', srgb('#1b1d20'), 0.2, 0.35)
    alu = mat('alu_color', srgb('#e0472f'), 0.9, 0.3)
    tpu = mat('tpu', srgb('#ff6a2a'), 0.0, 0.7)
    steel = mat('steel', srgb('#c9ccd0'), 1.0, 0.22)
    mm = 0.001 * s
    obs, motors = [], []
    t_arm = 5 * mm
    for i in range(4):
        a = 2 * math.pi * (i + 0.5) / 4
        dx, dy = math.sin(a), math.cos(a) * stretch
        L = math.hypot(dx, dy); dx /= L; dy /= L
        ang = math.atan2(dx, dy)
        # arm outline along +Y then rotated
        padR = 13 * mm
        pts = [(-7 * mm, -12 * mm), (7 * mm, -12 * mm), (6 * mm, arm - padR * 0.6), ]
        for k in range(0, 13):
            aa = -math.pi * 0.3 + (math.pi * 1.6) * k / 12
            pts.append((math.sin(aa) * padR * 0.95, arm + math.cos(aa + math.pi) * -padR * 0.95))
        pts.append((-6 * mm, arm - padR * 0.6))
        pts = [(x * math.cos(-ang) - y * math.sin(-ang), x * math.sin(-ang) + y * math.cos(-ang)) for x, y in pts]
        obs.append(extrude_poly(pts, t_arm, carbon, z0=2 * mm, bevel=0.4 * mm, uv_scale=60, name='arm'))
        mx, my = math.sin(ang) * arm, math.cos(ang) * arm
        motors.append((mx, my, 2 * mm + t_arm))
        for k in range(2):   # arm bolts
            r = (6 + 14 * k) * mm
            obs.append(cyl(2.6 * mm, 1.8 * mm, steel, n=10, loc=(math.sin(ang) * r, math.cos(ang) * r, 0.0 * mm)))
    # bottom plate, top plate
    bot = rrect(42 * mm, 100 * mm, 10 * mm)
    obs.append(extrude_poly(bot, 2 * mm, carbon, z0=0, bevel=0.3 * mm, uv_scale=60, name='bot'))
    obs.append(extrude_poly(rrect(36 * mm, 84 * mm, 8 * mm, cy=-4 * mm), 2 * mm, carbon, z0=7 * mm, bevel=0.3 * mm, uv_scale=60, name='mid'))
    topz = 33 * mm
    obs.append(extrude_poly(rrect(40 * mm, 92 * mm, 9 * mm, cy=-2 * mm), 2.5 * mm, carbon, z0=topz, bevel=0.4 * mm, uv_scale=60, name='top'))
    for (x, y) in ((15, 38), (-15, 38), (15, -40), (-15, -40)):
        obs.append(cyl(2.6 * mm, topz - 7 * mm, alu, n=12, loc=(x * mm, y * mm, (topz + 9 * mm) / 2)))
    # TPU camera cage side plates
    for sx in (-1, 1):
        obs.append(extrude_poly([(0, 0), (20 * mm, 0), (24 * mm, 14 * mm), (18 * mm, 26 * mm), (0, 26 * mm)], 2 * mm, tpu, z0=0, name='cage'))
        ob = obs[-1]; ob.rotation_euler = (math.pi / 2, 0, -math.pi / 2); ob.location = (sx * 12 * mm + (1 * mm if sx < 0 else -1 * mm), 50 * mm, 7 * mm)
        with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=False)
    # rear antenna mount (TPU)
    obs.append(box(14 * mm, 6 * mm, 14 * mm, tpu, loc=(0, -50 * mm, 14 * mm), bevel=1.5 * mm))
    ob = merge(obs, name)
    ANCH[name] = {'motors': [t3(m) for m in motors], 'stack': t3((0, 0, 9 * mm)), 'top': t3((0, -2 * mm, topz + 2.5 * mm)),
                  'cam': t3((0, 48 * mm, 20 * mm)), 'ant': t3((0, -52 * mm, 21 * mm)), 'rx': t3((0, -28 * mm, 22 * mm)), 'gps': t3((0, -30 * mm, topz + 2.5 * mm)),
                  'bottom': 0, 'scale': s}
    export(name, [ob])

# ---------------- camera multirotor frames ----------------
def cam_frame(name, N, arm, plateR, tubeR, gearH, folding=False):
    reset()
    carbon = mat('carbon', srgb('#1b1d20'), 0.2, 0.35)
    plate = mat('carbon', srgb('#1b1d20'), 0.2, 0.35)
    alu = mat('alu_dark', srgb('#2b2f35'), 0.85, 0.35)
    alu2 = mat('alu_color', srgb('#3a7bd5'), 0.9, 0.3)
    rub = mat('rubber', srgb('#111111'), 0.0, 0.85)
    obs, motors = [], []
    pz0, t = 0.0, 0.002
    zc = pz0 + t + tubeR
    # round plates with arm lobes
    def plate_outline(R):
        pts = []
        for k in range(N * 8):
            a = 2 * math.pi * k / (N * 8)
            lobe = 0.86 + 0.14 * max(0, math.cos(N * (a - math.pi / N * 0.0 - math.pi / N)))
            pts.append((math.cos(a) * R * lobe, math.sin(a) * R * lobe))
        return pts
    obs.append(extrude_poly(plate_outline(plateR), t, plate, z0=pz0, bevel=0.0005, uv_scale=30, name='bot'))
    obs.append(extrude_poly(plate_outline(plateR), t, plate, z0=pz0 + t + 2 * tubeR, bevel=0.0005, uv_scale=30, name='top'))
    topz = pz0 + 2 * t + 2 * tubeR
    for i in range(N):
        a = 2 * math.pi * (i + 0.5) / N
        ang = -a
        dx, dy = math.sin(a), math.cos(a)
        L = arm - plateR * 0.55
        mid = (plateR * 0.55 + arm) / 2
        obs.append(rod((dx * plateR * 0.45, dy * plateR * 0.45, zc), (dx * (arm + tubeR * 1.6), dy * (arm + tubeR * 1.6), zc), tubeR, carbon, n=16))
        # arm clamp at the plate (aluminium) and fold hinge
        obs.append(box(tubeR * 3.2, tubeR * 3.4, tubeR * 2.6, alu, loc=(dx * plateR * 0.8, dy * plateR * 0.8, zc), rot=(0, 0, -a), bevel=0.0015))
        if folding: obs.append(cyl(tubeR * 1.5, tubeR * 2.8, alu2, n=16, loc=(dx * (plateR + 0.03), dy * (plateR + 0.03), zc), rot=(0, 0, 0)))
        # motor mount: clamp block on the tube end + plate
        obs.append(box(tubeR * 3, tubeR * 3.4, tubeR * 2.4, alu, loc=(dx * arm, dy * arm, zc), rot=(0, 0, -a), bevel=0.0015))
        mpR = 0.019 if arm > 0.3 else 0.015
        obs.append(cyl(mpR, 0.003, alu2, n=24, loc=(dx * arm, dy * arm, zc + tubeR * 1.2 + 0.0015)))
        motors.append((dx * arm, dy * arm, zc + tubeR * 1.2 + 0.003))
    # landing gear: two skids, four legs
    gy = plateR * 0.75
    for sx in (-1, 1):
        x = sx * plateR * 0.9
        obs.append(rod((x * 1.25, -gy * 1.3, -gearH), (x * 1.25, gy * 1.3, -gearH), tubeR * 0.8, carbon, n=12))
        for sy in (-1, 1):
            obs.append(rod((x, sy * gy * 0.55, -0.002), (x * 1.25, sy * gy * 0.8, -gearH), tubeR * 0.7, carbon, n=10))
            obs.append(rod((x * 1.25, sy * gy * 1.3, -gearH), (x * 1.25, sy * gy * 1.3 + sy * tubeR * 2, -gearH), tubeR * 1.05, rub, n=12))
        obs.append(rod((x, -gy * 0.55, -0.002), (x * 1.0, gy * 0.55, -0.002), tubeR * 0.6, alu, n=10))
        obs.append(box(tubeR * 2.5, tubeR * 2.5, tubeR * 2, alu, loc=(x, 0, -0.004), bevel=0.001))
    # battery tray rails under the bottom plate
    for sx in (-1, 1): obs.append(box(0.004, plateR * 1.6, 0.006, alu, loc=(sx * 0.03, 0, -0.005), bevel=0.001))
    ob = merge(obs, name)
    ANCH[name] = {'motors': [t3(m) for m in motors], 'stack': t3((0, 0, topz)), 'top': t3((0, 0, topz)),
                  'cam': t3((0, plateR * 0.9, -0.03)), 'ant': t3((0, -plateR * 0.9, topz + 0.01)), 'rx': t3((0, -plateR * 0.5, topz)),
                  'gps': t3((0, -plateR * 0.6, topz)), 'batt': t3((0, 0, -0.008)), 'payload': t3((0, 0, -gearH * 0.55)), 'bottom': -gearH - tubeR * 0.8, 'scale': 1}
    export(name, [ob])

fpv_frame('f5', 0.1125, 1.0)
fpv_frame('f3', 0.065, 0.62)
fpv_frame('f7', 0.1475, 1.18, stretch=1.25)
cam_frame('f450', 4, 0.225, 0.075, 0.008, 0.16)
cam_frame('f550', 6, 0.275, 0.09, 0.009, 0.19)
cam_frame('f680', 4, 0.34, 0.1, 0.0125, 0.24, folding=True)
cam_frame('f1000', 8, 0.5, 0.17, 0.0125, 0.3, folding=True)
p = os.path.join(OUT, 'anchors_frames.json'); json.dump(ANCH, open(p, 'w'), indent=0)
