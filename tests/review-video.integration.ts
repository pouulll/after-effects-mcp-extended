// review-video end to end, on clips made with ffmpeg. Skipped where ffmpeg isn't installed.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import assert from "assert";
import { decodePng } from "../src/png";
import { probeVideo, videoFrame } from "../src/video";
import { startPanel, layer, comp, expoOut } from "./fake-panel";

const PORT = 18900 + Math.floor(Math.random() * 90);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ae-mcp-video-"));
// A square that circles once in 50 frames; `n` frames of it, starting at `from`
function clip(name: string, n: number, period = 50): string {
  const out = path.join(HOME, name);
  const w = 160, h = 90, raw = Buffer.alloc(w * h * 3 * n);
  for (let f = 0; f < n; f++) {
    const cx = 80 + 40 * Math.cos(2 * Math.PI * f / period), cy = 45 + 25 * Math.sin(2 * Math.PI * f / period);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = Math.max(0, 255 - 14 * Math.hypot(x - cx, y - cy));
      raw.fill(v, (f * w * h + y * w + x) * 3, (f * w * h + y * w + x) * 3 + 3);
    }
  }
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${w}x${h}`, "-r", "25", "-i", "-", "-c:v", "libx264", "-qp", "4", "-pix_fmt", "yuv420p", out], { input: raw });
  return out;
}

async function main() {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { console.log("review-video test skipped: no ffmpeg"); return; }
  const good = clip("loop.mp4", 50), broken = clip("broken.mp4", 35), held = clip("held.mp4", 51);
  const info = await probeVideo(good);
  assert.deepEqual([info.width, info.height, info.fps, info.frames], [160, 90, 25, 50]);
  // the frame asked for is the frame returned: at frame 25 the square is on the left
  const f25 = await videoFrame(good, 1.0, info);
  assert(f25.data[(45 * 160 + 40) * 4] > 200 && f25.data[(45 * 160 + 120) * 4] < 60);
  await videoFrame(good, 49 / 25, info);

  const transport = new StdioClientTransport({ command: "node", args: [path.resolve("build/index.js")],
    env: { ...process.env, HOME, USERPROFILE: HOME, AE_MCP_PORT: String(PORT) } as Record<string, string>, stderr: "ignore" });
  const client = new Client({ name: "integration", version: "1" });
  await client.connect(transport);
  await new Promise(r => setTimeout(r, 500));
  const panel = startPanel(PORT, (g: any) => comp(g, [layer(g, "TextLayer", "Title", { pos: (t: number) => [expoOut(t, 0.5, 1.4, 0, 960), 540] })], { duration: 3 }));
  await new Promise(r => setTimeout(r, 500));
  const review = async (args: any) => {
    const r: any = await client.callTool({ name: "review-video", arguments: args });
    return { r, json: r.isError ? null : JSON.parse(r.content.find((c: any) => c.type === "text").text) };
  };
  try {
    assert.equal((await review({ path: good, loop: true })).json.loop.verdict, "seamless");
    assert.equal((await review({ path: broken, loop: true })).json.loop.verdict, "jump");
    assert.equal((await review({ path: held, loop: true })).json.loop.verdict, "held frame");
    const cmp = await review({ path: good, compName: "Main", compStart: 0.5 });
    assert(cmp.json, JSON.stringify(cmp.r.content));
    assert.equal(cmp.json.times.length, 6);
    assert.equal(cmp.json.compTimes[0], 0.5);
    const sheet = decodePng(Buffer.from(cmp.r.content[0].data, "base64"));
    assert.equal(sheet.width, 1280);
    if (process.env.KEEP_SHEET) fs.writeFileSync(process.env.KEEP_SHEET, Buffer.from(cmp.r.content[0].data, "base64"));
    const missing = await review({ path: "/nope.mp4" });
    assert(missing.r.isError && /file not found/.test(missing.r.content[0].text));
    console.log("review-video integration test passed");
  } finally {
    panel.close();
    await client.close();
  }
}
main().then(() => { fs.rmSync(HOME, { recursive: true, force: true }); process.exit(0); }, e => { console.error(e); process.exit(1); });
