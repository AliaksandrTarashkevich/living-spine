'use strict';
// Entry point. window.V4.init({plate}) loads the plate + its calibration, builds the models,
// and exposes window.renderAt(t): a pure function of t (0 ≤ t < 30) for frame-by-frame rendering.
(function () {
  const U = window.U, V4 = window.V4;
  const SEED = 20261202;

  async function loadCode() {
    const files = { 'csf4.js': 'profileAt()', 'bone.js': 'solve() · step()', 'disc.js': 'step()', 'heart.js': 'build()', 'muscle.js': 'constructor()' };
    const out = {};
    for (const [f, fn] of Object.entries(files)) {
      const src = await (await fetch(`js/phys/${f}`)).text(), lines = src.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/\/\/ @code (\w+)/); if (!m) continue;
        let j = i + 1; const body = [];
        while (j < lines.length && !/\/\/ @end/.test(lines[j])) body.push(lines[j++]);
        const indent = Math.min(...body.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
        out[m[1]] = { file: `phys/${f}`, fn, start: i + 2, lines: body, indent };
      }
    }
    return out;
  }
  const loadImage = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('plate not found: ' + src)); im.src = src; });

  V4.init = async function ({ plate, clip = true }) {
    const json = await (await fetch(`../calibration/${plate}.json`)).json();
    const img = await loadImage(`../assets/plates/${json.plate.file}`);
    const cv = document.createElement('canvas'); cv.width = json.plate.width; cv.height = json.plate.height;
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const app = (V4.app = {});
    app.cal = new V4.Calibration(json);
    app.code = await loadCode();
    app.S = new V4.Shared(app.cal);
    app.story = new V4.Story(app.cal, V4.LAYOUT.vp);
    app.steady = app.S.discAt(24);
    { const half = app.S.snaps[app.S.snaps.length - 1].front[0]; const s = app.S.snaps.find((q) => q.front[0] >= half - 1e-6); app.frontMeetH = s ? s.t / 3600 : null; }
    app.discField = (t) => { const h = app.story.discHours(t); if (h === null) return app.steady; if (app._df && app._df.hours === h) return app._df; return (app._df = app.S.discAt(h)); };
    const discClock = (t) => app.story.discHours(t);
    app.newWorld = () => { const w = new V4.World(app.S, SEED); w.discClock = discClock; return w; };
    app.worldA = app.newWorld();
    const canvas = document.getElementById('frame'), ctx = canvas.getContext('2d');
    app.ctx = ctx;
    app.R = new V4.Renderer(ctx, app.cal, cv, app.story, app.S);
    // optional living-texture clip (calibration/<plate>.clip.json, written by tools/prep-clip.mjs)
    if (clip) {
      const r = await fetch(`../calibration/${plate}.clip.json`);
      if (r.ok) { const meta = await r.json(); app.clip = new V4.Clip(meta, `../${meta.dir}`); }
    }
    app.hud = new V4.HUD(ctx, app);
    app.labels = buildLabels(app);
    app.caption = (t, sc) => caption(app, t, sc);
    window.renderAt = async (t) => { if (app.clip) await app.clip.prepare(((t % V4.LOOP) + V4.LOOP) % V4.LOOP); return renderAt(app, t); };
    return describe(app);
  };

  // disc walkers step inside World.step so the state stays a pure function of time
  const step0 = V4.World.prototype.step;
  V4.World.prototype.step = function (dt) {
    const h0 = this.discClock ? this.discClock(this.t) : null, h1 = this.discClock ? this.discClock(this.t + dt) : null;
    step0.call(this, dt);
    if (h1 === null) { this._discOn = false; return; }
    const app = V4.app, field = app.S.discAt(h1);
    if (!this._discOn) { this._discOn = true; V4.withRng(this.rng, () => this.disc.parts.forEach((p) => this.disc.spawn(p))); }
    if (h0 !== null && h1 > h0) this.stepDisc(field, (h1 - h0) * 3600);
  };

  function renderAt(app, t) {
    t = ((t % V4.LOOP) + V4.LOOP) % V4.LOOP;
    const { story, R, hud, ctx } = app;
    if (t < app.worldA.t - 1e-6) app.worldA = app.newWorld();
    app.worldA.advanceTo(t);
    let wB = 0;
    if (t > V4.LOOP - 1) {
      wB = U.smooth(V4.LOOP - 1, V4.LOOP, t);
      if (!app.worldB || app.worldB.t > t - V4.LOOP + 1e-6) app.worldB = app.newWorld();
      app.worldB.advanceTo(t - V4.LOOP);
    }
    const cam = story.camera(t), sc = story.scene(t), id = sc.shot ? sc.shot.id : 'wide';
    R.setCamera(cam); R.t = t; R.world = app.worldA;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, V4.LAYOUT.W, V4.LAYOUT.H);
    R.drawPlate();
    if (app.clip) R.clipAlpha = app.clip.alphaFor(cam), app.clip.draw(R, R.clipAlpha); else R.clipAlpha = 0;
    const on = (ids) => (ids.includes(id) ? sc.w : 0);
    const a = {
      csf: U.lerp(0.55, 1, on(['csf', 'sten'])), blood: U.lerp(0.5, 1, on(['marrow'])) * (1 - 0.7 * on(['disc'])),
      muscle: U.lerp(0.45, 1, on(['muscle'])),
    };
    for (const [W, k] of [[app.worldA, 1 - wB], [app.worldB, wB]]) {
      if (!W || k <= 0.001) continue;
      R.world = W;
      R.drawBlood(W, a.blood * k, 0.32 * on(['marrow']) * k);
      R.drawMuscle(W, a.muscle * k);
      R.drawCSF(W, a.csf * k);
    }
    R.world = app.worldA;
    if (id === 'disc') R.drawDisc(app.worldA, app.discField(t), sc.w);
    if (id === 'sten') R.drawCanalWalls(sc.w);
    if (id === 'csf') R.drawProfile(app.cal.canal.yRef, sc.w, true);
    if (id === 'sten') { R.drawProfile(app.cal.canal.yRef, sc.w * 0.8, true); R.drawProfile(app.cal.canal.yMin, sc.w, true); }
    if (id === 'marrow') R.tag(...vein(app, R), `BASIVERTEBRAL V. ${(app.S.bones[1].vVein * app.S.boneF(t)).toFixed(1)} mm/s →`, sc.w, '#ff9b8a');
    if (id === 'disc') {
      const h = story.discHours(t);
      R.tag(V4.LAYOUT.vp.x + 40, V4.LAYOUT.vp.y + 74, `TIME-LAPSE ×${(Math.round(story.discRate() / 100) * 100).toLocaleString('en-US')}   t = ${U.fmtClock(h * 3600)}`, sc.w, '#fde39a');
    }
    R.drawLabels(app.labels, id);
    hud.viewportChrome(t, sc);
    hud.draw(t, Math.round(t * V4.FPS), sc);
    return { t, scene: id, zoom: cam.s / story.wide.s, clip: R.clipAlpha };
  }
  function vein(app, R) { const b = SP.bodies[2], A = R.mm(SP.W + 1.5, b.ym); return [A[0] + 14, A[1] + 26]; }

  function buildLabels(app) {
    const cal = app.cal, c = cal.canal, d1 = SP.discs[1], d2 = SP.discs[2], by = {}; for (const b of SP.bodies) by[b.name] = b;
    const P = cal.points, csf = () => app.worldA.csf.stats(by.L3.ym);
    const L = [
      { at: [9, by.L3.ym + 6], off: [-70, -30], text: 'L3 VERTEBRAL BODY' },
      { at: [9, by.L4.ym + 6], off: [-70, -30], text: 'L4 VERTEBRAL BODY', scene: ['wide', 'csf', 'sten', 'disc'] },
      { at: [9, by.L5.ym + 6], off: [-70, -30], text: 'L5 VERTEBRAL BODY' },
      { at: [5, d1.ym], off: [-60, 26], text: 'DISC L3–L4', scene: ['wide', 'csf', 'sten', 'marrow', 'muscle'] },
      { at: [5, d2.ym], off: [-60, 26], text: 'DISC L4–L5' },
      { at: [SP.nucleus(d1).xc, d1.ym], off: [40, -46], text: 'NUCLEUS PULPOSUS', scene: ['disc'] },
      { at: [2.2, d1.ym - 1], off: [-50, 54], text: 'ANNULUS FIBROSUS', scene: ['disc'] },
      { at: [10, SP.discHigh(d1, 10) + 0.2], off: [-40, -50], text: 'CARTILAGE ENDPLATE', scene: ['disc'] },
      { at: [c.a(c.yMin) - 1.2, c.yMin], off: [-90, 40], text: `HERNIATION L4–L5 · CANAL −${Math.round(c.narrowing * 100)} %`, col: '#ffcf9a', scene: ['wide', 'sten', 'csf', 'marrow'] },
      { at: [c.x(0.3, by.L3.ym + 4), by.L3.ym + 4], off: [70, -40], text: () => `CAUDA EQUINA · CSF ${Math.abs(csf().centre).toFixed(1)} mm/s ${csf().centre >= 0 ? '▲' : '▼'}`, scene: ['wide', 'csf', 'disc'] },
      { at: [c.p(by.L4.ym + 8) + 0.3, by.L4.ym + 8], off: [60, -30], text: 'DURA MATER', scene: ['csf', 'sten', 'marrow'] },
      { at: P.bvf4 || [SP.W + 0.5, by.L4.ym], off: [70, 50], text: 'BASIVERTEBRAL FORAMEN', scene: ['marrow', 'wide'] },
      { at: [(SP.plexus[0] + SP.plexus[1]) / 2, by.L4.ym + 7], off: [70, -40], text: 'ANT. INT. VENOUS PLEXUS', scene: ['marrow'] },
      { at: [12, by.L4.ym - 4], off: [-60, 60], text: 'RED MARROW · SINUSOIDS', scene: ['marrow'] },
      { at: P.sp4 || [90, SP.archYc(by.L4)], off: [60, -40], text: 'SPINOUS PROCESS L4', scene: ['wide', 'muscle'] },
    ];
    if (P.lf) L.push({ at: P.lf, off: [50, -30], text: 'LIGAMENTUM FLAVUM', scene: ['wide', 'csf', 'muscle'] });
    if (cal.muscle) L.push({ at: cal.muscleCentre, off: [60, -50], text: () => `ERECTOR SPINAE · RBC ${(app.worldA.muscle.speed(app.S.boneF(app.worldA.t))).toFixed(2)} mm/s`, scene: ['wide', 'muscle'] });
    if (P.fat) L.push({ at: P.fat, off: [-60, 50], text: 'SUBCUTANEOUS FAT', scene: ['wide', 'muscle'] });
    return L;
  }

  function caption(app, t, sc) {
    const H = app.S.heart, csf = app.worldA.csf, c = app.cal.canal, hud = app.hud, b = app.S.bones[1];
    const id = sc.shot ? sc.shot.id : 'wide', alpha = sc.shot ? U.clamp(0.25 + sc.w, 0, 1) : 1;
    const ratio = c.dRef / c.dMin;
    switch (id) {
      case 'csf': {
        const st = csf.stats(c.yRef);
        return { alpha, head: '01 · CSF PULSE', src: 'Womersley 1955 · lumbar PC-MRI peak ~12 mm/s',
          body: `Every heartbeat (${(1 / H.T).toFixed(1)} Hz) pushes ${H.csfSV.toFixed(2)} mL of CSF down the sac and back. Womersley α = ${csf.alpha.toFixed(0)}: the core moves as a plug, the ${(csf.delta).toFixed(2)} mm wall layer turns first.`,
          live: `u_centre ${st.centre >= 0 ? '+' : '−'}${Math.abs(st.centre).toFixed(1)} mm/s   peak ${hud.vRefPk.toFixed(1)} mm/s` };
      }
      case 'sten': {
        const st = csf.stats(c.yMin);
        return { alpha, head: '02 · STENOSIS JET', src: 'continuity Q = v·A · canal measured on the plate',
          body: `The L4–L5 herniation narrows the CSF space from ${c.dRef.toFixed(1)} to ${c.dMin.toFixed(1)} mm. Same flow, smaller section: Q = v·A, so the jet runs ×${ratio.toFixed(1)} faster and the Womersley core thins (α ${csf.alpha.toFixed(0)} → ${csf.alphaMin.toFixed(0)}).`,
          live: `u_jet ${st.centre >= 0 ? '+' : '−'}${Math.abs(st.centre).toFixed(1)} mm/s   peak ${hud.vMinPk.toFixed(1)} vs ${hud.vRefPk.toFixed(1)}` };
      }
      case 'disc': {
        const f = app.discField(t), h = app.story.discHours(t);
        return { alpha, head: '03 · DISC DIFFUSION', src: 'reaction–diffusion · Bibby 2005 metabolism · 0.3 mm grid',
          body: `No vessels inside the disc. Glucose and O₂ diffuse in from the endplate capillaries and cells eat them on the way; lactate diffuses out. Starting from an empty disc, each front first spreads ∝ √t, then the two meet in the centre (fronts ${(V4.app.frontMeetH ?? 4).toFixed(0)} h).`,
          live: `t ${U.fmtClock((h ?? V4.DISC_HOURS) * 3600)}   front ${f.front[0].toFixed(1)} mm   centre glc ${f.c.g.toFixed(2)} mM` };
      }
      case 'marrow': {
        const st = app.R.boneStats(b), f = app.S.boneF(t);
        return { alpha, head: '04 · MARROW DRAINAGE', src: 'Darcy flow, SOR solve · blood-age transport · Batson 1940',
          body: `Arterial blood enters through the cortex and percolates through the marrow (Darcy flow) to a single exit, the basivertebral vein. It speeds up as it converges: ${st.p50.toFixed(1)} mm/s typical, ${b.vVein.toFixed(1)} mm/s at the foramen. Transit ${b.outletAge.toFixed(0)} s, SO₂ 97 → 72 %.`,
          live: `vein now ${(b.vVein * f).toFixed(1)} mm/s   beat flow ×${f.toFixed(2)}` };
      }
      case 'muscle': {
        const m = app.worldA.muscle;
        return { alpha, head: '05 · MUSCLE AT REST', src: 'parameterised, not solved: 3 mL/min/100 g · 400 cap/mm² · 30 % open',
          body: `At rest the erector spinae takes only ~3 mL/min per 100 g. With ~400 capillaries per mm², a third of them open, red cells creep along the fibres at ${m ? m.v0.toFixed(2) : '0.22'} mm/s. Nothing here is fast: that is what rest looks like.`,
          live: `RBC ${m ? m.speed(app.S.boneF(t)).toFixed(2) : '—'} mm/s along the fibre axis` };
      }
      default:
        return { alpha: 1, head: 'SPINE//LIVE · L3–L5', src: 'plate: generative model · motion: computed (v1 physics)',
          body: `One heartbeat drives four solved models: Windkessel pressure, Womersley CSF flow, Darcy marrow drainage, disc reaction–diffusion. Every moving dot is computed; nothing is keyframed.`,
          live: `HR ${H.hr}   ABP ${Math.round(H.sys)}/${Math.round(H.dia)}   CSF SV ${H.csfSV.toFixed(2)} mL` };
    }
  }

  function describe(app) {
    const c = app.cal.canal, H = app.S.heart, b = app.S.bones, csf = app.worldA.csf;
    return {
      plate: app.cal.json.plate, clip: app.clip ? { clip: app.clip.m.clip, loop: app.clip.m.loop, frames: app.clip.m.frames, scale: app.clip.m.scale } : null, anchors: app.cal.nAnchors, residPx: app.cal.residPx, roundTripMM: app.cal.roundTripMM, pxPerMM: app.cal.pxPerMM,
      canal: { dRef: c.dRef, dMin: c.dMin, yMin: c.yMin, narrowing: c.narrowing },
      heart: { hr: H.hr, T: H.T, sys: H.sys, dia: H.dia, map: H.map, co: H.co, csfSV: H.csfSV, Tej: H.Tej },
      csf: { alpha: csf.alpha, alphaMin: csf.alphaMin, delta: csf.delta, vRefPk: app.hud.vRefPk, vMinPk: app.hud.vMinPk, qPk: app.hud.qPk },
      bone: b.map((x) => ({ name: x.b.name, MTT: x.outletAge, vVein: x.vVein, ...app.R.boneStats(x) })),
      disc: app.S.snaps.filter((s, i) => i % 18 === 0).map((s) => ({ h: s.t / 3600, ...s.c, risk: s.risk, front: s.front })),
      muscle: app.worldA.muscle ? { v0: app.worldA.muscle.v0 } : null,
      shots: app.story.shots.map((s) => ({ id: s.id, t0: s.t0, mm: s.mm, zoom: s.s / app.story.wide.s })),
    };
  }
})();
