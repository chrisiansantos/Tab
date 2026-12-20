import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // no filter
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function lerp(a, b, t) {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function sampleIconPixel(u, v) {
  // Normalized coordinates in [0, 1]
  // Outer rounded squircle container
  const outerDist = sdRoundedBox(u, v, 0.5, 0.5, 0.45, 0.45, 0.22);
  if (outerDist > 0) {
    return [0, 0, 0, 0];
  }

  // Deep obsidian background with subtle indigo/cyan diagonal sheen
  const diag = (u * 0.55 + v * 0.45);
  let r = lerp(15, 22, diag);
  let g = lerp(20, 30, diag);
  let b = lerp(34, 52, diag);
  let a = 255;

  // Subtle rim highlight
  if (outerDist > -0.045) {
    const rimT = Math.min(1, (outerDist + 0.045) / 0.045);
    const rimR = lerp(99, 56, u);
    const rimG = lerp(102, 189, u);
    const rimB = lerp(241, 248, u);
    r = lerp(r, rimR, 0.35 * rimT);
    g = lerp(g, rimG, 0.35 * rimT);
    b = lerp(b, rimB, 0.35 * rimT);
  }

  // Tab emblem shape: union of top-left tab ear + main rounded card
  const tabEar = sdRoundedBox(u, v, 0.375, 0.36, 0.165, 0.095, 0.05);
  const mainBody = sdRoundedBox(u, v, 0.5, 0.545, 0.29, 0.205, 0.075);
  const emblemDist = Math.min(tabEar, mainBody);

  if (emblemDist <= 0) {
    // Vibrant indigo -> electric sky blue gradient
    const gt = Math.max(0, Math.min(1, (u - 0.18) / 0.64 * 0.7 + (v - 0.24) / 0.52 * 0.3));
    let er = lerp(96, 56, gt);
    let eg = lerp(165, 189, gt);
    let eb = lerp(250, 248, gt);

    // Subtle mid violet blend for depth
    const midBell = Math.sin(gt * Math.PI);
    er = lerp(er, 129, midBell * 0.35);
    eg = lerp(eg, 140, midBell * 0.35);
    eb = lerp(eb, 248, midBell * 0.35);

    // Two sleek cutout lines inside the tab card
    const line1 = sdRoundedBox(u, v, 0.5, 0.50, 0.165, 0.032, 0.03);
    const line2 = sdRoundedBox(u, v, 0.44, 0.615, 0.105, 0.032, 0.03);
    if (line1 <= 0) {
      er = lerp(er, 11, 0.86);
      eg = lerp(eg, 14, 0.86);
      eb = lerp(eb, 22, 0.86);
    } else if (line2 <= 0) {
      er = lerp(er, 11, 0.68);
      eg = lerp(eg, 14, 0.68);
      eb = lerp(eb, 22, 0.68);
    }

    r = er;
    g = eg;
    b = eb;
  }

  return [r, g, b, a];
}

function renderIcon(size) {
  const samples = 4; // 4x4 supersampling for smooth anti-aliasing
  const rgba = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;

      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const u = (x + (sx + 0.5) / samples) / size;
          const v = (y + (sy + 0.5) / samples) / size;
          const [r, g, b, a] = sampleIconPixel(u, v);
          sr += r * (a / 255);
          sg += g * (a / 255);
          sb += b * (a / 255);
          sa += a;
        }
      }

      const count = samples * samples;
      const avgA = sa / count;
      const offset = (y * size + x) * 4;
      if (avgA > 0) {
        const norm = avgA / 255;
        rgba[offset] = Math.round(Math.min(255, sr / count / norm));
        rgba[offset + 1] = Math.round(Math.min(255, sg / count / norm));
        rgba[offset + 2] = Math.round(Math.min(255, sb / count / norm));
        rgba[offset + 3] = Math.round(Math.min(255, avgA));
      }
    }
  }

  return encodePng(size, size, rgba);
}

export function generateIcons(outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  const sizes = [16, 32, 48, 128];
  for (const size of sizes) {
    const png = renderIcon(size);
    fs.writeFileSync(path.join(outputDir, `icon${size}.png`), png);
  }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}`) {
  generateIcons(path.resolve('dist/icons'));
}
