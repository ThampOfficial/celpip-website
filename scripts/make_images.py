#!/usr/bin/env python3
"""Make the favicon set and the social share image (assets/og-image.png).

Run once, or again after changing the logo colours or the number of live tests:
    python3 scripts/make_images.py
"""
import json, os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets'); os.makedirs(OUT, exist_ok=True)
CFG = json.load(open(os.path.join(ROOT, 'site', 'config.json')))
BG = (18, 63, 49)                      # --spruce-d
BARS = [((44, 110, 164), 20, 30), ((59, 122, 88), 28, 22), ((201, 138, 62), 36, 14), ((192, 98, 143), 24, 26)]  # colour, height, y (64-grid)
SVG = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#123f31"/>'
       '<rect x="13" y="30" width="8" height="20" rx="3" fill="#2c6ea4"/><rect x="24" y="22" width="8" height="28" rx="3" fill="#3b7a58"/>'
       '<rect x="35" y="14" width="8" height="36" rx="3" fill="#c98a3e"/><rect x="46" y="26" width="8" height="24" rx="3" fill="#c0628f"/></svg>\n')
FONT = '/usr/share/fonts/opentype/inter/Inter-{}.otf'
SS = 4  # supersampling for smooth edges


def icon(size, rounded=True):
    s = size * SS; u = s / 64
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(14 * u) if rounded else 0, fill=BG + (255,))
    for i, (c, h, y) in enumerate(BARS):
        x = 13 + 11 * i
        d.rounded_rectangle([x * u, y * u, (x + 8) * u, (y + h) * u], radius=3 * u, fill=c + (255,))
    return im.resize((size, size), Image.LANCZOS)


def og():
    W, H = 1200, 630; s = SS // 2
    im = Image.new('RGB', (W * s, H * s), BG); d = ImageDraw.Draw(im)
    f = lambda w, px: ImageFont.truetype(FONT.format(w), px * s)
    logo = icon(64).resize((64 * s, 64 * s), Image.LANCZOS)
    im.paste(logo, (72 * s, 64 * s), logo)
    d.text((152 * s, 76 * s), 'CELPIP Mock', font=f('Bold', 38), fill=(255, 255, 255))
    d.text((72 * s, 190 * s), 'Free CELPIP', font=f('ExtraBold', 74), fill=(255, 255, 255))
    d.text((72 * s, 276 * s), 'practice tests', font=f('ExtraBold', 74), fill=(255, 255, 255))
    d.text((72 * s, 390 * s), f'{CFG["live_tests"]} full CELPIP-General tests', font=f('SemiBold', 32), fill=(214, 229, 222))
    d.text((72 * s, 436 * s), 'Real timing  ·  Recorded audio  ·  Instant scores', font=f('Regular', 26), fill=(169, 201, 187))
    d.text((72 * s, 540 * s), 'thampofficial.github.io/celpip-website', font=f('Medium', 24), fill=(127, 184, 161))
    # level tracks on the right, same idea as the site's signature element
    x0, x1 = 790, 1128; rows = [('Listening', (44, 110, 164), 8), ('Reading', (59, 122, 88), 7), ('Writing', (201, 138, 62), 6), ('Speaking', (192, 98, 143), 7)]
    for i, (name, c, lv) in enumerate(rows):
        y = 214 + i * 78
        d.text((x0 * s, (y - 34) * s), name, font=f('SemiBold', 24), fill=(214, 229, 222))
        d.rounded_rectangle([x0 * s, y * s, x1 * s, (y + 16) * s], radius=8 * s, fill=(35, 80, 66))
        fill_to = x0 + (x1 - x0) * (lv - 1) / 11 + 16
        d.rounded_rectangle([x0 * s, y * s, fill_to * s, (y + 16) * s], radius=8 * s, fill=c)
        tx = x0 + (x1 - x0) * 6 / 11 + 4
        d.rounded_rectangle([tx * s, (y - 8) * s, (tx + 4) * s, (y + 24) * s], radius=2 * s, fill=(209, 144, 26))
        d.text(((x1 + 0) * s, (y - 38) * s), str(lv), font=f('ExtraBold', 28), fill=(255, 255, 255), anchor='ra')
    d.text((x0 * s, 534 * s), 'Amber line = CLB 7 target', font=f('Regular', 20), fill=(169, 201, 187))
    return im.resize((W, H), Image.LANCZOS)


def main():
    open(os.path.join(OUT, 'icon.svg'), 'w').write(SVG)
    for n in (48, 192, 512): icon(n).save(os.path.join(OUT, f'icon-{n}.png'))
    icon(180, rounded=False).save(os.path.join(OUT, 'apple-touch-icon.png'))   # iOS rounds the corners itself
    icon(48).save(os.path.join(ROOT, 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48)])
    og().save(os.path.join(OUT, 'og-image.png'))
    print('wrote assets/icon.svg, icon-48/192/512.png, apple-touch-icon.png, og-image.png and favicon.ico')


if __name__ == '__main__':
    main()
