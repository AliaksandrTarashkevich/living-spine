# Living Spine — v2, real-time Three.js

The same four solved models as v1 (Windkessel heart, Womersley CSF, Darcy marrow drainage, disc reaction–diffusion after Bibby 2005), now driving a real-time 3-D macro specimen. It shows a midsagittal cut through L2–S1, with procedural wet bone, a glassy disc, an open thecal sac with cauda-equina roots, muscle and fat. A lab-monitor HUD and five numbered scenes with slow camera moves sit on top.

## Run it

ES modules need `http://`, so `file://` won't work. Pick one:

- **Double-click `start.command`** in Finder. It starts a local server and opens the browser. On first run macOS may ask you to allow it: right-click the file, choose Open, then confirm.
- Or run it in a terminal:

```bash
python3 serve.py
```

This opens http://localhost:8771. It needs only Python 3, which ships with macOS. Everything else, including Three.js r170, is vendored in `vendor/`, so it runs offline.

Loading takes about 4 s: the solvers run, then the bone shader compiles.

## Controls

| key | action |
|---|---|
| 1–5, ←/→ | jump to a scene |
| A | toggle autoplay (scenes cycle by default) |
| Space | pause physics |
| S | slow motion ×0.25 |
| G | overlay the **solved glucose field** on the discs (heat map) |
| H | hide the HUD (clean plate for compositing) |
| mouse | small parallax, so the depth of the pores and the sac shows |

URL hooks for repeatable captures: `?scene=3&t=12&hold` (fixed scene and time), `&nohud`, `&heat`, `&nodof`, `&exp=0.45`, `&bloom=0.3`, `&warm=40000` (pre-run the discs for 40 000 s).

## Scenes

| # | scene | what is real |
|---|---|---|
| 01 | Lumbar spine · sagittal | Overview. All four models are running. |
| 02 | CSF pulse | The roots and CSF tracers move with the exact Womersley profile (α ≈ 26) and the 4.5 m/s pulse-wave delay. The bottom-right panel plots the live velocity profile across the canal. |
| 03 | Disc diffusion ×3000 | The discs are reset when you enter the scene. Glucose tracers are the v1 Monte-Carlo walkers: they enter from the endplates and are consumed by Bibby kinetics. The readout shows the solved centre glucose, pO₂, pH and the fraction of cells at risk. |
| 04 | Marrow drainage | Blood parcels are advected by RK2 on the solved Darcy velocity field, leave through the basivertebral vein and run along Batson's plexus. Marrow colour in the pores comes from the solved SO₂ field (97 % → 72 %). |
| 05 | Muscle at rest | **Not simulated.** v1 has no muscle model, so this scene is anatomy only. The colour pulses with arterial pressure, and the HUD says so. |

## How it is built

- **`js/sim/`**: the v1 solvers, copied unchanged (`util`, `geometry`, `heart`, `csf`, `bone`, `disc`), loaded as classic scripts.
- **`js/tissuemap.js`**: rasterises the v1 geometry into signed-distance fields (exact EDT) for bone, disc, nucleus and vertebral body. Every cut-face shader samples them, so what you see is the geometry the solvers run on. It also packs the solved SO₂ field and the live disc nutrient fields into textures.
- **`js/materials.js`**: procedural GLSL.
  - **Bone**: two warped Worley pore sets merged into a connected trabecular network. The height field is raymarched with parallax occlusion, so the pores have real depth as the camera moves. A dense cortical shell and subchondral plate sit at the edges, with capillary tufts next to the endplates, a basivertebral vein channel, and wet two-lobe specular plus a fake softbox reflection.
  - **Disc**: a displaced dome with elliptical lamellae ripples, a cartilage endplate band, internal scattering glow, and an optional glucose heat map.
  - **Soft tissue**: fat lobules, ALL/PLL, Batson's plexus, epidural fat, ligamentum flavum, interspinous and supraspinous ligaments, marbled erector spinae and subcutaneous fat, all placed by position along the AP axis.
- **`js/anatomy.js`**: the geometry.
  - The soft-tissue sheet is tessellated and sags into gutters next to bone, which exposes the extruded cortical walls.
  - The thecal sac is an open 3-D trench, 16 mm deep, with dural walls and 34 instanced nerve roots that ride the CSF velocity.
  - Batson's plexus is a tube.
- **`js/particles.js`**: three point layers read straight from the solvers every frame: blood parcels with trails, glucose sparkles and rings, and CSF tracers.
- **Post-processing**: depth of field (BokehPass), Unreal bloom, then a lens pass (vignette, edge chromatic aberration, grain) and ACES tone mapping.
- **`js/hud.js`**: the HUD.
  - The ECG, lumbar arterial pressure, CSF flow and intraosseous pressure traces are read from the beat tables, not drawn as fake sine waves.
  - It also shows the phase ring, CSF and level rails, projected callouts, the solved Womersley profile, and a `model.js` panel with verbatim lines from the running solver.

About 1,600 lines of new code, plus the unchanged v1 solvers.

## Honest limits

- **It is a cut face, not a volume.** Depth comes from parallax-occlusion pores, a displaced disc dome, extruded walls and the open sac trench. There is no volumetric bone or real subsurface scattering, so oblique camera angles break the illusion. The scene moves therefore stay mostly frontal.
- **Physics** is exactly v1's (see `../README.md`). It is a 2-D midsagittal model, the CSF channel is planar, and muscle is not modelled.
- **Look.** It reads as a high-end stylised CG render, not as a photograph. Compared with the reference, the bone is cleaner and more regular, its colours are more saturated, and it lacks the irregular wet translucency and dirt of real tissue.

Screenshots for the side-by-side are in `shots/`, named per git tag (`v2.1_NN_scene.png`, 1000×1100 viewport, Playwright). `v2.1_side_by_side_*.jpg` puts reference frames next to ours.

## Iterations (git tags in this repo)
- `v2.1`: first working version. It has procedural POM bone, a glassy disc, the sac trench with roots, the full HUD and 5 scenes, all driven by the v1 solvers.

Large renders and recordings live in the ignored `renders/` and `recordings/` folders, named after the tag, e.g. `recordings/v2.1_01.mp4`.
