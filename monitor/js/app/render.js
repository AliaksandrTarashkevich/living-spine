'use strict';
// Plate + physics overlays inside the viewport. Everything is computed in mm, mapped to plate
// pixels by the calibration, then to the screen by the camera.
(function () {
  const U = window.U, V4 = window.V4;
  const COL = {
    cran: [255, 150, 64],  // phase-contrast convention used here: cranial = warm
    caud: [64, 190, 255],  // caudal = cold
    cyan: '#5fe3d0', dim: 'rgba(170,200,210,0.55)', text: '#d7e6ea', warn: '#ffb347',
  };
  V4.COL = COL;

  V4.Renderer = class {
    constructor(ctx, cal, plate, story, shared) {
      this.ctx = ctx; this.cal = cal; this.story = story; this.S = shared; this.vp = story.vp;
      this.levels = [plate]; // mip chain: each level half the previous
      let c = plate;
      while (c.width > 700) {
        const n = document.createElement('canvas'); n.width = Math.round(c.width / 2); n.height = Math.round(c.height / 2);
        const g = n.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, n.width, n.height);
        this.levels.push(n); c = n;
      }
      this.thumb = this.levels[this.levels.length - 1];
      this.buildGrids();
    }
    // cache plate-pixel corner grids for the disc and the marrow fields (static geometry)
    buildGrids() {
      const cal = this.cal, grid = (x0, y0, dx, nx, ny) => {
        const g = new Float32Array((nx + 1) * (ny + 1) * 2), o = [0, 0];
        for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { cal.toPx(x0 + i * dx, y0 + j * dx, o); const k = (j * (nx + 1) + i) * 2; g[k] = o[0]; g[k + 1] = o[1]; }
        return g;
      };
      const d = this.S.disc;
      this.discGrid = grid(d.x0, d.y0, d.dx, d.nx, d.ny);
      this.boneGrids = this.S.bones.map((b) => grid(b.x0, b.y0, b.dx, b.nx, b.ny));
    }
    setCamera(cam) {
      this.cam = cam;
      this.vcx = this.vp.x + this.vp.w / 2; this.vcy = this.vp.y + this.vp.h / 2;
    }
    pxToScreen(px, py, out = [0, 0]) { out[0] = this.vcx + (px - this.cam.cx) * this.cam.s; out[1] = this.vcy + (py - this.cam.cy) * this.cam.s; return out; }
    mm(x, y, out = [0, 0]) { this.cal.toPx(x, y, out); return this.pxToScreen(out[0], out[1], out); }
    screenPxPerMM(x, y) { return this.cal.scaleAt(x, y) * this.cam.s; }
    centreMM() { return this.cal.toMM(this.cam.cx, this.cam.cy); }
    inView(sx, sy, m = 0) { const v = this.vp; return sx > v.x + m && sx < v.x + v.w - m && sy > v.y + m && sy < v.y + v.h - m; }

    drawPlate() {
      const ctx = this.ctx, { s, cx, cy } = this.cam;
      let L = 0; while (L < this.levels.length - 1 && s <= 1 / Math.pow(2, L + 1) * 1.15) L++;
      const img = this.levels[L], k = this.cal.plateW / img.width;
      ctx.save();
      ctx.beginPath(); ctx.rect(this.vp.x, this.vp.y, this.vp.w, this.vp.h); ctx.clip();
      ctx.fillStyle = '#000'; ctx.fillRect(this.vp.x, this.vp.y, this.vp.w, this.vp.h);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.setTransform(s * k, 0, 0, s * k, this.vcx - cx * s, this.vcy - cy * s);
      ctx.drawImage(img, 0, 0);
      ctx.restore();
    }

    // ---------- CSF ----------
    drawCSF(world, alpha) {
      if (alpha <= 0.01) return;
      const ctx = this.ctx, csf = world.csf, canal = this.cal.canal, pm = this.screenPxPerMM(46, 56);
      const lw = U.clamp(0.075 * pm, 0.7, 2.2), o = [0, 0], q = [0, 0];
      ctx.save(); this.clip(); ctx.lineCap = 'round';
      for (const p of csf.parts) {
        const y0 = p.hy[p.hi], x0 = canal.x(p.xi, y0);
        this.mm(x0, y0, o);
        if (!this.inView(o[0], o[1], -20)) continue;
        const sp = Math.abs(p.u), a = alpha * U.clamp(0.25 + sp / 14, 0.25, 1);
        const c = p.u >= 0 ? COL.cran : COL.caud, b = U.clamp(sp / 22, 0, 1);
        const r = Math.round(c[0] + (255 - c[0]) * b * 0.5), g = Math.round(c[1] + (255 - c[1]) * b * 0.5), bl = Math.round(c[2] + (255 - c[2]) * b * 0.5);
        ctx.strokeStyle = `rgba(${r},${g},${bl},${a * 0.75})`; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(o[0], o[1]);
        const n = p.hy.length;
        for (let k = 1; k < n; k += 2) { const yy = p.hy[(p.hi - k + n) % n]; this.mm(canal.x(p.xi, yy), yy, q); ctx.lineTo(q[0], q[1]); }
        ctx.stroke();
        ctx.fillStyle = `rgba(${r},${g},${bl},${a})`;
        ctx.beginPath(); ctx.arc(o[0], o[1], lw * 0.9, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
    // Womersley profile drawn across the canal at height y: displacement-scaled velocity curve
    drawProfile(y, alpha, label) {
      const ctx = this.ctx, csf = this.world.csf, canal = this.cal.canal, st = csf.stats(y), o = [0, 0];
      const k = 0.11; // s: the curve is the distance travelled in 110 ms
      ctx.save(); this.clip();
      // caliper across the CSF space
      const A = this.mm(canal.a(y), y), P = this.mm(canal.p(y), y);
      ctx.strokeStyle = `rgba(215,230,234,${0.5 * alpha})`; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(P[0], P[1]); ctx.stroke(); ctx.setLineDash([]);
      for (const E of [A, P]) { ctx.beginPath(); ctx.moveTo(E[0], E[1] - 5); ctx.lineTo(E[0], E[1] + 5); ctx.stroke(); }
      ctx.beginPath();
      for (let s = 0; s < csf.NS; s++) {
        const xi = -1 + (2 * s) / (csf.NS - 1);
        this.mm(canal.x(xi, y), y + st.profile[s] * k, o);
        s ? ctx.lineTo(o[0], o[1]) : ctx.moveTo(o[0], o[1]);
      }
      const c = st.centre >= 0 ? COL.cran : COL.caud;
      ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${alpha})`; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.restore();
      if (label) {
        const txt = `Ø ${st.d.toFixed(1)} mm   ${Math.abs(st.centre).toFixed(1)} mm/s ${st.centre >= 0 ? '▲' : '▼'}`;
        this.tag(P[0] + 10, P[1] - 8, txt, alpha, st.centre >= 0 ? '#ffb27a' : '#8fd6ff');
      }
      return st;
    }
    tag(x, y, txt, alpha, col = COL.text) {
      const ctx = this.ctx; ctx.save(); ctx.globalAlpha = alpha;
      ctx.font = '600 11px Menlo, monospace'; const w = ctx.measureText(txt).width + 10;
      x = Math.min(x, this.vp.x + this.vp.w - w - 40);
      ctx.fillStyle = 'rgba(4,10,14,0.82)'; ctx.fillRect(x, y - 9, w, 17);
      ctx.strokeStyle = 'rgba(95,227,208,0.35)'; ctx.strokeRect(x + 0.5, y - 8.5, w - 1, 16);
      ctx.fillStyle = col; ctx.textBaseline = 'middle'; ctx.fillText(txt, x + 5, y);
      ctx.restore();
    }
    drawCanalWalls(alpha) {
      if (alpha <= 0.01) return;
      const ctx = this.ctx, canal = this.cal.canal, o = [0, 0];
      ctx.save(); this.clip(); ctx.strokeStyle = `rgba(95,227,208,${0.55 * alpha})`; ctx.lineWidth = 1.2; ctx.setLineDash([6, 4]);
      for (const f of [canal.a, canal.p]) {
        ctx.beginPath();
        for (let y = canal.yTop, i = 0; y >= canal.yBot; y -= 0.5, i++) { this.mm(f(y), y, o); i ? ctx.lineTo(o[0], o[1]) : ctx.moveTo(o[0], o[1]); }
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---------- marrow ----------
    drawBlood(world, alpha, fieldAlpha) {
      const ctx = this.ctx, o = [0, 0], q = [0, 0];
      ctx.save(); this.clip();
      if (fieldAlpha > 0.01) this.S.bones.forEach((b, i) => this.drawWarped(b.cv, this.boneGrids[i], b.nx, b.ny, fieldAlpha, 4));
      if (alpha <= 0.01) { ctx.restore(); return; }
      const pm = this.screenPxPerMM(17, 56), lw = U.clamp(0.09 * pm, 0.8, 2.4);
      ctx.lineCap = 'round';
      for (const b of world.bones) for (const p of b.parts) {
        if (p.a !== undefined && p.a <= 0.02) continue;
        this.mm(p.x, p.y, o);
        if (!this.inView(o[0], o[1], -10)) continue;
        const so2 = p.mode === 0 ? b.so2(p.age) : 0.72;
        const ci = Math.round(U.clamp(SP.so2T(so2), 0, 1) * 47);
        const a = alpha * (p.a ?? 1);
        ctx.globalAlpha = a * 0.7; ctx.strokeStyle = SP.so2Bright[ci]; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(o[0], o[1]);
        const n = p.hx.length;
        for (let k = 1; k < n; k += 2) { const j = (p.hi - k + n) % n; this.mm(p.hx[j], p.hy[j], q); ctx.lineTo(q[0], q[1]); }
        ctx.stroke();
        ctx.globalAlpha = a; ctx.fillStyle = SP.so2Bright[ci];
        ctx.beginPath(); ctx.arc(o[0], o[1], lw * 1.1, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
    // a field image (one pixel per grid cell, rows flipped so +y is up) drawn through the cached
    // TPS corner grid as small affine-mapped triangles, so it is smooth and follows the plate
    drawWarped(img, grid, nx, ny, alpha, P = 3) {
      // triangles go opaque onto an offscreen layer (so overlapping seams don't double up),
      // then the layer is composited once with the requested alpha
      if (!this.off) { this.off = document.createElement('canvas'); this.off.width = V4.LAYOUT.W; this.off.height = V4.LAYOUT.H; this.offCtx = this.off.getContext('2d'); }
      const ctx = this.offCtx, W = nx + 1, s = this.cam.s, ox = this.vcx - this.cam.cx * s, oy = this.vcy - this.cam.cy * s;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.off.width, this.off.height);
      const S = (i, j) => { const k = (j * W + i) * 2; return [ox + grid[k] * s, oy + grid[k + 1] * s]; };
      ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      const tri = (p, q) => { // p: screen pts, q: image pts
        const [[x0, y0], [x1, y1], [x2, y2]] = p, [[u0, v0], [u1, v1], [u2, v2]] = q;
        const den = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0); if (Math.abs(den) < 1e-9) return;
        const a = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / den, c = ((x2 - x0) * (u1 - u0) - (x1 - x0) * (u2 - u0)) / den;
        const b = ((y1 - y0) * (v2 - v0) - (y2 - y0) * (v1 - v0)) / den, d = ((y2 - y0) * (u1 - u0) - (y1 - y0) * (u2 - u0)) / den;
        const e = x0 - a * u0 - c * v0, f = y0 - b * u0 - d * v0;
        const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, g = (x, y) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; return [x + (dx / l) * 0.7, y + (dy / l) * 0.7]; };
        ctx.save(); ctx.beginPath(); ctx.moveTo(...g(x0, y0)); ctx.lineTo(...g(x1, y1)); ctx.lineTo(...g(x2, y2)); ctx.closePath(); ctx.clip();
        ctx.setTransform(a, b, c, d, e, f); ctx.drawImage(img, 0, 0); ctx.restore();
      };
      for (let j0 = 0; j0 < ny; j0 += P) for (let i0 = 0; i0 < nx; i0 += P) {
        const i1 = Math.min(nx, i0 + P), j1 = Math.min(ny, j0 + P);
        const a = S(i0, j0), b = S(i1, j0), c = S(i1, j1), d = S(i0, j1);
        const v = this.vp; if (Math.max(a[0], b[0], c[0], d[0]) < v.x || Math.min(a[0], b[0], c[0], d[0]) > v.x + v.w || Math.max(a[1], b[1], c[1], d[1]) < v.y || Math.min(a[1], b[1], c[1], d[1]) > v.y + v.h) continue;
        const A = [i0, ny - j0], B = [i1, ny - j0], C = [i1, ny - j1], D = [i0, ny - j1];
        tri([a, b, c], [A, B, C]); tri([a, c, d], [A, C, D]);
      }
      ctx.restore();
      const m = this.ctx; m.save(); m.globalAlpha = alpha; m.drawImage(this.off, 0, 0); m.restore();
    }
    // filled cell field through the cached corner grid, quantised to 48 colours
    drawField(grid, nx, ny, val, lut, alpha) {
      const ctx = this.ctx, buckets = Array.from({ length: 48 }, () => []);
      const W = nx + 1, s = this.cam.s, ox = this.vcx - this.cam.cx * s, oy = this.vcy - this.cam.cy * s;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const v = val(j * nx + i); if (v < 0) continue;
        buckets[Math.round(v * 47)].push(j * W + i);
      }
      ctx.save(); ctx.globalAlpha = alpha;
      buckets.forEach((cells, ci) => {
        if (!cells.length) return;
        const c = U.mapCSS(lut, ci / 47); ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = 0.6;
        ctx.beginPath();
        for (const k of cells) {
          const a = k * 2, b = (k + 1) * 2, cc = (k + W + 1) * 2, d = (k + W) * 2;
          ctx.moveTo(ox + grid[a] * s, oy + grid[a + 1] * s); ctx.lineTo(ox + grid[b] * s, oy + grid[b + 1] * s);
          ctx.lineTo(ox + grid[cc] * s, oy + grid[cc + 1] * s); ctx.lineTo(ox + grid[d] * s, oy + grid[d + 1] * s); ctx.closePath();
        }
        ctx.fill(); ctx.stroke();
      });
      ctx.restore();
    }
    drawVeinFlow(world, alpha) { // label the drainage speed at the foramen of the body in frame
      if (alpha <= 0.01) return null;
      const b = world.bones[1], st = this.boneStats(b);
      const f = this.S.boneF(this.t), A = this.mm(SP.W + 0.5, b.b.ym);
      this.tag(A[0] + 16, A[1] - 26, `BASIVERTEBRAL V. → ${(st.vOut * f).toFixed(1)} mm/s`, alpha, '#ff8f8f');
      return st;
    }
    boneStats(b) {
      if (b._st) return b._st;
      const sp = [];
      for (let k = 0; k < b.nx * b.ny; k++) if (b.mask[k] && !b.sink[k]) sp.push(Math.hypot(b.vx[k], b.vy[k]));
      sp.sort((x, y) => x - y);
      let vOut = 0; // mean speed in the foramen channel
      for (let k = 0, n = 0; k < b.nx * b.ny; k++) if (b.sink[k]) { vOut = (vOut * n + Math.hypot(b.vx[k], b.vy[k])) / ++n; }
      return (b._st = { p10: sp[Math.floor(sp.length * 0.1)], p50: sp[Math.floor(sp.length * 0.5)], p99: sp[Math.floor(sp.length * 0.99)], vOut });
    }

    // ---------- disc ----------
    drawDisc(world, field, alpha) {
      if (alpha <= 0.01 || !field) return;
      const d = this.S.disc, M = SP.discMaps.glucose;
      this.ctx.save(); this.clip();
      if (this._dfH !== field.hours) { const D = Object.create(d); D.g = field.g; D.o = field.o; D.l = field.l; D.updateImage('glucose'); this._dfH = field.hours; }
      this.drawWarped(d.cv, this.discGrid, d.nx, d.ny, 0.8 * alpha, 3);
      // glucose walkers
      const ctx = this.ctx, o = [0, 0], pm = this.screenPxPerMM(17, 73);
      ctx.fillStyle = `rgba(255,250,225,${0.85 * alpha})`;
      for (const p of world.disc.parts) { this.mm(p.x, p.y, o); ctx.beginPath(); ctx.arc(o[0], o[1], U.clamp(0.07 * pm, 0.8, 1.8), 0, 7); ctx.fill(); }
      // 2 mM glucose fronts on the centre column, from the cranial and the caudal endplate
      const nuc = SP.nucleus(d.d), top = SP.discHigh(d.d, nuc.xc), bot = SP.discLow(d.d, nuc.xc);
      const ends = [];
      for (const yF of [top - field.front[0], bot + field.front[1]]) {
        const L = this.mm(nuc.xc - 6, yF), R = this.mm(nuc.xc + 6, yF);
        ctx.strokeStyle = `rgba(253,227,154,${0.95 * alpha})`; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(L[0], L[1]); ctx.lineTo(R[0], R[1]); ctx.stroke(); ctx.setLineDash([]);
        ends.push(R);
      }
      // the column the fronts are measured on
      const T = this.mm(nuc.xc, top), B = this.mm(nuc.xc, bot);
      ctx.strokeStyle = `rgba(253,227,154,${0.35 * alpha})`; ctx.beginPath(); ctx.moveTo(T[0], T[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
      ctx.restore();
      this.tag(ends[0][0] + 8, ends[0][1] - 10, `${V4.FRONT_MM} mM FRONT ↓ ${field.front[0].toFixed(1)} mm`, alpha, '#fde39a');
      this.tag(ends[1][0] + 8, ends[1][1] + 10, `${V4.FRONT_MM} mM FRONT ↑ ${field.front[1].toFixed(1)} mm`, alpha, '#fde39a');
    }

    // ---------- muscle ----------
    drawMuscle(world, alpha) {
      if (!world.muscle || alpha <= 0.01) return;
      const ctx = this.ctx, o = [0, 0], q = [0, 0], pm = this.screenPxPerMM(100, 56), lw = U.clamp(0.08 * pm, 0.7, 1.8);
      ctx.save(); this.clip(); ctx.lineCap = 'round';
      const M = world.muscle;
      ctx.beginPath(); M.poly.forEach(([x, y], i) => { this.mm(x, y, o); i ? ctx.lineTo(o[0], o[1]) : ctx.moveTo(o[0], o[1]); }); ctx.closePath(); ctx.clip();
      ctx.strokeStyle = `rgba(255,140,150,${0.1 * alpha})`; ctx.lineWidth = 1; // capillary threads
      for (const th of M.threads) { const a = M.at(th.n, M.d0), b = M.at(th.n, M.d1); this.mm(a[0], a[1], o); this.mm(b[0], b[1], q); ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
      for (const p of M.parts) {
        const j1 = (p.hi + 1) % 8; // oldest sample, ~1.4 s ago
        this.mm(p.x, p.y, o); this.mm(p.hx[j1], p.hy[j1], q);
        if (!this.inView(o[0], o[1], -10)) continue;
        ctx.strokeStyle = `rgba(255,120,130,${0.55 * alpha})`; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(o[0], o[1]); ctx.stroke();
        ctx.fillStyle = `rgba(255,190,190,${0.9 * alpha})`; ctx.beginPath(); ctx.arc(o[0], o[1], lw, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
    clip() { const v = this.vp; this.ctx.beginPath(); this.ctx.rect(v.x, v.y, v.w, v.h); this.ctx.clip(); }

    // ---------- leader-line labels (only for what is in frame) ----------
    drawLabels(list, sceneId) {
      const ctx = this.ctx, placed = [], v = this.vp;
      ctx.save(); ctx.font = '600 10px Menlo, monospace'; ctx.textBaseline = 'middle';
      for (const L of list) {
        if (L.scene && !L.scene.includes(sceneId)) continue;
        const A = this.mm(L.at[0], L.at[1]);
        const edge = Math.min(A[0] - v.x, v.x + v.w - A[0], A[1] - v.y, v.y + v.h - A[1]);
        const a = U.smooth(30, 90, edge) * (L.alpha ?? 1);
        if (a <= 0.02) continue;
        const txt = typeof L.text === 'function' ? L.text() : L.text, w = ctx.measureText(txt).width + 12;
        let best = null;
        for (const [dx, dy] of [L.off, [L.off[0], -L.off[1]], [-L.off[0], L.off[1]], [-L.off[0], -L.off[1]]]) {
          let bx = A[0] + dx - (dx < 0 ? w : 0), by = A[1] + dy - 8;
          bx = U.clamp(bx, v.x + 34, v.x + v.w - w - 34); by = U.clamp(by, v.y + 40, v.y + v.h - 56);
          const box = [bx, by, w, 16];
          if (!placed.some((p) => box[0] < p[0] + p[2] + 4 && box[0] + box[2] + 4 > p[0] && box[1] < p[1] + p[3] + 3 && box[1] + box[3] + 3 > p[1])) { best = box; break; }
        }
        if (!best) continue;
        placed.push(best);
        const [bx, by] = best, ex = bx + (bx + w / 2 < A[0] ? w : 0), ey = by + 8;
        ctx.globalAlpha = a;
        ctx.strokeStyle = 'rgba(215,230,234,0.85)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.fillStyle = '#e9f3f5'; ctx.beginPath(); ctx.arc(A[0], A[1], 2.4, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(4,10,14,0.84)'; ctx.fillRect(bx, by, w, 16);
        ctx.fillStyle = L.col || COL.text; ctx.fillText(txt, bx + 6, by + 8.5);
      }
      ctx.restore();
    }
  };
})();
