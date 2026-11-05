"""Generate the original StarMem raster mark; Python standard library only."""
import math
import struct
import zlib
from pathlib import Path

size = 128
points = []
for i in range(8):
    angle = math.pi / 4 * i - math.pi / 2
    radius = 43 if i % 2 == 0 else 13
    points.append((60 + math.cos(angle) * radius, 66 + math.sin(angle) * radius))


def inside(x, y):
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
        color = (8, 123, 104, 255)
        if inside(x, y):
            color = (255, 255, 255, 255)
        if (x - 99) ** 2 + (y - 26) ** 2 < 9 ** 2:
            color = (255, 181, 148, 255)
        raw.extend(color)


def chunk(name, content):
    return struct.pack(">I", len(content)) + name + content + struct.pack(">I", zlib.crc32(name + content))


png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
png += chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
Path(__file__).resolve().parents[1].joinpath("src/ui/brand.png").write_bytes(png)
