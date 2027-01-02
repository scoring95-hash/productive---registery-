#!/usr/bin/env python3
"""Generate native icon/splash PNGs (binary assets are generated in CI)."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
NAVY = (22, 35, 54, 255)
GOLD = (238, 208, 145, 255)
CREAM = (250, 248, 243, 255)
BG = (246, 244, 240, 255)

def icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = int(size * 0.25)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=NAVY)
    inset = size * 0.055
    d.rounded_rectangle([inset, inset, size - inset, size - inset], radius=r * 0.8, outline=GOLD, width=max(2, size // 64))
    c = size / 2
    outer = size * 0.30
    d.polygon([(c, c - outer), (c + outer, c), (c, c + outer), (c - outer, c)], outline=GOLD, width=max(3, size // 36))
    inner = size * 0.145
    d.polygon([(c, c - inner), (c + inner, c), (c, c + inner), (c - inner, c)], fill=CREAM)
    return img

def splash(width: int, height: int) -> Image.Image:
    img = Image.new("RGBA", (width, height), BG)
    mark = icon(max(96, min(width, height) // 3))
    img.alpha_composite(mark, ((width - mark.width) // 2, (height - mark.height) // 2))
    return img

def save(img: Image.Image, rel: str) -> None:
    path = ROOT / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)

for density, size in [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]:
    for name in ["ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"]:
        save(icon(size), f"android/app/src/main/res/mipmap-{density}/{name}")
for density, (w, h) in {
    "mdpi": (320, 480), "hdpi": (480, 800), "xhdpi": (720, 1280),
    "xxhdpi": (960, 1600), "xxxhdpi": (1280, 1920),
}.items():
    save(splash(w, h), f"android/app/src/main/res/drawable-port-{density}/splash.png")
    save(splash(h, w), f"android/app/src/main/res/drawable-land-{density}/splash.png")
save(splash(480, 800), "android/app/src/main/res/drawable/splash.png")
save(icon(1024), "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png")
for name in ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]:
    save(splash(2732, 2732), f"ios/App/App/Assets.xcassets/Splash.imageset/{name}")
print("Mobile icon/splash assets generated")
