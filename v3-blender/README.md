# Living Spine v3 — Blender render + live physics overlay

v3 tests one hypothesis about the viral "living spine" demo: **is it a photoreal still with a JS overlay on top?**
We build the stills ourselves in Blender (Cycles), headless and fully procedural from bpy scripts. No BlenderMCP, no hand modelling, no image generators.
Then we run v1's solved physics live on top of them in the browser.

## Run it

```bash
cd ..            # the 2-spine folder, because the page loads v1's ../js/*.js physics modules
python3 -m http.server 8765
```

Open http://localhost:8765/v3-blender/index.html. Opening it from `file://` also works in most browsers.

The page cycles through 5 scenes, 10 s each. **←/→** or **1–5** jumps between scenes, and `?scene=3` holds a single scene.

## Pipeline

| Step | Script | What it does |
|---|---|---|
| 1 | `scripts/gen_maps.py` | Builds numpy tissue maps over the midsagittal plane at 20 px/mm. The geometry is v1's `geometry.js`, ported 1:1 to `spine_geom.py`, so render and physics share coordinates. Outputs a height map (mm), an albedo map, and a params map (roughness, SSS, wet coat, droplets). |
| 2 | `scripts/build_scene.py` | Builds the scene. The cut face is a plane with **true displacement** from the height map, using adaptive subdivision at a 1 px dicing rate. It adds 34 Bézier nerve roots (cauda equina) and a CSF water film. Optional 3-D gel lenses for the nucleus pulposus are off by default (`SPINE_GEL=1` turns them on; they rendered as grey blobs). Lighting is 4 suns plus a dark world. Each of the 4 cameras is a 100 mm macro lens with physical depth of field (1 BU = 1 mm). The script also writes `cameras.json` and `cameras.js` (committed, the page needs them): plane→pixel homographies, with a fit error below 0.001 px. |
| 3 | `scripts/render.py` | `blender -b data/spine.blend -P scripts/render.py -- <shot> [percent] [spp] [out]` |
| 4 | `index.html` + `composite.js` | Shows the renders with Ken Burns moves. The v1 physics (`../js/heart.js`, `csf.js`, `bone.js`, `disc.js`) runs unchanged; every particle is projected through the camera homography. |

Regenerate everything with:

```bash
blender -b --factory-startup -P scripts/gen_maps.py
blender -b --factory-startup -P scripts/build_scene.py
for s in wide disc marrow muscle; do blender -b data/spine.blend -P scripts/render.py -- $s; done
```

`data/` (maps, `spine.blend`), `renders/` and `recordings/` are git-ignored. They are large (the height EXR alone is 111 MB) and deterministic, so the scripts rebuild them.

### Files the page expects (not in git)

`index.html` loads exactly these four renders. Produce them with the loop above:

| Path | Scene(s) |
|---|---|
| `renders/wide.png` | 01 |
| `renders/marrow.png` | 02, 04 |
| `renders/disc.png` | 03 |
| `renders/muscle.png` | 05 |

All four are 1440×1800. The page also loads `cameras.js` (in git) and `../js/*.js` (v1, parent folder).

Every iteration also keeps numbered copies that match its git tag: `renders/v3.1_01_wide.png` … `renders/v3.1_04_muscle.png` and `recordings/v3.2_01_pushin.mp4`. Small JPEG previews, Playwright screenshots and side-by-sides with the reference are committed in `shots/`.

## Tissue construction (all procedural)

- **Trabecular bone.** Two warped Worley fields at 2.1 mm and 0.62 mm. Pores are thresholded on the normalised radial coordinate `F1/(F1+edge)`, which gives foam-like rounded cells with thin curved walls. Pores reach about 1.2 mm deep, with dark blood at the bottom. A third 0.33 mm network adds a deeper structure inside the pores. The cortical shell is about 0.6 mm and ivory. A capsule-shaped basivertebral channel holds venous blood.
- **Disc.** The annulus lamellae are `cos(2π r/0.105)` on the swirled elliptic radius around v1's nucleus ellipse. The cartilage endplates are 0.75 mm. The nucleus is a raised, low-roughness (glassy) dome in the relief, coloured blue-white with swirled ripples.
- **Soft tissue.** These are bands at v1's coordinates:
  - ALL and PLL, supraspinous ligament, ligamentum flavum (fibre striation)
  - Batson plexus blood
  - dura
  - epidural and subcutaneous fat (Worley lobules with septa)
  - paramedian multifidus/erector spinae (anisotropic fibre noise with fascial marbling)
  - dermis
  - aortic wall and lumen

  The tissue planes get crevices: grooves plus dark-red contact tint along label boundaries.
- **Wet look.** Principled coat on every tissue (roughness 0.035, IOR 1.38), with a coat normal from sparse droplet domes and a fine ripple.

## Render settings and times

All stills render on the **CPU** (Apple M4, 10 cores, 16 GB) in Cycles at 1440×1800, 96 spp with adaptive sampling (threshold 0.01), OpenImageDenoise and an 8-bounce cap. Displacement uses true adaptive subdivision at a 1 px dicing rate. The view transform is Standard with a Medium High Contrast look and −0.1 EV exposure.

| Shot | Camera | Field | f-stop | Render time |
|---|---|---|---|---|
| `renders/disc.png` | L4–L5 disc, tilt 14°, yaw 6° | 30 mm | f/5.6 | **8 min 43 s** (522 s) |
| `renders/marrow.png` | L4 body + canal, tilt 10° | 50 mm | f/8 | **10 min 13 s** (613 s) |
| `renders/muscle.png` | L4 spinous process, tilt 10° | 56 mm | f/8 | **9 min 00 s** (540 s) |
| `renders/wide.png` | L2–L5 overview, tilt 8° | 118 mm | f/11 | **17 min 31 s** (1051 s) |

Building the scene takes about 30 s: about 20 s for the maps and 10 s for the build. Quick look-dev renders at 33 % / 32 spp took 13–20 s each.

`recordings/v3.2_01_pushin.mp4` is a real 3-D camera push-in on the marrow shot (36 frames at 18 fps, 576×720, 16 spp, CPU; 21 min 08 s in total, about 35 s per frame) made by `scripts/anim.py`. It shows parallax and changing depth of field, which the page's Ken Burns moves on stills cannot.

**GPU (Metal) was abandoned.** On the first run Cycles has to compile its Metal kernels. After 35+ minutes the compile was still running and `MTLCompilerService` had grown to about 9 GB of RAM. On a 16 GB machine that also runs Docker, Chrome and other sessions, this pushed swap to 13 GB and stalled everything. On the CPU, without the compile, a full still takes 9–17 min.

`shots/v3.1_side_by_side_marrow.jpg` and `shots/v3.1_side_by_side_disc.jpg` put the reference frame (left) next to our render (right).

## What the overlay shows (all solved, from v1)

- **CSF tracers.** 760 tracers advected by the exact Womersley profile. They pulse each beat: caudal in systole, cranial in diastole.
- **Marrow blood parcels.** Darcy streamlines, coloured by SO₂, draining through the basivertebral vein into Batson's plexus.
- **Disc glucose tracers.** Monte-Carlo random walkers rendered as the glowing "sparkles". There is also a faint glucose field and a live readout of centre glucose, pO₂, pH and cells at risk. The disc warms up to the ~20 h steady state on load, then runs at 3000×.
- **HUD.** ECG, Windkessel arterial pressure, CSF velocity at L3–L4, and intraosseous pressure. It also shows a systole/diastole ring, the live Womersley profile across the canal, and a "model.js" panel listing the equations actually solved.

## Honest limits

- **It is a relief, not a volume.** The cut face is a displaced plane (≤ 1.7 mm of relief). Only the nerve roots, the CSF film and the nucleus gel are real 3-D objects. A camera can't orbit it.
- **Muscle scene.** It has no physics; v1 has no muscle model. Its 0.15 mm breathing drift is imposed and is labelled as such on the page.
- **Overlay alignment.** The overlay is exact on the z = 0 plane. Features displaced off-plane, up to ±1.7 mm at a 10–14° tilt, can shift by a few pixels.

## Iterations (git tags)

| Tag | What |
|---|---|
| `v3.1` | First Cycles stills (wide, disc, marrow, muscle; CPU, 9–17 min each) and the working composite page with live v1 physics. |
| `v3.2` | A true 3-D camera push-in on the marrow shot (`scripts/anim.py`, 36 frames, 21 min CPU). |
