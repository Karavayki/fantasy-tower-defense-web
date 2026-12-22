"""Put the original game's screenshots next to the port's (needs Pillow).

    python3 tools/side_by_side.py ORIGINAL_SHOTS_DIR e2e-shots OUT_DIR

ORIGINAL_SHOTS_DIR holds 00_start.png, 01_towers.png, 02_wave5.png, 03_wave5_later.png,
04_gameover.png and 05_victory.png, taken from the original by driving its Game class headless
with the same towers (see the "scenes matching the original's screenshots" browser test).
"""
import os
import sys

from PIL import Image, ImageDraw

orig, port, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
pairs = [("00_start", "90_start"), ("01_towers", "91_towers"), ("02_wave5", "92_wave5"), ("03_wave5_later", "93_wave5_later"), ("04_gameover", "94_gameover"), ("05_victory", "95_victory")]
for a, b in pairs:
    pa, pb = os.path.join(orig, a + ".png"), os.path.join(port, b + ".png")
    if not (os.path.exists(pa) and os.path.exists(pb)):
        continue
    A, B = Image.open(pa).convert("RGB"), Image.open(pb).convert("RGB")
    w, h = A.width + B.width + 12, max(A.height, B.height) + 34
    im = Image.new("RGB", (w, h), (12, 12, 24))
    im.paste(A, (0, 34))
    im.paste(B, (A.width + 12, 34))
    d = ImageDraw.Draw(im)
    d.text((10, 10), "Original (pygame)", fill=(230, 230, 240))
    d.text((A.width + 22, 10), "Browser port (PixiJS)", fill=(230, 230, 240))
    im.save(os.path.join(out, f"sbs_{a}.png"))
    print("wrote", f"sbs_{a}.png")
