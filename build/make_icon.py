"""Erzeugt build/icon.png (1024) und build/icon.ico (16–256) für MultiTerm.

Motiv: dunkles Fenster mit drei Panes – links ein Prompt, rechts zwei Sitzungen
mit Statuspunkt (blau = arbeitet, gelb = fertig/braucht dich). Unter 48 px nur
noch der Prompt, damit es klein nicht matscht.
Aufruf: python build/make_icon.py
"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent
SS = 4  # Supersampling
BG_TOP, BG_BOT = (30, 35, 45), (14, 16, 20)
BORDER = (42, 48, 60)
PANE, PANE_BORDER = (20, 23, 28), (40, 45, 56)
ACCENT, AMBER, MUTED = (122, 162, 247), (224, 175, 104), (70, 77, 92)


def background(n):
    """Abgerundetes Quadrat mit vertikalem Verlauf, Kantenlänge n (bereits supersampled)."""
    m, r = int(n * 0.0625), int(n * 0.2)
    grad = Image.new("RGBA", (n, n))
    gd = ImageDraw.Draw(grad)
    for y in range(n):
        t = y / (n - 1)
        gd.line([(0, y), (n, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(BG_TOP, BG_BOT)) + (255,))
    mask = Image.new("L", (n, n), 0)
    ImageDraw.Draw(mask).rounded_rectangle([m, m, n - m, n - m], r, fill=255)
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    img.paste(grad, mask=mask)
    ImageDraw.Draw(img).rounded_rectangle([m, m, n - m, n - m], r, outline=BORDER, width=max(2, n // 170))
    return img


def prompt(d, x, y, s, w):
    """'>_' mit linker oberer Ecke (x, y) und Höhe s."""
    d.line([(x, y), (x + s * 0.5, y + s * 0.5), (x, y + s)], fill=ACCENT, width=w, joint="curve")
    for cx, cy in [(x, y), (x, y + s)]:
        d.ellipse([cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2], fill=ACCENT)
    d.rounded_rectangle([x + s * 0.75, y + s - w / 2, x + s * 1.35, y + s + w / 2], w / 2, fill=(201, 206, 216))


def full(n):
    img = background(n)
    d = ImageDraw.Draw(img)
    k = n / 1024
    rr, bw = 44 * k, max(2, int(5 * k))
    left = [170 * k, 200 * k, 560 * k, 824 * k]
    rt = [600 * k, 200 * k, 854 * k, 492 * k]
    rb = [600 * k, 532 * k, 854 * k, 824 * k]
    for box in (left, rt, rb):
        d.rounded_rectangle(box, rr, fill=PANE, outline=PANE_BORDER, width=bw)
    prompt(d, 240 * k, 300 * k, 150 * k, int(40 * k))
    for i, wl in enumerate((0.85, 0.55, 0.7)):
        y = 560 * k + i * 70 * k
        d.rounded_rectangle([240 * k, y, 240 * k + 250 * k * wl, y + 26 * k], 13 * k, fill=MUTED)
    for box, col, halo in ((rt, ACCENT, False), (rb, AMBER, True)):
        cx, cy, rad = box[0] + 70 * k, box[1] + 72 * k, 26 * k
        if halo:
            d.ellipse([cx - rad * 1.9, cy - rad * 1.9, cx + rad * 1.9, cy + rad * 1.9], fill=col[:3] + (60,))
        d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=col)
        d.rounded_rectangle([box[0] + 40 * k, box[1] + 150 * k, box[2] - 50 * k, box[1] + 176 * k], 13 * k, fill=MUTED)
        d.rounded_rectangle([box[0] + 40 * k, box[1] + 210 * k, box[2] - 110 * k, box[1] + 236 * k], 13 * k, fill=MUTED)
    return img


def small(n):
    img = background(n)
    d = ImageDraw.Draw(img)
    s = n * 0.42
    prompt(d, n * 0.27, (n - s) / 2, s, int(n * 0.11))
    return img


def render(size):
    n = size * SS
    img = full(n) if size >= 48 else small(n)
    return img.resize((size, size), Image.LANCZOS)


big = render(1024)
big.save(OUT / "icon.png")
sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
imgs = [render(s) for s in sizes]
imgs[-1].save(OUT / "icon.ico", format="ICO", sizes=[(s, s) for s in sizes], append_images=imgs[:-1])

big.save(OUT / "icon.icns")
print("icon.png, icon.ico, icon.icns geschrieben")
