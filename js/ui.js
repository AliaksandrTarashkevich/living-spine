'use strict';
// Side panel: bedside-style monitor, Womersley profile plot, controls, readouts, hover probe.
(function () {
  const U = window.U;
  const $ = (id) => document.getElementById(id);
  const SPD_MAX_LOG = 3.9; // slider 0..1000 -> 1× .. ~8000×
  const spdFrom = (v) => Math.pow(10, (v / 1000) * SPD_MAX_LOG);
  const spdTo = (s) => Math.round((Math.log10(s) / SPD_MAX_LOG) * 1000);

  function hidpi(cv) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), r = cv.getBoundingClientRect();
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(cv.getAttribute('height') * dpr);
    cv.style.height = cv.getAttribute('height') + 'px';
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { x, w: r.width, h: +cv.getAttribute('height') };
  }
  const gradCSS = (lut) => `linear-gradient(90deg, ${lut.stops.map(([t, c]) => `${c} ${t * 100}%`).join(', ')})`;

  SP.UI = class {
    constructor(world, renderer) {
      this.w = world; this.R = renderer; this.acc = 0;
      this.mon = hidpi($('monitor')); this.pro = hidpi($('profile'));
      this.cols = Math.floor(this.mon.w);
      this.buf = { ecg: new Float32Array(this.cols).fill(NaN), abp: new Float32Array(this.cols).fill(NaN), csf: new Float32Array(this.cols).fill(NaN) };
      this.head = 0; this.colAcc = 0; this.window = 6; this.lastTheta = world.heart.theta;
      $('so2bar').style.background = gradCSS(SP.so2Map);
      this.bind();
      this.setMode(world.mode);
      this.refreshHeart();
    }
    bind() {
      const w = this.w;
      $('hr').addEventListener('input', (e) => {
        w.heart.setHR(+e.target.value); w.csf.build(); this.refreshHeart();
      });
      $('pause').onclick = () => { w.paused = !w.paused; $('pause').classList.toggle('on', w.paused); $('pause').firstChild.textContent = w.paused ? 'Play ' : 'Pause '; };
      $('slow').onclick = () => { w.slow = !w.slow; $('slow').classList.toggle('on', w.slow); };
      $('labels').onclick = () => { this.R.labels = !this.R.labels; $('labels').classList.toggle('on', this.R.labels); };
      window.addEventListener('keydown', (e) => {
        if (e.code === 'Space') { e.preventDefault(); $('pause').onclick(); }
        if (e.key === 'l' || e.key === 'L') $('labels').onclick();
        if (e.key === 's' || e.key === 'S') $('slow').onclick();
      });
      $('modes').addEventListener('click', (e) => { const m = e.target.dataset && e.target.dataset.mode; if (m) this.setMode(m); });
      const spd = $('spd');
      spd.value = spdTo(w.discSpeed);
      spd.addEventListener('input', () => { w.discSpeed = spdFrom(+spd.value); this.spdLabel(); });
      this.spdLabel();
      $('perm').addEventListener('input', (e) => {
        const p = +e.target.value / 100; $('permVal').textContent = `${e.target.value} %`;
        w.discs.forEach((d) => d.setPerm(p));
      });
      $('restart').onclick = () => { w.discs.forEach((d) => d.reset()); w.turbo = 0; };
      $('steady').onclick = () => { w.turbo = Math.max(...w.discs.map((d) => d.time)) + 30 * 3600; };
      const cv = this.R.cv;
      cv.addEventListener('mousemove', (e) => this.probe(e));
      cv.addEventListener('mouseleave', () => ($('tip').hidden = true));
      cv.addEventListener('click', (e) => {
        const r = cv.getBoundingClientRect(), x = SP.wx(e.clientX - r.left), y = SP.wy(e.clientY - r.top);
        const i = SP.discs.findIndex((d) => SP.inDisc(d, x, y));
        if (i >= 0) { w.sel = i; this.readouts(true); }
      });
      window.addEventListener('resize', () => {
        this.mon = hidpi($('monitor')); this.pro = hidpi($('profile'));
      });
    }
    spdLabel() {
      const s = this.w.discSpeed;
      const per = s >= 60 ? `1 s = ${s >= 3600 ? (s / 3600).toFixed(1) + ' h' : Math.round(s / 60) + ' min'}` : 'near real time';
      $('spdVal').textContent = `${s >= 100 ? Math.round(s / 10) * 10 : Math.round(s)}×  ·  ${per}`;
    }
    setMode(m) {
      this.w.mode = m;
      for (const b of $('modes').children) b.classList.toggle('on', b.dataset.mode === m);
      const M = SP.discMaps[m];
      $('discbar').style.background = gradCSS(M.lut);
      if (m === 'risk') { $('legLo').textContent = 'lethal'; $('legHi').textContent = 'safe'; }
      else if (m === 'ph') { $('legLo').textContent = '6.4'; $('legHi').textContent = '7.3'; }
      else { $('legLo').textContent = `${M.lo}`; $('legHi').textContent = `${M.hi} ${M.unit}`; }
    }
    refreshHeart() {
      const H = this.w.heart, cs = this.w.csf;
      $('hrVal').textContent = `${H.hr} bpm`;
      $('bp').textContent = `${Math.round(H.sys)}/${Math.round(H.dia)}`;
      $('map').textContent = `${Math.round(H.map)} mmHg`;
      $('co').textContent = `${H.co.toFixed(1)} L/min`;
      $('alpha').textContent = cs.alpha.toFixed(1);
      $('delta').textContent = `${cs.delta.toFixed(2)} mm`;
      $('sv').textContent = `${H.csfSV.toFixed(2)} mL`;
      const b = this.w.bones[1];
      $('mtt').textContent = `${b.outletAge.toFixed(1)} s`;
    }
    tick(dtr) {
      // sweep monitor: fill the columns covered by this frame
      const H = this.w.heart, th1 = H.theta;
      let dth = th1 - this.lastTheta; if (dth < 0) dth += 1;
      this.colAcc += (dtr / this.window) * this.cols;
      const n = Math.floor(this.colAcc); this.colAcc -= n;
      for (let c = 1; c <= n; c++) {
        const th = this.lastTheta + (dth * c) / n;
        const i = (this.head + c) % this.cols;
        this.buf.ecg[i] = H.at(H.ecg, th);
        this.buf.abp[i] = H.at(H.paL, th);
        this.buf.csf[i] = (H.at(H.csfU, th - (SP.domain.y1 - 70) / 4500 / H.T) * H.csfArea) / 1000;
      }
      this.head = (this.head + n) % this.cols;
      this.lastTheta = th1;
      this.acc += dtr;
    }
    draw() {
      this.drawMonitor(); this.drawProfile();
      const H = this.w.heart, k = Math.max(0, H.at(H.ecg, H.theta));
      if (!this.dot) this.dot = document.querySelector('.heart .dot');
      this.dot.style.transform = `scale(${1 + 0.9 * k})`;
      if (this.frame === undefined) this.frame = 0;
      if (this.frame++ % 8 === 0) this.readouts();
    }
    drawMonitor() {
      const { x, w, h } = this.mon, H = this.w.heart, cols = this.cols;
      x.clearRect(0, 0, w, h);
      const bands = [
        { k: 'ecg', lo: -0.45, hi: 1.15, col: '#4ade80', name: 'ECG II' },
        { k: 'abp', lo: 60, hi: 135, col: '#ff6b6b', name: `ABP lumbar  ${Math.round(H.sys)}/${Math.round(H.dia)} mmHg` },
        { k: 'csf', lo: -2.0, hi: 1.6, col: '#5fe0f0', name: 'CSF flow L3–L4  mL/s  (+ cranial)' },
      ];
      const bh = h / 3;
      x.font = '10px ui-sans-serif, system-ui, sans-serif'; x.textBaseline = 'top';
      bands.forEach((b, bi) => {
        const y0 = bi * bh, mapY = (v) => y0 + bh - 6 - ((v - b.lo) / (b.hi - b.lo)) * (bh - 14);
        x.strokeStyle = 'rgba(255,255,255,0.05)'; x.lineWidth = 1;
        x.beginPath(); x.moveTo(0, y0 + bh - 0.5); x.lineTo(w, y0 + bh - 0.5); x.stroke();
        if (b.k === 'csf') { x.setLineDash([3, 4]); x.beginPath(); x.moveTo(0, mapY(0)); x.lineTo(w, mapY(0)); x.stroke(); x.setLineDash([]); }
        x.strokeStyle = b.col; x.lineWidth = 1.6; x.lineJoin = 'round'; x.shadowColor = b.col; x.shadowBlur = 6;
        x.beginPath();
        let pen = false;
        for (let i = 0; i < cols; i++) {
          const gap = (i - this.head + cols) % cols;
          const v = this.buf[b.k][i];
          if (gap > 0 && gap < 14 || isNaN(v)) { pen = false; continue; }
          const px = (i / cols) * w, py = mapY(v);
          if (!pen) { x.moveTo(px, py); pen = true; } else x.lineTo(px, py);
        }
        x.stroke(); x.shadowBlur = 0;
        x.fillStyle = b.col; x.globalAlpha = 0.85; x.fillText(b.name, 6, y0 + 4); x.globalAlpha = 1;
      });
      const hx = (this.head / cols) * w;
      x.fillStyle = 'rgba(255,255,255,0.8)'; x.fillRect(hx - 1, 0, 2, h);
    }
    drawProfile() {
      const { x, w, h } = this.pro, cs = this.w.csf;
      x.clearRect(0, 0, w, h);
      const pad = 8, um = cs.umax * 1.15;
      const px = (s) => pad + (s / (cs.NS - 1)) * (w - 2 * pad);
      const py = (u) => h / 2 - (u / um) * (h / 2 - 12);
      x.strokeStyle = 'rgba(255,255,255,0.12)'; x.lineWidth = 1;
      x.beginPath(); x.moveTo(pad, h / 2); x.lineTo(w - pad, h / 2); x.stroke();
      x.fillStyle = 'rgba(170,192,214,0.5)'; x.fillRect(pad - 2, 6, 2, h - 12); x.fillRect(w - pad, 6, 2, h - 12);
      x.strokeStyle = 'rgba(160,180,200,0.16)';
      for (const g of cs.ghosts) { x.beginPath(); for (let s = 0; s < cs.NS; s++) s ? x.lineTo(px(s), py(g[s])) : x.moveTo(px(s), py(g[s])); x.stroke(); }
      const p = cs.mid;
      x.beginPath(); x.moveTo(px(0), py(0));
      for (let s = 0; s < cs.NS; s++) x.lineTo(px(s), py(p[s]));
      x.lineTo(px(cs.NS - 1), py(0)); x.closePath();
      x.fillStyle = 'rgba(95,224,240,0.16)'; x.fill();
      x.beginPath(); for (let s = 0; s < cs.NS; s++) s ? x.lineTo(px(s), py(p[s])) : x.moveTo(px(s), py(p[s]));
      x.strokeStyle = '#5fe0f0'; x.lineWidth = 2; x.shadowColor = '#5fe0f0'; x.shadowBlur = 8; x.stroke(); x.shadowBlur = 0;
      x.font = '10px ui-sans-serif, system-ui, sans-serif'; x.fillStyle = 'rgba(200,215,230,0.6)'; x.textBaseline = 'top';
      x.fillText('cranial ↑', pad + 4, 4); x.textBaseline = 'bottom'; x.fillText('caudal ↓', pad + 4, h - 3);
      x.textAlign = 'right'; x.fillText(`±${Math.round(um)} mm/s`, w - pad - 4, h - 3); x.textBaseline = 'top'; x.fillText('ant. dura   ·   post. dura', w - pad - 4, 4); x.textAlign = 'left';
    }
    readouts() {
      const w = this.w, H = w.heart;
      $('pcsf').textContent = `${H.at(H.pcsf, H.theta).toFixed(1)} mmHg`;
      $('iop').textContent = `${H.at(H.iop, H.theta).toFixed(1)} mmHg`;
      const d = w.discs[w.sel], s = d.stats();
      $('clk').textContent = U.fmtClock(d.time);
      $('clkNote').textContent = w.turbo ? 'fast-forwarding…' : 'since supply restored';
      $('selName').textContent = `${d.d.name} centre pO₂`;
      $('cO').textContent = `${s.center.o.toFixed(2)} kPa`;
      $('cG').textContent = `${s.center.g.toFixed(2)} mM`;
      $('cP').textContent = s.center.pH.toFixed(2);
      const rk = $('risk'); rk.textContent = `${(100 * s.riskFrac).toFixed(1)} %`;
      rk.style.color = s.riskFrac > 0.005 ? '#ff7a6b' : '';
    }
    probe(e) {
      const r = this.R.cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const x = SP.wx(mx), y = SP.wy(my), w = this.w, H = w.heart, tip = $('tip');
      let html = null;
      const di = SP.discs.findIndex((d) => SP.inDisc(d, x, y));
      if (di >= 0) {
        const s = w.discs[di].probe(x, y);
        if (s) html = `<div class="t">${SP.discs[di].name} · ${s.tissue}</div>pO₂ <b>${s.o.toFixed(2)} kPa</b> · glucose <b>${s.g.toFixed(2)} mM</b><br>lactate <b>${s.l.toFixed(2)} mM</b> · pH <b>${s.pH.toFixed(2)}</b>`;
      }
      if (!html) for (const bn of w.bones) {
        if (!SP.inBody(bn.b, x, y)) continue;
        const s = bn.probe(x, y);
        if (s) html = `<div class="t">${bn.b.name} vertebral body · marrow</div>SO₂ <b>${(100 * s.so2).toFixed(0)} %</b> · blood age <b>${s.age.toFixed(1)} s</b><br>flow speed <b>${(s.speed * H.at(H.boneF, H.theta)).toFixed(2)} mm/s</b>`;
        else html = `<div class="t">${bn.b.name} · cortical bone</div>`;
        break;
      }
      if (!html && x > w.csf.xa && x < w.csf.xb) {
        const u = w.csf.velocity(x, y);
        html = `<div class="t">CSF · subarachnoid space</div>velocity <b>${u >= 0 ? '+' : ''}${u.toFixed(1)} mm/s</b> ${u >= 0 ? 'cranial' : 'caudal'}<br>pressure <b>${H.at(H.pcsf, H.theta).toFixed(1)} mmHg</b>`;
      }
      if (!html && x > SP.plexus[0] && x < SP.plexus[1]) html = `<div class="t">Epidural venous plexus (Batson)</div>valveless; drains the basivertebral veins`;
      if (!html && x < SP.aortaPost && y > w.aorta.bottom(x)) html = `<div class="t">Abdominal aorta</div>pressure <b>${H.at(H.paL, H.theta).toFixed(0)} mmHg</b> · velocity <b>${(w.aorta.v / 10).toFixed(0)} cm/s</b>`;
      if (!html) { tip.hidden = true; return; }
      tip.innerHTML = html; tip.hidden = false;
      const tw = tip.offsetWidth;
      tip.style.left = `${Math.min(mx + 16, r.width - tw - 8)}px`; tip.style.top = `${my + 14}px`;
    }
  };
})();
