import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { shared } from './materials.js';
import { buildTissueMap, buildSO2Texture, NutrientTexture } from './tissuemap.js';
import { buildAnatomy } from './anatomy.js';
import { Particles } from './particles.js';
import { HUD } from './hud.js';
import { SCENES } from './scenes.js';

const qs = new URLSearchParams(location.search);
const status = (s) => { const e = document.getElementById('loading-msg'); if (e) e.textContent = s; };
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// Final grade: lens vignette, slight chromatic aberration toward the edges, film grain.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFade: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse; uniform float uTime; uniform float uFade; uniform vec2 uRes; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 c = vUv - .5;
  float r2 = dot(c, c);
  vec2 off = c * r2 * .012;
  vec3 col;
  col.r = texture2D(tDiffuse, vUv - off).r;
  col.g = texture2D(tDiffuse, vUv).g;
  col.b = texture2D(tDiffuse, vUv + off).b;
  float vig = smoothstep(.85, .18, r2 * 1.6);
  col *= mix(.38, 1., vig);
  col += (h(vUv * uRes + fract(uTime * 7.1)) - .5) * .012;
  gl_FragColor = vec4(col * uFade, 1.);
}`,
};

async function main() {
  status('solving Windkessel beat…'); await nextFrame();
  const world = { discSpeed: 3000, slow: false, paused: false };
  world.heart = new SP.Heart();
  world.csf = new SP.CSF(world.heart);
  status('solving Darcy marrow perfusion (SOR, 4 bodies)…'); await nextFrame();
  world.bones = SP.bodies.filter((b) => !b.ghost).map((b) => new SP.Bone(b, 20));
  world.discs = SP.discs.map((d) => new SP.Disc(d));
  window.world = world;

  status('rasterising tissue distance fields…'); await nextFrame();
  const tm = buildTissueMap();
  shared.uMap.value = tm.tex; shared.uMapRect.value.copy(tm.rect);
  const so2 = buildSO2Texture(world.bones);
  shared.uSO2.value = so2.tex; shared.uSO2Rect.value.copy(so2.rect);
  const nutr = new NutrientTexture(world.discs);
  shared.uNutr.value = nutr.tex; shared.uNutrRect.value.copy(nutr.rect);

  status('compiling shaders…'); await nextFrame();
  const canvas = document.getElementById('gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const DPR = Math.min(window.devicePixelRatio || 1, Number(qs.get('dpr')) || 1.5);
  renderer.setPixelRatio(DPR);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020203);
  const camera = new THREE.PerspectiveCamera(30, 1, 5, 3000);
  buildAnatomy(scene);
  const parts = new Particles(world, scene, 800);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bokeh = new BokehPass(scene, camera, { focus: 80, aperture: 0.0, maxblur: 0.006 });
  composer.addPass(bokeh);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.5, 0.95);
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  if (qs.has('exp')) shared.uExposure.value = Number(qs.get('exp'));
  if (qs.has('bloom')) bloom.strength = Number(qs.get('bloom'));
  if (qs.has('nodof')) bokeh.enabled = false;
  window.__dbg = { shared, bloom, bokeh, renderer, camera, grade };

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    parts.setScale((h * DPR) / (2 * Math.tan((camera.fov * Math.PI) / 360)));
    grade.uniforms.uRes.value.set(w * DPR, h * DPR);
  }
  window.addEventListener('resize', resize);
  resize();
  status('compiling shaders (raymarched bone takes a few seconds)…');
  await renderer.compileAsync(scene, camera);

  const hud = new HUD(world);
  // ---------------- scene director ----------------
  const dir = { i: 0, t: 0, auto: !qs.has('hold'), info: { target: new THREE.Vector3(), code: 'main' } };
  const ease = (x) => x * x * (3 - 2 * x);
  const mouse = new THREE.Vector2();
  window.addEventListener('pointermove', (e) => mouse.set(e.clientX / window.innerWidth - 0.5, e.clientY / window.innerHeight - 0.5));
  function enter(i, t0 = 0) {
    dir.i = (i + SCENES.length) % SCENES.length; dir.t = t0;
    const sc = SCENES[dir.i];
    if (sc.resetDisc && !qs.has('nodiscreset')) for (const d of world.discs) d.reset();
    hud.setScene(sc, dir.i, SCENES.length);
    dir.info.code = sc.code;
  }
  const lerp3 = (a, b, t) => new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  function placeCamera() {
    const sc = SCENES[dir.i], k = ease(Math.min(1, dir.t / sc.dur));
    const pos = lerp3(sc.from.pos, sc.to.pos, k), tgt = lerp3(sc.from.tgt, sc.to.tgt, k);
    const dist = pos.distanceTo(tgt);
    pos.x += mouse.x * dist * 0.08; pos.y -= mouse.y * dist * 0.08;
    camera.position.copy(pos); camera.lookAt(tgt);
    camera.fov = sc.from.fov; camera.updateProjectionMatrix();
    dir.info.target.copy(tgt);
    bokeh.uniforms.focus.value = dist;
    bokeh.uniforms.aperture.value = sc.aperture * 0.0011 * (qs.has('nodof') ? 0 : 1);
    // fade in/out at cuts
    const f = Math.min(1, dir.t / 0.6, (sc.dur - dir.t) / 0.6 + (dir.auto ? 0 : 1));
    grade.uniforms.uFade.value = Math.max(0, Math.min(1, f));
  }

  // ---------------- input ----------------
  window.addEventListener('keydown', (e) => {
    if (e.key >= '1' && e.key <= String(SCENES.length)) enter(Number(e.key) - 1);
    else if (e.key === ' ') { world.paused = !world.paused; e.preventDefault(); }
    else if (e.key === 'ArrowRight') enter(dir.i + 1);
    else if (e.key === 'ArrowLeft') enter(dir.i - 1);
    else if (e.key.toLowerCase() === 'a') dir.auto = !dir.auto;
    else if (e.key.toLowerCase() === 's') world.slow = !world.slow;
    else if (e.key.toLowerCase() === 'g') shared.uHeat.value = shared.uHeat.value > 0.5 ? 0 : 1;
    else if (e.key.toLowerCase() === 'h') document.body.classList.toggle('nohud');
  });
  document.querySelectorAll('[data-scene]').forEach((b) => b.addEventListener('click', () => enter(Number(b.dataset.scene))));

  // URL hooks for repeatable screenshots: ?scene=3&t=12&warm=40000&hold
  const startScene = Math.max(1, Number(qs.get('scene')) || 1) - 1;
  if (qs.has('warm')) { const T = Number(qs.get('warm')); for (const d of world.discs) while (d.time < T) d.advance(600, 150); }
  enter(startScene, Number(qs.get('t')) || 0);
  if (qs.has('warm') && SCENES[startScene].resetDisc) { const T = Number(qs.get('warm')); for (const d of world.discs) while (d.time < T) d.advance(600, 150); }
  if (qs.has('heat')) shared.uHeat.value = 1;
  if (qs.has('nohud')) document.body.classList.add('nohud');

  document.getElementById('loading').classList.add('done');
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!world.paused) {
      const dtr = dt * (world.slow ? 0.25 : 1);
      const H = world.heart;
      H.step(dtr);
      const f = H.at(H.boneF, H.theta);
      world.csf.step(dtr);
      for (const b of world.bones) b.step(dtr, f);
      for (const d of world.discs) d.advance(dtr * world.discSpeed);
      if (hud.frame % 6 === 0) nutr.update();
      shared.uTime.value += dtr;
      shared.uPulse.value = H.at(H.aoWall, H.theta);
      shared.uCsf.value = H.at(H.csfU, H.theta) / 12;
      parts.update();
      dir.t += dt;
      if (dir.auto && dir.t > SCENES[dir.i].dur) enter(dir.i + 1);
      if (!dir.auto && dir.t > SCENES[dir.i].dur) dir.t = SCENES[dir.i].dur;
    }
    placeCamera();
    grade.uniforms.uTime.value = now / 1000;
    composer.render();
    if (!document.body.classList.contains('nohud')) {
      try { hud.update(dir.info); hud.project(camera, window.innerWidth, window.innerHeight); } catch (e) { console.warn(e); }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  setTimeout(() => { window.__ready = true; }, 1500);
}

main().catch((e) => { status('error: ' + e.message); console.error(e); });
