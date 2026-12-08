// Particle layers. Positions come straight from the v1 solvers every frame:
//   blood parcels  <- SP.Bone.parts  (RK2 advection on the Darcy velocity field)
//   glucose tracers<- SP.Disc.parts  (Monte-Carlo random walk with local diffusivity + uptake)
//   CSF tracers    <- SP.CSF.parts   (Womersley velocity profile, 5 levels, pulse-wave delay)
import * as THREE from 'three';
import { shared } from './materials.js';

const SPRITE_VERT = /* glsl */ `
attribute vec4 aCol;   // rgb, intensity
attribute vec2 aMeta;  // size (mm), style (0 dot, 1 ring, 2 sparkle)
uniform float uScale; uniform float uTime;
varying vec4 vCol; varying float vStyle; varying float vSeed;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vCol = aCol; vStyle = aMeta.y; vSeed = fract(sin(dot(position.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_PointSize = max(1.5, aMeta.x * uScale / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const SPRITE_FRAG = /* glsl */ `
varying vec4 vCol; varying float vStyle; varying float vSeed;
uniform float uTime;
void main(){
  vec2 c = gl_PointCoord * 2. - 1.;
  float r = length(c);
  float a;
  if (vStyle > 1.5){
    // sparkle: hot core + 4-point star
    float star = max(1. - smoothstep(0., .12, abs(c.x)) , 1. - smoothstep(0., .12, abs(c.y))) * (1. - r);
    a = exp(-r * r * 9.) + .6 * star;
    a *= .65 + .35 * sin(uTime * 7. + vSeed * 40.);
  } else if (vStyle > .5){
    // ring (hexagon-ish outline)
    vec2 q = abs(c);
    float hex = max(q.x * .866 + q.y * .5, q.y);
    a = 1. - smoothstep(.05, .14, abs(hex - .72));
  } else {
    a = exp(-r * r * 4.5) ;
  }
  if (a < .01) discard;
  gl_FragColor = vec4(vCol.rgb * vCol.a * a, a);
}`;

function spriteMaterial(scale) {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: scale }, uTime: shared.uTime },
    vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}
function layer(n, scale, opts = {}) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), meta = new Float32Array(n * 2);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aMeta', new THREE.BufferAttribute(meta, 2).setUsage(THREE.DynamicDrawUsage));
  const m = spriteMaterial(scale);
  if (opts.noDepth) m.depthTest = false;
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = opts.order || 10;
  return { pts, pos, col, meta, g, n };
}
function flush(L, count) {
  L.g.setDrawRange(0, count);
  for (const k of ['position', 'aCol', 'aMeta']) L.g.attributes[k].needsUpdate = true;
}

// SO2 -> blood colour (same mapping as the marrow shader, but emissive so bloom catches it)
function bloodRGB(s, out) {
  const t = Math.min(1, Math.max(0, (s - 0.5) / 0.47));
  out[0] = 0.55 + 0.45 * t; out[1] = 0.05 + 0.12 * t; out[2] = 0.28 - 0.08 * t;
  return out;
}

export class Particles {
  constructor(world, scene, pxScale) {
    this.w = world;
    const TR = (this.TR = 6); // trail length for blood parcels
    this.bloodN = world.bones.reduce((s, b) => s + b.parts.length, 0);
    this.blood = layer(this.bloodN * TR, pxScale, { order: 12 });
    this.hist = world.bones.map((b) => b.parts.map((p) => { const h = new Float32Array(TR * 3); for (let i = 0; i < TR; i++) { h[i * 3] = p.x; h[i * 3 + 1] = p.y; h[i * 3 + 2] = 0; } return h; }));
    this.glu = layer(world.discs.reduce((s, d) => s + d.parts.length, 0), pxScale, { order: 13, noDepth: true });
    this.csf = layer(world.csf.parts.length, pxScale, { order: 11 });
    this.csfZ = world.csf.parts.map(() => -0.6 - Math.random() * 13.5);
    scene.add(this.blood.pts, this.glu.pts, this.csf.pts);
    this.frame = 0;
  }
  update() {
    const W = this.w, rgb = [0, 0, 0];
    // ---- blood parcels with trails ----
    const B = this.blood, TR = this.TR; let n = 0;
    const rec = this.frame % 2 === 0;
    W.bones.forEach((bone, bi) => bone.parts.forEach((p, pi) => {
      const h = this.hist[bi][pi];
      let z = 0.25;
      if (p.mode === 1) z = 0.3; else if (p.mode === 2) z = 0.75;
      // teleports (respawn) reset the trail
      const jump = Math.abs(h[0] - p.x) + Math.abs(h[1] - p.y) > 3;
      if (jump) for (let i = 0; i < TR; i++) { h[i * 3] = p.x; h[i * 3 + 1] = p.y; h[i * 3 + 2] = z; }
      else if (rec) { h.copyWithin(3, 0, (TR - 1) * 3); }
      h[0] = p.x; h[1] = p.y; h[2] = z;
      bloodRGB(bone.so2(p.age), rgb);
      const a = p.a === undefined ? 1 : p.a;
      const boost = p.mode === 0 ? 1.4 : 2.6;
      for (let i = 0; i < TR; i++) {
        const f = 1 - i / TR;
        B.pos[n * 3] = h[i * 3]; B.pos[n * 3 + 1] = h[i * 3 + 1]; B.pos[n * 3 + 2] = h[i * 3 + 2];
        B.col[n * 4] = rgb[0]; B.col[n * 4 + 1] = rgb[1]; B.col[n * 4 + 2] = rgb[2]; B.col[n * 4 + 3] = boost * a * f * f;
        B.meta[n * 2] = (p.mode === 0 ? 0.55 : 0.8) * (0.55 + 0.45 * f); B.meta[n * 2 + 1] = 0;
        n++;
      }
    }));
    flush(B, n);
    // ---- glucose tracers in the discs ----
    const G = this.glu; n = 0;
    for (const d of W.discs) for (const p of d.parts) {
      G.pos[n * 3] = p.x; G.pos[n * 3 + 1] = p.y; G.pos[n * 3 + 2] = 1.3;
      const fresh = p.fresh > 0.35;
      if (fresh) { G.col.set([0.55, 1.0, 0.65, 1.6], n * 4); G.meta[n * 2] = 0.9; G.meta[n * 2 + 1] = 1; }
      else { G.col.set([1.0, 0.97, 0.88, 2.6], n * 4); G.meta[n * 2] = 0.95; G.meta[n * 2 + 1] = 2; }
      n++;
    }
    flush(G, n);
    // ---- CSF tracers in the thecal sac ----
    const C = this.csf, csf = W.csf; n = 0;
    csf.parts.forEach((p, i) => {
      const u = Math.abs(csf.velocity(p.x, p.y));
      C.pos[n * 3] = p.x; C.pos[n * 3 + 1] = p.y; C.pos[n * 3 + 2] = this.csfZ[i];
      const k = 0.6 + Math.min(1.6, u / 6);
      C.col.set([0.55, 0.85, 1.0, k], n * 4);
      C.meta[n * 2] = 0.6; C.meta[n * 2 + 1] = 0;
      n++;
    });
    flush(C, n);
    this.frame++;
  }
  setScale(s) { for (const L of [this.blood, this.glu, this.csf]) L.pts.material.uniforms.uScale.value = s; }
}
