import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

# ---------------- motor (2207 class, scaled in three.js by size/22) ----------------
def motor():
    reset()
    alu = mat('alu_dark', srgb('#2b2f35'), 0.85, 0.35)
    bellm = mat('motor_bell', srgb('#c8402f'), 0.9, 0.3)
    cu = mat('copper', srgb('#c46a2d'), 1.0, 0.35)
    steel = mat('steel', srgb('#c9ccd0'), 1.0, 0.22)
    blk = mat('black_plastic', srgb('#161616'), 0.0, 0.6)
    mm = 0.001
    obs = []
    # base with X mounting ears
    obs.append(lathe([(0, 0), (11.5 * mm, 0), (12 * mm, 0.6 * mm), (12 * mm, 2.4 * mm), (9 * mm, 3 * mm), (5 * mm, 3.5 * mm), (0, 3.5 * mm)], alu, n=40, name='base'))
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        obs.append(box(7 * mm, 5 * mm, 2.2 * mm, alu, loc=(math.cos(a) * 11 * mm, math.sin(a) * 11 * mm, 1.1 * mm), rot=(0, 0, a), bevel=0.8 * mm))
        obs.append(cyl(1.3 * mm, 0.6 * mm, steel, n=10, loc=(math.cos(a) * 13 * mm, math.sin(a) * 13 * mm, 2.4 * mm)))
    # stator: 12 copper-wound teeth
    prof = []
    for i in range(48):
        a = 2 * math.pi * i / 48
        r = 11.2 * mm if (i // 2) % 2 == 0 else 10.2 * mm
        prof.append((r * math.cos(a), r * math.sin(a)))
    obs.append(extrude_poly(prof, 8 * mm, cu, z0=3.5 * mm, name='stator', smooth=True))
    # bell: tube with chamfers
    obs.append(lathe([(13.0 * mm, 4.2 * mm), (13.75 * mm, 4.8 * mm), (13.75 * mm, 15.5 * mm), (13.4 * mm, 16.6 * mm), (12.6 * mm, 17.2 * mm),
                      (10 * mm, 17.2 * mm), (10 * mm, 16.2 * mm), (12.7 * mm, 16.2 * mm), (12.7 * mm, 4.8 * mm), (13.0 * mm, 4.2 * mm)], bellm, n=48, name='bell'))
    # magnets ring hint (dark band inside)
    obs.append(lathe([(12.68 * mm, 5 * mm), (12.68 * mm, 15.8 * mm)], blk, n=48, name='magnets'))
    # top spokes (5) and hub
    obs.append(lathe([(0, 17.2 * mm), (5 * mm, 17.2 * mm), (5 * mm, 15.8 * mm), (0, 15.8 * mm)], bellm, n=32, name='hub'))
    for i in range(5):
        a = 2 * math.pi * i / 5 + 0.3
        obs.append(box(7.5 * mm, 2.6 * mm, 1.3 * mm, bellm, loc=(math.cos(a) * 8 * mm, math.sin(a) * 8 * mm, 16.55 * mm), rot=(0, 0, a), bevel=0.3 * mm))
    obs.append(lathe([(0, 11.5 * mm), (9 * mm, 11.5 * mm), (9 * mm, 11.6 * mm), (0, 11.6 * mm)], cu, n=24, name='statortop'))
    # shaft + circlip
    obs.append(cyl(2.5 * mm, 9 * mm, steel, n=16, loc=(0, 0, 21.5 * mm)))
    obs.append(lathe([(2.5 * mm, 17.2 * mm), (3.6 * mm, 17.2 * mm), (3.6 * mm, 18.2 * mm), (2.5 * mm, 18.2 * mm)], steel, n=20, name='collar'))
    # wires
    cols = [mat('wire_a', srgb('#1a1a1a'), 0, 0.5), mat('wire_b', srgb('#1a1a1a'), 0, 0.5), mat('wire_c', srgb('#1a1a1a'), 0, 0.5)]
    for k in range(3):
        obs.append(cyl(0.7 * mm, 26 * mm, cols[0], n=8, loc=((k - 1) * 1.6 * mm, -24 * mm, 1.2 * mm), rot=(math.pi / 2, 0, 0)))
    ob = merge(obs, 'motor')
    export('motor', [ob])

# ---------------- propellers ----------------
def prop(blades, D_in, P_in, name, chord_max, tip_chord):
    reset()
    pm = mat('prop', srgb('#7cc8ff'), 0.0, 0.35)
    R = D_in * 0.0254 / 2
    hubr = max(0.0065, R * 0.11)
    hubh = 0.0075 if D_in < 8 else 0.011
    P = P_in * 0.0254
    chord = lambda f: (chord_max * (0.55 + 1.6 * f) if f < 0.28 else chord_max * (1 - 0.55 * ((f - 0.28) / 0.72) ** 1.5)) * (1 if f < 0.92 else max(0.35, 1 - (f - 0.92) * 8)) if True else 0
    twist = lambda r: math.atan(P / (2 * math.pi * max(r, 0.003)))
    obs = [lathe([(0, -hubh / 2), (hubr, -hubh / 2), (hubr, hubh / 2), (hubr * 0.6, hubh / 2 + 0.0008), (0, hubh / 2 + 0.0008)], pm, n=28, name='hub')]
    for i in range(blades):
        obs.append(blade(hubr * 0.6, R, chord, twist, pm, n_st=12, t=0.085 if D_in < 8 else 0.1, camber=0.05, name='blade', rot_z=2 * math.pi * i / blades, sweep=0.12 if blades == 3 else 0.05))
    ob = merge(obs, name)
    export(name, [ob], angle=50)

motor()
prop(3, 5.1, 3.6, 'prop3', 0.0175, 0.006)
prop(2, 10, 4.5, 'prop2', 0.024, 0.008)
