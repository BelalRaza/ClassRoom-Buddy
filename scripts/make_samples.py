"""Render notebook-style 'handwritten' sample attempts for the demo (python3 scripts/make_samples.py)."""
import random
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = "/System/Library/Fonts/Supplemental/Bradley Hand Bold.ttf"
SAMPLES = {
    "riya": ("Q. Solve for x:  (x + 3)² = x² + 3x + 18",
             ["x² + 9 = x² + 3x + 18", "9 = 3x + 18", "3x = −9", "x = −3"]),
    "arjun": ("Q. Solve by factorisation:  x² − 5x + 6 = 0",
              ["x² − 2x − 3x + 6 = 0", "x(x − 2) − 3(x − 2) = 0", "(x − 2)(x − 3) = 0", "x = −2 , x = −3"]),
    "meera": ("Q. Simplify:  (sinθ + cosθ)²",
              ["= sin²θ + cos²θ", "= 1"]),
    "kabir": ("Q. Solve:  x + y = 10  and  x − y = 2",
              ["Adding both equations", "2x = 12", "x = 6", "6 + y = 10", "y = 16"]),
}
for name, (q, lines) in SAMPLES.items():
    random.seed(name)
    W, H = 1100, 230 + 95 * len(lines)
    img = Image.new("RGB", (W, H), (252, 250, 241))
    d = ImageDraw.Draw(img)
    for y in range(70, H, 48):
        d.line([(0, y), (W, y)], fill=(198, 216, 235), width=2)
    d.line([(90, 0), (90, H)], fill=(232, 160, 160), width=3)
    ink = (28, 42, 110)
    d.text((115, 40), q, font=ImageFont.truetype(FONT, 40), fill=(40, 40, 40))
    f = ImageFont.truetype(FONT, 46)
    y = 150
    for ln in lines:
        d.text((135 + random.randint(-12, 18), y + random.randint(-6, 6)), ln, font=f, fill=ink)
        y += 95
    img = img.rotate(random.uniform(-1.6, 1.6), resample=Image.BICUBIC, expand=False, fillcolor=(240, 238, 230))
    img = img.filter(ImageFilter.GaussianBlur(0.6))
    img.save(f"public/samples/{name}.jpg", quality=82)
    print("wrote", name)
