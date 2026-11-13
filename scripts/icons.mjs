import { PNG } from "pngjs";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const iconDir = resolve(projectRoot, "public/icons");
const SS = 4;
const SIZES = [16, 32, 48, 128];

function rgba(hex, alpha = 255) {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

function inRoundedRect(x, y, w, h, r) {
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const cx = Math.min(Math.max(x, r), w - r);
  const cy = Math.min(Math.max(y, r), h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2;
}

function inCircle(x, y, cx, cy, r) {
  return (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2;
}

function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSquared));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function drawAt(x, y) {
  const W = 128;
  if (!inRoundedRect(x, y, W, W, 28)) return [0, 0, 0, 0];

  let color = rgba("#0b1424");

  // Soft diagonal highlight in the upper-left corner.
  if (x + y < 82) color = rgba("#10233e");

  const cx = 54;
  const cy = 54;
  const ringOuter = 31;
  const ringInner = 23;

  if (distanceToSegment(x, y, 76, 76, 101, 101) <= 6.4) {
    color = rgba("#5eead4");
  }

  const dist = Math.hypot(x - cx, y - cy);
  if (dist <= ringOuter && dist >= ringInner) {
    color = rgba("#5eead4");
  }

  if (dist < ringInner - 1) {
    color = rgba("#0f1d31");
    if ([43, 52, 61].some((lineY) => y >= lineY && y < lineY + 3 && x >= 41 && x <= 65)) {
      color = rgba("#dbeafe");
    }
    if (y >= 43 && y < 46 && x >= 41 && x <= 57) color = rgba("#bae6fd");
  }

  return color;
}

function render(size) {
  const big = size * SS;
  const png = new PNG({ width: size, height: size });
  const bigPixels = new Uint8Array(big * big * 4);

  // Draw the 128-unit artwork scaled to the supersampled canvas.
  for (let y = 0; y < big; y += 1) {
    for (let x = 0; x < big; x += 1) {
      const [r, g, b, a] = drawAt((x / big) * 128, (y / big) * 128);
      const index = (y * big + x) * 4;
      bigPixels[index] = r;
      bigPixels[index + 1] = g;
      bigPixels[index + 2] = b;
      bigPixels[index + 3] = a;
    }
  }

  // Box-filter down to the requested icon size.
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const index = ((y * SS + sy) * big + (x * SS + sx)) * 4;
          r += bigPixels[index];
          g += bigPixels[index + 1];
          b += bigPixels[index + 2];
          a += bigPixels[index + 3];
        }
      }
      const count = SS * SS;
      const index = (y * size + x) * 4;
      png.data[index] = Math.round(r / count);
      png.data[index + 1] = Math.round(g / count);
      png.data[index + 2] = Math.round(b / count);
      png.data[index + 3] = Math.round(a / count);
    }
  }

  return PNG.sync.write(png);
}

await mkdir(iconDir, { recursive: true });
for (const size of SIZES) {
  await writeFile(resolve(iconDir, `icon${size}.png`), render(size));
}
console.log(`Wrote ${SIZES.map((size) => `icon${size}.png`).join(", ")}`);
