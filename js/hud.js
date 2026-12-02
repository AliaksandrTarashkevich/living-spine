// HUD in the style of a lab monitor: every trace and number is read from the running solvers.
import * as THREE from 'three';
import { CODE } from './scenes.js';

const $ = (id) => document.getElementById(id);
function fit(cv) {
  const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
  const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0);
  return [x, r.width, r.height];
}
const fmt = (v, n = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(n);

export class HUD {
  constructor(world) {
    this.w = world; this.t0 = performance.now(); this.frame = 0;
    this.traces = [
      { cv: $('tr-ecg'), get: (H, th) => H.at(H.ecg, th), lo: -0.35, hi: 1.05, col: '#3dff7a' },
      { cv: $('tr-art'), get: (H, th) => H.at(H.paL, th), lo: 70, hi: 125, col: '#f5d547' },
      { cv: $('tr-csf'), get: (H, th) => H.at(H.csfU, th), lo: -14, hi: 9, col: 'csf' },
      { cv: $('tr-iop'), get: (H, th) => H.at(H.iop, th), lo: 23.3, hi: 25.2, col: '#e8eef5' },
    ];
    this.callouts = []; this.labelLayer = $('callouts'); this.svg = $('callout-svg');
    this.codeKey = null; this.codeLine = 0;
  }
  setScene(sc, idx, total) {
    $('scene-title').textContent = `${sc.id} · ${sc.title}`;
    $('scene-text').textContent = sc.text;
    $('scene-dots').innerHTML = Array.from({ length: total }, (_, i) => `<i class="${i === idx ? 'on' : ''}"></i>`).join('');
    // callouts
    this.labelLayer.querySelectorAll('.callout').forEach((e) => e.remove());
    this.callouts = sc.labels.map((l, i) => {
      const el = document.createElement('div');
      el.className = 'callout'; el.textContent = l.t;
      el.style.animationDelay = `${0.6 + i * 0.35}s`;
      this.labelLayer.appendChild(el);
      return { ...l, el, v: new THREE.Vector3(...l.p) };
    });
    this.setCode(sc.code);
    const card = $('scene-card'); card.classList.remove('enter'); void card.offsetWidth; card.classList.add('enter');
  }
  setCode(key) {
    this.codeKey = key;
    $('code-body').innerHTML = CODE[key].map((s, i) => `<div class="ln"><span class="no">${String(i + 1 + (key.length * 7) % 40).padStart(2, ' ')}</span><span class="src"></span></div>`).join('');
    $('code-body').querySelectorAll('.src').forEach((e, i) => (e.textContent = CODE[key][i]));
  }
  project(camera, W, H) {
    const pts = [];
    let svg = '';
    for (const c of this.callouts) {
      const v = c.v.clone().project(camera);
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      const lx = x + c.o[0] * Math.min(150, W * 0.16), ly = y - c.o[1] * Math.min(90, H * 0.09);
      const vis = v.z < 1 && x > -50 && x < W + 50 && y > 40 && y < H - 40;
      const ew = c.el.offsetWidth;
      let bx = c.o[0] < 0 ? lx - ew : lx;
      bx = Math.max(56, Math.min(W - 56 - ew, bx));
      const ex = c.o[0] < 0 ? bx + ew : bx;
      c.el.style.transform = `translate(${bx}px, ${ly - 10}px)`;
      c.el.style.visibility = vis ? 'visible' : 'hidden';
      if (vis) {
        svg += `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ly.toFixed(1)}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3"/>`;
      }
      pts.push([x, y]);
    }
    this.svg.innerHTML = svg;
  }
  update(scInfo) {
    const W = this.w, H = W.heart, csf = W.csf;
    this.frame++;
    // ---- top traces: last 3.2 s read straight from the beat tables ----
    const span = 3.2;
    for (const tr of this.traces) {
      const [x, w, h] = fit(tr.cv);
      x.clearRect(0, 0, w, h);
      const N = 160;
      x.lineWidth = 1.6; x.lineJoin = 'round';
      if (tr.col === 'csf') {
        // caudal (systolic push) orange, cranial cyan, zero line
        const y0 = h - ((0 - tr.lo) / (tr.hi - tr.lo)) * h;
        x.strokeStyle = 'rgba(255,255,255,.12)'; x.beginPath(); x.moveTo(0, y0); x.lineTo(w, y0); x.stroke();
      }
      let prev = null;
      for (let i = 0; i <= N; i++) {
        const age = span * (1 - i / N);
        const th = H.theta - age / H.T;
        const v = tr.get(H, th);
        const px = (i / N) * w, py = h - ((v - tr.lo) / (tr.hi - tr.lo)) * h;
        const fade = 0.25 + 0.75 * (i / N);
        if (prev) {
          x.strokeStyle = tr.col === 'csf' ? (v < 0 ? `rgba(255,140,60,${fade})` : `rgba(80,220,255,${fade})`) : hexA(tr.col, fade);
          x.beginPath(); x.moveTo(prev[0], prev[1]); x.lineTo(px, py); x.stroke();
        }
        prev = [px, py];
      }
      x.fillStyle = tr.col === 'csf' ? '#fff' : tr.col;
      x.beginPath(); x.arc(prev[0] - 2, prev[1], 2.4, 0, 6.29); x.fill();
    }
    const u = H.at(H.csfU, H.theta);
    $('v-hr').textContent = Math.round(H.hr);
    $('v-art').textContent = `${Math.round(H.sys)}/${Math.round(H.dia)}`;
    $('v-csf').textContent = fmt(u);
    $('v-iop').textContent = H.at(H.iop, H.theta).toFixed(1);
    // ---- phase ring ----
    const sysEnd = (0.05 + H.Tej) / H.T, systole = H.theta < sysEnd;
    {
      const [x, w, h] = fit($('ring'));
      const cx = w / 2, cy = h / 2, r = Math.max(1, Math.min(w, h) / 2 - 4);
      x.clearRect(0, 0, w, h);
      x.lineWidth = 4; x.strokeStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.arc(cx, cy, r, 0, 6.283); x.stroke();
      x.strokeStyle = systole ? '#ff9a3c' : '#38d6ff';
      x.shadowColor = x.strokeStyle; x.shadowBlur = 10;
      x.beginPath(); x.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + H.theta * 6.283); x.stroke();
      x.shadowBlur = 0;
    }
    $('phase').textContent = systole ? 'SYSTOLE' : 'DIASTOLE';
    $('phase').style.color = systole ? '#ff9a3c' : '#38d6ff';
    $('phase-sub').textContent = u < -0.5 ? 'L3–L4 CSF ↓ caudal' : u > 0.5 ? 'L3–L4 CSF ↑ returns' : 'L3–L4 CSF still';
    $('canal-v').textContent = `${fmt(u)} mm/s`;
    $('sv').textContent = `${H.csfSV.toFixed(2)} mL/beat`;
    // ---- clock ----
    const t = (performance.now() - this.t0) / 1000;
    $('clock').textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
    $('speed').textContent = W.slow ? '×0.25' : '×1';
    // ---- left CSF bar ----
    {
      const [x, w, h] = fit($('csfbar'));
      x.clearRect(0, 0, w, h);
      const mid = h / 2, len = (u / 12) * (h / 2 - 8);
      x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(w / 2 - 3, 6, 6, h - 12);
      const g = x.createLinearGradient(0, mid, 0, mid - len);
      const c = u < 0 ? '255,140,60' : '80,220,255';
      g.addColorStop(0, `rgba(${c},.15)`); g.addColorStop(1, `rgba(${c},.95)`);
      x.fillStyle = g; x.fillRect(w / 2 - 3, Math.min(mid, mid - len), 6, Math.abs(len));
      x.fillStyle = 'rgba(255,255,255,.4)'; x.fillRect(w / 2 - 7, mid - 0.5, 14, 1);
    }
    // ---- right level ruler ----
    {
      const [x, w, h] = fit($('levelbar'));
      x.clearRect(0, 0, w, h);
      const yTop = 138, yBot = -27, Y = (y) => 10 + ((yTop - y) / (yTop - yBot)) * (h - 20);
      x.font = '9px ui-monospace, Menlo, monospace'; x.textAlign = 'right';
      const tgt = scInfo.target;
      for (const b of SP.bodies) {
        const on = tgt.y > b.y0 - 4 && tgt.y < b.y1 + 4;
        x.fillStyle = on ? '#ffc24a' : 'rgba(255,255,255,.35)';
        x.fillText(b.name, w - 4, Y(b.ym) + 3);
        x.fillRect(4, Y(b.ym), on ? 12 : 6, 1);
      }
      x.strokeStyle = 'rgba(255,194,74,.8)'; x.lineWidth = 2;
      x.beginPath(); x.moveTo(3, Y(tgt.y + 9)); x.lineTo(3, Y(tgt.y - 9)); x.stroke();
    }
    // ---- bottom: Womersley profile across the canal ----
    {
      const [x, w, h] = fit($('profile'));
      x.clearRect(0, 0, w, h);
      const um = Math.max(csf.umax, 1), NS = csf.NS;
      const X = (s) => 6 + (s / (NS - 1)) * (w - 12), Yv = (v) => h / 2 - (v / um) * (h / 2 - 6);
      x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = 1;
      x.beginPath(); x.moveTo(6, h / 2); x.lineTo(w - 6, h / 2); x.stroke();
      for (const gp of csf.ghosts) {
        x.strokeStyle = 'rgba(120,200,255,.10)'; x.beginPath();
        for (let s = 0; s < NS; s++) s ? x.lineTo(X(s), Yv(gp[s])) : x.moveTo(X(s), Yv(gp[s]));
        x.stroke();
      }
      const pr = csf.mid;
      x.lineWidth = 2; x.strokeStyle = u < 0 ? '#ff9a3c' : '#38d6ff';
      x.shadowColor = x.strokeStyle; x.shadowBlur = 8;
      x.beginPath();
      for (let s = 0; s < NS; s++) s ? x.lineTo(X(s), Yv(pr[s])) : x.moveTo(X(s), Yv(pr[s]));
      x.stroke(); x.shadowBlur = 0;
      x.fillStyle = 'rgba(255,255,255,.35)'; x.font = '9px ui-monospace, Menlo, monospace';
      x.fillText('ant. dura', 6, h - 3); x.textAlign = 'right'; x.fillText('post. dura', w - 6, h - 3); x.textAlign = 'left';
    }
    $('alpha').textContent = `α ${csf.alpha.toFixed(1)} · δ ${csf.delta.toFixed(2)} mm`;
    // ---- code panel: highlight steps through the excerpt once per beat ----
    const lines = document.querySelectorAll('#code-body .ln');
    const li = Math.floor(H.theta * lines.length) % lines.length;
    lines.forEach((e, i) => e.classList.toggle('hl', i === li));
    // ---- readouts ----
    if (this.frame % 8 === 0) {
      const d = W.discs[2], st = d.stats(), b = W.bones[2];
      $('readout').innerHTML = scInfo.code === 'disc'
        ? row('disc clock', U.fmtClock(d.time)) + row('centre glucose', `${st.center.g.toFixed(2)} mM`) + row('centre pO₂', `${st.center.o.toFixed(2)} kPa`) + row('centre pH', st.center.pH.toFixed(2)) + row('cells at risk', `${(st.riskFrac * 100).toFixed(0)} %`)
        : scInfo.code === 'bone'
          ? row('mean transit', `${b.outletAge.toFixed(1)} s`) + row('SO₂ in → out', '97 → 72 %') + row('marrow flow ×', H.at(H.boneF, H.theta).toFixed(2)) + row('intraosseous P', `${H.at(H.iop, H.theta).toFixed(1)} mmHg`)
          : scInfo.code === 'csf'
            ? row('u L3–L4', `${fmt(u)} mm/s`) + row('stroke vol.', `${H.csfSV.toFixed(2)} mL`) + row('Womersley α', csf.alpha.toFixed(1)) + row('pulse wave', '4.5 m/s')
            : row('MAP', `${Math.round(H.map)} mmHg`) + row('cardiac output', `${H.co.toFixed(1)} L/min`) + row('CSF stroke', `${H.csfSV.toFixed(2)} mL`) + row('disc clock', U.fmtClock(d.time));
    }
  }
}
const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
