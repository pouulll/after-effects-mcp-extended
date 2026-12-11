// Fake After Effects bridge panel: connects to the MCP hub like mcp-bridge-auto.jsx and answers
// commands from commands.jsx running against the AE mock.
import * as net from "net";
import * as fs from "fs";
import { canvas, fillRect, encodePng } from "../src/png";
// @ts-ignore
import { makeEnv, layer, comp, lin, expoOut, springTo } from "./aemock.mjs";

export function startPanel(port: number, scenario: (g: any) => void) {
  const g = makeEnv();
  class Folder { fsName: string; constructor(p: string) { this.fsName = p; } get exists() { return fs.existsSync(this.fsName); } create() { fs.mkdirSync(this.fsName, { recursive: true }); return true; } }
  class File { fsName: string; constructor(p: string) { this.fsName = p; } get exists() { return fs.existsSync(this.fsName); } }
  g.Folder = Folder; g.File = File;
  scenario(g);
  const C = g.__comp;
  C.saveFrameToPng = (t: number, f: any) => {
    const img = canvas(320, 180, [10, 10, 40]);
    for (let i = 1; i <= C.numLayers; i++) {
      const L = C.layer(i); if (L.name === "BG") continue;
      const p = L.property("ADBE Transform Group").property("ADBE Position").valueAtTime(t);
      fillRect(img, p[0] / 6 - 8, p[1] / 6 - 8, 16, 16, [255, 200 - i * 30, 80 + i * 40]);
    }
    setTimeout(() => fs.writeFileSync(f.fsName, encodePng(img)), 50);
  };
  g.commandRegistry.readFrameFile = (a: any) => JSON.stringify({ status: "success", bytes: fs.existsSync(a.path) ? fs.statSync(a.path).size : 0 });
  const log: string[] = [];
  const sock = net.connect(port, "127.0.0.1", () => sock.write(JSON.stringify({ type: "poll" }) + "\n"));
  let buf = "";
  sock.on("data", (d) => {
    buf += d.toString();
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
      const msg = JSON.parse(line);
      if (msg.type === "cmd") {
        log.push(msg.command);
        let body: string;
        if (msg.command === "__ping") body = JSON.stringify({ status: "success", alive: true, aeVersion: "27.0", ...(g.__pingExtra || {}) });
        else if (g.commandRegistry[msg.command]) body = g.commandRegistry[msg.command](msg.args);
        else body = JSON.stringify({ status: "error", message: "fake panel: no command " + msg.command });
        sock.write(JSON.stringify({ type: "result", id: msg.id, body }) + "\n");
      }
      setTimeout(() => { if (!sock.destroyed) sock.write(JSON.stringify({ type: "poll" }) + "\n"); }, 20);
    }
  });
  return { g, log, close: () => sock.destroy() };
}
export { layer, comp, lin, expoOut, springTo };
