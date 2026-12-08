// Builds the 3-D specimen: a midsagittal cut through L2–S1. Cut faces are shader planes that
// sample the tissue SDF; behind them sit real extruded volumes (cortical walls, disc walls),
// an open thecal-sac trench with cauda-equina roots, and Batson's venous plexus.
import * as THREE from 'three';
import * as M from './materials.js';
import { MAP, archOutline } from './tissuemap.js';

function bodyPts(b) {
  const pts = [], W = SP.W;
  for (let x = 0; x <= W + 1e-6; x += 0.5) pts.push([x, SP.bodyTop(b, x)]);
  for (let y = b.y1; y >= b.y0 - 1e-6; y -= 0.5) pts.push([SP.bodyPost(b, y), y]);
  for (let x = W; x >= -1e-6; x -= 0.5) pts.push([x, SP.bodyBot(b, x)]);
  for (let y = b.y0; y <= b.y1 + 1e-6; y += 0.5) pts.push([SP.bodyAnt(b, y), y]);
  return pts;
}
function discPts(d) {
  const pts = [], W = SP.W;
  for (let x = 0; x <= W + 1e-6; x += 0.5) pts.push([x, SP.discHigh(d, x)]);
  for (let y = d.y1; y >= d.y0 - 1e-6; y -= 0.25) pts.push([SP.discPost(d, y), y]);
  for (let x = W; x >= -1e-6; x -= 0.5) pts.push([x, SP.discLow(d, x)]);
  for (let y = d.y0; y <= d.y1 + 1e-6; y += 0.25) pts.push([SP.discAnt(d, y), y]);
  return pts;
}
function extrude(pts, depth, mat) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 4 });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const mesh = new THREE.Mesh(g, [hidden, mat]);
  mesh.position.z = -depth - 0.02;
  return mesh;
}
function plane(x0, y0, x1, y1, sx, sy, mat, z = 0) {
  const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0, sx, sy);
  const m = new THREE.Mesh(g, mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z);
  return m;
}

export function buildAnatomy(scene) {
  const g = new THREE.Group();
  scene.add(g);

  // lights for the standard-material volumes behind the cut
  const key = new THREE.DirectionalLight(0xfff0dd, 2.4);
  key.position.copy(M.shared.uKey.value).multiplyScalar(200);
  const fill = new THREE.HemisphereLight(0xb8c8ff, 0x401010, 0.7);
  scene.add(key, fill);

  // ---- soft tissue background (finely tessellated: it sags into gutters next to bone) ----
  const soft = plane(MAP.x0 + 1, MAP.y0 + 1, MAP.x1 - 1, MAP.y1 - 1, 520, 480, M.softTissueMaterial());
  soft.renderOrder = 0;
  g.add(soft);

  // ---- bone volumes: cortical side walls visible where the soft tissue sags ----
  const cortex = new THREE.MeshPhysicalMaterial({ color: 0xe8d2bd, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.15, sheen: 0.4, sheenColor: 0xff8f80 });
  for (const b of SP.bodies) g.add(extrude(bodyPts(b), 20, cortex));
  for (const b of SP.bodies.filter((b) => !b.ghost)) g.add(extrude(archOutline(b), 5, cortex));
  const discWall = new THREE.MeshPhysicalMaterial({ color: 0xc9d3e6, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.6, sheenColor: 0x9fb8ff });
  for (const d of SP.discs) g.add(extrude(discPts(d), 18, discWall));

  // ---- cut faces ----
  const boneFace = plane(-3, -30, 97, 141, 1, 1, M.boneFaceMaterial(), 0);
  boneFace.renderOrder = 2;
  g.add(boneFace);
  const discFace = plane(-3, -4, 38, 114, 140, 420, M.discFaceMaterial(), 0);
  discFace.renderOrder = 3;
  g.add(discFace);

  // ---- thecal sac: open trench, dural walls, back wall ----
  const y0 = MAP.y0 + 1, y1 = MAP.y1 - 1, D = 16;
  const sx0 = SP.duraA, sx1 = SP.duraP;
  const back = plane(sx0, y0, sx1, y1, 1, 1, M.sacBackMaterial(), -D);
  g.add(back);
  const duraMat = M.duraMaterial();
  for (const x of [sx0, sx1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(D, y1 - y0, 1, 1), duraMat);
    w.rotation.y = Math.PI / 2;
    w.position.set(x, (y0 + y1) / 2, -D / 2);
    g.add(w);
  }

  // ---- cauda equina: nerve roots in the sac ----
  const NR = 34;
  const rootGeo = new THREE.CylinderGeometry(1, 1, y1 - y0, 14, 40, true);
  const roots = new THREE.InstancedMesh(rootGeo, M.rootMaterial(), NR);
  const aRoot = new Float32Array(NR * 4);
  const rnd = mulberry(7);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < NR; i++) {
    const r = 0.45 + rnd() * 0.75;
    const z = -1.2 - Math.pow(rnd(), 0.8) * 13.5;
    const x = sx0 + 1.2 + r + rnd() * (sx1 - sx0 - 2.4 - 2 * r);
    dummy.position.set(x, (y0 + y1) / 2, z);
    dummy.rotation.set(0, 0, (rnd() - 0.5) * 0.04);
    dummy.scale.set(r, 1, r);
    dummy.updateMatrix();
    roots.setMatrixAt(i, dummy.matrix);
    aRoot.set([rnd() * 6.28, r, 0.2 + rnd() * 0.5, rnd()], i * 4);
  }
  rootGeo.setAttribute('aRoot', new THREE.InstancedBufferAttribute(aRoot, 4));
  roots.frustumCulled = false;
  g.add(roots);

  // ---- Batson's plexus: valveless venous channel between PLL and dura ----
  const vein = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, y1 - y0, 20, 1, true), M.veinMaterial());
  vein.position.set((SP.plexus[0] + SP.plexus[1]) / 2, (y0 + y1) / 2, -0.4);
  g.add(vein);

  return { group: g, roots };
}

export function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
