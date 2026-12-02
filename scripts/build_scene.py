"""Build the Blender scene for the v3 living-spine renders.

    blender -b --factory-startup -P scripts/build_scene.py

Units: 1 BU = 1 mm (scene unit scale 0.001), so depth of field is physically correct for a
macro lens. The cut face lies in the plane z = 0 and faces the camera (+z); tissue relief
comes from true displacement of data/maps/height.exr with adaptive subdivision.
Writes data/spine.blend and cameras.json / cameras.js (plane->pixel homographies for the overlay).
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
import spine_geom as G  # noqa: E402

MAPS = os.path.join(ROOT, 'data', 'maps')
X0, X1, Y0, Y1 = -22.0, 112.0, -4.0, 126.0
RES_X, RES_Y = 1440, 1800

# ------------------------------------------------------------------ reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
scn.unit_settings.system = 'METRIC'
scn.unit_settings.scale_length = 0.001
scn.unit_settings.length_unit = 'MILLIMETERS'

# ------------------------------------------------------------------ render settings
scn.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.refresh_devices()
for d in prefs.devices:
    d.use = d.type == 'METAL'
scn.cycles.device = 'GPU'
scn.cycles.samples = 256
scn.cycles.use_adaptive_sampling = True
scn.cycles.adaptive_threshold = 0.01
scn.cycles.use_denoising = True
scn.cycles.max_bounces = 8
scn.cycles.transmission_bounces = 8
scn.cycles.dicing_rate = 1.0
scn.cycles.offscreen_dicing_scale = 8.0
scn.cycles.max_subdivisions = 12
scn.render.resolution_x, scn.render.resolution_y = RES_X, RES_Y
scn.render.resolution_percentage = 100
scn.render.film_transparent = False
scn.view_settings.view_transform = 'Standard'
try:
    scn.view_settings.look = 'Medium High Contrast'
except TypeError:
    pass
scn.view_settings.exposure = -0.1
print('LOOK', scn.view_settings.view_transform, scn.view_settings.look)
scn.render.image_settings.file_format = 'PNG'
scn.render.image_settings.color_depth = '8'

# ------------------------------------------------------------------ helpers


def img(name, colorspace, interp='Cubic'):
    im = bpy.data.images.load(os.path.join(MAPS, name), check_existing=True)
    im.colorspace_settings.name = colorspace
    if name.endswith('.png'):
        im.alpha_mode = 'CHANNEL_PACKED'
    return im, interp


def node(nt, kind, loc, **inputs):
    n = nt.nodes.new(kind)
    n.location = loc
    for k, v in inputs.items():
        n.inputs[k].default_value = v
    return n


def link(nt, a, b):
    nt.links.new(a, b)


def set_disp(mat, method='BOTH'):
    for target in (mat, getattr(mat, 'cycles', None)):
        if target is not None and hasattr(target, 'displacement_method'):
            try:
                target.displacement_method = method
                return
            except TypeError:
                pass


# ------------------------------------------------------------------ cut-face material
mat = bpy.data.materials.new('CutFace')
mat.use_nodes = True
nt = mat.node_tree
nt.nodes.clear()
out = node(nt, 'ShaderNodeOutputMaterial', (900, 0))
bsdf = node(nt, 'ShaderNodeBsdfPrincipled', (500, 0))
uv = node(nt, 'ShaderNodeTexCoord', (-900, 0))
tex = {}
for key, (fname, cs) in {'alb': ('albedo.png', 'sRGB'), 'par': ('params.png', 'Non-Color'),
                         'hgt': ('height.exr', 'Non-Color')}.items():
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image, t.interpolation = img(fname, cs)
    t.extension = 'EXTEND'
    t.location = (-600, {'alb': 300, 'par': 0, 'hgt': -350}[key])
    link(nt, uv.outputs['UV'], t.inputs['Vector'])
    tex[key] = t
sep = node(nt, 'ShaderNodeSeparateColor', (-300, 0))
link(nt, tex['par'].outputs['Color'], sep.inputs['Color'])
link(nt, tex['alb'].outputs['Color'], bsdf.inputs['Base Color'])
link(nt, sep.outputs['Red'], bsdf.inputs['Roughness'])
link(nt, sep.outputs['Green'], bsdf.inputs['Subsurface Weight'])
link(nt, sep.outputs['Blue'], bsdf.inputs['Coat Weight'])
bsdf.inputs['Subsurface Radius'].default_value = (1.0, 0.32, 0.16)
bsdf.inputs['Subsurface Scale'].default_value = 0.55
bsdf.inputs['Coat Roughness'].default_value = 0.035
bsdf.inputs['Coat IOR'].default_value = 1.38
bsdf.inputs['Specular IOR Level'].default_value = 0.55
# wet film: droplets (params alpha) + a fine ripple in the coat normal only
mul = node(nt, 'ShaderNodeMath', (-300, -200), )
mul.operation = 'MULTIPLY'
mul.inputs[1].default_value = 1.0
link(nt, tex['par'].outputs['Alpha'], mul.inputs[0])
rip = node(nt, 'ShaderNodeTexNoise', (-300, -420))
rip.inputs['Scale'].default_value = 1.6
rip.inputs['Detail'].default_value = 3.0
add = node(nt, 'ShaderNodeMath', (-100, -300))
add.operation = 'MULTIPLY_ADD'
link(nt, rip.outputs['Fac'], add.inputs[0])
add.inputs[1].default_value = 0.15
link(nt, mul.outputs['Value'], add.inputs[2])
cbump = node(nt, 'ShaderNodeBump', (150, -300))
cbump.inputs['Strength'].default_value = 0.5
cbump.inputs['Distance'].default_value = 0.08
link(nt, add.outputs['Value'], cbump.inputs['Height'])
link(nt, cbump.outputs['Normal'], bsdf.inputs['Coat Normal'])
disp = node(nt, 'ShaderNodeDisplacement', (500, -400))
disp.inputs['Midlevel'].default_value = 0.0
disp.inputs['Scale'].default_value = 1.0
link(nt, tex['hgt'].outputs['Color'], disp.inputs['Height'])
link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
link(nt, disp.outputs['Displacement'], out.inputs['Displacement'])
set_disp(mat, 'BOTH')

# ------------------------------------------------------------------ cut-face mesh
NXQ, NYQ = int(X1 - X0), int(Y1 - Y0)
verts, faces, uvs = [], [], []
for j in range(NYQ + 1):
    for i in range(NXQ + 1):
        verts.append((X0 + i, Y0 + j, 0.0))
for j in range(NYQ):
    for i in range(NXQ):
        a = j * (NXQ + 1) + i
        faces.append((a, a + 1, a + NXQ + 2, a + NXQ + 1))
me = bpy.data.meshes.new('CutFace')
me.from_pydata(verts, [], faces)
uvl = me.uv_layers.new(name='UVMap')
co = np.array(verts)
uv_per_vert = np.stack([(co[:, 0] - X0) / (X1 - X0), (co[:, 1] - Y0) / (Y1 - Y0)], 1)
loop_v = np.zeros(len(me.loops), np.int32)
me.loops.foreach_get('vertex_index', loop_v)
uvl.data.foreach_set('uv', uv_per_vert[loop_v].ravel())
me.materials.append(mat)
cut = bpy.data.objects.new('CutFace', me)
scn.collection.objects.link(cut)
sub = cut.modifiers.new('Adaptive', 'SUBSURF')
sub.subdivision_type = 'SIMPLE'
sub.use_adaptive_subdivision = True
try:
    sub.adaptive_space = 'PIXEL'
    sub.adaptive_pixel_size = 1.0
except (AttributeError, TypeError):
    pass
sub.levels = 0
sub.render_levels = 6

# ------------------------------------------------------------------ nerve roots (cauda equina)
root_mat = bpy.data.materials.new('NerveRoot')
root_mat.use_nodes = True
rn = root_mat.node_tree
rb = rn.nodes['Principled BSDF']
rb.inputs['Base Color'].default_value = (0.93, 0.89, 0.84, 1)
rb.inputs['Roughness'].default_value = 0.3
rb.inputs['Subsurface Weight'].default_value = 0.7
rb.inputs['Subsurface Radius'].default_value = (1.0, 0.55, 0.35)
rb.inputs['Subsurface Scale'].default_value = 0.35
rb.inputs['Coat Weight'].default_value = 1.0
rb.inputs['Coat Roughness'].default_value = 0.06
rc = rn.nodes.new('ShaderNodeTexCoord')
rmap = rn.nodes.new('ShaderNodeMapping')
rmap.inputs['Scale'].default_value = (6.0, 0.25, 6.0)  # streaks along the root
rnoise = rn.nodes.new('ShaderNodeTexNoise')
rnoise.inputs['Scale'].default_value = 1.2
rnoise.inputs['Detail'].default_value = 6
rramp = rn.nodes.new('ShaderNodeValToRGB')
rramp.color_ramp.elements[0].color = (0.78, 0.68, 0.62, 1)
rramp.color_ramp.elements[1].color = (0.95, 0.92, 0.88, 1)
rramp.color_ramp.elements[0].position = 0.35
rramp.color_ramp.elements[1].position = 0.65
rn.links.new(rc.outputs['Object'], rmap.inputs['Vector'])
rn.links.new(rmap.outputs['Vector'], rnoise.inputs['Vector'])
rn.links.new(rnoise.outputs['Fac'], rramp.inputs['Fac'])
rn.links.new(rramp.outputs['Color'], rb.inputs['Base Color'])

rng = np.random.default_rng(5)
roots = bpy.data.collections.new('NerveRoots')
scn.collection.children.link(roots)
NROOT = 34
for k in range(NROOT):
    r = float(rng.uniform(0.25, 0.62))
    x0 = float(rng.uniform(G.SAS[0] + r + 0.1, G.SAS[1] - r - 0.1))
    z0 = float(rng.uniform(-1.55 + r, 0.32 - r))
    ph, ph2 = rng.uniform(0, 2 * np.pi, 2)
    lam, amp = rng.uniform(25, 60), rng.uniform(0.1, 0.6)
    cu = bpy.data.curves.new(f'root{k}', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER')
    ys = np.arange(Y0 - 3, Y1 + 3, 4.0)
    sp.bezier_points.add(len(ys) - 1)
    for bp, y in zip(sp.bezier_points, ys):
        x = x0 + amp * math.sin(2 * math.pi * y / lam + ph)
        x = min(max(x, G.SAS[0] + r), G.SAS[1] - r)
        z = z0 + 0.12 * math.sin(2 * math.pi * y / 37 + ph2)
        bp.co = (x, y, z)
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    cu.materials.append(root_mat)
    ob = bpy.data.objects.new(f'root{k}', cu)
    roots.objects.link(ob)

# ------------------------------------------------------------------ CSF: a thin water film over the open sac
water = bpy.data.materials.new('CSF')
water.use_nodes = True
wn = water.node_tree
wb = wn.nodes['Principled BSDF']
wb.inputs['Base Color'].default_value = (0.92, 0.96, 1.0, 1)
wb.inputs['Transmission Weight'].default_value = 1.0
wb.inputs['Roughness'].default_value = 0.06
wb.inputs['IOR'].default_value = 1.335
wnoise = wn.nodes.new('ShaderNodeTexNoise')
wnoise.inputs['Scale'].default_value = 0.35
wbump = wn.nodes.new('ShaderNodeBump')
wbump.inputs['Strength'].default_value = 0.15
wn.links.new(wnoise.outputs['Fac'], wbump.inputs['Height'])
wn.links.new(wbump.outputs['Normal'], wb.inputs['Normal'])
bpy.ops.mesh.primitive_plane_add(size=1, location=(0.5 * (G.SAS[0] + G.SAS[1]), 0.5 * (Y0 + Y1), -0.02))
wp = bpy.context.active_object
wp.name = 'CSF_surface'
wp.scale = (G.SAS[1] - G.SAS[0] + 0.2, Y1 - Y0, 1)
wp.data.materials.append(water)

# ------------------------------------------------------------------ nucleus pulposus gel lenses
gel = bpy.data.materials.new('NucleusGel')
gel.use_nodes = True
gn = gel.node_tree
gb = gn.nodes['Principled BSDF']
gb.inputs['Base Color'].default_value = (0.62, 0.76, 1.0, 1)
gb.inputs['Transmission Weight'].default_value = 0.35
gb.inputs['Roughness'].default_value = 0.14
gb.inputs['IOR'].default_value = 1.36
gb.inputs['Subsurface Weight'].default_value = 0.8
gb.inputs['Subsurface Radius'].default_value = (0.6, 0.8, 1.0)
gb.inputs['Subsurface Scale'].default_value = 1.5
gb.inputs['Coat Weight'].default_value = 1.0
gb.inputs['Coat Roughness'].default_value = 0.02
vol = gn.nodes.new('ShaderNodeVolumePrincipled')
vol.inputs['Color'].default_value = (0.75, 0.85, 1.0, 1)
vol.inputs['Density'].default_value = 0.0
vol.inputs['Absorption Color'].default_value = (0.85, 0.92, 1.0, 1)
gn.links.new(vol.outputs['Volume'], gn.nodes['Material Output'].inputs['Volume'])
gtex = bpy.data.textures.new('gelnoise', 'CLOUDS')
gtex.noise_scale = 2.5
for d in (G.DISCS if os.environ.get('SPINE_GEL') else []):
    n = G.nucleus(d)
    if n['yc'] < Y0 or n['yc'] > Y1:
        continue
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=1.0, location=(n['xc'], n['yc'], -0.25))
    s = bpy.context.active_object
    s.name = f"nucleus_{d['name']}"
    s.scale = (n['ax'] * 0.92, n['ay'] * 0.86, 0.6)
    dm = s.modifiers.new('wobble', 'DISPLACE')
    dm.texture = gtex
    dm.strength = 0.12
    dm.mid_level = 0.5
    bpy.ops.object.shade_smooth()
    s.data.materials.append(gel)

# ------------------------------------------------------------------ lighting
world = bpy.data.worlds.new('World')
scn.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.020, 0.016, 0.016, 1)
bg.inputs['Strength'].default_value = 1.0


def sun(name, rot_deg, strength, angle_deg, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, 'SUN')
    ld.energy = strength
    ld.angle = math.radians(angle_deg)
    ld.color = color
    ob = bpy.data.objects.new(name, ld)
    ob.rotation_euler = [math.radians(a) for a in rot_deg]
    scn.collection.objects.link(ob)
    return ob


# key from upper-left (cranial-anterior), fill from lower right, a soft frontal wash for the wet sheen
sun('Key', (-52, -32, 0), 4.6, 6, (1.0, 0.95, 0.9))
sun('Fill', (30, 42, 0), 0.9, 25, (0.92, 0.95, 1.0))
sun('Front', (-24, 26, 0), 0.6, 14, (1.0, 0.98, 0.96))
sun('Rim', (66, -18, 0), 1.2, 3, (1.0, 0.88, 0.82))
sun('Graze', (-12, -72, 0), 1.6, 3, (1.0, 0.93, 0.88))

# ------------------------------------------------------------------ cameras
SHOTS = {
    # name: centre (mm), frame height (mm), tilt (deg, camera below looking up), yaw (deg), f-stop
    'wide':   dict(c=(43.0, 61.0), fh=118.0, tilt=8, yaw=-4, fstop=11.0, label='01 · Lumbar spine, midsagittal'),
    'disc':   dict(c=(19.5, 38.5), fh=30.0, tilt=14, yaw=6, fstop=5.6, label='03 · Disc diffusion'),
    'marrow': dict(c=(27.0, 56.0), fh=50.0, tilt=10, yaw=-6, fstop=8.0, label='04 · Marrow drainage'),
    'muscle': dict(c=(81.0, 53.0), fh=56.0, tilt=10, yaw=8, fstop=8.0, label='05 · Muscle at rest'),
}
FOCAL = 100.0
cams = {}
for name, s in SHOTS.items():
    cd = bpy.data.cameras.new(name)
    cd.lens = FOCAL
    cd.sensor_fit = 'VERTICAL'
    cd.sensor_height = 36.0
    cd.sensor_width = 36.0 * RES_X / RES_Y
    cd.clip_start, cd.clip_end = 1.0, 5000.0
    D = s['fh'] * FOCAL / 36.0
    t, yw = math.radians(s['tilt']), math.radians(s['yaw'])
    dirv = Vector((math.sin(yw) * math.cos(t), -math.sin(t), math.cos(yw) * math.cos(t)))
    target = Vector((s['c'][0], s['c'][1], 0.0))
    ob = bpy.data.objects.new('cam_' + name, cd)
    ob.location = target + D * dirv
    # explicit basis: camera looks along -dirv, image-up stays as close to +y (cranial) as possible
    zc = dirv.normalized()
    xc = Vector((0.0, 1.0, 0.0)).cross(zc).normalized()
    yc = zc.cross(xc)
    ob.rotation_euler = Matrix((xc, yc, zc)).transposed().to_euler()
    cd.dof.use_dof = True
    cd.dof.focus_distance = D
    cd.dof.aperture_fstop = s['fstop']
    scn.collection.objects.link(ob)
    cams[name] = ob
scn.camera = cams['wide']
bpy.context.view_layer.update()


def homography(cam):
    """Fit pixel = H · (x, y, 1) for points on the cut plane z = 0 (DLT, least squares)."""
    pts, pix = [], []
    s = SHOTS[cam.name[4:]]
    cx, cy, fh = s['c'][0], s['c'][1], s['fh']
    for gx in np.linspace(cx - fh * 0.6, cx + fh * 0.6, 7):
        for gy in np.linspace(cy - fh * 0.6, cy + fh * 0.6, 7):
            p = world_to_camera_view(scn, cam, Vector((gx, gy, 0.0)))
            pts.append((gx, gy))
            pix.append((p.x * RES_X, (1 - p.y) * RES_Y))
    Arows = []
    for (x, y), (u, v) in zip(pts, pix):
        Arows.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u])
        Arows.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    _, _, Vt = np.linalg.svd(np.array(Arows))
    Hm = Vt[-1] / Vt[-1][-1]
    err = 0.0
    for (x, y), (u, v) in zip(pts, pix):
        w = Hm[6] * x + Hm[7] * y + 1
        err = max(err, math.hypot((Hm[0] * x + Hm[1] * y + Hm[2]) / w - u, (Hm[3] * x + Hm[4] * y + Hm[5]) / w - v))
    return [float(h) for h in Hm], err


meta = {'width': RES_X, 'height': RES_Y, 'units': 'mm (v1 SP coordinates)', 'shots': {}}
for name, cam in cams.items():
    Hm, err = homography(cam)
    meta['shots'][name] = dict(H=Hm, label=SHOTS[name]['label'], centre=SHOTS[name]['c'],
                               frame_height_mm=SHOTS[name]['fh'], fstop=SHOTS[name]['fstop'], max_fit_err_px=err)
    print(f'{name}: homography fit err {err:.4f}px')
os.makedirs(os.path.join(ROOT, 'renders'), exist_ok=True)
with open(os.path.join(ROOT, 'cameras.json'), 'w') as f:
    json.dump(meta, f, indent=1)
with open(os.path.join(ROOT, 'cameras.js'), 'w') as f:  # file:// friendly copy for the page
    f.write('window.CAMERAS = ' + json.dumps(meta) + ';\n')

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'data', 'spine.blend'))
print('saved scene')
