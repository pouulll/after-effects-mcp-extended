// End to end: the built MCP server, driven by an MCP client, talking to a fake bridge panel
// that runs commands.jsx against the After Effects mock.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import assert from "assert";
import { startPanel, layer, comp, expoOut, springTo } from "./fake-panel";

const PORT = 18790 + Math.floor(Math.random() * 100);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ae-mcp-home-"));

async function main() {
  const transport = new StdioClientTransport({
    command: "node", args: [path.resolve("build/index.js")],
    env: { ...process.env, HOME, USERPROFILE: HOME, AE_MCP_PORT: String(PORT) } as Record<string, string>, stderr: "ignore"
  });
  const client = new Client({ name: "integration", version: "1" });
  await client.connect(transport);
  await new Promise(r => setTimeout(r, 500));
  const panel = startPanel(PORT, (g: any) => comp(g, [
    layer(g, "TextLayer", "Title", { pos: (t: number) => [expoOut(t, 0.5, 1.4, 0, 960), 540] }),
    layer(g, "ShapeLayer", "Dot", { pos: (t: number) => [springTo(t, 0.8, 200, 1500, 14, 0.5), 800] }),
    layer(g, "AVLayer", "BG", { full: true }),
  ], { duration: 3 }));
  await new Promise(r => setTimeout(r, 500));
  try {
    const even: any = await client.callTool({ name: "preview-motion", arguments: { compName: "Main", frames: 8 } });
    assert(!even.isError, JSON.stringify(even.content));
    assert.equal(even.content.filter((c: any) => c.type === "image").length, 2, "sheet + graph");
    const evenInfo = JSON.parse(even.content.find((c: any) => c.type === "text").text);
    assert.equal(evenInfo.frames.length, 8);
    assert.equal(evenInfo.graph.length, 2);

    const phases: any = await client.callTool({ name: "preview-motion", arguments: { compName: "Main", mode: "phases" } });
    assert(!phases.isError, JSON.stringify(phases.content));
    const ph = JSON.parse(phases.content.find((c: any) => c.type === "text").text).frames.map((f: any) => f.phase);
    for (const want of ["anticipation", "fastest", "overshoot", "settle"]) assert(ph.includes(want), "missing phase " + want);

    const lint: any = await client.callTool({ name: "run-script", arguments: { script: "lintMotion", parameters: { compName: "Main" } } });
    const types = JSON.parse(lint.content[0].text).issues.map((i: any) => i.type);
    assert(types.includes("staticBackground"), "static background not flagged: " + types);
    console.log("preview-motion integration test passed");
  } finally {
    panel.close();
    await client.close();
    fs.rmSync(HOME, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
