import sys, json, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
ANCH = {}
def t3(p): return [round(p[0], 5), round(p[2], 5), round(-p[1], 5)]
AF = naca(t=0.11, mm=0.03, p=0.4, n=12)
AF_SYM = naca(t=0.09, mm=0.0, p=0.4, n=8)

def wing(stations, m, af=AF, name='wing'):
    """stations: list of (x, y_le, chord, z, twist_deg); airfoil in Y-Z plane, chord along -Y."""
    secs = []
    for (x, yle, c, z, tw) in stations:
        t = math.radians(tw); sec = []
        for (u, v) in af:
            py, pz = -u * c, v * c
            # twist about the leading edge
            yy = py * math.cos(t) - pz * math.sin(t); zz = py * math.sin(t) + pz * math.cos(t)
            sec.append((x, yle + yy, z + zz))
        secs.append(sec)
    return loft(secs, m, name=name)

def tapered(span, c_root, c_tip, y_le, z, sweep=0.0, dihedral=0.0, m=None, af=AF, n=3, tw_tip=-1.5, name='wing'):
    st = []
    for k in range(-n, n + 1):
        f = abs(k) / n; x = k / n * span / 2
        st.append((x, y_le - sweep * f, c_root + (c_tip - c_root) * f, z + abs(x) * math.tan(math.radians(dihedral)), tw_tip * f))
    return wing(st, m, af, name)

def fin(y_le, c_root, c_tip, h, x, z, sweep, m, name='fin'):
    secs = []
    for f in (0, 1):
        c = c_root + (c_tip - c_root) * f; yl = y_le - sweep * f
        secs.append([(x + v * c, yl - u * c, z + h * f) for (u, v) in AF_SYM])
    return loft(secs, m, name=name)

def fuselage(sections, m, n=16, name='fuse'):
    """sections: (y, width, height, zc); superellipse cross-sections."""
    secs = []
    for (y, w, h, zc) in sections:
        sec = []
        for k in range(n):
            a = 2 * math.pi * k / n; c, s = math.cos(a), math.sin(a)
            ex = 2.6
            x = w / 2 * math.copysign(abs(c) ** (2 / ex), c); z = zc + h / 2 * math.copysign(abs(s) ** (2 / ex), s)
            sec.append((x, y, z))
        secs.append(sec)
    # close the nose/tail with tiny end sections
    return loft(secs, m, name=name)

def gear_trainer(obs, y, zb, half, rub, wire):
    for s in (-1, 1):
        obs.append(rod((0, y, zb), (s * half, y + 0.01, zb - 0.1), 0.0018, wire, n=8))
        obs.append(lathe([(0.0, -0.007), (0.032, -0.007), (0.036, 0), (0.032, 0.007), (0, 0.007)], rub, n=20, loc=(s * (half + 0.01), y + 0.01, zb - 0.1), rot=(0, math.pi / 2, 0)))

def plane(name, kind):
    reset()
    foam = mat('foam_main', srgb('#eceff1'), 0.0, 0.75)
    trim = mat('foam_trim', srgb('#e0472f'), 0.0, 0.6)
    dark = mat('foam_dark', srgb('#2b2f35'), 0.0, 0.7)
    glass = mat('canopy', srgb('#18222e'), 0.2, 0.08)
    carbon = mat('carbon', srgb('#1b1d20'), 0.2, 0.35)
    rub = mat('rubber', srgb('#111111'), 0.0, 0.85)
    wire = mat('steel', srgb('#c9ccd0'), 1.0, 0.22)
    obs = []; A = {}
    G = {}
    def put(g, o): G.setdefault(g, []).append(o)
    if kind == 'trainer':
        span, c, zw = 1.2, 0.2, 0.068
        put('wing', tapered(span, c, c, 0, zw, 0, 3, foam, n=3, name='wing'))
        put('wing', tapered(span * 0.98, 0.045, 0.045, -c + 0.045, zw - 0.002, 0, 3, trim, n=3, af=AF_SYM, name='ail'))  # trailing-edge stripe
        put('fuse', fuselage([(0.335, 0.075, 0.075, 0.0), (0.3, 0.085, 0.09, 0.003), (0.2, 0.095, 0.11, 0.008), (0.0, 0.092, 0.115, 0.012), (-0.2, 0.07, 0.085, 0.018), (-0.45, 0.042, 0.055, 0.024), (-0.64, 0.016, 0.03, 0.03), (-0.66, 0.004, 0.012, 0.03)], foam))
        put('fuse', fuselage([(0.36, 0.0, 0.0, 0.0), (0.355, 0.03, 0.03, 0), (0.345, 0.07, 0.07, 0), (0.335, 0.076, 0.076, 0)], dark, name='cowl'))
        put('fuse', sphere(0.06, glass, loc=(0, 0.13, 0.055), scale=(0.65, 1.6, 0.55)))
        put('tail', tapered(0.42, 0.11, 0.08, -0.52, 0.03, 0.02, 0, foam, af=AF_SYM, n=1, tw_tip=0, name='hstab'))
        put('tail', tapered(0.42, 0.04, 0.03, -0.59, 0.0302, 0.0, 0, trim, af=AF_SYM, n=1, tw_tip=0, name='elev'))
        put('tail', fin(-0.53, 0.13, 0.07, 0.15, 0, 0.035, 0.07, trim))
        gear_trainer(G.setdefault('fuse', []), 0.21, -0.045, 0.13, rub, wire)
        put('fuse', rod((0, -0.6, 0.02), (0, -0.62, -0.03), 0.0012, wire, n=6))
        KIT = [('fuse', 'fuselage', None, []), ('wing', 'wing', 'glue', [(0, -0.06, zw + 0.012), (0, 0.06 - c, zw + 0.012)]), ('tail', 'tail feathers', 'glue', [(0, -0.5, 0.045), (0, -0.56, 0.045)])]
        A = dict(motor={'pos': t3((0, 0.345, 0)), 'dir': t3((0, 1, 0))}, batt={'a': t3((0, 0.24, -0.01)), 'b': t3((0, -0.04, -0.01))}, fc=t3((0, -0.05, 0.0)), rx=t3((0, -0.1, 0.0)), ant=t3((0, -0.2, 0.05)), gps=t3((0, -0.02, zw + 0.02)), cam=t3((0, 0.3, 0.05)),
                 servos=[t3((-0.3, -0.12, zw + 0.01)), t3((0.3, -0.12, zw + 0.01)), t3((0, -0.2, -0.01))], esc=t3((0, 0.25, -0.03)), bottom=-0.18, tractor=True)
    elif kind == 'flying':
        span = 0.9
        put('wing', tapered(span, 0.34, 0.11, 0, 0.0, 0.2, 1, foam, n=3, tw_tip=-3, name='wing'))
        put('wing', tapered(span * 0.94, 0.06, 0.04, -0.28, 0.003, -0.01, 1, trim, af=AF_SYM, n=3, tw_tip=-3, name='elevons'))
        put('fuse', fuselage([(0.2, 0.0, 0.0, 0.01), (0.19, 0.05, 0.04, 0.012), (0.14, 0.085, 0.065, 0.016), (0.0, 0.09, 0.07, 0.016), (-0.18, 0.07, 0.05, 0.012), (-0.25, 0.04, 0.03, 0.01)], dark))
        put('fuse', sphere(0.04, glass, loc=(0, 0.1, 0.045), scale=(0.7, 1.3, 0.5)))
        for s in (-1, 1): put('fins', fin(-0.2 - 0.02, 0.12, 0.06, 0.09, s * span / 2 + s * 0.0, 0.008, 0.06, trim))
        KIT = [('wing', 'wing', None, []), ('fuse', 'centre pod', 'glue', [(0.03, 0.0, 0.06), (-0.03, -0.1, 0.05)]), ('fins', 'winglets', 'glue', [(-span / 2, -0.24, 0.02), (span / 2, -0.24, 0.02)])]
        A = dict(motor={'pos': t3((0, -0.265, 0.01)), 'dir': t3((0, -1, 0))}, batt={'a': t3((0, 0.16, 0.012)), 'b': t3((0, -0.06, 0.012))}, fc=t3((0, -0.05, 0.02)), rx=t3((0, -0.12, 0.02)), ant=t3((0, -0.18, 0.03)), gps=t3((0, -0.1, 0.04)), cam=t3((0, 0.17, 0.02)),
                 servos=[t3((-0.18, -0.22, 0.01)), t3((0.18, -0.22, 0.01))], esc=t3((0, -0.2, 0.01)), bottom=-0.04, tractor=False)
    elif kind in ('lr', 'vtol16', 'vtol24'):
        P = {'lr': dict(span=1.8, c=0.2, nose=0.46, rear=-0.3, mot=-0.32, bx=0.2, by0=-0.05, by1=-0.88, sy=-0.78, ss=0.42, pw=0.11, ph=0.12),
             'vtol16': dict(span=1.6, c=0.206, nose=0.4, rear=-0.31, mot=-0.33, bx=0.32, by0=0.32, by1=-0.88, sy=-0.78, ss=0.64, pw=0.12, ph=0.13),
             'vtol24': dict(span=2.4, c=0.26, nose=0.52, rear=-0.4, mot=-0.42, bx=0.48, by0=0.46, by1=-1.2, sy=-1.08, ss=0.96, pw=0.15, ph=0.16)}[kind]
        span, c, zw = P['span'], P['c'], 0.045
        put('wing', tapered(span, c, c * 0.7, 0, zw, 0.02, 2, foam, n=3, name='wing'))
        put('wing', tapered(span * 0.97, c * 0.25, c * 0.18, -c * 0.75, zw - 0.001, 0.02 * 0.97, 2, trim, af=AF_SYM, n=3, name='ail'))
        pw, ph = P['pw'], P['ph']
        put('fuse', fuselage([(P['nose'], 0.0, 0.0, 0.0), (P['nose'] - 0.02, pw * 0.5, ph * 0.5, 0), (P['nose'] - 0.1, pw * 0.9, ph * 0.9, 0.005), (0.1, pw, ph, 0.01), (-0.1, pw * 0.95, ph * 0.95, 0.012), (P['rear'] + 0.04, pw * 0.6, ph * 0.6, 0.012), (P['rear'], pw * 0.35, ph * 0.35, 0.012)], foam))
        put('fuse', sphere(0.06, glass, loc=(0, P['nose'] - 0.09, ph * 0.38), scale=(0.75, 1.5, 0.5)))
        lift = []; boomScrews = {}
        for bi, s in enumerate((-1, 1)):
            x = s * P['bx']
            boomScrews[bi] = [(x, -0.02, zw + 0.004), (x, -c * 0.55, zw + 0.004)]
            put('boom%d' % bi, rod((x, P['by0'], zw - 0.005), (x, P['by1'], zw - 0.005), 0.009 if kind != 'vtol24' else 0.012, carbon, n=14))
            put('boom%d' % bi, fin(P['sy'] - 0.01, 0.13, 0.08, 0.14 if kind != 'vtol24' else 0.18, x, zw, 0.06, trim))
            if kind != 'lr':
                ly = {'vtol16': (0.27, -0.39), 'vtol24': (0.385, -0.535)}[kind]
                for yy in ly:
                    put('boom%d' % bi, cyl(0.022, 0.006, mat('alu_color', srgb('#3a7bd5'), 0.9, 0.3), n=20, loc=(x, yy, zw + 0.006)))
                    lift.append(t3((x, yy, zw + 0.009)))
        put('tail', tapered(P['ss'] + 0.02, 0.12, 0.12, P['sy'], zw + 0.12 if kind == 'lr' else zw + 0.13, 0, 0, foam, af=AF_SYM, n=1, tw_tip=0, name='hstab'))
        ty = zw + 0.12 if kind == 'lr' else zw + 0.13
        KIT = [('fuse', 'fuselage', None, []), ('wing', 'wing', 'glue', [(0, 0.0, zw + 0.02), (0, -c * 0.6, zw + 0.018)]), ('boom0', 'tail boom', 'hex20', boomScrews[0]), ('boom1', 'tail boom', 'hex20', boomScrews[1]), ('tail', 'stabiliser', 'glue', [(-P['bx'], P['sy'] + 0.05, ty + 0.01), (P['bx'], P['sy'] + 0.05, ty + 0.01)])]
        A = dict(motor={'pos': t3((0, P['mot'] + 0.005, 0.012)), 'dir': t3((0, -1, 0))}, batt={'a': t3((0, P['nose'] - 0.1, -0.01)), 'b': t3((0, -0.06, -0.01))}, fc=t3((0, -0.04, 0.01)), rx=t3((0, -0.1, 0.01)), ant=t3((0, -0.2, ph * 0.5)), gps=t3((0, -0.05, ph * 0.5)), cam=t3((0, P['nose'] - 0.02, 0.0)),
                 servos=[t3((-span * 0.3, -c * 0.6, zw + 0.01)), t3((span * 0.3, -c * 0.6, zw + 0.01)), t3((-P['bx'], P['sy'] + 0.1, zw + 0.01)), t3((P['bx'], P['sy'] + 0.1, zw + 0.01))], esc=t3((0, P['rear'] + 0.08, 0.01)), bottom=-ph / 2 - 0.01, tractor=False, lift=lift)
        if kind == 'lr':
            A['batt'] = {'a': t3((0, 0.34, -0.01)), 'b': t3((0, -0.04, -0.01))}
        else:
            A['batt'] = {'a': t3((0, -0.3 * -1, -0.01)), 'b': t3((0, -0.06, -0.01))} if kind == 'vtol16' else {'a': t3((0, 0.4, -0.01)), 'b': t3((0, -0.08, -0.01))}
    elif kind == 'glider':
        span = 2.0
        st = [(-1.0, -0.035, 0.14, 0.03 + 1.0 * 0.07, -2), (-0.5, -0.008, 0.21, 0.03 + 0.5 * 0.05, -1), (0, 0, 0.24, 0.03, 0), (0.5, -0.008, 0.21, 0.03 + 0.5 * 0.05, -1), (1.0, -0.035, 0.14, 0.03 + 1.0 * 0.07, -2)]
        put('wing', wing(st, foam))
        put('fuse', fuselage([(0.44, 0.0, 0.0, 0.0), (0.43, 0.035, 0.035, 0), (0.38, 0.055, 0.065, 0.002), (0.15, 0.06, 0.075, 0.006), (0.0, 0.055, 0.07, 0.01), (-0.3, 0.032, 0.04, 0.02), (-0.9, 0.016, 0.022, 0.03), (-1.0, 0.006, 0.01, 0.03)], foam))
        put('fuse', sphere(0.05, glass, loc=(0, 0.2, 0.035), scale=(0.6, 1.9, 0.5)))
        put('tail', fin(-0.88, 0.12, 0.08, 0.17, 0, 0.03, 0.06, trim))
        put('tail', tapered(0.42, 0.09, 0.06, -0.93, 0.2, 0.02, 0, trim, af=AF_SYM, n=1, tw_tip=0, name='hstab'))
        KIT = [('fuse', 'fuselage', None, []), ('wing', 'wing', 'glue', [(0, 0.05, 0.075), (0, -0.12, 0.07)]), ('tail', 'tail feathers', 'glue', [(0, -0.86, 0.2), (0, -0.9, 0.06)])]
        A = dict(motor={'pos': t3((0, 0.43, 0)), 'dir': t3((0, 1, 0))}, batt={'a': t3((0, 0.32, -0.005)), 'b': t3((0, -0.02, -0.005))}, fc=t3((0, 0.0, 0.0)), rx=t3((0, -0.08, 0.0)), ant=t3((0, -0.25, 0.02)), gps=t3((0, 0.05, 0.035)), cam=t3((0, 0.38, 0.03)),
                 servos=[t3((-0.45, -0.15, 0.06)), t3((0.45, -0.15, 0.06)), t3((-0.01, -0.12, -0.01)), t3((0.01, -0.12, -0.01))], esc=t3((0, 0.33, -0.02)), bottom=-0.04, tractor=True)
    for o in obs: put('fuse', o)
    cen = export_groups(name, G, angle=40)
    A['kit'] = [{'node': n, 'label': lab, 'tool': tool, 'screws': [t3(p) for p in pts], 'dir': t3((0, 0, 1)), 'c': cen.get(n)} for (n, lab, tool, pts) in KIT if n in G]
    ANCH[name] = A

plane('w_trainer', 'trainer')
plane('w_flying', 'flying')
plane('w_lr', 'lr')
plane('w_glider', 'glider')
plane('v_16', 'vtol16')
plane('v_24', 'vtol24')
json.dump(ANCH, open(os.path.join(OUT, 'anchors_planes.json'), 'w'), indent=0)

# ---------------- flying field props ----------------
def tree():
    reset()
    bark = mat('bark', srgb('#5a4330'), 0, 0.9); leaf = mat('leaves', srgb('#3f6f2e'), 0, 0.85)
    obs = [cyl(0.18, 3.0, bark, n=8, loc=(0, 0, 1.5), r2=0.1)]
    for (x, y, z, r) in ((0, 0, 3.6, 1.6), (0.7, 0.3, 3.0, 1.1), (-0.6, -0.4, 3.1, 1.2), (0.1, -0.6, 4.3, 1.0), (-0.3, 0.6, 4.0, 1.0)):
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
        for v in bm.verts: v.co *= 1 + 0.12 * math.sin(v.co.x * 7 + v.co.y * 5)
        xf(bm, (x, y, z)); obs.append(link(bm, 'leaf', leaf, smooth=False))
    ob = merge(obs, 'tree'); export('tree', [ob], angle=20)
tree()
def pine():
    reset()
    bark = mat('bark', srgb('#5a4330'), 0, 0.9); leaf = mat('needles', srgb('#2c5a32'), 0, 0.85)
    obs = [cyl(0.15, 1.2, bark, n=7, loc=(0, 0, 0.6))]
    for k in range(4): obs.append(cyl(1.6 - k * 0.33, 1.6, leaf, n=9, loc=(0, 0, 1.4 + k * 1.05), r2=0.05))
    ob = merge(obs, 'pine'); export('pine', [ob], angle=20)
pine()
def gate():
    reset()
    m = mat('gate', srgb('#ff6a2a'), 0, 0.6); post = mat('bench_steel', srgb('#3a4048'), 0.7, 0.45)
    obs = []
    pts = [(math.cos(math.pi * k / 16) * 0.8, math.sin(math.pi * k / 16) * 0.8 + 0.9) for k in range(17)]
    for a, b in zip(pts, pts[1:]): obs.append(rod((a[0], 0, a[1]), (b[0], 0, b[1]), 0.05, m, n=10))
    for s in (-1, 1): obs.append(rod((s * 0.8, 0, 0), (s * 0.8, 0, 0.9), 0.05, m, n=10)); obs.append(box(0.3, 0.3, 0.04, post, loc=(s * 0.8, 0, 0.02)))
    ob = merge(obs, 'gate'); export('gate', [ob])
gate()
def pad():
    reset()
    obs = [cyl(1.0, 0.02, mat('pad', srgb('#2b2f35'), 0, 0.8), n=40, loc=(0, 0, 0.01)), cyl(0.85, 0.022, mat('pad_ring', srgb('#ffc857'), 0, 0.6), n=40, loc=(0, 0, 0.011)), cyl(0.78, 0.024, mat('pad', srgb('#2b2f35'), 0, 0.8), n=40, loc=(0, 0, 0.012))]
    for s in (-1, 1): obs.append(box(0.1, 0.8, 0.026, mat('pad_ring', srgb('#ffc857'), 0, 0.6), loc=(s * 0.22, 0, 0.013)))
    obs.append(box(0.44, 0.1, 0.026, mat('pad_ring', srgb('#ffc857'), 0, 0.6), loc=(0, 0, 0.013)))
    ob = merge(obs, 'pad'); export('pad', [ob])
pad()
