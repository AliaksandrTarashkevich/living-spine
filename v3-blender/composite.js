'use strict';
// v3 composite: Cycles stills (Ken Burns) + the v1 physics, live, projected onto the render.
// Every overlay point is computed in v1's millimetre coordinates (SP.*) and mapped to render
// pixels with the plane->image homography that build_scene.py fitted for each camera.
(function () {
  const CAM = window.CAMERAS, RW = CAM.width, RH = CAM.height;
  const $ = (id) => document.getElementById(id);

  // ------------------------------------------------------------ physics (v1 modules, unchanged)
  const heart = new SP.Heart();
  const csf = new SP.CSF(heart);
  const bones = SP.bodies.filter((b) => !b.ghost).map((b) => new SP.Bone(b, 20));
  const discs = SP.discs.map((d) => new SP.Disc(d));
  const DISC_SPEED = 3000, DISC_WARM = 20 * 3600;

  // ------------------------------------------------------------ scenes
  const SCENES = [
    {
      shot: 'wide', num: '01', title: 'LUMBAR SPINE · MIDSAGITTAL',
      desc: 'L2–L5 cut in the midline. One heartbeat drives everything below: CSF, marrow blood, disc nutrients.',
      layers: ['bone', 'csf', 'disc'], kb: [1.0, 1.07, [30, 62], [34, 58]],
      labels: [['VERTEBRAL BODY L3', 9, 92, -1], ['DISC L3–L4', 12, 73.6, -1], ['CAUDA EQUINA · CSF', 46.5, 104, 1],
        ['BASIVERTEBRAL VEIN', 34, 56, 1], ['SPINOUS PROCESS L3', 84, 87, 1], ['MULTIFIDUS', 76, 70, 1], ['ABDOMINAL AORTA', -10, 100, -1]],
      code: 'heart',
    },
    {
      shot: 'marrow', num: '02', title: 'CSF PULSE',
      desc: 'Each systole the brain’s arterial inflow pushes CSF down the lumbar sac; in diastole it returns. Exact Womersley flow, α ≈ 26.',
      layers: ['csf'], kb: [1.12, 1.32, [44, 62], [46, 56]],
      labels: [['CAUDA EQUINA · CSF', 46.5, 70, 1], ['DURA MATER', 38.4, 50, -1]],
      code: 'csf',
    },
    {
      shot: 'disc', num: '03', title: 'DISC DIFFUSION ×3000',
      desc: 'No vessels: glucose and O₂ diffuse in from endplate capillaries; the nucleus centre has the least. Bibby 2005 metabolism, time-lapse.',
      layers: ['disc'], kb: [1.02, 1.14, [19, 38.5], [20, 38.5]],
      labels: [['NUCLEUS PULPOSUS', 18, 39.2, -1], ['ENDPLATE · CAPILLARIES', 24, 43.2, 1], ['ANNULUS FIBROSUS', 9.2, 37.5, -1]],
      readout: 2, code: 'disc',
    },
    {
      shot: 'marrow', num: '04', title: 'MARROW DRAINAGE',
      desc: 'Darcy flow through the marrow converges on the basivertebral vein, then drains into the valveless Batson plexus. Colour = SO₂.',
      layers: ['bone', 'csf'], kb: [1.0, 1.12, [24, 56], [30, 55]],
      labels: [['RED MARROW SINUSOIDS', 12, 62, -1], ['BASIVERTEBRAL VEIN', 32, 56, 1], ['ANT. INT. VENOUS PLEXUS', 37, 46, 1], ['DISC L3–L4', 14, 73.8, -1]],
      code: 'bone',
    },
    {
      shot: 'muscle', num: '05', title: 'MUSCLE AT REST',
      desc: 'Paramedian multifidus and erector spinae around the L4 spinous process. Tone shift with breathing is imposed (0.15 mm), not solved.',
      layers: [], kb: [1.0, 1.1, [78, 52], [82, 55]], breathe: true,
      labels: [['SPINOUS PROCESS L4', 80, 52, -1], ['MULTIFIDUS · ERECTOR SPINAE', 76, 70.5, 1], ['SUPRASPINOUS LIG.', 92.2, 34, 1], ['SUBCUTANEOUS FAT', 100, 62, 1]],
      code: 'muscle',
    },
  ];
  const DUR = 10;

  const CODE = {
    heart: ['// 3-element Windkessel, half-sine ejection, periodic steady state', 'Qpk = SV·π / (2·Tej)', 'dP/dt = (Q(t) − P/R) / C', 'p_art = P + Zc·Q(t)          // 117/77 mmHg, MAP 93', 'csf  = −lowpass(highpass(p_art), 30 ms)  // Monro–Kellie', 'boneF = lowpass(p_art, 120 ms)   // marrow pulsatility'],
    csf: ['// Womersley flow between the dural walls, 12 harmonics', 'k_n = (1+i)·sqrt(n·ω / 2ν)      // ν = 0.71 mm²/s', 'S_n(y) = [1 − cosh(k_n y)/cosh(k_n h)]', '       / [1 − tanh(k_n h)/(k_n h)]', 'u(y,t) = Re Σ c_n · S_n(y) · e^{i n ω t}', 'α = h·sqrt(ω/ν) ≈ 26 → plug core, wall reverses first'],
    disc: ['// O2 / glucose / lactate reaction–diffusion, 0.3 mm grid', '∂c/∂t = ∇·(D ∇c) − R(c)', 'qO2 = 7.28(pH−4.95)·pO2 / (1.46 + 4.03(pH−4.95) + pO2)', 'qLac = exp(−2.47 + 0.93 pH + 0.16 pO2 − 0.0058 pO2²)', 'qGlc = ½ qLac;   pH = 7.25 − 0.1·[lactate]', 'risk: glucose < 0.5 mM or pH < 6.7'],
    bone: ['// marrow as a porous medium: Darcy + SOR', '∇·v = q (arterial inflow),  v = −K ∇p', 'p = 0 at the basivertebral foramen (only outlet)', 'v·∇a = 1 − q·a          // blood age, same face fluxes', 'SO2 = 0.97 − k·age      // 72 % at the outlet', 'MTT = 19.9 s  (target 20 s: mass conserved)'],
    muscle: ['// v1 has no muscle model.', '// This scene is render + labels only;', '// the 0.15 mm breathing drift is imposed:', 'dy = 0.15 mm · sin(2π t / 5 s)', '// heart, CSF and marrow keep running', '// in the HUD above.'],
  };

  // ------------------------------------------------------------ projection helpers
  const proj = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
  const pxPerMm = (H, x, y) => { const a = proj(H, x, y), b = proj(H, x, y + 1); return Math.hypot(b[0] - a[0], b[1] - a[1]); };

  // glow sprite for disc tracers
  const sprite = document.createElement('canvas'); sprite.width = sprite.height = 64;
  { const g = sprite.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(235,255,235,0.95)'); gr.addColorStop(0.45, 'rgba(150,255,190,0.25)'); gr.addColorStop(1, 'rgba(120,255,170,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }

  // ------------------------------------------------------------ build stage
  const stage = $('stage');
  const shots = SCENES.map((sc, i) => {
    const el = document.createElement('div'); el.className = 'shot';
    el.innerHTML = `<div class="kb"><div class="breath"><img alt="${sc.title}" src="renders/${sc.shot}.png"><canvas></canvas></div></div>
      <div class="vignette"></div>
      <div class="corner tl">${sc.shot.toUpperCase()} · Cycles · 100 mm macro<br><span class="g">f/${CAM.shots[sc.shot].fstop} · ${CAM.shots[sc.shot].frame_height_mm} mm field</span></div>
      <div class="corner tr">SCENE ${sc.num}<br>render + live overlay</div>
      <div class="scalebar">5 mm<div></div></div>`;
    stage.appendChild(el);
    const H = CAM.shots[sc.shot].H;
    const sb = el.querySelector('.scalebar div');
    return { sc, el, H, kb: el.querySelector('.kb'), br: el.querySelector('.breath'), cv: el.querySelector('canvas'), sb, i };
  });
  const nav = $('nav');
  SCENES.forEach((sc, i) => { const b = document.createElement('button'); b.textContent = sc.num; b.onclick = () => go(i); nav.appendChild(b); });

  function resize() {
    const r = stage.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const s of shots) {
      s.cv.width = Math.round(r.width * dpr); s.cv.height = Math.round(r.height * dpr);
      const sc = CAM.shots[s.sc.shot];
      const ppm = pxPerMm(s.H, sc.centre[0], sc.centre[1]) * (r.width / RW);
      s.sb.style.width = `${5 * ppm}px`; s.ppmCss = ppm;
    }
    for (const id of ['tr-ecg', 'tr-pa', 'tr-csf', 'tr-iop', 'prof']) { const c = $(id), b = c.getBoundingClientRect(); c.width = b.width * dpr; c.height = b.height * dpr; }
    buildRuler();
  }

  // ------------------------------------------------------------ scene control
  let cur = -1, sceneT = 0, kbAnim = null;
  function go(i) {
    cur = (i + SCENES.length) % SCENES.length; sceneT = 0;
    shots.forEach((s, k) => s.el.classList.toggle('on', k === cur));
    [...nav.children].forEach((b, k) => b.classList.toggle('on', k === cur));
    const s = shots[cur], sc = s.sc, [s0, s1, f0, f1] = sc.kb;
    const p0 = proj(s.H, f0[0], f0[1]), p1 = proj(s.H, f1[0], f1[1]);
    const ox = (p0[0] / RW) * 100, oy = (p0[1] / RH) * 100;
    const dx = -((p1[0] - p0[0]) / RW) * 100 * 0.5, dy = -((p1[1] - p0[1]) / RH) * 100 * 0.5;
    if (kbAnim) kbAnim.cancel();
    s.kb.style.transformOrigin = `${ox}% ${oy}%`;
    kbAnim = s.kb.animate([{ transform: `translate(0%,0%) scale(${s0})` }, { transform: `translate(${dx}%,${dy}%) scale(${s1})` }],
      { duration: DUR * 1000 + 1400, easing: 'cubic-bezier(.35,0,.25,1)', fill: 'forwards' });
    $('sn').textContent = `${sc.num} · ${sc.title}`;
    $('sd').textContent = sc.desc;
    codeLine = 0; renderCode();
    buildRuler();
  }
  let codeLine = 0;
  function renderCode() {
    const lines = CODE[SCENES[cur].code];
    $('code').innerHTML = lines.map((l, i) => {
      const t = l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/(\/\/.*)$/, '<span class="cm">$1</span>');
      return `<span class="${i === codeLine ? 'hl' : ''}"><span class="ln">${i + 10}</span>${t}</span>`;
    }).join('\n');
  }
  function buildRuler() {
    const R = $('ruler'), h = R.getBoundingClientRect().height || 400;
    const yTop = 126, yBot = -4, Y = (y) => ((yTop - y) / (yTop - yBot)) * h;
    const sc = cur >= 0 ? CAM.shots[SCENES[cur].shot] : null;
    let html = '';
    for (const b of SP.bodies) if (b.ym < yTop && b.ym > yBot) {
      const inside = sc && Math.abs(b.ym - sc.centre[1]) < sc.frame_height_mm / 2;
      html += `<div class="tick${inside ? ' in' : ''}" style="top:${Y(b.ym)}px">${b.name}</div>`;
    }
    for (const d of SP.discs) if (d.ym < yTop && d.ym > yBot) html += `<div class="tick" style="top:${Y(d.ym)}px;opacity:.5">${d.name.replace('–', '-')}</div>`;
    if (sc) html += `<div class="span" style="top:${Y(sc.centre[1] + sc.frame_height_mm / 2)}px;height:${(sc.frame_height_mm / (yTop - yBot)) * h}px"></div>`;
    R.innerHTML = html;
  }

  // ------------------------------------------------------------ overlay drawing
  function drawShot(s, t) {
    const c = s.cv.getContext('2d'), k = s.cv.width / RW, H = s.H, sc = s.sc;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, s.cv.width, s.cv.height);
    c.setTransform(k, 0, 0, k, 0, 0);
    const meta = CAM.shots[sc.shot], ppm = pxPerMm(H, meta.centre[0], meta.centre[1]);
    const inView = (p) => p[0] > -40 && p[0] < RW + 40 && p[1] > -40 && p[1] < RH + 40;
    const L = new Set(sc.layers);
    const csfV = heart.at(heart.csfU, heart.theta);

    if (L.has('field')) { // glucose concentration, affine-approximated onto the plane, very faint
      const dc = discs[sc.readout];
      if (!dc._imgT || t - dc._imgT > 0.5) { dc.updateImage('glucose'); dc._imgT = t; }
      const xa = dc.x0, xb = dc.x0 + dc.nx * dc.dx, ya = dc.y0, yb = dc.y0 + dc.ny * dc.dx;
      const P00 = proj(H, xa, yb), P10 = proj(H, xb, yb), P01 = proj(H, xa, ya);
      c.save();
      c.setTransform(k * (P10[0] - P00[0]) / dc.nx, k * (P10[1] - P00[1]) / dc.nx, k * (P01[0] - P00[0]) / dc.ny, k * (P01[1] - P00[1]) / dc.ny, k * P00[0], k * P00[1]);
      c.globalAlpha = 0.16; c.globalCompositeOperation = 'soft-light'; c.imageSmoothingQuality = 'high';
      c.drawImage(dc.cv, 0, 0);
      c.restore();
    }

    if (L.has('bone')) {
      const f = heart.at(heart.boneF, heart.theta), vv = [0, 0], pal = SP.so2Bright;
      const rr = Math.max(2.2, 0.32 * ppm);
      c.lineCap = 'round';
      for (const bn of bones) {
        c.lineWidth = Math.max(1.5, 0.16 * ppm); c.strokeStyle = 'rgba(255,170,160,0.55)'; c.beginPath();
        for (const p of bn.parts) {
          if (p.mode !== 0) continue;
          const a = proj(H, p.x, p.y); if (!inView(a)) continue;
          bn.sampleV(p.x, p.y, vv); const b = proj(H, p.x + vv[0] * 2.5 * f, p.y + vv[1] * 2.5 * f);
          c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
        }
        c.stroke();
        c.lineWidth = Math.max(1, 0.08 * ppm); c.strokeStyle = 'rgba(25,3,8,0.85)';
        for (const p of bn.parts) {
          const a = proj(H, p.x, p.y); if (!inView(a)) continue;
          const tt = SP.so2T(bn.so2(p.age));
          c.globalAlpha = p.mode === 2 ? p.a : 1;
          c.fillStyle = pal[(U.clamp(tt, 0, 1) * 47) | 0];
          c.beginPath(); c.arc(a[0], a[1], rr, 0, 2 * Math.PI); c.fill(); c.stroke();
        }
        c.globalAlpha = 1;
      }
    }

    if (L.has('csf')) {
      const glow = 0.45 + 0.5 * U.clamp(Math.abs(csfV) / 10, 0, 1);
      c.lineWidth = Math.max(1, 0.1 * ppm); c.strokeStyle = `rgba(150,235,255,${0.35 * glow})`; c.beginPath();
      for (const p of csf.parts) {
        const a = proj(H, p.x, p.y); if (!inView(a)) continue;
        const n = p.hx.length;
        for (let i = 1; i <= n; i++) { const j = (p.hi + i) % n, q = proj(H, p.hx[j], p.hy[j]); i === 1 ? c.moveTo(q[0], q[1]) : c.lineTo(q[0], q[1]); }
      }
      c.stroke();
      c.fillStyle = `rgba(225,250,255,${0.55 + 0.4 * glow})`;
      const pr = Math.max(1.4, 0.12 * ppm);
      for (const p of csf.parts) { const a = proj(H, p.x, p.y); if (inView(a)) { c.beginPath(); c.arc(a[0], a[1], pr, 0, 2 * Math.PI); c.fill(); } }
    }

    if (L.has('disc')) {
      const sz = Math.max(7, 0.7 * ppm);
      c.globalCompositeOperation = 'lighter';
      for (const dc of discs) {
        let i = 0;
        for (const p of dc.parts) {
          i++;
          const a = proj(H, p.x, p.y); if (!inView(a)) continue;
          const tw = 0.55 + 0.45 * Math.sin(t * 6 + i * 1.7);
          c.globalAlpha = U.clamp(0.6 + 0.4 * p.fresh, 0, 1) * tw;
          const z = sz * (0.7 + 0.6 * p.fresh);
          c.drawImage(sprite, a[0] - z, a[1] - z, 2 * z, 2 * z);
        }
      }
      c.globalCompositeOperation = 'source-over';
      c.strokeStyle = 'rgba(140,255,170,0.75)'; c.lineWidth = Math.max(1, 0.06 * ppm); c.globalAlpha = 1;
      for (const dc of discs) {
        for (let i = 0; i < dc.parts.length; i += 6) {
          const p = dc.parts[i], a = proj(H, p.x, p.y); if (!inView(a)) continue;
          const r = Math.max(4, 0.32 * ppm); c.beginPath();
          for (let v = 0; v <= 6; v++) { const an = Math.PI / 6 + (v * Math.PI) / 3; const X = a[0] + r * Math.cos(an), Y = a[1] + r * Math.sin(an); v ? c.lineTo(X, Y) : c.moveTo(X, Y); }
          c.stroke();
        }
      }
    }

    // callout labels
    c.font = `600 ${Math.round(RW * 0.0125)}px ui-monospace, Menlo, monospace`;
    c.textBaseline = 'middle';
    for (const [txt, x, y, side] of sc.labels) {
      const a = proj(H, x, y); if (!inView(a)) continue;
      const off = RW * 0.06 * side, bx = a[0] + off, by = a[1] - RW * 0.03;
      const w = c.measureText(txt).width + RW * 0.016, h = RW * 0.026;
      let x0 = side > 0 ? bx : bx - w;
      x0 = U.clamp(x0, RW * 0.07, RW * 0.93 - w);
      c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(bx, by); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.9)'; c.beginPath(); c.arc(a[0], a[1], 4.5, 0, 2 * Math.PI); c.fill();
      c.fillStyle = 'rgba(12,14,18,0.72)'; c.fillRect(x0, by - h / 2, w, h);
      c.strokeStyle = 'rgba(255,255,255,0.18)'; c.strokeRect(x0, by - h / 2, w, h);
      c.fillStyle = '#e9eef2'; c.fillText(txt, x0 + RW * 0.008, by + 1);
    }
    if (sc.readout !== undefined) { // live disc centre values
      const st = discs[sc.readout].stats(), n = SP.nucleus(SP.discs[sc.readout]);
      const a = proj(H, n.xc + 1.5, n.yc - 1.6);
      const lines = [`centre  glucose ${st.center.g.toFixed(2)} mM`, `        pO₂ ${st.center.o.toFixed(2)} kPa · pH ${st.center.pH.toFixed(2)}`, `disc t = ${(discs[sc.readout].time / 3600).toFixed(1)} h · cells at risk ${(100 * st.riskFrac).toFixed(0)} %`];
      const h = RW * 0.024, w = RW * 0.40;
      a[0] = U.clamp(a[0], RW * 0.07, RW * 0.93 - w);
      c.fillStyle = 'rgba(8,12,16,0.75)'; c.fillRect(a[0], a[1], w, h * lines.length + 10);
      c.fillStyle = '#3dff8a'; c.fillRect(a[0], a[1], 3, h * lines.length + 10);
      c.fillStyle = '#cfe9d8';
      lines.forEach((l, i) => c.fillText(l, a[0] + 12, a[1] + 5 + h * (i + 0.5)));
    }
  }

  // ------------------------------------------------------------ HUD
  const N = 160, buf = { ecg: new Float32Array(N), pa: new Float32Array(N), csf: new Float32Array(N), iop: new Float32Array(N) };
  let bi = 0;
  function trace(id, arr, lo, hi, col) {
    const cv = $(id), c = cv.getContext('2d'), w = cv.width, h = cv.height;
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,0.07)'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
    c.strokeStyle = col; c.lineWidth = Math.max(1.5, w / 160); c.shadowColor = col; c.shadowBlur = 6; c.beginPath();
    for (let i = 0; i < N; i++) {
      const v = arr[(bi + i) % N], x = (i / (N - 1)) * w, y = h - ((v - lo) / (hi - lo)) * h * 0.9 - h * 0.05;
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke(); c.shadowBlur = 0;
  }
  function drawHud(t) {
    const H = heart, th = H.theta;
    buf.ecg[bi] = H.at(H.ecg, th); buf.pa[bi] = H.at(H.paL, th); buf.csf[bi] = H.at(H.csfU, th); buf.iop[bi] = H.at(H.iop, th);
    bi = (bi + 1) % N;
    trace('tr-ecg', buf.ecg, -0.35, 1.1, '#3dff8a');
    trace('tr-pa', buf.pa, 70, 125, '#ffd34d');
    trace('tr-csf', buf.csf, -14, 9, '#46e0ff');
    trace('tr-iop', buf.iop, Math.min(...H.iop) - 0.5, Math.max(...H.iop) + 0.5, '#f2f2f2');
    $('hr').textContent = H.hr.toFixed(0);
    $('bp').textContent = `${H.sys.toFixed(0)}/${H.dia.toFixed(0)}`;
    const v = H.at(H.csfU, th);
    $('csfv').textContent = (v >= 0 ? '+' : '') + v.toFixed(1);
    $('iop').textContent = H.at(H.iop, th).toFixed(1);
    const tsec = th * H.T, sys = tsec > 0.05 && tsec < 0.05 + H.Tej;
    $('ph').textContent = sys ? 'SYSTOLE' : 'DIASTOLE';
    $('ph').style.color = sys ? '#ff9a3d' : '#46e0ff';
    $('phs').textContent = v < -0.3 ? `CSF ↓ caudal` : v > 0.3 ? `CSF ↑ returns` : 'CSF at rest';
    // phase ring
    const r = $('ring').getContext('2d');
    r.clearRect(0, 0, 96, 96); r.lineWidth = 7;
    r.strokeStyle = '#141a20'; r.beginPath(); r.arc(48, 48, 38, 0, 2 * Math.PI); r.stroke();
    r.strokeStyle = 'rgba(255,154,61,0.35)'; r.beginPath(); r.arc(48, 48, 38, -Math.PI / 2 + 2 * Math.PI * (0.05 / H.T), -Math.PI / 2 + 2 * Math.PI * ((0.05 + H.Tej) / H.T)); r.stroke();
    r.strokeStyle = sys ? '#ff9a3d' : '#46e0ff'; r.shadowColor = r.strokeStyle; r.shadowBlur = 8;
    r.beginPath(); r.arc(48, 48, 38, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * th); r.stroke(); r.shadowBlur = 0;
    // CSF gauge
    const g = $('gfill'), fr = U.clamp(v / 14, -1, 1);
    if (fr < 0) { g.style.top = '50%'; g.style.height = `${-fr * 50}%`; g.style.bottom = ''; }
    else { g.style.top = `${50 - fr * 50}%`; g.style.height = `${fr * 50}%`; }
    // Womersley profile across the canal
    const pc = $('prof'), p = pc.getContext('2d'), w = pc.width, h = pc.height, um = csf.umax || 1;
    p.clearRect(0, 0, w, h);
    p.strokeStyle = 'rgba(255,255,255,0.12)'; p.beginPath(); p.moveTo(0, h / 2); p.lineTo(w, h / 2); p.stroke();
    const plot = (arr, col, lw) => { p.strokeStyle = col; p.lineWidth = lw; p.beginPath();
      for (let s = 0; s < arr.length; s++) { const x = (s / (arr.length - 1)) * w, y = h / 2 - (arr[s] / um) * h * 0.42; s ? p.lineTo(x, y) : p.moveTo(x, y); } p.stroke(); };
    for (const gp of csf.ghosts) plot(gp, 'rgba(70,224,255,0.10)', 1);
    plot(csf.mid, '#46e0ff', Math.max(2, w / 150));
    p.fillStyle = 'rgba(255,255,255,0.4)'; p.font = `${Math.round(h / 8)}px ui-monospace, Menlo`;
    p.fillText('ant. dura', 4, h - 4); p.textAlign = 'right'; p.fillText('post. dura', w - 4, h - 4); p.textAlign = 'left';
    const el = t; $('clock').textContent = `${String(Math.floor(el / 60)).padStart(2, '0')}:${(el % 60).toFixed(1).padStart(4, '0')}`;
  }
  $('sv').textContent = heart.csfSV.toFixed(2);
  $('alpha').textContent = csf.alpha.toFixed(0);
  $('mtt').textContent = (bones[2].outletAge || 20).toFixed(1);

  // ------------------------------------------------------------ main loop
  let last = performance.now(), T = 0, codeT = 0;
  const params = new URLSearchParams(location.search);
  const hold = params.has('scene');
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt;
    heart.step(dt);
    const f = heart.at(heart.boneF, heart.theta);
    csf.step(dt);
    for (const b of bones) b.step(dt, f);
    for (const d of discs) {
      if (d.time < DISC_WARM) d.advance(900, 225); // warm-up to the ~20 h steady state on load
      else d.advance(dt * DISC_SPEED);
    }
    sceneT += dt; codeT += dt;
    if (!hold && sceneT > DUR) go(cur + 1);
    if (codeT > 1.1) { codeT = 0; codeLine = (codeLine + 1) % CODE[SCENES[cur].code].length; renderCode(); }
    $('prog').style.width = `${U.clamp(sceneT / DUR, 0, 1) * 100}%`;
    const s = shots[cur];
    if (s.sc.breathe) s.br.style.transform = `translateY(${0.15 * s.ppmCss * Math.sin((2 * Math.PI * T) / 5)}px)`;
    drawShot(s, T);
    drawHud(T);
    requestAnimationFrame(frame);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') go(cur + 1);
    else if (e.key === 'ArrowLeft') go(cur - 1);
    else if (e.key >= '1' && e.key <= String(SCENES.length)) go(+e.key - 1);
  });
  resize();
  go(params.has('scene') ? +params.get('scene') - 1 : 0);
  requestAnimationFrame(frame);
  window.v3 = { heart, csf, bones, discs, go };
})();
