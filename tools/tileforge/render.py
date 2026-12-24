"""Render a Mesh from straight above with Cycles and pack it into the two files a tile ships with.

<id>.jpg       colour, lit only by a uniform sky: soft contact shadows but no sun, so the tile can be
               rotated. The engine adds the sun at run time from the normals and the relief.
<id>.data.jpg  six grey cells, 3 x 2:  normal x | normal y | height
                                       fluid    | sway     | glow   (objects: fluid = opacity)
"""
import os
import bpy
import numpy as np
import OpenEXR
from PIL import Image

ZLO, ZHI = -1.0, 1.6      # height range stored in the data sheet
TMP = "/dev/shm/forge-%d.exr" % os.getpid()


def setup(samples=16, size=512, threads=0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = .02
    s.cycles.use_denoising = True
    s.cycles.denoiser = "OPENIMAGEDENOISE"
    s.cycles.max_bounces = 1
    s.cycles.diffuse_bounces = 1
    s.cycles.transparent_max_bounces = 2
    if threads:
        s.render.threads_mode, s.render.threads = "FIXED", threads
    s.render.resolution_x = s.render.resolution_y = size
    s.render.film_transparent = True
    s.render.use_persistent_data = False
    s.view_settings.view_transform = "Standard"
    im = s.render.image_settings
    if hasattr(im, "media_type"):
        im.media_type = "MULTI_LAYER_IMAGE"
    im.file_format = "OPEN_EXR_MULTILAYER"
    im.color_depth = "16"
    s.render.filepath = TMP
    s.render.use_file_extension = False
    vl = s.view_layers[0]
    vl.use_pass_normal = True
    for name, kind in (("mask", "COLOR"), ("hgt", "VALUE")):
        a = vl.aovs.add()
        a.name, a.type = name, kind
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale, cam.location = "ORTHO", 2, (0, 0, 6)
    s.collection.objects.link(cam)
    s.camera = cam
    w = bpy.data.worlds.new("sky")
    s.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (1, .985, .96, 1), 1.1
    mat = bpy.data.materials.new("tile")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N = nt.nodes.new
    col, msk, sep = N("ShaderNodeAttribute"), N("ShaderNodeAttribute"), N("ShaderNodeSeparateColor")
    col.attribute_name, msk.attribute_name = "Col", "Mask"
    diff, emi, add, out = N("ShaderNodeBsdfDiffuse"), N("ShaderNodeEmission"), N("ShaderNodeAddShader"), N("ShaderNodeOutputMaterial")
    mul = N("ShaderNodeMath")
    mul.operation, mul.inputs[1].default_value = "MULTIPLY", 1.5
    geo, xyz = N("ShaderNodeNewGeometry"), N("ShaderNodeSeparateXYZ")
    a1, a2 = N("ShaderNodeOutputAOV"), N("ShaderNodeOutputAOV")
    a1.aov_name, a2.aov_name = "mask", "hgt"
    L = nt.links.new
    L(col.outputs["Color"], diff.inputs["Color"])
    L(col.outputs["Color"], emi.inputs["Color"])
    L(msk.outputs["Color"], sep.inputs[0])
    L(sep.outputs[2], mul.inputs[0])
    L(mul.outputs[0], emi.inputs["Strength"])
    L(diff.outputs[0], add.inputs[0])
    L(emi.outputs[0], add.inputs[1])
    L(add.outputs[0], out.inputs[0])
    L(msk.outputs["Color"], a1.inputs["Color"])
    L(geo.outputs["Position"], xyz.inputs[0])
    L(xyz.outputs[2], a2.inputs["Value"])
    return s, mat


_ctx = {}


def shoot(mesh, samples=16, size=512, threads=0, extent=2.0):
    if not _ctx:
        _ctx["s"], _ctx["m"] = setup(samples, size, threads)
    s, mat = _ctx["s"], _ctx["m"]
    s.camera.data.ortho_scale = extent
    me = bpy.data.meshes.new("t")
    nv, nf = len(mesh.v), len(mesh.f)
    me.vertices.add(nv)
    me.vertices.foreach_set("co", mesh.v.astype(np.float32).ravel())
    me.loops.add(nf * 3)
    me.loops.foreach_set("vertex_index", mesh.f.astype(np.int32).ravel())
    me.polygons.add(nf)
    me.polygons.foreach_set("loop_start", np.arange(0, nf * 3, 3, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", mesh.s)
    for name, data in (("Col", mesh.c), ("Mask", mesh.m)):
        at = me.color_attributes.new(name, "FLOAT_COLOR", "POINT")
        at.data.foreach_set("color", np.c_[data, np.ones(nv)].astype(np.float32).ravel())
    me.update()
    me.materials.append(mat)
    ob = bpy.data.objects.new("t", me)
    s.collection.objects.link(ob)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    with OpenEXR.File(TMP, separate_channels=True) as f:
        ch = {}
        for part in f.parts:
            for k, c in part.channels.items():
                ch[k] = np.array(c.pixels, np.float32)
    pick = lambda *ends: next(v for k, v in ch.items() if any(k.endswith(e) for e in ends))
    out = dict(rgb=np.stack([pick("Combined." + c) for c in "RGB"], -1), a=pick("Combined.A"),
               n=np.stack([pick("Normal." + c) for c in "XYZ"], -1),
               mask=np.stack([pick("mask." + c) for c in "RGB"], -1), h=pick("hgt.X", "hgt.V", "hgt.R"))
    os.remove(TMP)
    return out


def srgb8(x):
    x = np.clip(x, 0, 1)
    return (np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055) * 255 + .5).astype(np.uint8)


def pack(r, base, cell=224, obj=False, quality=84, size=None):
    a = np.maximum(r["a"], 1e-3)[..., None]
    rgbv = r["rgb"] / a if obj else r["rgb"]
    # gentle shoulder so glowing parts keep their colour
    rgbv = np.where(rgbv > .8, .8 + .2 * (1 - np.exp(-(rgbv - .8) / .2)), rgbv)
    img = Image.fromarray(srgb8(rgbv))
    if obj:       # bleed colour outwards so filtering never picks up the backdrop
        from scipy.ndimage import distance_transform_edt
        idx = distance_transform_edt(r["a"] < .5, return_distances=False, return_indices=True)
        img = Image.fromarray(np.asarray(img)[tuple(idx)])
    if size:
        img = img.resize((size, size), Image.LANCZOS)
    img.save(base + ".jpg", quality=quality, subsampling=0 if obj else 1, optimize=True)
    n = r["n"] / a if obj else r["n"]
    first = r["a"] if obj else r["mask"][..., 0]
    h = r["h"] / a[..., 0] if obj else r["h"]
    cells = [n[..., 0] * .5 + .5, -n[..., 1] * .5 + .5, (h - ZLO) / (ZHI - ZLO), first, r["mask"][..., 1], r["mask"][..., 2]]
    ims = [np.asarray(Image.fromarray((np.clip(c, 0, 1) * 255 + .5).astype(np.uint8)).resize((cell, cell), Image.BOX if cell * 2 == len(c) else Image.LANCZOS)) for c in cells]
    sheet = np.vstack([np.hstack(ims[:3]), np.hstack(ims[3:])])
    Image.fromarray(sheet, "L").save(base + ".data.jpg", quality=88, optimize=True)
