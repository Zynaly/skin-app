#!/usr/bin/env python3
"""Draw the SkinClin AI app icons (scan-frame glyph on the brand gradient). Output: assets/*.png
Usage: python tools/make_icons.py"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "assets"
S = 1024
SS = 4  # supersampling for smooth edges
STOPS = [(0.0, (30, 58, 138)), (0.55, (37, 99, 235)), (1.0, (14, 165, 164))]  # theme gradients.brand


def gradient(size):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / (size - 1)
    t = (xx + yy) / 2
    out = np.zeros((size, size, 3), np.float32)
    for (t0, c0), (t1, c1) in zip(STOPS, STOPS[1:]):
        m = (t >= t0) & (t <= t1)
        k = ((t - t0) / (t1 - t0))[..., None]
        out = np.where(m[..., None], np.array(c0) * (1 - k) + np.array(c1) * k, out)
    return Image.fromarray(out.astype(np.uint8)).convert("RGBA")


def glyph(color, scale=1.0, dot=True):
    """Four corner brackets framing a lens dot, centred, inside the adaptive-icon safe zone."""
    n = S * SS
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    half = int(n * 0.235 * scale)       # half the frame side
    arm = int(n * 0.115 * scale)        # bracket arm length
    w = int(n * 0.052 * scale)          # stroke width
    r = int(n * 0.06 * scale)           # corner radius
    cx = cy = n // 2
    x0, y0, x1, y1 = cx - half, cy - half, cx + half, cy + half
    for sx, sy, ox, oy in [(1, 1, x0, y0), (-1, 1, x1, y0), (1, -1, x0, y1), (-1, -1, x1, y1)]:
        # the two arms
        d.rounded_rectangle([min(ox, ox + sx * arm), min(oy, oy + sy * w), max(ox, ox + sx * arm), max(oy, oy + sy * w)], w // 2, fill=color)
        d.rounded_rectangle([min(ox, ox + sx * w), min(oy, oy + sy * arm), max(ox, ox + sx * w), max(oy, oy + sy * arm)], w // 2, fill=color)
        # rounded outer corner
        d.pieslice([ox - r if sx > 0 else ox - r, oy - r, ox + r, oy + r], 0, 0, fill=color)
    if dot:
        rr = int(n * 0.085 * scale)
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=color)
        ring = int(n * 0.135 * scale)
        d.ellipse([cx - ring, cy - ring, cx + ring, cy + ring], outline=color, width=max(2, w // 2))
    return img.resize((S, S), Image.LANCZOS)


def main():
    OUT.mkdir(exist_ok=True)
    white = (255, 255, 255, 255)

    # iOS / store icon: full-bleed gradient, no transparency, the OS rounds the corners
    icon = gradient(S)
    icon.alpha_composite(glyph(white))
    icon.convert("RGB").save(OUT / "icon.png")

    # Android adaptive icon: foreground inside the 66% safe zone, gradient background, white monochrome
    gradient(S).save(OUT / "android-icon-background.png")
    glyph(white, scale=0.82).save(OUT / "android-icon-foreground.png")
    glyph((0, 0, 0, 255), scale=0.82).save(OUT / "android-icon-monochrome.png")

    # splash: glyph only, on the app's navy (set in app.json)
    glyph(white, scale=1.0).save(OUT / "splash-icon.png")

    # web favicon
    icon.resize((48, 48), Image.LANCZOS).convert("RGB").save(OUT / "favicon.png")
    print("wrote", ", ".join(p.name for p in sorted(OUT.glob("*icon*.png"))), "favicon.png")


if __name__ == "__main__":
    main()
