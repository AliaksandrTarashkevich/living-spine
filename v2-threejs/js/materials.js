// Procedural cut-face materials. Every face samples the tissue SDF map (tissuemap.js), so the
// anatomy the shaders draw is exactly the geometry the v1 solvers run on.
import * as THREE from 'three';
import { NOISE, LIGHT, VERT_WORLD } from './glsl.js';

export const shared = {
  uKey: { value: new THREE.Vector3(-0.55, 0.75, 0.9) },
  uFill: { value: new THREE.Vector3(0.8, -0.35, 0.6) },
  uExposure: { value: 0.45 },
  uTime: { value: 0 },
  uPulse: { value: 0 },      // arterial pressure at lumbar level, normalised 0..1 (heart.js)
  uCsf: { value: 0 },        // CSF mean velocity / 12 mm/s, + cranial (heart.js / csf.js)
  uMap: { value: null },
  uMapRect: { value: new THREE.Vector4() },
  uSO2: { value: null },
  uSO2Rect: { value: new THREE.Vector4() },
  uNutr: { value: null },
  uNutrRect: { value: new THREE.Vector4() },
  uHeat: { value: 0 },       // 0 = photographic, 1 = nutrient heat-map overlay on discs
  uBodyYm: { value: [125, 90.5, 56, 21, -14] },
  uDiscYm: { value: [107.75, 73.25, 38.5, 3.5] },
};

const MAPFN = /* glsl */ `
uniform sampler2D uMap; uniform vec4 uMapRect;
vec4 tmap(vec2 p){ return texture2D(uMap, (p - uMapRect.xy) / uMapRect.zw); }
uniform float uTime; uniform float uPulse; uniform float uCsf;
uniform float uBodyYm[5]; uniform float uDiscYm[4];
float nearestBodyYm(float y){ float b = uBodyYm[0]; for (int i = 1; i < 5; i++) if (abs(y - uBodyYm[i]) < abs(y - b)) b = uBodyYm[i]; return b; }
float nearestDiscYm(float y){ float b = uDiscYm[0]; for (int i = 1; i < 4; i++) if (abs(y - uDiscYm[i]) < abs(y - b)) b = uDiscYm[i]; return b; }
`;

function mat(frag, opts = {}, vert = VERT_WORLD) {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: vert,
    fragmentShader: frag,
    extensions: { derivatives: true },
    ...opts,
  });
}

// ---------------------------------------------------------------------------------------------
// Cancellous bone: two Worley layers of pores, warped, raymarched with parallax occlusion so the
// pores have real depth when the camera moves. Pore floors carry marrow whose colour comes from
// the solved SO2 field (bright arterial red near the inflow, darker venous red near the outlet).
export function boneFaceMaterial() {
  return mat(/* glsl */ `
${NOISE}
${LIGHT}
${MAPFN}
uniform sampler2D uSO2; uniform vec4 uSO2Rect;
varying vec3 vWorld;
float gDense; float gFine; float gVeinY; float gVeinOn;
float boneH(vec2 p){
  vec2 q = p + .6 * vec2(vnoise(p * .3), vnoise(p * .3 + 7.1)) + .22 * vec2(vnoise(p * 1.2 + 2.), vnoise(p * 1.2 + 9.));
  // marrow spaces = union of two Worley pore sets; e is an approximate signed distance (mm) to a
  // pore wall: e < 0 inside a pore. Radii are big enough that neighbours merge into a network.
  float ca = mix(2.1, 1.3, gFine), cb = mix(.85, .65, gFine);
  vec3 a = worley(q / ca);
  float ra = mix(.38, .64, a.z) * (1. - .85 * gDense);
  vec3 b = worley(q / cb + 17.3);
  float rb = mix(.24, .46, b.z) * (1. - .95 * gDense);
  float e = min((a.x - ra) * ca, (b.x - rb) * cb);
  if (gVeinOn > .5){
    // basivertebral vein: a smooth channel from the centrum to the posterior foramen
    float wob = .6 * sin(p.x * .35 + gVeinY) + .35 * vnoise(p * .5);
    float hw = mix(.5, 1.3, smoothstep(14., 33., p.x)) * smoothstep(12.5, 16., p.x) * step(p.x, 34.6);
    e = min(e, (abs(p.y - gVeinY - wob) - hw) * 1.2);
  }
  // rounded strut shoulders, concave pits, flat dark floors
  return smoothstep(-.55, .28, e);
}
void main(){
  vec2 p = vWorld.xy;
  vec4 m = tmap(p);
  float sdf = m.r;
  if (sdf < -0.05) discard;
  bool body = m.a > -0.3;
  float discD = -m.g;                          // distance to disc (positive here)
  gDense = 1. - smoothstep(.45, 2.6, sdf);     // cortical shell -> cancellous
  float endplate = body ? 1. - smoothstep(.3, 2.4, discD) : 0.;
  gDense = max(gDense, endplate * .55);
  gFine = body ? .0 : .65;
  gVeinOn = body ? 1. : 0.; gVeinY = nearestBodyYm(p.y);                      // posterior elements: finer, denser trabeculae
  vec3 V = normalize(cameraPosition - vWorld);
  // ---- parallax occlusion march into the pore height field ----
  float depth = 1.7;
  float nS = mix(30., 12., V.z);
  float ls = 1. / nS;
  vec2 dp = -V.xy / max(V.z, .25) * depth * ls;
  vec2 cp = p; float ld = 0.; float h = boneH(cp); float hPrev = h; float ldPrev = 0.;
  for (int i = 0; i < 30; i++){
    if (float(i) >= nS || ld >= 1. - h) break;
    hPrev = h; ldPrev = ld; cp += dp; ld += ls; h = boneH(cp);
  }
  // linear refine between last two samples
  float a0 = (1. - hPrev) - ldPrev, a1 = ld - (1. - h);
  float t = a0 / max(a0 + a1, 1e-4);
  cp -= dp * (1. - t);
  h = boneH(cp);
  float e = .045;
  float hx = boneH(cp + vec2(e, 0.)) - boneH(cp - vec2(e, 0.));
  float hy = boneH(cp + vec2(0., e)) - boneH(cp - vec2(0., e));
  vec3 N = normalize(vec3(-hx * depth / (2. * e), -hy * depth / (2. * e), 1.));
  float deep = 1. - h;
  // ---- albedo ----
  vec4 so = texture2D(uSO2, (p - uSO2Rect.xy) / uSO2Rect.zw);
  float s = body ? so.r : .75;
  vec3 oxy = srgb(vec3(.64, .13, .14)), deo = srgb(vec3(.34, .06, .12));
  vec3 blood = mix(deo, oxy, s) * (1. + .35 * uPulse);
  float stain = fbm3(cp * .55 + 3.);
  vec3 strut = mix(srgb(vec3(.92, .60, .56)), srgb(vec3(.74, .26, .30)), .35 + .6 * stain);
  strut = mix(strut, srgb(vec3(.94, .84, .74)), gDense * .75);
  if (!body) strut = mix(strut, srgb(vec3(.94, .82, .70)), .5);
  vec3 marrow = mix(blood * 1.25, blood * .6, smoothstep(.15, 1., deep));
  float inPore = smoothstep(.06, .30, deep);
  vec3 alb = mix(strut, marrow, inPore);
  // red marrow seeping over the strut tops
  alb = mix(alb, blood * 1.3, (1. - gDense) * .4 * smoothstep(.45, .8, fbm3(cp * 1.7)) * (1. - inPore));
  // subchondral capillary tufts next to the endplate
  if (endplate > .05){
    vec3 cw = worley(p * 1.9 + 40.);
    float cap = (1. - smoothstep(.10, .22, cw.x)) * step(.55, cw.z) * endplate;
    alb = mix(alb, srgb(vec3(.75, .06, .08)), cap * .85);
  }
  // basivertebral vein: the channel floor carries venous (low-SO2) blood
  float vein = 0.;
  if (body){
    float wob = .6 * sin(p.x * .35 + gVeinY) + .35 * vnoise(p * .5);
    float hw = mix(.5, 1.3, smoothstep(14., 33., p.x)) * smoothstep(12.5, 16., p.x) * step(p.x, 34.6);
    vein = (1. - smoothstep(hw - .3, hw + .1, abs(cp.y - gVeinY - wob))) * step(.01, hw);
    alb = mix(alb, deo * (1.5 + .5 * uPulse) * (.75 + .5 * fbm3(cp * vec2(.25, 1.6) - vec2(uTime * .8, 0.))), vein * inPore);
  }
  // cortical rim: smooth ivory
  float rim = 1. - smoothstep(.0, .55, sdf);
  alb = mix(alb, srgb(vec3(.92, .84, .74)), rim * .8);
  float gloss = mix(.7, .9, max(inPore, vein));
  float ao = mix(1., .42, smoothstep(.1, .95, deep));
  ao = mix(ao, .85, vein);
  vec3 col = wetShade(alb, normalize(mix(N, vec3(0, 0, 1), rim)), V, gloss, mix(1.5, .45, smoothstep(.35, .9, deep)), .65, ao, vec3(1., .18, .12));
  // wet glints inside pores (blood meniscus)
  float glint = smoothstep(.985, 1., vnoise(cp * 9.)) * inPore;
  col += glint * .8;
  float alpha = smoothstep(-.05, .2, sdf);
  gl_FragColor = vec4(col, alpha);
}
`, { transparent: true });
}

// ---------------------------------------------------------------------------------------------
// Intervertebral disc: domed, glassy nucleus with concentric lamellae of the annulus, cartilage
// endplates, and an optional overlay of the solved glucose / O2 / pH fields.
export function discFaceMaterial() {
  const vert = /* glsl */ `
${MAPFN}
varying vec3 vWorld;
float domeZ(vec2 p){ vec4 m = tmap(p); return .55 * smoothstep(0., 3.5, m.g) + .55 * m.b; }
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  w.z += domeZ(w.xy);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
  return mat(/* glsl */ `
${NOISE}
${LIGHT}
${MAPFN}
uniform sampler2D uNutr; uniform vec4 uNutrRect; uniform float uHeat;
varying vec3 vWorld;
float domeZ(vec2 p){ vec4 m = tmap(p); return .55 * smoothstep(0., 3.5, m.g) + .55 * m.b; }
vec3 heat(float t){
  t = clamp(t, 0., 1.);
  vec3 a = vec3(.04,.05,.12), b = vec3(.42,.12,.43), c = vec3(.72,.2,.37), d = vec3(.94,.48,.23), e = vec3(.99,.89,.6);
  return t < .25 ? mix(a, b, t / .25) : t < .5 ? mix(b, c, (t - .25) / .25) : t < .75 ? mix(c, d, (t - .5) / .25) : mix(d, e, (t - .75) / .25);
}
void main(){
  vec2 p = vWorld.xy;
  vec4 m = tmap(p);
  if (m.g < -0.05) discard;
  float ym = nearestDiscYm(p.y);
  vec2 c = vec2(19.0, ym);
  vec2 e = (p - c) / vec2(17.5, 5.2);
  float r = length(e);
  float warp = fbm3(p * vec2(.18, .5) + 3.) * 1.4;
  // lamellae: concentric with the disc outline in the annulus, elliptical ripples in the nucleus
  float lamPhase = r * mix(9., 13., m.b) + warp * (1.2 - .6 * m.b) + .25 * sin(e.y * 9. + warp * 3.) - uTime * .06;
  float lam = sin(lamPhase * 6.2832);
  // surface: dome + ripple relief
  float ee = .12;
  float zx = domeZ(p + vec2(ee, 0.)) - domeZ(p - vec2(ee, 0.));
  float zy = domeZ(p + vec2(0., ee)) - domeZ(p - vec2(0., ee));
  vec2 g = vec2(zx, zy) / (2. * ee);
  float rip = .11 * cos(lamPhase * 6.2832);
  vec2 rg = normalize(e / vec2(17.5, 5.2) + 1e-4) * rip * 6.;
  vec3 N = normalize(vec3(-g - rg * (.6 + .4 * m.b), 1.));
  vec3 V = normalize(cameraPosition - vWorld);
  // base: pearly annulus -> translucent bluish nucleus with internal swirl
  float swirl = fbm(p * vec2(.25, .9) + vec2(uTime * .02, 0.));
  vec3 annulus = mix(srgb(vec3(.30, .36, .50)), srgb(vec3(.70, .75, .86)), .5 + .5 * lam);
  annulus *= .8 + .35 * fbm3(p * vec2(.9, 3.) + 2.);
  annulus = mix(annulus, srgb(vec3(.86, .78, .80)), .25 * smoothstep(.0, 1.4, 1.4 - m.g)); // outer rim faintly vascular-pink
  vec3 nucleus = mix(srgb(vec3(.16, .22, .40)), srgb(vec3(.60, .70, .92)), .25 + .65 * swirl * (.6 + .4 * lam));
  vec3 alb = mix(annulus, nucleus, smoothstep(.15, .75, m.b));
  // cartilage endplate: translucent hyaline band where the disc meets bone
  float cep = 1. - smoothstep(.1, .9, -m.r);
  alb = mix(alb, srgb(vec3(.88, .90, .97)), cep * .7);
  // solved nutrient fields
  vec4 nu = texture2D(uNutr, (p - uNutrRect.xy) / uNutrRect.zw);
  float glu = nu.r;
  vec3 col = wetShade(alb, N, V, .97, 1.6, .7, 1., vec3(.3, .45, 1.));
  // internal glow: forward-scattered light inside the gel, brighter where glucose is high
  col += srgb(vec3(.55, .70, 1.)) * .22 * m.b * (.6 + .4 * swirl);
  col += srgb(vec3(1., .80, .45)) * .35 * glu * glu * (1. - uHeat);
  col = mix(col, srgb(heat(glu)) * 1.25 + col * .15, uHeat * .85 * nu.a);
  gl_FragColor = vec4(col, smoothstep(-.05, .2, m.g));
}
`, { transparent: true }, vert);
}

// ---------------------------------------------------------------------------------------------
// Everything that is not bone or disc on the section, by position along the AP axis:
// prevertebral fat & psoas | ALL | (bodies) | PLL | Batson's venous plexus | dura (cut away: the
// thecal sac is a real 3-D trench) | epidural fat | ligamentum flavum | interspinous ligament |
// supraspinous ligament | multifidus/erector spinae | subcutaneous fat | dermis
export function softTissueMaterial() {
  const vert = /* glsl */ `
${NOISE}
${MAPFN}
varying vec3 vWorld;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec4 m = tmap(w.xy);
  float outB = max(-m.r, 0.), outD = max(-m.g, 0.);
  float near = exp(-outB / 1.4) * (1. - exp(-outD / .6));
  float x = w.x;
  float bulge = .9 * smoothstep(95., 102., x) * (vnoise(w.xy * vec2(.08, .05)) - .2) + .6 * smoothstep(128., 132., x) * vnoise(w.xy * .25);
  w.z += -.35 - 1.7 * near + bulge;
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
  return mat(/* glsl */ `
${NOISE}
${LIGHT}
${MAPFN}
varying vec3 vWorld;
// fibrous tissue: long glossy fibres along direction dir
float fibres(vec2 p, vec2 dir, float k){
  vec2 n = vec2(-dir.y, dir.x);
  float a = dot(p, n), b = dot(p, dir);
  return .5 + .5 * sin(a * k + 7. * fbm3(vec2(a * .35, b * .04)) + 2. * vnoise(vec2(a * 2., b * .3)));
}
void main(){
  vec2 p = vWorld.xy;
  float x = p.x, y = p.y;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (N.z < 0.) N = -N;
  vec3 alb; float gloss = .7, spec = .9, sss = .6; vec3 tint = vec3(1., .2, .15);
  float bump = 0., kb = 0.;   // scalar relief, turned into a normal from screen derivatives below
  float wob = 1.2 * (fbm3(vec2(y * .08, 1.)) - .5);
  float xs = x + wob;
  // sac: open trench (drawn by separate meshes)
  if (x > 38.35 && x < 54.65) discard;
  vec3 white = srgb(vec3(.90, .88, .86));
  float muscleEnd = 121. + 3. * (fbm3(vec2(y * .05, 4.)) - .5);
  if (xs < -14.){
    // psoas / prevertebral muscle, darker
    float st = fibres(p, normalize(vec2(.25, 1.)), 5.);
    alb = mix(srgb(vec3(.38, .06, .07)), srgb(vec3(.55, .12, .12)), st * .5 + .3 * fbm3(p * .2));
    bump = st; kb = .25;
  } else if (xs < -3.2 || (x > 38. && x < 57.4 + wob) || (x > muscleEnd && x < 147.)){
    // fat: glossy yellow lobules domed inside fibrous septa (prevertebral, epidural, subcutaneous)
    float sc = x > 100. ? 2.6 : x > 30. ? 1.4 : 2.2;
    vec3 w = worley(p / sc + 3.);
    float dome = sqrt(max(0., 1. - w.x * w.x * 1.6));
    alb = mix(srgb(vec3(.90, .64, .22)), srgb(vec3(1., .88, .52)), dome * .8 + .15 * w.z);
    float sept = 1. - smoothstep(.03, .11, w.y - w.x);
    alb = mix(alb, srgb(vec3(.90, .72, .66)), sept);
    bump = dome * sc; kb = .9;
    gloss = .97; spec = 1.6; sss = .9; tint = vec3(1., .6, .1);
  } else if (xs < 0.){
    // anterior longitudinal ligament
    float f = fibres(p, vec2(0., 1.), 9.);
    alb = mix(white, srgb(vec3(.80, .74, .74)), f * .6); bump = f; kb = .25;
    gloss = .85;
  } else if (x < 35.9){
    // posterior longitudinal ligament (+ anything behind discs/bodies)
    float f = fibres(p, vec2(0., 1.), 10.);
    alb = mix(white, srgb(vec3(.82, .76, .78)), f * .5); bump = f; kb = .2;
  } else if (x < 38.35){
    // anterior internal vertebral venous plexus (Batson): valveless veins, dark blood
    alb = srgb(vec3(.30, .02, .05)) * (1. + .3 * uPulse);
    gloss = 1.; spec = 1.4;
  } else if (xs < 63.){
    // ligamentum flavum: yellow elastic
    float f = fibres(p, normalize(vec2(.15, 1.)), 7.);
    alb = mix(srgb(vec3(.86, .70, .38)), srgb(vec3(.95, .82, .52)), f); bump = f; kb = .3;
    gloss = .85;
  } else if (xs < 91.){
    // interspinous ligament: oblique silvery fibre bundles with fat streaks
    float f = fibres(p, normalize(vec2(.55, 1.)), 4.5);
    float f2 = fibres(p + 3., normalize(vec2(.5, 1.)), 17.);
    alb = mix(srgb(vec3(.74, .66, .68)), srgb(vec3(.97, .95, .93)), f * .7 + f2 * .3);
    float fatS = smoothstep(.62, .78, fbm3(p * vec2(.3, .12)));
    alb = mix(alb, srgb(vec3(.95, .76, .40)), .7 * fatS);
    bump = f * .8 + f2 * .2; kb = .55;
    gloss = .9; spec = 1.2;
  } else if (xs < 96.){
    // supraspinous ligament
    float f = fibres(p, vec2(0., 1.), 12.);
    alb = mix(white, srgb(vec3(.97, .96, .94)), f); bump = f; kb = .35;
    gloss = .9;
  } else if (x <= muscleEnd){
    // multifidus / erector spinae: marbled skeletal muscle, perfused with every beat
    float st = fibres(p, normalize(vec2(.12, 1.)), 9.);
    float fb = fbm(p * vec2(.16, .045) + 5.);
    float marb = 1. - smoothstep(.0, .022, abs(fb - .52));                 // thin intramuscular fat lines
    float fas = 1. - smoothstep(.0, .012, abs(fbm3(p * vec2(.07, .02) + 11.) - .5)); // fascial septa
    float bundle = fbm3(p * vec2(.35, .08));
    alb = mix(srgb(vec3(.42, .05, .07)), srgb(vec3(.66, .14, .15)), st * .35 + .55 * bundle);
    alb *= 1. + .12 * uPulse;
    alb = mix(alb, srgb(vec3(.95, .86, .80)), max(marb * .75, fas * .85));
    bump = st * .15 + bundle * 2.5 - fas * .5; kb = .5;
    gloss = .85; spec = 1.2; sss = .8;
  } else {
    alb = mix(srgb(vec3(.88, .72, .66)), srgb(vec3(.95, .85, .80)), fbm3(p * .4));
  }
  if (kb > 0.){
    float lx = max(length(dFdx(vWorld)), 1e-4), ly = max(length(dFdy(vWorld)), 1e-4);
    N = normalize(N + vec3(-dFdx(bump) / lx, dFdy(bump) / ly, 0.) * kb);
  }
  // dura cut edge
  float dEdge = min(abs(x - 38.35), abs(x - 54.65));
  alb = mix(alb, srgb(vec3(.93, .93, .95)), 1. - smoothstep(.0, .5, dEdge));
  float ao = 1.;
  vec4 m = tmap(p);
  ao = mix(.45, 1., smoothstep(0., 1.6, -m.r)) * mix(.6, 1., smoothstep(0., .8, -m.g));
  vec3 col = wetShade(alb, N, V, gloss, spec, sss, ao, tint);
  gl_FragColor = vec4(col, 1.);
}
`, {}, vert);
}

// Dural wall of the thecal sac, seen from inside the trench: pearly, faintly fibrous, translucent.
export function duraMaterial() {
  return mat(/* glsl */ `
${NOISE}
${LIGHT}
varying vec3 vWorld;
void main(){
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(N, V) < 0.) N = -N;
  float f = .5 + .5 * sin(vWorld.y * 3. + 4. * fbm3(vWorld.yz * vec2(.08, .5)));
  vec3 alb = mix(vec3(.68, .70, .76), vec3(.88, .89, .92), f);
  float depth = clamp(-vWorld.z / 16., 0., 1.);
  vec3 col = wetShade(alb, N, V, .9, 1.0, .8, mix(1., .25, depth), vec3(.4, .5, 1.));
  gl_FragColor = vec4(col, 1.);
}
`, { side: THREE.DoubleSide });
}

// Back of the trench: CSF-filled sac fading into darkness, with an inner arachnoid sheen.
export function sacBackMaterial() {
  return mat(/* glsl */ `
${NOISE}
uniform float uExposure;
varying vec3 vWorld;
void main(){
  float n = fbm(vWorld.xy * vec2(.3, .05));
  vec3 col = mix(vec3(.004, .007, .014), vec3(.03, .045, .07), n) * (1. + .6 * abs(uCsf));
  gl_FragColor = vec4(col * uExposure, 1.);
}
`.replace('uniform float uExposure;', 'uniform float uExposure; uniform float uCsf;'));
}

// Cauda equina nerve roots: instanced cylinders. Each root is displaced along its length by the
// local CSF velocity (root.dy = 0.3 mm x u/umax) and sways a little sideways.
export function rootMaterial() {
  const vert = /* glsl */ `
attribute vec4 aRoot; // x: phase, y: radius, z: lateral sway amp, w: shade
uniform float uTime; uniform float uCsf;
varying vec3 vWorld; varying vec3 vN; varying vec4 vRoot; varying vec2 vUv;
void main(){
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  float s = sin(w.y * .045 + aRoot.x) ;
  w.y += .3 * uCsf * 3.0 * (1. + .3 * s);
  w.x += aRoot.z * (sin(uTime * .7 + aRoot.x + w.y * .03) * .25 + uCsf * .5 * s);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vRoot = aRoot; vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
  return new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: vert,
    fragmentShader: /* glsl */ `
${NOISE}
${LIGHT}
uniform float uTime;
varying vec3 vWorld; varying vec3 vN; varying vec4 vRoot; varying vec2 vUv;
void main(){
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vN);
  float fib = .5 + .5 * sin(vUv.x * 60. + 6. * fbm3(vec2(vUv.x * 4., vWorld.y * .05 + vRoot.x)));
  vec3 alb = mix(srgb(vec3(.82, .78, .72)), srgb(vec3(.97, .95, .90)), fib) * mix(.75, 1., vRoot.w);
  // vasa nervorum: thin red vessels running along the root
  float ves = 1. - smoothstep(.0, .025, abs(fract(vUv.x * 2. + .3 * sin(vWorld.y * .1 + vRoot.x)) - .5));
  alb = mix(alb, srgb(vec3(.7, .1, .1)), ves * .55 * step(.6, vRoot.w));
  float depth = clamp(-vWorld.z / 16., 0., 1.);
  vec3 col = wetShade(alb, N, V, .85, 1.1, .7, mix(1., .18, depth * depth), vec3(1., .5, .3));
  gl_FragColor = vec4(col, 1.);
}`,
  });
}

// Glossy dark venous blood (Batson's plexus tube)
export function veinMaterial() {
  return mat(/* glsl */ `
${NOISE}
${LIGHT}
uniform float uPulse;
varying vec3 vWorld;
void main(){
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld))); if (dot(N, V) < 0.) N = -N;
  vec3 alb = srgb(vec3(.36, .03, .07)) * (1. + .25 * uPulse + .15 * fbm3(vWorld.xy * .4));
  vec3 col = wetShade(alb, N, V, 1., 1.6, .6, 1., vec3(1., .1, .1));
  gl_FragColor = vec4(col, 1.);
}
`);
}
