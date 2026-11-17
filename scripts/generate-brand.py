"""Generate the layered StarMem favicon; Python standard library only."""
import struct
import zlib
from pathlib import Path

size = 128
layers = [
    ([(2, 25), (9, 21), (18, 26), (27, 21), (34, 25), (18, 34)], (149, 184, 255, 255)),
    ([(2, 18), (9, 14), (18, 19), (27, 14), (34, 18), (18, 27)], (238, 241, 247, 255)),
    ([(18, 2), (34, 11), (18, 20), (2, 11)], (149, 184, 255, 255)),
]


def inside(x, y, points):
    hit = False
    j = len(points) - 1
    for i, (px, py) in enumerate(points):
        qx, qy = points[j]
        if (py > y) != (qy > y) and x < (qx - px) * (y - py) / (qy - py) + px:
            hit = not hit
        j = i
    return hit


raw = bytearray()
for y in range(size):
    raw.append(0)
    for x in range(size):
        color = (0, 0, 0, 0)
        for points, fill in layers:
            if inside((x + 0.5) * 36 / size, (y + 0.5) * 36 / size, points):
                color = fill
        raw.extend(color)


def chunk(name, content):
    return struct.pack(">I", len(content)) + name + content + struct.pack(">I", zlib.crc32(name + content))


png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
png += chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
Path(__file__).resolve().parents[1].joinpath("src/ui/brand.png").write_bytes(png)
