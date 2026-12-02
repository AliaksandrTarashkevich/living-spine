'use strict';
// The heart drives everything. One beat is precomputed into 512-sample tables.
//  - Arterial pressure: three-element Windkessel (Zc, R, C) fed by a half-sine ejection,
//    integrated to periodic steady state. R is reset so MAP stays at 93 mmHg (baroreflex).
//  - Lumbar CSF flow: Monro–Kellie. Cerebral arterial inflow outruns venous outflow in systole,
//    so the excess (high-pass of arterial pressure) pushes CSF caudally; the wave reaches L3–L4
//    ~90 ms later and is low-passed by the compliant thecal sac.
//  - Marrow perfusion pulsatility, intraosseous and CSF pressures are low-passed arterial pressure.
(function () {
  const U = window.U;
  SP.Heart = class {
    constructor() {
      this.N = 512; this.hr = 72; this.theta = 0; this.beats = 0; this.csfK = null;
      this.build();
    }
    get T() { return 60 / this.hr; }
    setHR(hr) { this.hr = hr; this.build(); }
    step(dt) {
      this.theta += dt / this.T;
      while (this.theta >= 1) { this.theta -= 1; this.beats++; }
    }
    at(arr, th) {
      const N = this.N;
      const x = ((th % 1) + 1) % 1 * N;
      const i = Math.floor(x), f = x - i;
      return arr[i % N] * (1 - f) + arr[(i + 1) % N] * f;
    }
    build() {
      const N = this.N, T = this.T, dt = T / N;
      const shift = (a, sec) => {
        const s = Math.round(sec / dt), o = new Float64Array(N);
        for (let j = 0; j < N; j++) o[j] = a[(((j - s) % N) + N) % N];
        return o;
      };
      const lp = (a, tau) => {
        const o = new Float64Array(N), k = 1 - Math.exp(-dt / tau);
        let y = a[0];
        for (let p = 0; p < 8; p++) for (let j = 0; j < N; j++) { y += (a[j] - y) * k; if (p === 7) o[j] = y; }
        return o;
      };
      const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
      const wrapT = (t) => { let d = t % T; if (d > T / 2) d -= T; if (d < -T / 2) d += T; return d; };

      // ECG (seconds-based so QRS width does not stretch with heart rate)
      const qt = 0.30 * Math.sqrt(T / 0.833);
      const waves = [[-0.16, 0.13, 0.024], [-0.022, -0.1, 0.0065], [0, 1.0, 0.0095], [0.022, -0.24, 0.0095], [qt, 0.3, 0.045]];
      const ecg = new Float64Array(N);
      for (let j = 0; j < N; j++) {
        const t = j * dt; let v = 0;
        for (const [c, a, w] of waves) { const d = wrapT(t - c); v += a * Math.exp(-((d / w) ** 2)); }
        ecg[j] = v;
      }

      // Windkessel
      const Tej = U.clamp(0.3 - 0.0012 * (this.hr - 72), 0.19, 0.34), tpe = 0.05;
      const SV = 70, CO = SV / T, MAP = 93, R = MAP / CO, Cc = 1.35, Zc = 0.035;
      const Qpk = (SV * Math.PI) / (2 * Tej);
      const qin = new Float64Array(N);
      for (let j = 0; j < N; j++) { const s = j * dt - tpe; qin[j] = s >= 0 && s < Tej ? Qpk * Math.sin((Math.PI * s) / Tej) : 0; }
      let P = MAP; const pa = new Float64Array(N); const sub = 10, h = dt / sub;
      // @code heart
      for (let b = 0; b < 25; b++) for (let j = 0; j < N; j++) {
        for (let k = 0; k < sub; k++) P += ((qin[j] - P / R) / Cc) * h;
        if (b === 24) pa[j] = P + Zc * qin[j];
      // @end
      }
      const tn = tpe + Tej;
      for (let j = 0; j < N; j++) {
        const t = j * dt;
        pa[j] += -4.5 * Math.exp(-(((t - tn - 0.012) / 0.014) ** 2)) + 2.0 * Math.exp(-(((t - tn - 0.05) / 0.03) ** 2));
      }
      const paL = shift(pa, 0.07); // pulse transit heart -> lumbar arteries
      this.ecg = ecg; this.pa = pa; this.paL = paL; this.qin = qin;
      this.sys = Math.max(...paL); this.dia = Math.min(...paL); this.map = mean(paL);
      this.co = (CO * 60) / 1000; this.Tej = Tej;

      // CSF at L3–L4, +y = cranial (mm/s mean velocity across the sac)
      const paLow = lp(pa, 0.2);
      const hp = pa.map((v, j) => v - paLow[j]);
      let u = lp(shift(hp, 0.09), 0.03).map((v) => -v);
      if (this.csfK === null) this.csfK = 12 / Math.max(...u.map((v) => -v)); // 12 mm/s peak caudal at rest
      u = u.map((v) => v * this.csfK);
      const um = mean(u);
      this.csfU = u.map((v) => v - um);
      this.csfArea = 120; // mm², effective sac cross-section minus roots
      let sv = 0; for (let j = 0; j < N; j++) sv += Math.max(0, -this.csfU[j]) * dt;
      this.csfSV = (sv * this.csfArea) / 1000; // mL per beat
      this.pcsf = shift(lp(pa, 0.05), 0.03).map((v) => 10.5 + 0.05 * (v - MAP));

      // Marrow: flow follows (P_art - P_venous) through a compliant capillary bed
      const x = lp(paL, 0.12), xm = mean(x);
      this.boneF = x.map((v) => (v - 20) / (xm - 20));
      this.iop = x.map((v) => 24 + 0.09 * (v - xm));

      // Aortic velocity at L3 (mm/s, positive = caudal)
      const qs = shift(qin, 0.06);
      this.aoV = new Float64Array(N);
      for (let j = 0; j < N; j++) {
        const t = j * dt - 0.06;
        this.aoV[j] = 90 + (620 * qs[j]) / Qpk - 110 * Math.exp(-(((wrapT(t - tn - 0.05)) / 0.035) ** 2));
      }
      this.aoWall = paL.map((v) => (v - this.dia) / (this.sys - this.dia));
      this.pulse = this.aoWall;
      if (this.onBuild) this.onBuild();
    }
  };
})();
