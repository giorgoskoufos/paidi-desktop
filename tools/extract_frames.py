"""Extract the cat animation frames from assets/spritesheet.png.

Writes one horizontal strip per animation to assets/frames/<name>.png (to look
at) and app/sprites.js, which embeds the strips as data URLs with the cell size
and frame count. Data URLs keep the canvas untainted, so the app can read the
pixels for click-through hit testing.

- Removes the dark navy background (flood fill from the frame border, so dark
  outline pixels inside the cat are kept) and un-mixes the anti-aliased edge
  pixels so there is no blue fringe on a light or dark desktop.
- Registers every frame against the previous one (best mask overlap with the
  feet on the same baseline) so the cat does not jitter while animating.

Run: python3 tools/extract_frames.py
"""
import base64
import io
import json
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "spritesheet.png"
OUT = ROOT / "assets" / "frames"
JS_OUT = ROOT / "app" / "sprites.js"

BG = np.array([15, 23, 35])
FG_THRESHOLD = 30   # summed RGB distance from the background
EDGE_LO, EDGE_HI = 14, 70  # soft alpha ramp for edge pixels

# y-range of each animation row on the sheet (labels excluded below)
ROWS = {
    "idle": (60, 196),
    "walk": (268, 376),
    "run": (444, 548),
    "sit": (605, 731),
    "sleep": (747, 886),
    "jump": (915, 1074),
    "play": (1130, 1254),
    "stretch": (1318, 1463),
}
# label text that overlaps a row's y-range: (rows from top, x up to)
LABEL_MASK = {"sleep": (38, 320), "jump": (35, 320)}


def segments(cols):
    segs, start = [], None
    for x, c in enumerate(cols):
        if c and start is None:
            start = x
        if not c and start is not None:
            segs.append([start, x])
            start = None
    if start is not None:
        segs.append([start, len(cols)])
    # tiny segments (the ball in "play") belong to the frame on their left
    merged = []
    for s in segs:
        if merged and s[1] - s[0] < 40:
            merged[-1][1] = s[1]
        else:
            merged.append(s)
    return merged


def cutout(rgb, dist):
    """RGBA cut-out of one frame: background flood-filled from the border."""
    h, w = dist.shape
    bg = np.zeros((h, w), bool)
    q = deque()
    for x in range(w):
        q.extend([(0, x), (h - 1, x)])
    for y in range(h):
        q.extend([(y, 0), (y, w - 1)])
    while q:
        y, x = q.popleft()
        if bg[y, x] or dist[y, x] >= 45:
            continue
        bg[y, x] = True
        if y > 0: q.append((y - 1, x))
        if y < h - 1: q.append((y + 1, x))
        if x > 0: q.append((y, x - 1))
        if x < w - 1: q.append((y, x + 1))

    alpha = np.where(bg, 0.0, 1.0)
    # soft edge: background-ish pixels touching the cat, and the cat's rim
    near = np.zeros_like(bg)
    fg = ~bg
    near[1:] |= fg[:-1]; near[:-1] |= fg[1:]
    near[:, 1:] |= fg[:, :-1]; near[:, :-1] |= fg[:, 1:]
    edge = near & (dist < 90)
    ramp = np.clip((dist - EDGE_LO) / (EDGE_HI - EDGE_LO), 0, 1)
    alpha = np.where(edge, np.maximum(ramp, np.where(bg, 0, ramp)), alpha)
    alpha[bg & ~edge] = 0

    a = alpha[..., None]
    safe = np.where(a > 0.01, a, 1)
    color = np.clip((rgb - (1 - a) * BG) / safe, 0, 255)
    out = np.dstack([color, alpha * 255]).round().astype(np.uint8)
    return out


def iou_offset(prev, cur, search=40):
    """x offset for `cur` (bottom-aligned) that best overlaps `prev`."""
    ph, pw = prev.shape
    ch, cw = cur.shape
    H = max(ph, ch)
    W = pw + 2 * search + cw
    best, best_dx = -1, 0
    P = np.zeros((H, W), bool)
    P[H - ph:, search + cw // 2: search + cw // 2 + pw] = prev
    for dx in range(-search, search + 1):
        C = np.zeros((H, W), bool)
        x0 = search + cw // 2 + (pw - cw) // 2 + dx
        if x0 < 0 or x0 + cw > W:
            continue
        C[H - ch:, x0:x0 + cw] = cur
        score = (P & C).sum() / max((P | C).sum(), 1)
        if score > best:
            best, best_dx = score, dx
    return best_dx


def main():
    rgb = np.asarray(Image.open(SRC).convert("RGB")).astype(float)
    dist = np.abs(rgb - BG).sum(2)
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}

    for name, (y0, y1) in ROWS.items():
        band = dist[y0:y1] > FG_THRESHOLD
        if name in LABEL_MASK:
            ly, lx = LABEL_MASK[name]
            band[:ly, :lx] = False
        frames = []
        for x0, x1 in segments(band.any(0)):
            sub = band[:, x0:x1]
            ys = np.where(sub.any(1))[0]
            fy0, fy1 = y0 + ys[0], y0 + ys[-1] + 1
            pad = 3
            cy0, cy1, cx0, cx1 = fy0 - pad, fy1 + pad, x0 - pad, x1 + pad
            rgba = cutout(rgb[cy0:cy1, cx0:cx1], dist[cy0:cy1, cx0:cx1].copy())
            if name in LABEL_MASK:  # drop any label pixels that sneaked in
                ly, lx = LABEL_MASK[name]
                for yy in range(cy0, min(cy1, y0 + ly)):
                    if cx0 < lx:
                        rgba[yy - cy0, : max(0, lx - cx0), 3] = 0
            # tight crop on alpha
            m = rgba[..., 3] > 8
            ys, xs = np.where(m)
            rgba = rgba[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1]
            frames.append(rgba)

        # registration: x position of each frame's centre on a shared canvas
        centers = [0]
        for i in range(1, len(frames)):
            dx = iou_offset(frames[i - 1][..., 3] > 128, frames[i][..., 3] > 128)
            centers.append(centers[-1] + dx)
        # canvas: every frame placed with its centre at cx + offset, feet on the bottom
        half = max(abs(c) + f.shape[1] / 2 for c, f in zip(centers, frames))
        cw = int(np.ceil(half * 2)) + 4
        ch = max(f.shape[0] for f in frames) + 2
        strip = Image.new("RGBA", (cw * len(frames), ch), (0, 0, 0, 0))
        for i, (c, f) in enumerate(zip(centers, frames)):
            x = int(round(cw / 2 + c - f.shape[1] / 2))
            strip.alpha_composite(Image.fromarray(f, "RGBA"), (i * cw + x, ch - f.shape[0]))
        strip.save(OUT / f"{name}.png")
        buf = io.BytesIO()
        strip.save(buf, "PNG", optimize=True)
        manifest[name] = {"frames": len(frames), "w": cw, "h": ch,
                          "src": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()}
        print(f"{name:8s} {len(frames)} frames, cell {cw}x{ch}, offsets {centers}")

    JS_OUT.write_text("// Generated by tools/extract_frames.py - do not edit.\n"
                      "window.SPRITES = " + json.dumps(manifest, indent=1) + ";\n")


if __name__ == "__main__":
    main()
