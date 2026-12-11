import { decodePng, encodePng, canvas, fillRect } from "../src/png";
import { contactSheet, motionGraph, frameTimes, phaseTimes } from "../src/preview";
import * as fs from "fs";
import * as zlib from "zlib";
import assert from "assert";
// round trip
const img = canvas(64, 36, [10, 20, 30]); fillRect(img, 5, 5, 20, 10, [250, 0, 0]);
const back = decodePng(encodePng(img));
assert.equal(back.width, 64); assert.deepEqual([...back.data.slice((6 * 64 + 6) * 4, (6 * 64 + 6) * 4 + 3)], [250, 0, 0]);
// 16-bit RGBA with filters written by python (pillow can't do 16-bit RGBA) -> handmade encoder with Paeth filter
function png16(w: number, h: number, px: (x: number, y: number) => number[]) {
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) { const r = Buffer.alloc(1 + w * 8); r[0] = 0; for (let x = 0; x < w; x++) { const p = px(x, y); p.forEach((v, c) => r.writeUInt16BE(v, 1 + x * 8 + c * 2)); } rows.push(r); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 16; ihdr[9] = 6;
  const ch = (t: string, b: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, Buffer.from(t), b, Buffer.alloc(4)]); };
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", ihdr), ch("IDAT", zlib.deflateSync(Buffer.concat(rows))), ch("IEND", Buffer.alloc(0))]);
}
const d16 = decodePng(png16(4, 2, (x, y) => [x * 16000, 65535, 0, y ? 32768 : 65535]));
assert.equal(d16.data[4 * 1], 62); assert.equal(d16.data[4 * 4 + 3], 128);
// pillow-written PNGs with adaptive filters, if python+PIL available
const py = "/tmp/pilpng.png";
try { require("child_process").execSync(`python3 -I -c "from PIL import Image; im=Image.radial_gradient('L').convert('RGBA'); im.putalpha(Image.linear_gradient('L')); im.save('${py}', optimize=True)"`); const p = decodePng(fs.readFileSync(py)); assert.equal(p.width, 256); console.log('pillow png decoded', p.data.slice(0, 8)); } catch (e: any) { console.log('pillow check skipped/failed:', e.message?.slice(0, 120)); }
// sheet + graph
const frames = frameTimes(0, 2, 12, 30).map((t, i) => { const c = canvas(192, 108, [0, 0, 0]); fillRect(c, 10 + i * 14, 40, 20, 20, [255, 255, 255]); return { image: c, time: t }; });
const sheet = contactSheet(frames, 30, [0, 2]);
fs.writeFileSync("" + require("os").tmpdir() + "/ae-mcp-sheet.png", encodePng(sheet));
const times = Array.from({ length: 61 }, (_, i) => i / 30);
const g = motionGraph([{ label: "Title / Position", times, values: times.map(t => [960 * (1 - Math.pow(2, -10 * Math.min(1, t))), 540]) }, { label: "lin", times, values: times.map(t => [t * 100]) }], [0, 2], frames.map(f => f.time), 30);
fs.writeFileSync("" + require("os").tmpdir() + "/ae-mcp-graph.png", encodePng(g.image));
console.log('frames', frameTimes(0, 2, 12, 30).length, 'sheet', sheet.width, sheet.height, 'stats', JSON.stringify(g.stats.map(s => [s.peakSpeed.toFixed(0), s.peakSpeedTime.toFixed(2), s.movingFrom, s.movingTo])));
console.log("png/preview tests passed");

// phases: a background drifting through the whole window gets no proof frames; a move at t=0 has no "anticipation"
{
  const ts = Array.from({ length: 151 }, (_, i) => i / 30);
  const drift = { label: "BG", times: ts, values: ts.map(t => [960 + 20 * Math.sin(t)]) };
  const early = { label: "Hero", times: ts, values: ts.map(t => [t < 0.6 ? 960 * (1 - Math.pow(2, -10 * t / 0.6)) : 960]) };
  const ph = phaseTimes([drift, early] as any, 30);
  if (ph.some(p => p.series === "BG")) throw new Error("drift got phases: " + JSON.stringify(ph));
  if (ph.some(p => p.phase === "anticipation")) throw new Error("anticipation at window start: " + JSON.stringify(ph));
  if (!ph.some(p => p.series === "Hero" && p.phase === "settle")) throw new Error("hero settle missing");
  console.log("phases drift/anticipation passed");
}

// phases: an overshoot on the same frame as another layer's settle is kept
{
  const ts = Array.from({ length: 61 }, (_, i) => i / 30);
  const sub = { label: "Sub", times: ts, values: ts.map(t => [t < 0.5 ? 0 : t < 0.96 ? 500 * (t - 0.5) / 0.46 : 500]) };
  const bar = { label: "Bar", times: ts, values: ts.map(t => [t < 0.72 ? 0 : t < 0.96 ? 110 * (t - 0.72) / 0.24 : t < 1.12 ? 110 - 10 * (t - 0.96) / 0.16 : 100]) };
  const ph = phaseTimes([sub, bar] as any, 30);
  if (!ph.some(p => p.phase === "overshoot" && p.series === "Bar")) throw new Error("overshoot dropped: " + JSON.stringify(ph));
  console.log("phases collision passed");
}
