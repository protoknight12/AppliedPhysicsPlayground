import sys, json, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
mm = 0.001
def pcb_board(name, size, holes, chips, color='#1f6f3a', thick=1.6, extra=None):
    reset()
    pcb = mat('pcb_' + color, srgb(color), 0.1, 0.45)
    chipm = mat('chip', srgb('#121212'), 0.1, 0.4)
    gold = mat('gold', srgb('#d4a93c'), 1.0, 0.25)
    silver = mat('steel', srgb('#c9ccd0'), 1.0, 0.22)
    obs = [box(size * mm, size * mm, thick * mm, pcb, loc=(0, 0, thick * mm / 2), bevel=0.4 * mm, seg=1)]
    for (x, y) in holes:
        obs.append(lathe([(1.6 * mm, thick * mm + 0.02 * mm), (2.6 * mm, thick * mm + 0.02 * mm), (2.6 * mm, thick * mm + 0.06 * mm), (1.6 * mm, thick * mm + 0.06 * mm)], gold, n=16, name='ring'))
        obs[-1].location = (x * mm, y * mm, 0)
    for (x, y, w, h, z) in chips:
        obs.append(box(w * mm, h * mm, z * mm, chipm, loc=(x * mm, y * mm, thick * mm + z * mm / 2), bevel=0.15 * mm, seg=1))
    if extra: obs += extra(pcb, chipm, gold, silver)
    ob = merge(obs, name); export(name, [ob])

h30 = [(15.25 * sx, 15.25 * sy) for sx in (-1, 1) for sy in (-1, 1)]
h20 = [(10 * sx, 10 * sy) for sx in (-1, 1) for sy in (-1, 1)]
# flight controller 30.5: MCU, gyro, OSD, connectors, USB-C
def fc_extra(pcb, chipm, gold, silver):
    o = [box(9 * mm, 6 * mm, 3 * mm, silver, loc=(0, -17.5 * mm, 1.6 * mm + 1.5 * mm), bevel=0.5 * mm)]
    for i in range(6): o.append(box(5 * mm, 2.5 * mm, 4 * mm, mat('conn_white', srgb('#e9e6dc'), 0, 0.6), loc=((-14 + i * 5.6) * mm, 16 * mm, 3.6 * mm), bevel=0.3 * mm))
    o.append(box(2 * mm, 3 * mm, 0.8 * mm, mat('led_blue', srgb('#2a6bff'), 0, 0.3, emit=srgb('#2a6bff')), loc=(10 * mm, -8 * mm, 2 * mm)))
    return o
pcb_board('fc30', 36, h30, [(0, 0, 10, 10, 1.4), (-8, 7, 3, 3, 1), (8, 6, 5, 5, 1), (6, -8, 4, 3, 1), (-7, -6, 6, 4, 1.2)], color='#1a1a1a', extra=fc_extra)
pcb_board('fc20', 26, h20, [(0, 0, 7, 7, 1.2), (-5, 6, 3, 3, 1), (6, 5, 4, 4, 1)], color='#1a1a1a', extra=lambda *a: [box(8 * mm, 5 * mm, 2.6 * mm, a[3], loc=(0, -12.5 * mm, 2.9 * mm), bevel=0.4 * mm)])
# 4-in-1 ESC: 4 groups of MOSFETs, big capacitor pads, motor pads with solder
def esc_extra(pcb, chipm, gold, silver):
    o = []
    for (sx, sy) in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        for k in range(3): o.append(box(3.2 * mm, 3.2 * mm, 1.1 * mm, chipm, loc=(sx * (8 + k * 3.8) * mm * 0.62 + sx * 2 * mm, sy * 8.5 * mm, 2.15 * mm), bevel=0.1 * mm, seg=1))
        for k in range(3): o.append(box(3 * mm, 2.2 * mm, 0.5 * mm, mat('solder', srgb('#b8bcc0'), 1, 0.3), loc=(sx * 16.5 * mm, sy * (12 + (k - 1) * 3) * mm * 0.95, 1.85 * mm), bevel=0.2 * mm, seg=1))
    o.append(box(10 * mm, 6 * mm, 0.6 * mm, mat('solder', srgb('#b8bcc0'), 1, 0.3), loc=(0, -16 * mm, 1.9 * mm), bevel=0.3 * mm, seg=1))
    return o
pcb_board('esc30', 40, h30, [(0, 0, 6, 6, 1)], color='#203a8f', extra=esc_extra)
pcb_board('esc20', 28, h20, [(0, 0, 4, 4, 1)], color='#203a8f', extra=lambda *a: [box(2.5 * mm, 2.5 * mm, 1 * mm, a[1], loc=(sx * 7 * mm, sy * 7 * mm, 2.1 * mm)) for sx in (-1, 1) for sy in (-1, 1)])

# single ESC: heat-shrunk block with leads
def single_esc():
    reset()
    shrink = mat('shrink_blue', srgb('#2a5fb5'), 0.0, 0.55)
    obs = [box(24 * mm, 45 * mm, 8 * mm, shrink, loc=(0, 0, 4 * mm), bevel=3 * mm, seg=3)]
    for k in range(3): obs.append(rod(((k - 1) * 4 * mm, 22 * mm, 4 * mm), ((k - 1) * 4 * mm, 50 * mm, 4 * mm), 1.1 * mm, mat('wire_black', srgb('#151515'), 0, 0.5), n=8))
    obs.append(rod((-3 * mm, -22 * mm, 4 * mm), (-3 * mm, -55 * mm, 4 * mm), 1.4 * mm, mat('wire_red', srgb('#c01818'), 0, 0.5), n=8))
    obs.append(rod((3 * mm, -22 * mm, 4 * mm), (3 * mm, -55 * mm, 4 * mm), 1.4 * mm, mat('wire_black', srgb('#151515'), 0, 0.5), n=8))
    ob = merge(obs, 'esc_single'); export('esc_single', [ob])
single_esc()

# LiPo body: unit cube with soft corners (scaled per pack in three); label mapped on top/sides
def lipo():
    reset()
    m = mat('battery_wrap', srgb('#202226'), 0.0, 0.5)
    ob = box(1, 1, 1, m, bevel=0.08, seg=3)
    export('lipo', [ob], angle=50)
lipo()
def cell():
    reset()
    wrap = mat('cell_wrap', srgb('#2a7f4f'), 0.0, 0.4)
    nick = mat('steel', srgb('#c9ccd0'), 1.0, 0.22)
    ins = mat('cell_ring', srgb('#efeae0'), 0.0, 0.6)
    r, h = 10.5 * mm, 70 * mm
    obs = [lathe([(0, 0), (r - 1 * mm, 0), (r, 1 * mm), (r, h - 1 * mm), (r - 1 * mm, h), (0, h)], wrap, n=24, name='cell')]
    obs.append(lathe([(0, h + 0.05 * mm), (r - 1.5 * mm, h + 0.05 * mm), (r - 1.5 * mm, h + 0.2 * mm), (0, h + 0.2 * mm)], ins, n=24))
    obs.append(lathe([(0, h + 0.2 * mm), (4 * mm, h + 0.2 * mm), (4 * mm, h + 1 * mm), (0, h + 1 * mm)], nick, n=16))
    ob = merge(obs, 'cell'); export('cell', [ob])
cell()
def xt60():
    reset()
    y = mat('xt60', srgb('#f2c200'), 0.0, 0.45)
    obs = [box(16 * mm, 8 * mm, 16 * mm, y, loc=(0, 0, 0), bevel=1 * mm)]
    obs.append(rod((-3 * mm, -4 * mm, 0), (-3 * mm, -40 * mm, -6 * mm), 2 * mm, mat('wire_red', srgb('#c01818'), 0, 0.5), n=10))
    obs.append(rod((3 * mm, -4 * mm, 0), (3 * mm, -40 * mm, -6 * mm), 2 * mm, mat('wire_black', srgb('#151515'), 0, 0.5), n=10))
    ob = merge(obs, 'xt60'); export('xt60', [ob])
xt60()
def rx():
    reset()
    obs = [box(11 * mm, 18 * mm, 3 * mm, mat('shrink_clear', srgb('#8fb3d9'), 0, 0.3), loc=(0, 0, 1.5 * mm), bevel=1 * mm),
           box(2 * mm, 3 * mm, 0.6 * mm, mat('led_green', srgb('#2bff6a'), 0, 0.3, emit=srgb('#2bff6a')), loc=(2 * mm, 3 * mm, 3.1 * mm))]
    ob = merge(obs, 'rx'); export('rx', [ob])
rx()
def antennas():
    reset()   # T antenna: coax lead + two elements at 90°
    blk = mat('coax', srgb('#121212'), 0, 0.6)
    obs = [rod((0, 0, 0), (0, -45 * mm, 15 * mm), 0.8 * mm, blk, n=8), rod((-31 * mm, -45 * mm, 15 * mm), (31 * mm, -45 * mm, 15 * mm), 1.0 * mm, blk, n=8)]
    ob = merge(obs, 'ant_t'); export('ant_t', [ob])
    reset()  # diversity: two dipoles in heatshrink, V
    obs = [rod((0, 0, 0), (-25 * mm, -40 * mm, 30 * mm), 1.6 * mm, blk, n=8), rod((0, 0, 0), (25 * mm, -40 * mm, 30 * mm), 1.6 * mm, blk, n=8)]
    ob = merge(obs, 'ant_div'); export('ant_div', [ob])
    reset()  # 900 MHz dipole, ~16 cm
    w = mat('ant_white', srgb('#e8e6e0'), 0, 0.6)
    obs = [rod((0, 0, 0), (0, -20 * mm, 10 * mm), 1.0 * mm, blk, n=8), rod((-80 * mm, -20 * mm, 10 * mm), (80 * mm, -20 * mm, 10 * mm), 2.2 * mm, w, n=10)]
    ob = merge(obs, 'ant_900'); export('ant_900', [ob])
    reset()  # bare wire stub
    obs = [rod((0, 0, 0), (0, -30 * mm, 2 * mm), 0.5 * mm, mat('wire_white', srgb('#dddddd'), 0, 0.5), n=6)]
    ob = merge(obs, 'ant_stub'); export('ant_stub', [ob])
antennas()
def gps():
    reset()
    blk = mat('gps_case', srgb('#16181b'), 0.1, 0.4)
    red = mat('alu_color', srgb('#e0472f'), 0.9, 0.3)
    obs = [rod((0, 0, 0), (0, 0, 90 * mm), 4 * mm, mat('carbon', srgb('#1b1d20'), 0.2, 0.35), n=12),
           box(14 * mm, 14 * mm, 6 * mm, red, loc=(0, 0, 3 * mm), bevel=1 * mm),
           lathe([(0, 90 * mm), (24 * mm, 90 * mm), (25 * mm, 93 * mm), (22 * mm, 99 * mm), (12 * mm, 102 * mm), (0, 102.5 * mm)], blk, n=32, name='puck'),
           cyl(3 * mm, 0.6 * mm, mat('gps_arrow', srgb('#d8dde3'), 0, 0.5), n=3, loc=(0, 6 * mm, 102.4 * mm))]
    ob = merge(obs, 'gps'); export('gps', [ob])
gps()
def cameras():
    reset()   # analog FPV camera (19 mm) + VTX + mushroom antenna
    blk = mat('cam_body', srgb('#1a1a1c'), 0.3, 0.4)
    glass = mat('lens', srgb('#10161f'), 0.2, 0.05)
    obs = [box(19 * mm, 18 * mm, 19 * mm, blk, loc=(0, 0, 9.5 * mm), bevel=1.5 * mm),
           cyl(7 * mm, 9 * mm, blk, n=24, loc=(0, 13 * mm, 9.5 * mm), rot=(math.pi / 2, 0, 0)),
           cyl(5.5 * mm, 0.5 * mm, glass, n=24, loc=(0, 17.6 * mm, 9.5 * mm), rot=(math.pi / 2, 0, 0)),
           box(20 * mm, 20 * mm, 3 * mm, mat('pcb', srgb('#1f6f3a'), 0.1, 0.45), loc=(0, -45 * mm, 3 * mm), bevel=0.4 * mm),
           box(18 * mm, 18 * mm, 3 * mm, mat('alu_dark', srgb('#2b2f35'), 0.85, 0.35), loc=(0, -45 * mm, 6 * mm), bevel=0.5 * mm),
           rod((0, -58 * mm, 10 * mm), (0, -80 * mm, 30 * mm), 1.2 * mm, mat('coax', srgb('#121212'), 0, 0.6), n=8),
           sphere(9 * mm, mat('ant_cap', srgb('#3a7bd5'), 0, 0.5), loc=(0, -82 * mm, 34 * mm), scale=(1, 1, 0.7))]
    ob = merge(obs, 'cam_analog'); export('cam_analog', [ob])
    reset()   # digital HD air unit: finned box with fan, camera, two antennas
    alu = mat('alu_dark', srgb('#2b2f35'), 0.85, 0.35)
    obs = [box(19 * mm, 18 * mm, 19 * mm, blk, loc=(0, 0, 9.5 * mm), bevel=1.5 * mm),
           cyl(7.5 * mm, 9 * mm, blk, n=24, loc=(0, 13 * mm, 9.5 * mm), rot=(math.pi / 2, 0, 0)),
           cyl(6 * mm, 0.5 * mm, glass, n=24, loc=(0, 17.6 * mm, 9.5 * mm), rot=(math.pi / 2, 0, 0)),
           box(30 * mm, 30 * mm, 10 * mm, alu, loc=(0, -45 * mm, 5 * mm), bevel=1.5 * mm)]
    for k in range(6): obs.append(box(28 * mm, 1.2 * mm, 3 * mm, alu, loc=(0, (-55 + k * 4) * mm, 11 * mm)))
    for sx in (-1, 1): obs.append(rod((sx * 10 * mm, -60 * mm, 8 * mm), (sx * 25 * mm, -95 * mm, 30 * mm), 1.6 * mm, mat('coax', srgb('#121212'), 0, 0.6), n=8))
    ob = merge(obs, 'cam_digital'); export('cam_digital', [ob])
    reset()   # action camera
    obs = [box(62 * mm, 33 * mm, 44 * mm, mat('cam_body', srgb('#1a1a1c'), 0.3, 0.4), loc=(0, 0, 22 * mm), bevel=4 * mm, seg=3),
           cyl(11 * mm, 6 * mm, mat('cam_body2', srgb('#2a2a2e'), 0.2, 0.4), n=28, loc=(-14 * mm, 18 * mm, 26 * mm), rot=(math.pi / 2, 0, 0)),
           cyl(8 * mm, 0.6 * mm, glass, n=28, loc=(-14 * mm, 21.2 * mm, 26 * mm), rot=(math.pi / 2, 0, 0)),
           box(18 * mm, 1 * mm, 14 * mm, mat('screen', srgb('#0a0d12'), 0.1, 0.1), loc=(14 * mm, 16.6 * mm, 30 * mm))]
    ob = merge(obs, 'cam_action'); export('cam_action', [ob])
    reset()   # 2-axis gimbal hanging under a damper plate
    obs = [box(60 * mm, 60 * mm, 3 * mm, mat('alu_dark', srgb('#2b2f35'), 0.85, 0.35), loc=(0, 0, -1.5 * mm), bevel=1 * mm)]
    for sx in (-1, 1):
        for sy in (-1, 1): obs.append(sphere(5 * mm, mat('damper', srgb('#ff7a2a'), 0, 0.8), loc=(sx * 22 * mm, sy * 22 * mm, -7 * mm)))
    obs += [box(50 * mm, 50 * mm, 3 * mm, mat('alu_dark', srgb('#2b2f35'), 0.85, 0.35), loc=(0, 0, -13 * mm), bevel=1 * mm),
            rod((0, 0, -14 * mm), (0, 0, -30 * mm), 4 * mm, alu, n=12),
            cyl(14 * mm, 12 * mm, mat('gimbal_motor', srgb('#26292e'), 0.8, 0.35), n=28, loc=(0, 0, -36 * mm)),
            box(4 * mm, 40 * mm, 46 * mm, alu, loc=(-36 * mm, 4 * mm, -62 * mm), bevel=1.5 * mm),
            box(70 * mm, 4 * mm, 6 * mm, alu, loc=(-2 * mm, 4 * mm, -40 * mm), bevel=1 * mm),
            cyl(12 * mm, 10 * mm, mat('gimbal_motor', srgb('#26292e'), 0.8, 0.35), n=28, loc=(-30 * mm, 4 * mm, -72 * mm), rot=(0, math.pi / 2, 0)),
            box(50 * mm, 40 * mm, 36 * mm, mat('cam_body', srgb('#1a1a1c'), 0.3, 0.4), loc=(2 * mm, 4 * mm, -72 * mm), bevel=4 * mm, seg=3),
            cyl(12 * mm, 10 * mm, mat('cam_body2', srgb('#2a2a2e'), 0.2, 0.4), n=28, loc=(2 * mm, 28 * mm, -72 * mm), rot=(math.pi / 2, 0, 0)),
            cyl(9 * mm, 0.6 * mm, glass, n=28, loc=(2 * mm, 33.2 * mm, -72 * mm), rot=(math.pi / 2, 0, 0))]
    ob = merge(obs, 'cam_gimbal'); export('cam_gimbal', [ob])
    reset()   # mapping camera: nadir-facing box with big lens
    obs = [box(60 * mm, 60 * mm, 3 * mm, alu, loc=(0, 0, -1.5 * mm), bevel=1 * mm),
           box(78 * mm, 66 * mm, 50 * mm, mat('cam_body', srgb('#1a1a1c'), 0.3, 0.4), loc=(0, 0, -30 * mm), bevel=4 * mm, seg=3),
           cyl(22 * mm, 22 * mm, mat('cam_body2', srgb('#2a2a2e'), 0.2, 0.4), n=32, loc=(0, 0, -64 * mm)),
           cyl(18 * mm, 0.6 * mm, glass, n=32, loc=(0, 0, -75.3 * mm))]
    ob = merge(obs, 'cam_mapping'); export('cam_mapping', [ob])
cameras()
def payload():
    reset()
    obs = [box(1, 1, 1, mat('payload', srgb('#c9a46a'), 0, 0.8), bevel=0.03, seg=2)]
    ob = merge(obs, 'payload'); export('payload', [ob])
payload()
def servo():
    reset()
    b = mat('servo_case', srgb('#1c3f8a'), 0.0, 0.45)
    w = mat('servo_horn', srgb('#eeeeee'), 0, 0.5)
    obs = [box(23 * mm, 12 * mm, 22 * mm, b, loc=(0, 0, 11 * mm), bevel=0.8 * mm), box(32 * mm, 12 * mm, 2 * mm, b, loc=(0, 0, 16 * mm), bevel=0.5 * mm),
           cyl(5.5 * mm, 4 * mm, b, n=20, loc=(-5.5 * mm, 0, 24 * mm)), cyl(1.6 * mm, 3 * mm, mat('gold', srgb('#d4a93c'), 1.0, 0.25), n=10, loc=(-5.5 * mm, 0, 27 * mm)),
           box(4 * mm, 20 * mm, 1.6 * mm, w, loc=(-5.5 * mm, 6 * mm, 28.5 * mm), bevel=0.6 * mm)]
    ob = merge(obs, 'servo'); export('servo', [ob])
servo()
def standoff():
    reset()
    ob = cyl(2.5 * mm, 1, mat('nylon', srgb('#1a1a1a'), 0, 0.5), n=6, loc=(0, 0, 0.5))
    export('standoff', [ob])
standoff()
