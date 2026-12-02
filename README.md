# Living Spine

A midsagittal section of the lumbar spine (L2–S1), animated by one heartbeat and three physics models that are actually solved, not keyframed.

## Run it

Double-click `index.html`. It needs no build, server or internet.
If a browser blocks local files, run `python3 -m http.server 8765` in this folder and open http://localhost:8765.

Controls: **Space** pauses, **S** toggles slow motion, **L** toggles labels. Click a disc to inspect it, and hover anywhere to see local values.

## What is simulated

### 1. Heart → arterial pressure (`js/heart.js`)
- **Pressure.** A three-element Windkessel (Zc = 0.035, C = 1.35 mL/mmHg, R chosen so MAP = 93 mmHg) is fed by a half-sine ejection of 70 mL and integrated to periodic steady state. At rest it gives 117/77 mmHg and 5.0 L/min.
- **Heart rate.** Changing the heart rate re-solves the beat. Ejection time shortens with rate.
- **ECG.** The ECG is synthetic and timed in seconds, with a Bazett-scaled QT.

### 2. CSF pulsing with every heartbeat (`js/csf.js`)
- **Driving flow.** Under the Monro–Kellie doctrine, systolic arterial inflow to the skull outruns venous outflow. The excess volume pushes CSF caudally down the spinal subarachnoid space.
- **Waveform.** The flow waveform is a high-pass of arterial pressure. It is delayed about 90 ms to reach L3–L4 and scaled to a 12 mm/s caudal peak, which matches lumbar phase-contrast MRI. The resulting stroke volume is about 0.27 mL.
- **Velocity profile.** It is the exact Womersley solution for oscillatory flow between two parallel walls (the dura, 15.9 mm apart), summed over 12 harmonics:
  `u(y,t) = Re Σ cₙ · [1 − cosh(kₙy)/cosh(kₙh)] / [1 − tanh(kₙh)/(kₙh)] · e^{inωt}`, where `kₙ = (1+i)√(nω/2ν)` and ν = 0.71 mm²/s.
- **Result.** α ≈ 26 and the Stokes layer is about 0.43 mm. The core moves as a plug, and the fluid at the wall reverses first (Richardson's annular effect).
- **Travel.** The pressure wave travels caudally at 4.5 m/s.

### 3. Blood draining out of the bone (`js/bone.js`)
- **Flow model.** Each vertebral body's marrow is treated as a porous medium with Darcy flow: `∇·v = q`, `v = −K∇p`. The pressure is solved by SOR.
- **Inflow.** Arterial inflow (q) enters through the anterior cortex (equatorial and metaphyseal branches) and near the posterior endplates.
- **Outflow.** The only outlet is the basivertebral foramen (p = 0). From there blood drains into the anterior internal vertebral venous plexus (Batson's plexus), which is valveless.
- **Blood age and SO₂.** A steady blood-age field `v·∇a = 1 − q·a` is solved on the same conservative face fluxes. SO₂ falls linearly with age from 97% arterial to 72% at the outlet (flux-weighted).
- **Check.** The mean transit time is set to 20 s (30 mL/min/100 mL at 10% vascular volume). The solver returns 19.9 s, so mass and age are conserved.
- **Pulsatility.** Flow follows low-passed arterial pressure beat by beat.
- **Particles.** Particles are blood parcels advected by RK2. Their streaks show where each parcel will travel in the next 2.5 s.

### 4. Nutrients diffusing into the disc (`js/disc.js`)
- **Equations.** Coupled reaction–diffusion of O₂, glucose and lactate across the nucleus, annulus and cartilage endplates (0.3 mm grid, explicit, 4 s steps).
- **Sources.** Supply comes from subchondral capillaries behind the central endplate (pO₂ 5.1 kPa, glucose 4 mM) and from vessels around the outer annulus (5.8 kPa, 5 mM). The annulus insertion into the bony ring is no-flux.
- **Diffusivities (nucleus, 37 °C).** O₂ 3.0×10⁻⁹, glucose 0.92×10⁻⁹, lactate 1.27×10⁻⁹ m²/s. The annulus uses 72% of these values and the endplate 50%, multiplied by the permeability slider.
- **Cell densities.** Nucleus 4, annulus 9 and endplate 15 ×10⁶ cells/mL.
- **Metabolism (Bibby et al. 2005).**
  - O₂ uptake = 7.28(pH−4.95)·pO₂ / (1.46 + 4.03(pH−4.95) + pO₂)
  - Lactate output = exp(−2.47 + 0.93 pH + 0.16 pO₂ − 0.0058 pO₂²), in nmol/10⁶ cells/h
  - Glucose uptake = ½ × lactate output
  - pH = 7.25 − 0.1 × [lactate]
- **Cell survival.** Cells are counted "at risk" where glucose < 0.5 mM or pH < 6.7.
- **Glucose tracers.** The dots are Monte-Carlo random walkers with the local diffusivity. They are consumed with the local per-molecule uptake probability.
- **Time-lapse.** Diffusion over a few millimetres takes hours (L²/D ≈ 8 h for glucose), so the disc runs on its own clock, 3000× by default. The heart, CSF and marrow run in real time.

**Results.** In a healthy disc, a steady state is reached after about 20 h. The L4–L5 centre then sits at pO₂ 1.9 kPa, glucose 2.6 mM, lactate 2.9 mM and pH 6.96, and no cells are at risk. With endplate permeability at 10% (calcified endplate), the centre falls to 0.6 mM glucose and pH 6.66, and about 28% of cells are at risk. This matches the published mechanism linking endplate calcification to disc degeneration.

## Honest simplifications
- This is a 2-D slice. Lateral structures such as pedicles, facets and segmental arteries lie outside the midline and appear only schematically.
- The CSF channel is planar and treated as free of nerve roots. The real lumbar sac is an annulus crowded with roots, which lowers its effective α.
- The intraosseous and CSF pressure waveforms are scaled low-passes of arterial pressure, not separate solved compartments.
- Wall motion of the aorta (~6% strain) is shown. Dural wall motion (~0.1 mm) is too small to see and is left still.

## Sources
- Bibby SRS, Jones DA, Ripley RM, Urban JPG. Metabolism of the intervertebral disc. *Spine* 2005;30:487–496.
- Bibby SRS, Urban JPG. Effect of nutrient deprivation on disc cell viability. *Eur Spine J* 2004;13:695–701.
- Soukane DM, Shirazi-Adl A, Urban JPG. Computation of coupled diffusion of oxygen, glucose and lactic acid in an intervertebral disc. *J Biomech* 2007;40:2645–2654.
- Womersley JR. Method for the calculation of velocity, rate of flow and viscous drag in arteries when the pressure gradient is known. *J Physiol* 1955;127:553–563.
- Batson OV. The function of the vertebral veins and their role in the spread of metastases. *Ann Surg* 1940;112:138–149.
- Westerhof N, Lankhaar JW, Westerhof BE. The arterial Windkessel. *Med Biol Eng Comput* 2009;47:131–141.

Files: `index.html`, `style.css`, `js/` (util, geometry, heart, csf, bone, disc, render, ui, main). It is about 1,500 lines of plain JavaScript with no dependencies.
