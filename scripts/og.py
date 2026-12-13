"""Render the share card (og/home.png) and app icons from data/threat.json,
and one share image per story (og/news/<slug>-16x9|4x3|1x1.jpg).
Usage: python3 scripts/og.py           home card and icons
       python3 scripts/og.py stories   missing story images (--force to redraw all)
Needs Pillow."""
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

AILINK = {
    "confirmed": ("AI ROLE CONFIRMED", (255, 91, 31)),
    "claimed": ("VICTIM SAYS AI WAS USED", (255, 160, 90)),
    "reported": ("RESEARCHER REPORTED", (255, 160, 90)),
    "suspected": ("AI ROLE SUSPECTED, UNCONFIRMED", (229, 193, 91)),
    "unverified": ("AI ROLE UNVERIFIED", (229, 193, 91)),
    "contested": ("AI ROLE PARTLY CONTESTED", (229, 193, 91)),
    "experimental": ("EXPERIMENTAL, NO VICTIM SHOWN", (156, 163, 175)),
    "none": ("NO AI LINK ESTABLISHED", (156, 163, 175)),
}
STORY_SIZES = {"16x9": (1200, 675), "4x3": (1200, 900), "1x1": (1200, 1200)}

def story_card(item, incident, W, H):
    """Share image for one story: a world dot map with the incident location, the
    section and the AI-link label. Deliberately little text (Discover prefers images
    that are not text-heavy) and no third-party imagery."""
    S = 2
    im = Image.new("RGB", (W * S, H * S), (0, 0, 0))
    d = ImageDraw.Draw(im)
    src = open(P("assets", "render.js"), encoding="utf-8").read()
    dots = [(int(a), int(b)) for a, b in re.findall(r"M(\d+) (\d+)h0", re.search(r'DOTS = "([^"]+)"', src).group(1))]
    loc = (incident or {}).get("location")
    # map spans the full width; vertical placement keeps the pin above the text block
    sc = W / 1000 * 1.0
    oy = max(H * 0.10, H * 0.40 - 170 * sc) - 30 * sc
    pin = None
    if loc:
        pin = ((loc["lon"] + 180) / 360 * 1000, 227.5 - 2.5 * loc["lat"])
    for x, y in dots:
        if y < 30 or y > 370: continue
        cx, cy = x * sc * S, (oy + y * sc) * S
        near = pin and ((x - pin[0]) ** 2 + (y - pin[1]) ** 2) ** 0.5 < 60
        r = 2.4 * sc * S
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(64, 40, 30) if near else (36, 36, 36))
    label, col = AILINK.get(item.get("aiLink") or "none", AILINK["none"])
    if item.get("developing"):
        label, col = "DEVELOPING · ONE FIRST-HAND SOURCE", ACC
    if pin:
        cx, cy = pin[0] * sc * S, (oy + pin[1] * sc) * S
        for rr, c in ((34, (40, 16, 6)), (22, (90, 34, 12)), (10, col)):
            d.ellipse((cx - rr * S, cy - rr * S, cx + rr * S, cy + rr * S), fill=c)
    # bottom fade for legibility
    fade = Image.new("L", (W * S, H * S), 0)
    fd = ImageDraw.Draw(fade)
    top = int(H * S * 0.52)
    for yy in range(top, H * S):
        fd.line([(0, yy), (W * S, yy)], fill=min(235, int(235 * (yy - top) / (H * S * 0.22))))
    im.paste((0, 0, 0), mask=fade)
    d = ImageDraw.Draw(im)
    m = 64 * S
    d.ellipse((m, m - 6 * S, m + 34 * S, m + 28 * S), outline=(244, 244, 244), width=4 * S)
    d.ellipse((m + 24 * S, m - 12 * S, m + 38 * S, m + 2 * S), fill=ACC)
    d.text((m + 52 * S, m + 11 * S), "AI Attack News", font=font("Geist.ttf", 30 * S, b"SemiBold"), fill=(244, 244, 244), anchor="lm")
    by = H * S - m
    date = datetime.fromisoformat(item["date"]).strftime("%b %-d, %Y")
    place = (loc or {}).get("label")
    foot = " · ".join([x for x in (place, date) if x])
    d.text((m, by), foot, font=font("GeistMono.ttf", 24 * S, b"Regular"), fill=(150, 150, 150), anchor="ls")
    lf = font("GeistMono.ttf", 30 * S, b"Medium")
    d.rounded_rectangle((m, by - 112 * S, m + 16 * S, by - 96 * S), radius=8 * S, fill=col)
    d.text((m + 30 * S, by - 104 * S), label, font=lf, fill=(244, 244, 244), anchor="lm")
    sec = (item.get("section") or "").upper()
    if sec and sec != label:
        d.text((m, by - 150 * S), sec, font=font("GeistMono.ttf", 24 * S, b"Medium"), fill=(140, 140, 140), anchor="ls")
    d.rectangle((0, H * S - 6 * S, W * S, H * S), fill=ACC)
    return im.resize((W, H), Image.LANCZOS)

def stories(force=False):
    news = json.load(open(P("data", "news.json"), encoding="utf-8"))["items"]
    inc = {i["id"]: i for i in json.load(open(P("data", "incidents.json"), encoding="utf-8"))["incidents"]}
    os.makedirs(P("og", "news"), exist_ok=True)
    n = 0
    for item in news:
        if not item.get("internal"): continue
        slug = item["url"].rsplit("/", 1)[1][:-5]
        for name, (W, H) in STORY_SIZES.items():
            out = P("og", "news", f"{slug}-{name}.jpg")
            if os.path.exists(out) and not force: continue
            story_card(item, inc.get(item.get("incident")), W, H).save(out, "JPEG", quality=78, optimize=True, progressive=True)
            n += 1
    print(f"{n} story images written to og/news/")

def map_card():
    """Share image for /map.html. Drawn from our dotted map and incident coordinates. No photographs."""
    W, H, S = 1200, 630, 2
    im = Image.new("RGB", (W * S, H * S), (0, 0, 0))
    d = ImageDraw.Draw(im)
    src = open(P("assets", "render.js"), encoding="utf-8").read()
    dots = [(int(a), int(b)) for a, b in re.findall(r"M(\d+) (\d+)h0", re.search(r'DOTS = "([^"]+)"', src).group(1))]
    ox, oy, sc = 70, 28, 1.05
    for x, y in dots:
        if y < 30 or y > 370:
            continue
        cx, cy = (ox + x * sc) * S, (oy + (y - 30) * sc) * S
        d.ellipse((cx - 2.1 * S, cy - 2.1 * S, cx + 2.1 * S, cy + 2.1 * S), fill=(46, 52, 66))
    rank = {"low": 1, "medium": 2, "high": 3, "critical": 4}
    col = {"low": (156, 163, 175), "medium": (229, 193, 91), "high": (255, 138, 61), "critical": (255, 59, 48)}
    inc = json.load(open(P("data", "incidents.json"), encoding="utf-8"))["incidents"]
    best = {}
    for i in inc:
        loc = i.get("location") or {}
        if not isinstance(loc.get("lon"), (int, float)) or not isinstance(loc.get("lat"), (int, float)):
            continue
        sev = i.get("severity") if i.get("severity") in rank else None
        key = loc.get("label") or f"{loc['lon']},{loc['lat']}"
        prev = best.get(key)
        if prev and rank.get(prev[2], 0) >= rank.get(sev, 0):
            continue
        best[key] = (round((loc["lon"] + 180) / 360 * 1000), round(227.5 - 2.5 * loc["lat"]), sev)
    for x, y, sev in best.values():
        cx, cy = (ox + x * sc) * S, (oy + (y - 30) * sc) * S
        c = col.get(sev, (141, 141, 141))
        d.ellipse((cx - 14 * S, cy - 14 * S, cx + 14 * S, cy + 14 * S), fill=(32, 16, 8))
        d.ellipse((cx - 6 * S, cy - 6 * S, cx + 6 * S, cy + 6 * S), fill=c)
    m = 56 * S
    base = H * S - 28 * S
    d.text((m, base - 78 * S), "AI ATTACK MAP", font=font("GeistMono.ttf", 22 * S, b"Medium"), fill=(255, 138, 92))
    d.text((m, base - 18 * S), "AI Attack Map", font=font("Geist.ttf", 52 * S, b"SemiBold"), fill=(244, 244, 244), anchor="ls")
    d.text((W * S - m, base - 22 * S), "Stories we reported. Not live telemetry.", font=font("Geist.ttf", 22 * S, b"Regular"), fill=(150, 150, 150), anchor="rs")
    d.rectangle((0, H * S - 6 * S, W * S, H * S), fill=ACC)
    im.resize((W, H), Image.LANCZOS).save(P("og", "map.png"), "PNG", optimize=True)
    print("og/map.png written")

if __name__ == "__main__":
    import sys
    if len(sys.argv) > 1 and sys.argv[1] == "stories":
        stories(force="--force" in sys.argv); sys.exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "map":
        map_card(); sys.exit(0)
    card()
    os.makedirs(P("icons"), exist_ok=True)
    icon(192, 0.12, P("icons", "icon-192.png"))
    icon(512, 0.12, P("icons", "icon-512.png"))
    icon(512, 0.24, P("icons", "icon-maskable-512.png"))
    icon(180, 0.14, P("icons", "apple-touch-icon.png"))
    print("og/home.png and icons written")
