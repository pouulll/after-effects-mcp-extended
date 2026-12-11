// Installer on a simulated Mac: every AE version gets the panel in its per-user folder,
// an existing older app-folder copy is reported, and a second run is a no-op.
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'assert';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-inst-'));
const apps = path.join(root, 'Applications'), home = path.join(root, 'home');
for (const y of [2026, 2027]) fs.mkdirSync(path.join(apps, `Adobe After Effects ${y}`, 'Scripts', 'ScriptUI Panels'), { recursive: true });
fs.writeFileSync(path.join(apps, 'Adobe After Effects 2026', 'Scripts', 'ScriptUI Panels', 'mcp-bridge-auto.jsx'), '// old panel');
fs.mkdirSync(path.join(home, 'Library', 'Preferences', 'Adobe', 'After Effects', '27.0'), { recursive: true });
const run = () => execFileSync(process.execPath, [path.join(repo, 'install-bridge.js')], { env: { ...process.env, HOME: home, AE_MCP_PLATFORM: 'darwin', AE_MCP_APP_BASE: apps }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
try {
  const out = run();
  const src = fs.readFileSync(path.join(repo, 'build', 'scripts', 'mcp-bridge-auto.jsx'));
  for (const v of ['26.0', '27.0']) {
    const f = path.join(home, 'Library', 'Preferences', 'Adobe', 'After Effects', v, 'Scripts', 'ScriptUI Panels', 'mcp-bridge-auto.jsx');
    assert(fs.readFileSync(f).equals(src), 'not installed for ' + v);
  }
  assert(/Bridge panel version 2\.1\.0/.test(out), out);
  assert.equal(fs.readFileSync(path.join(apps, 'Adobe After Effects 2026', 'Scripts', 'ScriptUI Panels', 'mcp-bridge-auto.jsx'), 'utf8'), '// old panel', 'app folder untouched');
  assert(/up to date/.test(run()), 'second run should be a no-op');
  console.log('install-bridge tests passed');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
