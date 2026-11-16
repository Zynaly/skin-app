"""Procedurally generate a photorealistic close-up of forearm skin with an eczema patch.
No real patient imagery is used. Output: square JPG."""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

N = 1600
MODE = sys.argv[2] if len(sys.argv) > 2 else "eczema"
rng = np.random.default_rng(11)
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N
_fy = np.fft.fftfreq(N)[:, None]
_fx = np.fft.fftfreq(N)[None, :]


def blur(a, r):
    k = np.exp(-2 * (np.pi ** 2) * (r ** 2) * (_fx ** 2 + _fy ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k)).astype(np.float32)


def fbm(octaves=6, base=4, persistence=0.55):
    """Smooth value noise built from blurred white noise at several scales (no grid artifacts)."""
    out = np.zeros((N, N), np.float32)
    amp = 1.0
    for o in range(octaves):
        r = N / (base * 2 ** o) / 2.5
        out += amp * blur(rng.standard_normal((N, N)).astype(np.float32), r) * r
        amp *= persistence
    return (out - out.min()) / (out.max() - out.min())


def worley_edges(cell, warp):
    """Polygonal skin microrelief: distance F2-F1 of a jittered-grid Worley pattern."""
    g = int(np.ceil(N / cell)) + 2
    pts = (np.arange(g)[:, None, None] + rng.random((g, g, 2))) * cell - cell  # (gy, gx, [y,x])
    py = yy * N + warp[0]
    px = xx * N + warp[1]
    cy = np.floor((py + cell) / cell).astype(int)
    cx = np.floor((px + cell) / cell).astype(int)
    f1 = np.full((N, N), 1e9, np.float32)
    f2 = np.full((N, N), 1e9, np.float32)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            iy = np.clip(cy + oy, 0, g - 1)
            ix = np.clip(cx + ox, 0, g - 1)
            sy = pts[iy, ix, 0]
            sx = (np.arange(g)[None, :] + 0)  # placeholder to keep shapes clear
            sx = pts[iy, ix, 1] + (ix - iy) * 0  # x of seed
            sx = (ix + rng_jx[iy, ix]) * cell - cell
            sy = (iy + rng_jy[iy, ix]) * cell - cell
            d = np.sqrt((py - sy) ** 2 + (px - sx) ** 2)
            f2 = np.where(d < f1, f1, np.minimum(f2, d))
            f1 = np.minimum(f1, d)
    return f2 - f1


# ── base tone (Fitzpatrick III), mottling ──
base = np.array([206, 150, 120], np.float32) / 255
img = np.ones((N, N, 3), np.float32) * base
mottle = fbm(5, 2)
img *= (0.92 + 0.16 * mottle)[..., None]
red = fbm(5, 4)
img[..., 0] *= 1 + 0.05 * (red - 0.5)
img[..., 1] *= 1 - 0.04 * (red - 0.5)

# ── microrelief ──
CELL = 34
G = int(np.ceil(N / CELL)) + 2
rng_jx = rng.random((G, G)).astype(np.float32)
rng_jy = rng.random((G, G)).astype(np.float32)
warp = ((fbm(4, 6) - 0.5) * 30, (fbm(4, 6) - 0.5) * 30)
e = worley_edges(CELL, warp)
lines = np.clip(1 - e / 2.8, 0, 1)
lines = blur(lines, 1.6)
# primary furrows along the forearm axis (longer, deeper)
prim = fbm(3, 30)
prim_lines = np.clip(1 - np.abs(np.sin((xx * 0.8 + yy * 0.35 + 0.04 * prim) * 70)) * 6, 0, 1)
prim_lines = blur(prim_lines, 1.6) * 0.6

# ── eczema patch ──
cx, cy = 0.52, 0.49
w1, w2 = fbm(4, 3) - 0.5, fbm(4, 3) - 0.5
dx = (xx - cx + 0.10 * w1) / 1.18
dy = (yy - cy + 0.10 * w2)
d = np.sqrt(dx ** 2 + dy ** 2)
R = {'eczema': 0.25, 'nevus': 0.13, 'acne': 0.0}[MODE]
patch = np.clip((R + 0.07 * (fbm(5, 5) - 0.5) * (R > 0) - d) / 0.08, 0, 1) * (R > 0)
patch = np.clip(blur(patch, 10 if MODE == 'eczema' else 4), 0, 1)
blotch = fbm(6, 10)
if MODE == 'eczema':
    halo = np.clip(blur(np.clip((0.33 - d) / 0.1, 0, 1), 25), 0, 1) * 0.35

    ery = np.array([0.70, 0.28, 0.27], np.float32)
    amt = np.clip(patch * (0.50 + 0.45 * blotch) + halo, 0, 1) * 0.78
    img = img * (1 - amt[..., None]) + ery * amt[..., None]

    core = np.clip((0.15 - d) / 0.13, 0, 1) * patch
    img *= (1 - 0.16 * core)[..., None]
    img[..., 0] *= 1 - 0.05 * core

    # papules: small raised red bumps with a highlight
    pap = np.zeros((N, N), np.float32)
    for _ in range(160):
        a, r = rng.uniform(0, 2 * np.pi), np.sqrt(rng.uniform(0, 1)) * 0.26
        py, px = int((cy + r * np.sin(a)) * N), int((cx + r * np.cos(a) * 1.15) * N)
        if 0 <= py < N and 0 <= px < N:
            pap[py, px] = rng.uniform(0.5, 1)
    pap = blur(pap, 5.5)
    pap /= pap.max()
    img = img * (1 - pap[..., None] * 0.45) + np.array([0.62, 0.20, 0.20]) * pap[..., None] * 0.45
    hl = np.roll(np.roll(pap, -4, 0), -4, 1)
    img += (np.clip(hl - pap * 0.8, 0, 1) * 0.10)[..., None]
elif MODE == 'nevus':
    # pigmented lesion: brown, slightly irregular, darker eccentric area
    amt = np.clip(patch * (0.72 + 0.25 * blotch), 0, 1)
    img = img * (1 - amt[..., None]) + np.array([0.36, 0.22, 0.15], np.float32) * amt[..., None]
    ecc = np.clip((0.07 - np.sqrt((xx - cx - 0.03) ** 2 + (yy - cy + 0.02) ** 2)) / 0.06, 0, 1) * patch
    img *= (1 - 0.30 * blur(ecc, 8))[..., None]
else:
    # acne: inflamed papules with halos, a few pustules
    pap = np.zeros((N, N), np.float32); pus = np.zeros((N, N), np.float32)
    for k in range(17):
        py, px = rng.integers(150, N - 150, 2)
        pap[py, px] = rng.uniform(0.6, 1)
        if k < 7:
            pus[py, px] = 1
    halo = blur(pap, 45); halo /= halo.max()
    img = img * (1 - halo[..., None] * 0.55) + np.array([0.72, 0.32, 0.30]) * halo[..., None] * 0.45
    bump = blur(pap, 17); bump /= bump.max()
    img = img * (1 - bump[..., None] * 0.6) + np.array([0.68, 0.22, 0.22]) * bump[..., None] * 0.6
    hl = np.roll(np.roll(bump, -14, 0), -14, 1)
    img += (np.clip(hl - bump * 0.7, 0, 1) * 0.16)[..., None]
    pu = blur(pus, 8); pu /= pu.max()
    img = img * (1 - pu[..., None] * 0.85) + np.array([0.95, 0.88, 0.70]) * pu[..., None] * 0.85

# relief shading: furrows darker, deeper in lichenified patch
var = 0.35 + 0.65 * fbm(4, 12)
relief = np.clip(lines * var + prim_lines * 0.7, 0, 1)
img *= (1 - relief * (0.035 + (0.22 if MODE == 'eczema' else 0.10) * patch))[..., None]
# raised plateaus catch light
plate = np.clip(e / 14, 0, 1)
img += (plate * (0.01 + 0.04 * patch))[..., None]

# pores (soft)
pores = np.zeros((N, N), np.float32)
pts = rng.integers(0, N, (3800, 2))
pores[pts[:, 0], pts[:, 1]] = 1
pores = blur(pores, 1.6)
pores /= pores.max()
img *= (1 - 0.22 * pores)[..., None]

# scaling: dry, whitish, broken along furrows
fl = fbm(4, 40, 0.6)
flakes = np.clip((fl - 0.58) * 5, 0, 1) * np.clip(patch * 1.5 - 0.25, 0, 1)
flakes *= np.clip(1 - lines * 1.4, 0, 1)
flakes = blur(flakes, 0.9)
scale_col = np.array([0.92, 0.84, 0.79], np.float32)
if MODE == 'eczema':
    img = img * (1 - flakes[..., None] * 0.55) + scale_col * flakes[..., None] * 0.55

# fine vellus hairs
hair = Image.new('L', (N, N), 0)
dh = ImageDraw.Draw(hair)
for _ in range(70 if MODE != 'acne' else 0):
    x0, y0 = rng.uniform(-100, N, 2)
    ang = np.deg2rad(rng.normal(28, 8))
    L = rng.uniform(140, 300)
    bend = rng.uniform(-25, 25)
    path = [(x0 + s * L * np.cos(ang) - bend * np.sin(s * np.pi) * np.sin(ang),
             y0 + s * L * np.sin(ang) + bend * np.sin(s * np.pi) * np.cos(ang)) for s in np.linspace(0, 1, 16)]
    dh.line(path, fill=int(rng.uniform(90, 200)), width=2)
hair = blur(np.asarray(hair).astype(np.float32) / 255, 1.1)
img = img * (1 - hair[..., None] * 0.45) + np.array([0.30, 0.20, 0.15]) * hair[..., None] * 0.45

# ── lighting ──
light = 1.06 - 0.20 * np.sqrt((xx - 0.32) ** 2 + (yy - 0.22) ** 2)
vig = 1 - 0.30 * np.clip(np.sqrt((xx - 0.5) ** 2 + (yy - 0.5) ** 2) - 0.3, 0, 1) ** 1.4
img = img * (light * vig)[..., None]
img = np.clip(img, 0, 1)

# depth of field + grain + sharpening
sharp = img
soft = np.stack([blur(img[..., c], 4) for c in range(3)], -1)
focus = np.clip(1 - (np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) - 0.34) / 0.25, 0, 1)[..., None]
img = sharp * focus + soft * (1 - focus)
img = img * 255 + rng.normal(0, 2.6, img.shape)
out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(1.5, 50, 2))
out = out.resize((1200, 1200), Image.LANCZOS)
out.save(sys.argv[1], quality=90)
print('saved', sys.argv[1])
