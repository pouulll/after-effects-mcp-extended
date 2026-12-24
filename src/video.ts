// Reading frames out of video files with ffmpeg, for review-video.
import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import type { Image } from "./png.js";

export interface VideoInfo { width: number; height: number; fps: number; frames: number; duration: number }

/** Desktop apps start MCP servers with a bare PATH, so look in the usual install folders too. */
function findBinary(name: "ffmpeg" | "ffprobe"): string {
  const override = process.env.AE_FFMPEG_DIR;
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  for (const dir of [override, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) {
    if (dir && fs.existsSync(path.join(dir, exe))) return path.join(dir, exe);
  }
  return exe;
}

function run(name: "ffmpeg" | "ffprobe", args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(findBinary(name), args, { encoding: "buffer", maxBuffer: 256 * 1024 * 1024, timeout: 60000 }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return reject(new Error(`${name} not found. Install ffmpeg, or set AE_FFMPEG_DIR to its folder`));
      reject(new Error(`${name} failed: ${stderr.toString().trim().split("\n").slice(-2).join(" ") || err.message}`));
    });
  });
}

const ratio = (s: string | undefined) => { const [n, d] = String(s ?? "").split("/").map(Number); return d ? n / d : n; };

export async function probeVideo(file: string): Promise<VideoInfo> {
  if (!path.isAbsolute(file)) throw new Error("path must be absolute");
  if (!fs.existsSync(file)) throw new Error(`file not found: ${file}`);
  const out = JSON.parse((await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_packets",
    "-show_entries", "stream=width,height,avg_frame_rate,r_frame_rate,nb_read_packets,duration:format=duration", "-of", "json", file])).toString());
  const s = out.streams?.[0];
  if (!s) throw new Error("no video stream in this file");
  const fps = ratio(s.avg_frame_rate) || ratio(s.r_frame_rate) || 25;
  const frames = Number(s.nb_read_packets) || 0;
  const duration = Number(s.duration) || Number(out.format?.duration) || frames / fps;
  return { width: s.width, height: s.height, fps: Number(fps.toFixed(4)), frames, duration: Number(duration.toFixed(4)) };
}

/** One frame as RGBA, scaled to `width`; seeks to the middle of the frame so rounding can't pick its neighbour. */
export async function videoFrame(file: string, time: number, info: VideoInfo, width = 640): Promise<Image> {
  const w = Math.min(width, info.width), h = Math.max(1, Math.round(w * info.height / info.width));
  const index = Math.min(Math.round(time * info.fps), Math.max(0, info.frames - 1));
  const at = Math.max(0, (index - 0.5) / info.fps);
  const buf = await run("ffmpeg", ["-v", "error", "-ss", at.toFixed(6), "-i", file, "-frames:v", "1",
    "-vf", `scale=${w}:${h}`, "-f", "rawvideo", "-pix_fmt", "rgba", "-"]);
  if (buf.length < w * h * 4) throw new Error(`no frame at ${time.toFixed(3)} s`);
  return { width: w, height: h, data: new Uint8Array(buf.buffer, buf.byteOffset, w * h * 4) };
}

/** Mean absolute difference per channel, 0..255, transparent pixels counted as black. */
export function imageDelta(a: Image, b: Image): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error("frames differ in size");
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const aa = a.data[i + 3] / 255, ba = b.data[i + 3] / 255;
    for (let c = 0; c < 3; c++) sum += Math.abs(a.data[i + c] * aa - b.data[i + c] * ba);
    sum += Math.abs(a.data[i + 3] - b.data[i + 3]);
  }
  return sum / a.data.length;
}

export interface LoopSeam { verdict: "seamless" | "jump" | "held frame"; seamStep: number; normalStep: number; note: string }

/** A clean loop steps from its last frame to its first by about as much as it steps between neighbours there. */
export async function loopSeam(file: string, info: VideoInfo): Promise<LoopSeam> {
  if (info.frames < 6) throw new Error("too short to judge a loop");
  const at = (i: number) => videoFrame(file, i / info.fps, info, 480);
  const n = info.frames;
  const [f0, f1, f2, l2, l1, l0] = [await at(0), await at(1), await at(2), await at(n - 3), await at(n - 2), await at(n - 1)];
  const steps = [imageDelta(f0, f1), imageDelta(f1, f2), imageDelta(l2, l1), imageDelta(l1, l0)];
  const normal = steps.reduce((x, y) => x + y, 0) / steps.length;
  const seam = imageDelta(l0, f0);
  const verdict = seam > normal * 1.6 + 0.4 ? "jump" : (normal > 0.1 && seam < normal * 0.25) ? "held frame" : "seamless";
  return {
    verdict, seamStep: Number(seam.toFixed(3)), normalStep: Number(normal.toFixed(3)),
    note: verdict === "jump" ? "The last frame doesn't lead into the first"
      : verdict === "held frame" ? "First and last frame are the same picture, so it shows twice: render one frame less"
        : "The seam steps like the frames around it. This compares pixels only; watch it looped once"
  };
}
