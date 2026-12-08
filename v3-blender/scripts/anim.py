"""Short camera push-in (true 3-D move, parallax + changing depth of field) on the marrow shot.

    blender -b data/spine.blend -P scripts/anim.py -- [frames] [percent] [spp]

Frames go to renders/frames/ (git-ignored); encode with ffmpeg to recordings/v3.N_XX_pushin.mp4.
"""
import math
import os
import sys
import time

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
NF = int(argv[0]) if argv else 48
pct = int(argv[1]) if len(argv) > 1 else 50
spp = int(argv[2]) if len(argv) > 2 else 24
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
outdir = os.path.join(ROOT, 'renders', 'frames')
os.makedirs(outdir, exist_ok=True)

scn = bpy.context.scene
scn.cycles.device = 'CPU'
scn.render.resolution_percentage = pct
scn.cycles.samples = spp
cam = bpy.data.objects['cam_marrow']
scn.camera = cam
ease = lambda t: t * t * (3 - 2 * t)
# start wide on L4 + canal, end close on the basivertebral foramen; tilt eases from 16 to 8 degrees
c0, c1 = Vector((27.0, 58.0, 0.0)), Vector((30.0, 56.0, 0.0))
fh0, fh1 = 56.0, 30.0
t0 = time.time()
for f in range(NF):
    t = ease(f / max(1, NF - 1))
    target = c0.lerp(c1, t)
    fh = fh0 + (fh1 - fh0) * t
    D = fh * cam.data.lens / 36.0
    tilt, yaw = math.radians(16 - 8 * t), math.radians(-10 + 8 * t)
    zc = Vector((math.sin(yaw) * math.cos(tilt), -math.sin(tilt), math.cos(yaw) * math.cos(tilt))).normalized()
    xc = Vector((0.0, 1.0, 0.0)).cross(zc).normalized()
    yc = zc.cross(xc)
    cam.location = target + D * zc
    cam.rotation_euler = Matrix((xc, yc, zc)).transposed().to_euler()
    cam.data.dof.focus_distance = D
    cam.data.dof.aperture_fstop = 5.6
    scn.render.filepath = os.path.join(outdir, f'f{f:03d}.png')
    bpy.ops.render.render(write_still=True)
    print(f'FRAME {f + 1}/{NF} {time.time() - t0:.0f}s', flush=True)
print(f'ANIM {NF} frames {scn.render.resolution_x * pct // 100}x{scn.render.resolution_y * pct // 100} {spp}spp {time.time() - t0:.1f}s')
