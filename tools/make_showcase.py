"""Marketing showcase: app screenshots fanned like a hand of playing cards (taash)."""
import math
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

APP = '/media/zain-ali-sda5/skin/skin-app'
SHOTS = ['01-sign-in', '02-home', '04b-analysis-result-explanation', '05-ai-assistant', '05b-ai-assistant-references']
OUT = sys.argv[1]

W, H = 3840, 2160
FONT = '/usr/share/fonts/truetype/noto/NotoSans-{}.ttf'
f = lambda w, s: ImageFont.truetype(FONT.format(w), s)

# ── background: deep navy gradient + soft glows ──
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
t = (xx / W * 0.6 + yy / H * 0.4)
c0, c1 = np.array([7, 18, 41]), np.array([19, 43, 102])
bg = c0 * (1 - t[..., None]) + c1 * t[..., None]
def glow(cx, cy, r, col, a):
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r
    k = np.clip(1 - d, 0, 1) ** 2 * a
    return k[..., None] * (np.array(col) - bg)
bg = bg + glow(W * 0.5, H * 0.95, 1700, (37, 99, 235), 0.55)
bg = bg + glow(W * 0.08, H * 0.1, 1100, (14, 165, 164), 0.35)
bg = bg + glow(W * 0.95, H * 0.15, 1000, (124, 58, 237), 0.30)
canvas = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8)).convert('RGBA')

# subtle dotted grid
dots = Image.new('RGBA', (W, H), (0, 0, 0, 0))
dd = ImageDraw.Draw(dots)
for gx in range(0, W, 64):
    for gy in range(0, H, 64):
        dd.ellipse([gx - 2, gy - 2, gx + 2, gy + 2], fill=(255, 255, 255, 14))
canvas = Image.alpha_composite(canvas, dots)


# ── phone frame ──
def phone(path, height):
    shot = Image.open(path).convert('RGBA')
    sw = int(shot.width * height / shot.height)
    shot = shot.resize((sw, height), Image.LANCZOS)
    bez, rad = 26, 92
    fw, fh = sw + bez * 2, height + bez * 2
    S = 2  # supersample for smooth corners
    frame = Image.new('RGBA', (fw * S, fh * S), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame)
    fd.rounded_rectangle([0, 0, fw * S - 1, fh * S - 1], rad * S, fill=(58, 66, 84, 255))
    fd.rounded_rectangle([5 * S, 5 * S, (fw - 5) * S, (fh - 5) * S], (rad - 5) * S, fill=(12, 14, 20, 255))
    frame = frame.resize((fw, fh), Image.LANCZOS)
    mask = Image.new('L', (sw * S, height * S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, sw * S - 1, height * S - 1], (rad - bez) * S, fill=255)
    mask = mask.resize((sw, height), Image.LANCZOS)
    frame.paste(shot, (bez, bez), mask)
    return frame


CARD_H = 1380
phones = [phone(f'{APP}/screenshots/{n}.png', CARD_H) for n in SHOTS]

# ── fan layout: pivot far below the canvas, like a hand of cards ──
pivot = (W / 2, H + 1650)
radius = 2650
angles = [-22, -11, 0, 11, 22]
for img, a in zip(phones, angles):
    rad = math.radians(a)
    cx = pivot[0] + radius * math.sin(rad)
    cy = pivot[1] - radius * math.cos(rad)
    rot = img.rotate(-a, resample=Image.BICUBIC, expand=True)
    # shadow
    alpha = rot.split()[3]
    sh = Image.new('RGBA', rot.size, (0, 0, 0, 0))
    sh.putalpha(alpha.point(lambda v: int(v * 0.55)))
    pad = 120
    shc = Image.new('RGBA', (rot.width + pad * 2, rot.height + pad * 2), (0, 0, 0, 0))
    shc.paste(sh, (pad, pad))
    shc = shc.filter(ImageFilter.GaussianBlur(45))
    x, y = int(cx - rot.width / 2), int(cy - rot.height / 2)
    for src, pos in ((shc, (x - pad + 30, y - pad + 50)), (rot, (x, y))):
        layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        layer.paste(src, pos)  # paste clips safely at canvas edges
        canvas = Image.alpha_composite(canvas, layer)

d = ImageDraw.Draw(canvas)

# ── headline ──
title = 'SkinClin AI'
tf = f('ExtraBold', 132)
tw = d.textlength(title, font=tf)
d.text(((W - tw) / 2, 120), 'SkinClin ', font=tf, fill=(255, 255, 255))
d.text(((W - tw) / 2 + d.textlength('SkinClin ', font=tf), 120), 'AI', font=tf, fill=(94, 234, 212))
sub = 'Capture  ·  AI Prediction  ·  Explainable Heatmaps  ·  Evidence-based Assistant'
sf = f('Medium', 50)
d.text(((W - d.textlength(sub, font=sf)) / 2, 300), sub, font=sf, fill=(182, 198, 230))

# ── company logo, top-left on a white pill ──
logo = Image.open(f'{APP}/assets/rizviz-logo.png').convert('RGBA')
lw = 380
logo = logo.resize((lw, int(logo.height * lw / logo.width)), Image.LANCZOS)
px, py, pp = 90, 90, 26
pill = Image.new('RGBA', (lw + pp * 2, logo.height + pp * 2), (0, 0, 0, 0))
ImageDraw.Draw(pill).rounded_rectangle([0, 0, pill.width - 1, pill.height - 1], 24, fill=(255, 255, 255, 255))
pill.paste(logo, (pp, pp), logo)
canvas.alpha_composite(pill, (px, py))

# ── badge top-right ──
bf = f('SemiBold', 38)
btxt = 'For Patients & Clinicians'
bw = d.textlength(btxt, font=bf)
bx = W - 90 - bw - 64
badge = Image.new('RGBA', (W, H), (0, 0, 0, 0))
bd = ImageDraw.Draw(badge)
bd.rounded_rectangle([bx, 118, W - 90, 118 + 84], 42, fill=(255, 255, 255, 30), outline=(255, 255, 255, 70), width=2)
bd.text((bx + 32, 118 + 14), btxt, font=bf, fill=(255, 255, 255, 255))
canvas = Image.alpha_composite(canvas, badge)

canvas.convert('RGB').save(OUT, quality=95)
print('saved', OUT)
