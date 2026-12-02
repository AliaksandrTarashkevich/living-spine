'use strict';
// Small numeric helpers shared by every module. Everything hangs off window.SP / window.U
// so the page works from file:// without a bundler or ES modules.
(function () {
  const U = (window.U = {});
  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.smooth = (e0, e1, x) => {
    const t = U.clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  // xorshift32, deterministic textures
  U.rng = (seed) => {
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  };
  U.gauss = (r) => {
    const u = Math.max(1e-9, r()), v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  U.randn = () => U.gauss(Math.random);

  // 256-entry RGB lookup table from [[t,'#rrggbb'],...]
  U.makeMap = (stops) => {
    const S = stops.map(([t, h]) => [t, parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
    const lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let k = 0;
      while (k < S.length - 2 && t > S[k + 1][0]) k++;
      const a = S[k], b = S[k + 1];
      const u = U.clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
      lut[i * 3] = a[1] + (b[1] - a[1]) * u;
      lut[i * 3 + 1] = a[2] + (b[2] - a[2]) * u;
      lut[i * 3 + 2] = a[3] + (b[3] - a[3]) * u;
    }
    lut.stops = stops;
    return lut;
  };
  U.mapRGB = (lut, t) => {
    const i = (U.clamp(t, 0, 1) * 255) | 0;
    return [lut[i * 3], lut[i * 3 + 1], lut[i * 3 + 2]];
  };
  U.mapCSS = (lut, t, a = 1) => {
    const [r, g, b] = U.mapRGB(lut, t);
    return `rgba(${r},${g},${b},${a})`;
  };

  // complex numbers as [re, im]
  U.C = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
    mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
    div: (a, b) => {
      const d = b[0] * b[0] + b[1] * b[1];
      return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
    },
    exp: (a) => {
      const e = Math.exp(a[0]);
      return [e * Math.cos(a[1]), e * Math.sin(a[1])];
    },
    scale: (a, s) => [a[0] * s, a[1] * s],
  };

  U.fmtClock = (s) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    if (h >= 48) return `${(s / 86400).toFixed(1)} days`;
    return `${h} h ${String(m).padStart(2, '0')} min`;
  };
})();
