import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { spawn, type ChildProcess } from "child_process";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { z } from "zod";
import { fileURLToPath } from "url";
import { decodePng, encodePng } from "./png.js";
import { compareSheet, contactSheet, frameTimes, motionGraph, numeric, phaseTimes, type Phase, type SheetFrame, type Series } from "./preview.js";
import { loopSeam, probeVideo, videoFrame } from "./video.js";

// Create an MCP server
const server = new McpServer({
  name: "AfterEffectsServer",
  version: "2.2.0"
});

// ES Modules replacement for __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SCRIPTS_DIR = path.join(__dirname, "scripts");

// ---------------------------------------------------------------------------
// Bridge hub
//
// AE 2026 blocks ExtendScript from LISTENING on sockets (listen() fails with
// "I/O error"), but outbound connections work, so the "MCP Bridge Auto" panel
// connects OUT to us and polls over a persistent connection.
//
// Every Claude session starts its own copy of this server, but AE has one
// panel. So the first server to bind the port becomes the HUB: it owns the
// panel connection and a single command queue. Later servers become FOLLOWERS
// that forward their tool calls through the hub, so every session sees AE as
// online. If the hub exits, followers race to bind the port and one takes
// over; the panel reconnects on its own.
//
// Panel <-> hub (one JSON object per line):
//   panel -> hub:     {"type":"poll"}
//   hub -> panel:     {"type":"none"} | {"type":"cmd","id","command","args","deadline"}
//   panel -> hub:     {"type":"result","id","body":"<result string>"}
// Follower <-> hub:
//   follower -> hub:  {"type":"follower-hello"}               (first line)
//   hub -> follower:  {"type":"hub-hello","pid"}
//   follower -> hub:  {"type":"req","id","command","args","deadline"} | {"type":"status","id"}
//   hub -> follower:  {"type":"res","id","body"} | {"type":"err","id","message"}
//                     {"type":"statusRes","id","status"}
//
// Every command carries a deadline. A command that hasn't reached AE by its
// deadline is dropped and will NOT run later (no surprise side effects after
// the caller already gave up); the panel also skips anything already expired.
// ---------------------------------------------------------------------------

const BRIDGE_HOST = "127.0.0.1";
const CANDIDATE_PORTS = process.env.AE_MCP_PORT
  ? [Number(process.env.AE_MCP_PORT)]
  : [8790, 8791, 8792, 8793, 8794];

const CONNECT_GRACE_MS = 5000;  // wait this long for the panel to (re)connect before failing a call
const BUSY_AFTER_MS = 2000;     // connected but no poll for this long = AE is busy/blocked
const HANDSHAKE_MS = 1500;      // follower waits this long for the hub to answer
const SWEEP_MS = 250;

interface BridgeResponse {
  raw: string;
  parsed: Record<string, unknown> | null;
}

type Outcome = { ok: true; body: string } | { ok: false; message: string };

interface CommandRequest {
  id: string;
  command: string;
  args: Record<string, unknown>;
  deadline: number; // epoch ms
}

interface BridgeStatus {
  role: "hub" | "follower" | "starting";
  port: number;
  hubPid: number | null;
  panelConnected: boolean;
  lastPollAgoMs: number | null;
  running: { command: string; forMs: number } | null;
  queued: number;
  followers: number;
}

let role: "hub" | "follower" | "starting" = "starting";
let activePort = 0;
let hubPid: number | null = null;

function lineReader(onLine: (line: string) => void): (chunk: string) => void {
  let buffer = "";
  return (chunk: string) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (line.trim()) onLine(line);
    }
  };
}

function safeWrite(sock: net.Socket | null, obj: unknown): boolean {
  if (!sock || sock.destroyed) return false;
  try { sock.write(JSON.stringify(obj) + "\n"); return true; } catch { return false; }
}

function panelHelp(): string {
  return `The After Effects bridge panel is not connected. Make sure After Effects is running, ` +
    `the "MCP Bridge Auto" panel is open (Window > mcp-bridge-auto.jsx), "Accept commands" is checked, ` +
    `and the panel status reads "Connected to MCP server (port ${activePort || CANDIDATE_PORTS[0]})". ` +
    `The panel auto-connects within a few seconds of this server starting.`;
}

// --- Hub side --------------------------------------------------------------

interface QueuedCommand extends CommandRequest {
  queuedAt: number;
  dispatchedAt: number | null;
  follower: net.Socket | null; // set when the request came from a follower server
  settle: (o: Outcome) => void;
}

let hubServer: net.Server | null = null;
let panelSocket: net.Socket | null = null;
let lastPollAt = 0;
const hubQueue: QueuedCommand[] = [];
const followers = new Set<net.Socket>();

function hubSettle(item: QueuedCommand, outcome: Outcome): void {
  const idx = hubQueue.indexOf(item);
  if (idx === -1) return;
  hubQueue.splice(idx, 1);
  item.settle(outcome);
}

function hubEnqueue(req: CommandRequest, settle: (o: Outcome) => void, follower: net.Socket | null = null): void {
  hubQueue.push({ ...req, queuedAt: Date.now(), dispatchedAt: null, follower, settle });
}

function expiredMessage(item: QueuedCommand, now: number): string {
  const secs = Math.round((item.deadline - item.queuedAt) / 1000);
  if (item.dispatchedAt) {
    return `Timed out after ${secs}s waiting for "${item.command}". After Effects received it ` +
      `${Math.round((now - item.dispatchedAt) / 1000)}s ago and has not finished (long operation or a modal dialog). ` +
      `It may still complete in AE; its result will be discarded.`;
  }
  const quiet = lastPollAt ? Math.round((now - lastPollAt) / 1000) : null;
  return `Timed out after ${secs}s: "${item.command}" never reached After Effects` +
    (quiet !== null ? ` (AE has not polled for ${quiet}s — it is busy rendering, running a long operation, or blocked by a modal dialog)` : "") +
    `. The command was dropped and will NOT run later.`;
}

function hubSweep(): void {
  const now = Date.now();
  for (const item of [...hubQueue]) {
    if (now > item.deadline) {
      hubSettle(item, { ok: false, message: expiredMessage(item, now) });
    } else if (!item.dispatchedAt && !panelSocket && now - item.queuedAt > CONNECT_GRACE_MS) {
      hubSettle(item, { ok: false, message: panelHelp() });
    }
  }
}

function hubStatus(): BridgeStatus {
  const now = Date.now();
  const running = hubQueue.find(q => q.dispatchedAt);
  return {
    role: "hub",
    port: activePort,
    hubPid: process.pid,
    panelConnected: !!panelSocket,
    lastPollAgoMs: panelSocket && lastPollAt ? now - lastPollAt : null,
    running: running ? { command: running.command, forMs: now - (running.dispatchedAt as number) } : null,
    queued: hubQueue.filter(q => !q.dispatchedAt).length,
    followers: followers.size
  };
}

function onPanelLine(sock: net.Socket, msg: { type?: string; id?: string; body?: unknown }): void {
  if (msg.type === "poll") {
    lastPollAt = Date.now();
    hubSweep(); // never hand out something that already expired
    const next = hubQueue.find(q => !q.dispatchedAt);
    if (next) {
      next.dispatchedAt = Date.now();
      safeWrite(sock, { type: "cmd", id: next.id, command: next.command, args: next.args, deadline: next.deadline });
    } else {
      safeWrite(sock, { type: "none" });
    }
    return;
  }
  if (msg.type === "result" && msg.id) {
    const item = hubQueue.find(q => q.id === msg.id);
    if (!item) return; // late result for an expired request
    const body = typeof msg.body === "string" ? msg.body : JSON.stringify(msg.body);
    hubSettle(item, { ok: true, body });
  }
}

function onFollowerLine(sock: net.Socket, msg: Record<string, any>): void {
  if (msg.type === "req" && msg.id) {
    hubEnqueue(
      { id: msg.id, command: msg.command, args: msg.args || {}, deadline: msg.deadline },
      (o) => safeWrite(sock, o.ok ? { type: "res", id: msg.id, body: o.body } : { type: "err", id: msg.id, message: o.message }),
      sock
    );
  } else if (msg.type === "status" && msg.id) {
    safeWrite(sock, { type: "statusRes", id: msg.id, status: hubStatus() });
  }
}

function attachHubConnection(sock: net.Socket): void {
  sock.setEncoding("utf8");
  sock.setNoDelay(true);
  let kind: "unknown" | "panel" | "follower" = "unknown";

  sock.on("data", lineReader((line) => {
    let msg: Record<string, any>;
    try { msg = JSON.parse(line); } catch { return; }

    if (kind === "unknown") {
      if (msg.type === "follower-hello") {
        kind = "follower";
        followers.add(sock);
        safeWrite(sock, { type: "hub-hello", pid: process.pid });
        console.error(`Follower server connected (${followers.size} total)`);
        return;
      }
      kind = "panel";
      if (panelSocket && panelSocket !== sock) panelSocket.destroy(); // latest panel connection wins
      panelSocket = sock;
      lastPollAt = Date.now();
      console.error("AE bridge panel connected");
    }
    if (kind === "panel") onPanelLine(sock, msg);
    else onFollowerLine(sock, msg);
  }));

  const onGone = () => {
    if (kind === "follower") {
      followers.delete(sock);
      // Nobody is waiting for these any more — don't run them in AE
      for (const q of [...hubQueue]) {
        if (!q.dispatchedAt && q.follower === sock) hubSettle(q, { ok: false, message: "follower gone" });
      }
    } else if (kind === "panel" && panelSocket === sock) {
      panelSocket = null;
      console.error("AE bridge panel disconnected");
      for (const q of [...hubQueue]) {
        if (q.dispatchedAt) {
          hubSettle(q, { ok: false, message: `The After Effects panel disconnected while running "${q.command}". It may or may not have completed in AE.` });
        }
      }
    }
  };
  sock.on("close", onGone);
  sock.on("error", onGone);
}

function writePortFile(port: number): void {
  try {
    fs.writeFileSync(
      path.join(getBridgeDir(), "port.json"),
      JSON.stringify({ port, pid: process.pid, time: Date.now() })
    );
  } catch (error) {
    console.error("Error writing port file:", error);
  }
}

function tryBecomeHub(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer(attachHubConnection);
    srv.once("error", () => resolve(false));
    srv.listen(port, BRIDGE_HOST, () => {
      hubServer = srv;
      role = "hub";
      activePort = port;
      hubPid = process.pid;
      writePortFile(port); // the panel reads this to find us
      console.error(`Bridge hub listening on ${BRIDGE_HOST}:${port}`);
      resolve(true);
    });
  });
}

// --- Follower side ---------------------------------------------------------

let hubConn: net.Socket | null = null;
const followerWaiting = new Map<string, (o: Outcome) => void>();
const statusWaiting = new Map<string, (s: BridgeStatus) => void>();

function tryBecomeFollower(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.connect(port, BRIDGE_HOST);
    let established = false;
    const fail = () => { if (!established) { sock.destroy(); resolve(false); } };
    const handshakeTimer = setTimeout(fail, HANDSHAKE_MS);
    sock.setEncoding("utf8");
    sock.setNoDelay(true);
    sock.on("connect", () => safeWrite(sock, { type: "follower-hello" }));
    sock.on("data", lineReader((line) => {
      let msg: Record<string, any>;
      try { msg = JSON.parse(line); } catch { return; }
      if (!established) {
        if (msg.type !== "hub-hello") return fail(); // something else owns this port
        established = true;
        clearTimeout(handshakeTimer);
        hubConn = sock;
        role = "follower";
        activePort = port;
        hubPid = typeof msg.pid === "number" ? msg.pid : null;
        console.error(`Following bridge hub on port ${port} (pid ${hubPid})`);
        resolve(true);
        return;
      }
      if ((msg.type === "res" || msg.type === "err") && msg.id) {
        const settle = followerWaiting.get(msg.id);
        followerWaiting.delete(msg.id);
        settle?.(msg.type === "res" ? { ok: true, body: String(msg.body) } : { ok: false, message: String(msg.message) });
      } else if (msg.type === "statusRes" && msg.id) {
        const cb = statusWaiting.get(msg.id);
        statusWaiting.delete(msg.id);
        cb?.(msg.status);
      }
    }));
    const onClose = () => {
      clearTimeout(handshakeTimer);
      if (!established) { resolve(false); return; }
      if (hubConn !== sock) return;
      hubConn = null;
      role = "starting";
      console.error("Bridge hub went away; re-electing");
      for (const [id, settle] of followerWaiting) {
        settle({ ok: false, message: "The bridge hub (another Claude session's MCP server) exited while this command was in flight. It may or may not have run in After Effects." });
        followerWaiting.delete(id);
      }
      for (const [id, cb] of statusWaiting) { cb(startingStatus()); statusWaiting.delete(id); }
      // Jitter so several followers don't all collide on the same bind
      setTimeout(electRole, 100 + Math.floor(Math.random() * 400));
    };
    sock.on("close", onClose);
    sock.on("error", () => { /* close follows */ });
  });
}

// --- Election --------------------------------------------------------------

let electing = false;

async function electRole(): Promise<void> {
  if (electing || role !== "starting") return;
  electing = true;
  try {
    for (const port of CANDIDATE_PORTS) {
      if (await tryBecomeHub(port)) break;
      if (await tryBecomeFollower(port)) break; // port held by our hub
      // otherwise something unrelated holds this port; try the next one
    }
  } finally {
    electing = false;
  }
  if (role === "starting") {
    console.error(`Could not bind or follow any of ports ${CANDIDATE_PORTS.join(", ")}. Retrying in 3s...`);
    setTimeout(electRole, 3000);
  } else {
    flushParked();
  }
}

function startingStatus(): BridgeStatus {
  return { role: "starting", port: 0, hubPid: null, panelConnected: false, lastPollAgoMs: null, running: null, queued: 0, followers: 0 };
}

// --- Public API used by the tools -------------------------------------------

// Requests made while the role is being (re)elected wait here briefly.
const parked: { req: CommandRequest; settle: (o: Outcome) => void; at: number }[] = [];

function dispatch(req: CommandRequest, settle: (o: Outcome) => void): void {
  if (role === "hub") {
    hubEnqueue(req, settle);
  } else if (role === "follower" && hubConn) {
    followerWaiting.set(req.id, settle);
    if (!safeWrite(hubConn, { type: "req", ...req })) {
      followerWaiting.delete(req.id);
      parked.push({ req, settle, at: Date.now() });
    }
  } else {
    parked.push({ req, settle, at: Date.now() });
  }
}

function flushParked(): void {
  const items = parked.splice(0);
  for (const p of items) dispatch(p.req, p.settle);
}

function sweepParked(): void {
  const now = Date.now();
  for (const p of [...parked]) {
    if (now > p.req.deadline || now - p.at > CONNECT_GRACE_MS) {
      parked.splice(parked.indexOf(p), 1);
      p.settle({ ok: false, message: `The bridge is restarting (electing a new hub) and "${p.req.command}" could not be sent. It was not run. Try again in a moment.` });
    }
  }
}

setInterval(() => {
  if (role === "hub") hubSweep();
  sweepParked();
}, SWEEP_MS).unref();

function sendToBridge(command: string, args: Record<string, unknown> = {}, timeoutMs = 20000): Promise<BridgeResponse> {
  return new Promise((resolve, reject) => {
    const id = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let done = false;
    const settle = (o: Outcome) => {
      if (done) return;
      done = true;
      clearTimeout(backstop);
      if (!o.ok) { reject(new Error(o.message)); return; }
      let parsed: Record<string, unknown> | null = null;
      try { parsed = JSON.parse(o.body); } catch { /* non-JSON result, return raw */ }
      resolve({ raw: o.body, parsed });
    };
    // Backstop in case the hub vanishes without telling us
    const backstop = setTimeout(() => settle({
      ok: false,
      message: `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for "${command}" (no answer from the bridge).`
    }), timeoutMs + 3000);
    dispatch({ id, command, args, deadline: Date.now() + timeoutMs }, settle);
  });
}

function getBridgeStatus(): Promise<BridgeStatus> {
  if (role === "hub") return Promise.resolve(hubStatus());
  if (role !== "follower" || !hubConn) return Promise.resolve(startingStatus());
  return new Promise((resolve) => {
    const id = `status-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timer = setTimeout(() => { statusWaiting.delete(id); resolve(startingStatus()); }, 2000);
    // The hub describes itself; report this server's own role
    statusWaiting.set(id, (s) => { clearTimeout(timer); resolve(s.role === "hub" ? { ...s, role: "follower" } : s); });
    safeWrite(hubConn, { type: "status", id });
  });
}

// Per-command timeouts (ms) for operations that legitimately take long
function timeoutFor(command: string): number {
  switch (command) {
    case "startRender": return 300000; // in-process render blocks AE until finished
    case "importFootage": return 60000;
    case "renderFrames": return 180000;
    case "lintMotion":
    case "lintLayout":
    case "checkLoop":
    case "preflightDelivery": return 120000;
    default: return 20000;
  }
}

// ---------------------------------------------------------------------------
// Background rendering via aerender
//
// rq.render() inside AE freezes the UI *and* this bridge for the whole render.
// Instead, render the saved project file with aerender in a separate AE
// process, so the bridge stays responsive. Jobs live in this server process.
// ---------------------------------------------------------------------------

interface RenderJob {
  id: string;
  state: "running" | "done" | "failed" | "cancelled";
  projectPath: string;
  items: (number | null)[]; // render queue indices; null = whole queue
  currentItem: number | null;
  startedAt: number;
  finishedAt: number | null;
  exitCodes: number[];
  progress: string;
  log: string[];
  proc: ChildProcess | null;
}

const renderJobs = new Map<string, RenderJob>();

function findAerender(aeVersion?: string): string | null {
  if (process.env.AE_RENDER_PATH && fs.existsSync(process.env.AE_RENDER_PATH)) return process.env.AE_RENDER_PATH;
  const isWin = process.platform === "win32";
  const base = isWin ? "C:\\Program Files\\Adobe" : "/Applications";
  const binFor = (dir: string) => isWin ? path.join(base, dir, "Support Files", "aerender.exe") : path.join(base, dir, "aerender");
  const major = aeVersion ? parseInt(aeVersion, 10) : NaN;
  if (major >= 22) {
    const exact = binFor(`Adobe After Effects ${2000 + major}`);
    if (fs.existsSync(exact)) return exact;
  }
  try {
    const dirs = fs.readdirSync(base).filter(d => /^Adobe After Effects/.test(d)).sort().reverse();
    for (const d of dirs) { const b = binFor(d); if (fs.existsSync(b)) return b; }
  } catch { /* ignore */ }
  return null;
}

function publicJob(job: RenderJob) {
  const { proc, ...rest } = job;
  return { ...rest, log: job.log.slice(-15), elapsedSec: Math.round(((job.finishedAt ?? Date.now()) - job.startedAt) / 1000) };
}

async function startAerenderJob(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const itemIndices = Array.isArray(args.itemIndices) ? (args.itemIndices as unknown[]).map(Number).filter(n => n > 0) : [];
  const prep = await sendToBridge("prepareAerender", { saveProject: args.saveProject === true }, 60000);
  const p = prep.parsed as Record<string, any> | null;
  if (!p || p.status !== "success") throw new Error(`Could not prepare render: ${prep.raw}`);
  if (p.dirty) {
    throw new Error("The project has unsaved changes. aerender renders the project file on disk, so those changes would be missing. " +
      "Save the project in AE, or call again with saveProject: true to save it automatically.");
  }
  if (!itemIndices.length && !(p.queued as number[]).length) {
    throw new Error("No render queue items are queued. Add items with addToRenderQueue (and check their Render box), or pass itemIndices.");
  }
  const bin = findAerender(p.aeVersion);
  if (!bin) throw new Error("aerender not found. Set AE_RENDER_PATH to the aerender binary, or use startRender with inProcess: true.");

  const job: RenderJob = {
    id: `render-${Date.now().toString(36)}`,
    state: "running",
    projectPath: p.projectPath,
    items: itemIndices.length ? itemIndices : [null],
    currentItem: null,
    startedAt: Date.now(),
    finishedAt: null,
    exitCodes: [],
    progress: "",
    log: [],
    proc: null
  };
  renderJobs.set(job.id, job);

  const runNext = (i: number) => {
    if (job.state !== "running") return;
    if (i >= job.items.length) {
      job.state = job.exitCodes.every(c => c === 0) ? "done" : "failed";
      job.finishedAt = Date.now();
      job.currentItem = null;
      return;
    }
    const idx = job.items[i];
    job.currentItem = idx;
    const argv = ["-project", job.projectPath, "-v", "ERRORS_AND_PROGRESS"];
    if (idx !== null) argv.push("-rqindex", String(idx));
    const child = spawn(bin, argv, { detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
    job.proc = child;
    const onOut = (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (!line.trim()) continue;
        // Only real progress lines: stderr's startup banner can arrive after stdout's last frame
        if (line.startsWith("PROGRESS:") && /\(\d+\)|Finished|Total Time/.test(line)) job.progress = line.slice(9).trim();
        job.log.push(line);
        if (job.log.length > 200) job.log.splice(0, job.log.length - 200);
      }
    };
    child.stdout?.on("data", onOut);
    child.stderr?.on("data", onOut);
    child.on("error", (err) => { job.log.push(`spawn error: ${err.message}`); });
    child.on("close", (code) => {
      job.proc = null;
      job.exitCodes.push(code ?? -1);
      runNext(i + 1);
    });
  };
  runNext(0);

  return {
    status: "started",
    jobId: job.id,
    projectPath: job.projectPath,
    items: itemIndices.length ? itemIndices : "all queued items",
    note: "Rendering the saved project in a separate After Effects process; the bridge stays responsive. " +
      "Poll render-status with this jobId. AE's own Render Queue panel will not show this progress."
  };
}

function cancelRenderJob(job: RenderJob): void {
  job.state = "cancelled";
  job.finishedAt = Date.now();
  const proc = job.proc;
  if (proc?.pid) {
    try {
      // Kill the whole process group: aerender launches its own AE instance
      if (process.platform !== "win32") process.kill(-proc.pid, "SIGTERM");
      else proc.kill();
    } catch { try { proc.kill(); } catch { /* already gone */ } }
  }
}

// ---------------------------------------------------------------------------
// Hot-loadable command pack sync
//
// The panel re-evals ~/Documents/ae-mcp-bridge/commands.jsx when its mtime
// changes, so new/fixed pack commands go live without reinstalling the panel.
// Copy only when content differs (cheap no-op on the hot path).
// ---------------------------------------------------------------------------

function getBridgeDir(): string {
  const bridgeDir = path.join(os.homedir(), "Documents", "ae-mcp-bridge");
  if (!fs.existsSync(bridgeDir)) fs.mkdirSync(bridgeDir, { recursive: true });
  return bridgeDir;
}

function syncCommandPack(): void {
  try {
    const src = path.join(SCRIPTS_DIR, "commands.jsx");
    if (!fs.existsSync(src)) return;
    const dest = path.join(getBridgeDir(), "commands.jsx");
    const srcContent = fs.readFileSync(src);
    if (fs.existsSync(dest) && srcContent.equals(fs.readFileSync(dest))) return;
    fs.writeFileSync(dest, srcContent);
    console.error(`Command pack synced to ${dest}`);
  } catch (error) {
    console.error("Error syncing command pack:", error);
  }
}

// Extra allowed script names from the command pack manifest (evaluated per
// call, so new pack commands become available without restarting this server).
function getManifestScripts(): string[] {
  try {
    const manifestPath = path.join(SCRIPTS_DIR, "commands-manifest.json");
    if (!fs.existsSync(manifestPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === "string") : [];
  } catch (error) {
    console.error("Error reading command manifest:", error);
    return [];
  }
}

// ---------------------------------------------------------------------------
// MCP surface
// ---------------------------------------------------------------------------

const BUILTIN_SCRIPTS = [
  "listCompositions",
  "getProjectInfo",
  "getLayerInfo",
  "createComposition",
  "createTextLayer",
  "createShapeLayer",
  "createSolidLayer",
  "setLayerProperties",
  "setLayerKeyframe",
  "setLayerExpression",
  "applyEffect",
  "applyEffectTemplate",
  "bridgeTestEffects",
  "createCamera",
  "batchSetLayerProperties",
  "setCompositionProperties",
  "duplicateLayer",
  "deleteLayer",
  "setLayerMask",
  "listFootage",
  "conformFootageFrameRate",
  "importFootage",
  "addFootageToComp",
  "duplicateComposition",
  "setLayerSource",
  "replaceFootageFile",
  "listProjectItems",
  "getLayerBounds",
  "moveItemsToFolder",
  "addToRenderQueue",
  "listRenderQueue",
  "removeRenderQueueItem",
  "startRender"
];

// ---------------------------------------------------------------------------
// Safety switches (environment variables in the MCP client config)
//   AE_MCP_READONLY=1      only inspection, previews and lint run; nothing in the project changes
//   AE_MCP_DISABLE_EVAL=1  block evalScript and executeMenuCommand (arbitrary ExtendScript / menu items)
// ---------------------------------------------------------------------------
const truthy = (v: string | undefined) => /^(1|true|yes|on)$/i.test(v ?? "");
const READ_ONLY = truthy(process.env.AE_MCP_READONLY);
const EVAL_DISABLED = truthy(process.env.AE_MCP_DISABLE_EVAL);
const READ_ONLY_SCRIPTS = new Set([
  "listCompositions", "getProjectInfo", "getLayerInfo", "listFootage", "listProjectItems", "getLayerBounds", "listRenderQueue",
  "getProperty", "listLayerEffects", "getKeyframes", "getSelection", "listLayers", "getExpression", "listExpressions",
  "getExpressionErrors", "sampleProperty", "listMarkers", "listGuides", "getProjectSettings", "saveFrameToPng", "readFrameFile",
  "renderFrames", "lintComp", "getLayerProperties", "searchProperties", "listAnimatedProperties", "lintMotion", "listCheckpoints",
  "lintLayout", "checkLoop", "preflightDelivery", "listFontAxes"
]);
const EVAL_SCRIPTS = new Set(["evalScript", "executeMenuCommand"]);

/** Why a command may not run under the current switches, or null if it may. */
export function policyBlock(script: string, params: Record<string, unknown> = {}, flags = { readOnly: READ_ONLY, evalDisabled: EVAL_DISABLED }): string | null {
  if (flags.evalDisabled && EVAL_SCRIPTS.has(script)) {
    return `"${script}" is disabled (AE_MCP_DISABLE_EVAL is set). Use the dedicated commands instead.`;
  }
  if (script === "batch") {
    const ops = Array.isArray(params.operations) ? params.operations as Array<{ command?: string; args?: Record<string, unknown> }> : [];
    for (const op of ops) {
      const why = policyBlock(String(op.command ?? ""), op.args ?? {}, flags);
      if (why) return `batch: ${why}`;
    }
    return null;
  }
  if (flags.readOnly) {
    if (script === "buildComposition" && params.dryRun) return null;
    if (!READ_ONLY_SCRIPTS.has(script)) {
      return `"${script}" changes the project and the server is in read-only mode (AE_MCP_READONLY is set). ` +
        `Allowed: ${[...READ_ONLY_SCRIPTS].join(", ")}, buildComposition with dryRun, batch of those.`;
    }
  }
  return null;
}

function textResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], ...(isError ? { isError: true } : {}) };
}

// Resource: project compositions
server.resource(
  "compositions",
  "aftereffects://compositions",
  async (uri) => {
    const response = await sendToBridge("listCompositions", {}, timeoutFor("listCompositions"))
      .catch((err) => ({ raw: JSON.stringify({ error: String(err.message ?? err) }), parsed: null }));
    return {
      contents: [{
        uri: uri.href,
        mimeType: "application/json",
        text: response.raw
      }]
    };
  }
);

// Main tool: run any allowed command and return its result directly
server.tool(
  "run-script",
  "Run a command in After Effects and return its result. Executes synchronously over a local socket to the MCP Bridge panel.",
  {
    script: z.string().describe("Name of the predefined script/command to run"),
    parameters: z.record(z.string(), z.unknown()).optional().describe("Optional parameters for the script")
  },
  async ({ script, parameters = {} }) => {
    const allowedScripts = [...BUILTIN_SCRIPTS, ...getManifestScripts()];
    if (!allowedScripts.includes(script)) {
      return textResult(
        `Error: Script "${script}" is not allowed. Allowed scripts are: ${allowedScripts.join(", ")}`,
        true
      );
    }

    const blocked = policyBlock(script, parameters);
    if (blocked) return textResult(`Error: ${blocked}`, true);

    // Keep the panel's hot-loadable command pack up to date
    syncCommandPack();

    // Renders go to aerender in the background unless the caller explicitly
    // wants the old blocking in-AE render (or an AME hand-off, which is instant).
    if (script === "startRender" && !parameters.inProcess && !parameters.queueInAME) {
      try {
        return textResult(JSON.stringify(await startAerenderJob(parameters), null, 2));
      } catch (error) {
        return textResult(String((error as Error).message ?? error), true);
      }
    }

    try {
      const response = await sendToBridge(script, parameters, timeoutFor(script));
      return textResult(response.raw);
    } catch (error) {
      return textResult(String((error as Error).message ?? error), true);
    }
  }
);

// Version of the panel this server ships (build/scripts/mcp-bridge-auto.jsx)
function expectedBridgeVersion(): string | null {
  try {
    const m = /MCP_BRIDGE_VERSION\s*=\s*"([^"]+)"/.exec(fs.readFileSync(path.join(SCRIPTS_DIR, "mcp-bridge-auto.jsx"), "utf8"));
    return m ? m[1] : null;
  } catch { return null; }
}

// Health check: verifies AE + panel are reachable and reports round-trip time
server.tool(
  "bridge-status",
  "Check that After Effects and the MCP Bridge panel are reachable, and measure round-trip latency.",
  {},
  async () => {
    const st = await getBridgeStatus();
    const base = { role: st.role, port: st.port, hubPid: st.hubPid, followers: st.followers, queued: st.queued,
      policy: { readOnly: READ_ONLY, evalDisabled: EVAL_DISABLED } };
    if (st.role === "starting") {
      return textResult(JSON.stringify({ status: "starting", message: "This MCP server is (re)electing a bridge hub. Try again in a moment.", ...base }, null, 2), true);
    }
    if (!st.panelConnected) {
      return textResult(JSON.stringify({ status: "disconnected", message: panelHelp(), ...base }, null, 2), true);
    }
    // Connected but not polling: AE is busy. Report it instead of queueing a ping behind it.
    if (st.running) {
      return textResult(JSON.stringify({
        status: "busy",
        message: `After Effects is running "${st.running.command}" (${Math.round(st.running.forMs / 1000)}s so far).`,
        ...base
      }, null, 2));
    }
    if (st.lastPollAgoMs !== null && st.lastPollAgoMs > BUSY_AFTER_MS) {
      return textResult(JSON.stringify({
        status: "busy",
        message: `The panel is connected but After Effects has not polled for ${Math.round(st.lastPollAgoMs / 1000)}s — ` +
          `it is busy (render, long operation) or blocked by a modal dialog. Commands will wait until their timeout, then be dropped.`,
        ...base
      }, null, 2));
    }
    const start = Date.now();
    try {
      const response = await sendToBridge("__ping", {}, 5000);
      const expected = expectedBridgeVersion();
      const panelVersion = typeof response.parsed?.bridgeVersion === "string" ? response.parsed.bridgeVersion as string : null;
      const panelWarning = !panelVersion
        ? `The open bridge panel predates version reporting (older than ${expected ?? "this server"}). Commands still work (the command pack hot-loads), but update the panel: npm run install-bridge, then restart After Effects.`
        : (expected && panelVersion !== expected)
          ? `The open bridge panel is version ${panelVersion}; this server ships ${expected}. Run npm run install-bridge, then restart After Effects.`
          : undefined;
      return textResult(JSON.stringify({
        status: "connected",
        aeVersion: response.parsed?.aeVersion ?? "unknown",
        panelVersion: panelVersion ?? "unknown (old panel)",
        expectedPanelVersion: expected ?? "unknown",
        ...(panelWarning ? { panelWarning } : {}),
        roundTripMs: Date.now() - start,
        ...base
      }, null, 2));
    } catch (error) {
      return textResult(String((error as Error).message ?? error), true);
    }
  }
);

// Poll the panel for a frame file written asynchronously by saveFrameToPng, and return the PNG
// as base64 once its size has stopped changing ("" on timeout). Each poll is a short command,
// so AE stays free to finish the render in between. When this process can see the file (same
// machine) it reads it directly: base64-encoding ~100 KB in ExtendScript takes ~15-20 s.
async function waitForFrameFile(filePath: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let lastBytes = -1;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 300));
    try {
      const st = await sendToBridge("readFrameFile", { path: filePath }, 5000);
      const bytes = Number(st.parsed?.bytes ?? 0);
      if (bytes > 0 && bytes === lastBytes) {
        try {
          if (fs.existsSync(filePath) && fs.statSync(filePath).size === bytes) {
            const data = fs.readFileSync(filePath).toString("base64");
            try { fs.unlinkSync(filePath); } catch { /* leave it */ }
            return data;
          }
        } catch { /* not visible from here (sandboxed server); ask the panel */ }
        const got = await sendToBridge("readFrameFile", { path: filePath, base64: true, cleanup: true }, 60000);
        const b64 = got.parsed?.imageBase64;
        return typeof b64 === "string" ? b64 : "";
      }
      lastBytes = bytes;
    } catch (e) {
      if (process.env.AE_MCP_DEBUG) console.error(`waitForFrameFile poll error: ${(e as Error).message}`);
      /* AE busy rendering; keep waiting */
    }
  }
  return "";
}

// Visual verification: render one frame and return it as an image the agent can see.
// The After Effects panel renders the PNG and returns it inline as base64 over the
// socket, so this works even when the MCP server and AE don't share a filesystem.
server.tool(
  "render-frame",
  "Render a single frame of a composition and return it as a PNG image, so results can be verified visually.",
  {
    compId: z.number().int().optional().describe("Composition id (from listCompositions)"),
    compName: z.string().optional().describe("Composition name (alternative to compId)"),
    time: z.number().optional().describe("Time in seconds (default: current comp time)"),
    outputModuleTemplate: z.string().optional().describe("Name of a PNG/still Output Module template, used if the render-queue fallback can't auto-detect one"),
    method: z.enum(["auto", "saveFrameToPng", "renderQueue"]).optional().describe("Render method (default auto: saveFrameToPng, then render-queue PNG fallback)")
  },
  async ({ compId, compName, time, outputModuleTemplate, method }) => {
    try {
      const args: Record<string, unknown> = { returnBase64: true };
      if (compId !== undefined) args.compId = compId;
      if (compName !== undefined) args.compName = compName;
      if (time !== undefined) args.time = time;
      if (outputModuleTemplate !== undefined) args.outputModuleTemplate = outputModuleTemplate;
      if (method !== undefined) args.method = method;
      let data = "";
      let info: Record<string, unknown> | null = null;
      let failure = "";

      // Preferred: one async saveFrameToPng, then poll for the file from here. AE renders it
      // after the panel's command returns, so we must not block AE (or start a second render).
      if (method !== "renderQueue") {
        try {
          const started = await sendToBridge("saveFrameToPng", { ...args, deferred: true }, 20000);
          const sp = started.parsed as Record<string, unknown> | null;
          if (sp?.pending && typeof sp.path === "string") {
            data = await waitForFrameFile(sp.path, 25000);
            info = sp;
            if (!data) failure = "saveFrameToPng produced no image within 25s";
          } else {
            failure = `saveFrameToPng: ${started.raw}`;
          }
        } catch (error) {
          failure = String((error as Error).message ?? error);
        }
        if (!data && method === "saveFrameToPng") return textResult(`Render failed: ${failure}`, true);
      }

      // Fallback: render-queue PNG, only once no async frame render is outstanding.
      if (!data) {
        const response = await sendToBridge("saveFrameToPng", { ...args, method: "renderQueue" }, 120000);
        const parsed = response.parsed as Record<string, unknown> | null;
        data = typeof parsed?.imageBase64 === "string" ? (parsed.imageBase64 as string) : "";
        if (parsed?.status === "error" || !data) {
          return textResult(`Render failed: ${response.raw}${failure ? ` (first attempt: ${failure})` : ""}`, true);
        }
        info = parsed;
      }
      const parsed = info;

      return {
        content: [
          { type: "image" as const, data, mimeType: "image/png" },
          { type: "text" as const, text: JSON.stringify({ composition: parsed?.composition, compId: parsed?.compId, time: parsed?.time, bytes: parsed?.bytes, method: parsed?.method }) }
        ]
      };
    } catch (error) {
      return textResult(String((error as Error).message ?? error), true);
    }
  }
);

// Motion check in one call: a contact sheet of frames across a time range, plus a graph of
// the animated properties (values and speed), so timing, easing and spacing can be judged
// without watching the clip in real time.
server.tool(
  "preview-motion",
  "Render frames across a time range and return them as ONE contact-sheet image, plus a value/speed graph of the animated properties (orange = speed). Use it to judge timing, easing, spacing and staggers; pair with run-script lintMotion for numbers.",
  {
    compId: z.number().int().optional().describe("Composition id (from listCompositions)"),
    compName: z.string().optional().describe("Composition name (alternative to compId)"),
    start: z.number().optional().describe("Window start in seconds (default: work area start)"),
    end: z.number().optional().describe("Window end in seconds (default: work area end)"),
    frames: z.number().int().min(2).max(30).optional().describe("Frames on the sheet, evenly spaced (default 12)"),
    times: z.array(z.number()).max(30).optional().describe("Exact frame times instead of even spacing"),
    cols: z.number().int().min(1).max(8).optional().describe("Sheet columns (default: 3-4)"),
    width: z.number().int().min(480).max(2400).optional().describe("Sheet width in px (default 1280)"),
    properties: z.array(z.object({
      layerName: z.string().optional(),
      layerIndex: z.number().int().optional(),
      path: z.union([z.string(), z.array(z.union([z.string(), z.number()]))])
    })).max(8).optional().describe("Properties to graph; default: up to 6 animated properties, spread across layers, foreground before full-frame backgrounds"),
    graph: z.boolean().optional().describe("Include the value/speed graph (default true)"),
    mode: z.enum(["even", "phases"]).optional().describe("even (default): frames spread evenly. phases: proof frames at each move's anticipation, fastest frame, overshoot peak and settle, for the graphed properties")
  },
  async ({ compId, compName, start, end, frames, times, cols, width, properties, graph, mode }) => {
    const compArgs: Record<string, unknown> = {};
    if (compId !== undefined) compArgs.compId = compId;
    if (compName !== undefined) compArgs.compName = compName;
    try {
      syncCommandPack();
      const info = (await sendToBridge("listAnimatedProperties", { ...compArgs, max: 6 }, 30000)).parsed as Record<string, any> | null;
      if (!info || info.status !== "success") return textResult(`preview-motion: ${JSON.stringify(info)}`, true);
      const fps = Number(info.frameRate) || 30;
      const a = start ?? Number(info.workAreaStart ?? 0);
      const b = end ?? Number(info.workAreaEnd ?? info.duration);
      if (!(b > a)) return textResult("preview-motion: end must be after start", true);
      // Sample the properties first: the graph needs them, and phases mode picks frames from them
      const series: Series[] = [];
      const skipped: string[] = [];
      if (graph !== false || mode === "phases") {
        const wanted = properties?.length ? properties : (info.properties ?? []).map((p: any) => ({ layerName: p.layerName, layerIndex: p.layerIndex, path: p.path }));
        const step = Math.max(1 / fps, (b - a) / 600);
        for (const p of wanted) {
          const label = `${p.layerName ?? "#" + p.layerIndex} / ${Array.isArray(p.path) ? p.path.join("/") : p.path}`;
          const res = (await sendToBridge("sampleProperty", { ...compArgs, ...p, times: { start: a, end: b, step } }, 30000)).parsed as Record<string, any> | null;
          const samples = res?.samples as Array<{ time: number; value: unknown }> | undefined;
          const vals = samples?.map(sm => numeric(sm.value));
          if (!samples || !vals || vals.some(v => !v)) { skipped.push(label); continue; }
          series.push({ label, times: samples.map(sm => sm.time), values: vals as number[][] });
        }
      }
      let phases: Phase[] = [];
      let frameList: number[];
      if (times?.length) frameList = times;
      else if (mode === "phases") {
        phases = phaseTimes(series, fps, frames ?? 30);
        if (!phases.length) return textResult("preview-motion: no moves found in the graphed properties for phases mode; use mode even or pass properties", true);
        frameList = phases.map(p => p.time);
      } else frameList = frameTimes(a, b, frames ?? 12, fps);

      // 1. frames: rendered by AE into the bridge folder, read back here (or via the panel)
      const outDir = path.join(getBridgeDir(), "previews", `p${Date.now()}`);
      const rendered = (await sendToBridge("renderFrames", { ...compArgs, outputDir: outDir, times: frameList, prefix: "f_" }, timeoutFor("renderFrames"))).parsed as Record<string, any> | null;
      if (!rendered || rendered.status !== "success") return textResult(`preview-motion: renderFrames failed: ${JSON.stringify(rendered)}`, true);
      const files: string[] = rendered.files ?? [];
      const decoded: SheetFrame[] = [];
      const raw: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const b64 = await waitForFrameFile(files[i], 30000);
        if (!b64) continue;
        raw.push(b64);
        try { decoded.push({ image: decodePng(Buffer.from(b64, "base64")), time: frameList[i] }); } catch { /* keep raw */ }
      }
      try { fs.rmSync(outDir, { recursive: true, force: true }); } catch { /* panel-side folder */ }
      if (!raw.length) return textResult("preview-motion: no frames came back from After Effects", true);

      const content: Array<{ type: "image"; data: string; mimeType: string } | { type: "text"; text: string }> = [];
      if (decoded.length === raw.length) {
        content.push({ type: "image", data: encodePng(contactSheet(decoded, fps, [a, b], { cols, width })).toString("base64"), mimeType: "image/png" });
      } else {
        // A frame we can't decode: fall back to the individual PNGs
        for (const r of raw.slice(0, 12)) content.push({ type: "image", data: r, mimeType: "image/png" });
      }

      // 2. graph of the animated properties
      const summary: Record<string, unknown> = { composition: info.composition, fps, window: [a, b],
        frames: frameList.map((t, i) => ({ time: t, frame: Math.round(t * fps), ...(phases[i] ? { phase: phases[i].phase, of: phases[i].series } : {}) })) };
      if (graph !== false && series.length) {
        const g = motionGraph(series, [a, b], frameList, fps, width ?? 1280);
        content.push({ type: "image", data: encodePng(g.image).toString("base64"), mimeType: "image/png" });
        summary.graph = g.stats.map((st, i) => ({
          panel: i + 1, property: st.label,
          range: st.min.map((m, d) => [Number(m.toFixed(3)), Number(st.max[d].toFixed(3))]),
          peakSpeedPerSec: Number(st.peakSpeed.toFixed(2)), peakAt: Number(st.peakSpeedTime.toFixed(3)),
          moving: st.movingFrom === null ? null : [Number(st.movingFrom.toFixed(3)), Number((st.movingTo ?? b).toFixed(3))]
        }));
        summary.howToRead = "Graph panels in order of 'graph'. Thin lines: each dimension normalised to its own range (blue x, green y, pink z). Thick orange: speed, normalised to its peak. A flat orange plateau = constant speed (linear, mechanical); a sharp early peak that decays = ease-out; a value line passing its final level and coming back = overshoot. Grey ticks = the sheet's frames.";
      }
      if (skipped.length) summary.skipped = skipped;
      content.push({ type: "text", text: JSON.stringify(summary, null, 2) });
      return { content };
    } catch (error) {
      return textResult(String((error as Error).message ?? error), true);
    }
  }
);

// Render comp frames through the panel and decode them, in the order of `times`.
async function renderCompFrames(compArgs: Record<string, unknown>, times: number[]): Promise<SheetFrame[]> {
  const outDir = path.join(getBridgeDir(), "previews", `r${Date.now()}`);
  const rendered = (await sendToBridge("renderFrames", { ...compArgs, outputDir: outDir, times, prefix: "f_" }, timeoutFor("renderFrames"))).parsed as Record<string, any> | null;
  if (!rendered || rendered.status !== "success") throw new Error(`renderFrames failed: ${JSON.stringify(rendered)}`);
  const out: SheetFrame[] = [];
  const files: string[] = rendered.files ?? [];
  for (let i = 0; i < files.length; i++) {
    const b64 = await waitForFrameFile(files[i], 30000);
    if (!b64) throw new Error(`After Effects returned no frame at ${times[i]} s`);
    out.push({ image: decodePng(Buffer.from(b64, "base64")), time: times[i] });
  }
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch { /* panel-side folder */ }
  return out;
}

// Look at a video file: the rendered draft, or a reference clip, on its own or next to a comp.
server.tool(
  "review-video",
  "Look at a video file on disk as ONE contact sheet: a finished render, or a reference clip to learn timing from. With compId/compName, shows the reference and the comp side by side at the same moments. With loop: true, measures whether the file loops without a jump. Needs ffmpeg.",
  {
    path: z.string().describe("Absolute path of the video file"),
    start: z.number().min(0).optional().describe("Window start in seconds (default 0)"),
    end: z.number().optional().describe("Window end in seconds (default: end of the file)"),
    frames: z.number().int().min(2).max(24).optional().describe("Frames on the sheet (default 12; 6 when comparing)"),
    compId: z.number().int().optional().describe("Compare with this composition"),
    compName: z.string().optional().describe("Compare with this composition (alternative to compId)"),
    compStart: z.number().min(0).optional().describe("Comp time that matches 'start' in the file (default 0)"),
    loop: z.boolean().optional().describe("Compare the step from the last frame back to the first with the steps around it"),
    width: z.number().int().min(480).max(2400).optional().describe("Sheet width in px (default 1280)")
  },
  async ({ path: file, start, end, frames, compId, compName, compStart, loop, width }) => {
    try {
      const info = await probeVideo(file);
      const a = start ?? 0, b = Math.min(end ?? info.duration, info.duration);
      if (!(b > a)) return textResult(`review-video: empty window (the file is ${info.duration.toFixed(2)} s long)`, true);
      const comparing = compId !== undefined || compName !== undefined;
      const list = frameTimes(a, b, frames ?? (comparing ? 6 : 12), info.fps);
      const ref: SheetFrame[] = [];
      for (const t of list) ref.push({ image: await videoFrame(file, t, info), time: t });
      const summary: Record<string, unknown> = { file, ...info, window: [a, b], times: list };
      let sheet;
      if (comparing) {
        const shift = (compStart ?? 0) - a;
        const compArgs = { ...(compId !== undefined ? { compId } : {}), ...(compName !== undefined ? { compName } : {}) };
        syncCommandPack();
        const mine = await renderCompFrames(compArgs, list.map(t => t + shift));
        sheet = compareSheet(ref, mine, info.fps, { width });
        summary.rows = "Each pair: the file on top (white label), the comp underneath (orange label), at the same moment";
        summary.compTimes = list.map(t => Number((t + shift).toFixed(4)));
      } else {
        sheet = contactSheet(ref, info.fps, [a, b], { width });
      }
      if (loop) summary.loop = await loopSeam(file, info);
      return { content: [
        { type: "image" as const, data: encodePng(sheet).toString("base64"), mimeType: "image/png" },
        { type: "text" as const, text: JSON.stringify(summary, null, 2) }
      ] };
    } catch (error) {
      return textResult(`review-video: ${(error as Error).message ?? error}`, true);
    }
  }
);

// Background render through aerender (keeps AE and the bridge responsive)
server.tool(
  "start-render",
  "Render the render queue in the background with aerender (a separate AE process), so After Effects and the bridge stay responsive. Renders the SAVED project file. Returns a jobId for render-status.",
  {
    itemIndices: z.array(z.number().int().positive()).optional().describe("Render queue indices (1-based) to render; default: every queued item"),
    saveProject: z.boolean().optional().describe("Save the open project first if it has unsaved changes (default false: refuse instead)")
  },
  async ({ itemIndices, saveProject }) => {
    if (READ_ONLY && saveProject) return textResult("Error: saveProject is not allowed in read-only mode (AE_MCP_READONLY is set)", true);
    try {
      return textResult(JSON.stringify(await startAerenderJob({ itemIndices, saveProject }), null, 2));
    } catch (error) {
      return textResult(String((error as Error).message ?? error), true);
    }
  }
);

server.tool(
  "render-status",
  "Progress of background renders started by start-render (or run-script startRender) from this session.",
  {
    jobId: z.string().optional().describe("Job id; omit to list all jobs")
  },
  async ({ jobId }) => {
    if (jobId) {
      const job = renderJobs.get(jobId);
      if (!job) return textResult(`No render job "${jobId}" in this session. Jobs are tracked by the MCP server that started them.`, true);
      return textResult(JSON.stringify(publicJob(job), null, 2));
    }
    return textResult(JSON.stringify([...renderJobs.values()].map(publicJob), null, 2));
  }
);

server.tool(
  "cancel-render",
  "Stop a background render started by start-render.",
  {
    jobId: z.string().describe("Job id from start-render")
  },
  async ({ jobId }) => {
    const job = renderJobs.get(jobId);
    if (!job) return textResult(`No render job "${jobId}" in this session.`, true);
    if (job.state !== "running") return textResult(`Job ${jobId} is already ${job.state}.`);
    cancelRenderJob(job);
    return textResult(JSON.stringify(publicJob(job), null, 2));
  }
);

// Convenience tool: create a composition with typed parameters
server.tool(
  "create-composition",
  "Create a new composition in After Effects with specified parameters",
  {
    name: z.string().describe("Name of the composition"),
    width: z.number().int().positive().describe("Width of the composition in pixels"),
    height: z.number().int().positive().describe("Height of the composition in pixels"),
    pixelAspect: z.number().positive().optional().describe("Pixel aspect ratio (default: 1.0)"),
    duration: z.number().positive().optional().describe("Duration in seconds (default: 10.0)"),
    frameRate: z.number().positive().optional().describe("Frame rate in frames per second (default: 30.0)"),
    backgroundColor: z.object({
      r: z.number().int().min(0).max(255),
      g: z.number().int().min(0).max(255),
      b: z.number().int().min(0).max(255)
    }).optional().describe("Background color of the composition (RGB values 0-255)")
  },
  async (params) => {
    const blocked = policyBlock("createComposition", params);
    if (blocked) return textResult(`Error: ${blocked}`, true);
    try {
      const response = await sendToBridge("createComposition", params, timeoutFor("createComposition"));
      return textResult(response.raw);
    } catch (error) {
      return textResult(String((error as Error).message ?? error), true);
    }
  }
);

// Help tool
server.tool(
  "get-help",
  "Get help on using the After Effects MCP integration",
  {},
  async () => {
    return textResult(`# After Effects MCP Integration Help

This server talks to After Effects over a local TCP socket — commands execute
immediately and results come back in the same call (no queuing, no get-results step).

## Setup
1. **Install the panel**: run \`node install-bridge.js\` (or the packaged installer).
2. **Open After Effects** and your project.
3. **Open the bridge panel**: Window > mcp-bridge-auto.jsx. The panel connects out
   to the bridge hub (port 8790, falling back to 8791-8794; discovered via port.json).
   Several Claude sessions can use AE at once: the first MCP server is the hub, the
   others forward through it, and one takes over if the hub exits.
4. **Call tools**: \`run-script\` executes a command and returns its result directly.
   Use \`bridge-status\` to verify connectivity and latency (reports "busy" when AE
   is rendering or blocked by a modal dialog). Commands that can't reach AE before
   their timeout are dropped and never run later.

## Tools
- **run-script** { script, parameters } — run any allowed command, get the result back
- **render-frame** { compId|compName, time } — render a frame, returned as a viewable PNG
  (transparent where nothing is drawn: add a background solid when checking light-on-dark designs)
- **preview-motion** { compId|compName, start?, end?, frames?, mode?: "even"|"phases", properties? } — one
  contact-sheet image of the motion plus a value/speed graph; phases mode picks each move's anticipation,
  fastest, overshoot and settle frames
- **review-video** { path, compName?, compStart?, loop? } — contact sheet of a rendered file or a reference
  clip; with a comp, both side by side at the same moments; loop: true measures the loop seam
- **create-composition** — typed convenience wrapper for createComposition
- **bridge-status** — health check: connected / busy / disconnected, AE version, round-trip ms, hub role
- **start-render** { itemIndices?, saveProject? } — render the queue in the background with aerender
- **render-status** { jobId? } / **cancel-render** { jobId } — follow or stop background renders
- **get-help** — this text

## Key concepts
- **Property paths**: every property command takes 'path' — a "/"-joined string or array
  of display names, matchNames, or 1-based indices, resolved from the layer down, e.g.
  "Contents/Rectangle 1/Rectangle Path 1/Size" or ["Effects","Gaussian Blur","Blurriness"].
  Use searchProperties { query } to discover paths, getLayerProperties for the full tree.
- **Aliases**: path == property == propertyName; expression == expressionString;
  comps accept compId | compName | compIndex (active comp when none given);
  layers accept layerIndex | layerName.
- **One round trip**: batch { operations: [{command, args}...] } runs many commands in one
  undo group; buildComposition { comp|compId, layers: [...] } builds comp + layers +
  properties + expressions + keyframes + effects + parenting in a single call.
- **Escape hatch**: evalScript { script } runs arbitrary ExtendScript in one undo group.
- **Easing**: applyEasing { layerName, path, curve: "expoOut" | [x1,y1,x2,y2] | spring: {stiffness, damping, mass} }
  shapes the motion between existing keys (native eases when possible, exact expression otherwise).
- **Safety**: checkpoint { label } before a risky step, revertToCheckpoint { name } to go back;
  buildComposition { ..., dryRun: true } validates a spec without touching the project.
- **Verify**: getLayerProperties / getProperty / sampleProperty (expression value at time) /
  render-frame (see the pixels) / preview-motion (see the motion) / lintMotion (flat-animation checks).

- **Before delivery**: lintLayout (safe area, small text, overlaps, near-miss alignment), checkLoop (does every
  property close at the seam), preflightDelivery { target: "mogrt" | "render" } (fonts, footage formats and paths,
  plug-ins, expression errors, exposed controls).

## Full-access commands (selection)
- styleTextRange { ranges: [{ match: "2027", font, fillColor }] } — mixed styles in one text layer (AE 24.3+)
- listFontAxes / animateFontAxis { axis: "wght", from, to, mode: "layer"|"characters" } — variable fonts (AE 26+)
- createParametricMesh { type: "cube", options, bevel } — native 3D meshes (AE 26.3+)
- setTrackMatte { layerName, matteLayer, type } — any layer as matte (AE 23+); addProtectedRegion for .mogrt
- getProperty / setPropertyValue / setKeyframes / setKeyframeByPath / removeKeyframes
- setExpressionByPath / getExpression / listExpressions / getExpressionErrors / bakeExpression
- getLayerProperties / searchProperties / listLayers / listLayerEffects / getKeyframes
- Text layout: alignLayers / distributeLayers (to comp, safeArea "title"|"action", box, or another layer),
  setAnchorPoint (move anchor without moving the layer), fitTextToBox (font size that fits a box),
  layoutTextStack (title/subtitle/body on a type scale, stacked and fitted to the layout),
  warpText (Photoshop-style warps fitted to the text: arc, arch, bulge, flag, wave, rise, ...),
  textOnPath (arc, circle, wave or custom curve; glyphs stay sharp and upright)
- setTextProperties (font, size, tracking, leading, justification, fill/stroke)
- setShapePath / addProperty (animators, shape operators) / removeProperty / setEffectState
- moveLayer (reorderLayer) / setLayerParent / precompose / splitLayer / setLayerTiming / copyLayerToComp
- setActiveComposition (openComposition) / updateCompSettings / duplicateCompositionDeep
- evalScript / buildComposition / batch / renderFrames / saveFrameToPng

## Available scripts
- getProjectInfo: Information about the current project
- listCompositions: List all compositions in the project
- getLayerInfo: Information about layers in the active composition
- createComposition: Create a new composition
- createTextLayer / createShapeLayer / createSolidLayer: Create layers
- createCamera: Create a camera layer
- setLayerProperties: Set properties for a layer
- batchSetLayerProperties: Set properties across multiple layers
- setLayerKeyframe: Set a keyframe for a layer property
- setLayerExpression: Set an expression for a layer property
- applyEffect / applyEffectTemplate: Apply effects
- setCompositionProperties: duration, frameRate, dimensions, workArea*
- duplicateLayer / deleteLayer / setLayerMask
- listProjectItems: List project items (comps, footage, folders) with ids. Optional: { type }
- importFootage: Import files or image sequences. Args: { path } or { paths: [...] }; optional { sequence, folderName }
- addFootageToComp: Add a project item as a layer. Args: { compName|compId, itemId|itemName }; optional { position, scale, startTime, duration, layerName, atBottom }
- duplicateComposition: Args: { compName|compId }; optional { newName, folderName }
- setLayerSource: Swap a layer's source. Args: { compName|compId, layerIndex|layerName, sourceItemId|sourceItemName|sourcePath }
- replaceFootageFile: Repoint footage at a different file. Args: { itemId|itemName, newPath }; optional { sequence, newName }
- getLayerBounds: Comp-space bounding box. Args: { compName|compId, layerIndex|layerName }; optional { time, includeExtents }
- moveItemsToFolder: Args: { itemId|itemName or itemIds|itemNames, folderName|folderId|toRoot }
- addToRenderQueue / listRenderQueue / removeRenderQueueItem / startRender
  (startRender runs aerender in the background like start-render; pass inProcess: true
  for the old blocking in-AE render, or queueInAME: true to hand off to Media Encoder)
- listFootage / conformFootageFrameRate

## Effect templates
gaussian-blur, directional-blur, color-balance, brightness-contrast, curves,
glow, drop-shadow, cinematic-look, text-pop

## Common effect match names
- Gaussian Blur: "ADBE Gaussian Blur 2"
- Directional Blur: "ADBE Directional Blur"
- Brightness & Contrast: "ADBE Brightness & Contrast 2"
- Curves: "ADBE CurvesCustom"
- Hue/Saturation: "ADBE HUE SATURATION"
- Levels: "ADBE Pro Levels2"
- Glow: "ADBE Glow"
- Drop Shadow: "ADBE Drop Shadow"
- Fractal Noise: "ADBE Fractal Noise"`);
  }
);

// Prompts for common tasks
server.prompt(
  "list-compositions",
  "List compositions in the current After Effects project",
  () => ({
    messages: [{
      role: "user",
      content: { type: "text", text: "Please list all compositions in the current After Effects project." }
    }]
  })
);

server.prompt(
  "analyze-composition",
  {
    compositionName: z.string().describe("Name of the composition to analyze")
  },
  (args) => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text: `Please analyze the composition named "${args.compositionName}" in the current After Effects project. Provide details about its duration, frame rate, resolution, and layers.`
      }
    }]
  })
);

server.prompt(
  "create-composition",
  "Create a new composition with specified settings",
  () => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text: "Please create a new composition with custom settings. You can specify parameters like name, width, height, frame rate, etc."
      }
    }]
  })
);

// Start the MCP server
async function main() {
  console.error("After Effects MCP Server (socket mode) starting...");
  console.error(`Scripts directory: ${SCRIPTS_DIR}`);

  // Push the latest command pack so the panel hot-loads it on first request
  syncCommandPack();

  // Become the bridge hub, or follow the one another session already runs
  await electRole();

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("After Effects MCP Server running...");
}

main().catch(error => {
  console.error("Fatal error:", error);
  process.exit(1);
});
