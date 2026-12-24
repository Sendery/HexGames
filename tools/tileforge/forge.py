"""Render the tile set.  python forge.py specs.json OUT [--only regex] [--jobs 4] [--size 512] [--sheet x.jpg]

specs.json comes from `npx tsx tools/tileforge/export-specs.ts`, so the catalogue in
services/tiles/catalog.ts stays the only place where tiles are declared.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import zlib


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("specs")
    ap.add_argument("out")
    ap.add_argument("--only", default="")
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--size", type=int, default=448)
    ap.add_argument("--samples", type=int, default=8)
    ap.add_argument("--part", default="")
    a = ap.parse_args()
    data = json.load(open(a.specs))
    todo = [("tile", t) for t in data["tiles"]] + [("object", o) for o in data["objects"]]
    todo = [t for t in todo if re.search(a.only, t[0] + "/" + t[1]["id"])]
    os.makedirs(a.out + "/objects", exist_ok=True)
    if not a.part and a.jobs > 1:
        ps = [subprocess.Popen([sys.executable, __file__, *sys.argv[1:], "--part", f"{k}/{a.jobs}"]) for k in range(a.jobs)]
        sys.exit(max(p.wait() for p in ps))
    k, n = map(int, a.part.split("/")) if a.part else (0, 1)
    import render
    import scenes
    for kind, t in todo[k::n]:
        t0 = time.time()
        try:
            seed = zlib.crc32(t["id"].encode()) % 9973
            if kind == "tile":
                r = render.shoot(scenes.tile(t, seed), a.samples, a.size, 0 if n == 1 else 1)
                render.pack(r, f"{a.out}/{t['id']}")
            else:
                r = render.shoot(scenes.thing(t["id"]), a.samples, a.size, 0 if n == 1 else 1, extent=2.3)
                render.pack(r, f"{a.out}/objects/{t['id']}", obj=True, size=min(a.size, 320), cell=160)
            print("ok", kind, t["id"], round(time.time() - t0, 1), flush=True)
        except Exception as e:      # keep going: one broken prop must not stop the batch
            import traceback
            print("FAIL", kind, t["id"], repr(e), traceback.format_exc()[-500:], flush=True)


if __name__ == "__main__":
    main()
