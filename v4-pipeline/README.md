# SPINE//LIVE v4: kiosa's pipeline with physics we actually compute

This is a reproduction of kiosa's prompt pack B (steps 1–5; the pack itself is not included in this repo): a photoreal plate from an image model, an HTML medical-monitor UI, frame-by-frame Playwright rendering and ffmpeg encoding into a 30 s, 1080×1350, 30 fps loop with push-ins on every process.

The difference from kiosa's version is that every moving mark comes from a solved model. The models are our v1 physics (Windkessel, Womersley, Darcy, reaction–diffusion), positioned on the plate through a landmark calibration. Only the still plate is generated.

| Step in prompt B | Here |
|---|---|
| 1. Physiology first | [`MOTION_SPEC.md`](MOTION_SPEC.md): every speed and rhythm, taken from the models (`tools/spec-numbers.mjs`) |
| 2. Flow = physics | `monitor/js/phys/`: v1 modules, plus `csf4.js` (Womersley through a canal of varying width, Q = v·A) and `muscle.js` (parameterised) |
| 3. Story + camera | `monitor/js/app/story.js`: wide → 5 push-ins with pull-backs → wide |
| 4. Monitor UI | `monitor/index.html` + `js/app/hud.js`, with a deterministic `renderAt(t)` |
| 5. Render + QA | `tools/render.mjs` → `tools/encode.sh` → `tools/qa.mjs` (loop seam) + `tools/flow.mjs` (optical flow on clips) |

## Requirements

- Node (tested on 25). Playwright is **not** installed in the project. `tools/lib.mjs` finds the global `@playwright/cli` or `@playwright/mcp` copy and the Chromium in `~/Library/Caches/ms-playwright`. Override with `PW_CORE=/path/to/playwright-core/index.mjs` and `PW_CHROME=/path/to/chrome`.
- ffmpeg and ffprobe.
- No Python, OpenCV or Real-ESRGAN. Optical flow is a small Lucas–Kanade in JS. Push-ins draw from the full-resolution plate, so a 4K plate needs no upscaling.

## Re-render

```bash
cd v4-prompt-pack
node tools/make-placeholder.mjs                       # only for the layout placeholder
node tools/render.mjs --plate placeholder --stills 0.5,4.5,10,15.5,20.5,26 --out renders/shots/v4.1   # screenshots first
node tools/render.mjs --plate placeholder --frames    # 900 PNGs into frames/ (~2 min)
# final video: --plate plate_01, tag v4.2 (see MOTION_SPEC §9 for its numbers)
node tools/qa.mjs --out renders/qa/v4.1               # loop seam: last vs first frame
tools/encode.sh v4.1                                  # renders/v4.1_spine-live.mp4 (refuses to overwrite)
```

For a real plate, swap `placeholder` for the calibration name, for example `plate_01`.

Preview in a browser: `python3 -m http.server 8765` in this folder, then open `http://localhost:8765/monitor/index.html?plate=placeholder&play=1`. Add `&t=12` to jump to a moment.

## A new plate (when Alex's images land in `assets/plates/`)

1. Pick the variant. Check orientation first (anterior on the **left**, head up). Then check proportions: the body should be about 34 mm deep × 26–27 mm tall, the disc 9–11 mm, and the herniation at L4–L5.
2. Create `calibration/plate_XX.json` with `plate: {name, file, width, height}`. Then click the landmarks in `tools/calibrate.html?plate=plate_XX`:
   - **anchors**: the 4 endplate corners of L3, L4 and L5 plus the posterior wall at the basivertebral level. The L4 height = 27 mm sets px/mm, and the plate's own body and disc heights then replace the model defaults (`levelFromPlate`). After that the thin-plate spline mm ↔ px is fitted. Skip the spinous-process tips (`*.sp`) when the generated posterior elements are out of proportion; anchoring them distorts the scale across the canal.
   - **canal pairs**: anterior and posterior wall of the CSF space at the same height, every ~6 mm, and every ~1.5 mm across the herniation. They give the canal profile, the stenosis and every canal number on screen.
   - **muscle**: the outline of the erector spinae and two points along a fibre. **points**: the ligamentum flavum and the fat.
   - Without a mouse: `node tools/grid.mjs --plate plate_XX --crop x,y,w` renders a crop with a pixel grid and the mapped model outlines, so the fit can be checked by eye.
3. Render as above with `--plate plate_XX` and tag the next version.
4. Clips: `node tools/prep-clip.mjs --plate plate_XX` runs `tools/flow.mjs` on every take in `assets/clips/`:
   - registers it to the plate (scale + shift, brightness-normalised);
   - measures motion in the bone, disc, herniation, CSF and muscle ROIs;
   - returns ACCEPT with the cleanest 2–4 s window, or REJECT.

   It then keeps the best accepted take and cuts a loop of 30/n s with a 0.5 s cross-fade. The colour is matched to the plate, the frames go to `assets/clips/<take>_loop/`, and the result is described in `calibration/plate_XX.clip.json`. The monitor picks that file up automatically (`--noclip` / `?clip=0` to ignore it). The clip shows on the wide shot and pull-backs; on push-ins it hands over to the sharper still plate.

## Layout of the frame (1080×1350)

The top strip shows ECG, CSF flow, CSF velocity (reference vs stenosis), the cardiac-cycle ring and Windkessel ABP. The plate viewport has PACS corners (S/I/A/P, zoom, px/mm, FOV, mm scale bar), a level ruler on the left rail and scene progress on the right rail. Leader-line labels appear only when their anchor is in frame. The bottom strip shows respiration (display only), the canal Ø profile measured on the plate, marrow drainage and the disc centre values. The bottom panel holds one caption per process, the live code panel (real source lines from `phys/*.js`, marked `// @code`, with the line numbers from the file and the current line lit), the minimap and `@AlexTarashkevi1`.

## Determinism and the loop

`renderAt(t)` is a pure function of t. The heart runs exactly 36 beats in 30 s. Each particle system has its own seeded RNG and fixed 1/30 s steps from t = −3 s. A second identical simulation runs 30 s behind and is cross-faded in over the last second, so frame 899 flows into frame 0. Strip sweep windows and the code-line cycle divide 30 s. `tools/qa.mjs` compares the seam with a normal frame step.

## Honest limits

- The overlays follow our idealised 2-D geometry, warped onto the plate by 18 landmarks. Where the generated anatomy is not anatomically consistent (a body of the wrong shape, a canal that wanders), the warp follows the clicks, not the truth.
- CSF section ∝ AP width (roots displaced, not crowded). Respiration is shown but not coupled. Muscle perfusion is parameterised, not solved.
- Kiosa's frames are never used in a render, and they are not part of this repo.
