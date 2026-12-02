# MOTION_SPEC: what moves, where, how fast, in which rhythm

Step 1 of kiosa's prompt B ("Physiology first"). Every number below comes from our own models (`monitor/js/phys/`, ported from v1). They are printed by `node tools/spec-numbers.mjs <plate>`. Sections 1–7 give the values for the layout placeholder. Some numbers are measured on the plate: canal widths, disc and body heights, and everything derived from them. **The values for Alex's plate (`plate_01`, the one in the final video) are in §9.**

**Rule for the video.** Bone, discs and the herniation never move. The plate is a still photograph. Every moving mark is a tracer drawn from a computed field, positioned through the landmark calibration.

## 0. Clock and scale

| Item | Value | Source |
|---|---|---|
| Heart rate | 72 bpm, T = 0.833 s (1.2 Hz) | `heart.js` |
| Loop | 30.000 s = exactly **36 beats**, 900 frames @ 30 fps | the beat loops, so the loop is seamless |
| Respiration | 14 /min = **7 breaths per loop** (period 4.29 s) | shown on the RESP strip only; not coupled into the models |
| Disc clock | its own time-lapse, ×6 500 (0 → 8 h in 4.4 s), labelled on screen | `disc.js`, precomputed |
| mm scale | **L4 body = 27 mm tall** sets px/mm. From that, the plate's own body heights, disc heights and body depth replace the v1 defaults (26 / 8.5–9 / 34 mm). Then a thin-plate spline through the clicked anchors maps mm ↔ px | `calib.js` `levelFromPlate`, `calibration/<plate>.json` |
| Calibration check (placeholder) | 0.20 px RMS at the anchors; round trip mm→px→mm < 0.001 mm; 19.1 px/mm on the plate | `calib.js` |

## 1. Heart → arterial pressure (drives everything)

| What | Where | Value |
|---|---|---|
| Ejection | half-sine, 70 mL in 300 ms | Windkessel input |
| Lumbar arterial pressure | 3-element Windkessel (Zc 0.035, C 1.35 mL/mmHg) | **117/77 mmHg**, mean 96 (lumbar, after the 70 ms transit), CO 5.0 L/min |
| ECG | synthetic, Bazett QT | timing reference on the ECG strip |

Rhythm: everything below follows this beat with a delay. The CSF lags 90 ms (Monro–Kellie), the marrow follows low-passed pressure (τ 120 ms), and muscle capillaries pulse ±15 %.

## 2. CSF in the thecal sac: oscillation, flat core, phase-contrast colours

| Item | Value | Note |
|---|---|---|
| Frequency | 1.2 Hz (one cycle per beat) | |
| Caudal phase | **335 ms**, peak **12.0 mm/s** | prompt pack: "down 0.29 s" |
| Cranial phase | **498 ms**, peak **6.3 mm/s** | prompt pack: "back 0.54 s" |
| Stroke volume | **0.27 mL** per beat | over 120 mm² effective sac section |
| Core tracer travel per beat | **2.3 mm** at L3–L4, **4.6 mm** in the stenosis | ≈ 60 px / 120 px peak-to-peak at the 01/02 zoom (26 px/mm) |
| Profile | exact Womersley solution between parallel walls, 12 harmonics | flat core (plug), 0.43 mm Stokes layer at the wall |
| Womersley α | **25.5** at L3–L4 (Ø 15.7 mm) → **13.1** in the stenosis | the flat core thins where the canal narrows |
| Annular effect | the wall layer turns caudal→cranial **76 ms before the core** | seen as the profile's edges flipping first |
| Pulse wave | travels caudally at 4.5 m/s | lower levels lag by a few ms |
| Colour | **cranial = warm orange, caudal = cold blue**, brightness ∝ speed | phase-contrast MRI style |

Tracers ride streamlines (ξ = constant across the canal), so they converge into the stenosis and spread out after it. Volume is conserved: tracer density per unit area stays uniform.

## 3. Stenosis at the L4–L5 herniation: continuity

`Q = v·A`. The volume flow through every level is the same; only the pulse-wave delay differs. We take the CSF cross-section A proportional to the AP width d (transverse width and root fraction held constant). Then:

| | Ø (AP, measured on the plate) | peak centre velocity |
|---|---|---|
| L3–L4 reference | **15.7 mm** | **12.2 mm/s** |
| L4–L5 herniation | **8.0 mm** (−49 %) | **24.4 mm/s** (×2.0) |

The canal profile d(y) is not invented. It is read from the canal wall pairs clicked on the plate (28 pairs on the placeholder, denser at the herniation), inverse-mapped to mm. The CANAL Ø strip prints the same curve.

*Assumption, stated on screen ("measured on plate", "Q = v·A").* If the roots were crowded instead of displaced, the CSF section would shrink faster than d, and the jet would be faster than ×2. We chose the conservative case.

## 4. Marrow blood draining to the basivertebral vein

| Item | Value | Source |
|---|---|---|
| Model | Darcy flow in porous marrow, `∇·v = q`, `v = −K∇p`, SOR solve, one outlet (basivertebral foramen, p = 0) | `bone.js` |
| Transit time | **19.9 s** (target 20 s, so mass and age are conserved) | |
| Speeds | median **1.3 mm/s**, 99th percentile 4.4 mm/s, foramen **8.4 mm/s** × beat factor (6.9–9.6 mm/s) | spec: "~1–9 mm/s converging on the BV vein" |
| Vein speed | continuity: Q (42 mm²/s per mm depth) / foramen opening (4.4 mm) | v1 hard-coded 9 mm/s; v4 computes it |
| Colour | SO₂ falls with blood age: 97 % arterial → 72 % at the outlet | parcels darken as they converge |
| Pulsatility | flow × (low-passed arterial pressure / mean), 0.72–1.15 | |
| After the foramen | into the anterior internal venous plexus (Batson), then out of the midline plane | |

## 5. Nutrients diffusing into the L3–L4 disc (labelled time-lapse)

| Item | Value |
|---|---|
| Model | coupled reaction–diffusion of O₂, glucose and lactate, 0.3 mm grid, 4 s steps; Bibby 2005 metabolism |
| Supply | endplate capillaries (pO₂ 5.1 kPa, glucose 4 mM) and the outer annulus vessels (5.8 kPa, 5 mM) |
| Start | empty disc (a thought experiment, said in the caption) |
| Time-lapse | 0 → 8 h over the 4.4 s hold, **×6 500**, clock on screen |
| 2 mM glucose front from each endplate | 0.7 mm at 0.5 h, 1.0 at 1 h, 1.3 at 2 h, 1.9 at 4 h; fit before the fronts interact **front ∝ t^0.46 ≈ √t** |
| Fronts meet at the centre | 8.8 h; centre glucose within 5 % of steady state at 15.5 h |
| Steady state (24 h) | centre pO₂ 2.0 kPa, glucose 2.6 mM, lactate 2.8 mM, pH 6.97, 0 % cells at risk |
| Glucose tracers | Monte-Carlo walkers with the local diffusivity, consumed with the local uptake probability |

## 6. Erector spinae at rest (parameterised, not solved)

| Item | Value |
|---|---|
| Perfusion | 3 mL/min/100 g (resting paraspinal muscle, literature 2–5) |
| Red-cell speed | v = Q·L / (f_open · capillary lumen fraction) = **0.22 mm/s** along the fibre axis, ±15 % with the beat |
| On screen | about 3 px/s at the 05 zoom (14 px/mm). Deliberately slow: that is rest |

This is the only process without a solved field. The caption says so ("parameterised, not solved").

## 7. What may NOT move (checked on generated clips)

Bone (cortex and trabeculae), endplates, the annulus, the herniation, spinous processes and the dura. If a generated clip is used under the overlays, the optical-flow check (`tools/flow.mjs`, pyramid-free Lucas–Kanade with patch-mean removal, measured over 3-frame gaps) runs in three steps:

1. It registers the clip to the plate.
2. It measures the median motion inside the bone, disc, herniation, CSF and muscle ROIs, all taken from the calibration.
3. It keeps the longest 2–4 s window in which **bone, disc and herniation stay below 0.6 mm/s** and **bone drifts less than 0.25 mm** from the window's first frame.

The CSF and muscle ROIs are reported but not judged: there, motion is allowed.

Tested on synthetic clips made from the placeholder:

| Clip | Bone (median) | Result |
|---|---|---|
| Still + grain + flicker | 0.10 mm/s, drift 0.018 mm (the noise floor) | ACCEPT |
| ±0.01 rad wobble at 0.7 Hz | 1.1 mm/s | REJECT |

## 8. Story and camera (30 s)

| t (s) | Shot | Zoom vs wide | Screen scale |
|---|---|---|---|
| 0.0–1.6 | wide, whole section (= last frame) | ×1 | ~5 px/mm |
| 1.6 / 2.35–6.15 / 7.0 | push → **01 CSF pulse** (canal at L3–L4) → pull back | ×5.0 | 26 px/mm |
| 7.0 / 7.75–11.55 / 12.4 | push → **02 stenosis jet** (L4–L5) → pull back | ×5.1 | 26 px/mm |
| 12.4 / 13.15–16.95 / 17.8 | push → **03 disc diffusion** (L3–L4) → pull back | ×4.3 | 22 px/mm |
| 17.8 / 18.55–22.35 / 23.2 | push → **04 marrow drainage** (L4) → pull back | ×3.7 | 19 px/mm |
| 23.2 / 23.95–27.75 / 28.6 | push → **05 muscle** → pull to wide | ×2.7 | 14 px/mm |
| 28.6–30.0 | wide | ×1 | |

Push 0.75 s (ease in-out, dolly-style zoom path), hold 3.8 s with a slow 7 % creep, pull 0.85 s to a mid shot at 1.35× wide. In the last second the particle layers cross-fade into an identical simulation running 30 s behind, so frame 899 flows into frame 0. Strip sweep windows (2.5 s, 7.5 s) divide 30 s, so the traces also loop.

## 9. Alex's plate: `plate_01` (the final video)

`plate_01` was picked from 5 variants (2048×2560 each):
- all five have anterior on the left;
- `plate_01` has the most anatomical posterior elements: horizontal spinous processes, where 02/04/05 have S-shaped laminae;
- its L4–L5 herniation is clear;
- its bodies are 1.33 deep/tall (real 1.31).

The landmarks were read off pixel-grid crops (`tools/grid.mjs`). They are 15 body anchors (corners plus the basivertebral level), 20 canal wall pairs, the muscle outline and fibre, and label points.

The spinous-process tips were **not** used as anchors. The generated posterior elements are ~40 % shorter than the model's, and anchoring them would compress the mm scale right across the canal. Labels for those structures use the measured points instead.

| Item | plate_01 |
|---|---|
| Scale | L4 = 656 px tall → **24.3 px/mm**; bodies 26.2 / 27.0 / 27.7 mm, depth 34.5 mm |
| Discs (measured) | L3–L4 **6.1 mm**, L4–L5 7.3 mm (thinner than textbook 9–11 mm; the plate drew them so) |
| Fit | 0.64 px RMS at the anchors, round trip < 0.04 mm |
| CSF space (measured) | **8.3 mm** at L3–L4 → **1.5 mm** at the L4–L5 herniation (**−82 %**, severe; the spec asked for ~50 %, the model drew more) |
| Jet by continuity | mean ×5.6; peak centre-line **95 mm/s** vs 12.5 mm/s at the reference |
| Womersley α | 13.5 → **2.4** in the stenosis: the flat core becomes a parabola there |
| Core tracer travel per beat | 2.3 mm at L3–L4, **18 mm** through the stenosis |
| Wall-layer lead (annular effect) | 115 ms at L3–L4 |
| Marrow | transit 19.9 s, median 1.3 mm/s, foramen 8.6–9.1 mm/s × beat factor |
| Disc L3–L4 (6 mm) | front ∝ t^0.52 up to 2.7 h; fronts meet at **3.8 h**; steady centre pO₂ 2.8 kPa, glucose 3.1 mM, pH 7.03 |
| Muscle | 0.22 mm/s (parameterised) |
| Zoom per push-in | ×2.7 / ×2.7 / ×2.3 / ×2.0 / ×2.5 vs wide (the plate is 2K, so push-ins are up to 1.07× upscale: still sharp) |

On this plate, most of the dural sac lies directly on the back of the vertebral body, so there is almost no epidural gap. Marrow parcels leaving the foramen therefore run in the measured gap between the body and the dura.

The **narrow sac** (8.3 mm against ~12–15 mm in a real adult) is what the generator drew. The canal numbers on screen are measured, not corrected.
