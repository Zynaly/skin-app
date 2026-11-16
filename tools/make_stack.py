"""Marketing showcase: app screenshots as isometric phones stacked vertically like dealt cards."""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

APP = '/media/zain-ali-sda5/skin/skin-app'
LAYERS = [  # top of the stack first
    ('01-sign-in', 'Secure Sign-in', 'Patients & clinicians'),
    ('02-home', 'Smart Dashboard', 'Scans, scores & history'),
    ('04b-analysis-result-explanation', 'Explainable AI', 'Predictions & key features'),
    ('05-ai-assistant', 'AI Assistant', 'Ask about your result'),
    ('05b-ai-assistant-references', 'Cited References', 'Textbooks & guidelines'),
]
OUT = sys.argv[1]

W, H = 2400, 3600
FONT = '/usr/share/fonts/truetype/noto/NotoSans-{}.ttf'
f = lambda w, s: ImageFont.truetype(FONT.format(w), s)

# ── background ──
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
t = np.clip(xx / W * 0.45 + yy / H * 0.55, 0, 1)[..., None]
bg = np.array([7, 18, 41]) * (1 - t) + np.array([30, 58, 138]) * t
def glow(cx, cy, r, col, a):
    k = (np.clip(1 - np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r, 0, 1) ** 2 * a)[..., None]
    return k * (np.array(col) - bg)
bg += glow(W * 0.70, H * 0.55, 1500, (37, 99, 235), 0.55)
bg += glow(W * 0.05, H * 0.08, 1000, (14, 165, 164), 0.35)
bg += glow(W * 1.0, H * 0.95, 1200, (124, 58, 237), 0.45)
canvas = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8)).convert('RGBA')

# large soft arcs, like the reference's curved backdrop
arcs = Image.new('RGBA', (W, H), (0, 0, 0, 0))
ad = ImageDraw.Draw(arcs)
ad.ellipse([-900, 1300, 1700, 3900], outline=(255, 255, 255, 18), width=3)
ad.ellipse([1100, 500, 3600, 3000], outline=(255, 255, 255, 14), width=3)
canvas = Image.alpha_composite(canvas, arcs)


def phone(path, height):
    shot = Image.open(path).convert('RGBA')
    sw = int(shot.width * height / shot.height)
    shot = shot.resize((sw, height), Image.LANCZOS)
    bez, rad = 22, 80
    fw, fh = sw + bez * 2, height + bez * 2
    S = 2
    frame = Image.new('RGBA', (fw * S, fh * S), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame)
    fd.rounded_rectangle([0, 0, fw * S - 1, fh * S - 1], rad * S, fill=(70, 78, 96, 255))
    fd.rounded_rectangle([4 * S, 4 * S, (fw - 4) * S, (fh - 4) * S], (rad - 4) * S, fill=(12, 14, 20, 255))
    frame = frame.resize((fw, fh), Image.LANCZOS)
    mask = Image.new('L', (sw * S, height * S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, sw * S - 1, height * S - 1], (rad - bez) * S, fill=255)
    frame.paste(shot, (bez, bez), mask.resize((sw, height), Image.LANCZOS))
    return frame


# isometric projection of a phone lying flat: width axis -> up-right, height axis -> down-right
A, B = 0.80, 0.46
def iso(img):
    w, h = img.size
    M = np.array([[A, A], [-B, B]])           # [x;y] = M @ [u;v]
    ox = 0
    oy = B * w                                  # shift so nothing is negative
    out_w, out_h = int(A * (w + h)) + 2, int(B * (w + h)) + 2
    inv = np.linalg.inv(M)
    # PIL wants output->input: [u;v] = inv @ ([x;y] - [ox;oy])
    a, b_, c_, d = inv[0, 0], inv[0, 1], inv[1, 0], inv[1, 1]
    # render at 2x then downsample for crisp text; offsets scale with the 2x grid
    big = img.resize((w * 2, h * 2), Image.LANCZOS)
    coeffs = (a, b_, -(a * ox + b_ * oy) * 2, c_, d, -(c_ * ox + d * oy) * 2)
    out = big.transform((out_w * 2, out_h * 2), Image.AFFINE, coeffs, resample=Image.BICUBIC)
    return out.resize((out_w, out_h), Image.LANCZOS)


PHONE_H = 1180
THICK = 26
SPACING = 470
tiles = [iso(phone(f'{APP}/screenshots/{n}.png', PHONE_H)) for n, _, _ in LAYERS]
tw, th = tiles[0].size
x0 = W - tw - 70
y_top = 760

# draw bottom of the stack first so the top card ends up in front
positions = []
for i in reversed(range(len(tiles))):
    tile = tiles[i]
    x, y = x0, y_top + i * SPACING
    positions.append((i, x, y))
    alpha = tile.split()[3]
    # soft shadow
    sh = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    shadow = Image.new('RGBA', tile.size, (2, 6, 20, 0))
    shadow.putalpha(alpha.point(lambda v: int(v * 0.6)))
    sh.paste(shadow, (x + 40, y + THICK + 70))
    sh = sh.filter(ImageFilter.GaussianBlur(40))
    canvas = Image.alpha_composite(canvas, sh)
    # device thickness: extrude the silhouette downward
    edge = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for k in range(THICK, 0, -1):
        shade = int(28 + 40 * (1 - k / THICK))
        side = Image.new('RGBA', tile.size, (shade, shade + 4, shade + 14, 0))
        side.putalpha(alpha)
        edge.paste(side, (x, y + k), side)
    canvas = Image.alpha_composite(canvas, edge)
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    layer.paste(tile, (x, y))
    canvas = Image.alpha_composite(canvas, layer)

d = ImageDraw.Draw(canvas)

# ── callout labels on the left, one per card ──
lf, sf, nf = f('Bold', 50), f('Regular', 34), f('ExtraBold', 30)
for i, (_, title, sub) in enumerate(LAYERS):
    # anchor near the left tip of each card (the phone's top-left corner)
    tip_x = x0 + 30
    ly = y_top + i * SPACING + th // 2 - 100
    lx = 110
    cl = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    cd = ImageDraw.Draw(cl)
    cd.ellipse([lx, ly + 4, lx + 64, ly + 68], fill=(255, 255, 255, 30), outline=(94, 234, 212, 255), width=3)
    num = f'{i + 1:02d}'
    cd.text((lx + 32 - cd.textlength(num, font=nf) / 2, ly + 14), num, font=nf, fill=(94, 234, 212, 255))
    cd.text((lx + 90, ly - 4), title, font=lf, fill=(255, 255, 255, 255))
    cd.text((lx + 90, ly + 60), sub, font=sf, fill=(182, 198, 230, 255))
    end_x = lx + 90 + max(cd.textlength(title, font=lf), cd.textlength(sub, font=sf)) + 30
    cd.line([(end_x, ly + 36), (tip_x, ly + 36)], fill=(255, 255, 255, 70), width=3)
    cd.ellipse([tip_x - 9, ly + 27, tip_x + 9, ly + 45], fill=(94, 234, 212, 255))
    canvas = Image.alpha_composite(canvas, cl)

# ── header: logo, title, tagline ──
logo = Image.open(f'{APP}/assets/rizviz-logo.png').convert('RGBA')
lw = 360
logo = logo.resize((lw, int(logo.height * lw / logo.width)), Image.LANCZOS)
pp = 24
pill = Image.new('RGBA', (lw + pp * 2, logo.height + pp * 2), (0, 0, 0, 0))
ImageDraw.Draw(pill).rounded_rectangle([0, 0, pill.width - 1, pill.height - 1], 22, fill=(255, 255, 255, 255))
pill.paste(logo, (pp, pp), logo)
canvas.alpha_composite(pill, (110, 110))

d = ImageDraw.Draw(canvas)
tf = f('ExtraBold', 150)
d.text((110, 330), 'SkinClin ', font=tf, fill=(255, 255, 255))
d.text((110 + d.textlength('SkinClin ', font=tf), 330), 'AI', font=tf, fill=(94, 234, 212))
d.text((114, 530), 'AI skin screening with explainable results', font=f('SemiBold', 56), fill=(225, 233, 250))
d.text((114, 612), 'Capture  ·  Predict  ·  Explain  ·  Ask', font=f('Medium', 44), fill=(150, 170, 210))

# footer
ff = f('Medium', 34)
foot = 'AI-assisted screening for informational purposes. Not a medical diagnosis.'
d.text(((W - d.textlength(foot, font=ff)) / 2, H - 90), foot, font=ff, fill=(150, 170, 210))

canvas.convert('RGB').save(OUT, quality=95)
print('saved', OUT, canvas.size)
