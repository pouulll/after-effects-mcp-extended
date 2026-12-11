// Small dependency-free PNG toolkit for motion previews: decode the PNGs After Effects
// writes (8/16-bit greyscale, RGB, RGBA; non-interlaced), draw on an RGBA canvas, and
// encode the result. Enough for contact sheets and line graphs, nothing more.
import * as zlib from "zlib";

export interface Image {
  width: number;
  height: number;
  data: Uint8Array; // RGBA, 8 bits per channel
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function decodePng(buf: Buffer): Image {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG");
  let pos = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat: Buffer[] = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      bitDepth = body[8]; colorType = body[9]; interlace = body[12];
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + len;
  }
  if (!width || !height) throw new Error("PNG has no IHDR");
  if (interlace !== 0) throw new Error("interlaced PNG not supported");
  if (bitDepth !== 8 && bitDepth !== 16) throw new Error(`PNG bit depth ${bitDepth} not supported`);
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[colorType];
  if (!channels) throw new Error(`PNG color type ${colorType} not supported`);
  const bpp = channels * (bitDepth / 8);
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length < (stride + 1) * height) throw new Error("PNG data truncated");

  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const out = new Uint8Array(width * height * 4);
  let rp = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rp++];
    for (let x = 0; x < stride; x++) {
      const v = raw[rp++];
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let r: number;
      switch (filter) {
        case 0: r = v; break;
        case 1: r = v + a; break;
        case 2: r = v + b; break;
        case 3: r = v + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`bad PNG filter ${filter}`);
      }
      cur[x] = r & 255;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const sample = (ch: number) => cur[x * bpp + ch * (bitDepth / 8)]; // high byte for 16-bit
      if (channels === 1) { const g = sample(0); out[o] = out[o + 1] = out[o + 2] = g; out[o + 3] = 255; }
      else if (channels === 2) { const g = sample(0); out[o] = out[o + 1] = out[o + 2] = g; out[o + 3] = sample(1); }
      else if (channels === 3) { out[o] = sample(0); out[o + 1] = sample(1); out[o + 2] = sample(2); out[o + 3] = 255; }
      else { out[o] = sample(0); out[o + 1] = sample(1); out[o + 2] = sample(2); out[o + 3] = sample(3); }
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, "ascii"), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}

/** Encode as an 8-bit RGB PNG (previews are opaque). */
export function encodePng(img: Image): Buffer {
  const { width, height, data } = img;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let p = 0;
  for (let y = 0; y < height; y++) {
    raw[p++] = 0;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      raw[p++] = data[o]; raw[p++] = data[o + 1]; raw[p++] = data[o + 2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}

export type RGB = [number, number, number];

export function canvas(width: number, height: number, bg: RGB): Image {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) { data[i * 4] = bg[0]; data[i * 4 + 1] = bg[1]; data[i * 4 + 2] = bg[2]; data[i * 4 + 3] = 255; }
  return { width, height, data };
}

export function fillRect(img: Image, x0: number, y0: number, w: number, h: number, c: RGB): void {
  const x1 = Math.min(img.width, Math.round(x0 + w)), y1 = Math.min(img.height, Math.round(y0 + h));
  for (let y = Math.max(0, Math.round(y0)); y < y1; y++) {
    for (let x = Math.max(0, Math.round(x0)); x < x1; x++) {
      const o = (y * img.width + x) * 4;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2];
    }
  }
}

/** Box-filtered downscale of src onto dst at (dx, dy) with size (dw, dh), composited over a checkerboard. */
export function drawScaled(dst: Image, src: Image, dx: number, dy: number, dw: number, dh: number): void {
  const sx = src.width / dw, sy = src.height / dh;
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      const stepY = Math.max(1, Math.floor((y1 - y0) / 4)), stepX = Math.max(1, Math.floor((x1 - x0) / 4));
      for (let yy = y0; yy < y1; yy += stepY) {
        for (let xx = x0; xx < x1; xx += stepX) {
          const o = (yy * src.width + xx) * 4;
          const al = src.data[o + 3] / 255;
          r += src.data[o] * al; g += src.data[o + 1] * al; b += src.data[o + 2] * al; a += al; n++;
        }
      }
      const alpha = a / n;
      const check = ((Math.floor(x / 8) + Math.floor(y / 8)) & 1) ? 58 : 44;
      const px = dx + x, py = dy + y;
      if (px < 0 || py < 0 || px >= dst.width || py >= dst.height) continue;
      const o = (py * dst.width + px) * 4;
      // premultiplied average, then over the checkerboard
      dst.data[o] = Math.round((a ? r / n : 0) + check * (1 - alpha));
      dst.data[o + 1] = Math.round((a ? g / n : 0) + check * (1 - alpha));
      dst.data[o + 2] = Math.round((a ? b / n : 0) + check * (1 - alpha));
    }
  }
}

export function line(img: Image, x0: number, y0: number, x1: number, y1: number, c: RGB, thick = 1): void {
  const dx = x1 - x0, dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  const h = Math.floor(thick / 2);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + dx * i / steps), y = Math.round(y0 + dy * i / steps);
    fillRect(img, x - h, y - h, thick, thick, c);
  }
}

// 3x5 pixel digits for frame numbers and labels on previews
const DIGITS: Record<string, string> = {
  "0": "111101101101111", "1": "010110010010111", "2": "111001111100111", "3": "111001111001111",
  "4": "101101111001001", "5": "111100111001111", "6": "111100111101111", "7": "111001001001001",
  "8": "111101111101111", "9": "111101111001111", ".": "000000000000010", "s": "000011010001110",
  "f": "011010111010010", "-": "000000111000000", " ": "000000000000000"
};

export function text(img: Image, s: string, x: number, y: number, c: RGB, scale = 2): number {
  let cx = x;
  for (const ch of s) {
    const g = DIGITS[ch] ?? DIGITS[" "];
    for (let r = 0; r < 5; r++) for (let q = 0; q < 3; q++) if (g[r * 3 + q] === "1") fillRect(img, cx + q * scale, y + r * scale, scale, scale, c);
    cx += 4 * scale;
  }
  return cx;
}
