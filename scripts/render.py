"""Render one shot of data/spine.blend.

    blender -b data/spine.blend -P scripts/render.py -- <shot> [percent] [samples] [out]

shot: wide | disc | marrow | muscle.  Prints wall-clock render time.
"""
import os
import sys
import time

import bpy

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
shot = argv[0] if argv else 'wide'
pct = int(argv[1]) if len(argv) > 1 else 100
spp = int(argv[2]) if len(argv) > 2 else 256
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
out = argv[3] if len(argv) > 3 else os.path.join(ROOT, 'renders', f'{shot}.png')

scn = bpy.context.scene
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.refresh_devices()
for d in prefs.devices:
    d.use = d.type == 'METAL'
scn.cycles.device = 'CPU' if os.environ.get('SPINE_CPU') else 'GPU'
scn.camera = bpy.data.objects['cam_' + shot]
scn.render.resolution_percentage = pct
scn.cycles.samples = spp
scn.render.filepath = out
t0 = time.time()
bpy.ops.render.render(write_still=True)
dt = time.time() - t0
print(f'RENDER {shot} {scn.render.resolution_x * pct // 100}x{scn.render.resolution_y * pct // 100} '
      f'{spp}spp {dt:.1f}s -> {out}')
