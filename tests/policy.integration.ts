// Read-only / eval switches and the panel version check, through the built server.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import assert from "assert";
import { startPanel, layer, comp } from "./fake-panel";

async function withServer(env: Record<string, string>, pingExtra: Record<string, unknown>, fn: (c: Client) => Promise<void>) {
  const PORT = 18900 + Math.floor(Math.random() * 90);
  const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ae-mcp-home-"));
  const transport = new StdioClientTransport({ command: "node", args: [path.resolve("build/index.js")],
    env: { ...process.env, HOME, USERPROFILE: HOME, AE_MCP_PORT: String(PORT), ...env } as Record<string, string>, stderr: "ignore" });
  const client = new Client({ name: "policy", version: "1" });
  await client.connect(transport);
  await new Promise(r => setTimeout(r, 400));
  const panel = startPanel(PORT, (g: any) => { comp(g, [layer(g, "AVLayer", "BG", { full: true })]); g.__pingExtra = pingExtra; });
  await new Promise(r => setTimeout(r, 400));
  try { await fn(client); } finally { panel.close(); await client.close(); fs.rmSync(HOME, { recursive: true, force: true }); }
}
const text = (r: any) => r.content.find((c: any) => c.type === "text").text as string;

async function main() {
  await withServer({ AE_MCP_READONLY: "1", AE_MCP_DISABLE_EVAL: "1" }, { bridgeVersion: "2.1.0" }, async (c) => {
    let r: any = await c.callTool({ name: "run-script", arguments: { script: "setPropertyValue", parameters: { layerName: "BG", path: "Opacity", value: 50 } } });
    assert(r.isError && /read-only/.test(text(r)), text(r));
    r = await c.callTool({ name: "run-script", arguments: { script: "evalScript", parameters: { script: "1+1" } } });
    assert(r.isError && /AE_MCP_DISABLE_EVAL/.test(text(r)), text(r));
    r = await c.callTool({ name: "run-script", arguments: { script: "batch", parameters: { operations: [{ command: "listLayers", args: {} }, { command: "deleteItem", args: {} }] } } });
    assert(r.isError && /batch: "deleteItem"/.test(text(r)), text(r));
    r = await c.callTool({ name: "run-script", arguments: { script: "lintMotion", parameters: {} } });
    assert(!r.isError, text(r));
    r = await c.callTool({ name: "create-composition", arguments: { name: "x", width: 100, height: 100 } });
    assert(r.isError, "create-composition must be blocked");
    const st = JSON.parse(text(await c.callTool({ name: "bridge-status", arguments: {} })));
    assert.deepEqual(st.policy, { readOnly: true, evalDisabled: true });
    assert.equal(st.panelVersion, "2.1.0"); assert(!st.panelWarning, st.panelWarning);
  });
  await withServer({}, {}, async (c) => {
    const st = JSON.parse(text(await c.callTool({ name: "bridge-status", arguments: {} })));
    assert(/predates version reporting/.test(st.panelWarning), JSON.stringify(st));
    const r: any = await c.callTool({ name: "run-script", arguments: { script: "listAnimatedProperties", parameters: {} } });
    assert(!r.isError, "default mode allows commands");
  });
  await withServer({}, { bridgeVersion: "2.0.9" }, async (c) => {
    const st = JSON.parse(text(await c.callTool({ name: "bridge-status", arguments: {} })));
    assert(/version 2\.0\.9; this server ships 2\.1\.0/.test(st.panelWarning), JSON.stringify(st));
  });
  console.log("policy + version integration tests passed");
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
