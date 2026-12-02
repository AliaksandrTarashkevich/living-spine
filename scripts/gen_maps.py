"""Procedural tissue maps for the midsagittal cut face (run inside Blender: blender -b -P gen_maps.py).

Everything is numpy, driven by the analytic v1 geometry (spine_geom.py), so tissue boundaries
sit exactly where the physics in the browser overlay expects them. Outputs (data/maps/):
  height.exr  float32, millimetres, + towards the camera (true displacement in Cycles)
  albedo.png  sRGB base colour
  params.png  R roughness, G subsurface weight, B coat (wetness) weight, A droplet height
  preview.jpg small albedo preview for quick checks
"""
import os
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import spine_geom as G  # noqa: E402

OUT = os.path.join(HERE, '..', 'data', 'maps')
os.makedirs(OUT, exist_ok=True)

X0, X1, Y0, Y1 = -22.0, 112.0, -4.0, 126.0
RES = float(os.environ.get('SPINE_RES', 20))  # pixels per mm
NX, NY = int(round((X1 - X0) * RES)), int(round((Y1 - Y0) * RES))
t0 = time.time()
print(f'maps {NX}x{NY} @ {RES}px/mm')

xs = (X0 + (np.arange(NX) + 0.5) / RES).astype(np.float32)
ys = (Y0 + (np.arange(NY) + 0.5) / RES).astype(np.float32)
X, Y = np.meshgrid(xs, ys)  # row 0 = bottom (y0): matches Blender pixel order
PX, PY = X * RES, Y * RES   # pixel-unit coordinates for noise

rng_master = np.random.default_rng(7)


# ---------------------------------------------------------------- noise helpers
_fk = None


def _freqs():
    global _fk
    if _fk is None:
        fy = np.fft.fftfreq(NY).astype(np.float32)[:, None]
        fx = np.fft.rfftfreq(NX).astype(np.float32)[None, :]
        _fk = (fx, fy)
    return _fk


def blur(a, sx, sy=None):
    """Gaussian blur via FFT (periodic). sigmas in pixels."""
    sy = sx if sy is None else sy
    fx, fy = _freqs()
    k = np.exp(-2 * np.pi ** 2 * ((fx * sx) ** 2 + (fy * sy) ** 2)).astype(np.float32)
    return np.fft.irfft2(np.fft.rfft2(a) * k, s=a.shape).astype(np.float32)


def noise(sigma_mm, seed, sy_mm=None):
    r = np.random.default_rng(seed)
    n = blur(r.standard_normal((NY, NX)).astype(np.float32), sigma_mm * RES,
             (sy_mm if sy_mm is not None else sigma_mm) * RES)
    return n / (n.std() + 1e-9)


def fbm(sigma_mm, seed, octaves=4, sy_mm=None):
    out = np.zeros((NY, NX), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += amp * noise(sigma_mm / 2 ** o, seed + 17 * o, None if sy_mm is None else sy_mm / 2 ** o)
        tot += amp
        amp *= 0.55
    return out / tot


def worley(xm, ym, cell_mm, seed):
    """Jittered-grid Worley on (possibly warped) mm coordinates. Returns F1, F2 (mm) and a per-cell value."""
    gx, gy = (xm - X0) / cell_mm, (ym - Y0) / cell_mm
    ix, iy = np.floor(gx).astype(np.int32), np.floor(gy).astype(np.int32)
    o = 3
    ncx, ncy = int(ix.max()) + 2 * o + 2, int(iy.max()) + 2 * o + 2
    r = np.random.default_rng(seed)
    jx, jy, val = r.random((ncy, ncx), np.float32), r.random((ncy, ncx), np.float32), r.random((ncy, ncx), np.float32)
    F1 = np.full(gx.shape, 9.0, np.float32)
    F2 = np.full(gx.shape, 9.0, np.float32)
    V = np.zeros(gx.shape, np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx = np.clip(ix + dx + o, 0, ncx - 1)
            cy = np.clip(iy + dy + o, 0, ncy - 1)
            px = (ix + dx) + jx[cy, cx]
            py = (iy + dy) + jy[cy, cx]
            d = np.hypot(gx - px, gy - py)
            closer = d < F1
            F2 = np.where(closer, F1, np.minimum(F2, d))
            F1 = np.where(closer, d, F1)
            V = np.where(closer, val[cy, cx], V)
    return F1 * cell_mm, F2 * cell_mm, V


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = t[..., None] if np.ndim(t) == 2 and np.ndim(a) == 3 else t
    return a + (b - a) * t


def rgb(hexs):
    h = hexs.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], np.float32) ** 2.2  # to linear


# ---------------------------------------------------------------- region distances
def body_inside_dist(b):
    """Approximate inside distance (mm) to the body outline; negative outside."""
    top, bot = G.body_top(b, X), G.body_bot(b, X)
    ant, post = G.body_ant(b, Y), G.body_post(b, Y)
    return np.minimum.reduce([Y - bot, top - Y, X - ant, post - X]).astype(np.float32)


def poly_sdf(poly, pad=3.0):
    """Signed distance (mm, + inside) to a closed polygon, computed in its bounding box only."""
    d = np.full((NY, NX), -50.0, np.float32)
    x0, y0 = poly.min(0) - pad
    x1, y1 = poly.max(0) + pad
    i0, i1 = max(0, int((x0 - X0) * RES)), min(NX, int((x1 - X0) * RES) + 1)
    j0, j1 = max(0, int((y0 - Y0) * RES)), min(NY, int((y1 - Y0) * RES) + 1)
    px, py = X[j0:j1, i0:i1], Y[j0:j1, i0:i1]
    best = np.full(px.shape, 1e9, np.float32)
    inside = np.zeros(px.shape, bool)
    A, B = poly, np.roll(poly, -1, axis=0)
    for (ax, ay), (bx, by) in zip(A, B):
        ex, ey = bx - ax, by - ay
        t = np.clip(((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey + 1e-12), 0, 1)
        best = np.minimum(best, np.hypot(px - ax - t * ex, py - ay - t * ey))
        cond = ((ay > py) != (by > py)) & (px < (bx - ax) * (py - ay) / (by - ay + 1e-12) + ax)
        inside ^= cond
    d[j0:j1, i0:i1] = np.where(inside, best, -best)
    return d


dBody = np.full((NY, NX), -50.0, np.float32)
bodyIdx = np.full((NY, NX), -1, np.int8)
for k, b in enumerate(G.BODIES):
    d = body_inside_dist(b)
    better = d > dBody
    dBody = np.where(better, d, dBody)
    bodyIdx = np.where(better & (d > 0), k, bodyIdx)
inBody = dBody > 0

dArch = np.full((NY, NX), -50.0, np.float32)
for b in G.BODIES:
    poly = G.chaikin(G.arch_pts(b), 3)
    if poly[:, 1].max() < Y0 - 5 or poly[:, 1].min() > Y1 + 5:
        continue
    dArch = np.maximum(dArch, poly_sdf(poly))
inArch = dArch > 0

inDisc = np.zeros((NY, NX), bool)
discR = np.full((NY, NX), 9.0, np.float32)     # normalised elliptic radius from the nucleus centre
discEdge = np.full((NY, NX), -50.0, np.float32)  # inside distance to disc outline
for d in G.DISCS:
    lo, hi = G.body_top(d['L'], X), G.body_bot(d['U'], X)
    a, p = G.disc_ant(d, Y), G.disc_post(d, Y)
    m = (Y > lo) & (Y < hi) & (X > a) & (X < p)
    n = G.nucleus(d)
    r = np.sqrt(((X - n['xc']) / n['ax']) ** 2 + ((Y - n['yc']) / n['ay']) ** 2)
    e = np.minimum.reduce([Y - lo, hi - Y, X - a, p - X]).astype(np.float32)
    inDisc |= m
    discR = np.where(m, r, discR)
    discEdge = np.where(m, e, discEdge)
print(f'regions {time.time() - t0:.1f}s')

# x-profiles of the anterior and posterior column surface at each y
ant = np.zeros_like(X)
post = np.full_like(X, G.W)
for b in G.BODIES:
    m = (Y >= b['y0']) & (Y <= b['y1'])
    ant = np.where(m, G.body_ant(b, Y), ant)
    post = np.where(m, G.body_post(b, Y), post)
for d in G.DISCS:
    m = (Y > d['y0']) & (Y < d['y1'])
    ant = np.where(m, G.disc_ant(d, Y), ant)
    post = np.where(m, G.disc_post(d, Y), post)

# ---------------------------------------------------------------- labels
L_BG, L_FAT, L_AREOLAR, L_ALL, L_BONE, L_DISC, L_PLL, L_PLEXUS, L_DURA, L_CSF, L_EPIFAT, L_ARCH, L_FLAVUM, \
    L_MUSCLE, L_SUPRA, L_SUBFAT, L_DERMIS, L_AORTA_W, L_BLOOD = range(19)

wob = noise(3.0, 11) * 0.35  # boundary wobble (mm) for soft-tissue planes
Xw = X + wob
L = np.full((NY, NX), L_AREOLAR, np.int8)
aortaY = Y > G.AORTA_BIF + 2 * noise(4, 12)
L[(X < G.AORTA_POST) & (X > G.AORTA_POST - 2.2) & aortaY] = L_AORTA_W
L[(X <= G.AORTA_POST - 2.2) & aortaY] = L_BLOOD
L[(Xw < -9) & ~aortaY] = L_FAT
L[(X >= ant - 1.6) & (X < ant + 0.5)] = L_ALL
L[(X > post - 0.5) & (X < G.PLEXUS[0])] = L_PLL
L[(X >= G.PLEXUS[0]) & (X < G.PLEXUS[1] + 0.2)] = L_PLEXUS
L[(X >= G.PLEXUS[1] + 0.2) & (X < G.SAS[0])] = L_DURA
L[(X >= G.SAS[0]) & (X <= G.SAS[1])] = L_CSF
L[(X > G.SAS[1]) & (X < G.DURA_P + 0.25)] = L_DURA
L[(X >= G.DURA_P + 0.25) & (X < 61.0 + 0.6 * wob)] = L_EPIFAT
L[(Xw >= 58.5) & (Xw < 62.5) & (X > G.DURA_P + 1.5)] = L_FLAVUM
L[(Xw >= 62.5) & (Xw < 90.0)] = L_MUSCLE
L[(Xw >= 90.0) & (Xw < 94.2)] = L_SUPRA
L[(Xw >= 94.2) & (Xw < 106.5)] = L_SUBFAT
L[(Xw >= 106.5) & (Xw < 109.5)] = L_DERMIS
L[Xw >= 109.5] = L_BG
L[inDisc] = L_DISC
L[inBody] = L_BONE
L[inArch] = L_ARCH
# basivertebral foramen: posterior gap in the cortex filled with venous blood
foramen = np.zeros_like(inBody)
for b in G.BODIES[:4]:
    cx = np.clip(X, G.W - 6.0, G.PLEXUS[0])          # capsule-shaped basivertebral channel
    foramen |= np.hypot(X - cx, Y - b['ym'] - 0.25 * wob) < 1.05
print(f'labels {time.time() - t0:.1f}s')

# ---------------------------------------------------------------- base fields
H = np.zeros((NY, NX), np.float32)
A = np.zeros((NY, NX, 3), np.float32)
rough = np.full((NY, NX), 0.4, np.float32)
sss = np.full((NY, NX), 0.4, np.float32)
coat = np.full((NY, NX), 0.85, np.float32)

tint = fbm(2.0, 21, 3)  # broad albedo variation
fine = fbm(0.15, 22, 2)  # micro surface
blot = ss(0.6, 1.6, fbm(1.2, 23, 3))  # blood smears


def paint(mask, col, h=None, r=None, s=None, c=None):
    A[mask] = col[mask] if np.ndim(col) == 3 else col
    if h is not None:
        H[mask] = h[mask] if np.ndim(h) == 2 else h
    if r is not None:
        rough[mask] = r[mask] if np.ndim(r) == 2 else r
    if s is not None:
        sss[mask] = s[mask] if np.ndim(s) == 2 else s
    if c is not None:
        coat[mask] = c[mask] if np.ndim(c) == 2 else c


def shade(c0, var=0.10, seedfield=None):
    f = tint if seedfield is None else seedfield
    return (rgb(c0)[None, None, :] * (1 + var * f[..., None])).astype(np.float32)


# ---------- trabecular bone (bodies + arches)
wx, wy = noise(1.1, 31) * 0.26, noise(1.1, 32) * 0.26
F1b, F2b, Vb = worley(X + wx, Y + wy, 2.1, 33)
F1s, F2s, Vs = worley(X + 0.5 * wx, Y + 0.5 * wy, 0.62, 34)
F1d, F2d, _ = worley(X + 0.3 * wy, Y + 0.3 * wx, 0.33, 35)
eb, es, ed = 0.5 * (F2b - F1b), 0.5 * (F2s - F1s), 0.5 * (F2d - F1d)
# normalised radial coordinate inside each Voronoi cell (0 centre, 1 wall); its iso-lines are
# rounded cells, so thresholding it gives foam-like pores with thin curved walls.
qb = F1b / (F1b + eb + 1e-6)
qs = F1s / (F1s + es + 1e-6)
dB = np.where(inArch, dArch, dBody)
cancel = np.clip(fbm(4.0, 36, 2) * 0.5 + 0.5, 0, 1)
m = ss(1.0, 5.0, dB) * (0.6 + 0.4 * cancel)   # big pores in the centre, fine ones near cortex
m = np.where(inArch, m * 0.6, m)
tb = (0.80 + 0.13 * Vb) * (0.9 + 0.1 * m)       # per-pore opening (1 = no wall left)
ts = 0.74 + 0.17 * Vs
Pb = 1 - ss(tb - 0.10, tb, qb)
Ps = 1 - ss(ts - 0.12, ts, qs)
bigmask = (Vb < 0.22 + 0.5 * m) & (Pb > 0.02)    # only some cells become big pores
P = np.where(bigmask, np.maximum(Pb, 0.0), Ps * (0.8 + 0.2 * cancel))
P = np.where(bigmask & (Pb < 0.5), np.maximum(P, Ps * (1 - Pb)), P)
P = ss(0.3, 0.7, blur(P, 0.08 * RES))          # round off Voronoi corners
P *= ss(0.35, 0.95, dB)                       # cortical shell, ~0.6 mm
sub = ss(0.03, 0.09, ed)                        # deeper trabecular network seen inside pores
Pd = P * (0.93 + 0.07 * sub)
hb = 0.06 + 0.018 * fine - 1.25 * Pd ** 0.85
col_top = shade('#eba597', 0.08)
col_top = mix(col_top, shade('#de7a74', 0.08), 0.55 * blot)
col_flank = shade('#c23a48', 0.10)
col_deep = shade('#6e0816', 0.12)
col_abyss = shade('#2a0408', 0.1)
cb = mix(col_top, col_flank, ss(0.02, 0.4, P))
cb = mix(cb, col_deep, ss(0.35, 0.8, P))
cb = mix(cb, col_abyss, ss(0.85, 1.0, P) * (0.85 + 0.15 * sub))
cortex = 1 - ss(0.3, 0.8, dB)
cb = mix(cb, shade('#f1d6c2', 0.06), cortex * (1 - P))
rb = 0.42 - 0.22 * P
paint(inBody | inArch, cb, hb, rb, 0.08 + 0.15 * cortex, 0.55 + 0.45 * P)
# foramen with venous blood
paint(foramen, shade('#4a0710', 0.15), -0.55 + 0.05 * fine, 0.08, 0.15, 1.0)
print(f'bone {time.time() - t0:.1f}s')

# ---------- discs: annulus lamellae + nucleus
swirl = noise(1.4, 41) * 0.20 + noise(0.45, 42) * 0.05 + noise(3.0, 43) * 0.12
rr = discR + swirl
dfib = noise(0.04, 44, 0.6)  # fine collagen striation
lam = 0.5 + 0.5 * np.cos(2 * np.pi * rr / (0.11 + 0.03 * noise(2.0, 45)))
lam = np.clip(lam + 0.18 * dfib, 0, 1)
nuc = 1 - ss(0.75, 1.15, rr)
hd = 0.30 * np.clip(1 - (discR / 2.6) ** 2, 0, 1) + 0.055 * lam * (1 - nuc) + 0.035 * lam * nuc + 0.22 * nuc + 0.01 * fine
hd *= ss(0.0, 0.5, discEdge)
c_ann = mix(shade('#b9b8c6', 0.05), shade('#f6f5f8', 0.04), lam)
c_ann = mix(c_ann, shade('#e8dcc4', 0.05), ss(1.6, 2.6, discR) * 0.6)  # outer annulus, more collagen I
c_nuc = mix(shade('#9fb4cf', 0.05), shade('#d6e1ef', 0.04), 0.5 + 0.5 * np.cos(2 * np.pi * rr / 0.22))
cd = mix(c_ann, c_nuc, nuc)
# cartilage endplates: thin bluish-white sheets against the bony endplates
for d in G.DISCS:
    lo, hi = G.body_top(d['L'], X), G.body_bot(d['U'], X)
    near = (Y > d['y0'] - 1.5) & (Y < d['y1'] + 1.5)
    cep = inDisc & near & (X > G.CEP_X[0]) & (X < G.CEP_X[1]) & ((Y - lo < G.CEP_T) | (hi - Y < G.CEP_T))
    cd[cep] = rgb('#d9e3ea')
paint(inDisc, cd, hd, 0.22 + 0.1 * (1 - lam) - 0.14 * nuc, 0.55 + 0.3 * nuc, 0.95)

# ---------- ligaments (fibres run cranio-caudally)
fib = noise(0.05, 51, 2.0)
fib2 = noise(0.12, 52, 4.0)
lig_h = 0.16 + 0.03 * fib + 0.02 * fib2
lig_c = mix(shade('#c9c3c4', 0.05), shade('#f1eee9', 0.04), ss(-1, 1, fib + 0.5 * fib2))
for lab in (L_ALL, L_PLL, L_SUPRA):
    paint(L == lab, lig_c, lig_h, 0.28, 0.45, 0.95)
paint(L == L_FLAVUM, mix(shade('#d8b56e', 0.08), shade('#f0d79a', 0.05), ss(-1, 1, fib)), lig_h, 0.3, 0.5, 0.9)
paint(L == L_AORTA_W, mix(shade('#d9b8b0', 0.06), shade('#f0dcd4', 0.05), ss(-1, 1, fib2)), 0.2 + 0.02 * fib2, 0.3, 0.5, 0.9)
are = fbm(0.4, 53, 3)
paint(L == L_AREOLAR, mix(shade('#c99a97', 0.1), shade('#ecd5cc', 0.06), ss(-0.6, 0.8, are)), 0.05 + 0.08 * are, 0.35, 0.5, 0.85)

# ---------- venous blood (Batson plexus, aortic lumen)
paint(L == L_PLEXUS, mix(shade('#3f050c', 0.15), shade('#7a0f1c', 0.1), ss(-1, 1, noise(1.5, 61))),
      -0.35 + 0.03 * noise(1.5, 63), 0.07, 0.2, 1.0)
paint(L == L_BLOOD, mix(shade('#4d0710', 0.12), shade('#8a1420', 0.1), ss(-1, 1, noise(1.0, 62))),
      -0.45 + 0.04 * fine, 0.06, 0.2, 1.0)

# ---------- dura and CSF space (nerve roots are separate 3-D strands)
paint(L == L_DURA, shade('#ece7e3', 0.04), 0.32 + 0.02 * fib2, 0.2, 0.5, 1.0)
paint(L == L_CSF, mix(shade('#251a24', 0.2), shade('#55404e', 0.15), ss(-1, 1, noise(0.6, 71))),
      -1.7 + 0.05 * noise(0.5, 72), 0.25, 0.3, 0.4)

# ---------- fat (lobules with fibrous septa)
F1f, F2f, Vf = worley(X + 0.6 * wx, Y + 0.6 * wy, 1.25, 81)
ef = 0.5 * (F2f - F1f)
lob = ss(0.03, 0.30, ef)
qf = F1f / (F1f + ef + 1e-6)
fat_h = 0.12 + 0.6 * np.sqrt(np.clip(1 - (qf / 0.93) ** 2, 0, 1)) * (0.7 + 0.3 * Vf)
fat_c = mix(shade('#e7cfb7', 0.05), mix(shade('#e9a93c', 0.1), shade('#f7d47d', 0.08), Vf), ss(0.05, 0.4, lob))
fat_c = mix(fat_c, shade('#c46a4a', 0.1), 0.35 * blot * (1 - lob))
for lab in (L_FAT, L_EPIFAT, L_SUBFAT):
    paint(L == lab, fat_c, fat_h, 0.22, 0.75, 1.0)

# ---------- muscle: fascicles, fibres and fascial marbling
mf = noise(0.03, 91, 0.9)                        # fibre striation along y
fasc = np.abs(fbm(1.6, 92, 3, 5.0))             # marbling septa
marble = 1 - ss(0.04, 0.14, fasc)
mus_c = mix(shade('#5c0c18', 0.12), shade('#8e1d2c', 0.1), ss(-1.2, 1.2, mf + 0.8 * noise(0.5, 93, 2.0)))
mus_c = mix(mus_c, shade('#d9b2b0', 0.08), 0.85 * marble)
mus_h = 0.12 + 0.025 * mf + 0.06 * noise(1.0, 94, 3) + 0.05 * marble
paint(L == L_MUSCLE, mus_c, mus_h, 0.3 - 0.08 * marble, 0.45, 1.0)

# ---------- skin
paint(L == L_DERMIS, mix(shade('#e4c2b2', 0.05), shade('#f0dccf', 0.05), ss(-1, 1, fib2)), 0.28 + 0.02 * fib2, 0.35, 0.6, 0.6)
paint(L == L_BG, rgb('#050304'), -6.0, 0.6, 0.0, 0.0)
print(f'tissues {time.time() - t0:.1f}s')

# ---------------------------------------------------------------- crevices between tissue planes
edge = np.zeros((NY, NX), np.float32)
edge[:, 1:] += (L[:, 1:] != L[:, :-1])
edge[1:, :] += (L[1:, :] != L[:-1, :])
edge = np.clip(edge, 0, 1)
groove = blur(edge, 0.18 * RES)
groove = np.clip(groove / (groove.max() * 0.35 + 1e-9), 0, 1)
soft = ~(inBody | inArch)
H -= 0.22 * groove * soft
A *= (1 - 0.45 * groove * soft)[..., None]
A = mix(A, np.broadcast_to(rgb('#5a1018'), A.shape), (0.35 * groove * soft)[..., None])

# blur heights slightly at label edges for clean displacement (keeps pores crisp)
Hs = blur(H, 0.9)
H = np.where(blur(edge, 1.5) > 0.02, Hs, H)

# wet droplets: sparse small domes on the coat layer only
F1w, _, Vw = worley(X, Y, 0.55, 101)
drop = np.clip(1 - (F1w / (0.12 + 0.22 * Vw)) ** 2, 0, 1) * (Vw > 0.55)
drop = np.sqrt(drop).astype(np.float32)

# ---------------------------------------------------------------- save
print(f'height range {H.min():.2f}..{H.max():.2f} mm; {time.time() - t0:.1f}s')
np.save(os.path.join(OUT, 'labels.npy'), L[::4, ::4])

try:
    import bpy

    def save(name, arr, ch, fmt, float_buf=False, srgb=False):
        h, w = arr.shape[:2]
        img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=float_buf)
        img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
        px = np.ones((h, w, 4), np.float32)
        if arr.ndim == 2:
            px[..., 0] = px[..., 1] = px[..., 2] = arr
        else:
            px[..., :arr.shape[2]] = arr
        img.pixels.foreach_set(px.ravel())
        img.filepath_raw = os.path.join(OUT, name)
        img.file_format = fmt
        img.save()
        print('saved', name)

    save('height.exr', H, 1, 'OPEN_EXR', float_buf=True)
    A_srgb = np.clip(A, 0, 1) ** (1 / 2.2)
    save('albedo.png', A_srgb, 3, 'PNG', srgb=True)
    save('params.png', np.stack([rough, sss, coat, drop], -1), 4, 'PNG')
    # small preview
    pv = A_srgb[::8, ::8]
    save('preview.png', pv, 3, 'PNG', srgb=True)
except ImportError:
    np.save(os.path.join(OUT, 'height.npy'), H)
print(f'done {time.time() - t0:.1f}s')
