#!/usr/bin/env python3
"""frame_tools.py — sight-side utilities for the AE MCP creative pack.

Subcommands:
  sheet   <out.png> <frame1.png> [frame2.png ...]   Assemble a contact sheet grid
  metrics <frame.png> [frame2.png ...]              JSON metrics: histogram stats, palette, contrast
  diff    <before.png> <after.png> [out.png]        Perceptual diff + changed-pixel stats
  gif     <out.gif> <fps> <frame1.png> [...]        Animated GIF from frames

Requires: Pillow (pip install pillow --break-system-packages)
"""
import sys, json, math

from PIL import Image, ImageChops


def load(path, max_dim=1024):
    im = Image.open(path).convert("RGB")
    if max(im.size) > max_dim:
        r = max_dim / max(im.size)
        im = im.resize((int(im.width * r), int(im.height * r)))
    return im


def cmd_sheet(out, frames):
    imgs = [load(f, 640) for f in frames]
    n = len(imgs)
    cols = math.ceil(math.sqrt(n * 16 / 9))
    rows = math.ceil(n / cols)
    w = max(i.width for i in imgs)
    h = max(i.height for i in imgs)
    pad = 8
    sheet = Image.new("RGB", (cols * (w + pad) + pad, rows * (h + pad) + pad), (24, 24, 24))
    for k, im in enumerate(imgs):
        x = pad + (k % cols) * (w + pad)
        y = pad + (k // cols) * (h + pad)
        sheet.paste(im, (x, y))
    sheet.save(out)
    print(json.dumps({"status": "success", "sheet": out, "frames": n, "grid": [cols, rows]}))


def frame_metrics(im):
    small = im.resize((64, 64))
    px = list(small.getdata())
    n = len(px)
    lum = [0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in px]
    mean = sum(lum) / n
    var = sum((x - mean) ** 2 for x in lum) / n
    lo = sorted(lum)[int(n * 0.05)]
    hi = sorted(lum)[int(n * 0.95)]
    # dominant palette via coarse quantization
    buckets = {}
    for r, g, b in px:
        key = (r // 32, g // 32, b // 32)
        buckets[key] = buckets.get(key, 0) + 1
    top = sorted(buckets.items(), key=lambda kv: -kv[1])[:6]
    palette = [
        {"rgb": [k[0] * 32 + 16, k[1] * 32 + 16, k[2] * 32 + 16], "share": round(v / n, 3)}
        for k, v in top
    ]
    sat = [max(p) - min(p) for p in px]
    return {
        "meanLuminance": round(mean, 1),
        "contrastStdDev": round(math.sqrt(var), 1),
        "dynamicRange5to95": [round(lo, 1), round(hi, 1)],
        "meanSaturation": round(sum(sat) / n, 1),
        "clippedBlacks": round(sum(1 for x in lum if x < 8) / n, 3),
        "clippedWhites": round(sum(1 for x in lum if x > 247) / n, 3),
        "palette": palette,
        "verdictHints": {
            "muddy": math.sqrt(var) < 28,
            "flat": (hi - lo) < 100,
            "desaturated": sum(sat) / n < 30,
        },
    }


def cmd_metrics(frames):
    out = [{"file": f, **frame_metrics(load(f))} for f in frames]
    print(json.dumps({"status": "success", "frames": out}, indent=1))


def cmd_diff(before, after, out=None):
    a = load(before)
    b = load(after).resize(a.size)
    d = ImageChops.difference(a, b)
    px = list(d.convert("L").getdata())
    n = len(px)
    changed = sum(1 for x in px if x > 12)
    if out:
        d.point(lambda x: min(255, x * 4)).save(out)
    print(json.dumps({
        "status": "success",
        "changedShare": round(changed / n, 4),
        "meanDelta": round(sum(px) / n, 2),
        "maxDelta": max(px),
        "diffImage": out,
    }))


def cmd_gif(out, fps, frames):
    imgs = [load(f, 540) for f in frames]
    imgs[0].save(out, save_all=True, append_images=imgs[1:],
                 duration=int(1000 / float(fps)), loop=0)
    print(json.dumps({"status": "success", "gif": out, "frames": len(imgs), "fps": float(fps)}))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "sheet":
        cmd_sheet(sys.argv[2], sys.argv[3:])
    elif cmd == "metrics":
        cmd_metrics(sys.argv[2:])
    elif cmd == "diff":
        cmd_diff(sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else None)
    elif cmd == "gif":
        cmd_gif(sys.argv[2], sys.argv[3], sys.argv[4:])
    else:
        print(json.dumps({"status": "error", "message": "unknown subcommand"}))
        sys.exit(1)
