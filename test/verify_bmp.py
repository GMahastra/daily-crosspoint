#!/usr/bin/env python3
"""Independent BMP checker written to mirror the CrossPoint firmware's Bitmap.cpp rules.

It does NOT reuse any of the Worker's encoder code. For each BMP it:
  * validates the header the way the firmware does (bpp in 1/2/4/8/24/32, BI_RGB, <=256 colours,
    size limits, rowBytes formula)
  * checks the firmware's "native palette" rule (palette luminances near 0/85/170/255)
  * enforces the 1 MB event-download cap
  * decodes the pixels and writes <name>-decoded.png (2x upscaled) so the real output can be viewed

usage: verify_bmp.py file.bmp [...]
"""
import struct
import sys
from pathlib import Path

from PIL import Image

MAX_W, MAX_H = 2048, 3072
DOWNLOAD_CAP = 1024 * 1024


def decode(path: Path):
    data = path.read_bytes()
    problems = []
    if data[:2] != b"BM":
        raise SystemExit(f"{path}: not a BMP")
    (bf_size,) = struct.unpack_from("<I", data, 2)
    (off_bits,) = struct.unpack_from("<I", data, 10)
    (bi_size,) = struct.unpack_from("<I", data, 14)
    width, raw_h = struct.unpack_from("<ii", data, 18)
    planes, bpp = struct.unpack_from("<HH", data, 26)
    (comp,) = struct.unpack_from("<I", data, 30)
    (colors_used,) = struct.unpack_from("<I", data, 46)
    top_down = raw_h < 0
    height = -raw_h if top_down else raw_h

    if bpp not in (1, 2, 4, 8, 24, 32):
        problems.append(f"unsupported bpp {bpp}")
    if comp != 0:
        problems.append(f"unsupported compression {comp}")
    if colors_used == 0 and bpp <= 8:
        colors_used = 1 << bpp
    if colors_used > 256:
        problems.append("palette too large")
    if width <= 0 or height <= 0:
        problems.append("bad dimensions")
    if width > MAX_W or height > MAX_H:
        problems.append("image too large")
    if bf_size != len(data):
        problems.append(f"bfSize {bf_size} != file length {len(data)}")
    if len(data) > DOWNLOAD_CAP:
        problems.append(f"{len(data)} bytes exceeds 1 MB event-download cap")

    row_bytes = (width * bpp + 31) // 32 * 4
    if off_bits + row_bytes * height > len(data):
        problems.append("pixel data truncated")

    pal = []
    if bpp <= 8:
        for i in range(colors_used):
            b, g, r, _ = struct.unpack_from("<BBBB", data, 14 + bi_size + i * 4)
            pal.append((77 * r + 150 * g + 29 * b) >> 8)

    native = bpp <= 2
    if not native and bpp <= 8:
        native = True
        for lum in pal:
            rec = (lum >> 6) * 85
            if lum > rec + 21 or lum + 21 < rec:
                native = False
                break

    img = Image.new("L", (width, height))
    px = img.load()
    for file_row in range(height):
        y = file_row if top_down else height - 1 - file_row
        base = off_bits + file_row * row_bytes
        for x in range(width):
            if bpp == 2:
                idx = (data[base + (x >> 2)] >> (6 - (x & 3) * 2)) & 3
                px[x, y] = pal[idx]
            elif bpp == 8:
                px[x, y] = pal[data[base + x]]
            elif bpp == 1:
                idx = (data[base + (x >> 3)] >> (7 - (x & 7))) & 1
                px[x, y] = pal[idx]
            else:
                raise SystemExit(f"{path}: decoder does not implement {bpp} bpp")
    return dict(width=width, height=height, bpp=bpp, top_down=top_down, native=native,
                size=len(data), palette=pal[:4] if bpp == 2 else sorted(set(pal))[:6], problems=problems), img


def main(paths):
    failed = False
    for p in map(Path, paths):
        info, img = decode(p)
        levels = sorted(set(img.getdata()))
        status = "OK " if not info["problems"] else "BAD"
        print(f"{status} {p.name:28} {info['width']}x{info['height']} {info['bpp']}bpp "
              f"{'top-down' if info['top_down'] else 'bottom-up'} native={info['native']} "
              f"{info['size']:>7} B levels={levels}")
        for prob in info["problems"]:
            print(f"     problem: {prob}")
            failed = True
        out = p.with_name(p.stem + "-decoded.png")
        img.resize((img.width * 2, img.height * 2), Image.NEAREST).save(out)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    main(sys.argv[1:])
