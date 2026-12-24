"""Scenery built from the mesh kit. Every function returns a Mesh standing on z = 0 around the origin."""
import numpy as np
from mesh import (TAU, Mesh, ball, between, blades, box, cone, cyl, join, lathe, leaves, rgb, rock, tube)

A = np.array
OAK = [rgb(c) for c in ("#1f3d14", "#35601d", "#568428", "#86a83c")]
OAK2 = [rgb(c) for c in ("#26421a", "#4a6b20", "#7a9030", "#b0a83e")]
JUNGLE = [rgb(c) for c in ("#12361d", "#1f5a2a", "#3b8534", "#7db045")]
PINE = [rgb(c) for c in ("#12291c", "#1d4329", "#2f6037", "#54814a")]
AUTUMN = [rgb(c) for c in ("#5a2410", "#99401a", "#cf7424", "#eeb03c")]
WOOD, WOOD2, DARKWOOD = rgb("#7a5432"), rgb("#9a7146"), rgb("#4a3220")
STONE, STONE2, SANDSTONE = rgb("#8d8a86"), rgb("#6c6a6b"), rgb("#c2ae83")
GOLD, IRON, BONE = rgb("#f2b632"), rgb("#4a4b54"), rgb("#e4dabd")
FIRE = (0, .5, 1)


def tree(r, rng, colors=OAK, h=None, sym=1, dense=1.0):
    h = h or r * 1.5
    n = int(1500 * dense * (r / .25) ** 1.3)
    crown = leaves((0, 0, h - r * .3), r * .95, n, .021 + r * .045, colors, rng, sway=.75, sym=sym)
    core = ball(r * .72, colors[0] * .8, 2, (0, .6, 0)).scale(1, 1, .7).move(z=h - r * .35)
    trunk = cyl(r * .13, h * .8, DARKWOOD, 7)
    if sym == 1:      # a few lobes break the round silhouette
        for _ in range(4):
            a = rng.uniform(0, TAU)
            crown = join([crown, leaves((np.cos(a) * r * .55, np.sin(a) * r * .55, h - r * rng.uniform(.2, .6)), r * .5, n // 6, .02 + r * .04, colors, rng)])
    else:
        a0 = .4
        for k in range(sym):
            a = a0 + TAU * k / sym
            crown = join([crown, leaves((0, 0, 0), r * .45, n // 8, .02 + r * .04, colors, np.random.default_rng(5)).rot(TAU * k / sym).move(np.cos(a) * r * .6, np.sin(a) * r * .6, h - r * .5)])
    return join([crown, core, trunk])


def pine(r, rng, colors=PINE, snow=False, h=None):
    """Conifer: tiers of drooping needles, a star shape from above."""
    h = h or r * 2.7
    parts = [cyl(r * .09, h * .5, DARKWOOD, 6)]
    tiers = 6
    for t in range(tiers):
        k = t / (tiers - 1)
        rr, z = r * (1 - k * .84), h * (.2 + .72 * k)
        n = int(11 - k * 4)
        off = rng.uniform(0, TAU)
        for i in range(n):
            a = off + TAU * i / n + rng.uniform(-.12, .12)
            L = rr * rng.uniform(.85, 1.1)
            w = rr * .34
            d, p = A([np.cos(a), np.sin(a), 0]), A([-np.sin(a), np.cos(a), 0])
            up = A([0, 0, 1.])
            tip, root = d * L - up * r * .16, up * r * .22
            mid = d * L * .55 + up * r * .08
            v = [root, mid + p * w * .55 - up * r * .1, tip, mid - p * w * .55 - up * r * .1, mid]
            c = colors[1 + int(k * 1.99)] * rng.uniform(.8, 1.2)
            col = A([c * .5, c * .8, c * 1.3, c * .8, c * 1.1])
            if snow:
                s = rgb("#fbfdff")
                col = A([s, col[1] * .8 + s * .12, s, col[3] * .5 + s * .4, s])
            parts.append(Mesh(A(v) + [0, 0, z], [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], np.clip(col, 0, 1), (0, .25 + .35 * k, 0)))
    return join(parts)


def palm(r, rng, h=None):
    h = h or r * 1.5
    bend = A([rng.uniform(-.2, .2), rng.uniform(-.2, .2)]) * r
    pts = [(bend[0] * t * t, bend[1] * t * t, h * t) for t in np.linspace(0, 1, 7)]
    parts = [tube(pts, np.linspace(r * .12, r * .07, 7), rgb("#8d6d46"), 7)]
    top = A(pts[-1])
    n = 10
    for i in range(n):
        a = TAU * i / n + rng.uniform(-.15, .15)
        L = r * rng.uniform(.85, 1.12)
        d, p = A([np.cos(a), np.sin(a), 0]), A([-np.sin(a), np.cos(a), 0])
        c = rgb("#5f9a35") * rng.uniform(.75, 1.25)
        m = 11
        spine = [top + d * L * t + A([0, 0, 1]) * (r * (.28 * np.sin(t * 2.2) - .5 * t * t)) for t in np.linspace(0, 1, m)]
        for k in range(1, m):
            t = k / (m - 1)
            w = r * .27 * np.sin(np.pi * min(t * .85 + .12, 1)) + .004
            for sg in (1, -1):
                q0, q1 = spine[k - 1], spine[k]
                tipv = q1 + p * sg * w + d * w * .5 - A([0, 0, 1]) * w * .45
                cc = np.clip(A([c * .7, c * 1.15, c]) * (1 + .25 * (k % 2)), 0, 1)
                parts.append(Mesh([q0, tipv, q1], [[0, 1, 2]], cc, (0, .35 + .6 * t, 0)))
    for i in range(3):
        a = TAU * i / 3
        parts.append(ball(r * .07, rgb("#6b4423"), 1).move(top[0] + np.cos(a) * r * .09, top[1] + np.sin(a) * r * .09, top[2] - r * .03))
    return join(parts)


def dead_tree(r, rng, c=rgb("#5b5145")):
    parts = [tube([(0, 0, 0), (.02 * r, .05 * r, r * .7), (0, 0, r * 1.2)], [r * .13, r * .09, r * .05], c)]
    for i in range(8):
        a = TAU * i / 8 + rng.uniform(-.3, .3)
        z = r * rng.uniform(.5, 1.15)
        p1 = A([np.cos(a) * r * .5, np.sin(a) * r * .5, z + r * .2])
        parts.append(between((0, 0, z), p1, r * .055, r * .03, c, 5))
        for s in (-.5, .5):
            b = a + s
            parts.append(between(p1, p1 + A([np.cos(b), np.sin(b), .3]) * r * .42, r * .028, r * .006, c * 1.15, 4))
    return join(parts)


def bush(r, rng, colors=OAK):
    return join([leaves((0, 0, r * .2), r, int(260 * (r / .1)), .022, colors, rng, sway=.4), ball(r * .7, colors[0], 1).scale(1, 1, .6)])


def flowers(n, spread, rng, colors=("#f4e04d", "#f7f4ea", "#d9534f", "#9a6fd0"), size=.014):
    parts = []
    for _ in range(n):
        p = rng.normal(size=2) * spread
        c = rgb(colors[rng.integers(len(colors))])
        z = rng.uniform(.05, .085)
        s = size * rng.uniform(.8, 1.4)
        for k in range(5):
            a = TAU * k / 5
            parts.append(Mesh([(0, 0, 0), (np.cos(a - .5) * s, np.sin(a - .5) * s, .003), (np.cos(a) * s * 1.5, np.sin(a) * s * 1.5, .001), (np.cos(a + .5) * s, np.sin(a + .5) * s, .003)],
                              [[0, 1, 2], [0, 2, 3]], c * (.85 + .15 * (k % 2)), (0, .4, 0)).move(p[0], p[1], z))
        parts.append(ball(s * .45, rgb("#f0b429"), 1, (0, .4, 0)).move(p[0], p[1], z + .003))
    return join(parts)


def stones(n, spread, size, c, rng, flat=.6):
    return join([rock(size * rng.uniform(.5, 1.4), c, rng, 1, flat).move(*(rng.normal(size=2) * spread), 0) for _ in range(n)])


# --- buildings --------------------------------------------------------------------------------

def gable(sx, sy, h, z, c, rng, rows=6, over=.02):
    """Pitched roof along x, laid as rows of slightly uneven shingles."""
    parts = []
    for side in (1, -1):
        cols = max(4, int(sx / .035))
        for r in range(rows):
            t0, t1 = r / rows, (r + 1.25) / rows
            y0, y1 = (sy / 2 + over) * (1 - t0), (sy / 2 + over) * max(1 - t1, -.02)
            z0, z1 = z + h * t0 + .008, z + h * min(t1, 1.02)
            for k in range(cols):
                x0 = -sx / 2 - over + (sx + 2 * over) * k / cols
                x1 = x0 + (sx + 2 * over) / cols * .94
                cc = c * rng.uniform(.72, 1.22)
                v = [(x0, side * y0, z0), (x1, side * y0, z0), (x1, side * y1, z1), (x0, side * y1, z1)]
                parts.append(Mesh(v, [[0, 1, 2], [0, 2, 3]] if side < 0 else [[0, 2, 1], [0, 3, 2]], np.clip(cc, 0, 1)))
    parts.append(box(sx + 2 * over, .022, .016, c * .6).move(z=z + h))
    return join(parts)


def house(sx, sy, rng, roof=rgb("#a8452c"), wall=rgb("#d9c7a0"), h=.13):
    parts = [box(sx, sy, h, wall), gable(sx, sy, sy * .55, h, roof, rng)]
    parts += [box(.012, sy + .004, h, DARKWOOD).move(x) for x in (-sx / 2, 0, sx / 2)]
    parts.append(box(.04, .04, sy * .55 + .08, STONE2, .004).move(sx * .28, sy * .16, h))
    parts.append(box(.022, .022, .002, rgb("#1a1412")).move(sx * .28, sy * .16, h + sy * .55 + .08))
    for x in (-sx * .25, sx * .25):
        for s in (1, -1):
            parts.append(box(.035, .006, .035, rgb("#ffcf6b"), m=(0, 0, .8)).move(x, s * (sy / 2 + .004), h * .35))
    return join(parts)


def tower(r, h, c, rng, roof=None, crown=True):
    parts = []
    n = 14
    rows = max(4, int(h / .06))
    for k in range(rows):
        parts.append(cyl(r * (1.02 if k % 2 else 1), h / rows, c * rng.uniform(.88, 1.08), n).move(z=h * k / rows))
    if roof is not None:
        parts.append(lathe([(r * 1.25, h), (r * .75, h + r * .9), (.004, h + r * 2.3)], roof, 18, smooth=False))
        for i in range(18):
            a = TAU * i / 18
            parts.append(between((np.cos(a) * r * 1.25, np.sin(a) * r * 1.25, h + .003), (0, 0, h + r * 2.3), .005, .001, roof * .6, 4))
    elif crown:
        parts.append(cyl(r * 1.12, .02, c * .8, n).move(z=h))
        parts.append(cyl(r * .86, .002, c * .5, n).move(z=h + .021))
        for i in range(8):
            a = TAU * i / 8
            parts.append(box(r * .34, r * .42, .05, c * 1.1, .006).move(r * .98).rot(a).move(z=h + .02))
    return join(parts)


def flag(h, c, rng, w=.13):
    parts = [cyl(.007, h, WOOD, 6), ball(.013, GOLD, 1).move(z=h)]
    n = 8
    v, col, m = [], [], []
    for i in range(n + 1):
        t = i / n
        y = .02 * np.sin(t * 7)
        for z in (h - .01, h - .09):
            v.append((t * w, y + (.018 if z < h - .05 else 0), z))
            col.append(c * (1.1 + .35 * np.cos(t * 7)))
            m.append((0, .3 + .7 * t, 0))
    f = [[2 * i, 2 * i + 1, 2 * i + 3] for i in range(n)] + [[2 * i, 2 * i + 3, 2 * i + 2] for i in range(n)]
    parts.append(Mesh(v, f, np.clip(col, 0, 1), m))
    return join(parts)


def tent(s, c, rng):
    n, parts = 8, []
    for i in range(n):
        a0, a1 = TAU * i / n, TAU * (i + 1) / n
        cc = c if i % 2 else rgb("#e8dcc0")
        parts.append(Mesh([(np.cos(a0) * s, np.sin(a0) * s, 0), (np.cos(a1) * s, np.sin(a1) * s, 0), (np.cos((a0 + a1) / 2) * s * .42, np.sin((a0 + a1) / 2) * s * .42, s * .55), (0, 0, s * 1.05)],
                          [[0, 1, 2], [0, 2, 3], [1, 3, 2]], np.clip(cc * A([[.8], [.8], [1], [1.1]]), 0, 1), (0, .1, 0)))
        parts.append(between((np.cos(a0) * s, np.sin(a0) * s, .01), (np.cos(a0) * s * 1.35, np.sin(a0) * s * 1.35, 0), .004, .004, BONE, 4))
    parts.append(ball(s * .07, GOLD, 1).move(z=s * 1.06))
    parts.append(Mesh([(s * .93, -.05 * s, .004), (s * .93, .3 * s, .004), (s * .3, .1 * s, s * .62)], [[0, 1, 2]], rgb("#2a1b12")).move(z=.012))
    return join(parts)


def flame(r, h, rng, blue=False, n=26):
    cols = [rgb(c) for c in (("#ff5a10", "#ff9a1f", "#ffd34d", "#fff3b0") if not blue else ("#1d5bff", "#22b7ff", "#7df0ff", "#eaffff"))]
    parts = [ball(r * .5, cols[3], 2, (0, .3, 1)).scale(1, 1, 1.3).move(z=r * .5)]
    for i in range(n):
        a, k = rng.uniform(0, TAU), rng.uniform(0, 1) ** .6
        x, y = np.cos(a) * r * k, np.sin(a) * r * k
        parts.append(cone(r * .24 * (1.3 - k), h * (1.15 - k) * rng.uniform(.7, 1.2), cols[int((1 - k) * 3.2)], 5, (0, .8, 1)).move(x, y, 0))
    return join(parts)


def campfire(r, rng, logs=7):
    parts = [rock(r * .24, STONE2 * rng.uniform(.8, 1.2), rng, 1).move(np.cos(a) * r, np.sin(a) * r, .01) for a in np.linspace(0, TAU, 11)[:-1]]
    parts.append(cyl(r * .85, .006, rgb("#1d1512"), 16))
    parts += [between((np.cos(a) * r * .8, np.sin(a) * r * .8, .015), (-np.cos(a) * r * .12, -np.sin(a) * r * .12, r * .5), r * .1, r * .08, WOOD * .7, 6) for a in np.linspace(0, TAU, logs + 1)[:-1]]
    parts.append(flame(r * .52, r * 1.2, rng))
    return join(parts)


def brazier(r, rng, c=IRON, blue=False, h=.16):
    parts = [lathe([(r * .7, 0), (r * .3, h * .3), (r * .25, h * .6), (r, h), (r * 1.08, h + .012), (r * .86, h + .012), (r * .7, h - .01)], c, 14),
             cyl(r * .85, .004, rgb("#ff7a1a") if not blue else rgb("#2a9dff"), 14, (0, 0, 1)).move(z=h - .005), flame(r * .72, r * 1.9, rng, blue, 18).move(z=h)]
    return join(parts)


def torch(rng, h=.1):
    return join([between((0, 0, 0), (.0, 0, h), .009, .012, DARKWOOD, 6), flame(.028, .07, rng, n=10).move(z=h)])


def column(r, h, c, rng, broken=False):
    h = h * (rng.uniform(.3, .65) if broken else 1)
    parts = [box(r * 3, r * 3, r * .5, c * .9, .008), cyl(r * 1.3, r * .4, c, 16).move(z=r * .5),
             lathe([(r, r * .9), (r * .86, h)], c * 1.02, 32, flute=.14, flutes=12, smooth=False)]
    if broken:
        parts.append(rock(r * .9, c * 1.05, rng, 2, .4).move(z=h))
    else:
        parts += [cyl(r * 1.25, r * .4, c * 1.05, 16, top=r * 1.5).move(z=h), box(r * 3.1, r * 3.1, r * .5, c * 1.1, .008).move(z=h + r * .4),
                  box(r * 2.3, r * 2.3, .004, c * .86).move(z=h + r * .9)]
    return join(parts)


def fallen_column(r, L, c, rng):
    parts, x = [], 0
    while x < L:
        s = rng.uniform(.6, 1.1) * r * 2.4
        parts.append(lathe([(r, 0), (r, s)], c * rng.uniform(.85, 1.1), 24, flute=.14, flutes=12, smooth=False).rot(np.pi / 2, "y").rot(rng.uniform(-.12, .12)).move(x, rng.uniform(-.2, .2) * r, r * .8))
        x += s * 1.12
    return join(parts).move(-L / 2)


def crystal(r, rng, c=rgb("#5fd6ff"), n=7, glow=.2):
    parts = []
    for i in range(n):
        a = rng.uniform(0, TAU)
        k = 0 if i == 0 else rng.uniform(.35, 1)
        h = r * (2.2 - 1.3 * k) * rng.uniform(.8, 1.15)
        w = r * (.42 - .2 * k)
        cc = c * rng.uniform(.75, 1.2)
        g = lathe([(w * .8, 0), (w, h * .7), (w * .04, h)], np.clip(cc, 0, 1), 6, (0, 0, glow), smooth=False)
        g.c = np.clip(g.c * (.55 + .75 * np.clip(g.v[:, 2:3] / h, 0, 1)), 0, 1)
        parts.append(g.rot(k * .65, "y").rot(a).move(np.cos(a) * r * k * .45, np.sin(a) * r * k * .45, -.01))
    return join(parts)


def mushroom(r, h, rng, c=rgb("#33d6b5"), glow=.6):
    cap = lathe([(r * .55, h * .82), (r, h * .86), (r * .92, h), (r * .55, h * 1.16), (.002, h * 1.22)], c, 18, (0, .12, glow * .7))
    parts = [tube([(0, 0, 0), (r * .1, 0, h * .5), (0, 0, h * .95)], [r * .24, r * .17, r * .2], rgb("#d8d2bd"), 8, (0, .1, .1)), cap]
    for _ in range(8):
        a, k = rng.uniform(0, TAU), rng.uniform(.15, .8)
        parts.append(ball(r * rng.uniform(.07, .15), rgb("#e9fff6"), 1, (0, .12, glow)).scale(1, 1, .4).move(np.cos(a) * r * k, np.sin(a) * r * k, h * (1.21 - .28 * k ** 2)))
    return join(parts)


def stalagmite(r, h, rng, c=rgb("#81736a")):
    prof = [(r, 0), (r * .72, h * .2), (r * .5, h * .42), (r * .33, h * .62), (r * .17, h * .83), (.003, h)]
    m = lathe([(a * rng.uniform(.88, 1.12), z) for a, z in prof], c * rng.uniform(.8, 1.15), 11, smooth=False, flute=.2, flutes=4)
    m.c = np.clip(m.c * (.6 + .75 * m.v[:, 2:3] / h), 0, 1)
    return m


def barrel(r, h, rng):
    c = WOOD * rng.uniform(.9, 1.2)
    parts = [lathe([(r * .82, 0), (r, h * .5), (r * .82, h), (r * .72, h), (r * .72, h * .95), (.001, h * .95)], c, 18, smooth=False)]
    parts += [cyl(r * 1.0, h * .07, IRON, 18).move(z=h * z) for z in (.18, .72)]
    parts += [box(r * 1.35, .003, .003, DARKWOOD).move(y=y, z=h * .955) for y in A([-.45, -.15, .15, .45]) * r]
    return join(parts)


def crate(s, rng):
    c = WOOD2 * rng.uniform(.85, 1.15)
    parts = [box(s, s, s, c, .003)]
    parts += [box(s * .97, s * .16, .006, c * rng.uniform(.75, 1.1)).move(y=y, z=s) for y in A([-.38, -.19, 0, .19, .38]) * s]
    parts += [box(s * .13, s, .012, c * .65).move(x=x, z=s) for x in (-s * .43, s * .43)]
    parts.append(box(s * 1.15, s * .1, .011, c * .7).rot(.75).move(z=s))
    return join(parts)


def coins(n, spread, rng, heap=.0):
    parts = []
    for _ in range(n):
        p = rng.normal(size=2) * spread
        z = max(0, heap * (1 - np.hypot(*p) / (spread * 2.2)))
        parts.append(cyl(.013, .004, GOLD * rng.uniform(.75, 1.15), 9, (0, 0, .22)).rot(rng.uniform(-.7, .7), "x").rot(rng.uniform(0, TAU)).move(p[0], p[1], z + .006))
    return join(parts)


def chest(s, rng, open_=True):
    """Planks, iron bands and, when open, a heap of gold with the lid thrown back."""
    w, d, h, t = s, s * .62, s * .42, s * .055
    band = GOLD * .62
    parts = []
    def planks(sx, sy, sz, n, along, at):
        # a wall of n boards with a gap between them
        for i in range(n):
            c = WOOD * rng.uniform(.62, 1.05)
            if along == "z":
                parts.append(box(sx, sy, sz / n * .92, c, .003).move(at[0], at[1], at[2] + sz * i / n))
            else:
                parts.append(box(sx, sy / n * .92, sz, c, .003).move(at[0], at[1] - sy / 2 + sy * (i + .5) / n, at[2]))
    for side in (-1, 1):
        planks(w, t, h, 4, "z", (0, side * (d / 2 - t / 2), 0))
        planks(t, d, h, 4, "z", (side * (w / 2 - t / 2), 0, 0))
        parts.append(box(w * 1.03, t * 1.3, s * .05, band, .004).move(0, side * (d / 2 - t / 2), h - s * .02))
        parts.append(box(t * 1.3, d * 1.03, s * .05, band, .004).move(side * (w / 2 - t / 2), 0, h - s * .02))
    parts.append(box(w * .92, d * .9, h * .5, WOOD * .25))
    for x in (-w * .3, w * .3):
        parts += [box(s * .07, t * 1.7, h * 1.02, band, .003).move(x, y) for y in (-d / 2 + t / 2, d / 2 - t / 2)]
    parts.append(box(s * .13, t * 1.4, s * .16, GOLD, .006).move(0, -d / 2 - t * .2, h * .55))
    if open_:
        for _ in range(230):
            x, y = rng.uniform(-.42, .42) * w, rng.uniform(-.38, .38) * d
            z = h * .62 + s * .17 * np.exp(-((x / w * 3) ** 2 + (y / d * 2.4) ** 2)) + rng.uniform(-.01, .02) * s
            parts.append(cyl(s * .036, s * .012, GOLD * rng.uniform(.5, 1.05), 12).rot(rng.uniform(-.7, .7), "x").rot(rng.uniform(0, 6)).move(x, y, z))
        parts += [crystal(s * .05, rng, rgb(c), 1, .35).move(x * w, y * d, h * .8) for c, x, y in (("#ff3b5e", .2, .05), ("#3be08a", -.18, -.1), ("#5aa8ff", .02, .18))]
        # rounded lid lying behind the body, seen from the inside
        n = 9
        for i in range(n):
            a = np.pi * (i + .5) / n
            y, z = d * .5 + d * .42 * (1 - np.cos(a)) * .9, h * .75 + d * .3 * np.sin(a)
            c = WOOD * rng.uniform(.6, 1.0)
            parts.append(box(w, d * .105, .02 * s, c, .002).rot(-(np.pi / 2 - a) * .75, "x").move(0, y, z))
            parts += [box(s * .07, d * .11, .034 * s, band, .002).rot(-(np.pi / 2 - a) * .75, "x").move(x, y, z) for x in (-w * .3, w * .3)]
        parts += [box(t, d * .8, h * .5, WOOD * .55, .004).move(sx * (w / 2 - t / 2), d * .88, h * .35) for sx in (-1, 1)]
    else:
        parts.append(lathe([(d / 2, 0), (d / 2, w)], WOOD * 1.0, 18, smooth=False).rot(np.pi / 2, "y").move(-w / 2, 0, h))
    return join(parts)


def rune_ring(r, c, glow=.9, n=12, z=.004, w=.02):
    """Flat glowing circle with glyph ticks."""
    parts = []
    for rad, ww in ((r, w), (r * .78, w * .6)):
        t = np.linspace(0, TAU, 61)
        v = np.concatenate([np.c_[np.cos(t) * (rad - ww / 2), np.sin(t) * (rad - ww / 2), 0 * t], np.c_[np.cos(t) * (rad + ww / 2), np.sin(t) * (rad + ww / 2), 0 * t]])
        i = np.arange(60)
        parts.append(Mesh(v, np.concatenate([np.stack([i, i + 61, i + 62], 1), np.stack([i, i + 62, i + 1], 1)]), c, (0, 0, glow)))
    rng = np.random.default_rng(3)
    for k in range(n):
        a = TAU * k / n
        for _ in range(3):
            parts.append(box(rng.uniform(.03, .1) * r, w * .5, .001, c, m=(0, 0, glow)).rot(rng.choice([0, .8, 1.57, -.8])).move(r * .89 + rng.uniform(-.03, .03) * r, rng.uniform(-.04, .04) * r).rot(a))
    return join(parts).move(z=z)


def skull(r, rng):
    return join([ball(r, BONE, 2).scale(.85, 1, .8).move(z=r * .7), box(r * .9, r * .7, r * .5, BONE * .92, .004).move(y=-r * .85, z=r * .1),
                 *[ball(r * .23, rgb("#17110d"), 1).move(x * r, -r * .66, r * 1.08) for x in (-.36, .36)], ball(r * .13, rgb("#17110d"), 1).move(0, -r * .98, r * .85)])


def ribcage(L, w, rng, c=BONE):
    """Spine along x with curved ribs and a long tail."""
    pts = [(x, .12 * L * np.sin(x / L * 3), .1 + .05 * np.cos(x / L * 3)) for x in np.linspace(-L * .55, L * .6, 26)]
    parts = [tube(pts, np.r_[np.linspace(.006, .024, 13), np.linspace(.024, .02, 13)], c * .95, 7)]
    parts += [ball(.026, c, 1).move(*p) for p in pts[4:]]
    for k in range(9, 22):
        p = A(pts[k])
        ww = w * np.sin(np.pi * (k - 7) / 17)
        for s in (1, -1):
            parts.append(tube([p + A([(t * .25) * ww, s * ww * np.sin(t * 1.75), .05 * np.cos(t * 2) - .13 * t * t]) for t in np.linspace(0, 1.15, 8)], np.linspace(.016, .007, 8), c * rng.uniform(.88, 1.05), 6))
    return join(parts)


def dragon_skull(s):
    parts = [ball(s * .42, BONE, 2).scale(1.1, .85, .6).move(z=s * .25), lathe([(s * .3, 0), (s * .22, s * .5), (s * .12, s * .9), (.01, s * 1.0)], BONE, 12).scale(.6, 1, 1).rot(np.pi / 2, "y").move(s * .15, 0, s * .22)]
    for y in (1, -1):
        parts += [ball(s * .13, rgb("#150f0c"), 1).move(s * .28, y * s * .24, s * .42), ball(s * .05, rgb("#150f0c"), 1).move(s * 1.0, y * s * .06, s * .32),
                  tube([(-s * .2, y * s * .25, s * .35), (-s * .65, y * s * .42, s * .5), (-s * 1.1, y * s * .38, s * .42)], [s * .1, s * .07, .004], BONE * .8, 7)]
        parts += [cone(s * .035, s * .13, BONE * 1.05, 5).move(s * x, y * s * (.27 - .14 * x), s * .06) for x in (.45, .6, .75, .9)]
    return join(parts)


def ship(L, rng, hull=rgb("#6d4525"), sail=rgb("#efe5cc"), wreck=False):
    """Galleon seen from above, bow towards +x."""
    n = 22
    xs = np.linspace(-L / 2, L / 2, n)
    half = L * .155 * np.clip(1 - np.maximum(0, (xs / (L / 2) - .05) / .95) ** 2.2, 0.02, 1) * (1 - .22 * np.maximum(0, -xs / (L / 2)) ** 2)
    sheer = .07 + .05 * (xs / (L / 2)) ** 2
    parts = []
    v, col = [], []
    for x, w, z in zip(xs, half, sheer):
        v += [(x, -w * .5, -.03), (x, -w, z), (x, -w * .86, z), (x, -w * .84, z - .03), (x, w * .84, z - .03), (x, w * .86, z), (x, w, z), (x, w * .5, -.03)]
        k = rng.uniform(.9, 1.1)
        col += [hull * .5, hull * k, hull * 1.35, WOOD2 * k, WOOD2 * k, hull * 1.35, hull * k, hull * .5]
    f = []
    for i in range(n - 1):
        if wreck and 9 <= i <= 11:
            continue
        for j in range(7):
            a = i * 8 + j
            f += [[a, a + 8, a + 9], [a, a + 9, a + 1]]
    parts.append(Mesh(v, f, np.clip(col, 0, 1)))
    for k in range(-5, 6):      # deck planks
        y = k * L * .024
        parts.append(box(L * (.8 - abs(k) * .055), .003, .002, DARKWOOD).move(-L * .06, y, .052))
    if not wreck:
        parts.append(box(L * .2, L * .25, .05, hull * 1.2, .01).move(-L * .38, 0, .06))
        parts.append(box(L * .1, L * .15, .03, WOOD2 * .8, .01).move(L * .02, 0, .05))
    if wreck:
        for i in range(8):
            x = -L * .06 + i * L * .015
            for s in (1, -1):
                parts.append(tube([(x + .02 * s, 0, -.01), (x, s * L * .1, .02), (x, s * L * .155, .1)], [.009, .008, .005], DARKWOOD, 5))
        parts.append(between((-L * .1, .02, .06), (L * .3, L * .42, .03), .016, .007, WOOD, 7))
    masts = [(-.24, .27), (.04, .36), (.28, .27)] if not wreck else [(-.24, .12)]
    for mx, h in masts:
        parts.append(between((L * mx, 0, 0), (L * mx, 0, h), .012, .007, WOOD, 7))
        if wreck:
            continue
        for z, w in ((h * .5, L * .27), (h * .82, L * .19)):
            parts.append(between((L * mx, -w, z), (L * mx, w, z), .006, .006, WOOD, 5))
            m = 9
            vv, cc, mm = [], [], []
            for a in range(m):
                t = a / (m - 1) * 2 - 1
                for q, (dx, dz) in enumerate(((0, 0), (.055, -.035), (.085, -.075), (.07, -.12))):
                    belly = (1 - t * t * .75)
                    vv.append((L * mx + dx * belly * L * 1.2, t * w * .95, z + dz * .8))
                    cc.append(sail * (.72 + .14 * q) * (1 - .12 * (a % 2)))
                    mm.append((0, .15 * q, 0))
            ff = [[a * 4 + q, a * 4 + q + 1, a * 4 + q + 5] for a in range(m - 1) for q in range(3)] + [[a * 4 + q, a * 4 + q + 5, a * 4 + q + 4] for a in range(m - 1) for q in range(3)]
            parts.append(Mesh(vv, ff, np.clip(cc, 0, 1), mm))
    if not wreck:
        parts.append(between((L * .44, 0, .1), (L * .64, 0, .16), .009, .004, WOOD, 6))
        parts.append(flag(.1, rgb("#1b1b20"), rng, .09).rot(np.pi).move(L * .04, 0, .35))
    return join(parts)


def tentacle(a, r, rng, c=rgb("#8a2f4f")):
    """Arm that leaves the water near the body, arches outwards and curls at the tip."""
    t = np.linspace(0, 1, 44)
    side = 1 if rng.random() < .5 else -1
    curl = a + side * (t ** 2.2) * 4.6
    step = np.stack([np.cos(curl), np.sin(curl)], 1) * (.0225 * (1 - t * .45))[:, None]
    p = np.cumsum(step, 0) + [np.cos(a) * .16, np.sin(a) * .16 + .05]
    pts = np.c_[p, -.03 + .24 * np.sin(np.clip(t * 1.15, 0, 1) * np.pi) ** 1.0]
    ra = np.linspace(.064, .009, 44)
    body = tube(pts, ra, c, 12, (0, .12, 0))
    body.c = np.clip(body.c * (.72 + .55 * (np.sin(np.arange(len(body.c)) // 12 * 1.3)[:, None] > .1)), 0, 1)
    d = np.stack([-np.sin(curl), np.cos(curl)], 1) * side
    cups = [ball(ra[k] * .36, rgb("#efb9b0"), 1, (0, .12, 0)).move(p[k, 0] + d[k, 0] * ra[k] * .75, p[k, 1] + d[k, 1] * ra[k] * .75, pts[k, 2] + ra[k] * .55) for k in range(5, 43, 2)]
    return join([body, *cups])
