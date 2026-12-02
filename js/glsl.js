// Shared GLSL: hashing, value noise, fbm, Worley cells, and a "wet tissue" lighting model.
// World units are millimetres. The cut (midsagittal) plane is z = 0, the viewer sits at +z.

export const NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= .5; } return s; }
float fbm3(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.07 + vec2(4.1, 2.3); a *= .5; } return s / .875; }
// Worley: x = F1, y = F2, z = id of nearest cell, w unused
vec3 worley(vec2 p){
  vec2 n = floor(p), f = fract(p); float F1 = 8., F2 = 8., id = 0.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
    vec2 g = vec2(float(i), float(j)); vec2 o = .15 + .7 * hash22(n + g); vec2 r = g + o - f; float d = dot(r, r);
    if (d < F1){ F2 = F1; F1 = d; id = hash12(n + g + 3.7); } else if (d < F2) F2 = d;
  }
  return vec3(sqrt(F1), sqrt(F2), id);
}
vec3 srgb(vec3 c){ return pow(c, vec3(2.2)); }
`;

// Lighting: warm key softbox, cool fill, wrap diffuse for subsurface look, two specular lobes,
// and a fake softbox reflection that gives the "wet specimen under studio light" highlights.
export const LIGHT = /* glsl */ `
uniform vec3 uKey;
uniform vec3 uFill;
uniform float uExposure;
vec3 wetShade(vec3 albedo, vec3 N, vec3 V, float gloss, float spec, float sss, float ao, vec3 sssTint){
  vec3 L1 = normalize(uKey), L2 = normalize(uFill);
  vec3 c1 = vec3(1.0, .93, .84) * 2.4, c2 = vec3(.55, .66, .95) * .75;
  float n1 = dot(N, L1), n2 = dot(N, L2);
  float d1 = max((n1 + sss) / (1. + sss), 0.), d2 = max((n2 + sss) / (1. + sss), 0.);
  vec3 col = albedo * (c1 * d1 + c2 * d2 + vec3(.20, .16, .17));
  // subsurface bleed: light leaks back through the terminator in a saturated tint
  col += albedo * sssTint * sss * .55 * (1. - abs(n1)) * c1;
  col *= ao;
  float NV = max(dot(N, V), 0.);
  float F = .035 + .965 * pow(1. - NV, 5.);
  vec3 H1 = normalize(L1 + V), H2 = normalize(L2 + V);
  float sharp = pow(max(dot(N, H1), 0.), mix(40., 900., gloss)) * mix(2., 18., gloss);
  float broad = pow(max(dot(N, H1), 0.), 18.) * .35;
  float sp2 = pow(max(dot(N, H2), 0.), mix(30., 500., gloss)) * mix(1., 7., gloss);
  vec3 R = reflect(-V, N);
  float box = smoothstep(.80, .97, dot(R, normalize(vec3(-.45, .62, .64))));
  float box2 = smoothstep(.90, .99, dot(R, normalize(vec3(.6, .35, .72)))) * .5;
  col += spec * (c1 * (sharp + broad) * (.3 + F) + c2 * sp2 * (.3 + F) + vec3(1., .97, .93) * (box + box2) * (.25 + 2.5 * F) * gloss * 2.2) * ao;
  return col * uExposure;
}
`;

export const VERT_WORLD = /* glsl */ `
varying vec3 vWorld;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
