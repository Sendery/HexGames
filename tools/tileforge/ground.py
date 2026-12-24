"""Ground relief and colour of a tile, computed per vertex so that every border matches its neighbours.

The rule that makes borders seamless: on an edge, everything depends only on the two corner terrains, the
crossing feature and the distance |s| to the middle of the edge. Inside the tile it may do anything.
"""
import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from mesh import Mesh, rgb

AP = 3 ** .5 / 2          # apothem
EXT = 1.05                # half size of the square that is modelled
PARENT = dict(forest="grass", sand="grass", water="sand", temple="grass", abyss="temple", swamp="grass", snow="grass",
              ice="snow", cave="grass", rock="cave", lava="cave", dungeon="cave", wall="dungeon", peaks="grass")


def corner(i, r=1.0):
    a = -np.radians(30 + 60 * i)
    return np.array([np.cos(a), np.sin(a)]) * r


def edge_dir(i):
    a = -np.radians(60 + 60 * i)
    return np.array([np.cos(a), np.sin(a)])


def edge_mid(i, r=1.0):
    return edge_dir(i) * AP * r


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


_LAT = {}


def noise(x, y, seed):
    """Periodic value noise in 0..1."""
    if seed not in _LAT:
        _LAT[seed] = np.random.default_rng(seed).random((64, 64)).astype(np.float32)
    return np.clip(map_coordinates(_LAT[seed], [np.mod(y, 64), np.mod(x, 64)], order=3, mode="grid-wrap") * 1.0, 0, 1)


def fbm(x, y, seed, octaves=4):
    v, a, t = 0, .5, 0
    for o in range(octaves):
        v = v + a * noise(x * 2 ** o + 7.1 * o, y * 2 ** o + 3.7 * o, seed + o)
        t += a
        a *= .55
    return v / t


class Field:
    """Points of a tile with the coordinates every border rule needs."""

    def __init__(self, x, y, corners, features, seed, wobble=1.0, pure_edge=0.0):
        self.x, self.y, self.corners, self.features, self.seed = x, y, corners, features, seed
        self.s, self.d = [], []
        w = []
        for i in range(6):
            n = edge_dir(i)
            t = corner(i + 1) - corner(i)
            s, d = x * t[0] + y * t[1], x * n[0] + y * n[1] - AP
            dist = np.maximum(-d - pure_edge, 0)
            reach = .3
            # only the stretch of border next to the point counts
            over = np.maximum(np.abs(s) - .5, 0)
            dist = np.hypot(dist, over)
            w.append(np.maximum(1 / (dist + 1e-3) ** 2 - 1 / reach ** 2, 0))
            self.s.append(s)
            self.d.append(d)
        self.w = np.array(w)
        # texture noise lets go of the border sooner than shapes do, so mirrored patterns stay thin
        reach = .13
        self.w2 = np.array([np.maximum(1 / (np.hypot(np.maximum(-d - pure_edge, 0), np.maximum(np.abs(s) - .5, 0)) + 1e-3) ** 2
                                       - 1 / reach ** 2, 0) for s, d in zip(self.s, self.d)])
        # broad swells need room to reach the border value, or every tile gets a rim
        reach = .6
        self.w3 = np.array([np.maximum(1 / (np.hypot(np.maximum(-d - pure_edge, 0), np.maximum(np.abs(s) - .5, 0)) + 1e-3) ** 2
                                       - 1 / reach ** 2, 0) for s, d in zip(self.s, self.d)])
        self.wi = np.full_like(x, 1 / .3 ** 2)
        self.wsum = self.w.sum(0) + self.wi
        self.inner = self.wi / self.wsum          # 0 on borders, 1 in the middle
        self.dmin = np.min([-d for d in self.d], 0)

    def mix(self, interior, on_edge, w=None):
        """Blend an interior value with the value each edge dictates."""
        w = self.w if w is None else w
        wi = 1 / .3 ** 2 if w is self.w else 1 / .6 ** 2 * 3 if w is self.w3 else 1 / .13 ** 2
        v, t = interior * wi, wi
        for i in range(6):
            v = v + w[i] * on_edge(i)
            t = t + w[i]
        return v / t

    def n(self, freq, seed, octaves=4):
        """Noise that matches across borders."""
        w = self.w3 if freq < 3 else self.w2
        v = self.mix(fbm(self.x * freq + 11, self.y * freq + 5, seed * 13 + self.seed * 101 + 1, octaves),
                     lambda i: fbm(np.abs(self.s[i]) * freq + 3, np.abs(self.d[i]) * freq + 9, seed * 13 + 5, octaves), w)
        # averaging two noises flattens them, which would leave a pale band along every border
        wi = 1 / .6 ** 2 * 3 if w is self.w3 else 1 / .13 ** 2
        flat = np.sqrt(wi ** 2 + (w ** 2).sum(0)) / (wi + w.sum(0))
        return np.clip(.5 + (v - .5) / np.maximum(flat, .6), 0, 1)

    def child_distance(self, child, amp=.17, freq=2.3):
        """Signed distance to the border of the child terrain, clipped to +-0.5 (positive inside it)."""
        val = np.array([1.0 if c == child else 0.0 for c in self.corners])
        if val.min() == val.max():
            return np.full_like(self.x, val[0] - .5)
        P = np.array([corner(i, 1.0001) for i in range(6)])
        dx, dy = P[:, 0, None] - self.x.ravel(), P[:, 1, None] - self.y.ravel()
        r = np.hypot(dx, dy) + 1e-6
        nx, ny = np.roll(dx, -1, 0), np.roll(dy, -1, 0)
        nr = np.roll(r, -1, 0)
        tan = (r * nr - (dx * nx + dy * ny)) / np.where(np.abs(dx * ny - dy * nx) < 1e-9, 1e-9, dx * ny - dy * nx)
        w = (np.roll(tan, 1, 0) + tan) / r
        inner = ((w * val[:, None]).sum(0) / w.sum(0)).reshape(self.x.shape)
        inner = np.clip(inner, 0, 1) + (fbm(self.x * freq, self.y * freq, self.seed * 7 + 3, 3) - .5) * amp * 2

        def edge(i):
            a, b = val[i], val[(i + 1) % 6]
            return np.clip(a * (.5 - self.s[i]) + b * (.5 + self.s[i]), 0, 1)
        phi = self.mix(inner, edge)
        step = abs(self.x[0, 1] - self.x[0, 0])
        inside = phi > .5
        sd = (distance_transform_edt(inside) - distance_transform_edt(~inside)) * step
        sd = np.clip(sd, -.5, .5)
        return np.clip(self.mix(sd, lambda i: edge(i) - .5), -.5, .5)

    def lines(self, feature, end=None, sway=.07):
        """Axes of a path, river, corridor or rampart as polylines. `end` is where a single exit stops."""
        exits = [i for i, f in enumerate(self.features) if f == feature]
        lines = []
        if len(exits) == 2:
            a, b = (edge_mid(e, 1.06) for e in exits)
            gap = (exits[1] - exits[0]) % 6
            pull = {1: .52, 5: .52, 2: .22, 4: .22, 3: 0.0}[gap]
            m = (edge_dir(exits[0]) + edge_dir(exits[1])) * pull
            t = np.linspace(0, 1, 40)[:, None]
            c0, c1 = a * .55 + m * .25, b * .55 + m * .25
            p = (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * c0 + 3 * (1 - t) * t ** 2 * c1 + t ** 3 * b
            if gap == 3:      # a gentle S, otherwise long roads look ruled
                nrm = np.array([-edge_dir(exits[0])[1], edge_dir(exits[0])[0]])
                p = p + nrm * (np.sin(t * np.pi * 2) * sway * np.sin(t * np.pi) ** 1)
            lines.append(p)
        else:
            for e in exits:
                a = edge_mid(e, 1.06)
                stop = np.zeros(2) if len(exits) > 1 else edge_dir(e) * .08 if end is None else end
                t = np.linspace(0, 1, 24)[:, None]
                bend = np.array([-edge_dir(e)[1], edge_dir(e)[0]]) * .06
                lines.append(a * (1 - t) + stop * t + bend * np.sin(t * np.pi) ** 2 * (1 if e % 2 else -1) * (sway > 0))
        return lines

    def line_distance(self, feature, end=None, sway=.07):
        """Distance to the nearest of those axes; None when nothing crosses the tile."""
        lines = self.lines(feature, end, sway)
        if not lines:
            return None
        best = np.full(self.x.shape, 9.0)
        for p in lines:
            for q, r in zip(p[:-1], p[1:]):
                v = r - q
                u = np.clip(((self.x - q[0]) * v[0] + (self.y - q[1]) * v[1]) / (v @ v), 0, 1)
                best = np.minimum(best, np.hypot(self.x - q[0] - u * v[0], self.y - q[1] - u * v[1]))
        return best


def lerp(a, b, t):
    t = np.asarray(t)[..., None] if np.ndim(a) > np.ndim(t) or np.ndim(b) > np.ndim(t) else t
    return a * (1 - t) + b * t


def ramp(t, stops):
    """Colour ramp from [(position, hex), ...] on a scalar field."""
    t = np.clip(t, 0, 1)
    pos = [p for p, _ in stops]
    col = np.array([rgb(c) for _, c in stops])
    return np.stack([np.interp(t, pos, col[:, k]) for k in range(3)], -1).astype(np.float32)


def voronoi(f, count, seed, relax=.13):
    """Irregular flagstones that continue across borders. Returns (cell id noise, distance to the joint)."""
    from scipy.spatial import cKDTree
    pts, ids = [], []
    kit = np.random.default_rng(4242)
    ks = [(.0, .0)] + [(s, d) for s, d in ((.27, .07), (.14, -.15), (.36, -.13))]
    tint = kit.random(len(ks) * 2 + 1)
    for i in range(6):
        t, n, m = corner(i + 1) - corner(i), edge_dir(i), edge_mid(i)
        for k, (s, d) in enumerate(ks):
            for sg in ((1,) if k == 0 else (1, -1)):
                pts.append(m + t * s * sg + n * d * sg)
                ids.append(tint[k])
        pts.append(corner(i))
        ids.append(tint[-1])
    rng = np.random.default_rng(seed + 900)
    have = np.array(pts)
    tries = 0
    while len(pts) < len(have) + count and tries < 6000:
        tries += 1
        p = rng.uniform(-.85, .85, 2)
        if max(p @ edge_dir(i) for i in range(6)) > AP - .2:
            continue
        if np.min(np.hypot(*(np.array(pts) - p).T)) < relax:
            continue
        pts.append(p)
        ids.append(rng.random())
    pts = np.array(pts)
    d, j = cKDTree(pts).query(np.stack([f.x.ravel(), f.y.ravel()], 1), k=2)
    a, b = pts[j[:, 0]], pts[j[:, 1]]
    q = np.stack([f.x.ravel(), f.y.ravel()], 1)
    ab = b - a
    joint = ((a + b) / 2 - q) * ab
    joint = joint.sum(1) / np.hypot(*ab.T)
    return np.array(ids)[j[:, 0]].reshape(f.x.shape), joint.reshape(f.x.shape), pts[j[:, 0]].reshape(f.x.shape + (2,))


def hexstones(f, div=9):
    """Hexagonal slabs aligned with the board lattice. Returns (tint 0..1, distance to the joint, centres)."""
    a = 3 ** .5 / div
    q = (f.x * 1.0) / a - (f.y / 3 ** .5) / a
    r = (f.y * 2 / 3 ** .5) / a
    X, Z = q, r
    Y = -X - Z
    rx, ry, rz = np.round(X), np.round(Y), np.round(Z)
    dx, dy, dz = abs(rx - X), abs(ry - Y), abs(rz - Z)
    rx = np.where((dx > dy) & (dx > dz), -ry - rz, rx)
    rz = np.where((dz >= dx) & (dz >= dy), -rx - ry, rz)
    cx = (rx + rz / 2) * a
    cy = rz * a * 3 ** .5 / 2
    ox, oy = f.x - cx, f.y - cy
    reach = np.max([ox * np.cos(t) + oy * np.sin(t) for t in np.radians([0, 60, 120, 180, 240, 300])], 0)
    return cx, cy, a / 2 - reach


# --- terrains: each returns height, colour, fluid, sway, glow -------------------------------------

def surf(h, c, fluid=0, sway=0, glow=0):
    return dict(h=h, c=c, fluid=fluid + 0 * h, sway=sway + 0 * h, glow=glow + 0 * h)


def t_grass(f, sd):
    n, big = f.n(5, 1), f.n(1.7, 2, 3)
    h = .035 + (big - .5) * .07 + (n - .5) * .02
    return surf(h, ramp(.55 * n + .6 * big - .1, [(0, "#3f661f"), (.35, "#5d862b"), (.65, "#82a23e"), (1, "#b3bd5a")]), sway=.06)


def t_forest(f, sd):
    n = f.n(6, 3)
    return surf(.03 + (n - .5) * .05, ramp(n, [(0, "#1c2a12"), (.5, "#2f4219"), (1, "#4a5a26")]), sway=.04)


def t_sand(f, sd):
    n, big = f.n(6, 4), f.n(1.6, 5, 3)
    rip = f.mix(np.sin((f.y * 34 + f.x * 9) + big * 14) * .5 + .5, lambda i: .5) * smooth(.35, .6, big)
    h = .02 + (big - .5) * .07 + rip * .006 + (n - .5) * .012
    return surf(h, ramp(.45 * n + .5 * big + rip * .1, [(0, "#bd9455"), (.4, "#d9b878"), (.75, "#ecd49a"), (1, "#f6e6bb")]))


def t_water(f, sd):
    n, big = f.n(3, 6, 3), f.n(1.3, 7, 2)
    t = np.clip(sd * 2, 0, 1)
    c = ramp(t ** .8 + (n - .5) * .22 + (big - .5) * .2 * t, [(0, "#7fd6c4"), (.16, "#46bcbb"), (.42, "#1f8fae"), (.75, "#14658f"), (1, "#0d4a73")])
    return surf(-.03 + 0 * n, c, fluid=np.clip(.06 + t, 0, 1))


def t_swamp(f, sd):
    n, m = f.n(2.6, 8, 3), f.n(9, 9)
    pool = smooth(.47, .55, n)
    mud = ramp(m, [(0, "#2e2a17"), (.5, "#4a4524"), (1, "#6c6a38")])
    moss = ramp(m, [(0, "#3b4a1c"), (1, "#738a3a")])
    land = lerp(mud, moss, smooth(.3, .1, n - .25))
    wat = ramp(m * .5 + (n - .5) * 1.5, [(0, "#3d4d2a"), (.5, "#2c4030"), (1, "#1b2c26")])
    return surf(lerp(.03 + (m - .5) * .03, -.03 + 0 * m, pool), lerp(land, wat, pool), fluid=pool * smooth(.5, .8, n) * .7 + pool * .15, sway=.05 * (1 - pool))


def t_snow(f, sd):
    n, big = f.n(7, 10), f.n(1.5, 11, 3)
    drift = f.mix(np.sin(f.x * 9 + f.y * 21 + big * 11) * .5 + .5, lambda i: .5) * smooth(.4, .7, big)
    return surf(.06 + (big - .5) * .16 + (n - .5) * .014 + drift * .012, ramp(.75 * big + .3 * n, [(0, "#8fadcc"), (.35, "#bdd0e4"), (.65, "#dde7f1"), (1, "#f4f7fb")]))


def t_ice(f, sd):
    n, big = f.n(3, 12), f.n(1.4, 13, 3)
    crack = np.minimum(np.abs(f.n(2.0, 14, 2) - .5), np.abs(f.n(3.1, 15, 2) - .55))
    line = smooth(.012, .001, crack) * smooth(.35, .55, f.n(2.4, 38, 2))
    c = ramp(.6 * big + .4 * n, [(0, "#3f8fb8"), (.4, "#73bcd8"), (.75, "#a7dbea"), (1, "#d9f3f8")])
    return surf(-.01 - line * .015, lerp(c, rgb("#f4fdff") + 0 * c, line * .85), fluid=np.clip(sd * 2, .1, 1), glow=.05 * line)


def t_temple(f, sd):
    cx, cy, joint = hexstones(f)
    k = Field(cx, cy, f.corners, f.features, f.seed, pure_edge=.16)
    hue = k.n(9, 16, 2)
    tilt = (k.n(7, 17, 2) - .5)
    n = f.n(11, 18)
    c = ramp(.15 + hue * .75 + (n - .5) * .35, [(0, "#83714f"), (.4, "#a8946b"), (.7, "#c8b68c"), (1, "#e2d3aa")])
    gap = smooth(.002, .011, joint)
    moss = smooth(.5, .72, f.n(2.4, 19, 3)) * (1 - smooth(.005, .035, joint) * .75)
    c = lerp(c, ramp(n, [(0, "#3d4f20"), (1, "#7e9440")]), np.clip(moss, 0, 1) * .8)
    c = lerp(rgb("#40351f") + 0 * c, c, gap)
    h = .06 + tilt * .035 + (n - .5) * .008 - (1 - smooth(0, .016, joint)) * .03
    return surf(h, c)


def t_abyss(f, sd):
    n = f.n(5, 20)
    t = smooth(.0, .34, sd)
    strata = f.n(16, 21, 2)
    c = ramp(np.clip(t + (strata - .5) * .3 * (1 - t), 0, 1), [(0, "#6f5f45"), (.25, "#43374a"), (.6, "#221d38"), (1, "#0d0b1a")])
    return surf(-.05 - t * .75 + (n - .5) * .1 * (1 - t), c, fluid=smooth(.05, .4, sd))


def t_cave(f, sd):
    n, big, m = f.n(8, 22), f.n(1.5, 23, 3), f.n(18, 24, 2)
    zone, damp = f.n(1.1, 25, 2), smooth(.52, .72, f.n(1.7, 37, 3))
    warm = ramp(.5 * n + .4 * big + (m - .5) * .3, [(0, "#54423a"), (.4, "#7d6757"), (.7, "#a28c74"), (1, "#c6b192")])
    cold = ramp(.5 * n + .4 * big + (m - .5) * .3, [(0, "#3a3f49"), (.4, "#5b6470"), (.7, "#808a92"), (1, "#aab2b4")])
    c = lerp(warm, cold, .12 + .42 * smooth(.3, .7, zone))
    # moss and damp ground gather in the hollows
    c = lerp(c, ramp(n, [(0, "#2f3b2a"), (.5, "#50623a"), (1, "#7f9152")]), damp * smooth(.35, .65, m) * .6)
    ledge = np.abs((big * 5) % 1 - .5)
    return surf(.02 + (big - .5) * .12 + (n - .5) * .05 + smooth(.12, .0, ledge) * .012, c * (1 - smooth(.07, .0, ledge) * .22)[..., None])


def t_rock(f, sd):
    # a solid massif: pale broken cliff along the edge, dark crags further in
    tint, joint, _ = voronoi(f, 11, f.seed + 11, .3)
    n, m, big = f.n(6, 26, 4), f.n(16, 28, 3), f.n(1.9, 27, 3)
    fold = 1 - np.abs(2 * f.n(2.7, 29, 4) - 1)
    crag = smooth(.72, .98, fold) * .55
    crack = smooth(.022, .0, joint + (m - .5) * .02) * smooth(.35, .6, big) * .6
    cliff = smooth(.0, .09, sd + (m - .5) * .02)
    deep = smooth(.045, .17, sd)
    step = np.floor((sd + (n - .5) * .05) / .034) % 2
    h = .2 + .3 * cliff + (tint - .5) * .13 * smooth(0, .09, joint) + crag * .17 + (big - .5) * .1 + (n - .5) * .07 + (m - .5) * .03 - crack * .05
    rockc = ramp(.3 + tint * .14 + n * .22 + (m - .5) * .75 + crag * .3, [(0, "#1d1a1f"), (.35, "#3a3432"), (.65, "#63564d"), (1, "#8d7c6b")])
    lip = ramp(.5 * n + .5 * m + .18 * step, [(0, "#5d4d42"), (.5, "#94806a"), (1, "#cdb899")])
    c = lerp(rockc * (1.05 - .62 * deep)[..., None], lip, smooth(.1, .03, sd + (n - .5) * .06) * .85)
    return surf(h, c * (1 - .55 * crack)[..., None])


def t_lava(f, sd):
    a, b = np.abs(f.n(2.6, 30, 4) - .5), np.abs(f.n(4.4, 31, 3) - .5)
    vein = np.minimum(a * 1.3, b * 1.9)
    hot = np.clip(1 - vein / .13, 0, 1)
    hot = np.maximum(hot, smooth(.12, .0, sd) * .9)
    c = ramp(hot, [(0, "#2a0f0a"), (.3, "#7a1808"), (.55, "#e03c08"), (.8, "#ff8a1a"), (1, "#ffd95e")])
    return surf(-.05 + (1 - hot) * .025, c, fluid=.35 + .65 * np.clip(sd * 2, 0, 1), glow=hot ** 1.3)


def t_dungeon(f, sd):
    tint, joint, _ = voronoi(f, 38, f.seed)
    n = f.n(12, 33)
    c = ramp(.1 + tint * .55 + n * .35, [(0, "#4c4d57"), (.4, "#6b6c77"), (.7, "#878791"), (1, "#a9a8ac")])
    gap = smooth(.003, .014, joint)
    wet = smooth(.55, .75, f.n(1.9, 34, 3))
    c = lerp(c, c * np.array([.62, .7, .78]), wet * .7)
    h = .05 + (tint - .5) * .03 + (n - .5) * .01 - (1 - smooth(0, .02, joint)) * .035
    return surf(h, lerp(rgb("#1f1e24") + 0 * c, c, gap))


def t_wall(f, sd):
    tint, joint, _ = voronoi(f, 70, f.seed + 5, .1)
    n = f.n(12, 35)
    band = smooth(.0, .02, sd) * (1 - smooth(.13, .15, sd))
    brick = ramp(.25 + tint * .5 + n * .25, [(0, "#5a5863"), (.5, "#807d86"), (1, "#aaa6a6")])
    core = ramp(n, [(0, "#17161c"), (1, "#2c2a33")])
    c = lerp(core, brick * (.35 + .65 * smooth(.002, .012, joint))[..., None], band)
    h = .5 - (1 - smooth(0, .016, joint)) * .03 * band - (1 - band) * .09 + (n - .5) * .02
    return surf(h, c)


def t_peaks(f, sd):
    # every tile has its own summits; the ridges between them come from the nearest-summit rule
    rng = np.random.default_rng(f.seed + 77)
    n, m, big = f.n(5, 60, 4), f.n(15, 61, 3), f.n(1.5, 62, 3)
    wx = f.x + (fbm(f.x * 2.6 + 9, f.y * 2.6, 63, 4) - .5) * .5
    wy = f.y + (fbm(f.x * 2.6, f.y * 2.6 + 5, 64, 4) - .5) * .5
    up = np.zeros_like(f.x)
    spots = [(rng.uniform(-.12, .12), rng.uniform(-.12, .12), .62, 1.15)]
    a0 = rng.uniform(0, 6.28)
    for k in range(5):
        a, r = a0 + k * 1.257 + rng.uniform(-.25, .25), rng.uniform(.42, .58)
        spots.append((np.cos(a) * r, np.sin(a) * r, rng.uniform(.3, .44), rng.uniform(.5, .85)))
    for px, py, r, top in spots:
        d, a = np.hypot(wx - px, wy - py), np.arctan2(wy - py, wx - px)
        crest = 1 - np.abs(np.sin(a * 2.5 + px * 40 + fbm(f.x * 3 + px * 9, f.y * 3, 65, 3) * 5))
        up = np.maximum(up, np.clip(1 - d / r + (crest - .55) * .5 * smooth(.02, .3, d), 0, 1.1) * top)
    foot = .16 + .22 * (1 - np.abs(2 * f.n(2.1, 66, 4) - 1))
    rise = smooth(0, .26, sd + (n - .5) * .07)
    h = .03 + rise * (foot + f.mix(up, lambda i: -.06 + .55 * fbm(np.abs(f.s[i]) * 3 + 2, 0 * f.x + 4, 67, 3), f.w3) + (n - .5) * .12)
    c = ramp(.15 + .5 * n + .35 * (m - .5) + .25 * big, [(0, "#4b443f"), (.4, "#746a60"), (.7, "#9b8e7e"), (1, "#c0b29c")])
    low = smooth(.42, .2, h + (n - .5) * .3)
    c = lerp(c, ramp(n, [(0, "#45602a"), (1, "#8d9a50")]), low * .75)
    # snow holds on the tops and in the folds, never on the steep faces
    st = f.x[0, 1] - f.x[0, 0] if np.ndim(f.x) == 2 else 1
    gy, gx = np.gradient(gaussian_filter(h, 2), st)
    face = f.mix(np.hypot(gx, gy), lambda i: 1.6 + 0 * f.x, f.w3)
    c = c * (1.2 - .42 * smooth(1.2, 4.2, face))[..., None]
    c = lerp(c, ramp(m, [(0, "#cbd8e6"), (1, "#fbfdff")]), smooth(.7, .86, h + (n - .5) * .35 + (m - .5) * .15 - .09 * (face - 2)))
    return surf(h, c)


TERRAIN = {k[2:]: v for k, v in globals().items() if k.startswith("t_")}


def build(corners, features, seed, res=400):
    """Return the ground mesh plus the fields props need to stand on it."""
    g = np.linspace(-EXT, EXT, res)
    x, y = np.meshgrid(g, g)
    f = Field(x, y, corners, features, seed)
    # a corridor opens the floor terrain inside solid ground
    dug = next((k for k in features if k in ("tunnel", "hall")), None)
    kinds = sorted(set(corners) | ({"tunnel": {"cave"}, "hall": {"dungeon"}}[dug] if dug else set()), key=lambda k: depth(k))
    parent = kinds[0]
    child = kinds[1] if len(kinds) > 1 else None
    if child is None:
        sd = np.full_like(x, .5)
        out = TERRAIN[parent](f, sd)
    else:
        amp = {"wall": .0, "dungeon": .08, "temple": .1, "abyss": .09}.get(child, .17)
        sd = f.child_distance(child, amp)
        if dug:
            sd = dig(f, sd, dug, child)
        A, B = TERRAIN[parent](f, sd * 0 + .5), TERRAIN[child](f, sd)
        if dug == "tunnel":       # many feet have worn the floor of a tunnel pale
            worn = smooth(.25, .04, f.line_distance(dug, mouth_end(f, dug, child)))
            A["c"] = A["c"] * (1 + .5 * worn * (.7 + .6 * f.n(6, 49)))[..., None] * lerp(np.ones(3), np.array([1.05, 1.0, .9]), worn[..., None])
        out = transition(f, parent, child, sd, A, B)
    if parent in ("water", "ice", "lava", "abyss") and child is None:
        sd = np.full_like(x, .5)
    path, river = f.line_distance("path"), f.line_distance("river")
    if river is not None:
        w = .15 + (f.n(4, 40) - .5) * .05 * f.inner
        if sum(k == "river" for k in features) == 1 and "sand" not in corners:
            r0 = np.hypot(x - edge_dir(features.index("river"))[0] * .06, y - edge_dir(features.index("river"))[1] * .06)
            river = np.minimum(river, np.maximum(r0 - .1, 0))
        if "sand" in corners:
            e = edge_dir(0)
            lag = np.hypot((x - e[0] * .3) * 1.0, (y - e[1] * .3)) - .16 + (f.n(3, 44) - .5) * .12
            river = np.minimum(river, np.maximum(lag, 0))
        u = river / w
        bed = ramp(np.clip(1 - u, 0, 1), [(0, "#7cc9b4"), (.25, "#46a9ae"), (.7, "#22809c"), (1, "#176a8a")])
        bank = ramp(f.n(14, 41), [(0, "#6b5a3a"), (1, "#a8946a")])
        k = smooth(1.42, 1.15, u)
        out["c"] = lerp(out["c"], bank, k)
        k = smooth(1.06, .98, u)
        out["c"] = lerp(out["c"], bed, k)
        out["h"] = lerp(out["h"], np.full_like(x, -.03), smooth(1.5, 1.0, u))
        out["fluid"] = np.maximum(out["fluid"], np.clip(1.05 - u, 0, 1) * .8 + .08 * (u < 1)) * (u < 1.02)
        out["sway"] = out["sway"] * (u > 1.3)
    if path is not None:
        w = .13 + (f.n(5, 42) - .5) * .05 * f.inner
        if sum(k == "path" for k in features) in (1, 3, 4, 6):
            path = np.minimum(path, np.maximum(np.hypot(x, y) - (.12 if sum(k == "path" for k in features) < 6 else .2), 0))
        u = path / w
        n = f.n(15, 43)
        dirt = ramp(n * .7 + (1 - np.clip(u, 0, 1)) * .3, [(0, "#8a6a41"), (.5, "#b08d5c"), (1, "#d3b483")])
        k = smooth(1.35, .85, u + (n - .5) * .5)
        if river is not None:
            k = k * smooth(.17, .24, river)
        out["c"] = lerp(out["c"], dirt, k)
        out["h"] = out["h"] - k * .02 * (1 if river is None else 1)
        out["sway"] = out["sway"] * (1 - k)
    rampart = f.line_distance("rampart", sway=0)
    if rampart is not None:       # trodden earth at the foot of the wall
        k = smooth(.2, .1, rampart + (f.n(9, 45) - .5) * .06)
        out["c"] = lerp(out["c"], ramp(f.n(14, 46), [(0, "#6f6246"), (1, "#a89770")]), k * .8)
        out["sway"] = out["sway"] * (1 - k)
    out.update(f=f, sd=sd, parent=parent, child=child, path=path, river=river, rampart=rampart, x=x, y=y, g=g)
    return out


def mouth_end(f, feature, solid):
    """Where a corridor stops: inside the room it opens into, or in the middle of the tile."""
    floor = [i for i, k in enumerate(f.corners) if k != solid]
    if not floor:
        return np.zeros(2)
    if sum(a != b for a, b in zip(f.corners, f.corners[1:] + f.corners[:1])) > 2:      # several rooms: the nearest one
        exit_ = edge_mid(f.features.index(feature))
        return min((corner(i) for i in floor), key=lambda c: np.hypot(*(c - exit_))) * .8
    return np.mean([corner(i) for i in floor], 0) * (.9 if len(floor) < 3 else .6)


def dig(f, sd, feature, solid):
    """Carve a corridor: the distance to solid ground shrinks to the distance to the corridor wall."""
    rough = feature == "tunnel"
    exits = sum(k == feature for k in f.features)
    floor = [i for i, k in enumerate(f.corners) if k != solid]
    end = mouth_end(f, feature, solid)
    d = f.line_distance(feature, end, .07 if rough else 0)
    w = (.215 if rough else .185) + ((f.n(3.4, 47, 3) - .5) * .13 * f.inner if rough else 0)
    s = d - w
    if not floor and exits != 2:      # dead ends and crossings widen into a small chamber
        r = np.hypot(f.x, f.y) if rough else np.max([f.x * np.cos(t) + f.y * np.sin(t) for t in np.radians(range(0, 360, 60))], 0)
        s = np.minimum(s, r - (.31 if exits == 1 else .27) + ((f.n(3, 48, 3) - .5) * .14 if rough else 0))
    return np.clip(np.minimum(sd, s), -.5, .5)


def depth(k):
    d = 0
    while k in PARENT:
        k = PARENT[k]
        d += 1
    return d


def transition(f, parent, child, sd, A, B):
    n = f.n(9, 50) - .5
    out = {}
    edge = f.mix(n, lambda i: 0 * n)
    if child == "water":
        k = smooth(-.012, .012, sd)
        out = {q: lerp(A[q], B[q], k) for q in A}
        wet = smooth(-.13, -.02, sd + n * .03) * (1 - k)
        out["c"] = out["c"] * (1 - .38 * wet)[..., None]
        out["h"] = lerp(A["h"] * smooth(0, -.2, sd) - .02 * smooth(-.2, 0, sd), B["h"], k)
        out["fluid"] = np.where(sd > 0, np.clip(.05 + sd * 2, 0, 1), 0)
        return out
    if child == "abyss":
        k = smooth(-.03, .02, sd + edge * .1)
        out = {q: lerp(A[q], B[q], k) for q in A}
        out["c"] = out["c"] * (1 - .35 * smooth(-.09, -.0, sd) * (1 - k))[..., None]
        return out
    if child == "peaks":
        k = smooth(-.02, .06, sd + n * .1)
        out = {q: lerp(A[q], B[q], k) for q in A}
        out["h"] = lerp(A["h"], B["h"], smooth(0, .05, sd))
        return out
    if child in ("rock", "wall"):
        w = .11 if child == "rock" else .02
        k = smooth(0, w, sd + (edge * .08 if child == "rock" else 0))
        out = {q: lerp(A[q], B[q], k if q == "h" else smooth(0, .03, sd)) for q in A}
        out["c"] = out["c"] * (1 - .3 * smooth(-.12, 0, sd) * (sd < 0))[..., None]
        return out
    if child == "lava":
        k = smooth(-.01, .02, sd + edge * .06)
        out = {q: lerp(A[q], B[q], k) for q in A}
        burn = smooth(-.24, -.02, sd) * (1 - k)
        out["c"] = lerp(out["c"], rgb("#1a1010") + 0 * out["c"], burn * .75)
        out["h"] = out["h"] + smooth(-.16, -.04, sd) * smooth(.01, -.05, sd) * .05
        out["glow"] = np.maximum(out["glow"], burn ** 4 * .25)
        return out
    if child in ("temple", "dungeon"):
        # stone by stone: whole slabs go missing near the border
        if child == "temple":
            cx, cy, joint = hexstones(f)
        else:
            _, joint, cc = voronoi(f, 38, f.seed)
            cx, cy = cc[..., 0], cc[..., 1]
        step = f.x[0, 1] - f.x[0, 0]
        ix = np.clip(np.round((cx - f.x[0, 0]) / step).astype(int), 0, f.x.shape[1] - 1)
        iy = np.clip(np.round((cy - f.y[0, 0]) / step).astype(int), 0, f.x.shape[0] - 1)
        k2 = Field(cx, cy, f.corners, f.features, f.seed, pure_edge=.16)
        lost = k2.n(13, 51, 2) - .5
        k = ((sd[iy, ix] + lost * .28) > -.02).astype(float) * smooth(-.004, .012, joint)
        out = {q: lerp(A[q], B[q], k) for q in A}
        return out
    if child == "cave":
        k = smooth(-.03, .05, sd + n * .16)
        out = {q: lerp(A[q], B[q], k) for q in A}
        out["h"] = out["h"] + smooth(.12, .0, np.abs(sd + n * .1)) * .05
        return out
    if child in ("snow", "swamp", "ice", "forest", "sand"):
        w = {"snow": .05, "swamp": .06, "ice": .02, "forest": .1, "sand": .05}[child]
        j = {"snow": .3, "swamp": .16, "ice": .05, "forest": .1, "sand": .2}[child]
        k = smooth(-w, w, sd + n * j)
        out = {q: lerp(A[q], B[q], k) for q in A}
        if child == "swamp":
            out["fluid"] = out["fluid"] * (k > .5)
        return out
    raise KeyError(child)


def to_mesh(o):
    res = len(o["g"])
    v = np.stack([o["x"], o["y"], o["h"]], -1).reshape(-1, 3)
    i = np.arange(res * res).reshape(res, res)
    a, b, c, d = i[:-1, :-1].ravel(), i[:-1, 1:].ravel(), i[1:, 1:].ravel(), i[1:, :-1].ravel()
    faces = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
    m = np.stack([o["fluid"], o["sway"], o["glow"]], -1).reshape(-1, 3)
    return Mesh(v, faces, np.clip(o["c"], 0, 1).reshape(-1, 3), np.clip(m, 0, 1), True)
