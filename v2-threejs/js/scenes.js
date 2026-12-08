// Numbered scenes: each is a slow camera move (eased between two poses), a set of callouts
// anchored to anatomy in world space (mm), a caption, and the source excerpt that is running.
export const SCENES = [
  {
    id: '01', title: 'LUMBAR SPINE · SAGITTAL', dur: 14,
    from: { pos: [64, 58, 360], tgt: [44, 52, 0], fov: 32 },
    to: { pos: [52, 50, 300], tgt: [42, 54, 0], fov: 32 },
    focus: 0, aperture: 0.0,
    text: 'Midsagittal cut, L2 to S1. One heartbeat drives four solved models: Windkessel pressure, Womersley CSF, Darcy marrow flow, disc reaction-diffusion.',
    labels: [
      { t: 'L3 VERTEBRAL BODY', p: [17, 90.5, 0], o: [-1, 0.4] },
      { t: 'L4–L5 DISC', p: [12, 38.5, 1], o: [-1, -0.3] },
      { t: 'THECAL SAC · CSF', p: [46.5, 100, -3], o: [1, 0.6] },
      { t: 'SPINOUS PROCESS L3', p: [84, 87, 0], o: [1, 0.4] },
      { t: 'ERECTOR SPINAE', p: [110, 60, 0], o: [1, -0.4] },
    ],
    code: 'main',
  },
  {
    id: '02', title: 'CSF PULSE', dur: 16,
    from: { pos: [92, 62, 62], tgt: [47, 70, -6], fov: 30 },
    to: { pos: [80, 78, 52], tgt: [46.5, 74, -6], fov: 30 },
    focus: 1, aperture: 0.6,
    text: 'Systole pushes CSF caudally (Monro–Kellie). Exact Womersley profile, α ≈ 26: the core moves as a plug, the wall layer reverses first.',
    labels: [
      { t: 'CAUDA EQUINA', p: [44, 80, -7], o: [-1, 0.5] },
      { t: 'DURA MATER', p: [38.5, 60, -5], o: [-1, -0.5] },
      { t: 'CSF · SUBARACHNOID', p: [45, 68, -11], o: [1, -0.6] },
      { t: 'EPIDURAL FAT', p: [56, 82, 0], o: [1, 0.2] },
    ],
    code: 'csf',
  },
  {
    id: '03', title: 'DISC DIFFUSION ×3000', dur: 18, resetDisc: true,
    from: { pos: [19, 36, 78], tgt: [18, 38.5, 0], fov: 30 },
    to: { pos: [21, 39, 52], tgt: [19, 38.5, 0], fov: 30 },
    focus: 1, aperture: 0.5,
    text: 'No vessels in the disc: O₂ and glucose diffuse in from endplate capillaries, lactate diffuses out. The centre has the least O₂. Time-lapse ×3000.',
    labels: [
      { t: 'NUCLEUS PULPOSUS', p: [16, 40, 1.1], o: [-1, 0.8] },
      { t: 'ENDPLATE · CAPILLARIES', p: [27, 44.4, 0.1], o: [1, 0.6] },
      { t: 'ANNULUS FIBROSUS', p: [2.2, 37.5, 0.4], o: [-1, -0.8] },
      { t: 'GLUCOSE TRACERS', p: [22, 37.5, 1.2], o: [1, -0.7] },
    ],
    code: 'disc',
  },
  {
    id: '04', title: 'MARROW DRAINAGE', dur: 18,
    from: { pos: [12, 50, 92], tgt: [22, 54, 0], fov: 30 },
    to: { pos: [30, 58, 74], tgt: [27, 56, 0], fov: 30 },
    focus: 1, aperture: 0.5,
    text: 'Marrow blood → basivertebral vein → valveless internal plexus (Batson). Darcy flow, mean transit 20 s; SO₂ falls from 97 % to 72 % on the way out.',
    labels: [
      { t: 'RED MARROW SINUSOIDS', p: [10, 60, 0], o: [-1, 0.6] },
      { t: 'BASIVERTEBRAL VEIN', p: [30, 56, 0.2], o: [1, -0.6] },
      { t: 'ANT. INTERNAL VENOUS PLEXUS', p: [37, 45, 0.6], o: [1, -0.9] },
      { t: 'POST. LONGITUDINAL LIG.', p: [35, 66, 0], o: [1, 0.7] },
    ],
    code: 'bone',
  },
  {
    id: '05', title: 'MUSCLE AT REST', dur: 15,
    from: { pos: [84, 44, 150], tgt: [94, 52, 0], fov: 30 },
    to: { pos: [104, 56, 124], tgt: [99, 54, 0], fov: 30 },
    focus: 1, aperture: 0.4,
    text: 'Erector spinae + multifidus hold steady tone at rest. Not simulated: colour only follows arterial pressure. Shown for anatomy, not physics.',
    labels: [
      { t: 'SPINOUS PROCESS L4', p: [80, 53, 0], o: [-1, 0.5] },
      { t: 'ERECTOR SPINAE', p: [106, 66, 0.5], o: [1, 0.6] },
      { t: 'INTERSPINOUS LIGAMENT', p: [75, 36, 0], o: [-1, -0.5] },
      { t: 'SUBCUTANEOUS FAT', p: [128, 44, 0.5], o: [1, -0.6] },
    ],
    code: 'muscle',
  },
];

// Source excerpts shown in the model.js panel: verbatim lines from js/sim/*.js
export const CODE = {
  main: [
    'const f = H.at(H.boneF, H.theta);   // marrow flow follows pressure',
    'world.csf.step(dtr);                // Womersley, 12 harmonics',
    'for (const b of world.bones) b.step(dtr, f);',
    'for (const d of world.discs) d.advance(dtr * world.discSpeed);',
    'H.step(dtr);                        // Windkessel beat tables',
  ],
  csf: [
    'k = (1+i)·sqrt(nω/2ν)              // ν = 0.71 mm²/s',
    'S_n(y) = [1 − cosh(k y)/cosh(k h)] / [1 − tanh(k h)/(k h)]',
    'out[s] += A[0] * row[s][0] - A[1] * row[s][1];',
    'p.y += this.velocity(p.x, p.y) * dt;',
    'root.dy = 0.3mm × u(t)/umax         // roots ride the CSF',
  ],
  disc: [
    '// disc: no vessels, diffusion only',
    'const qO = (7.28*ph*p) / (1.46 + 4.03*ph + p);',
    'const qL = Math.exp(-2.47 + 0.93*pH + 0.16*p - 0.0058*p*p);',
    'let gn = gk + aG * sg - kc * 0.5 * qL;',
    'const sig = Math.sqrt(2 * D * simDt);  // tracer walk',
  ],
  bone: [
    '// vein: Darcy flow, sink at the foramen',
    'p[k] += 1.9 * ((s + q[k]*dx*dx) / c - p[k]);   // SOR',
    'age[k] = (V + inA) / outF;          // v·∇a = 1 − q·a',
    'this.sampleV(xm, ym, v2);           // RK2 advection',
    'p.x += 9 * dt * (0.6 + 0.4 * f);    // basivertebral vein',
  ],
  muscle: [
    '// muscle: NOT simulated in this build',
    'tone = const;                       // no activation model',
    'alb *= 1. + .12 * uPulse;           // perfusion tint only',
    'uPulse = (paL − dia) / (sys − dia); // Windkessel output',
    '',
  ],
};
