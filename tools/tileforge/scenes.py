"""Dress a tile: scatter for every terrain, the landmarks and the free-standing objects."""
import numpy as np
from ground import AP, build, corner, edge_dir, edge_mid, to_mesh
from mesh import TAU, Mesh, ball, between, blades, box, cone, cyl, join, lathe, leaves, rgb, rock, tube
from props import *  # noqa: F403  (the prop library)
import props as P

A = np.array


class Stage:
    def __init__(self, spec, seed):
        self.spec, self.seed = spec, seed
        self.o = build(spec["corners"], spec["features"], seed)
        self.rng = np.random.default_rng(seed * 31 + 7)
        self.parts = []
        self.taken = []
        self.reserve = None
        self.id = spec["id"]
        self.variant = int(self.id.rsplit("-", 1)[1]) if self.id.rsplit("-", 1)[-1].isdigit() else 1

    def grid(self, name, x, y):
        g = self.o["g"]
        st = g[1] - g[0]
        i = np.clip(((np.asarray(y) - g[0]) / st + .5).astype(int), 0, len(g) - 1)
        j = np.clip(((np.asarray(x) - g[0]) / st + .5).astype(int), 0, len(g) - 1)
        return self.o[name][i, j]

    def z(self, x, y):
        return float(self.grid("h", x, y))

    def kind(self, x, y, margin=0.0):
        """Terrain under a point; None when closer than `margin` to the seam between two terrains."""
        if self.o["child"] is None:
            return self.o["parent"]
        s = float(self.grid("sd", x, y))
        if abs(s) < margin:
            return None
        return self.o["child"] if s > 0 else self.o["parent"]

    def clear(self, x, y, r):
        """Is there room for something of radius r (paths, rivers, reserved areas, other props)?"""
        for k in ("path", "river", "rampart"):
            if self.o[k] is not None and float(self.grid(k, x, y)) < .17 + r * .8:
                return False
        if self.reserve and np.hypot(x - self.reserve[0], y - self.reserve[1]) < self.reserve[2] + r:
            return False
        return all(np.hypot(x - a, y - b) > r + c for a, b, c in self.taken)

    def put(self, mesh, x=0.0, y=0.0, dz=0.0, a=None, r=None):
        if a is not None:
            mesh.rot(a)
        self.parts.append(mesh.move(x, y, self.z(x, y) + dz))
        if r:
            self.taken.append((x, y, r))

    def spots(self, n, r, terrain, edge=None, margin=0.0, tries=60):
        """Random free places, all inside the tile."""
        out = []
        for _ in range(n * tries):
            if len(out) >= n:
                break
            p = self.rng.uniform(-.95, .95, 2)
            if max(p @ edge_dir(i) for i in range(6)) > AP - (r if edge is None else edge):
                continue
            if self.kind(*p, margin) != terrain or not self.clear(*p, r):
                continue
            self.taken.append((*p, r))
            out.append(p)
        return out


# --- scatter --------------------------------------------------------------------------------------

GRASS = [rgb(c) for c in ("#5f8a2a", "#7aa138", "#94b548", "#b3bf58")]


def grass_cover(S, terrain="grass", density=5200, colors=GRASS, h=.05):
    n = int(density * 4 * .8)
    p = S.rng.uniform(-1.02, 1.02, (n, 2))
    keep = np.ones(n, bool)
    if S.o["child"] is not None:
        sd = S.grid("sd", p[:, 0], p[:, 1]) * (1 if S.o["child"] == terrain else -1)
        keep &= sd > S.rng.uniform(-.015, .05, n)
    for k, w in (("path", .15), ("river", .2), ("rampart", .15)):
        if S.o[k] is not None:
            keep &= S.grid(k, p[:, 0], p[:, 1]) > w + S.rng.uniform(-.03, .03, n)
    if S.reserve:
        keep &= np.hypot(p[:, 0] - S.reserve[0], p[:, 1] - S.reserve[1]) > S.reserve[2] * S.rng.uniform(.75, 1, n)
    p = p[keep]
    b = blades(p, S.grid("h", p[:, 0], p[:, 1]) - .004, h, colors, S.rng)
    # blades take the light and dark patches of the ground below them
    under = np.repeat(S.grid("c", p[:, 0], p[:, 1]), 3, 0)
    b.c = np.clip(b.c * .45 + under * b.c.mean(1, keepdims=True) / .27 * .75, 0, 1)
    S.parts.append(b)


def dress_grass(S, sparse=False):
    grass_cover(S)
    v = S.variant if S.o["child"] is None else 1
    pure = S.o["child"] is None and not S.reserve
    k = 0 if sparse else 1
    for p in S.spots({1: 1, 2: 3, 3: 0, 4: 2}.get(v, 1) * k if pure else 0, .07, "grass", .12, .1):
        S.put(bush(S.rng.uniform(.06, .1), S.rng), *p)
    for p in S.spots((2 if v != 3 else 5) * k, .05, "grass", .1, .08):
        S.put(rock(S.rng.uniform(.02, .045), STONE, S.rng, 1), *p)
    for p in S.spots({1: 1, 2: 1, 3: 2, 4: 4, 5: 0, 6: 0}.get(v, 1) * (k if pure else 1), .06, "grass", .16, .1):
        S.put(flowers(S.rng.integers(4, 11), .06, S.rng), *p)
    if pure and v == 5:       # a stand of trees
        for p in S.spots(6, .13, "grass", .15):
            S.put(tree(S.rng.uniform(.12, .19), S.rng, [OAK, OAK2, JUNGLE][S.rng.integers(3)]) if S.rng.random() < .7 else pine(.15, S.rng), *p)
    if pure and v == 6:       # an outcrop
        for p in S.spots(3, .12, "grass", .2):
            for k in range(5):
                S.put(rock(S.rng.uniform(.04, .1), STONE * S.rng.uniform(.8, 1), S.rng, 2, 1.0), *(p + S.rng.normal(size=2) * .07))
            S.put(bush(.07, S.rng), *(p + .1))
    if pure and v == 2:
        for p in S.spots(1, .19, "grass", .24):
            S.put(tree(.19, S.rng, OAK2), *p)


def forest_trees(S, colors=OAK, clear=None):
    """Trees on corners and edges are point symmetric, so the canopy runs on into the next tile."""
    o = S.o
    cs = S.spec["corners"]
    for i in range(6):
        if cs[i] == "forest":
            p = corner(i)
            t = tree(.27, np.random.default_rng(77), colors, .5, sym=3).rot(-np.radians(60 * i))
            S.parts.append(t.move(*p, .02))
            S.taken.append((*p, .2))
            if cs[(i + 1) % 6] == "forest":
                q = edge_mid(i)
                t = tree(.235, np.random.default_rng(78), colors, .42, sym=2).rot(-np.radians(60 * i))
                S.parts.append(t.move(*q, .02))
                S.taken.append((*q, .17))
    pals = [colors, colors, OAK2, JUNGLE]
    for r, n in ((.2, 9), (.15, 9), (.1, 12)):
        for p in S.spots(n, r * .8, "forest", r * .72, .07):
            if S.rng.random() < .24:
                S.put(pine(r * .95, S.rng), *p)
            else:
                S.put(tree(r * S.rng.uniform(.95, 1.12), S.rng, pals[S.rng.integers(4)], r * S.rng.uniform(1.5, 2.1)), *p)
    p = S.rng.uniform(-1, 1, (3000, 2))
    if S.reserve:
        p = p[np.hypot(p[:, 0], p[:, 1]) > .42]
    if S.o["child"] is not None:
        p = p[S.grid("sd", p[:, 0], p[:, 1]) > 0]
    S.parts.append(blades(p, S.grid("h", p[:, 0], p[:, 1]), .06, [rgb("#3a5a20"), rgb("#567a2a")], S.rng))


def dress_sand(S):
    for p in S.spots(5, .03, "sand", .08, .05):
        S.put(rock(S.rng.uniform(.012, .03), rgb("#c9b89a"), S.rng, 1), *p)
    for p in S.spots({1: 1, 2: 1, 3: 4}.get(S.variant, 1) if S.o["child"] is None and S.o["parent"] == "sand" else 1, .06, "sand", .12, .1):
        q = S.rng.normal(size=(46, 2)) * .028 + p
        S.parts.append(blades(q, S.z(*p), .085, [rgb("#a3a352"), rgb("#c5b765")], S.rng, lean=.9))
    for p in S.spots(2, .03, "sand", .1, .06):
        c = rgb(S.rng.choice(["#e2654a", "#f2f0e4", "#e8a07a"]))
        S.put(join([between((0, 0, .008), (np.cos(a) * .03, np.sin(a) * .03, .004), .008, .002, c, 5) for a in np.linspace(0, TAU, 6)[:-1]]), *p)
    if S.o["child"] is None and S.variant == 2 and not S.reserve:
        for p in S.spots(1, .2, "sand", .3):
            S.put(palm(.27, S.rng), *p)


def dress_water(S):
    if S.o["child"] is None and S.variant == 2:
        for p in S.spots(1, .07, "water", .3):
            S.put(rock(S.rng.uniform(.05, .1), rgb("#5d6468"), S.rng, 2), *p, dz=-.01)


def dress_temple(S):
    v = S.variant if S.o["child"] is None else 1
    for p in S.spots(5, .045, "temple", .08, .05):
        S.put(rock(S.rng.uniform(.015, .04), SANDSTONE, S.rng, 1), *p)
    for p in S.spots(3, .06, "temple", .1, .04):
        S.put(leaves((0, 0, 0), S.rng.uniform(.04, .08), 70, .017, OAK, S.rng, .3, .3), *p)
    if v == 2 and not S.reserve:
        for p in S.spots(2, .1, "temple", .2):
            S.put(column(.06, .32, SANDSTONE, S.rng, broken=True), *p, a=S.rng.uniform(0, 6))
        for p in S.spots(1, .2, "temple", .3):
            S.put(fallen_column(.05, .4, SANDSTONE, S.rng), *p, a=S.rng.uniform(0, 6))
    if v == 3 and not S.reserve:
        q = S.rng.normal(size=(9, 2)) * .3
        for x, y in q:
            S.put(leaves((0, 0, 0), S.rng.uniform(.06, .13), 170, .02, JUNGLE, S.rng, .35, .3), x, y)


def dress_abyss(S):
    for p in S.spots(7, .05, "abyss", .1, .09):
        s = S.rng.uniform(.03, .08)
        S.parts.append(rock(s, SANDSTONE * .75, S.rng, 2, .7).move(*p, S.rng.uniform(-.3, -.05)))


def reeds(S, p, n=46, h=.15):
    q = S.rng.normal(size=(n, 2)) * .035 + p
    S.parts.append(blades(q, S.z(*p) - .01, h, [rgb("#5d7030"), rgb("#87904a"), rgb("#a8a05a")], S.rng, width=.013, lean=.45))
    for x, y in q[:5]:
        S.parts.append(between((x, y, 0), (x + .02, y + .01, h * 1.1), .003, .003, rgb("#6d6a38"), 4, (0, .5, 0)))
        S.parts.append(between((x + .02, y + .01, h * 1.05), (x + .025, y + .012, h * 1.35), .008, .008, rgb("#5a3a1e"), 6, (0, .6, 0)))


def lilypad(r, rng, bloom=False):
    a = np.linspace(.25, TAU - .25, 16)
    v = np.r_[[[0, 0, .002]], np.c_[np.cos(a) * r, np.sin(a) * r, 0 * a + .004]]
    c = np.r_[[rgb("#5f8f3a")], np.tile(rgb("#3f7a34"), (16, 1)) * rng.uniform(.8, 1.2)]
    m = [Mesh(v, [[0, i, i + 1] for i in range(1, 16)], c, (.12, 0, 0))]
    if bloom:
        m += [Mesh([(0, 0, .01), (np.cos(b - .3) * r * .4, np.sin(b - .3) * r * .4, .02), (np.cos(b) * r * .7, np.sin(b) * r * .7, .03), (np.cos(b + .3) * r * .4, np.sin(b + .3) * r * .4, .02)], [[0, 1, 2], [0, 2, 3]], rgb("#f3c6dc")) for b in np.linspace(0, TAU, 9)[:-1]]
        m.append(ball(r * .16, rgb("#ffd75e"), 1).move(z=.02))
    return join(m).rot(rng.uniform(0, 6))


def dress_swamp(S):
    n = 0
    for _ in range(500):
        p = S.rng.uniform(-.8, .8, 2)
        if max(p @ edge_dir(i) for i in range(6)) > AP - .08 or S.kind(*p, .05) != "swamp" or not S.clear(*p, .07):
            continue
        wet = float(S.grid("fluid", *p)) > .1
        S.taken.append((*p, .06))
        if wet and S.rng.random() < .6:
            for _ in range(3):
                q = p + S.rng.normal(size=2) * .045
                if float(S.grid("fluid", *q)) > .1:
                    S.parts.append(lilypad(S.rng.uniform(.022, .045), S.rng, S.rng.random() < .25).move(*q, -.022))
        elif not wet:
            reeds(S, p)
        n += 1
        if n > 13:
            break


def dress_snow(S):
    pure = S.o["child"] is None and not S.reserve
    for p in S.spots(3, .05, "snow", .1, .08):
        r = rock(S.rng.uniform(.025, .055), rgb("#7f8894"), S.rng, 2)
        r.c = np.where(r.v[:, 2:3] > .012, rgb("#f4f8fc"), r.c)
        S.put(r, *p)
    for p in S.spots(({2: 4, 3: 1}.get(S.variant, 0)) if pure else int(S.rng.random() < .5), .12, "snow", .15, .1):
        S.put(pine(S.rng.uniform(.12, .17), S.rng, snow=True), *p)


def dress_ice(S):
    for p in S.spots(4 if S.variant == 2 or S.o["child"] else 2, .05, "ice", .1, .06):
        S.put(crystal(S.rng.uniform(.03, .055), S.rng, rgb("#bfeafa"), 5, .12), *p)


def dress_cave(S):
    pure = S.o["child"] is None and not S.reserve
    for p in S.spots(9, .035, "cave", .06, .03):
        S.put(rock(S.rng.uniform(.012, .035), rgb("#7d7067"), S.rng, 1), *p)
    if pure or S.o["child"] == "rock":
        for p in S.spots({1: 2, 2: 5, 3: 2}.get(S.variant, 2), .06, "cave", .1, .06):
            S.put(stalagmite(S.rng.uniform(.03, .055), S.rng.uniform(.1, .2), S.rng), *p)
    if pure and S.variant == 4:      # broken ground
        for p in S.spots(5, .1, "cave", .12):
            for k in range(4):
                S.put(rock(S.rng.uniform(.03, .085), rgb("#6d6159") * S.rng.uniform(.8, 1.2), S.rng, 2), *(p + S.rng.normal(size=2) * .06))
    if (pure and S.variant == 3) or (S.o["child"] == "rock" and S.rng.random() < .5):
        for p in S.spots(1, .06, "cave", .16, .07):
            for _ in range(5):
                q = p + S.rng.normal(size=2) * .035
                S.put(mushroom(S.rng.uniform(.014, .028), S.rng.uniform(.03, .06), S.rng), *q)


def dress_rock(S):
    if S.o["child"] == "rock":
        n = 0
        for _ in range(900):      # rubble at the foot of the cliff
            p = S.rng.uniform(-.9, .9, 2)
            if -.075 < float(S.grid("sd", *p)) < .0 and max(p @ edge_dir(i) for i in range(6)) < AP - .04:
                S.put(rock(S.rng.uniform(.012, .042), rgb("#8a7866") * S.rng.uniform(.7, 1.1), S.rng, 1), *p)
                n += 1
                if n > 44:
                    break
    if S.o["child"] is None and S.variant == 2:
        for p in S.spots(2, .1, "rock", .2):
            S.put(crystal(.09, S.rng, rgb("#8f7bff"), 6), *p)
    if S.o["child"] is None and S.variant == 3:      # a crack with fire far below
        d = np.abs(S.o["y"] * .8 + S.o["x"] * .5 + (S.o["f"].n(2.4, 110, 3) - .5) * .7)
        r = np.hypot(S.o["x"], S.o["y"])
        k = np.clip((.045 * np.clip(1 - r / .6, 0, 1) ** .5 - d) / .012, 0, 1) * (r < .6)
        S.o["h"] = S.o["h"] - k * .3
        paint(S, k, rgb("#ff7a1e"))
        S.o["glow"] = np.maximum(S.o["glow"], k * .9)


def dress_peaks(S):
    if S.reserve:
        return
    for _ in range(160):       # pines climb the lower slopes
        p = S.rng.uniform(-.85, .85, 2)
        if max(p @ edge_dir(i) for i in range(6)) > AP - .06 or S.kind(*p, .03) != "peaks" or not S.clear(*p, .05) or S.z(*p) > .36:
            continue
        S.put(pine(S.rng.uniform(.045, .075), S.rng), *p)
        S.taken.append((*p, .04))


def masonry(points, S, c, h=.2, w=.105, z=None):
    """A battlemented wall along a polyline."""
    pts = np.asarray(points)
    along = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    n = max(2, int(round(along[-1] / .062)))
    q = np.stack([np.interp(np.linspace(0, along[-1], n + 1), along, pts[:, k]) for k in (0, 1)], 1)
    parts = []
    for i, (a, b) in enumerate(zip(q[:-1], q[1:])):
        m, d = (a + b) / 2, b - a
        L, an = np.hypot(*d), np.arctan2(d[1], d[0])
        t = c * S.rng.uniform(.86, 1.1)
        piece = [box(L * 1.12, w, h + .06, t, .004), box(L * 1.1, w * .55, .004, c * .72).move(z=h + .06)]
        if i % 2 == 0:
            piece += [box(L * .92, .02, .04, t * 1.15, .003).move(0, s * (w / 2 - .008), h + .06) for s in (-1, 1)]
        parts.append(join(piece).rot(an).move(*m, -.02 if z is None else z))
    return join(parts)


WALLSTONE = rgb("#a59f94")


def rampart(S):
    """City walls: battlements along the axis, plus whatever the piece asks for."""
    sc, R = S.spec["scene"], S.rng
    lines = S.o["f"].lines("rampart", np.zeros(2), 0)
    gate = "path" in S.spec["features"]
    for p in lines:
        if gate:
            r = np.hypot(p[:, 0], p[:, 1])
            mid = p[len(p) // 2] if len(lines) == 1 else np.zeros(2)
            r = np.hypot(*(p - mid).T)
            S.parts.append(masonry(p[(r > .14) & (np.arange(len(p)) < len(p) // 2)], S, WALLSTONE))
            S.parts.append(masonry(p[(r > .14) & (np.arange(len(p)) > len(p) // 2)], S, WALLSTONE))
            d = p[len(p) // 2 + 1] - p[len(p) // 2 - 1]
            an = np.arctan2(d[1], d[0])
            u = d / np.hypot(*d)
            for s in (-1, 1):
                S.put(tower(.08, .36, WALLSTONE, R, rgb("#3d5a86")), *(mid + u * s * .2), r=.12)
            S.parts.append(join([box(.3, .13, .09, WALLSTONE * .95, .006).move(z=.2), *[box(.03, .02, .035, WALLSTONE * 1.15).move(x, y, .29) for x in (-.06, 0, .06) for y in (-.045, .045)],
                                 *[box(.008, .012, .2, IRON).move(x, -.02) for x in np.linspace(-.07, .07, 6)]]).rot(an).move(*mid))
        else:
            S.parts.append(masonry(p, S, WALLSTONE))
    if gate:
        return
    exits = sum(f == "rampart" for f in S.spec["features"])
    if exits == 1:
        S.put(tower(.13, .3, WALLSTONE, R), 0, 0, r=.17)
        S.put(flag(.2, rgb("#c8322f"), R, .16), 0, 0, dz=.3)
    elif exits > 2 or sc == "rampart-tower":
        p = lines[0][len(lines[0]) // 2] if exits == 2 else np.zeros(2)
        S.put(tower(.15, .38, WALLSTONE, R, rgb("#3d5a86") if exits == 2 else None), *p, r=.2)
        if exits > 2:
            S.put(brazier(.06, R, h=.04), *p, dz=.4)
    if sc == "rampart-houses":
        roofs = ["#b04a2e", "#c2703a", "#8f3f2f", "#5d6f7d", "#b5542f"]
        inner = edge_dir(1)
        for k in range(300):
            p = R.uniform(-.75, .75, 2)
            if p @ inner < .22 or max(p @ edge_dir(i) for i in range(6)) > AP - .08 or not S.clear(*p, .075):
                continue
            S.put(house(R.uniform(.14, .18), .11, R, rgb(roofs[R.integers(5)])), *p, a=R.uniform(0, 3), r=.075)


def corridor_things(S):
    """What stands in tunnels and halls."""
    sc, R, f = S.spec["scene"], S.rng, S.o["f"]
    kind = "tunnel" if "tunnel" in S.spec["features"] else "hall"
    line = f.lines(kind, np.zeros(2), .07 if kind == "tunnel" else 0)[0]
    if sc == "tunnel-mine":
        seg = np.hypot(*np.diff(line, axis=0).T)
        along = np.r_[0, np.cumsum(seg)]
        at = lambda t: A([np.interp(t, along, line[:, k]) for k in (0, 1)])
        for t in np.arange(.02, along[-1], .075):
            p, q = at(t), at(t + .01)
            an = np.arctan2(*(q - p)[::-1])
            S.put(box(.03, .19, .014, WOOD * R.uniform(.7, 1.1)), *p, a=an)
        for s in (-1, 1):
            pts = []
            for t in np.linspace(0, along[-1], 26):
                p, q = at(t), at(t + .01)
                u = (q - p) / (np.hypot(*(q - p)) + 1e-9)
                e = p + A([-u[1], u[0]]) * .06 * s
                pts.append((*e, S.z(*np.clip(e, -.95, .95)) + .024))
            S.parts.append(tube(pts, .0075, rgb("#8f939b"), 5))
        p, q = at(along[-1] * .56), at(along[-1] * .57)
        cart = join([box(.2, .13, .09, IRON * 1.3, .008).move(z=.03), box(.17, .1, .004, rgb("#1a1614")).move(z=.12)] + [rock(R.uniform(.018, .032), rgb(R.choice(["#f2c24a", "#59c8ff", "#8a7866"])), R, 1).move(*R.uniform([-.07, -.035], [.07, .035]), .125) for _ in range(16)] + [cyl(.028, .012, IRON, 12).rot(1.57, "x").move(x, y, .03) for x in (-.06, .06) for y in (-.065, .077)])
        S.put(cart, *p, a=np.arctan2(*(q - p)[::-1]), dz=.02, r=.1)
        for s in (-1, 1):       # timber frame
            pass
    if sc == "tunnel-web":
        for k in range(3):
            c = line[len(line) // 2] * .5 + R.normal(size=2) * .06
            sp = [A([np.cos(a), np.sin(a)]) for a in np.linspace(0, TAU, 9)[:-1] + R.uniform(0, 1)]
            z = S.z(*c) + .1 + .05 * k
            for r in sp:
                S.parts.append(between((*c, z), (*(c + r * .26), z + .1), .002, .002, rgb("#e8edf2"), 4))
            for t in (.07, .13, .19, .25):
                S.parts += [between((*(c + sp[i] * t), z + t * .38), (*(c + sp[(i + 1) % 8] * t), z + t * .38), .0016, .0016, rgb("#dfe6ec"), 4) for i in range(8)]
        body = join([ball(.06, rgb("#1c1518"), 2).scale(1.2, 1, .8).move(-.05, 0, .06), ball(.035, rgb("#2c2024"), 2).move(.035, 0, .05)] + [ball(.007, rgb("#ff3b2a"), 1, (0, 0, 1)).move(.062, y, .068) for y in (-.014, 0, .014)] + [tube([(.02, 0, .05), (.02 + np.cos(a) * .08, np.sin(a) * .08, .11), (.02 + np.cos(a) * .16, np.sin(a) * .16, .0)], [.008, .006, .003], rgb("#1c1518"), 5) for a in (.5, 1.1, 1.8, 2.4, -.5, -1.1, -1.8, -2.4)])
        S.put(body, *(line[len(line) // 2]), dz=.02, a=R.uniform(0, 6), r=.14)
    if sc == "hall-door":
        c = rgb("#7f7c85")
        a = np.arctan2(*edge_dir(0)[::-1])
        S.put(join([box(.12, .09, .52, c * 1.12, .012).move(0, y) for y in (-.19, .19)] + [box(.12, .42, .06, c * 1.2, .012).move(z=.5), box(.06, .32, .5, WOOD)] + [box(.09, .058, .012, WOOD2 * (.8 + .1 * (k % 3))).move(0, -.145 + k * .058, .562) for k in range(6)] + [box(.11, .02, .02, IRON).move(0, y, .562) for y in (-.1, .1)] + [ball(.02, GOLD, 2).move(0, 0, .58)]), a=a, r=.2)
    if sc == "hall-stairs":
        a = np.arctan2(*edge_dir(0)[::-1])
        S.put(join([box(.056, .3, .02 + .0 * k, STONE2 * (1.15 - k * .13)).move(.12 - k * .055, 0, -.012 - k * .045) for k in range(7)]), a=a, dz=.03, r=.24)
        x, y = S.o["x"], S.o["y"]
        u, v = x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a)
        hole = ((u < .15) & (u > -.24) & (np.abs(v) < .15)).astype(float)
        S.o["h"] = S.o["h"] - hole * .42
        paint(S, hole, rgb("#0a090c"))
        for s in (-1, 1):
            S.parts.append(box(.42, .035, .05, STONE2, .006).move(-.05, s * .17, .05).rot(a))
    if sc == "hall-trap":
        for k, p in enumerate(line[4:-4:4]):
            S.put(box(.13, .13, .008, rgb("#8d2f2a") if k % 3 == 1 else rgb("#6f6d78"), .004), *p, dz=.008, a=np.arctan2(*edge_dir(0)[::-1]))
        for s in (-.13, 0, .13):
            u = edge_dir(0)
            nrm = A([-u[1], u[0]])
            S.parts += [cone(.014, .13, IRON * 1.7, 6).move(*(u * s + nrm * t), .05) for t in np.linspace(-.12, .12, 5)]
        S.taken.append((0, 0, .2))


def dress_lava(S):
    for p in S.spots(5, .07, "lava", .1, .1):
        s = S.rng.uniform(.03, .08)
        S.put(rock(s, rgb("#2c1c1a"), S.rng, 2, .4), *p, dz=-.01)


def dress_dungeon(S):
    pure = S.o["child"] is None and not S.reserve
    for p in S.spots(5, .035, "dungeon", .06, .03):
        S.put(rock(S.rng.uniform(.01, .026), rgb("#7d7c84"), S.rng, 1), *p)
    if pure and S.variant == 2:
        for p in S.spots(1, .1, "dungeon", .25):
            for _ in range(7):
                q = p + S.rng.normal(size=2) * .05
                a = S.rng.uniform(0, 6)
                S.parts.append(between((q[0], q[1], .07), (q[0] + np.cos(a) * .07, q[1] + np.sin(a) * .07, .07), .006, .006, BONE, 6))
            S.put(skull(.032, S.rng), *p, a=S.rng.uniform(0, 6))
    if pure and S.variant == 4:      # a mosaic
        for r, c in ((.36, "#8f7a4e"), (.33, "#3b4a63"), (.24, "#8f7a4e"), (.215, "#6b2b33")):
            S.put(cyl(r, .004, rgb(c), 40), dz=.004 + (.4 - r) * .02)
        S.put(join([Mesh([(0, 0, 0), (np.cos(a) * .2, np.sin(a) * .2, 0), (np.cos(a + .39) * .08, np.sin(a + .39) * .08, 0)], [[0, 1, 2]], rgb("#d6b866")) for a in np.linspace(0, TAU, 9)[:-1]] + [Mesh([(0, 0, 0), (np.cos(a - .39) * .08, np.sin(a - .39) * .08, 0), (np.cos(a) * .2, np.sin(a) * .2, 0)], [[0, 1, 2]], rgb("#9c7d3b")) for a in np.linspace(0, TAU, 9)[:-1]]), dz=.016)
    if pure and S.variant == 3:
        S.parts.append(join([cyl(.13, .004, rgb("#0c0b0f"), 24), *[box(.012, .26 * (1 - (k / 4) ** 2 * .7), .012, IRON).move(x=k * .035) for k in range(-3, 4)], lathe([(.13, 0), (.13, .02), (.16, .02), (.165, 0)], STONE2, 24, smooth=False)]).move(.1, -.05, .055))


def wall_torches(S, terrain):
    """Torches on the walls, facing the room."""
    sd, n = S.o["sd"], 0
    for _ in range(4000):
        p = S.rng.uniform(-.75, .75, 2)
        if .012 < float(S.grid("sd", *p)) < .03 and max(p @ edge_dir(i) for i in range(6)) < AP - .12 and S.clear(*p, .2):
            e = .03
            g = A([float(S.grid("sd", p[0] + e, p[1]) - S.grid("sd", p[0] - e, p[1])), float(S.grid("sd", p[0], p[1] + e) - S.grid("sd", p[0], p[1] - e))])
            g /= np.linalg.norm(g) + 1e-6
            q = p - g * .045
            S.parts.append(join([between((*(p), .38), (*q, .44), .009, .012, DARKWOOD, 6), flame(.032, .08, S.rng, n=12).move(*q, .44)]))
            S.taken.append((*p, .3))
            n += 1
            if n >= 2:
                break


def dress(S):
    feats = set(S.spec["features"])
    if "rampart" in feats:
        rampart(S)
    if feats & {"tunnel", "hall"}:
        corridor_things(S)
    ground = set(S.spec["corners"]) | ({"cave"} if "tunnel" in feats else set()) | ({"dungeon"} if "hall" in feats else set())
    for t in sorted(ground):
        if t == "forest":
            forest_trees(S)
        elif t != "wall":
            globals()["dress_" + t](S)
    if S.o["child"] == "wall":
        wall_torches(S, "dungeon")
    if "tunnel" in feats and S.spec["scene"] != "tunnel-web":
        wall_torches(S, "cave")
    if S.o["river"] is not None:
        for _ in range(26):
            for _ in range(60):
                p = S.rng.uniform(-.8, .8, 2)
                d = float(S.grid("river", *p))
                if .165 < d < .225 and max(p @ edge_dir(i) for i in range(6)) < AP - .06 and (S.o["path"] is None or S.grid("path", *p) > .19):
                    S.put(rock(S.rng.uniform(.018, .042), STONE, S.rng, 1), *p)
                    break


# --- landmarks ------------------------------------------------------------------------------------

def flat(S, r, z=None, k=1.0):
    """Level the ground under a building."""
    d = np.hypot(S.o["x"], S.o["y"])
    t = np.clip((r * 1.25 - d) / (r * .25), 0, 1) * k
    S.o["h"] = S.o["h"] * (1 - t) + (S.o["h"][len(d) // 2, len(d) // 2] if z is None else z) * t


def paint(S, mask, col, k=1.0):
    S.o["c"] = S.o["c"] * (1 - mask * k)[..., None] + np.asarray(col) * (mask * k)[..., None]


def dirt(S, r, col="#a58559", k=.85, x=0, y=0):
    d = np.hypot(S.o["x"] - x, S.o["y"] - y) + (S.o["f"].n(7, 90) - .5) * .12
    m = np.clip((r - d) / .08, 0, 1)
    paint(S, m, rgb(col) * (.75 + .5 * S.o["f"].n(14, 91))[..., None], k)
    S.o["sway"] = S.o["sway"] * (1 - m)


def lm_village(S):
    R = S.rng
    dirt(S, .24)
    roofs = ["#b04a2e", "#c2703a", "#8f3f2f", "#5d6f7d", "#b5542f", "#7a4a35"]
    for i, (x, y, a, s) in enumerate([(-.33, -.3, .3, 1.1), (.02, -.55, -.15, .95), (-.6, .02, 1.45, 1), (.36, .36, .35, 1.15), (.63, .02, 1.7, .95), (.0, .55, .1, 1), (.3, -.27, -.9, .9)]):
        if S.clear(x, y, .1):
            S.put(house(.27 * s, .19 * s, R, rgb(roofs[i % 6])), x, y, a=a, r=.17)
    S.put(OBJ["well"](R).scale(.15), .02, .0, r=.1)
    for p in S.spots(4, .1, "grass", .14):
        S.put(tree(R.uniform(.09, .13), R), *p)


def lm_castle(S):
    R = S.rng
    c = rgb("#a9a49b")
    flat(S, .62)
    dirt(S, .56, "#9c8a68")
    a0 = np.arctan2(*edge_dir(0)[::-1])
    parts = []
    s = .4
    pts = [A([s, s]), A([-s, s]), A([-s, -s]), A([s, -s])]
    for i in range(4):
        p, q = pts[i], pts[(i + 1) % 4]
        m, d = (p + q) / 2, q - p
        L, an = np.hypot(*d), np.arctan2(d[1], d[0])
        if i == 3:      # gate wall
            for k in (-1, 1):
                parts.append(box(L * .34, .075, .22, c, .005).move(k * L * .33).rot(an).move(*m))
                parts.append(tower(.06, .32, c, R).move(k * L * .15).rot(an).move(*m))
            parts.append(box(L * .24, .08, .06, c * .9).move(z=.18).rot(an).move(*m))
            parts.append(box(.13, .2, .012, WOOD).move(0, -.1, .005).rot(an + np.pi).move(*(m)))
        else:
            parts.append(box(L, .075, .22, c, .005).rot(an).move(*m))
        parts += [box(.032, .02, .03, c * 1.12).move(x, sd * .03, .22).rot(an).move(*m) for x in np.linspace(-L * .42, L * .42, 11) for sd in (-1, 1) if not (i == 3 and abs(x) < L * .17)]
        parts.append(tower(.105, .4, c, R, rgb("#3d5a86")).move(*p))
    parts.append(tower(.17, .58, c * 1.05, R).move(-.1, 0))
    parts.append(tower(.08, .74, c, R, rgb("#a63d34")).move(-.2, .1))
    parts.append(house(.24, .15, R, rgb("#3d5a86"), c, .15).rot(.0).move(.05, .24))
    parts.append(house(.2, .13, R, rgb("#a63d34"), c, .11).move(.08, -.25))
    parts.append(flag(.18, rgb("#c8322f"), R, .15).move(-.1, 0, .6))
    S.put(join(parts), a=a0, r=.6)
    for p in S.spots(7, .08, "grass", .1):
        S.put(tree(R.uniform(.07, .11), R), *p)


def lm_farm(S):
    R = S.rng
    for (x, y, a, w, h, cs) in ((-.32, .25, .2, .56, .44, ("#6b4a2a", "#c9a53c")), (.3, .34, -.15, .46, .4, ("#5f4326", "#6f9a34")), (-.2, -.42, .1, .5, .32, ("#6b4a2a", "#b98f35"))):
        ca, sa = np.cos(a), np.sin(a)
        u, v = (S.o["x"] - x) * ca + (S.o["y"] - y) * sa, -(S.o["x"] - x) * sa + (S.o["y"] - y) * ca
        m = np.clip((w / 2 - np.abs(u)) / .015, 0, 1) * np.clip((h / 2 - np.abs(v)) / .015, 0, 1)
        fur = .5 + .5 * np.cos(v * TAU / .058)
        paint(S, m, rgb(cs[0]) * (.55 + .7 * fur)[..., None])
        S.o["h"] = S.o["h"] * (1 - m) + (.03 + .022 * fur) * m
        rows = np.arange(-h / 2 + .03, h / 2, .058)
        q = A([(R.uniform(-w / 2 + .02, w / 2 - .02), r + R.normal() * .006) for r in rows for _ in range(210)])
        q = np.c_[q[:, 0] * ca - q[:, 1] * sa + x, q[:, 0] * sa + q[:, 1] * ca + y]
        S.parts.append(blades(q, .045, .085, [rgb(cs[1]), rgb(cs[1]) * 1.25, rgb(cs[1]) * .8], R, .8, .01, .35))
        S.taken += [(x + ca * k * w * .3, y + sa * k * w * .3, h * .55) for k in (-1, 0, 1)]
    S.put(house(.36, .24, R, rgb("#a03a2a"), rgb("#8e3b2c"), .16), .42, -.3, a=.5, r=.22)
    for p in ((.18, -.12), (.1, -.2), (.68, -.05)):
        S.put(cyl(.045, .07, rgb("#dcb44c"), 14).rot(1.57, "x").move(0, .035, .045), *p, a=R.uniform(0, 6), r=.06)
    for p in S.spots(3, .09, "grass", .1):
        S.put(tree(.1, R), *p)


def lm_windmill(S):
    R = S.rng
    dirt(S, .3)
    e = edge_dir(0)
    p = -e * .12
    b = join([tower(.15, .4, rgb("#e0d3b8"), R, rgb("#7a4a30")), box(.05, .02, .09, DARKWOOD).move(0, -.15)])
    S.put(b, *p, r=.2)
    hub = A([p[0] + .1, p[1] - .16, .52])
    for k in range(4):
        a = TAU * k / 4 + .4
        d = A([np.cos(a), np.sin(a) * .8, np.sin(a) * .25])
        S.parts.append(between(hub, hub + d * .4, .008, .005, DARKWOOD, 5))
        q = A([-d[1], d[0], 0])
        v = [hub + d * .08, hub + d * .4, hub + d * .4 + q * .1, hub + d * .08 + q * .1]
        S.parts.append(Mesh(v, [[0, 1, 2], [0, 2, 3]], rgb("#f0e6cd"), (0, .25, 0)))
        S.parts += [between(hub + d * t, hub + d * t + q * .1, .003, .003, WOOD, 4) for t in np.linspace(.1, .4, 7)]
    q = R.uniform(-.8, .8, (5200, 2))
    ok = (np.hypot(q[:, 0] + .25, q[:, 1] - .3) < .42) & (S.grid("path", q[:, 0], q[:, 1]) > .2) & (np.hypot(q[:, 0] - p[0], q[:, 1] - p[1]) > .2)
    S.parts.append(blades(q[ok], .04, .1, [rgb("#d5a93a"), rgb("#e9c45a"), rgb("#b98a2c")], R, .9, .01, .4))


def lm_camp(S):
    R = S.rng
    dirt(S, .36)
    S.put(campfire(.095, R), 0, 0, r=.16)
    for a, c in ((.5, "#9a3b2f"), (2.4, "#3c6a7a"), (4.4, "#7a6a34")):
        x, y = np.cos(a) * .43, np.sin(a) * .43
        S.put(tent(.17, rgb(c), R), x, y, a=a + np.pi, r=.22)
    for a in (1.4, 3.4, 5.4):
        S.put(between((-.1, 0, .03), (.1, 0, .03), .028, .026, WOOD, 9), np.cos(a) * .24, np.sin(a) * .24, a=a + 1.57, r=.08)
    S.put(crate(.08, R), .62, -.12, a=.3, r=.07)
    S.put(barrel(.042, .09, R), .6, -.26, r=.06)
    for p in S.spots(5, .11, "grass", .12):
        S.put(tree(R.uniform(.1, .15), R) if R.random() < .6 else pine(.13, R), *p)


def lm_standing_stones(S):
    R = S.rng
    dirt(S, .28, "#7f8a5a", .6)
    for k in range(9):
        a = TAU * k / 9
        s = box(.1, .055, R.uniform(.24, .34), STONE * R.uniform(.85, 1.1), .02)
        s.v[:, :2] *= 1 - .25 * s.v[:, 2:3]
        s.rot(R.uniform(-.12, .12), "x").rot(a + 1.57)
        S.put(s, np.cos(a) * .46, np.sin(a) * .46, r=.08)
        if k in (0, 2, 5):
            b = a + TAU / 18
            S.parts.append(box(.34, .07, .05, STONE * 1.05, .01).rot(b + 1.57).move(np.cos(b) * .44, np.sin(b) * .44, .34))
    S.put(rune_ring(.27, rgb("#58e0c8"), .9), 0, 0, dz=.02)
    S.put(rock(.09, STONE2, R, 2, .5), 0, 0, dz=.02, r=.12)


def lm_graveyard(S):
    R = S.rng
    paint(S, np.ones_like(S.o["h"]), rgb("#4b4f35"), .35)
    for r in range(3):
        for k in range(4):
            x, y = -.48 + k * .24 + R.normal() * .02, -.42 + r * .27 + R.normal() * .02
            if r == 2 and k > 1:
                continue
            S.put(box(.12, .2, .025, rgb("#5a4a35"), .01), x, y - .1, dz=-.01)
            g = join([box(.085, .025, .1, STONE * R.uniform(.7, 1), .004), cyl(.042, .025, STONE * .95, 12).rot(1.57, "x").move(0, .0125, .1)]) if R.random() < .6 else join([box(.022, .02, .16, STONE), box(.09, .02, .022, STONE).move(z=.1)])
            S.put(g.rot(R.uniform(-.25, .25), "x"), x, y, a=R.uniform(-.3, .3), r=.09)
    S.put(join([box(.3, .24, .17, STONE2, .01), gable(.32, .26, .1, .17, rgb("#4c5560"), R, 5), box(.07, .01, .11, rgb("#1a1512")).move(0, -.122)]), .36, .34, a=.4, r=.2)
    for x, y in ((-.62, .3), (.66, -.12), (-.15, .56)):
        S.put(dead_tree(.17, R), x, y, r=.1)


def lm_watchtower(S):
    R = S.rng
    dirt(S, .3, "#8d8266")
    for k in range(10):
        a = TAU * k / 10 + .2
        S.put(rock(R.uniform(.04, .08), STONE, R, 2), np.cos(a) * .3, np.sin(a) * .3)
    S.put(tower(.21, .62, rgb("#a29a8c"), R), 0, 0, r=.26)
    S.put(brazier(.075, R, h=.05), 0, 0, dz=.65)
    S.put(flag(.16, rgb("#d0962c"), R), .12, .12, dz=.64)
    for p in S.spots(6, .11, "grass", .12):
        S.put(pine(R.uniform(.11, .15), R), *p)


def lm_hill(S):
    """A flat-topped crag: grass above, cliffs all round, a path of steps up the south side."""
    R = S.rng
    f = S.o["f"]
    from ground import ramp, smooth
    x, y = S.o["x"], S.o["y"]
    a = np.arctan2(y, x)
    d = np.hypot(x, y) + (f.n(2.6, 92, 3) - .5) * .32 + np.abs((a * 2.2 + f.n(3, 94) * 2) % 1 - .5) * .05
    h = .2 * smooth(.63, .56, d) + .26 * smooth(.43, .37, d) + .12 * smooth(.62, .1, d)
    S.o["h"] = S.o["h"] + h
    gy, gx = np.gradient(h, S.o["g"][1] - S.o["g"][0])
    sl = smooth(.9, 1.9, np.hypot(gx, gy))
    band = .5 + .5 * np.sin(S.o["h"] * 95 + f.n(6, 95) * 5)
    paint(S, sl, ramp(.55 * f.n(9, 93) + .4 * band, [(0, "#4d443c"), (.5, "#8b7d6b"), (1, "#c9b99d")]))
    S.o["sway"] = S.o["sway"] * (1 - sl)
    for k in range(9):
        t = k / 8
        S.put(box(.15, .05, .03, STONE * R.uniform(.9, 1.1), .004), .06 + t * .02, -.68 + t * .36, r=.05)
    for p in S.spots(12, .05, "grass", .1):
        S.put(rock(R.uniform(.025, .07), rgb("#94866f"), R, 2), *p)
    S.put(tree(.15, R, OAK2), .05, .12, r=.16)
    S.put(pine(.1, R), -.18, .02, r=.1)
    for p in S.spots(5, .08, "grass", .1):
        S.put(pine(R.uniform(.07, .1), R), *p)


def lm_meadow(S):
    for p in S.spots(26, .07, "grass", .08):
        S.put(flowers(13, .06, S.rng, size=.018), *p)


def lm_great_tree(S):
    R = S.rng
    S.taken.append((0, 0, .46))
    t = join([tree(.42, R, JUNGLE, .95, dense=1.5), *[tree(.24, R, OAK if k % 2 else JUNGLE, .7).move(np.cos(k * TAU / 6) * .3, np.sin(k * TAU / 6) * .3) for k in range(6)]])
    S.put(t)
    for k in range(9):
        a = TAU * k / 9
        S.parts.append(tube([(np.cos(a) * r, np.sin(a + .1 * r) * r, z) for r, z in ((.1, .2), (.3, .06), (.55, .015))], [.05, .035, .008], DARKWOOD, 6))
    for _ in range(16):
        a, r = R.uniform(0, TAU), R.uniform(.05, .45)
        S.parts.append(ball(.012, rgb("#ffe58a"), 1, (0, .8, 1)).move(np.cos(a) * r, np.sin(a) * r, 1.0 - r * .7))


def lm_glade(S):
    R = S.rng
    f = S.o["f"]
    d = np.hypot(S.o["x"], S.o["y"]) + (f.n(3, 94) - .5) * .16
    lawn = np.clip((.52 - d) / .1, 0, 1)
    from ground import ramp, smooth
    paint(S, lawn, ramp(f.n(5, 95), [(0, "#55792a"), (1, "#97b148")]))
    w = smooth(.235, .215, d)
    paint(S, w, ramp(np.clip((.23 - d) / .2, 0, 1), [(0, "#7cc9b4"), (.4, "#2f98a6"), (1, "#176a8a")]))
    S.o["h"] = S.o["h"] * (1 - w) - .03 * w
    S.o["fluid"] = np.maximum(S.o["fluid"], w * np.clip((.25 - d) * 4, .1, .9))
    S.taken.append((0, 0, .46))
    q = R.uniform(-.55, .55, (5000, 2))
    dd = S.grid("fluid", q[:, 0], q[:, 1]) + (np.hypot(*q.T) > .5)
    S.parts.append(blades(q[dd <= 0], .04, .05, GRASS, R))
    for k in range(13):
        a = TAU * k / 13
        S.put(mushroom(R.uniform(.022, .036), R.uniform(.04, .07), R, rgb("#e0503a"), .25), np.cos(a) * .38, np.sin(a) * .38)
    for k in range(9):
        a = R.uniform(0, TAU)
        S.put(rock(R.uniform(.02, .045), STONE, R, 1), np.cos(a) * .255, np.sin(a) * .255)
    for k in range(5):
        S.parts.append(lilypad(.035, R, k % 2 == 0).move(*R.uniform(-.12, .12, 2), -.022))


def lm_cabin(S):
    R = S.rng
    dirt(S, .4, "#84734a")
    logs = join([between((-.19, y * .125, z), (.19, y * .125, z), .016, .016, WOOD * R.uniform(.8, 1.1), 7) for y in (-1, 1) for z in (.016, .048, .08, .112)] + [box(.35, .24, .13, WOOD * .9), gable(.38, .27, .15, .13, rgb("#a5713f"), R, 6), box(.05, .05, .24, STONE2).move(.1, .06), box(.06, .008, .09, DARKWOOD).move(0, -.123), box(.04, .008, .035, rgb("#ffcf6b"), m=(0, 0, .8)).move(.1, -.123, .05)])
    S.put(logs, 0, .03, a=.35, r=.27)
    S.put(join([between((x * .035, -.06, .02 + z * .03), (x * .035, .06, .02 + z * .03), .016, .016, WOOD2 * R.uniform(.8, 1.2), 7) for z in range(3) for x in range(-2 + z, 3 - z)]), .31, -.12, a=.4, r=.12)
    S.put(cyl(.035, .05, WOOD2, 10), .12, -.28, r=.05)
    S.taken.append((0, 0, .36))


def lm_palms(S):
    R = S.rng
    f = S.o["f"]
    from ground import ramp, smooth
    d = np.hypot(S.o["x"] + .05, S.o["y"]) + (f.n(3, 96) - .5) * .18
    g = np.clip((.5 - d) / .1, 0, 1)
    paint(S, g, ramp(f.n(6, 97), [(0, "#6b8a35"), (1, "#a9b052")]), .85)
    w = smooth(.25, .23, d)
    paint(S, w, ramp(np.clip((.25 - d) / .2, 0, 1), [(0, "#9fe0cb"), (.4, "#35a9ad"), (1, "#187390")]))
    S.o["h"] = S.o["h"] * (1 - w) - .03 * w
    S.o["fluid"] = np.maximum(S.o["fluid"], w * np.clip((.27 - d) * 4, .1, .9))
    q = R.uniform(-.55, .55, (4500, 2))
    dd = S.grid("fluid", q[:, 0], q[:, 1]) + (np.hypot(*q.T) > .48)
    S.parts.append(blades(q[dd <= 0], .03, .07, GRASS, R))
    for a, r, s in ((.4, .42, .27), (1.5, .45, .23), (2.7, .4, .28), (3.8, .46, .24), (5.2, .42, .29)):
        S.put(palm(s, R), np.cos(a) * r, np.sin(a) * r, r=.14)
    S.put(rock(.08, STONE, R, 2), -.3, -.12)


def lm_treasure(S):
    R = S.rng
    from ground import smooth
    d = np.hypot(S.o["x"], S.o["y"])
    S.o["h"] = S.o["h"] + smooth(.42, .3, d) * .07 - smooth(.28, .16, d) * .11
    S.o["c"] = S.o["c"] * (1 - .25 * smooth(.3, .14, d))[..., None]
    S.put(chest(.27, R), 0, 0, a=.4, r=.2)
    S.put(coins(45, .16, R), 0, -.05, dz=.01)
    S.put(join([between((0, 0, 0), (.03, .05, .22), .008, .008, WOOD, 6), box(.05, .012, .07, IRON).move(0, 0, -.03)]), .3, .12)
    for s in (-.75, .75):
        S.put(box(.34, .06, .006, rgb("#a3342a")).rot(s), -.42, -.28)
    S.put(skull(.045, R), .36, -.3, a=.4)
    S.put(palm(.25, R), -.4, .42, r=.2)


def lm_shipwreck(S):
    R = S.rng
    S.put(ship(1.15, R, rgb("#5d4128"), wreck=True), 0, 0, a=.5, dz=.02, r=.3)
    for p in S.spots(6, .05, "sand", .1):
        S.put(box(R.uniform(.1, .22), .02, .01, WOOD * R.uniform(.7, 1.1)), *p, a=R.uniform(0, 6))
    S.put(barrel(.045, .1, R).rot(1.5, "x"), .42, -.32, dz=.045)
    S.put(crate(.09, R), -.3, .42, a=.4)
    S.put(coins(18, .06, R), .3, -.42)


def lm_reef(S):
    R = S.rng
    for x, y, s in ((0, .05, .2), (-.3, -.2, .15), (.3, -.15, .13), (.12, .4, .12), (-.35, .25, .1), (.45, .2, .08), (0, -.42, .09)):
        r = min(1, s * 5)
        d = np.hypot(S.o["x"] - x, S.o["y"] - y)
        paint(S, np.clip((s * 1.55 - d) / (s * .8), 0, 1), rgb("#6cc7c0"), .75)
        S.o["fluid"] = np.minimum(S.o["fluid"], np.clip((d - s * .7) / (s * 2.4), .05, 1))
        S.put(rock(s, rgb("#59605f"), R, 3, 1.1, .4), x, y, dz=-.02)
        S.put(rock(s * .5, rgb("#6d7370"), R, 2, 1.2, .4), x + s * .7, y - s * .3, dz=-.02)


def lm_galleon(S):
    S.put(ship(1.15, S.rng), 0, 0, a=-.45, dz=.02)
    d = np.abs((S.o["y"]) * np.cos(-.45) - S.o["x"] * np.sin(-.45))
    u = S.o["x"] * np.cos(-.45) + S.o["y"] * np.sin(-.45)
    wake = np.clip(1 - np.abs(d - (.2 - u * .12)) / .035, 0, 1) * (u < .5) * (u > -.85)
    paint(S, wake, rgb("#d6f3f0"), .55)


def lm_kraken(S):
    body = ball(.24, rgb("#7a2745"), 4).scale(1.15, .95, .7)
    body.c = body.c * (.8 + .5 * (np.sin(body.v[:, :1] * 40) * np.sin(body.v[:, 1:2] * 37) > .3))
    S.parts.append(join([body, *[join([ball(.05, rgb("#ffd23e"), 2, (0, 0, .5)), box(.012, .07, .01, rgb("#120a0a")).move(z=.044)]).move(x, -.13, .11) for x in (-.1, .1)]]).move(0, .06, -.02))
    for k in range(7):
        a = TAU * k / 7 + .3
        S.parts.append(tentacle(a, .16, np.random.default_rng(k + 5)))
    for x, y in [(np.cos(TAU * k / 7 + .3) * .3, np.sin(TAU * k / 7 + .3) * .3 + .05) for k in range(7)]:
        d = np.hypot(S.o["x"] - x, S.o["y"] - y)
        paint(S, np.clip(1 - np.abs(d - .14) / .05, 0, 1), rgb("#c9f0ec"), .6)
    d = np.hypot(S.o["x"], S.o["y"])
    paint(S, np.clip((.55 - d) / .5, 0, 1), rgb("#0a2a45"), .6)


def steps(n, r0, r1, h, c, rng, sides=4, blocks=True):
    parts = []
    for k in range(n):
        r = r0 + (r1 - r0) * k / max(n - 1, 1)
        if sides == 4:
            parts.append(box(r * 2, r * 2, h, c * (.85 + .08 * k), .012).move(z=h * k))
            if blocks:
                m = max(3, int(r * 2 / .1))
                for s in range(4):
                    parts.append(join([box(r * 2 / m * .93, .045, .007, c * rng.uniform(.8, 1.2) * (.9 + .06 * k)).move(-r + (i + .5) * r * 2 / m, r - .036) for i in range(m)]).rot(s * np.pi / 2).move(z=h * (k + 1) - .002 + s * .0008))
        else:
            parts.append(cyl(r, h, c * (.85 + .08 * k), 28, bevel=.01).move(z=h * k))
    return join(parts)


def lm_altar(S):
    R = S.rng
    S.put(steps(3, .42, .22, .055, SANDSTONE, R, 28), r=.45)
    S.put(rune_ring(.33, rgb("#ff7a3a"), .8), dz=.062)
    S.put(box(.22, .13, .11, SANDSTONE * 1.05, .012), dz=.165)
    S.put(box(.24, .15, .02, SANDSTONE * .8, .004), dz=.275)
    S.put(crystal(.05, R, rgb("#ff4d5e"), 5, .5), dz=.29)
    for k in range(6):
        a = TAU * k / 6 + .52
        S.put(brazier(.045, R, h=.12) if k % 2 else column(.045, .36, SANDSTONE, R, k == 4), np.cos(a) * .58, np.sin(a) * .58, r=.1)


def lm_columns(S):
    R = S.rng
    for k in range(8):
        a = TAU * k / 8
        x, y = np.cos(a) * .5, np.sin(a) * .5
        S.put(column(.055, .46, SANDSTONE, R, k in (2, 5)), x, y, r=.1)
    for k in (0, 6):
        a, b = TAU * k / 8, TAU * (k + 1) / 8
        p, q = A([np.cos(a), np.sin(a)]) * .5, A([np.cos(b), np.sin(b)]) * .5
        S.parts.append(box(np.hypot(*(q - p)) + .1, .1, .05, SANDSTONE * 1.05, .008).rot(np.arctan2(*(q - p)[::-1])).move(*((p + q) / 2), .56))
    S.put(fallen_column(.05, .45, SANDSTONE, R), .02, .08, a=.8, r=.2)
    S.put(leaves((0, 0, 0), .16, 260, .02, JUNGLE, R, .3, .25), -.25, -.2)


def lm_idol(S):
    R = S.rng
    c = rgb("#8f9a80")
    S.put(steps(2, .36, .3, .05, SANDSTONE, R), r=.4)
    head = join([box(.34, .3, .34, c, .035), box(.4, .34, .07, c * 1.1, .02).move(z=.3), box(.26, .24, .09, c * .95, .02).move(z=.36), box(.14, .16, .07, c * 1.1, .02).move(z=.44),
                 box(.07, .12, .15, c * 1.1, .02).move(0, -.17, .08), box(.2, .06, .05, c * .7, .01).move(0, -.16, .03),
                 *[box(.09, .05, .04, rgb("#ff8a2a"), m=(0, 0, 1)).move(x, -.155, .2) for x in (-.09, .09)], *[box(.05, .16, .22, c * .9, .015).move(x, .02, .06) for x in (-.2, .2)]])
    S.put(head, 0, .02, dz=.1)
    for x in (-.45, .45):
        S.put(brazier(.065, R), x, -.38, r=.1)
    for _ in range(7):
        S.put(leaves((0, 0, 0), .1, 120, .02, JUNGLE, R, .3, .4), *R.normal(size=2) * .4)


def lm_braziers(S):
    S.put(rune_ring(.42, rgb("#b46bff"), 1, 18, w=.026), dz=.03)
    t = [A([np.cos(a), np.sin(a)]) * .32 for a in np.linspace(0, TAU, 7)[:-1] + .52]
    for i in range(6):
        p, q = t[i], t[(i + 2) % 6]
        S.parts.append(box(np.hypot(*(q - p)), .014, .001, rgb("#b46bff"), m=(0, 0, 1)).rot(np.arctan2(*(q - p)[::-1])).move(*((p + q) / 2), .1))
    for i in range(6):
        a = TAU * i / 6
        S.put(brazier(.06, S.rng, blue=i % 2 == 1), np.cos(a) * .58, np.sin(a) * .58, r=.1)


def lm_ziggurat(S):
    R = S.rng
    S.put(steps(5, .54, .2, .1, SANDSTONE, R), a=.0, r=.62)
    for s in range(4):
        st = join([box(.13, .45 - k * .034, .5 * (k + 1) / 11, SANDSTONE * (1.1 if k % 2 else .95)).move(0, -.38 + k * .017) for k in range(11)])
        S.put(st, a=s * np.pi / 2)
    S.put(join([box(.24, .24, .13, SANDSTONE * .95, .01), box(.28, .28, .03, SANDSTONE * 1.15, .008).move(z=.13), box(.18, .18, .03, SANDSTONE * 1.05, .008).move(z=.16), box(.08, .008, .09, rgb("#ff9a3a"), m=(0, 0, .9)).move(0, -.122)]), dz=.5)
    S.put(flame(.05, .1, R), dz=.69)
    for _ in range(9):
        a = R.uniform(0, TAU)
        S.put(leaves((0, 0, 0), R.uniform(.06, .12), 130, .02, JUNGLE, R, .3, .35), np.cos(a) * .66, np.sin(a) * .62)


def lm_crystals(S):
    R = S.rng
    S.put(crystal(.24, R, rgb("#59c8ff"), 11), r=.28)
    for x, y, s, c in ((.42, .2, .13, "#7f8bff"), (-.42, .15, .15, "#59c8ff"), (.1, -.48, .12, "#a86bff"), (-.28, -.38, .09, "#59e0ff"), (.45, -.25, .08, "#7f8bff")):
        S.put(crystal(s, R, rgb(c), 7), x, y, r=s)


def lm_mushrooms(S):
    R = S.rng
    for x, y, r, h, c in ((0, .05, .2, .42, "#2fd0b0"), (-.36, -.12, .14, .3, "#4a9dff"), (.34, -.2, .15, .34, "#2fd0b0"), (.28, .36, .11, .24, "#b06bff"), (-.25, .4, .12, .22, "#2fd0b0"), (-.08, -.42, .1, .2, "#b06bff"), (.58, .1, .07, .14, "#4a9dff")):
        S.put(mushroom(r, h, R, rgb(c)), x, y, r=r * .9)
    for _ in range(30):
        p = R.uniform(-.6, .6, 2)
        S.put(mushroom(R.uniform(.012, .026), R.uniform(.03, .06), R, rgb("#2fd0b0")), *p)


def lm_stalagmites(S):
    R = S.rng
    from ground import smooth
    d = np.hypot(S.o["x"], S.o["y"]) + (S.o["f"].n(2.6, 111) - .5) * .5
    paint(S, smooth(.6, .3, d), rgb("#3f3a3c"), .55)
    for r, n in ((.13, 5), (.08, 9), (.045, 16)):
        for p in S.spots(n, r * .9, "cave", r + .03):
            m = stalagmite(r, r * R.uniform(2.6, 3.8), R, rgb("#b09a82") * R.uniform(.8, 1.15))
            t = np.clip(m.v[:, 2:3] / (r * 3), 0, 1)
            m.c = np.clip(m.c * (.4 + .75 * t), 0, 1)
            S.put(m, *p)
    for p in S.spots(3, .06, "cave", .12):
        S.put(crystal(.05, R, rgb("#59e0ff"), 5), *p)


def lm_cave_pool(S):
    R = S.rng
    from ground import ramp, smooth
    d = np.hypot(S.o["x"], S.o["y"]) + (S.o["f"].n(2.6, 98) - .5) * .28
    w = smooth(.47, .45, d)
    t = np.clip((.47 - d) / .4, 0, 1)
    paint(S, w, ramp(t, [(0, "#6fe3e0"), (.3, "#2aa6c9"), (1, "#0f4f8f")]))
    S.o["h"] = S.o["h"] * (1 - w) - .04 * w
    S.o["fluid"], S.o["glow"] = w * np.clip(t + .1, 0, 1), w * .22 * (1 - t * .5)
    S.taken.append((0, 0, .5))
    for k in range(16):
        a = R.uniform(0, TAU)
        r = R.uniform(.5, .6)
        S.put(rock(R.uniform(.03, .08), rgb("#6d6159"), R, 2), np.cos(a) * r, np.sin(a) * r)
    for a in (.6, 2.8, 4.6):
        S.put(crystal(.06, R, rgb("#59e0ff"), 6), np.cos(a) * .6, np.sin(a) * .6)


def lm_dragon_bones(S):
    R = S.rng
    S.put(ribcage(.95, .3, R), -.12, 0, a=.35)
    S.put(dragon_skull(.21), .4, .22, a=.6, dz=.01)
    S.put(coins(40, .1, R, .03), -.05, -.32)
    for p in S.spots(4, .06, "cave", .12):
        S.put(between((-.05, 0, .02), (.05, .02, .02), .009, .009, BONE, 6), *p, a=R.uniform(0, 6))


def lm_volcano(S):
    R = S.rng
    f = S.o["f"]
    from ground import ramp, smooth
    a = np.arctan2(S.o["y"], S.o["x"])
    d = np.hypot(S.o["x"], S.o["y"]) + (f.n(2.6, 99, 3) - .5) * .16
    cone_ = np.clip((.66 - d) / .5, 0, 1)
    h = cone_ ** 1.25 * .95
    lip = smooth(.2, .15, d)
    h = h * (1 - lip) + .5 * lip
    rock_ = smooth(.68, .6, d)
    ridge = f.n(6, 100)
    paint(S, rock_, ramp(ridge, [(0, "#1f1615"), (.5, "#3d2c28"), (1, "#6b5147")]))
    vein = (np.abs(np.sin(a * 2.5 + d * 5 + f.n(3, 101) * 2.5)) < .05 + .07 * (1 - cone_)) & (d < .68) & (d > .2)
    v = vein.astype(float)
    from scipy.ndimage import gaussian_filter
    v = np.clip(gaussian_filter(v, 1.6), 0, 1) * rock_
    paint(S, v, rgb("#ff8a1a"))
    paint(S, lip, ramp(f.n(6, 102), [(0, "#ff7a18"), (1, "#fff0a0")]))
    S.o["h"] = np.maximum(S.o["h"], S.o["h"] * (1 - rock_) + (h + (ridge - .5) * .07) * rock_)
    S.o["glow"] = np.maximum(S.o["glow"] * (1 - rock_), np.maximum(v, lip))
    S.o["fluid"] = np.maximum(S.o["fluid"] * (1 - rock_), v * .5) * (1 - lip)
    S.taken.append((0, 0, .7))


def lm_dungeon_door(S):
    c = rgb("#7f7c85")
    a = np.arctan2(*edge_dir(0)[::-1])
    w = 1.05
    door = join([box(.13, w, .5, c, .012).scale(1, 1, 1), box(.2, .44, .06, c * 1.2, .012).move(z=.5),
                 *[box(.17, .09, .54, c * 1.12, .012).move(0, y) for y in (-.24, .24)]])
    leaf = join([box(.05, .39, .4, WOOD, .004).move(x) for x in (-.095, .095)] + [box(.056, .4, .03, IRON).move(x, 0, z) for x in (-.095, .095) for z in (.08, .28)])
    top = join([box(.1, .068, .012, WOOD2 * (.8 + .1 * (k % 3))).move(0, -.17 + k * .068, .562) for k in range(6)] + [box(.12, .02, .02, IRON).move(0, y, .562) for y in (-.12, .12)] + [ball(.022, GOLD, 2).move(0, 0, .58)])
    S.put(join([door, leaf, top]), a=a, r=.3)
    for s in (-1, 1):
        for y in (-.27, .27):
            q = A([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]]) @ A([s * .15, y])
            S.parts.append(flame(.035, .09, S.rng, n=12).move(*q, .4))


def carpet(sx, sy, c, trim=GOLD):
    return join([box(sx, sy, .008, trim), box(sx * .93, sy * .88, .01, c), box(sx * .8, sy * .7, .0115, c * 1.3), box(sx * .74, sy * .6, .0125, c)])


def lm_dungeon_chest(S):
    R = S.rng
    S.put(carpet(.62, .42, rgb("#7e2230")), a=.3, dz=.01, r=.2)
    S.put(chest(.25, R), 0, .02, a=.3, dz=.015)
    for x, y in ((-.42, .3), (.45, -.22), (-.38, -.36), (.4, .38)):
        S.put(join([cyl(.05, .3, STONE2, 10, bevel=.01), flame(.035, .09, R, n=12).move(z=.3)]), x, y, r=.08)
    for x, y in ((.2, -.3), (-.28, .02), (.25, .25)):
        S.put(coins(26, .05, R, .03), x, y)
    S.put(barrel(.055, .13, R), .6, .1)
    S.put(barrel(.05, .12, R), .58, .24)


def lm_dungeon_library(S):
    R = S.rng
    S.put(carpet(.5, .5, rgb("#2b3f6b")), dz=.01, r=.2)
    for k in range(6):
        a = TAU * k / 6
        shelf = [box(.42, .12, .34, DARKWOOD, .004)]
        x = -.19
        while x < .18:
            w = R.uniform(.012, .026)
            shelf.append(box(w * .9, R.uniform(.07, .1), .02, rgb(R.choice(["#9b2f2a", "#2f5a8f", "#3b7a48", "#b88a2e", "#6b3f86", "#d9cba8"])), .002).move(x + w / 2, 0, .34))
            x += w
        if k != 0:
            S.put(join(shelf).move(0, .57).rot(a), r=None)
    t = join([cyl(.13, .02, WOOD, 20, bevel=.004).move(z=.13), cyl(.025, .13, DARKWOOD, 8), box(.1, .07, .006, rgb("#efe6cc")).rot(.4).move(z=.152), box(.004, .07, .008, DARKWOOD).rot(.4).move(z=.152), cyl(.01, .04, rgb("#f3ecd8"), 8).move(.07, .06, .15), flame(.012, .035, R, n=6).move(.07, .06, .19)])
    S.put(t, 0, 0)
    for a in (1.0, 4.0):
        S.put(join([cyl(.05, .07, WOOD2, 12), cyl(.045, .01, rgb("#7e2230"), 12).move(z=.07)]), np.cos(a) * .22, np.sin(a) * .22)


def lm_dungeon_spikes(S):
    m = np.clip((.4 - np.max(np.abs([S.o["x"], S.o["y"]]), 0)) / .012, 0, 1)
    paint(S, m, rgb("#15131a"))
    S.o["h"] = S.o["h"] * (1 - m) - .32 * m
    S.taken.append((0, 0, .5))
    for s in range(4):
        S.parts.append(join([box(.115, .055, .02, STONE * S.rng.uniform(.8, 1.1), .005).move(-.36 + .12 * i, .425) for i in range(7)]).rot(s * np.pi / 2).move(z=.05))
    for i in range(6):
        for j in range(6):
            x, y = -.32 + i * .128, -.32 + j * .128
            c = lathe([(.032, 0), (.018, .16), (.001, .34)], rgb("#b9bcc6"), 8, smooth=False)
            c.c = np.clip(c.c * (.35 + 1.1 * c.v[:, 2:3] / .34), 0, 1)
            S.parts.append(c.move(x, y, -.32))
    S.parts.append(skull(.045, S.rng).move(.12, -.18, -.28))


def lm_dungeon_portal(S):
    S.put(OBJ["portal"](S.rng).scale(.62), dz=.0, r=.55)
    for k in range(4):
        a = TAU * k / 4 + .785
        S.put(brazier(.05, S.rng, blue=True), np.cos(a) * .64, np.sin(a) * .6, r=.08)


def lm_dungeon_pillars(S):
    R = S.rng
    for k in range(4):
        a = TAU * k / 4 + .785
        x, y = np.cos(a) * .46, np.sin(a) * .46
        c = rgb("#85838c")
        S.put(join([box(.19, .19, .05, c * .85, .012), box(.14, .14, .5, c, .012), box(.19, .19, .05, c * 1.15, .012).move(z=.5), box(.1, .1, .004, c * .7).move(z=.55)]), x, y, r=.13)
        for s in (0, 1):
            d = A([np.cos(a + np.pi + (s - .5) * .9), np.sin(a + np.pi + (s - .5) * .9)])
            S.parts.append(flame(.03, .08, R, n=10).move(x + d[0] * .13, y + d[1] * .13, .34))
    S.put(rune_ring(.2, rgb("#6fb7ff"), .6), dz=.02)


def lm_witch_hut(S):
    R = S.rng
    hut = [between((x * .13, y * .1, -.05), (x * .11, y * .08, .2), .014, .012, DARKWOOD, 6) for x in (-1, 1) for y in (-1, 1)]
    hut += [box(.36, .3, .02, WOOD * .8).move(z=.18), house(.27, .2, R, rgb("#4a4a34"), rgb("#6b5a3c"), .15).rot(.12).move(.0, .02, .2)]
    hut.append(join([box(.1, .035, .008, WOOD * R.uniform(.7, 1)).move(0, -.2 - k * .05, .16 - k * .03) for k in range(6)]))
    S.put(join(hut), .08, .12, a=.3, r=.28)
    S.put(OBJ["cauldron"](R).scale(.3), -.34, -.2, dz=.02, r=.14)
    for x, y in ((-.42, .36), (.5, -.3)):
        S.put(dead_tree(.2, R), x, y, r=.1)
    for x, y in ((-.12, -.42), (.55, .25)):
        S.put(join([between((0, 0, 0), (0, 0, .15), .007, .007, WOOD, 5), skull(.03, R).move(z=.15)]), x, y)


def lm_dead_trees(S):
    R = S.rng
    for x, y, s in ((0, .08, .32), (-.42, -.25, .22), (.42, -.2, .25), (.3, .42, .18), (-.4, .4, .2)):
        S.put(dead_tree(s, R), x, y, r=.08)


def lm_frozen_pines(S):
    R = S.rng
    for r, n in ((.21, 7), (.15, 9), (.1, 9)):
        for p in S.spots(n, r * .82, "snow", r * .9):
            S.put(pine(r, R, snow=True), *p)


def lm_ice_spires(S):
    R = S.rng
    for x, y, s in ((0, 0, .25), (.42, .18, .15), (-.4, .2, .17), (.12, -.45, .14), (-.3, -.35, .11), (.46, -.25, .1)):
        S.put(crystal(s, R, rgb("#9fdcf2"), 10, .16), x, y, r=s)


def lm_mountain(S):
    R = S.rng
    f = S.o["f"]
    from ground import fbm, ramp, smooth
    x, y = S.o["x"], S.o["y"]
    wx, wy = x + (fbm(x * 2.2 + 9, y * 2.2, 105, 3) - .5) * .45, y + (fbm(x * 2.2, y * 2.2 + 5, 104, 3) - .5) * .45
    # a main peak and two shoulders, cut by ridges that run downhill
    up = np.zeros_like(x)
    for px, py, r, top in ((-.06, -.06, .66, 1.25), (.3, .22, .42, .78), (-.34, .26, .36, .62)):
        d = np.hypot(wx - px, wy - py)
        a = np.arctan2(wy - py, wx - px)
        crest = 1 - np.abs(np.sin(a * 3.5 + fbm(x * 3 + px * 9, y * 3, 108, 3) * 4))
        t = np.clip((r - d + (crest - .5) * .16 * smooth(.05, .3, d)) / r, 0, 1)
        up = np.maximum(up, t ** 1.1 * top)
    up += (fbm(x * 8 + 3, y * 8, 106, 4) - .5) * .2 * smooth(0, .3, up)
    S.o["h"] = S.o["h"] + up * f.inner
    gy, gx = np.gradient(S.o["h"], S.o["g"][1] - S.o["g"][0])
    steep = smooth(2.5, 4.0, np.hypot(gx, gy) + (f.n(9, 107) - .5) * 1.6) * smooth(1.2, .8, up)
    paint(S, steep * smooth(.0, .12, up), ramp(f.n(8, 108), [(0, "#5a626c"), (.5, "#7f8892"), (1, "#a9b0b6")]))
    S.taken.append((0, 0, .62))
    for p in S.spots(7, .07, "snow", .08):
        S.put(pine(.085, R, snow=True), *p)


ROOFS = ["#b04a2e", "#c2703a", "#8f3f2f", "#5d6f7d", "#b5542f", "#7a4a35", "#a8452c"]


def houses(S, n, inside, size=.12, edge=.1, roofs=ROOFS):
    """Pack little houses wherever `inside(p)` allows."""
    R = S.rng
    got, held, S.reserve = 0, S.reserve, None
    for _ in range(n * 90):
        if got >= n:
            break
        p = R.uniform(-.85, .85, 2)
        s = size * R.uniform(.85, 1.2)
        if not inside(p) or max(p @ edge_dir(i) for i in range(6)) > AP - edge or not S.clear(*p, s * .62):
            continue
        S.put(house(s * 1.35, s, R, rgb(roofs[R.integers(len(roofs))]) * R.uniform(.85, 1.1), h=s * R.uniform(.7, 1.2)), *p, a=np.arctan2(p[1], p[0]) + (1.57 if R.random() < .6 else 0), r=s * .62)
        got += 1
    S.reserve = held


def church(R, s=1.0, roof=rgb("#4f6a86"), c=rgb("#d8ccb2")):
    m = join([box(.36, .15, .16, c, .004), gable(.36, .15, .11, .16, roof, R), box(.13, .32, .15, c, .004).move(.05), gable(.32, .13, .09, .15, roof, R).rot(1.57).move(.05),
              tower(.06, .34, c, R, roof).move(-.2), ball(.012, GOLD, 1).move(-.2, 0, .5), ball(.05, roof * 1.25, 2).scale(1, 1, .8).move(.05, 0, .26), ball(.012, GOLD, 1).move(.05, 0, .31)])
    m.v = m.v * s
    return m


def ring(r, n=40, a0=0.0, a1=TAU):
    return [(np.cos(a) * r, np.sin(a) * r) for a in np.linspace(a0, a1, n)]


def lm_city(S):
    """Seen from far above: a whole walled town on one hex."""
    R = S.rng
    dirt(S, .68, "#b09a74", .9)
    e = np.arctan2(*edge_dir(0)[::-1])
    for k in (0, 1):
        S.parts.append(masonry(ring(.63, 30, e + .2 + k * np.pi, e + np.pi - .2 + k * np.pi), S, WALLSTONE, .13, .06, .02))
        for s in (-1, 1):
            a = e + k * np.pi + s * .2
            S.put(tower(.06, .24, WALLSTONE, R, rgb("#3d5a86")), np.cos(a) * .63, np.sin(a) * .63, r=.07)
    for k in range(6):
        a = e + .52 + TAU * k / 6
        S.put(tower(.05, .2, WALLSTONE, R), np.cos(a) * .63, np.sin(a) * .63, r=.06)
    n = A([-np.sin(e), np.cos(e)])
    S.put(church(R, .95), *(n * .27), a=e, r=.2)
    S.put(OBJ["well"](R).scale(.09), *(n * -.2), r=.08)
    S.put(tower(.085, .36, WALLSTONE * 1.05, R, rgb("#a63d34")), *(n * -.42 + edge_dir(0) * .1), r=.11)
    houses(S, 90, lambda p: np.hypot(*p) < .54, .084)
    houses(S, 7, lambda p: np.hypot(*p) > .72, .09, .07)
    for p in S.spots(7, .06, "grass", .08):
        S.put(tree(R.uniform(.06, .09), R), *p)


def lm_town(S):
    """Dense streets to fill the inside of your own walls."""
    R = S.rng
    dirt(S, 1.2, "#ab9672", .8)
    S.put(OBJ["well"](R).scale(.13), 0, 0, r=.16)
    houses(S, 26, lambda p: True, .155, .09)
    for p in S.spots(5, .05, "grass", .08):
        S.put(tree(.07, R), *p)


def lm_market(S):
    R = S.rng
    dirt(S, .62, "#b5a27c", .9)
    S.put(lathe([(.13, 0), (.13, .05), (.11, .05), (.105, .02), (.03, .02), (.03, .12), (.06, .13), (.0, .15)], STONE * 1.1, 20), r=.17)
    S.put(cyl(.105, .004, rgb("#3f9fbe"), 20, (.6, 0, 0)), dz=.035)
    cs = ["#c23b32", "#2f7d8c", "#d49a2a", "#6a4c9c", "#3f8a4a", "#b8562c"]
    for k in range(9):
        a = TAU * k / 9 + .2
        x, y = np.cos(a) * .42, np.sin(a) * .42
        c = rgb(cs[k % 6])
        awn = [box(.026, .17, .006, c if i % 2 else rgb("#f1e8d4")).rot(.0).move(-.078 + i * .026, 0, .13 + .0 * i) for i in range(7)]
        S.put(join(awn + [box(.17, .05, .05, WOOD).move(0, -.07)] + [cyl(.006, .13, DARKWOOD, 5).move(i, j) for i in (-.075, .075) for j in (-.07, .07)] + [ball(.013, rgb(R.choice(["#d9432f", "#e8b12e", "#6fae3a"])), 1).move(R.uniform(-.07, .07), -.105 + R.uniform(-.01, .01), .055) for _ in range(9)]), x, y, a=a + 1.57, r=.13)
    for p in S.spots(6, .06, "grass", .12):
        S.put(crate(.06, R) if R.random() < .5 else barrel(.03, .07, R), *p, a=R.uniform(0, 3))
    houses(S, 8, lambda p: np.hypot(*p) > .62, .15, .09)


def lm_cathedral(S):
    R = S.rng
    dirt(S, .6, "#a99d84", .9)
    S.put(church(R, 2.35, rgb("#4a6b74")), 0, 0, a=.0, r=.5)
    for x, y in ((-.47, .2), (-.47, -.2)):
        S.put(tower(.09, .8, rgb("#d8ccb2"), R, rgb("#4a6b74")), x, y, r=.12)
    for p in S.spots(6, .09, "grass", .1):
        S.put(tree(.1, R), *p)


def lm_arena(S):
    R = S.rng
    c = rgb("#cbb894")
    dirt(S, .66, "#b09a74", .8)
    for k, (r, h) in enumerate(((.6, .3), (.53, .24), (.46, .18), (.39, .12))):
        S.put(lathe([(r, -.02), (r, h), (r - .075, h), (r - .075, -.02)], c * (1.05 - .07 * k), 48, smooth=False))
    S.put(cyl(.33, .012, rgb("#dcc48c"), 40), dz=.0)
    for k in range(24):
        a = TAU * k / 24
        S.parts.append(box(.05, .035, .06, c * 1.12, .004).move(.575).rot(a).move(z=.33))
        S.parts.append(box(.16, .012, .01, c * .6).move(.46).rot(a).move(z=.2 + (k % 2) * .0))
    a = np.arctan2(*edge_dir(0)[::-1])
    for s in (0, np.pi):
        S.parts.append(box(.3, .1, .16, rgb("#2a211a")).move(.48).rot(a + s).move(z=.17))
    for k in range(4):
        S.put(flag(.2, rgb("#c8322f"), R, .15), np.cos(k * 1.57 + .5) * .56, np.sin(k * 1.57 + .5) * .56, dz=.32)
    S.put(rock(.04, STONE2, R, 1), .1, .08)
    S.taken.append((0, 0, .62))


def lm_lake(S):
    R = S.rng
    from ground import ramp, smooth
    f = S.o["f"]
    d = np.hypot(S.o["x"], S.o["y"] * 1.15) + (f.n(2.2, 112, 3) - .5) * .42
    paint(S, smooth(.66, .58, d), ramp(f.n(9, 113), [(0, "#a88d5b"), (1, "#d9c08a")]))
    w = smooth(.575, .555, d)
    t = np.clip((.57 - d) / .42, 0, 1)
    paint(S, w, ramp(t, [(0, "#7fd6c4"), (.25, "#46b0b8"), (.6, "#1f8099"), (1, "#125a7c")]))
    S.o["h"] = S.o["h"] * (1 - w) - .04 * w
    S.o["fluid"] = np.maximum(S.o["fluid"], w * np.clip(t + .08, 0, 1))
    S.o["sway"] = S.o["sway"] * (1 - smooth(.66, .58, d))
    S.taken.append((0, 0, .55))
    S.put(OBJ["rowboat"](R).scale(.13), .1, .05, a=.8, dz=.03)
    for k in range(7):
        a = R.uniform(0, 6.28)
        reeds(S, A([np.cos(a), np.sin(a) * .87]) * .54, 30, .1)
    for p in S.spots(7, .09, "grass", .1):
        S.put(tree(R.uniform(.09, .13), R), *p)


def lm_pyramid(S):
    R = S.rng
    c = rgb("#d9b56c")
    n = 13
    for k in range(n):
        r = .52 * (1 - k / n)
        S.put(join([box(r * 2, r * 2, .05, c * (.82 + .3 * k / n) * (1.06 if k % 2 else .97), .006)]), dz=.045 * k - .01)
    S.put(_pyr(.05, .08, GOLD), dz=.045 * n)
    S.put(join([box(.12, .16, .12, c * .8, .006).move(0, -.55), box(.07, .02, .08, rgb("#1a120a")).move(0, -.635)]))
    for x, y, r in ((.62, .4, .12), (-.62, .42, .09)):
        for k in range(4):
            S.put(box(2 * r * (1 - k / 4), 2 * r * (1 - k / 4), .05, c * (.9 + .06 * k), .004), x, y, dz=.045 * k)
    S.taken.append((0, 0, .7))


def lm_lighthouse(S):
    R = S.rng
    for k in range(16):
        a = TAU * k / 16
        S.put(rock(R.uniform(.06, .12), rgb("#7e7a72"), R, 2), np.cos(a) * .3, np.sin(a) * .3)
    S.put(cyl(.27, .08, STONE, 24, bevel=.02), r=.32)
    for k in range(6):
        S.put(cyl(.15 - k * .012, .13, rgb("#c8372f") if k % 2 else rgb("#f1ece0"), 22), dz=.08 + k * .13)
    S.put(join([cyl(.12, .02, IRON, 20), cyl(.06, .09, rgb("#fff0a8"), 14, (0, 0, 1)).move(z=.02), cone(.09, .07, rgb("#c8372f"), 16).move(z=.11)]), dz=.86)
    S.put(house(.2, .14, R, rgb("#5d6f7d")), .38, -.2, a=.5, r=.14)


def lm_pier(S):
    """Boats and planks between the beach (edge 3 side) and the sea."""
    R = S.rng
    u = (edge_dir(0) * 1.0)
    a = np.arctan2(u[1], u[0])
    planks = [box(.05, .15, .02, WOOD2 * R.uniform(.7, 1.15), .003).move(x, 0, .07) for x in np.arange(-.15, .72, .055)]
    planks += [box(.05, .4, .02, WOOD2 * R.uniform(.7, 1.15), .003).move(x, 0, .07) for x in (.68, .735)]
    posts = [cyl(.018, .16, DARKWOOD, 7).move(x, y, -.03) for x in np.arange(-.1, .72, .2) for y in (-.085, .085)]
    S.parts.append(join(planks + posts).rot(a))
    n = A([-u[1], u[0]])
    S.parts.append(ship(.55, R).rot(a).move(*(u * .38 + n * .27), .0))
    S.parts.append(OBJ["rowboat"](R).scale(.13).rot(a + .2).move(*(u * .3 - n * .2), .0))
    S.taken += [(*(u * t), .1) for t in (-.1, .1, .3)]
    for x, y, an in ((-.3, .3, .4), (-.32, -.3, -.3)):
        p = u * x + n * y
        S.put(house(.26, .17, R, rgb("#5d6f7d")), *p, a=a + an, r=.17)
    for k in range(6):
        p = u * R.uniform(-.3, -.12) + n * R.uniform(-.18, .18)
        S.put(crate(.055, R) if k % 2 else barrel(.03, .07, R), *p)


def lm_mine(S):
    """The way into the mountain: a timber mouth with rails."""
    R = S.rng
    a = np.arctan2(*edge_dir(4)[::-1])
    dirt(S, .3, "#86735a", .9)
    S.put(join([box(.3, .34, .3, rgb("#6d6156"), .03).move(-.18), box(.02, .2, .19, rgb("#0b090a")).move(-.02), *[box(.05, .04, .24, WOOD).move(.0, y) for y in (-.12, .12)], box(.06, .32, .045, WOOD2).move(0, 0, .23), box(.012, .2, .22, rgb("#0b090a")).move(.0)]), a=a, r=.2)
    S.parts.append(join([box(.02, .16, .012, WOOD * R.uniform(.7, 1.1)).move(x) for x in np.arange(.03, .5, .055)] + [box(.5, .012, .016, rgb("#8f939b")).move(.27, y, .01) for y in (-.05, .05)] + [box(.15, .11, .08, IRON * 1.3, .006).move(.33, 0, .03)] + [rock(.024, GOLD, R, 1).move(.33 + R.uniform(-.05, .05), R.uniform(-.03, .03), .11) for _ in range(9)]).rot(a).move(0, 0, .06))
    S.taken += [(np.cos(a) * t, np.sin(a) * t, .12) for t in (.2, .4)]


def dragon(R, s, c=rgb("#8f1f24")):
    belly = rgb("#d98a3a")
    pts = [(-.62, .1, .06), (-.42, -.02, .1), (-.2, .03, .16), (0, 0, .2), (.2, -.02, .24), (.34, .04, .32), (.45, .02, .36)]
    m = [tube(pts, [.01, .035, .07, .1, .075, .05, .045], c, 10), ball(.085, c * 1.15, 2).scale(1.4, .8, .7).move(.54, .02, .38), cone(.012, .1, BONE, 6).rot(-1.9, "y").move(.48, .05, .42), cone(.012, .1, BONE, 6).rot(-1.9, "y").move(.48, -.01, .42)]
    m += [ball(.012, rgb("#ffe04a"), 1, (0, 0, 1)).move(.545, y, .415) for y in (-.02, .06)]
    for i in range(10):
        t = i / 9 * 5.9
        k = int(t)
        p = A(pts[k]) * (1 - t + k) + A(pts[min(k + 1, 6)]) * (t - k)
        m.append(cone(.016, .05, belly, 4).move(p[0], p[1], p[2] + .04 + .05 * np.sin(i / 9 * 3.1)))
    for sd in (-1, 1):
        root = A([.06, .06 * sd, .27])
        tips = [A([.32, .52 * sd, .42]), A([.08, .68 * sd, .36]), A([-.18, .6 * sd, .3]), A([-.36, .4 * sd, .26]), A([-.28, .1 * sd, .2])]
        for i, (a, b) in enumerate(zip(tips[:-1], tips[1:])):
            mid = (a + b) / 2 * A([.86, .86, 1]) + root * A([.14, .14, 0])
            for u, v in ((a, mid), (mid, b)):
                tri = [[0, 1, 2]] if sd > 0 else [[0, 2, 1]]
                m.append(Mesh([root, u, v], tri, np.clip(A([c * .75, c * 1.5, c * 1.25]), 0, 1), (0, .25, 0)))
        m += [between(tuple(root), tuple(t), .02, .006, c * .8, 6) for t in tips[:4]]
    g = join(m)
    g.v = g.v * s
    return g


def lm_dragon_lair(S):
    """A dragon asleep on its peak."""
    R = S.rng
    from ground import smooth
    d = np.hypot(S.o["x"], S.o["y"]) + (S.o["f"].n(3, 114) - .5) * .12
    k = smooth(.5, .36, d)
    S.o["h"] = S.o["h"] * (1 - k) + .42 * k
    paint(S, k, rgb("#6d6259") * (.6 + .8 * S.o["f"].n(9, 115))[..., None])
    S.put(coins(170, .2, R, .05), .1, -.12)
    S.put(dragon(R, 1.0), 0, 0, a=.7)
    for q in R.normal(size=(6, 2)) * .2:
        S.put(skull(.03, R), *q)


def lm_ice_palace(S):
    R = S.rng
    c = rgb("#a9dcef")
    S.put(cyl(.5, .05, c * .85, 6, bevel=.03), r=.55)
    for k in range(6):
        a = TAU * k / 6
        S.put(tower(.075, .34, c, R, rgb("#6fb6e2")), np.cos(a) * .42, np.sin(a) * .42, dz=.04)
        S.parts.append(masonry([(np.cos(a) * .42, np.sin(a) * .42), (np.cos(a + TAU / 6) * .42, np.sin(a + TAU / 6) * .42)], S, c, .18, .05, .08))
    S.put(tower(.16, .55, c * 1.05, R, rgb("#4f9fd6")), dz=.05)
    S.put(crystal(.09, R, rgb("#8fe6ff"), 7, .6), .26, .05, dz=.05)
    S.put(crystal(.08, R, rgb("#8fe6ff"), 7, .6), -.2, -.16, dz=.05)


def lm_sunken_ruins(S):
    R = S.rng
    from ground import smooth
    d = np.maximum(np.abs(S.o["x"]), np.abs(S.o["y"])) + (S.o["f"].n(5, 116) - .5) * .16
    k = smooth(.5, .46, d)
    tiles_ = (np.minimum(np.abs((S.o["x"] * 7) % 1 - .5), np.abs((S.o["y"] * 7) % 1 - .5)) < .46).astype(float)
    S.o["h"] = S.o["h"] * (1 - k) + .035 * k
    paint(S, k, rgb("#7d8468") * (.55 + .8 * S.o["f"].n(8, 117))[..., None] * (.6 + .4 * tiles_)[..., None], .9)
    S.o["fluid"] = S.o["fluid"] * (1 - k)
    for x, y, b in ((-.4, -.4, 0), (.4, -.4, 1), (-.4, .4, 1), (.4, .4, 0), (0, -.42, 1), (0, .42, 0)):
        S.put(column(.055, .4, rgb("#8d947a"), R, bool(b)), x, y, r=.09)
    S.put(fallen_column(.05, .42, rgb("#8d947a"), R), .08, .14, a=.7, r=.15)
    S.put(rune_ring(.17, rgb("#7dff9a"), .9), -.08, -.12, dz=.012)
    for _ in range(9):
        S.put(leaves((0, 0, 0), .07, 90, .018, JUNGLE, R, .3, .3), *R.normal(size=2) * .35)


def span(S, c, fire=False):
    """A stone bridge from edge 0 to edge 3."""
    R = S.rng
    a = np.arctan2(*edge_dir(0)[::-1])
    parts = []
    for i, x in enumerate(np.arange(-.84, .85, .07)):
        z = .06 + .1 * np.cos(x * 1.7)
        parts += [box(.066, .3, .09, c * R.uniform(.8, 1.12), .006).move(x, 0, z - .07)] + [box(.066, .035, .05, c * R.uniform(.95, 1.2), .006).move(x, s * .155, z + .02) for s in (-1, 1)]
    for x in (-.5, 0, .5):
        for s in (-1, 1):
            parts.append(join([box(.075, .075, .2, c * 1.1, .01), flame(.03, .08, R, n=12, blue=not fire).move(z=.2)]).move(x, s * .17, .05 + .1 * np.cos(x * 1.7)))
    S.parts.append(join(parts).rot(a))


def lm_abyss_bridge(S):
    span(S, SANDSTONE)


def lm_lava_bridge(S):
    span(S, rgb("#6d625c"), True)


def lm_floating_shrine(S):
    """An island that hangs over the void."""
    R = S.rng
    isle = rock(.46, rgb("#7d6a52"), R, 3, .4, .18)
    top = isle.v[:, 2] > .02
    isle.c = np.where(top[:, None], rgb("#6f9438") * R.uniform(.8, 1.2, (len(isle.v), 1)), isle.c)
    S.parts.append(isle.move(0, 0, -.12))
    S.parts.append(join([cyl(.24, .04, SANDSTONE, 24, bevel=.01), *[column(.03, .24, SANDSTONE, R).move(np.cos(k * TAU / 6) * .19, np.sin(k * TAU / 6) * .19, .03) for k in range(6)], crystal(.07, R, rgb("#b46bff"), 6, .7).move(z=.05), rune_ring(.13, rgb("#c78bff"), 1).move(z=.045)]).move(0, 0, .05))
    S.parts.append(tree(.11, R).move(.3, .12, .02))
    S.parts.append(tree(.09, R, JUNGLE).move(-.28, -.14, .02))
    for k in range(9):
        a, r = TAU * k / 9, R.uniform(.55, .74)
        S.parts.append(rock(R.uniform(.03, .08), rgb("#7d6a52"), R, 2).move(np.cos(a) * r, np.sin(a) * r, R.uniform(-.3, -.05)))


def lm_spider_nest(S):
    R = S.rng
    from ground import smooth
    d = np.hypot(S.o["x"], S.o["y"]) + (S.o["f"].n(4, 118) - .5) * .25
    paint(S, smooth(.6, .35, d), rgb("#cfd3d6"), .5)
    for k in range(7):
        p = R.normal(size=2) * .27
        S.put(ball(R.uniform(.06, .1), rgb("#e8e6dc"), 3, (0, 0, .06)).scale(1, .8, 1.1), *p, dz=.04, r=.09)
    for a in np.linspace(0, TAU, 13)[:-1]:
        q = A([np.cos(a), np.sin(a)])
        S.parts.append(between((*(q * .72), .05), (*(q * .06), .3), .003, .003, rgb("#eef2f4"), 4))
    for r in (.14, .24, .34, .44, .55):
        S.parts += [between((np.cos(a) * r, np.sin(a) * r, .32 - r * .37), (np.cos(a + TAU / 12) * r, np.sin(a + TAU / 12) * r, .32 - r * .37), .0024, .0024, rgb("#e3e9ec"), 4) for a in np.linspace(0, TAU, 13)[:-1]]
    legs = [tube([(0, 0, .1), (np.cos(a) * .17, np.sin(a) * .17, .24), (np.cos(a) * .32, np.sin(a) * .32, .02)], [.018, .013, .005], rgb("#2a1c22"), 6) for a in (.45, 1.0, 1.75, 2.4, -.45, -1.0, -1.75, -2.4)]
    S.put(join(legs + [ball(.13, rgb("#3a2029"), 3).scale(1.25, 1, .8).move(-.13, 0, .13), ball(.07, rgb("#2a1c22"), 2).move(.06, 0, .12)] + [box(.09, .02, .004, rgb("#d0342c")).rot(s).move(-.14, 0, .236) for s in (.7, -.7)] + [ball(.012, rgb("#ff4a2a"), 1, (0, 0, 1)).move(.115, y, .15) for y in (-.03, -.01, .01, .03)]), .05, -.02, a=.9, dz=.25)


def lm_goblin_camp(S):
    R = S.rng
    S.put(campfire(.1, R), 0, 0, r=.17)
    for a, c in ((.4, "#8f3f28"), (1.9, "#a5702f"), (3.5, "#7d2f2a"), (5.0, "#5f6a3a")):
        x, y = np.cos(a) * .45, np.sin(a) * .45
        S.put(join([cone(.19, .26, rgb(c), 9)] + [between((np.cos(b) * .19, np.sin(b) * .19, 0), (-np.cos(b) * .03, -np.sin(b) * .03, .32), .009, .006, BONE, 5) for b in np.linspace(0, TAU, 8)[:-1]] + [box(.07, .02, .1, rgb("#120d0a")).move(0, -.15)]), x, y, a=a - 1.57, r=.2)
    for a in np.linspace(0, TAU, 7)[:-1] + 1.1:
        S.put(join([cyl(.01, .26, DARKWOOD, 5), skull(.03, R).move(z=.26)]), np.cos(a) * .7, np.sin(a) * .7, r=.05)
    for p in S.spots(5, .05, "cave", .1):
        S.put(crate(.07, R), *p, a=R.uniform(0, 3))


def lm_throne_room(S):
    R = S.rng
    S.put(carpet(.95, .24, rgb("#7e2230")), a=0, dz=.012)
    S.put(steps(3, .3, .2, .035, rgb("#8d8a94"), R, blocks=False), .42, 0, r=.32)
    t = OBJ["throne"](R).rot(-1.57).scale(.17)
    S.put(t, .45, 0, dz=.1)
    for x in (-.5, -.15, .18):
        for s in (-1, 1):
            S.put(column(.05, .42, rgb("#96939d"), R), x, s * .34, r=.08)
    for s in (-1, 1):
        S.put(brazier(.055, R), .62, s * .26, r=.08)
        S.put(flag(.3, rgb("#7e2230"), R, .14), -.32, s * .42)


def lm_prison(S):
    R = S.rng
    bar = lambda L: join([box(L, .018, .018, IRON).move(z=.3), box(L, .018, .018, IRON).move(z=.02)] + [cyl(.008, .3, IRON * 1.2, 5).move(x) for x in np.linspace(-L / 2, L / 2, int(L / .045))])
    w = rgb("#77747e")
    for k in range(3):
        x = -.42 + k * .42
        for s in (-1, 1):
            S.put(join([box(.03, .36, .32, w, .004).move(-.21, 0), box(.03, .36, .32, w, .004).move(.21, 0), box(.45, .04, .32, w * 1.1, .004).move(0, .18), bar(.4).move(0, -.18)]).rot(0 if s > 0 else np.pi), x, s * .36)
            S.put(box(.14, .07, .03, WOOD, .004), x - .08, s * .45)
            if (k + (s > 0)) % 2:
                S.put(skull(.028, R), x + .08, s * .34, a=R.uniform(0, 6))
    S.taken.append((0, 0, .7))
    for x in (-.2, .22):
        S.put(join([cyl(.03, .2, IRON, 8), flame(.03, .08, R, n=10).move(z=.2)]), x, 0)


def lm_summoning(S):
    """A demon gate drawn in blood and fire."""
    R = S.rng
    S.put(cyl(.46, .008, rgb("#241a1e"), 48), dz=.006)
    S.put(rune_ring(.43, rgb("#ff4a22"), 1, 22, w=.02), dz=.016)
    S.put(rune_ring(.3, rgb("#ff4a22"), 1, 14, w=.012), dz=.016)
    t = [A([np.cos(a), np.sin(a)]) * .41 for a in np.linspace(0, TAU, 6)[:-1] + .3]
    for i in range(5):
        p, q = t[i], t[(i + 2) % 5]
        S.parts.append(box(np.hypot(*(q - p)), .014, .001, rgb("#ff5a2a"), m=(0, 0, 1)).rot(np.arctan2(*(q - p)[::-1])).move(*((p + q) / 2), .078))
        S.put(join([cyl(.028, .12, rgb("#e9dfc4"), 10), flame(.022, .06, R, n=8).move(z=.12)]), *(t[i] * 1.32), r=.05)
    S.put(skull(.07, R), 0, 0, dz=.02, a=.4)


def lm_bridge(S):
    a = np.arctan2(*edge_dir(1)[::-1])
    R = S.rng
    parts = [box(.05, .27, .02, WOOD2 * R.uniform(.72, 1.15), .003).move(-.32 + k * .0535, 0, .085 + .035 * np.cos((-.32 + k * .0535) * 4)) for k in range(13)]
    for s in (-1, 1):
        parts.append(tube([(x, s * .13, .15 + .035 * np.cos(x * 4)) for x in np.linspace(-.36, .36, 9)], .011, WOOD * .8, 6))
        parts += [cyl(.014, .13 + .03, DARKWOOD, 7).move(x, s * .13, .03) for x in np.linspace(-.36, .36, 5)]
    S.parts.append(join(parts).rot(a))


def lm_mouth(S):
    pass


# --- free-standing objects (built in a radius of about 1) -----------------------------------------

def ob_portal(R):
    c = rgb("#77747f")
    parts = []
    for k in range(18):
        a = TAU * k / 18
        parts.append(box(.2, .26, .16 + .05 * (k % 3 == 0), c * R.uniform(.8, 1.2), .02).move(.8).rot(a))
        if k % 3 == 0:
            parts.append(box(.03, .13, .004, rgb("#7fe0ff"), m=(0, 0, 1)).move(.8, z=.212).rot(a))
    n, m = 90, 16
    t, r = np.meshgrid(np.linspace(0, TAU, n), np.linspace(0, .7, m))
    s = .5 + .5 * np.sin(t * 3 + r * 11)
    cc = (1 - r / .75)[..., None] ** 1.6 * rgb("#d8f6ff") + (r / .75)[..., None] * (rgb("#2f6bff") * s[..., None] + rgb("#7a2fff") * (1 - s[..., None]))
    i = np.arange(n * m).reshape(m, n)
    q = np.concatenate([np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:]], -1).reshape(-1, 3), np.stack([i[:-1, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 3)])
    parts.append(Mesh(np.stack([np.cos(t) * r, np.sin(t) * r, .05 + .05 * s * r], -1).reshape(-1, 3), q, np.clip(cc, 0, 1).reshape(-1, 3), (0, .6, .3), True))
    return join(parts)


def ob_well(R):
    parts = [box(.34, .18, .16, STONE * R.uniform(.75, 1.2), .02).move(0, .62, z).rot(TAU * k / 11 + z) for k in range(11) for z in (0, .16, .32)]
    parts.append(cyl(.55, .01, rgb("#184a63"), 20, (0, 0, 0)).move(z=.12))
    parts += [cyl(.05, 1.1, WOOD, 7).move(x * .68) for x in (-1, 1)]
    parts += [between((-.7, 0, .85), (.7, 0, .85), .05, .05, WOOD2, 8), gable(1.6, .62, .26, 1.05, rgb("#8a4a30"), R, 4).move(0, .28)]
    parts.append(barrel(.11, .2, R).move(.05, -.2, .55))
    return join(parts)


def ob_cauldron(R):
    parts = [lathe([(.25, .08), (.5, .2), (.58, .42), (.5, .6), (.58, .66), (.56, .7), (.46, .66), (.44, .58)], IRON * .8, 26),
             cyl(.47, .01, rgb("#5dff4a"), 26, (0, .3, .9)).move(z=.6)]
    parts += [ball(R.uniform(.03, .09), rgb("#a8ff7a"), 2, (0, .5, 1)).move(*(R.normal(size=2) * .17), .62) for _ in range(14)]
    parts += [flame(.13, .22, R, n=9).move(np.cos(a) * .52, np.sin(a) * .52) for a in np.linspace(0, TAU, 7)[:-1]]
    parts += [between((np.cos(a) * .85, np.sin(a) * .85, .04), (np.cos(a) * .3, np.sin(a) * .3, .06), .06, .05, WOOD * .7, 7) for a in np.linspace(.4, TAU + .4, 7)[:-1]]
    return join(parts)


def ob_statue(R):
    c = rgb("#a7a99f")
    p = [box(1.0, 1.0, .16, c * .8, .04), box(.78, .78, .3, c * .95, .04).move(z=.16)]
    body = [lathe([(.3, 0), (.24, .3), (.2, .55), (.26, .8), (.13, .95), (.09, 1.0)], c, 16, flute=.16, flutes=8), ball(.14, c * 1.08, 2).scale(1, 1.05, 1.2).move(z=1.1),
            lathe([(.17, 1.12), (.17, 1.2), (.05, 1.32)], c * .9, 12), between((-.2, 0, .82), (-.38, -.24, .62), .07, .055, c, 8), between((.2, 0, .82), (.36, -.26, .7), .07, .055, c, 8),
            box(.05, .02, 1.0, c * 1.15).move(.36, -.34, .0), box(.22, .04, .05, c * 1.1).move(.36, -.34, .78), cyl(.27, .06, c * 1.05, 18).rot(1.35, "x").move(-.38, -.28, .5)]
    p += [join(body).move(z=.46)]
    p += [leaves((x, y, .1), .16, 90, .045, OAK, R, .2, .5) for x, y in ((-.45, .4), (.48, .3))]
    return join(p)


def ob_obelisk(R):
    c = rgb("#56505e")
    ob = box(.42, .42, 1.25, c)
    ob.v[:, :2] *= 1 - .3 * ob.v[:, 2:3]
    top = _pyr(.265, .28, c * 1.3).move(z=1.25)
    gl = [box(.13, .02, .06, rgb("#8f7bff"), m=(0, 0, 1)).rot(-.12, "x").move(0, -.2 + .058 * z, z).rot(s * np.pi / 2) for z in (.25, .45, .65, .85, 1.05) for s in range(4)]
    return join([box(.95, .95, .12, STONE2, .03), box(.68, .68, .14, STONE2 * 1.15, .03).move(z=.12), ob.move(z=.26), top.move(z=.26), join(gl).move(z=.26), rune_ring(.72, rgb("#8f7bff"), 1, 14, w=.035).move(z=.0)])


def _pyr(r, h, c):
    return lathe([(r * 1.0, 0), (.004, h)], c, 4, smooth=False, phase=np.pi / 4)


def ob_throne(R):
    c = rgb("#5a4a3a")
    return join([box(1.1, 1.1, .12, STONE2, .03), box(.9, .3, .1, STONE2 * 1.1, .02).move(0, -.5), box(.66, .6, .34, c, .03).move(0, .02, .12), box(.52, .5, .06, rgb("#a3222e"), .02).move(0, -.02, .46),
                 box(.72, .14, 1.05, c * 1.1, .03).move(0, .34, .12), box(.46, .02, .5, rgb("#a3222e")).move(0, .26, .55), *[box(.12, .56, .24, c * 1.15, .02).move(x, 0, .4) for x in (-.36, .36)],
                 *[ball(.09, GOLD, 2).move(x, -.27, .68) for x in (-.36, .36)], *[_pyr(.08, .3, GOLD).move(x, .34, 1.17) for x in (-.3, 0, .3)], ball(.07, rgb("#ff3b4e"), 2, (0, 0, .7)).move(0, .32, 1.12)])


def ob_dragon_egg(R):
    nest = join([between((np.cos(a) * r, np.sin(a) * r, z), (np.cos(a + .9) * r, np.sin(a + .9) * r, z + R.uniform(-.05, .05)), .035, .02, WOOD * R.uniform(.5, 1), 5) for a, r, z in zip(R.uniform(0, TAU, 80), R.uniform(.48, .82, 80), R.uniform(.03, .22, 80))])
    def egg(c, s):
        e = ball(s, c, 5)
        th, ph = np.arctan2(e.v[:, 1], e.v[:, 0]), np.arcsin(np.clip(e.v[:, 2] / s, -1, 1))
        # overlapping scales: rows shifted by half a scale, bright in the middle and dark at the rim
        row = ph * 7
        u = (th * 14 / TAU + (np.floor(row) % 2) * .5) % 1 - .5
        k = np.clip(1 - np.hypot(u * 1.7, (row % 1 - .6) * 1.1) * 1.25, 0, 1)
        e.c = (c * (.22 + 1.15 * k[:, None])).clip(0, 1)
        e.m = np.stack([0 * k, 0 * k, .35 * k ** 2], 1).astype(np.float32)
        return e.scale(.8, .8, 1.15)
    return join([nest, cyl(.6, .05, rgb("#3a2a1a"), 20), egg(rgb("#ff5a3a"), .34).rot(.5, "y").move(.12, .06, .34), egg(rgb("#35b6c9"), .27).rot(-.6, "x").move(-.26, -.12, .28), egg(rgb("#a45cff"), .23).move(.05, -.34, .24)])


def ob_signpost(R):
    p = [cyl(.06, 1.2, DARKWOOD, 8)]
    for z, a, L in ((.95, .4, .7), (.72, 2.7, .62), (.5, -1.2, .55)):
        b = box(L, .05, .17, WOOD2 * R.uniform(.85, 1.1), .01).move(L * .4)
        tipm = Mesh([(L * .9, -.03, 0), (L * .9, .03, 0), (L * 1.12, 0, .085), (L * .9, -.03, .17), (L * .9, .03, .17)], [[0, 1, 2], [3, 2, 4], [0, 2, 3], [1, 4, 2]], WOOD2)
        p.append(join([b, tipm]).rot(-.9, "x").rot(a).move(z=z))
    p += [rock(.12, STONE, R, 1).move(np.cos(a) * .17, np.sin(a) * .17) for a in np.linspace(0, TAU, 7)[:-1]]
    q = R.normal(size=(160, 2)) * .2
    p.append(blades(q, 0, .17, GRASS, R, width=.03))
    return join(p)


def ob_rowboat(R):
    n, L = 20, 1.8
    xs = np.linspace(-L / 2, L / 2, n)
    half = .36 * np.sqrt(np.clip(1 - (np.abs(xs) / (L / 2)) ** 2.6, .004, 1))
    v, col = [], []
    for x, w in zip(xs, half):
        z = .26 + .12 * (x / (L / 2)) ** 2
        v += [(x, -w, z), (x, -w * .87, z), (x, -w * .5, .1), (x, 0, .06), (x, w * .5, .1), (x, w * .87, z), (x, w, z)]
        col += [WOOD * .7, WOOD2 * 1.25, WOOD * R.uniform(.9, 1.1), WOOD * .8, WOOD * R.uniform(.9, 1.1), WOOD2 * 1.25, WOOD * .7]
    f = [[i * 7 + j, i * 7 + j + 7, i * 7 + j + 8] for i in range(n - 1) for j in range(6)] + [[i * 7 + j, i * 7 + j + 8, i * 7 + j + 1] for i in range(n - 1) for j in range(6)]
    p = [Mesh(v, f, np.clip(col, 0, 1))] + [box(.13, .6 if abs(x) < .3 else .42, .03, WOOD2).move(x, 0, .23) for x in (-.5, 0, .5)]
    for s in (-1, 1):
        p.append(between((.1, s * .1, .33), (-.35, s * .85, .2), .022, .02, WOOD2 * 1.1, 6))
        p.append(box(.12, .28, .015, WOOD2 * 1.1).rot(s * .55).move(-.38, s * .9, .19))
    return join(p)


def _pile(R, n=11):
    p = []
    for i in range(n):
        a = TAU * i / 8 if i < 8 else TAU * i / 3
        r, z = (.52, 0) if i < 8 else (.22, .24)
        p.append(skull(.23, R).rot(R.uniform(-.4, .4), "y").rot(a + np.pi / 2 + R.uniform(-.5, .5)).move(np.cos(a) * r, np.sin(a) * r, z))
    p += [between((np.cos(a) * .4, np.sin(a) * .4, .05), (np.cos(a) * .95, np.sin(a) * .95, .05), .05, .05, BONE * .9, 7) for a in R.uniform(0, TAU, 6)]
    return join(p + [skull(.27, R).move(0, 0, .46)])


OBJ = {
    "chest": lambda R: chest(1.3, R).move(0, -.3),
    "gold": lambda R: join([cone(.62, .5, GOLD * .3, 20, (0, 0, .1)), *[cyl(.055, .016, GOLD * R.uniform(.42, 1.0), 14, (0, 0, .12)).rot(R.uniform(-.75, .75), "x").rot(R.uniform(0, 6)).move(*(q := R.normal(size=2) * .3), max(0, .54 - np.hypot(*q) * .8) + R.uniform(0, .03)) for _ in range(620)],
                              crystal(.13, R, rgb("#ff3b5e"), 1, .5).move(.2, .1, .5), crystal(.12, R, rgb("#3be08a"), 1, .5).move(-.25, .15, .4), lathe([(.12, 0), (.05, .05), (.05, .2), (.17, .32), (.2, .5), (.16, .5)], GOLD, 16).rot(.6, "y").move(-.05, -.25, .42)]),
    "barrels": lambda R: join([barrel(.3, .7, R).move(-.38, .3), barrel(.28, .66, R).move(.3, .42), crate(.52, R).rot(.25).move(.28, -.3), crate(.34, R).rot(-.3).move(.2, -.28, .52), barrel(.24, .6, R).rot(1.57, "x").move(-.4, -.1, .24)]),
    "campfire": lambda R: campfire(.72, R), "brazier": lambda R: brazier(.72, R, h=.9), "tent": lambda R: tent(.7, rgb("#9a3b2f"), R),
    "oak": lambda R: tree(.8, R, OAK, 1.35, dense=.42), "pine": lambda R: pine(.88, R, h=1.45), "palm": lambda R: palm(.85, R, 1.2),
    "boulder": lambda R: join([rock(.62, STONE, R, 4, .85, .35, sides=22), rock(.3, STONE * .9, R, 3, .8, .35).move(.6, -.3), rock(.2, STONE * 1.1, R, 3).move(-.6, -.42), leaves((-.3, .3, .3), .24, 120, .05, OAK, R, .1, .3)]),
    "crystal": lambda R: join([crystal(.58, R, rgb("#59c8ff"), 12), *[rock(.13, STONE2, R, 1).move(np.cos(a) * .6, np.sin(a) * .6) for a in np.linspace(0, TAU, 9)[:-1]]]),
    "obelisk": ob_obelisk, "statue": ob_statue, "portal": ob_portal, "well": ob_well, "cauldron": ob_cauldron, "skulls": _pile, "throne": ob_throne,
    "signpost": ob_signpost, "dragon-egg": ob_dragon_egg, "rowboat": ob_rowboat,
    "banner": lambda R: join([flag(1.3, rgb("#b3262d"), R, .1).scale(1), join([_cloth(R)]), cyl(.05, 1.35, WOOD, 8), ball(.09, GOLD, 2).move(z=1.4), *[rock(.13, STONE, R, 1).move(np.cos(a) * .2, np.sin(a) * .2) for a in np.linspace(0, TAU, 7)[:-1]]]),
}


def _cloth(R):
    n, m = 20, 10
    u, v = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, m))
    x = .05 + u * .95
    y = (v - .5) * .75 * (1 - .12 * u) + .07 * np.sin(u * 8)
    notch = np.abs(v - .5) * 2
    x = x - .2 * (1 - notch) * u ** 4
    z = 1.05 + .1 * np.sin(u * 8 + v) - .25 * v
    base = np.where((np.abs(v - .5) > .4)[..., None], GOLD, rgb("#b3262d")) * (.85 + .3 * np.cos(u * 8 + v))[..., None]
    d = np.hypot(u - .45, (v - .5) * .8)
    base = np.where(((d < .17) & (d > .1))[..., None], GOLD, base)
    i = np.arange(n * m).reshape(m, n)
    f = np.concatenate([np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:]], -1).reshape(-1, 3), np.stack([i[:-1, :-1], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 3)])
    return Mesh(np.stack([x, y, z], -1).reshape(-1, 3), f, np.clip(base, 0, 1).reshape(-1, 3), np.stack([0 * u, .2 + .8 * u, 0 * u], -1).reshape(-1, 3), True)


# --- entry points ---------------------------------------------------------------------------------

RESERVE = dict(village=0, castle=.6, camp=.36, watchtower=.27, windmill=.26, farm=0, hill=0, meadow=0, graveyard=0, city=.66, lighthouse=0, arena=.64, market=0, town=0, cathedral=0, lake=.57)
RESERVE["dragon-lair"] = .5
RESERVE["standing-stones"] = .25


def tile(spec, seed):
    S = Stage(spec, seed)
    sc = spec["scene"]
    if sc:
        r = RESERVE.get(sc, 0)
        S.reserve = (0, 0, r) if r else None
        ps = len(S.parts)
        lm = globals().get("lm_" + sc.replace("-", "_"))
        if lm:
            lm(S)
        S.reserve = (0, 0, r) if r else ((0, 0, .001) if sc not in ("bridge", "mouth") and lm else None)
    dress(S) if sc != "farm" else grass_farm(S)
    return join([to_mesh(S.o)] + S.parts)


def grass_farm(S):
    n = 16000
    p = S.rng.uniform(-1.02, 1.02, (n, 2))
    keep = np.ones(n, bool)
    for (x, y, a, w, h) in ((-.32, .25, .2, .56, .44), (.3, .34, -.15, .46, .4), (-.2, -.42, .1, .5, .32)):
        u, v = (p[:, 0] - x) * np.cos(a) + (p[:, 1] - y) * np.sin(a), -(p[:, 0] - x) * np.sin(a) + (p[:, 1] - y) * np.cos(a)
        keep &= (np.abs(u) > w / 2 + .01) | (np.abs(v) > h / 2 + .01)
    S.parts.append(blades(p[keep], S.grid("h", p[keep][:, 0], p[keep][:, 1]) - .004, .05, GRASS, S.rng))


def thing(oid, seed=11):
    return OBJ[oid](np.random.default_rng(seed))
