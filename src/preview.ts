// Motion preview images: a contact sheet of frames and a value/speed graph of properties.
// Pure functions (no After Effects access) so they can be tested on their own.
import { canvas, drawScaled, fillRect, line, text, type Image, type RGB } from "./png.js";

export interface SheetFrame {
  image: Image;
  time: number;
}

const BG: RGB = [24, 24, 27];
const LABEL: RGB = [235, 235, 235];
const ACCENT: RGB = [255, 153, 51];

/** Grid of frames, each labelled with its frame number and a bar showing where it sits in the window. */
export function contactSheet(frames: SheetFrame[], fps: number, window: [number, number], opts: { cols?: number; width?: number } = {}): Image {
  const n = frames.length;
  const cols = Math.max(1, Math.min(opts.cols ?? (n <= 4 ? n : n <= 9 ? 3 : 4), n));
  const rows = Math.ceil(n / cols);
  const gap = 6;
  const width = opts.width ?? 1280;
  const tileW = Math.floor((width - gap * (cols + 1)) / cols);
  const aspect = frames[0].image.height / frames[0].image.width;
  const tileH = Math.round(tileW * aspect);
  const barH = 4, labelH = 16;
  const cellH = tileH + barH + labelH;
  const img = canvas(width, gap + rows * (cellH + gap), BG);
  const span = Math.max(1e-6, window[1] - window[0]);
  frames.forEach((f, i) => {
    const x = gap + (i % cols) * (tileW + gap);
    const y = gap + Math.floor(i / cols) * (cellH + gap);
    drawScaled(img, f.image, x, y, tileW, tileH);
    fillRect(img, x, y + tileH, tileW, barH, [60, 60, 66]);
    fillRect(img, x, y + tileH, Math.max(2, Math.round(tileW * (f.time - window[0]) / span)), barH, ACCENT);
    const fr = Math.round(f.time * fps);
    text(img, `f${fr}  ${f.time.toFixed(2)}s`, x + 2, y + tileH + barH + 3, LABEL, 2);
  });
  return img;
}

/** Pairs of frames, the reference above the comp, so timing and framing can be compared moment by moment. */
export function compareSheet(reference: SheetFrame[], own: SheetFrame[], fps: number, opts: { width?: number } = {}): Image {
  const n = Math.min(reference.length, own.length);
  const cols = Math.min(n, n <= 4 ? 2 : 3), rows = Math.ceil(n / cols), gap = 6, labelH = 16;
  const width = opts.width ?? 1280;
  const tileW = Math.floor((width - gap * (cols + 1)) / cols);
  const tall = (f: SheetFrame) => Math.round(tileW * f.image.height / f.image.width);
  const refH = tall(reference[0]), ownH = tall(own[0]);
  const cellH = refH + ownH + 2 * labelH;
  const img = canvas(width, gap + rows * (cellH + gap), BG);
  for (let i = 0; i < n; i++) {
    const x = gap + (i % cols) * (tileW + gap), y = gap + Math.floor(i / cols) * (cellH + gap);
    text(img, `f${Math.round(reference[i].time * fps)}  ${reference[i].time.toFixed(2)}s`, x + 2, y + 3, LABEL, 2);
    drawScaled(img, reference[i].image, x, y + labelH, tileW, refH);
    text(img, `${own[i].time.toFixed(2)}s`, x + 2, y + labelH + refH + 3, ACCENT, 2);
    drawScaled(img, own[i].image, x, y + 2 * labelH + refH, tileW, ownH);
  }
  return img;
}

export interface Series {
  label: string;
  times: number[];
  values: number[][]; // one array of dimensions per time
}

export interface SeriesStats {
  label: string;
  min: number[];
  max: number[];
  peakSpeed: number;
  peakSpeedTime: number;
  movingFrom: number | null;
  movingTo: number | null;
}

const DIM_COLORS: RGB[] = [[120, 190, 255], [140, 230, 160], [230, 140, 220], [200, 200, 200]];

/** One panel per series: each dimension normalised (thin, blue/green/pink), speed (thick, orange). Ticks mark the sheet's frames. */
export function motionGraph(series: Series[], window: [number, number], ticks: number[], fps: number, width = 1280): { image: Image; stats: SeriesStats[] } {
  const panelH = 120, gap = 8, left = 8, right = 8;
  const img = canvas(width, gap + series.length * (panelH + gap), BG);
  const span = Math.max(1e-6, window[1] - window[0]);
  const plotW = width - left - right;
  const xAt = (t: number) => left + plotW * (t - window[0]) / span;
  const stats: SeriesStats[] = [];
  series.forEach((s, si) => {
    const top = gap + si * (panelH + gap);
    fillRect(img, left, top, plotW, panelH, [34, 34, 38]);
    for (const t of ticks) line(img, xAt(t), top, xAt(t), top + panelH - 1, [58, 58, 64]);
    const dims = s.values[0]?.length ?? 0;
    const min: number[] = [], max: number[] = [];
    for (let d = 0; d < dims; d++) {
      min.push(Math.min(...s.values.map(v => v[d])));
      max.push(Math.max(...s.values.map(v => v[d])));
    }
    const pad = 6;
    const yAt = (u: number) => top + pad + (panelH - 2 * pad) * (1 - u);
    for (let d = 0; d < dims; d++) {
      const range = max[d] - min[d];
      if (range < 1e-9) continue; // flat dimension: nothing to draw
      for (let i = 1; i < s.times.length; i++) {
        line(img, xAt(s.times[i - 1]), yAt((s.values[i - 1][d] - min[d]) / range), xAt(s.times[i]), yAt((s.values[i][d] - min[d]) / range), DIM_COLORS[d % DIM_COLORS.length]);
      }
    }
    const speeds: number[] = [];
    for (let i = 1; i < s.times.length; i++) {
      const dt = s.times[i] - s.times[i - 1] || 1 / fps;
      let d2 = 0;
      for (let d = 0; d < dims; d++) d2 += (s.values[i][d] - s.values[i - 1][d]) ** 2;
      speeds.push(Math.sqrt(d2) / dt);
    }
    const peak = Math.max(0, ...speeds);
    const peakIdx = speeds.indexOf(peak);
    if (peak > 0) {
      for (let i = 1; i < speeds.length; i++) {
        line(img, xAt(s.times[i]), yAt(speeds[i - 1] / peak), xAt(s.times[i + 1]), yAt(speeds[i] / peak), ACCENT, 2);
      }
    }
    const moving = speeds.map((v, i) => (v > peak * 0.02 ? i : -1)).filter(i => i >= 0);
    text(img, `${si + 1}`, left + 4, top + 4, LABEL, 2);
    stats.push({
      label: s.label, min, max, peakSpeed: peak, peakSpeedTime: peakIdx >= 0 ? s.times[peakIdx + 1] : window[0],
      movingFrom: moving.length ? s.times[moving[0]] : null,
      movingTo: moving.length ? s.times[moving[moving.length - 1] + 1] : null
    });
  });
  return { image: img, stats };
}

/** Evenly spaced times across a window, snapped to the frame grid, de-duplicated. */
export function frameTimes(start: number, end: number, count: number, fps: number): number[] {
  const out: number[] = [];
  const n = Math.max(1, count);
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? start : start + (end - start) * i / (n - 1);
    const snapped = Math.round(t * fps) / fps;
    const clamped = Math.min(Math.max(snapped, start), Math.max(start, end - 1 / fps));
    if (!out.length || Math.abs(out[out.length - 1] - clamped) > 1e-6) out.push(Number(clamped.toFixed(6)));
  }
  return out;
}

export function numeric(v: unknown): number[] | null {
  if (typeof v === "number") return [v];
  if (Array.isArray(v) && v.length && v.every(x => typeof x === "number")) return v as number[];
  return null;
}

export interface Phase { time: number; phase: "anticipation" | "fastest" | "overshoot" | "settle"; series: string }

/**
 * Proof frames at the named phases of every move: the frame before it starts (anticipation),
 * its fastest frame, its overshoot peak (if it passes its target), and the frame it settles.
 */
export function phaseTimes(series: Series[], fps: number, max = 30): Phase[] {
  const out: Phase[] = [];
  for (const s of series) {
    const n = s.times.length;
    if (n < 3) continue;
    const dims = s.values[0].length;
    const sp: number[] = [];
    for (let i = 1; i < n; i++) {
      let d2 = 0;
      for (let d = 0; d < dims; d++) d2 += (s.values[i][d] - s.values[i - 1][d]) ** 2;
      sp.push(Math.sqrt(d2) / ((s.times[i] - s.times[i - 1]) || 1 / fps));
    }
    const peak = Math.max(...sp);
    if (!(peak > 0)) continue;
    const thr = peak * 0.03;
    let i = 0;
    while (i < sp.length) {
      if (sp[i] <= thr) { i++; continue; }
      let j = i;
      while (j + 1 < sp.length && (sp[j + 1] > thr || (j + 3 < sp.length && Math.max(sp[j + 2], sp[j + 3]) > thr))) j++;
      let fast = i;
      for (let k = i; k <= j; k++) if (sp[k] > sp[fast]) fast = k;
      const v0 = s.values[i], v1 = s.values[j + 1];
      let span2 = 0;
      for (let d = 0; d < dims; d++) span2 += (v1[d] - v0[d]) ** 2;
      let over = -1, best = 1.01;
      if (span2 > 0) for (let m = i; m <= j + 1; m++) {
        let dot = 0;
        for (let d = 0; d < dims; d++) dot += (s.values[m][d] - v0[d]) * (v1[d] - v0[d]);
        if (dot / span2 > best) { best = dot / span2; over = m; }
      }
      // A move that fills most of the window is continuous drift (a breathing background, a slow push):
      // its "fastest" frame says nothing about the hero, so it gets no proof frames.
      const spanT = s.times[j + 1] - s.times[i];
      if (spanT > 0.8 * (s.times[n - 1] - s.times[0])) { i = j + 1; continue; }
      // Only a move that starts after the window opens has a frame before it to show.
      if (i > 0) out.push({ time: s.times[i], phase: "anticipation", series: s.label });
      out.push({ time: s.times[fast + 1], phase: "fastest", series: s.label });
      if (over >= 0) out.push({ time: s.times[over], phase: "overshoot", series: s.label });
      out.push({ time: s.times[j + 1], phase: "settle", series: s.label });
      i = j + 1;
    }
  }
  // When two phases land on one frame, keep the more telling one (an overshoot beats another layer's settle).
  const rank: Record<Phase["phase"], number> = { overshoot: 0, fastest: 1, settle: 2, anticipation: 3 };
  out.sort((x, y) => x.time - y.time);
  const dedup: Phase[] = [];
  for (const p of out) {
    const t = Math.round(p.time * fps) / fps;
    const q = { ...p, time: Number(t.toFixed(6)) };
    const last = dedup[dedup.length - 1];
    if (last && Math.abs(last.time - t) < 0.5 / fps) {
      if (rank[q.phase] < rank[last.phase]) dedup[dedup.length - 1] = q;
      continue;
    }
    dedup.push(q);
  }
  return dedup.slice(0, max);
}
