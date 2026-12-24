"""Tiny numpy mesh kit. A Mesh is vertices + triangles with a colour and a "living" mask per vertex.

Mask channels: 0 = fluid depth (0 dry .. 1 deep), 1 = wind sway, 2 = glow.
Units: hex circumradius = 1, x right, y up (north), z towards the viewer.
"""
import numpy as np

TAU = np.pi * 2


class Mesh:
    __slots__ = ("v", "f", "c", "m", "s")

    def __init__(self, v, f, c, m=(0, 0, 0), s=False):
        self.v = np.asarray(v, np.float32).reshape(-1, 3)
        self.f = np.asarray(f, np.int32).reshape(-1, 3)
        n = len(self.v)
        self.c = np.broadcast_to(np.asarray(c, np.float32), (n, 3)).copy()
        self.m = np.broadcast_to(np.asarray(m, np.float32), (n, 3)).copy()
        self.s = np.broadcast_to(np.asarray(s, bool), (len(self.f),)).copy()

    def move(self, x=0, y=0, z=0):
        self.v = self.v + np.array([x, y, z], np.float32)
        return self

    def scale(self, x, y=None, z=None):
        y = x if y is None else y
        z = x if z is None else z
        self.v = self.v * np.array([x, y, z], np.float32)
        return self

    def rot(self, a, axis="z"):
        c, s = np.cos(a), np.sin(a)
        r = {"z": [[c, -s, 0], [s, c, 0], [0, 0, 1]], "x": [[1, 0, 0], [0, c, -s], [0, s, c]],
             "y": [[c, 0, s], [0, 1, 0], [-s, 0, c]]}[axis]
        self.v = self.v @ np.array(r, np.float32).T
        return self

    def copy(self):
        return Mesh(self.v.copy(), self.f.copy(), self.c.copy(), self.m.copy(), self.s.copy())

    def tint(self, k):
        self.c = np.clip(self.c * np.asarray(k, np.float32), 0, 1)
        return self

    def shade_z(self, lo, hi, bottom, top=1.0):
        """Darken low vertices: cheap contact shading on tall props."""
        t = np.clip((self.v[:, 2:3] - lo) / max(hi - lo, 1e-6), 0, 1)
        self.c = np.clip(self.c * (bottom + (top - bottom) * t), 0, 1)
        return self


def join(parts):
    parts = [p for p in parts if p is not None and len(p.v)]
    if not parts:
        return Mesh(np.zeros((0, 3)), np.zeros((0, 3)), (0, 0, 0))
    off = np.cumsum([0] + [len(p.v) for p in parts[:-1]])
    out = Mesh.__new__(Mesh)
    out.v = np.concatenate([p.v for p in parts])
    out.f = np.concatenate([p.f + o for p, o in zip(parts, off)])
    out.c = np.concatenate([p.c for p in parts])
    out.m = np.concatenate([p.m for p in parts])
    out.s = np.concatenate([p.s for p in parts])
    return out


def rgb(h, k=1.0):
    """sRGB hex -> linear colour."""
    h = h.lstrip("#")
    v = np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    return np.clip(np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4) * k, 0, 1).astype(np.float32)


# --- primitives -------------------------------------------------------------------------------

def box(sx, sy, sz, c, bevel=0.0, m=(0, 0, 0)):
    """Box standing on z=0; `bevel` insets the top so edges catch the light."""
    x, y, b = sx / 2, sy / 2, bevel
    rings = [[(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0)]]
    if b:
        rings.append([(-x, -y, sz - b), (x, -y, sz - b), (x, y, sz - b), (-x, y, sz - b)])
    x, y = x - b, y - b
    rings.append([(-x, -y, sz), (x, -y, sz), (x, y, sz), (-x, y, sz)])
    return _rings(rings, c, m, cap=True)


def _rings(rings, c, m=(0, 0, 0), cap=True, smooth=False):
    n = len(rings[0])
    v = np.array(rings, np.float32).reshape(-1, 3)
    f = []
    for r in range(len(rings) - 1):
        a = r * n + np.arange(n)
        b = r * n + (np.arange(n) + 1) % n
        f += [np.stack([a, b, b + n], 1), np.stack([a, b + n, a + n], 1)]
    if cap:
        t = (len(rings) - 1) * n
        f.append(np.array([[t, t + i, t + i + 1] for i in range(1, n - 1)]))
    return Mesh(v, np.concatenate(f), c, m, smooth)


def lathe(profile, c, n=20, m=(0, 0, 0), smooth=True, flute=0.0, flutes=0, phase=0.0):
    """Surface of revolution from [(radius, z), ...], bottom to top."""
    a = np.linspace(0, TAU, n, endpoint=False) + phase
    k = 1 - flute * (0.5 + 0.5 * np.cos(a * flutes)) if flutes else np.ones(n)
    return _rings([[(r * k[i] * np.cos(t), r * k[i] * np.sin(t), z) for i, t in enumerate(a)] for r, z in profile], c, m, True, smooth)


def cyl(r, h, c, n=16, m=(0, 0, 0), bevel=0.0, top=None):
    t = r if top is None else top
    prof = [(r, 0), (t, h - bevel), (t - bevel, h)] if bevel else [(r, 0), (t, h)]
    return lathe(prof, c, n, m, smooth=False)


def cone(r, h, c, n=16, m=(0, 0, 0), smooth=False):
    return lathe([(r, 0), (max(r * .02, 1e-4), h)], c, n, m, smooth)


def between(a, b, r0, r1, c, n=7, m=(0, 0, 0)):
    """Tapered rod between two points."""
    a, b = np.array(a, float), np.array(b, float)
    d = b - a
    L = np.linalg.norm(d) or 1e-6
    d /= L
    u = np.cross(d, [0, 0, 1] if abs(d[2]) < .9 else [1, 0, 0])
    u /= np.linalg.norm(u)
    w = np.cross(d, u)
    t = np.linspace(0, TAU, n, endpoint=False)
    ring = np.cos(t)[:, None] * u + np.sin(t)[:, None] * w
    return _rings([a + ring * r0, b + ring * r1], c, m, True, True)


def tube(points, radii, c, n=8, m=(0, 0, 0)):
    pts = np.array(points, float)
    radii = np.broadcast_to(radii, len(pts))
    tan = np.gradient(pts, axis=0)
    tan /= np.linalg.norm(tan, axis=1, keepdims=True) + 1e-9
    t = np.linspace(0, TAU, n, endpoint=False)
    rings = []
    ref = np.array([0.13, 0.31, 0.94])
    for p, d, r in zip(pts, tan, radii):
        u = np.cross(d, ref)
        u /= np.linalg.norm(u) + 1e-9
        w = np.cross(d, u)
        rings.append(p + (np.cos(t)[:, None] * u + np.sin(t)[:, None] * w) * r)
    return _rings(rings, c, m, True, True)


_ICO = {}


def ico(sub=2):
    if sub in _ICO:
        return _ICO[sub]
    p = (1 + 5 ** .5) / 2
    v = np.array([(-1, p, 0), (1, p, 0), (-1, -p, 0), (1, -p, 0), (0, -1, p), (0, 1, p), (0, -1, -p), (0, 1, -p),
                  (p, 0, -1), (p, 0, 1), (-p, 0, -1), (-p, 0, 1)], float)
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    f = np.array([(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6),
                  (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)])
    for _ in range(sub):
        e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
        u, inv = np.unique(e, axis=0, return_inverse=True)
        inv = inv.reshape(-1)
        mid = v[u].mean(1)
        mid /= np.linalg.norm(mid, axis=1, keepdims=True)
        n, k = len(v), len(f)
        a, b, c = inv[:k] + n, inv[k:2 * k] + n, inv[2 * k:] + n
        v = np.concatenate([v, mid])
        f = np.concatenate([np.stack([f[:, 0], a, c], 1), np.stack([f[:, 1], b, a], 1), np.stack([f[:, 2], c, b], 1), np.stack([a, b, c], 1)])
    _ICO[sub] = (v, f)
    return _ICO[sub]


def ball(r, c, sub=2, m=(0, 0, 0), smooth=True):
    v, f = ico(sub)
    return Mesh(v * r, f, c, m, smooth)


def rock(r, c, rng, sub=2, flat=.75, rough=.28, m=(0, 0, 0), sides=9):
    """Faceted boulder: a sphere cut by random planes."""
    v, f = ico(sub)
    d = np.ones(len(v))
    for _ in range(sides):
        n = rng.normal(size=3)
        n /= np.linalg.norm(n)
        cut = rng.uniform(1 - rough * 1.6, 1 - rough * .3)
        k = v @ n
        d = np.where(k > 1e-3, np.minimum(d, cut / np.maximum(k, 1e-3)), d)
    v2 = v * d[:, None] * r * np.array([1, 1, flat])
    col = np.asarray(c) * (0.82 + 0.3 * np.clip(v[:, 2:3], 0, 1)) * rng.uniform(.9, 1.1)
    return Mesh(v2, f, np.clip(col, 0, 1), m, False)


def leaves(center, radius, count, size, colors, rng, sway=.8, flat=.8, sym=1, up=.55, m=None):
    """Cloud of leaf quads on an ellipsoid shell. sym=2/3 gives point symmetry so a tree on a tile border
    looks the same from every tile that shares it."""
    n = max(1, count // sym)
    d = rng.normal(size=(n, 3))
    d[:, 2] = np.abs(d[:, 2]) * 1.2
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    lump = 1 + .16 * np.sin(d[:, 0] * 7 + rng.uniform(0, 6)) * np.cos(d[:, 1] * 6 + rng.uniform(0, 6))
    p = d * (radius * lump * rng.uniform(.78, 1.04, n))[:, None] * [1, 1, flat]
    nn = d + rng.normal(size=(n, 3)) * .55
    nn[:, 2] += up
    nn /= np.linalg.norm(nn, axis=1, keepdims=True)
    u = np.cross(nn, rng.normal(size=(n, 3)))
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    w = np.cross(nn, u)
    s = (size * rng.uniform(.7, 1.3, n))[:, None]
    quad = np.stack([p + u * s, p + w * s * .62, p - u * s, p - w * s * .62], 1)
    colors = np.asarray(colors, float)
    t = np.clip((d[:, 2] * .75 + rng.uniform(-.2, .35, n)), 0, .999) * (len(colors) - 1)
    i = t.astype(int)
    col = colors[i] * (1 - (t - i))[:, None] + colors[np.minimum(i + 1, len(colors) - 1)] * (t - i)[:, None]
    col = col * rng.uniform(.86, 1.14, n)[:, None]
    parts = []
    base = np.arange(n) * 4
    f = np.concatenate([np.stack([base, base + 1, base + 2], 1), np.stack([base, base + 2, base + 3], 1)])
    mask = (0, sway, 0) if m is None else m
    for k in range(sym):
        q = Mesh(quad.reshape(-1, 3), f, np.repeat(np.clip(col, 0, 1), 4, 0), mask).rot(TAU * k / sym)
        parts.append(q)
    return join(parts).move(*center)


def blades(xy, z, h, colors, rng, sway=.45, width=.011, lean=.5):
    """Grass blades: one triangle each."""
    n = len(xy)
    if not n:
        return None
    a = rng.uniform(0, TAU, n)
    hh = h * rng.uniform(.6, 1.35, n)
    l = lean * hh * rng.uniform(.3, 1.3, n)
    b = a + rng.uniform(-1, 1, n) + np.pi / 2
    dx = np.stack([np.cos(b), np.sin(b)], 1) * (width * rng.uniform(.7, 1.3, n))[:, None]
    p = np.asarray(xy)
    z = np.broadcast_to(z, n)
    v = np.stack([np.c_[p - dx, z], np.c_[p + dx, z], np.c_[p + np.stack([np.cos(a), np.sin(a)], 1) * l[:, None], z + hh]], 1)
    colors = np.asarray(colors, float)
    col = colors[rng.integers(0, len(colors), n)] * rng.uniform(.85, 1.15, n)[:, None]
    cc = np.stack([col * .62, col * .62, col * 1.12], 1)
    mm = np.zeros((n, 3, 3))
    mm[:, :, 1] = [.15 * sway, .15 * sway, sway]
    return Mesh(v.reshape(-1, 3), np.arange(n * 3).reshape(-1, 3), np.clip(cc.reshape(-1, 3), 0, 1), mm.reshape(-1, 3))
