"""Render the share card (og/home.png) and app icons from data/threat.json.
Usage: python3 scripts/og.py   (needs Pillow)"""
import json, re, os
from datetime import datetime
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
LEVEL_COLORS = {"low": (156, 163, 175), "medium": (229, 193, 91), "high": (255, 138, 61), "critical": (255, 59, 48)}
ACC = (255, 91, 31)

def font(name, size, weight):
    f = ImageFont.truetype(P("scripts", "fonts", name), size)
    f.set_variation_by_name(weight)
    return f

def dots_and_pins():
    src = open(P("assets", "render.js"), encoding="utf-8").read()
    dots = [(int(a), int(b)) for a, b in re.findall(r"M(\d+) (\d+)h0", re.search(r'DOTS = "([^"]+)"', src).group(1))]
    inc = json.load(open(P("data", "incidents.json"), encoding="utf-8"))["incidents"]
    pins = {}
    for i in inc:
        loc = i.get("location")
        if not loc or i["aiLink"] in ("none", "experimental"):
            continue
        pins[loc["label"]] = (round((loc["lon"] + 180) / 360 * 1000), round(227.5 - 2.5 * loc["lat"]))
    return dots, list(pins.values()), len(inc)

def card():
    t = json.load(open(P("data", "threat.json"), encoding="utf-8"))
    W, H, S = 1200, 630, 2
    im = Image.new("RGB", (W * S, H * S), (0, 0, 0))
    d = ImageDraw.Draw(im)
    dots, pins, total = dots_and_pins()
    # map in the right half
    ox, oy, sc = 470, 125, 0.70
    for x, y in dots:
        if y < 30 or y > 370: continue
        cx, cy = (ox + x * sc) * S, (oy + (y - 30) * sc) * S
        d.ellipse((cx - 2.6 * S, cy - 2.6 * S, cx + 2.6 * S, cy + 2.6 * S), fill=(34, 34, 34))
    for x, y in pins:
        cx, cy = (ox + x * sc) * S, (oy + (y - 30) * sc) * S
        d.ellipse((cx - 13 * S, cy - 13 * S, cx + 13 * S, cy + 13 * S), fill=(60, 22, 8))
        d.ellipse((cx - 6 * S, cy - 6 * S, cx + 6 * S, cy + 6 * S), fill=ACC)
    # left fade so text stays crisp
    fade = Image.new("L", (W * S, H * S), 0)
    fd = ImageDraw.Draw(fade)
    for x in range(0, 700 * S):
        a = 255 if x < 520 * S else int(255 * (1 - (x - 520 * S) / (180 * S)))
        fd.line([(x, 0), (x, H * S)], fill=max(0, a))
    im.paste((0, 0, 0), mask=fade)
    d = ImageDraw.Draw(im)
    m = 72 * S
    # brand
    d.ellipse((m, m - 6 * S, m + 34 * S, m + 28 * S), outline=(244, 244, 244), width=4 * S)
    d.ellipse((m + 24 * S, m - 12 * S, m + 38 * S, m + 2 * S), fill=ACC)
    d.text((m + 52 * S, m + 11 * S), "AI Attack News", font=font("Geist.ttf", 30 * S, b"SemiBold"), fill=(244, 244, 244), anchor="lm")
    d.text((W * S - m, m + 11 * S), "aiattacknews.com", font=font("GeistMono.ttf", 22 * S, b"Medium"), fill=(140, 140, 140), anchor="rm")
    # threat level
    d.text((m, 200 * S), "AI THREAT LEVEL", font=font("GeistMono.ttf", 22 * S, b"Medium"), fill=(140, 140, 140))
    word = t["level"].capitalize()
    big = font("Geist.ttf", 168 * S, b"Bold")
    col = LEVEL_COLORS[t["level"]]
    d.text((m - 6 * S, 232 * S), word, font=big, fill=col)
    wx = m + d.textlength(word, font=big) + 26 * S
    n = ["low", "medium", "high", "critical"].index(t["level"]) + 1
    for k in range(4):
        h = (34 + 16 * k) * S
        x0 = wx + k * 24 * S
        base = 384 * S
        d.rounded_rectangle((x0, base - h, x0 + 16 * S, base), radius=3 * S, fill=col if k < n else (42, 42, 42))
    # headline
    hf = font("Geist.ttf", 40 * S, b"SemiBold")
    words, lines, cur = t["headline"].split(), [], ""
    for w in words:
        test = (cur + " " + w).strip()
        if d.textlength(test, font=hf) > 1000 * S and cur:
            lines.append(cur); cur = w
        else:
            cur = test
    lines.append(cur)
    y = 438 * S
    for ln in lines[:2]:
        d.text((m, y), ln, font=hf, fill=(244, 244, 244)); y += 50 * S
    upd = datetime.fromisoformat(t["updated"])
    stamp = upd.strftime("%b %-d, %Y")
    d.text((m, H * S - m + 10 * S), f"{total} sourced records · Updated {stamp} · Every item linked to its source", font=font("GeistMono.ttf", 19 * S, b"Regular"), fill=(120, 120, 120), anchor="ls")
    d.rectangle((0, H * S - 6 * S, W * S, H * S), fill=ACC)
    im = im.resize((W, H), Image.LANCZOS)
    os.makedirs(P("og"), exist_ok=True)
    im.save(P("og", "home.png"), optimize=True)

def icon(size, pad, path, bg=(0, 0, 0)):
    S = 4
    im = Image.new("RGB", (size * S, size * S), bg)
    d = ImageDraw.Draw(im)
    u = (size * S) * (1 - 2 * pad) / 32
    o = size * S * pad
    cx, cy, r = o + 16 * u, o + 16 * u, 12.5 * u
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(244, 244, 244), width=max(1, round(3 * u)))
    dx, dy, dr = o + 24.5 * u, o + 7.5 * u, 4.5 * u
    d.ellipse((dx - dr - 1.6 * u, dy - dr - 1.6 * u, dx + dr + 1.6 * u, dy + dr + 1.6 * u), fill=bg)
    d.ellipse((dx - dr, dy - dr, dx + dr, dy + dr), fill=ACC)
    im.resize((size, size), Image.LANCZOS).save(path, optimize=True)

if __name__ == "__main__":
    card()
    os.makedirs(P("icons"), exist_ok=True)
    icon(192, 0.12, P("icons", "icon-192.png"))
    icon(512, 0.12, P("icons", "icon-512.png"))
    icon(512, 0.24, P("icons", "icon-maskable-512.png"))
    icon(180, 0.14, P("icons", "apple-touch-icon.png"))
    print("og/home.png and icons written")
