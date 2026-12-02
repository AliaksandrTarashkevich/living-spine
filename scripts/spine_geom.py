"""Midsagittal lumbar geometry, ported 1:1 from v1 js/geometry.js (millimetres).

x runs anterior (left) -> posterior (right); y runs caudal (bottom) -> cranial (top).
The Blender scene uses the same numbers with 1 BU = 1 mm, so the browser overlay can
run the v1 physics in these coordinates and project them through the camera homography.
"""
import numpy as np

W = 34.0   # AP depth of the vertebral body
C = 1.0    # endplate concavity at the centre

BODIES = [
    dict(name='L2', y0=112.0, y1=138.0),
    dict(name='L3', y0=77.5, y1=103.5),
    dict(name='L4', y0=43.0, y1=69.0),
    dict(name='L5', y0=8.0, y1=34.0),
    dict(name='S1', y0=-27.0, y1=-1.0),
]
for b in BODIES:
    b['h'] = b['y1'] - b['y0']
    b['ym'] = 0.5 * (b['y0'] + b['y1'])

DISCS = []
for i in range(4):
    U, L = BODIES[i], BODIES[i + 1]
    d = dict(name=f"{U['name']}-{L['name']}", U=U, L=L, y0=L['y1'], y1=U['y0'])
    d['h'] = d['y1'] - d['y0']
    d['ym'] = 0.5 * (d['y0'] + d['y1'])
    DISCS.append(d)

CEP_T = 0.75
CEP_X = (2.8, W - 2.8)
PLL = 1.0
PLEXUS = (35.9, 38.0)
DURA_A, DURA_P = 38.35, 54.65
SAS = (38.55, 54.45)
EPI_P = (54.9, 57.6)
FORAMEN_H = 2.2
AORTA_POST = -4.2
AORTA_BIF = 58.0


def bump(x):
    x = np.asarray(x, dtype=np.float64)
    return np.where((x <= 0) | (x >= W), 0.0, np.sin(np.pi * np.clip(x, 0, W) / W))


def body_top(b, x):
    return b['y1'] - C * bump(x)


def body_bot(b, x):
    return b['y0'] + C * bump(x)


def _sb(b, y):
    t = (np.asarray(y, dtype=np.float64) - b['y0']) / b['h']
    return np.where((t <= 0) | (t >= 1), 0.0, np.sin(np.pi * np.clip(t, 0, 1)))


def body_ant(b, y):
    return 1.4 * _sb(b, y)


def body_post(b, y):
    return W - 0.7 * _sb(b, y)


def _sd(d, y):
    t = (np.asarray(y, dtype=np.float64) - d['y0']) / d['h']
    return np.where((t <= 0) | (t >= 1), 0.0, np.sin(np.pi * np.clip(t, 0, 1)))


def disc_ant(d, y):
    return -0.9 * _sd(d, y)


def disc_post(d, y):
    return W + 0.6 * _sd(d, y)


def nucleus(d):
    return dict(xc=0.56 * W, yc=d['ym'], ax=8.8, ay=0.5 * (d['h'] + 2 * C) * 0.58)


def arch_yc(b):
    return b['y0'] + 0.38 * b['h']


def arch_pts(b):
    c = arch_yc(b)
    return [(57.6, c + 11), (61.5, c + 10.6), (66, c + 8.8), (76, c + 8.2), (86, c + 7.4), (90.5, c + 6),
            (92.3, c + 2.5), (92.2, c - 3.5), (90.2, c - 7), (84, c - 8.6), (74, c - 8.8), (66, c - 9.6),
            (61.5, c - 12.5), (58.6, c - 14), (57.6, c - 13)]


def chaikin(pts, it=3):
    P = np.array(pts, dtype=np.float64)
    for _ in range(it):
        Q = 0.75 * P + 0.25 * np.roll(P, -1, axis=0)
        R = 0.25 * P + 0.75 * np.roll(P, -1, axis=0)
        P = np.empty((2 * len(Q), 2))
        P[0::2], P[1::2] = Q, R
    return P
