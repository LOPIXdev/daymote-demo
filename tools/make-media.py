"""
Generates every bundled sample asset for the Daymote public demo from scratch.

Everything here is drawn or synthesized by this script: no photograph, recording, font or third-party file is used.
The output is deterministic (fixed seeds). Run:  python tools/make-media.py   (needs Pillow, numpy and ffmpeg on PATH)
Writes public/demo-media/* and src/demo/sampleMedia.json (sizes and dimensions used by the seed data).
"""
import json, math, random, shutil, subprocess, tempfile, wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'demo-media'
OUT.mkdir(parents=True, exist_ok=True)
SS = 2  # supersampling factor for crisp edges

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def gradient(w, h, stops):
    """Vertical gradient. stops = [(pos 0..1, (r,g,b)), ...]"""
    col = np.zeros((h, 1, 3), dtype=np.float32)
    ys = np.linspace(0, 1, h)
    for c in range(3):
        col[:, 0, c] = np.interp(ys, [s[0] for s in stops], [s[1][c] for s in stops])
    return Image.fromarray(np.repeat(col, w, axis=1).astype('uint8'), 'RGB')

def grain(img, amount=9, seed=1):
    rng = np.random.default_rng(seed)
    noise = rng.normal(0, amount, (img.height, img.width, 1)).astype('float32')
    arr = np.clip(np.asarray(img).astype('float32') + noise, 0, 255).astype('uint8')
    return Image.fromarray(arr, 'RGB')

def vignette(img, strength=0.28):
    w, h = img.size
    y, x = np.ogrid[:h, :w]
    d = np.sqrt(((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2)
    mask = np.clip(1 - strength * d ** 2, 0.55, 1)[..., None]
    return Image.fromarray((np.asarray(img).astype('float32') * mask).astype('uint8'), 'RGB')

def glow(img, center, radius, color, strength=0.8):
    layer = Image.new('RGB', img.size, (0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i in range(12, 0, -1):
        r = radius * i / 12
        d.ellipse([center[0] - r, center[1] - r, center[0] + r, center[1] + r], fill=tuple(int(c * strength * (1 - i / 13)) for c in color))
    layer = layer.filter(ImageFilter.GaussianBlur(radius / 6))
    return ImageChops.add(img, layer)

def save_webp(img, name, quality=82):
    path = OUT / name
    img.save(path, 'WEBP', quality=quality, method=6)
    return path

# ---------------------------------------------------------------- photo: window and coffee (portrait)
def window_coffee():
    W, H = 900 * SS, 1125 * SS
    wall = gradient(W, H, [(0, (236, 222, 200)), (1, (214, 193, 164))])
    d = ImageDraw.Draw(wall, 'RGBA')
    # window opening with morning sky and roofs
    x0, y0, x1, y1 = 190 * SS, 150 * SS, 710 * SS, 760 * SS
    sky = gradient(x1 - x0, y1 - y0, [(0, (150, 190, 214)), (0.55, (246, 214, 176)), (1, (252, 228, 196))])
    wall.paste(sky, (x0, y0))
    rnd = random.Random(7)
    # distant roofs
    for i in range(14):
        bw = rnd.randint(60, 120) * SS
        bx = x0 + i * 42 * SS - 20 * SS
        bh = rnd.randint(70, 170) * SS
        base = y1 - 60 * SS
        shade = rnd.randint(150, 188)
        d.rectangle([bx, base - bh, bx + bw, base + 80 * SS], fill=(shade, shade - 12, shade - 24, 255))
        d.polygon([(bx - 4 * SS, base - bh), (bx + bw / 2, base - bh - 36 * SS), (bx + bw + 4 * SS, base - bh)], fill=(shade - 28, shade - 44, shade - 52, 255))
    d.ellipse([x0 + 330 * SS, y0 + 60 * SS, x0 + 400 * SS, y0 + 130 * SS], fill=(255, 244, 214, 255))
    # window frame and mullions
    frame = (250, 246, 238, 255)
    t = 22 * SS
    for rect in [(x0 - t, y0 - t, x1 + t, y0), (x0 - t, y1, x1 + t, y1 + 40 * SS), (x0 - t, y0, x0, y1), (x1, y0, x1 + t, y1)]:
        d.rectangle(rect, fill=frame)
    d.rectangle([(x0 + x1) / 2 - 8 * SS, y0, (x0 + x1) / 2 + 8 * SS, y1], fill=frame)
    d.rectangle([x0, (y0 + y1) / 2 - 8 * SS, x1, (y0 + y1) / 2 + 8 * SS], fill=frame)
    # curtain on the left
    for i in range(5):
        cx = (60 + i * 38) * SS
        shade = 190 - i * 6
        d.polygon([(cx, 60 * SS), (cx + 50 * SS, 60 * SS), (cx + 70 * SS, 900 * SS), (cx + 10 * SS, 900 * SS)], fill=(shade, 150 - i * 4, 120 - i * 3, 235))
    # sill
    d.rectangle([140 * SS, 790 * SS, 760 * SS, 830 * SS], fill=(240, 232, 218, 255))
    d.rectangle([140 * SS, 830 * SS, 760 * SS, 842 * SS], fill=(190, 172, 146, 255))
    # light rays across the wall
    rays = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rays)
    for i in range(4):
        sx = (260 + i * 110) * SS
        rd.polygon([(sx, 780 * SS), (sx + 70 * SS, 780 * SS), (sx + 340 * SS, H), (sx + 170 * SS, H)], fill=(255, 238, 190, 34))
    rays = rays.filter(ImageFilter.GaussianBlur(10 * SS))
    wall = Image.alpha_composite(wall.convert('RGBA'), rays).convert('RGB')
    d = ImageDraw.Draw(wall, 'RGBA')
    # saucer, cup, coffee, steam
    cx, cy = 450 * SS, 760 * SS
    d.ellipse([cx - 120 * SS, cy + 6 * SS, cx + 120 * SS, cy + 52 * SS], fill=(236, 228, 214, 255), outline=(190, 174, 150, 255), width=3)
    d.rounded_rectangle([cx - 78 * SS, cy - 92 * SS, cx + 78 * SS, cy + 30 * SS], radius=36 * SS, fill=(126, 160, 176, 255))
    d.ellipse([cx - 78 * SS, cy - 112 * SS, cx + 78 * SS, cy - 70 * SS], fill=(150, 186, 200, 255))
    d.ellipse([cx - 66 * SS, cy - 106 * SS, cx + 66 * SS, cy - 78 * SS], fill=(86, 52, 36, 255))
    d.arc([cx + 60 * SS, cy - 70 * SS, cx + 130 * SS, cy - 4 * SS], 270, 100, fill=(126, 160, 176, 255), width=14 * SS)
    for k, off in enumerate((-24, 6, 34)):
        pts = [(cx + off * SS + math.sin(t / 9 + k) * 12 * SS, cy - 130 * SS - t * 2.4 * SS) for t in range(0, 70)]
        d.line(pts, fill=(255, 255, 255, 120), width=7 * SS, joint='curve')
    # small plant
    d.polygon([(190 * SS, 790 * SS), (260 * SS, 790 * SS), (250 * SS, 720 * SS), (200 * SS, 720 * SS)], fill=(196, 112, 78, 255))
    for ang in (-50, -20, 10, 40):
        ex, ey = 225 * SS + math.sin(math.radians(ang)) * 90 * SS, 720 * SS - math.cos(math.radians(ang)) * 90 * SS
        d.line([(225 * SS, 722 * SS), (ex, ey)], fill=(86, 130, 82, 255), width=6 * SS)
        d.ellipse([ex - 30 * SS, ey - 14 * SS, ex + 30 * SS, ey + 14 * SS], fill=(98, 148, 92, 255))
    img = wall.resize((W // SS, H // SS), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.5))
    return vignette(grain(img, 7, 11))

# ---------------------------------------------------------------- photo: riverside walk (landscape)
def river_walk():
    W, H = 1280 * SS, 853 * SS
    img = gradient(W, H, [(0, (170, 200, 222)), (0.42, (244, 226, 196)), (0.43, (150, 176, 182)), (1, (96, 128, 138))])
    d = ImageDraw.Draw(img, 'RGBA')
    rnd = random.Random(3)
    horizon = int(H * 0.42)
    # far hills
    for layer, (col, amp) in enumerate([((158, 178, 190, 255), 70), ((130, 156, 160, 255), 50)]):
        pts = [(0, horizon)]
        for x in range(0, W + 40 * SS, 40 * SS):
            pts.append((x, horizon - amp * SS - math.sin(x / (230 * SS) + layer * 2) * amp * 0.5 * SS - layer * 6 * SS))
        pts += [(W, horizon), (0, horizon)]
        d.polygon(pts, fill=col)
    # bridge
    by = horizon + 6 * SS
    d.rectangle([300 * SS, by - 30 * SS, 1100 * SS, by], fill=(88, 84, 92, 255))
    for i in range(5):
        ax = (330 + i * 150) * SS
        d.pieslice([ax, by - 30 * SS, ax + 130 * SS, by + 90 * SS], 180, 360, fill=(96, 92, 100, 255))
        d.pieslice([ax + 14 * SS, by - 14 * SS, ax + 116 * SS, by + 78 * SS], 180, 360, fill=(176, 198, 204, 255))
    # trees on both banks
    palette = [(214, 124, 52), (226, 164, 60), (188, 82, 52), (232, 196, 82), (156, 150, 62)]
    def tree(x, base, scale):
        d.rectangle([x - 7 * scale * SS, base - 90 * scale * SS, x + 7 * scale * SS, base], fill=(84, 62, 48, 255))
        for _ in range(16):
            r = rnd.randint(34, 64) * scale * SS
            ox, oy = rnd.randint(-70, 70) * scale * SS, rnd.randint(-70, 40) * scale * SS
            c = rnd.choice(palette)
            d.ellipse([x + ox - r, base - 130 * scale * SS + oy - r, x + ox + r, base - 130 * scale * SS + oy + r], fill=c + (230,))
    for x, s in [(60, 1.5), (210, 1.2), (370, 1.0), (980, 1.05), (1130, 1.35), (1250, 1.6)]:
        tree(x * SS, int(H * 0.60), s)
    # water reflections
    refl = img.crop((0, int(H * 0.26), W, int(H * 0.43))).transpose(Image.FLIP_TOP_BOTTOM).filter(ImageFilter.GaussianBlur(7 * SS))
    mask = Image.new('L', refl.size, 110)
    img.paste(refl, (0, int(H * 0.43)), mask)
    d = ImageDraw.Draw(img, 'RGBA')
    for _ in range(60):
        y = rnd.randint(int(H * 0.46), H)
        x = rnd.randint(0, W)
        d.line([(x, y), (x + rnd.randint(40, 160) * SS, y)], fill=(255, 255, 255, rnd.randint(18, 50)), width=2 * SS)
    # foreground path and railing
    d.polygon([(0, H), (0, int(H * 0.86)), (W, int(H * 0.80)), (W, H)], fill=(170, 146, 116, 255))
    d.rectangle([0, int(H * 0.79), W, int(H * 0.805)], fill=(60, 52, 54, 255))
    for x in range(0, W, 120 * SS):
        d.rectangle([x, int(H * 0.72), x + 12 * SS, int(H * 0.81)], fill=(60, 52, 54, 255))
    # falling leaves
    for _ in range(26):
        x, y = rnd.randint(0, W), rnd.randint(0, int(H * 0.8))
        c = rnd.choice(palette)
        d.ellipse([x, y, x + 14 * SS, y + 8 * SS], fill=c + (230,))
    out = img.resize((W // SS, H // SS), Image.LANCZOS)
    return vignette(grain(out, 7, 5), 0.3)

# ---------------------------------------------------------------- photo: awning sketch on a desk (portrait)
def awning_sketch():
    W, H = 900 * SS, 1125 * SS
    desk = gradient(W, H, [(0, (172, 126, 88)), (1, (148, 104, 72))])
    d = ImageDraw.Draw(desk, 'RGBA')
    rnd = random.Random(21)
    for _ in range(120):  # wood grain
        y = rnd.randint(0, H)
        d.line([(0, y), (W, y + rnd.randint(-30, 30) * SS)], fill=(110, 76, 50, rnd.randint(18, 46)), width=rnd.randint(1, 3) * SS)
    # paper sheet
    sheet = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheet)
    sd.rounded_rectangle([110 * SS, 120 * SS, 790 * SS, 1010 * SS], radius=6 * SS, fill=(0, 0, 0, 90))
    sheet = sheet.filter(ImageFilter.GaussianBlur(16 * SS))
    desk = Image.alpha_composite(desk.convert('RGBA'), sheet).convert('RGB')
    d = ImageDraw.Draw(desk, 'RGBA')
    d.rounded_rectangle([96 * SS, 100 * SS, 776 * SS, 990 * SS], radius=4 * SS, fill=(250, 246, 232, 255))
    for y in range(180, 980, 46):
        d.line([(96 * SS, y * SS), (776 * SS, y * SS)], fill=(150, 176, 200, 70), width=2 * SS)
    d.line([(150 * SS, 100 * SS), (150 * SS, 990 * SS)], fill=(210, 110, 110, 90), width=2 * SS)
    # sketched shopfronts with awnings
    stripes = [((196, 84, 80), (250, 240, 228)), ((84, 132, 120), (250, 240, 228)), ((226, 168, 64), (250, 240, 228))]
    for i, (a, b) in enumerate(stripes):
        x = (190 + i * 190) * SS
        top = (270 + (i % 2) * 24) * SS
        for k in range(6):
            d.polygon([(x + k * 26 * SS, top), (x + (k + 1) * 26 * SS, top), (x + (k + 1) * 26 * SS + 4 * SS, top + 74 * SS), (x + k * 26 * SS + 4 * SS, top + 74 * SS)],
                      fill=(a if k % 2 == 0 else b) + (235,))
        d.arc([x, top + 60 * SS, x + 156 * SS, top + 100 * SS], 0, 180, fill=(a + (240,)), width=5 * SS)
        d.rectangle([x + 6 * SS, top + 100 * SS, x + 150 * SS, top + 330 * SS], outline=(70, 66, 74, 210), width=3 * SS)
        d.rectangle([x + 28 * SS, top + 130 * SS, x + 126 * SS, top + 250 * SS], outline=(70, 66, 74, 160), width=2 * SS)
        d.rectangle([x + 50 * SS, top + 270 * SS, x + 108 * SS, top + 330 * SS], outline=(70, 66, 74, 160), width=2 * SS)
    # loose pencil lines
    for _ in range(26):
        x0, y0 = rnd.randint(170, 700) * SS, rnd.randint(660, 930) * SS
        d.line([(x0, y0), (x0 + rnd.randint(-60, 160) * SS, y0 + rnd.randint(-8, 8) * SS)], fill=(60, 56, 64, rnd.randint(40, 120)), width=2 * SS)
    # tracing paper corner
    d.polygon([(600 * SS, 640 * SS), (830 * SS, 700 * SS), (800 * SS, 940 * SS), (570 * SS, 880 * SS)], fill=(255, 255, 255, 95), outline=(255, 255, 255, 170))
    # pencil
    d.polygon([(110 * SS, 1060 * SS), (800 * SS, 1030 * SS), (808 * SS, 1052 * SS), (116 * SS, 1086 * SS)], fill=(236, 190, 70, 255))
    d.polygon([(800 * SS, 1030 * SS), (868 * SS, 1048 * SS), (808 * SS, 1052 * SS)], fill=(236, 214, 170, 255))
    d.polygon([(850 * SS, 1044 * SS), (868 * SS, 1048 * SS), (856 * SS, 1050 * SS)], fill=(60, 56, 64, 255))
    d.rectangle([110 * SS, 1058 * SS, 150 * SS, 1086 * SS], fill=(214, 120, 120, 255))
    img = desk.resize((W // SS, H // SS), Image.LANCZOS)
    return vignette(grain(img, 6, 9), 0.3)

# ---------------------------------------------------------------- shared skyline for sunset image and clip
def skyline(w, h, seed, horizon, scale=1.0):
    """Returns an RGBA silhouette layer (transparent sky) and a list of window positions."""
    layer = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    rnd = random.Random(seed)
    windows = []
    for depth, (col, hmax) in enumerate([((92, 62, 96, 255), 150), ((60, 40, 70, 255), 200), ((34, 24, 46, 255), 120)]):
        x = -20
        while x < w:
            bw = rnd.randint(40, 90) * scale
            bh = rnd.randint(40, hmax) * scale
            d.rectangle([x, horizon - bh, x + bw, h], fill=col)
            if depth == 2:
                for wy in range(int(horizon - bh + 14 * scale), horizon - 6, int(18 * scale)):
                    for wx in range(int(x + 8 * scale), int(x + bw - 8 * scale), int(16 * scale)):
                        if rnd.random() < 0.5: windows.append((wx, wy))
            x += bw + rnd.randint(-10, 8) * scale
        if depth == 1:  # a dome and two minarets, like a distant silhouette
            cx = w * 0.62
            d.pieslice([cx - 90 * scale, horizon - 190 * scale, cx + 90 * scale, horizon - 10 * scale], 180, 360, fill=col)
            for off in (-120, 120):
                d.rectangle([cx + off * scale - 6 * scale, horizon - 250 * scale, cx + off * scale + 6 * scale, horizon], fill=col)
                d.polygon([(cx + off * scale - 9 * scale, horizon - 250 * scale), (cx + off * scale + 9 * scale, horizon - 250 * scale), (cx + off * scale, horizon - 290 * scale)], fill=col)
    return layer, windows

def sunset_scene(w, h, sun_t, seed=2, frame_noise=0):
    """sun_t: 0 high sun .. 1 sun on the horizon."""
    horizon = int(h * 0.74)
    top = lerp((52, 44, 96), (36, 32, 84), sun_t)
    mid = lerp((236, 120, 92), (222, 96, 100), sun_t)
    low = lerp((252, 190, 96), (252, 168, 90), sun_t)
    img = gradient(w, h, [(0, top), (0.45, mid), (0.74, low), (1, (60, 44, 70))])
    sun = (w * 0.38, horizon - (1 - sun_t) * h * 0.30 - h * 0.02)
    img = glow(img, sun, h * 0.55, (255, 188, 110), 0.9)
    d = ImageDraw.Draw(img)
    r = h * 0.075
    d.ellipse([sun[0] - r, sun[1] - r, sun[0] + r, sun[1] + r], fill=(255, 240, 200))
    return img, horizon

def sunset_photo():
    W, H = 1280, 853
    img, horizon = sunset_scene(W * SS, H * SS, 0.8)
    sil, wins = skyline(W * SS, H * SS, 5, horizon, SS * 1.5)
    img = Image.alpha_composite(img.convert('RGBA'), sil)
    d = ImageDraw.Draw(img)
    for wx, wy in wins: d.rectangle([wx, wy, wx + 5 * SS, wy + 8 * SS], fill=(255, 214, 120, 255))
    rnd = random.Random(8)
    for _ in range(9):  # birds
        bx, by = rnd.randint(120, 1100) * SS, rnd.randint(80, 360) * SS
        d.arc([bx, by, bx + 26 * SS, by + 14 * SS], 200, 340, fill=(40, 30, 54, 255), width=3 * SS)
        d.arc([bx + 24 * SS, by, bx + 50 * SS, by + 14 * SS], 200, 340, fill=(40, 30, 54, 255), width=3 * SS)
    out = img.convert('RGB').resize((W, H), Image.LANCZOS)
    return vignette(grain(out, 6, 17), 0.32)

# ---------------------------------------------------------------- video: six seconds of dusk
def dusk_video(tmp: Path):
    W, H, FPS, SECONDS = 640, 360, 24, 6
    n = FPS * SECONDS
    sil, wins = skyline(W, H, 5, int(H * 0.74), 0.95)
    rnd = random.Random(4)
    birds = [(rnd.uniform(60, 600), rnd.uniform(40, 160), rnd.uniform(0.6, 1.4), rnd.uniform(0, 6)) for _ in range(6)]
    for i in range(n):
        t = i / (n - 1)
        img, horizon = sunset_scene(W, H, 0.35 + 0.65 * t)
        img = Image.alpha_composite(img.convert('RGBA'), sil)
        d = ImageDraw.Draw(img)
        lit = int(len(wins) * min(1, max(0, (t - 0.25) / 0.7)))
        for wx, wy in wins[:lit]: d.rectangle([wx, wy, wx + 3, wy + 5], fill=(255, 214, 120, 255))
        for bx, by, speed, phase in birds:
            x = (bx + t * 90 * speed) % (W + 40) - 20
            y = by + math.sin(t * 8 + phase) * 6
            flap = math.sin(t * 40 + phase) * 5
            d.line([(x - 12, y + flap), (x, y), (x + 12, y + flap)], fill=(40, 30, 54, 255), width=2)
        frame = vignette(grain(img.convert('RGB'), 3, i), 0.3)
        frame.save(tmp / f'f{i:04d}.png')
    # a soft synthesized evening pad for the soundtrack
    sr = 44100
    t = np.arange(int(sr * SECONDS)) / sr
    chord = sum(np.sin(2 * math.pi * f * t) * a for f, a in [(130.81, 0.5), (196.0, 0.35), (246.94, 0.3), (329.63, 0.18)])
    rng = np.random.default_rng(3)
    wind = np.convolve(rng.normal(0, 1, len(t)), np.ones(900) / 900, mode='same') * 5
    env = np.minimum(1, np.minimum(t / 1.2, (SECONDS - t) / 1.4))
    audio = (chord * 0.09 + wind * 0.05) * env * (0.8 + 0.2 * np.sin(2 * math.pi * 0.35 * t))
    with wave.open(str(tmp / 'dusk.wav'), 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(sr)
        f.writeframes((np.clip(audio, -1, 1) * 32767).astype('<i2').tobytes())
    target = OUT / 'clip-dusk.mp4'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', str(tmp / 'f%04d.png'), '-i', str(tmp / 'dusk.wav'),
                    '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-crf', '27', '-preset', 'slow', '-c:a', 'aac', '-b:a', '64k',
                    '-movflags', '+faststart', '-shortest', str(target)], check=True)
    return target

# ---------------------------------------------------------------- audio: a short, gentle hummed-style melody
def melody(tmp: Path):
    sr = 44100
    # (midi note, beats) in D major pentatonic, a slow phrase that repeats with a small variation
    phrase = [(74, 1), (76, 1), (78, 2), (81, 1), (78, 1), (76, 2), (74, 1), (71, 1), (74, 2), (69, 4),
              (74, 1), (76, 1), (78, 2), (83, 1), (81, 1), (78, 2), (76, 1), (74, 1), (78, 2), (74, 4)]
    beat = 0.5
    total = sum(b for _, b in phrase) * beat + 1.6
    out = np.zeros(int(sr * total))
    pos = 0.0
    for note, beats in phrase:
        f = 440 * 2 ** ((note - 69) / 12)
        dur = beats * beat
        n = int(sr * (dur + 0.35))
        t = np.arange(n) / sr
        vib = 1 + 0.004 * np.sin(2 * math.pi * 5.2 * t) * np.minimum(1, t / 0.25)
        tone = sum(np.sin(2 * math.pi * f * k * vib * t) * a for k, a in [(1, 1.0), (2, 0.32), (3, 0.12), (4, 0.05)])
        env = np.minimum(1, t / 0.06) * np.exp(-1.1 * t / max(dur, 0.4)) * np.minimum(1, (dur + 0.35 - t) / 0.3)
        start = int(sr * pos)
        out[start:start + n] += tone[: len(out) - start] * env[: len(out) - start] * 0.22
        pos += dur
    # soft room: two quiet echoes
    for delay, gain in ((0.23, 0.28), (0.47, 0.14)):
        d = int(sr * delay)
        out[d:] += out[:-d] * gain
    out *= np.minimum(1, np.arange(len(out)) / (sr * 0.2)) * np.minimum(1, (len(out) - np.arange(len(out))) / (sr * 1.2))
    out = out / max(0.01, np.abs(out).max()) * 0.8
    wav = tmp / 'melody.wav'
    with wave.open(str(wav), 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(sr)
        f.writeframes((out * 32767).astype('<i2').tobytes())
    target = OUT / 'melody.mp3'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(wav), '-ar', '32000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '80k', str(target)], check=True)
    return target

def main():
    made = {}
    for key, name, make, mime in [
        ('photo-window', 'photo-window.webp', window_coffee, 'image/webp'),
        ('photo-river', 'photo-river.webp', river_walk, 'image/webp'),
        ('photo-sketch', 'photo-sketch.webp', awning_sketch, 'image/webp'),
        ('photo-sunset', 'photo-sunset.webp', sunset_photo, 'image/webp'),
    ]:
        img = make()
        path = save_webp(img, name)
        made[key] = {'file': name, 'mime': mime, 'size': path.stat().st_size, 'w': img.width, 'h': img.height}
    tmp = Path(tempfile.mkdtemp(prefix='daymote-media-'))
    try:
        path = melody(tmp)
        made['audio-melody'] = {'file': path.name, 'mime': 'audio/mpeg', 'size': path.stat().st_size, 'w': 0, 'h': 0}
        path = dusk_video(tmp)
        made['video-dusk'] = {'file': path.name, 'mime': 'video/mp4', 'size': path.stat().st_size, 'w': 640, 'h': 360}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    order = ['photo-window', 'photo-river', 'audio-melody', 'photo-sketch', 'photo-sunset', 'video-dusk']
    (ROOT / 'src' / 'demo' / 'sampleMedia.json').write_text(json.dumps({k: made[k] for k in order}, indent=2) + '\n')
    for k in order: print(k, made[k]['file'], made[k]['size'])

if __name__ == '__main__':
    main()
