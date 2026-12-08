'use strict';
// Living texture: a generated clip (cleanest window chosen by tools/flow.mjs, prepared by
// tools/prep-clip.mjs) drawn under the overlays, registered to the plate.
//  - loop length L = 30/n s, so the 30 s film stays seamless; the last `fade` s cross-fade into
//    the first frames (out(t) = S(t+f), blended with S(t+f−L) near the end)
//  - clip fps (often 24) → 30 fps by blending the two neighbouring clip frames
//  - the clip only has ~1080 px of width, so it is shown where it stays sharp (wide shot and
//    pull-backs) and hands over to the full-resolution still plate on the push-ins
(function () {
  const U = window.U, V4 = window.V4;
  V4.Clip = class {
    constructor(meta, base) {
      this.m = meta; this.base = base; this.cache = new Map(); this.order = [];
      this.off = document.createElement('canvas'); this.off.width = meta.size[0]; this.off.height = meta.size[1];
      this.octx = this.off.getContext('2d');
    }
    async img(i) {
      i = U.clamp(i, 0, this.m.frames - 1);
      if (this.cache.has(i)) return this.cache.get(i);
      const p = fetch(`${this.base}/${String(i + 1).padStart(4, '0')}.jpg`).then((r) => r.blob()).then((b) => createImageBitmap(b));
      this.cache.set(i, p); this.order.push(i);
      while (this.order.length > 24) { const k = this.order.shift(); const old = this.cache.get(k); this.cache.delete(k); old.then((bm) => bm.close && bm.close()); }
      return p;
    }
    // frame indices and weights for film time t
    sources(t) {
      const { loop: L, fade: f, fps } = this.m, tl = ((t % L) + L) % L;
      const parts = tl < L - f ? [[tl + f, 1]] : (() => { const w = (tl - (L - f)) / f; return [[tl + f, 1 - w], [tl + f - L, w]]; })();
      const out = [];
      for (const [tau, wt] of parts) { const x = tau * fps, i0 = Math.floor(x), a = x - i0; out.push([i0, wt * (1 - a)], [i0 + 1, wt * a]); }
      return out.filter(([, w]) => w > 1e-3);
    }
    async prepare(t) {
      const src = this.sources(t);
      const imgs = await Promise.all(src.map(([i]) => this.img(i)));
      // weighted average by running alpha blending: after k frames the canvas holds Σwᵢ·Iᵢ / Σwᵢ
      const g = this.octx; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.clearRect(0, 0, this.off.width, this.off.height);
      let acc = 0;
      src.forEach(([, w], k) => { acc += w; g.globalAlpha = w / acc; g.drawImage(imgs[k], 0, 0, this.off.width, this.off.height); });
      g.globalAlpha = 1;
      // feather the clip edges so it melts into the plate underneath
      g.globalCompositeOperation = 'destination-out';
      const W = this.off.width, H = this.off.height, F = 28;
      for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, F, 0, 0, 0, F, H], [W, 0, W - F, 0, W - F, 0, F, H], [0, 0, 0, F, 0, 0, W, F], [0, H, 0, H - F, 0, H - F, W, F]]) {
        const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(rx, ry, rw, rh);
      }
      g.globalCompositeOperation = 'source-over';
      this.ready = t;
    }
    // how sharp the clip is at the current camera: screen px per clip px
    alphaFor(cam) { const spc = cam.s / this.m.scale; return 1 - U.smooth(1.15, 1.7, spc); }
    draw(R, alpha) {
      if (alpha <= 0.01) return;
      const ctx = R.ctx, { s, cx, cy } = R.cam, sc = this.m.scale, [sx, sy] = this.m.shift;
      ctx.save(); R.clip();
      ctx.globalAlpha = alpha; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      // extracted px c = sc·p + shift  →  screen = vc + ((c − shift)/sc − cam)·s
      ctx.setTransform(s / sc, 0, 0, s / sc, R.vcx - (sx / sc + cx) * s, R.vcy - (sy / sc + cy) * s);
      ctx.drawImage(this.off, 0, 0);
      ctx.restore();
    }
  };
})();
