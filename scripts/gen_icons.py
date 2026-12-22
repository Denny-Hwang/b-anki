"""Draw the app icons the web manifest points at.

    python3 scripts/gen_icons.py

Standard library only. The picture is two overlapping flashcards on the app's
accent colour, described as rounded rectangles on a 512-unit canvas and
rasterized with supersampling, so the same shapes give every size.

The ``any`` icons have rounded, transparent corners. The ``maskable`` icon and
the Apple touch icon fill the whole square, because the home screen cuts its own
shape out of them; everything drawn stays inside the central safe zone (a
circle 80% of the width) that every mask keeps.
"""
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "web", "icons")

CANVAS = 512.0
ACCENT = (0x4F, 0x46, 0xE5)       # --accent in web/styles/app.css
BACK_CARD = (0xC7, 0xD2, 0xFE)
FRONT_CARD = (0xFF, 0xFF, 0xFF)
FAINT_LINE = (0xC7, 0xD2, 0xFE)

#: (x0, y0, x1, y1, corner radius, colour), painted in order.
CARDS = [
    (176, 131, 396, 291, 22, BACK_CARD),
    (116, 211, 336, 381, 22, FRONT_CARD),
    (144, 243, 264, 261, 9, ACCENT),
    (144, 287, 308, 301, 7, FAINT_LINE),
    (144, 327, 284, 341, 7, FAINT_LINE),
]

#: file name → (pixel size, corner radius of the background on the canvas).
ICONS = {
    "icon-192.png": (192, 112),
    "icon-512.png": (512, 112),
    "icon-maskable-512.png": (512, 0),
    "apple-touch-icon.png": (180, 0),
}

SAMPLES = 4  # per axis, on pixels an edge passes through


def _distance(x, y, shape):
    """Signed distance from a point to a rounded rectangle (negative inside)."""
    x0, y0, x1, y1, radius = shape[:5]
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    qx = abs(x - cx) - ((x1 - x0) / 2 - radius)
    qy = abs(y - cy) - ((y1 - y0) / 2 - radius)
    outside = (max(qx, 0.0) ** 2 + max(qy, 0.0) ** 2) ** 0.5
    return outside + min(max(qx, qy), 0.0) - radius


def _colour_at(x, y, shapes):
    """The topmost shape's colour at a canvas point, as RGBA."""
    for shape in reversed(shapes):
        if _distance(x, y, shape) <= 0:
            return shape[5] + (255,)
    return (0, 0, 0, 0)


def render(size, background_radius):
    """RGBA rows of the icon at ``size`` pixels square."""
    shapes = [(0, 0, CANVAS, CANVAS, background_radius, ACCENT)] + CARDS
    unit = CANVAS / size
    rows = []
    for py in range(size):
        row = bytearray()
        for px in range(size):
            cx, cy = (px + 0.5) * unit, (py + 0.5) * unit
            # Away from every edge the pixel is one flat colour.
            if all(abs(_distance(cx, cy, s)) > unit for s in shapes):
                row += bytes(_colour_at(cx, cy, shapes))
                continue
            total = [0, 0, 0, 0]
            for sy in range(SAMPLES):
                for sx in range(SAMPLES):
                    r, g, b, a = _colour_at(
                        (px + (sx + 0.5) / SAMPLES) * unit,
                        (py + (sy + 0.5) / SAMPLES) * unit,
                        shapes,
                    )
                    total[0] += r * a
                    total[1] += g * a
                    total[2] += b * a
                    total[3] += a
            if total[3]:
                row += bytes((
                    round(total[0] / total[3]),
                    round(total[1] / total[3]),
                    round(total[2] / total[3]),
                    round(total[3] / (SAMPLES * SAMPLES)),
                ))
            else:
                row += bytes(4)
        rows.append(bytes(row))
    return rows


def _chunk(kind, data):
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)


def png_bytes(rows, size):
    """Encode RGBA rows as a PNG, the same bytes on every run."""
    raw = b"".join(b"\x00" + row for row in rows)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
        + _chunk(b"IDAT", zlib.compress(raw, 9))
        + _chunk(b"IEND", b"")
    )


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for name, (size, radius) in ICONS.items():
        data = png_bytes(render(size, radius), size)
        with open(os.path.join(OUT_DIR, name), "wb") as f:
            f.write(data)
        print(f"wrote web/icons/{name} ({size}x{size}, {len(data)} bytes)")


if __name__ == "__main__":
    main()
