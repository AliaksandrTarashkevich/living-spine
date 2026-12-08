'use strict';
// Monitor chrome around the plate: header, top and bottom strips, PACS corners, side rails,
// caption, live code panel, minimap and the handle. Every value is read from the models.
(function () {
  const U = window.U, V4 = window.V4, COL = () => V4.COL;
  const MONO = 'Menlo, monospace', SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  const TEAL = '#5fe3d0', DIM = 'rgba(160,190,198,0.62)', TXT = '#d7e6ea', LINE = 'rgba(95,227,208,0.18)';

  V4.LAYOUT = {
    W: 1080, H: 1350,
    header: { y: 0, h: 32 },
    top: { y: 32, h: 100 },
    vp: { x: 0, y: 136, w: 1080, h: 1010 },
    bot: { y: 1150, h: 66 },
    panel: { y: 1220, h: 130 },
  };

  V4.HUD = class {
    constructor(ctx, app) {
      this.ctx = ctx; this.app = app;
      const H = app.S.heart, csf = app.worldA.csf, cal = app.cal;
      // per-beat tables (512 phase samples) for the strips: centre-line CSF velocity at the
      // reference level and at the stenosis, and volume flow
      const N = 512, tmp = new Float64Array(csf.NS);
      const lRef = Math.round((csf.yTop - cal.canal.yRef) / csf.dy), lMin = Math.round((csf.yTop - cal.canal.yMin) / csf.dy);
      this.vRef = new Float64Array(N); this.vMin = new Float64Array(N); this.qRef = new Float64Array(N);
      for (let j = 0; j < N; j++) {
        const th = j / N;
        csf.profileAt(lRef, th, tmp); this.vRef[j] = tmp[(csf.NS - 1) >> 1];
        csf.profileAt(lMin, th, tmp); this.vMin[j] = tmp[(csf.NS - 1) >> 1];
        this.qRef[j] = (H.at(H.csfU, csf.thetaAt(th, cal.canal.yRef)) * H.csfArea) / 1000;
      }
      this.vRefPk = Math.max(...this.vRef.map(Math.abs)); this.vMinPk = Math.max(...this.vMin.map(Math.abs));
      this.qPk = Math.max(...this.qRef.map(Math.abs));
      this.codeSections = app.code;
    }
    at(arr, t) { const H = this.app.S.heart; return H.at(arr, this.app.S.theta(t)); }

    // sweep trace: monitor style, window Wd seconds (divides 30 s so the loop is seamless)
    sweep(x, y, w, h, t, Wd, fn, lo, hi, col, lw = 1.4) {
      const ctx = this.ctx, cur = ((t % Wd) / Wd) * w, gap = 10;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round';
      let pen = false;
      ctx.beginPath();
      for (let i = 0; i <= w; i += 1) {
        const back = (((cur - i) % w) + w) % w;
        if (back < gap && back > 0) { pen = false; continue; }
        const tau = t - (back / w) * Wd, v = fn(tau);
        const yy = y + h - ((v - lo) / (hi - lo)) * h;
        if (!pen || i === 0) { ctx.moveTo(x + i, yy); pen = true; } else ctx.lineTo(x + i, yy);
      }
      ctx.stroke();
      // cursor dot
      const v = fn(t); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + cur, y + h - ((v - lo) / (hi - lo)) * h, 2.2, 0, 7); ctx.fill();
      ctx.restore();
    }
    cell(x, y, w, h, title, sub) {
      const ctx = this.ctx;
      ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.font = `600 9px ${MONO}`; ctx.fillStyle = DIM; ctx.textBaseline = 'top';
      ctx.fillText(title, x + 7, y + 6);
      if (sub) { ctx.textAlign = 'right'; ctx.fillText(sub, x + w - 7, y + 6); ctx.textAlign = 'left'; }
    }
    big(x, y, txt, col, size = 22, align = 'left') {
      const ctx = this.ctx; ctx.font = `600 ${size}px ${MONO}`; ctx.fillStyle = col; ctx.textBaseline = 'alphabetic'; ctx.textAlign = align;
      ctx.fillText(txt, x, y); ctx.textAlign = 'left';
    }
    small(x, y, txt, col = DIM, size = 9, align = 'left', weight = 500) {
      const ctx = this.ctx; ctx.font = `${weight} ${size}px ${MONO}`; ctx.fillStyle = col; ctx.textBaseline = 'alphabetic'; ctx.textAlign = align;
      ctx.fillText(txt, x, y); ctx.textAlign = 'left';
    }

    draw(t, frame, sc) {
      const ctx = this.ctx, L = V4.LAYOUT, app = this.app, H = app.S.heart;
      // background chrome
      ctx.fillStyle = '#030709';
      ctx.fillRect(0, 0, L.W, L.vp.y); ctx.fillRect(0, L.vp.y + L.vp.h, L.W, L.H - L.vp.y - L.vp.h);
      this.header(t, frame);
      this.topStrip(t);
      this.bottomStrip(t, sc);
      this.panel(t, sc);
      ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.strokeRect(L.vp.x + 0.5, L.vp.y + 0.5, L.vp.w - 1, L.vp.h - 1);
    }
    header(t, frame) {
      const ctx = this.ctx;
      ctx.font = `800 17px ${SANS}`; ctx.textBaseline = 'middle'; ctx.fillStyle = '#eaf7f8';
      ctx.fillText('SPINE', 12, 17); let x = 12 + ctx.measureText('SPINE').width;
      ctx.fillStyle = TEAL; ctx.fillText('//', x, 17); x += ctx.measureText('//').width;
      ctx.fillStyle = '#eaf7f8'; ctx.fillText('LIVE', x, 17); x += ctx.measureText('LIVE').width + 14;
      this.small(x, 21, 'LUMBAR L3–L5 · MIDSAGITTAL · COMPUTED PHYSICS OVER A GENERATED PLATE', DIM, 9);
      // live dot (blinks with the beat) and clock
      const th = this.app.S.theta(t), on = th < 0.45;
      ctx.fillStyle = on ? '#ff4d4d' : 'rgba(255,77,77,0.35)'; ctx.beginPath(); ctx.arc(900, 16, 4, 0, 7); ctx.fill();
      this.small(910, 20, 'LIVE', '#ff8a8a', 10, 'left', 700);
      this.small(1068, 20, `T+${t.toFixed(2).padStart(5, '0')} s`, TXT, 10, 'right', 600);
    }
    topStrip(t) {
      const L = V4.LAYOUT.top, y = L.y + 2, h = L.h - 4, app = this.app, H = app.S.heart, ctx = this.ctx;
      const th = app.S.theta(t);
      // 1 ECG
      this.cell(6, y, 262, h, 'ECG II', '25 mm/s');
      this.big(14, y + 46, `${H.hr}`, '#7dff9a', 26); this.small(14, y + 60, 'HR /min', DIM, 8);
      this.sweep(64, y + 18, 198, h - 26, t, 2.5, (tau) => this.at(H.ecg, tau), -0.35, 1.1, '#7dff9a');
      // 2 CSF flow at L3–L4
      this.cell(272, y, 214, h, 'CSF FLOW · L3–L4', 'mL/s');
      const q = this.at(this.qRef, t);
      this.big(280, y + 46, `${q >= 0 ? '+' : '−'}${Math.abs(q).toFixed(2)}`, q >= 0 ? '#ffb27a' : '#8fd6ff', 20);
      this.small(280, y + 60, `SV ${H.csfSV.toFixed(2)} mL ▲cran ▼caud`, DIM, 8);
      this.sweep(272 + 98, y + 18, 110, h - 26, t, 2.5, (tau) => this.at(this.qRef, tau), -this.qPk * 1.1, this.qPk * 1.1, '#8fd6ff');
      // 3 CSF velocity: reference vs stenosis (centre line)
      this.cell(490, y, 230, h, 'CSF VELOCITY · CENTRE', 'mm/s');
      const vr = this.at(this.vRef, t), vm = this.at(this.vMin, t);
      this.small(498, y + 30, `REF  ${vr >= 0 ? '+' : '−'}${Math.abs(vr).toFixed(1).padStart(4, ' ')}`, '#8fd6ff', 11, 'left', 700);
      this.small(498, y + 46, `STEN ${vm >= 0 ? '+' : '−'}${Math.abs(vm).toFixed(1).padStart(4, ' ')}`, '#ffb27a', 11, 'left', 700);
      this.small(498, y + 62, `peak ${this.vRefPk.toFixed(1)} → ${this.vMinPk.toFixed(1)}`, DIM, 8);
      this.sweep(598, y + 18, 116, h - 26, t, 2.5, (tau) => this.at(this.vRef, tau), -this.vMinPk * 1.1, this.vMinPk * 1.1, '#8fd6ff', 1.2);
      this.sweep(598, y + 18, 116, h - 26, t, 2.5, (tau) => this.at(this.vMin, tau), -this.vMinPk * 1.1, this.vMinPk * 1.1, '#ffb27a', 1.2);
      // 4 cardiac ring
      this.cell(724, y, 122, h, 'CARDIAC CYCLE', '');
      const cx = 785, cy = y + 56, r = 27, T = H.T, ts = 0.05 / T, te = (0.05 + H.Tej) / T;
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(95,227,208,0.13)'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,120,100,0.55)'; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2 + ts * 2 * Math.PI, -Math.PI / 2 + te * 2 * Math.PI); ctx.stroke();
      ctx.strokeStyle = TEAL; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + th * 2 * Math.PI); ctx.stroke();
      const sys = th >= ts && th < te;
      this.small(cx, cy + 1, sys ? 'SYS' : 'DIA', sys ? '#ff9b8a' : TXT, 10, 'center', 700);
      this.small(cx, cy + 12, `${(th * T * 1000).toFixed(0)} ms`, DIM, 8, 'center');
      // 5 arterial pressure (Windkessel)
      this.cell(850, y, 224, h, 'ABP · WINDKESSEL', 'mmHg');
      this.big(858, y + 44, `${Math.round(H.sys)}/${Math.round(H.dia)}`, '#ff9b8a', 19);
      this.small(858, y + 58, `MAP ${Math.round(H.map)}  CO ${H.co.toFixed(1)} L/min`, DIM, 8);
      this.sweep(972, y + 18, 96, h - 26, t, 2.5, (tau) => this.at(H.paL, tau), H.dia - 6, H.sys + 6, '#ff9b8a', 1.2);
    }
    bottomStrip(t, sc) {
      const L = V4.LAYOUT.bot, y = L.y, h = L.h, app = this.app, H = app.S.heart, cal = app.cal, canal = cal.canal, ctx = this.ctx;
      // 1 respiration (displayed, not coupled into the models; 14/min = 7 breaths per loop)
      this.cell(6, y, 200, h, 'RESP', '14 /min');
      const resp = (tau) => { const ph = ((tau / (30 / 7)) % 1 + 1) % 1; return ph < 0.4 ? Math.sin((ph / 0.4) * Math.PI / 2) : Math.cos(((ph - 0.4) / 0.6) * Math.PI / 2) ** 2; };
      this.sweep(12, y + 18, 188, h - 24, t, 7.5, resp, -0.1, 1.1, '#f6e27a', 1.3);
      // 2 canal diameter profile (measured on the plate)
      this.cell(210, y, 290, h, 'CANAL Ø · CSF SPACE (AP)', 'measured on plate');
      const x0 = 218, w = 170, top = y + 18, hh = h - 24, dMax = canal.dRef * 1.15;
      ctx.strokeStyle = TEAL; ctx.lineWidth = 1.3; ctx.beginPath();
      for (let i = 0; i <= w; i++) {
        const yy = canal.yTop - (i / w) * (canal.yTop - canal.yBot), d = canal.d(yy);
        const py = top + hh - (d / dMax) * hh; i ? ctx.lineTo(x0 + i, py) : ctx.moveTo(x0 + i, py);
      }
      ctx.stroke();
      const iMin = ((canal.yTop - canal.yMin) / (canal.yTop - canal.yBot)) * w;
      ctx.fillStyle = '#ffb27a'; ctx.beginPath(); ctx.arc(x0 + iMin, top + hh - (canal.dMin / dMax) * hh, 2.6, 0, 7); ctx.fill();
      this.small(x0, y + h - 2, 'cran', DIM, 7); this.small(x0 + w, y + h - 2, 'caud', DIM, 7, 'right');
      this.small(396, y + 34, `${canal.dRef.toFixed(1)} → ${canal.dMin.toFixed(1)} mm`, TXT, 10, 'left', 700);
      this.small(396, y + 50, `−${Math.round(canal.narrowing * 100)} % at L4–L5`, '#ffb27a', 9, 'left', 600);
      // 3 marrow
      this.cell(504, y, 280, h, 'MARROW · DARCY → BASIVERTEBRAL V.', '');
      const b = app.S.bones[1], f = app.S.boneF(t);
      this.small(512, y + 34, `MTT ${b.outletAge.toFixed(1)} s   SO₂ 97 → 72 %`, TXT, 10, 'left', 700);
      this.small(512, y + 50, `vein ${(b.vVein * f).toFixed(1)} mm/s   Q ${(b.Q2 * f).toFixed(0)} mm²/s/mm`, '#ff9b8a', 9, 'left', 600);
      this.sweep(708, y + 18, 70, h - 24, t, 2.5, (tau) => app.S.boneF(tau), 0.6, 1.4, '#ff9b8a', 1.2);
      // 4 disc centre (time-lapse during the disc scene, steady state otherwise)
      const df = app.discField(t), hrs = app.story.discHours(t);
      this.cell(788, y, 286, h, 'DISC L3–L4 · CENTRE', hrs === null ? 'steady state' : `t = ${U.fmtClock(hrs * 3600)}`);
      this.small(796, y + 34, `pO₂ ${df.c.o.toFixed(1)} kPa   GLC ${df.c.g.toFixed(1)} mM`, TXT, 10, 'left', 700);
      this.small(796, y + 50, `LAC ${df.c.l.toFixed(1)} mM   pH ${df.c.pH.toFixed(2)}   at risk ${(df.risk * 100).toFixed(0)} %`, '#fde39a', 9, 'left', 600);
    }
    panel(t, sc) {
      const L = V4.LAYOUT.panel, ctx = this.ctx, app = this.app, y = L.y;
      const cap = app.caption(t, sc);
      // caption
      ctx.fillStyle = 'rgba(95,227,208,0.06)'; ctx.fillRect(6, y, 432, L.h - 6);
      ctx.strokeStyle = LINE; ctx.strokeRect(6.5, y + 0.5, 431, L.h - 7);
      ctx.fillStyle = TEAL; ctx.fillRect(6, y, 3, L.h - 6);
      ctx.globalAlpha = cap.alpha;
      this.small(18, y + 20, cap.head, TEAL, 12, 'left', 800);
      ctx.font = `500 11px ${SANS}`; ctx.fillStyle = TXT; ctx.textBaseline = 'alphabetic';
      this.wrap(cap.body, 18, y + 39, 410, 14.5);
      this.small(18, y + L.h - 30, cap.live, '#ffd08a', 10, 'left', 700);
      ctx.globalAlpha = 1;
      this.small(18, y + L.h - 13, cap.src, DIM, 8);
      // code panel
      this.code(t, sc, 444, y, 450, L.h - 6);
      // minimap + handle
      this.minimap(900, y, 174, L.h - 6);
    }
    wrap(text, x, y, w, lh) {
      const ctx = this.ctx, words = text.split(' '); let line = '', yy = y;
      for (const wd of words) { const tst = line ? line + ' ' + wd : wd; if (ctx.measureText(tst).width > w && line) { ctx.fillText(line, x, yy); line = wd; yy += lh; } else line = tst; }
      if (line) ctx.fillText(line, x, yy);
    }
    code(t, sc, x, y, w, h) {
      const ctx = this.ctx, key = sc.shot ? { csf: 'csf', sten: 'csf', disc: 'disc', marrow: 'bone2', muscle: 'muscle' }[sc.shot.id] : 'heart';
      const sec = this.codeSections[key];
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = LINE; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      this.small(x + 8, y + 13, `● ${sec.file}`, TEAL, 9, 'left', 700);
      this.small(x + w - 8, y + 13, sec.fn, DIM, 9, 'right');
      const n = sec.lines.length, k = Math.max(1, Math.round(120 / n)), stepT = 30 / (n * k);
      const lit = Math.floor(t / stepT) % n;
      const rows = Math.min(n, 7), first = U.clamp(lit - 3, 0, n - rows);
      ctx.save(); ctx.beginPath(); ctx.rect(x, y + 18, w, h - 18); ctx.clip();
      for (let r = 0; r < rows; r++) {
        const i = first + r, ly = y + 32 + r * 13.6, on = i === lit;
        if (on) { ctx.fillStyle = 'rgba(95,227,208,0.16)'; ctx.fillRect(x + 2, ly - 10, w - 4, 13.6); ctx.fillStyle = TEAL; ctx.fillRect(x + 2, ly - 10, 2, 13.6); }
        this.small(x + 30, ly, String(sec.start + i).padStart(3, ' '), on ? TEAL : 'rgba(120,150,158,0.5)', 9, 'right');
        let s = sec.lines[i].replace(/\s+/g, ' ').trim();
        ctx.font = `500 9.5px ${MONO}`;
        while (ctx.measureText(s).width > w - 46 && s.length > 4) s = s.slice(0, -2);
        if (s !== sec.lines[i].replace(/\s+/g, ' ').trim()) s += '…';
        const indent = Math.min(4, (sec.lines[i].match(/^\s*/)[0].length - sec.indent) / 2);
        this.small(x + 38 + indent * 8, ly, s, on ? '#eafffb' : 'rgba(200,220,226,0.62)', 9.5, 'left', on ? 700 : 500);
      }
      ctx.restore();
    }
    minimap(x, y, w, h) {
      const ctx = this.ctx, R = this.app.R, cal = this.app.cal, img = R.thumb;
      const s = Math.min((w - 8) / cal.plateW, (h - 26) / cal.plateH), mw = cal.plateW * s, mh = cal.plateH * s, mx = x + (w - mw) / 2, my = y + 4;
      ctx.fillStyle = '#000'; ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 0.8; ctx.drawImage(img, mx, my, mw, mh); ctx.globalAlpha = 1;
      const v = V4.LAYOUT.vp, cam = R.cam;
      const x0 = cam.cx - v.w / 2 / cam.s, y0 = cam.cy - v.h / 2 / cam.s;
      ctx.strokeStyle = TEAL; ctx.lineWidth = 1.2;
      ctx.strokeRect(mx + Math.max(0, x0) * s, my + Math.max(0, y0) * s, Math.min(cal.plateW, v.w / cam.s) * s, Math.min(cal.plateH, v.h / cam.s) * s);
      this.small(x + w - 4, y + h - 6, '@AlexTarashkevi1', 'rgba(215,230,234,0.7)', 9, 'right', 600);
      this.small(x + 4, y + h - 6, 'v4', DIM, 8);
    }

    // PACS corners, orientation letters, scale bar and side rails, drawn over the viewport
    viewportChrome(t, sc) {
      const ctx = this.ctx, v = V4.LAYOUT.vp, R = this.app.R, cal = this.app.cal;
      const c = R.centreMM(), pm = R.screenPxPerMM(c[0], c[1]);
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.95)'; ctx.shadowBlur = 4; // readable on bright plates
      const zoom = R.cam.s / this.app.story.wide.s;
      // soft vignette so the chrome reads on any plate
      const g = ctx.createLinearGradient(0, v.y, 0, v.y + 70); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(v.x, v.y, v.w, 70);
      const g2 = ctx.createLinearGradient(0, v.y + v.h - 70, 0, v.y + v.h); g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,0.6)');
      ctx.fillStyle = g2; ctx.fillRect(v.x, v.y + v.h - 70, v.w, 70);
      // corners
      const L = v.x + 40, Rr = v.x + v.w - 40, T = v.y + 18, B = v.y + v.h - 12;
      this.small(L, T, 'SAG · MIDLINE · SPECIMEN', TXT, 9, 'left', 700);
      this.small(L, T + 12, `PLATE ${cal.json.plate.name}`, DIM, 8);
      this.small(L, T + 24, `CAL ${cal.nAnchors} anchors · ${cal.residPx.toFixed(1)} px rms`, DIM, 8);
      if (this.app.clip && R.clipAlpha > 0.05) this.small(L, T + 36, `CLIP ${this.app.clip.m.clip} · loop ${this.app.clip.m.loop.toFixed(2)} s · bone ${this.app.clip.m.boneMedianMMs} mm/s`, DIM, 8);
      this.small(Rr, T, `ZOOM ×${zoom.toFixed(2)}`, TXT, 9, 'right', 700);
      this.small(Rr, T + 12, `${pm.toFixed(1)} px/mm`, DIM, 8, 'right');
      this.small(Rr, T + 24, `FOV ${(v.w / pm).toFixed(0)} × ${(v.h / pm).toFixed(0)} mm`, DIM, 8, 'right');
      this.small(L, B - 12, `C ${c[0].toFixed(1)} / ${c[1].toFixed(1)} mm`, DIM, 8);
      this.small(L, B, `${sc.shot ? sc.shot.n + ' ' + sc.shot.title : 'OVERVIEW'}`, TEAL, 9, 'left', 700);
      // orientation
      this.small(v.x + v.w / 2, v.y + 16, 'S', TEAL, 12, 'center', 800);
      this.small(v.x + v.w / 2, v.y + v.h - 8, 'I', TEAL, 12, 'center', 800);
      this.small(v.x + 44, v.y + v.h / 2 + 4, 'A', TEAL, 12, 'center', 800);
      this.small(v.x + v.w - 44, v.y + v.h / 2 + 4, 'P', TEAL, 12, 'center', 800);
      // scale bar: pick a round length near 120 px
      const opts = [1, 2, 5, 10, 20, 50]; let len = opts[0];
      for (const o of opts) if (o * pm <= 170) len = o;
      const bw = len * pm, bx = Rr - bw, by = B - 6;
      ctx.strokeStyle = TXT; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + bw, by); ctx.stroke();
      ctx.lineWidth = 1; for (const xx of [bx, bx + bw]) { ctx.beginPath(); ctx.moveTo(xx, by - 5); ctx.lineTo(xx, by + 3); ctx.stroke(); }
      this.small(bx + bw / 2, by - 8, `${len} mm`, TXT, 9, 'center', 700);
      ctx.restore();
      this.leftRail(t); this.rightRail(t, sc, zoom);
    }
    leftRail(t) { // level ruler: mm ticks along the spine axis, L3/L4/L5 markers where they are on screen
      const ctx = this.ctx, v = V4.LAYOUT.vp, R = this.app.R, x = v.x + 4, o = [0, 0];
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x, v.y + 34, 22, v.h - 68);
      ctx.save(); ctx.beginPath(); ctx.rect(x, v.y + 34, 22, v.h - 68); ctx.clip();
      ctx.strokeStyle = 'rgba(160,190,198,0.6)'; ctx.lineWidth = 1;
      for (let y = -10; y <= 130; y += 1) {
        R.mm(SP.W / 2, y, o); const major = y % 10 === 0, mid = y % 5 === 0;
        if (!mid && R.screenPxPerMM(17, y) < 6) continue;
        ctx.beginPath(); ctx.moveTo(x + 22, o[1]); ctx.lineTo(x + 22 - (major ? 10 : mid ? 6 : 3), o[1]); ctx.stroke();
      }
      for (const b of this.app.S.bodies) {
        R.mm(SP.W / 2, b.ym, o);
        this.small(x + 3, o[1] + 4, b.name, TEAL, 9, 'left', 800);
      }
      ctx.restore();
    }
    rightRail(t, sc, zoom) { // scene progress + zoom ladder
      const ctx = this.ctx, v = V4.LAYOUT.vp, x = v.x + v.w - 26, y0 = v.y + 60, h = v.h - 120;
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x, v.y + 34, 22, v.h - 68);
      ctx.strokeStyle = 'rgba(95,227,208,0.25)'; ctx.beginPath(); ctx.moveTo(x + 11, y0); ctx.lineTo(x + 11, y0 + h); ctx.stroke();
      // progress fills through the five scenes and rewinds during the closing wide shot, so the
      // rail is continuous across the loop seam
      const end = V4.T_WIDE0 + 5 * V4.SCENE_LEN;
      const prog = t < V4.T_WIDE0 ? 0 : t < end ? (t - V4.T_WIDE0) / (end - V4.T_WIDE0) : 1 - U.smooth(end, V4.LOOP, t);
      const py = y0 + prog * h;
      ctx.strokeStyle = TEAL; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 11, y0); ctx.lineTo(x + 11, py); ctx.stroke(); ctx.lineWidth = 1;
      this.app.story.shots.forEach((sh) => {
        const yy = y0 + ((sh.t0 + V4.PUSH - V4.T_WIDE0) / (5 * V4.SCENE_LEN)) * h, on = sc.shot === sh;
        ctx.fillStyle = on ? TEAL : 'rgba(95,227,208,0.35)'; ctx.beginPath(); ctx.arc(x + 11, yy, on ? 4 : 2.5, 0, 7); ctx.fill();
        this.small(x + 11, yy - 7, sh.n, on ? TEAL : DIM, 8, 'center', 700);
      });
      // zoom ladder at the bottom of the rail
      const zl = Math.log(zoom) / Math.log(6);
      ctx.fillStyle = 'rgba(95,227,208,0.7)'; ctx.fillRect(x + 4, v.y + v.h - 40 - zl * 40, 14, 2);
      this.small(x + 11, v.y + v.h - 30, '×', DIM, 8, 'center');
    }
  };
})();
