'use strict';
// Canvas renderer: three cached layers (under / over / labels) plus per-frame dynamics.
(function () {
  const U = window.U;
  const V = (SP.view = { S: 7, ox: 0, oy: 0, dpr: 1, cw: 0, ch: 0 });
  const D = SP.domain;
  const sx = (SP.sx = (x) => V.ox + (x - D.x0) * V.S);
  const sy = (SP.sy = (y) => V.oy + (D.y1 - y) * V.S);
  SP.wx = (px) => D.x0 + (px - V.ox) / V.S;
  SP.wy = (py) => D.y1 - (py - V.oy) / V.S;
  const mm = (v) => v * V.S;

  function poly(pts) {
    const p = new Path2D();
    pts.forEach(([x, y], i) => (i ? p.lineTo(sx(x), sy(y)) : p.moveTo(sx(x), sy(y))));
    p.closePath();
    return p;
  }
  function smoothClosed(pts) {
    const p = new Path2D(), n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const m = mid(pts[n - 1], pts[0]);
    p.moveTo(sx(m[0]), sy(m[1]));
    for (let i = 0; i < n; i++) {
      const c = pts[i], m2 = mid(c, pts[(i + 1) % n]);
      p.quadraticCurveTo(sx(c[0]), sy(c[1]), sx(m2[0]), sy(m2[1]));
    }
    p.closePath();
    return p;
  }
  SP.bodyPts = (b) => {
    const pts = [], W = SP.W;
    for (let x = 0; x <= W + 1e-6; x += 0.5) pts.push([x, SP.bodyTop(b, x)]);
    for (let y = b.y1; y >= b.y0 - 1e-6; y -= 0.5) pts.push([SP.bodyPost(b, y), y]);
    for (let x = W; x >= -1e-6; x -= 0.5) pts.push([x, SP.bodyBot(b, x)]);
    for (let y = b.y0; y <= b.y1 + 1e-6; y += 0.5) pts.push([SP.bodyAnt(b, y), y]);
    return pts;
  };
  SP.discPts = (d) => {
    const pts = [], W = SP.W;
    for (let x = 0; x <= W + 1e-6; x += 0.5) pts.push([x, SP.discHigh(d, x)]);
    for (let y = d.y1; y >= d.y0 - 1e-6; y -= 0.25) pts.push([SP.discPost(d, y), y]);
    for (let x = W; x >= -1e-6; x -= 0.5) pts.push([x, SP.discLow(d, x)]);
    for (let y = d.y0; y <= d.y1 + 1e-6; y += 0.25) pts.push([SP.discAnt(d, y), y]);
    return pts;
  };
  function layer() {
    const c = document.createElement('canvas');
    c.width = Math.round(V.cw * V.dpr); c.height = Math.round(V.ch * V.dpr);
    const x = c.getContext('2d'); x.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    return [c, x];
  }
  const arches = () => SP.bodies.filter((b) => !b.ghost);
  const archPairs = () => { const a = SP.bodies; return [[a[0], a[1]], [a[1], a[2]], [a[2], a[3]], [a[3], a[4]]]; };

  SP.Renderer = class {
    constructor(canvas, world) {
      this.cv = canvas; this.ctx = canvas.getContext('2d'); this.w = world;
      this.labels = true; this.frame = 0;
      this.resize();
      window.addEventListener('resize', () => this.resize());
    }
    resize() {
      const r = this.cv.getBoundingClientRect();
      V.dpr = Math.min(window.devicePixelRatio || 1, 2); V.cw = r.width; V.ch = r.height;
      this.cv.width = Math.round(r.width * V.dpr); this.cv.height = Math.round(r.height * V.dpr);
      const pad = 18;
      const S = Math.min((r.width - 2 * pad) / (D.x1 - D.x0), (r.height - 2 * pad) / (D.y1 - D.y0));
      V.S = S; V.ox = (r.width - (D.x1 - D.x0) * S) / 2; V.oy = (r.height - (D.y1 - D.y0) * S) / 2;
      this.bodyP = SP.bodies.map((b) => poly(SP.bodyPts(b)));
      this.discP = SP.discs.map((d) => poly(SP.discPts(d)));
      this.archP = arches().map((b) => smoothClosed(SP.archPts(b)));
      const dp = new Path2D(); const rr = mm(2.5);
      dp.roundRect(sx(D.x0), sy(D.y1), mm(D.x1 - D.x0), mm(D.y1 - D.y0), rr);
      this.domainP = dp;
      this.buildUnder(); this.buildOver(); this.buildLabels();
    }

    // ---------- static: tissue beneath the simulated fields ----------
    buildUnder() {
      const [c, x] = layer(); this.under = c;
      x.fillStyle = '#05070b'; x.fillRect(0, 0, V.cw, V.ch);
      x.save(); x.clip(this.domainP);
      const g = x.createLinearGradient(sx(D.x0), 0, sx(D.x1), 0);
      g.addColorStop(0, '#120f0c'); g.addColorStop(0.3, '#0d0d10'); g.addColorStop(0.55, '#0a0c11'); g.addColorStop(1, '#140d0e');
      x.fillStyle = g; x.fillRect(sx(D.x0), sy(D.y1), mm(D.x1 - D.x0), mm(D.y1 - D.y0));
      // faint tissue grain
      const r = U.rng(7);
      x.fillStyle = 'rgba(255,240,220,0.018)';
      for (let i = 0; i < 2600; i++) x.fillRect(sx(D.x0 + r() * (D.x1 - D.x0)), sy(D.y0 + r() * (D.y1 - D.y0)), mm(0.25), mm(0.25));

      // anterior longitudinal ligament
      const all = [];
      for (let y = D.y0 - 2; y <= D.y1 + 2; y += 0.5) all.push([SP.antProfile(y) - 1.1, y]);
      for (let y = D.y1 + 2; y >= D.y0 - 2; y -= 0.5) all.push([SP.antProfile(y) + 0.3, y]);
      x.fillStyle = '#3d3a35'; x.fill(poly(all));
      // posterior longitudinal ligament + anterior epidural fat
      const pll = [];
      for (let y = D.y0 - 2; y <= D.y1 + 2; y += 0.5) pll.push([SP.postProfile(y) - 0.3, y]);
      for (let y = D.y1 + 2; y >= D.y0 - 2; y -= 0.5) pll.push([SP.postProfile(y) + SP.PLL, y]);
      x.fillStyle = '#2a2512'; x.fillRect(sx(33), sy(D.y1), mm(SP.duraA - 33), mm(D.y1 - D.y0));
      x.fillStyle = '#45413a'; x.fill(poly(pll));
      // posterior epidural fat
      x.fillStyle = '#2d2613'; x.fillRect(sx(SP.duraP), sy(D.y1), mm(SP.epiP[1] - SP.duraP + 0.6), mm(D.y1 - D.y0));
      // CSF base
      x.fillStyle = '#04101b'; x.fillRect(sx(SP.sas[0]), sy(D.y1), mm(SP.sas[1] - SP.sas[0]), mm(D.y1 - D.y0));
      // supraspinous ligament
      x.fillStyle = '#3a362f'; x.fillRect(sx(89.8), sy(D.y1), mm(3.8), mm(D.y1 - D.y0));
      // interspinous ligaments + ligamentum flavum
      for (const [u, l] of archPairs()) {
        const cu = SP.archYc(u), cl = SP.archYc(l);
        const top = cu - 8.6, bot = cl + 8.4;
        if (top > bot) {
          x.save(); x.beginPath(); x.rect(sx(62), sy(top), mm(29), mm(top - bot)); x.clip();
          x.fillStyle = '#2e2a25'; x.fillRect(sx(62), sy(top), mm(29), mm(top - bot));
          x.strokeStyle = 'rgba(200,185,160,0.10)'; x.lineWidth = mm(0.25);
          for (let k = -40; k < 40; k += 1.2) { x.beginPath(); x.moveTo(sx(62 + k), sy(bot)); x.lineTo(sx(62 + k + 12), sy(top)); x.stroke(); }
          x.restore();
        }
        const ft = cu - 12.2, fb = cl + 10.2;
        const fl = [[55.0, fb - 0.5], [59.8, fb + 0.5], [60.2, ft - 0.5], [55.0, ft + 0.5]];
        const fg = x.createLinearGradient(sx(55), 0, sx(60), 0);
        fg.addColorStop(0, '#9c7d22'); fg.addColorStop(1, '#c9a23a');
        x.fillStyle = fg; x.fill(smoothClosed(fl));
      }
      // posterior arches: red marrow inside a thick cortical shell
      for (const p of this.archP) {
        x.fillStyle = '#5a2a28'; x.fill(p);
      }
      // body + disc bases
      for (const p of this.bodyP) { x.fillStyle = '#2a0d12'; x.fill(p); }
      for (const p of this.discP) { x.fillStyle = '#15121f'; x.fill(p); }
      x.restore();
    }

    // ---------- static: anatomy drawn over the fields ----------
    buildOver() {
      const [c, x] = layer(); this.over = c;
      x.save(); x.clip(this.domainP);
      x.lineCap = 'round';
      // trabecular lattice (vertical load-bearing struts + horizontal ties)
      SP.bodies.forEach((b, bi) => {
        const r = U.rng(101 + bi * 17);
        x.save(); x.clip(this.bodyP[bi]);
        const strut = (lw, a, n, vert) => {
          x.strokeStyle = `rgba(240,226,198,${a})`; x.lineWidth = mm(lw); x.beginPath();
          for (let i = 0; i < n; i++) {
            const px = r() * SP.W, py = b.y0 + r() * b.h;
            const ang = vert ? Math.PI / 2 + U.gauss(r) * 0.14 : U.gauss(r) * 0.25;
            const len = vert ? 1.4 + r() * 3.2 : 0.7 + r() * 2.0;
            x.moveTo(sx(px), sy(py)); x.lineTo(sx(px + Math.cos(ang) * len), sy(py + Math.sin(ang) * len));
          }
          x.stroke();
        };
        strut(0.2, 0.15, 520, true); strut(0.14, 0.12, 380, false); strut(0.32, 0.07, 140, true);
        x.restore();
        // cortex + bony endplates
        x.strokeStyle = '#e6dcc4'; x.lineWidth = mm(0.7); x.lineJoin = 'round'; x.stroke(this.bodyP[bi]);
        x.strokeStyle = 'rgba(240,232,214,0.55)'; x.lineWidth = mm(0.35);
        x.beginPath();
        for (let xx = 0.6; xx <= SP.W - 0.6; xx += 0.5) { const yy = SP.bodyTop(b, xx) - 0.55; xx < 0.7 ? x.moveTo(sx(xx), sy(yy)) : x.lineTo(sx(xx), sy(yy)); }
        x.stroke(); x.beginPath();
        for (let xx = 0.6; xx <= SP.W - 0.6; xx += 0.5) { const yy = SP.bodyBot(b, xx) + 0.55; xx < 0.7 ? x.moveTo(sx(xx), sy(yy)) : x.lineTo(sx(xx), sy(yy)); }
        x.stroke();
      });
      // arches: trabeculae + thick cortex
      arches().forEach((b, ai) => {
        const p = this.archP[ai], r = U.rng(900 + ai);
        x.save(); x.clip(p);
        x.strokeStyle = 'rgba(240,226,198,0.25)'; x.lineWidth = mm(0.18); x.beginPath();
        const c0 = SP.archYc(b);
        for (let i = 0; i < 520; i++) {
          const px = 57 + r() * 36, py = c0 - 14 + r() * 26, a = r() * Math.PI, len = 0.8 + r() * 2.2;
          x.moveTo(sx(px), sy(py)); x.lineTo(sx(px + Math.cos(a) * len), sy(py + Math.sin(a) * len));
        }
        x.stroke();
        x.restore();
        x.strokeStyle = '#e2d6bb'; x.lineWidth = mm(1.3); x.lineJoin = 'round'; x.stroke(p);
        x.strokeStyle = 'rgba(255,248,230,0.35)'; x.lineWidth = mm(0.3); x.stroke(p);
      });
      // discs: annular lamellae, cartilage endplates, nucleus sheen
      SP.discs.forEach((d, di) => {
        const n = SP.nucleus(d);
        x.save(); x.clip(this.discP[di]);
        for (let li = 1; li <= 9; li++) {
          const f = li / 10;
          x.beginPath();
          for (let a = 0; a <= 360; a += 3) {
            const t = (a * Math.PI) / 180, cx = Math.cos(t), cy = Math.sin(t);
            let rb = 0; while (rb < 30 && SP.inDisc(d, n.xc + cx * rb, n.yc + cy * rb)) rb += 0.1;
            const rn = 1.05 / Math.hypot(cx / n.ax, cy / n.ay);
            const rr = rb > rn ? rn + (rb - rn) * f : rb;
            const px = sx(n.xc + cx * rr), py = sy(n.yc + cy * rr);
            a === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
          }
          x.strokeStyle = `rgba(235,225,255,${0.05 + 0.05 * f})`; x.lineWidth = mm(0.18); x.stroke();
        }
        const rg = x.createRadialGradient(sx(n.xc - 2), sy(n.yc + 1), 0, sx(n.xc), sy(n.yc), mm(n.ax));
        rg.addColorStop(0, 'rgba(255,255,255,0.10)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = rg; x.beginPath(); x.ellipse(sx(n.xc), sy(n.yc), mm(n.ax), mm(n.ay), 0, 0, Math.PI * 2); x.fill();
        x.restore();
        x.strokeStyle = 'rgba(190,225,255,0.28)'; x.lineWidth = mm(SP.CEP_T);
        for (const fn of [SP.discLow, SP.discHigh]) {
          x.beginPath();
          for (let xx = SP.CEP_X[0]; xx <= SP.CEP_X[1]; xx += 0.5) {
            const yy = fn(d, xx) + (fn === SP.discLow ? 1 : -1) * SP.CEP_T / 2;
            xx === SP.CEP_X[0] ? x.moveTo(sx(xx), sy(yy)) : x.lineTo(sx(xx), sy(yy));
          }
          x.stroke();
        }
        x.strokeStyle = 'rgba(210,200,240,0.35)'; x.lineWidth = mm(0.25); x.stroke(this.discP[di]);
      });
      // cauda equina: nerve roots + filum terminale
      const roots = [[40.6, 0.55, 0.35], [42.0, 0.6, 0.4], [43.5, 0.6, 0.45], [45.2, 0.28, 0.5], [46.6, 0.75, 0.6], [47.7, 0.8, 0.65], [48.8, 0.8, 0.65], [49.9, 0.8, 0.65], [50.9, 0.75, 0.6], [51.9, 0.75, 0.6], [52.9, 0.7, 0.55], [53.7, 0.6, 0.5]];
      roots.forEach(([rx, w, a], i) => {
        const ph = i * 1.7, ph2 = i * 0.9;
        x.beginPath();
        for (let y = D.y0 - 1; y <= D.y1 + 1; y += 0.8) {
          const xx = rx + 0.35 * Math.sin(y / 9 + ph) + 0.15 * Math.sin(y / 3.7 + ph2);
          y === D.y0 - 1 ? x.moveTo(sx(xx), sy(y)) : x.lineTo(sx(xx), sy(y));
        }
        x.strokeStyle = `rgba(20,15,10,${a * 0.6})`; x.lineWidth = mm(w + 0.25); x.stroke();
        x.strokeStyle = `rgba(232,219,184,${a})`; x.lineWidth = mm(w); x.stroke();
        x.strokeStyle = `rgba(255,250,235,${a * 0.35})`; x.lineWidth = mm(w * 0.3); x.stroke();
      });
      // dura mater
      x.strokeStyle = 'rgba(170,192,214,0.85)'; x.lineWidth = mm(0.35);
      for (const dx0 of [SP.duraA, SP.duraP]) { x.beginPath(); x.moveTo(sx(dx0), sy(D.y0 - 1)); x.lineTo(sx(dx0), sy(D.y1 + 1)); x.stroke(); }
      x.restore();
      // frame
      x.strokeStyle = 'rgba(255,255,255,0.08)'; x.lineWidth = 1; x.stroke(this.domainP);
    }

    // ---------- labels ----------
    buildLabels() {
      const [c, x] = layer(); this.lab = c;
      const fs = U.clamp(V.S * 1.55, 10, 13);
      const label = (tx, ty, text, ax, ay, opt = {}) => {
        x.font = `${opt.weight || 500} ${opt.size || fs}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
        const w = x.measureText(text).width, px = sx(tx), py = sy(ty);
        const align = opt.align || 'left';
        const bx = align === 'right' ? px - w - 8 : align === 'center' ? px - w / 2 - 4 : px - 4;
        if (ax !== undefined) {
          x.strokeStyle = 'rgba(225,232,245,0.45)'; x.lineWidth = 1;
          const lx = align === 'right' ? px : align === 'center' ? px : px - 4;
          x.beginPath(); x.moveTo(lx, py); x.lineTo(sx(ax), sy(ay)); x.stroke();
          x.fillStyle = 'rgba(225,232,245,0.9)'; x.beginPath(); x.arc(sx(ax), sy(ay), 2, 0, Math.PI * 2); x.fill();
        }
        if (!opt.bare) {
          x.fillStyle = 'rgba(6,9,14,0.72)';
          x.beginPath(); x.roundRect(bx - 2, py - fs * 0.78, w + 12, fs * 1.56, 5); x.fill();
        }
        x.fillStyle = opt.color || 'rgba(232,238,248,0.92)'; x.textBaseline = 'middle';
        x.fillText(text, bx + 4, py + 0.5);
      };
      x.save(); x.clip(this.domainP);
      for (const b of SP.bodies) if (!b.ghost && b.ym < D.y1 - 2)
        label(4.5, b.ym + b.h * 0.3, b.name, undefined, undefined, { bare: true, size: fs * 1.6, weight: 700, color: 'rgba(255,240,230,0.55)' });
      label(-15.8, 108, 'Abdominal aorta', undefined, undefined, { bare: true, color: 'rgba(255,225,225,0.85)' });
      label(-16, 41.5, 'Nucleus pulposus', 17, 38.7);
      label(-16, 36.6, 'Annulus fibrosus', 4.5, 38.5);
      label(-16, 31.6, 'Cartilage endplate', 8, 34.6);
      label(-16, 25, 'Median sacral a.', -2.6, 22);
      label(64.5, 35.0, 'Basivertebral vein → Batson plexus', 36.2, 21.0);
      label(64.5, 68.4, 'Ligamentum flavum', 58.2, 68.4);
      label(64.5, 101.6, 'CSF — subarachnoid space', 41.8, 101.6);
      label(64.5, 96.6, 'Cauda equina', 49.6, 96.6);
      label(64.5, 91.6, 'Dura mater', SP.duraP, 91.6);
      label(75, SP.archYc(SP.bodies[2]) + 0.3, 'L4 spinous process', undefined, undefined, { align: 'center' });
      x.restore();
      // orientation + scale bar
      x.font = `600 ${fs * 0.85}px ui-sans-serif, system-ui, sans-serif`;
      x.fillStyle = 'rgba(200,210,225,0.55)'; x.textBaseline = 'alphabetic';
      x.fillText('◂ ANTERIOR', sx(D.x0) + 10, sy(D.y0) - 10);
      const t = 'POSTERIOR ▸'; x.fillText(t, sx(D.x1) - 10 - x.measureText(t).width, sy(D.y0) - 10);
      x.fillText('▴ CRANIAL', sx(D.x0) + 10, sy(D.y1) + 18);
      const sbx = sx(D.x1) - 12 - mm(10), sby = sy(D.y1) + 16;
      x.fillRect(sbx, sby, mm(10), 2);
      x.fillText('10 mm', sbx, sby - 5);
    }

    // ---------- per frame ----------
    draw() {
      const c = this.ctx, w = this.w, H = w.heart, th = H.theta;
      this.frame++;
      c.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
      c.clearRect(0, 0, V.cw, V.ch);
      c.drawImage(this.under, 0, 0, V.cw, V.ch);
      c.save(); c.clip(this.domainP);
      const pulse = H.at(H.pulse, th), f = H.at(H.boneF, th);
      c.imageSmoothingEnabled = true;

      // marrow oxygen-saturation fields
      w.bones.forEach((bn) => {
        const bi = SP.bodies.indexOf(bn.b);
        c.save(); c.clip(this.bodyP[bi]);
        c.globalAlpha = 0.62 + 0.25 * U.clamp((f - 0.7) / 0.6, 0, 1);
        c.drawImage(bn.cv, sx(bn.x0), sy(bn.y0 + bn.ny * bn.dx), bn.nx * bn.dx * V.S, bn.ny * bn.dx * V.S);
        c.restore();
      });
      // disc fields
      w.discs.forEach((dc, di) => {
        if ((this.frame + di) % 2 === 0) dc.updateImage(w.mode);
        c.save(); c.clip(this.discP[di]);
        c.drawImage(dc.cv, sx(dc.x0), sy(dc.y0 + dc.ny * dc.dx), dc.nx * dc.dx * V.S, dc.ny * dc.dx * V.S);
        c.restore();
      });
      // CSF velocity bands (Womersley profile across the sac)
      const cs = w.csf, prof = cs.mid, colW = (cs.xb - cs.xa) / (cs.NS - 1);
      for (let s = 0; s < cs.NS - 1; s++) {
        const u = 0.5 * (prof[s] + prof[s + 1]), a = U.clamp(Math.abs(u) / 30, 0, 0.42);
        c.fillStyle = u > 0 ? `rgba(70,230,210,${a})` : `rgba(96,120,255,${a})`;
        c.fillRect(sx(cs.xa + s * colW) - 0.5, sy(D.y1), mm(colW) + 1, mm(D.y1 - D.y0));
      }

      c.drawImage(this.over, 0, 0, V.cw, V.ch);

      this.drawVessels(c, pulse, f);
      this.drawParticles(c);

      // selected disc outline
      const sel = this.discP[w.sel];
      if (sel) { c.setLineDash([mm(0.8), mm(0.8)]); c.strokeStyle = 'rgba(255,214,120,0.75)'; c.lineWidth = 1.5; c.stroke(sel); c.setLineDash([]); }
      c.restore();
      if (this.labels) c.drawImage(this.lab, 0, 0, V.cw, V.ch);
    }
    drawVessels(c, pulse, f) {
      const ao = this.w.aorta;
      // aorta lumen with pulsating posterior wall (~6 % diameter strain)
      const xw = SP.aortaPost + 0.55 * pulse;
      const pts = [[-18, 122], [xw, 122]];
      for (let y = 121; y >= ao.bottom(xw); y -= 1) pts.push([xw, y]);
      for (let xx = xw; xx >= -18; xx -= 0.5) pts.push([xx, ao.bottom(xx)]);
      const lumen = poly(pts);
      const lg = c.createLinearGradient(sx(-17), 0, sx(xw), 0);
      const k = 0.55 + 0.45 * pulse;
      lg.addColorStop(0, `rgb(${70 + 60 * k},${8 + 8 * k},${18 + 10 * k})`);
      lg.addColorStop(1, `rgb(${120 + 110 * k},${20 + 30 * k},${34 + 24 * k})`);
      c.fillStyle = lg; c.fill(lumen);
      c.strokeStyle = `rgba(235,190,185,${0.45 + 0.3 * pulse})`; c.lineWidth = mm(0.9); c.stroke(lumen);
      // arterial branches to the anterior cortex + median sacral artery
      c.lineCap = 'round';
      const art = (path, wdt) => {
        c.strokeStyle = `rgba(255,70,70,${0.15 + 0.25 * pulse})`; c.lineWidth = mm(wdt * 2.4); c.stroke(path);
        c.strokeStyle = `rgb(${190 + 60 * pulse},40,50)`; c.lineWidth = mm(wdt); c.stroke(path);
      };
      const msa = new Path2D(); msa.moveTo(sx(-7), sy(57)); msa.quadraticCurveTo(sx(-2.6), sy(54), sx(-2.6), sy(48)); msa.lineTo(sx(-2.6), sy(D.y0 - 2));
      art(msa, 0.7);
      for (const b of SP.bodies) {
        if (b.ghost || b.ym > D.y1) continue;
        const xa = SP.bodyAnt(b, b.ym) + 0.2;
        const p = new Path2D();
        if (b.ym > ao.bottom(SP.aortaPost) + 1) { p.moveTo(sx(xw), sy(b.ym + 1.5)); p.quadraticCurveTo(sx(-1.5), sy(b.ym + 1.2), sx(xa), sy(b.ym)); }
        else { p.moveTo(sx(-2.6), sy(b.ym + 2)); p.quadraticCurveTo(sx(-1.0), sy(b.ym + 0.4), sx(xa), sy(b.ym)); }
        art(p, 0.5);
        // inflow glows at the arterial inlets (equatorial + metaphyseal)
        for (const [yy, s] of [[b.ym, 1], [b.y0 + 5, 0.7], [b.y1 - 5, 0.7]]) {
          const gx = sx(SP.bodyAnt(b, yy) + 0.8), gy = sy(yy), rad = mm(2.2 * s * (0.6 + 0.5 * pulse));
          const gg = c.createRadialGradient(gx, gy, 0, gx, gy, rad);
          gg.addColorStop(0, `rgba(255,120,100,${0.55 * pulse * s})`); gg.addColorStop(1, 'rgba(255,80,80,0)');
          c.fillStyle = gg; c.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
        }
      }
      // venous plexus + basivertebral veins (cut through the posterior cortex)
      const vk = 0.85 + 0.15 * f;
      c.fillStyle = `rgb(${52 * vk},${22 * vk},${72 * vk})`;
      c.fillRect(sx(SP.plexus[0]), sy(D.y1), mm(SP.plexus[1] - SP.plexus[0]), mm(D.y1 - D.y0));
      for (const b of SP.bodies) {
        if (b.ghost) continue;
        const x0 = SP.bodyPost(b, b.ym) - 1.4;
        c.beginPath(); c.roundRect(sx(x0), sy(b.ym + 1.6), mm(SP.plexus[0] - x0 + 0.3), mm(3.2), mm(1)); c.fill();
      }
      c.strokeStyle = 'rgba(150,110,190,0.35)'; c.lineWidth = mm(0.2);
      c.strokeRect(sx(SP.plexus[0]), sy(D.y1 + 1), mm(SP.plexus[1] - SP.plexus[0]), mm(D.y1 - D.y0 + 2));
    }
    drawParticles(c) {
      const w = this.w, r = mm(0.3);
      // aortic streaks
      const ao = w.aorta, sl = U.clamp(ao.v * 0.03, 1.5, 22);
      c.strokeStyle = 'rgba(255,150,140,0.42)'; c.lineWidth = Math.max(1, mm(0.22)); c.beginPath();
      for (const p of ao.parts) {
        if (p.x > SP.aortaPost - 0.4) continue;
        const ytop = Math.min(p.y + sl, 122);
        c.moveTo(sx(p.x), sy(p.y)); c.lineTo(sx(p.x), sy(ytop));
      }
      c.stroke();
      // marrow blood parcels, coloured by oxygen saturation
      // streaks: where each parcel will be in the next 2.5 s (local Darcy velocity × pulsatility)
      const fNow = w.heart.at(w.heart.boneF, w.heart.theta), vv = [0, 0];
      c.lineWidth = Math.max(1, mm(0.22)); c.strokeStyle = 'rgba(255,190,170,0.38)'; c.beginPath();
      for (const bn of w.bones) for (const p of bn.parts) {
        if (p.mode !== 0) continue;
        bn.sampleV(p.x, p.y, vv);
        const L = 2.5 * fNow;
        c.moveTo(sx(p.x), sy(p.y)); c.lineTo(sx(p.x + vv[0] * L), sy(p.y + vv[1] * L));
      }
      c.stroke();
      const pal = SP.so2Bright, rr = Math.max(1.6, mm(0.34));
      c.lineWidth = Math.max(0.8, mm(0.12)); c.strokeStyle = 'rgba(20,4,10,0.75)';
      for (const bn of w.bones) {
        for (const p of bn.parts) {
          const t = SP.so2T(bn.so2(p.age));
          c.globalAlpha = p.mode === 2 ? p.a : 1;
          c.fillStyle = pal[(U.clamp(t, 0, 1) * 47) | 0];
          c.beginPath(); c.arc(sx(p.x), sy(p.y), rr, 0, Math.PI * 2); c.fill(); c.stroke();
        }
      }
      c.globalAlpha = 1;
      // CSF tracers with short trails
      const cs = w.csf;
      c.lineWidth = Math.max(1, mm(0.16)); c.strokeStyle = 'rgba(150,230,255,0.35)'; c.beginPath();
      for (const p of cs.parts) {
        const L = p.hx.length;
        for (let i = 1; i <= L; i++) {
          const j = (p.hi + i) % L;
          i === 1 ? c.moveTo(sx(p.hx[j]), sy(p.hy[j])) : c.lineTo(sx(p.hx[j]), sy(p.hy[j]));
        }
      }
      c.stroke();
      c.fillStyle = 'rgba(205,245,255,0.9)';
      const pr = Math.max(1, mm(0.17));
      for (const p of cs.parts) c.fillRect(sx(p.x) - pr, sy(p.y) - pr, pr * 2, pr * 2);
      // glucose tracers in the discs
      const gr = Math.max(0.8, mm(0.14));
      for (let di = 0; di < w.discs.length; di++) {
        const dc = w.discs[di];
        c.save(); c.clip(this.discP[di]);
        c.fillStyle = 'rgba(255,246,200,0.85)';
        for (const p of dc.parts) c.fillRect(sx(p.x) - gr, sy(p.y) - gr, gr * 2, gr * 2);
        c.restore();
      }
    }
  };
})();
