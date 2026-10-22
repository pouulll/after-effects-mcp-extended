// setup.js — one-shot installer for the After Effects MCP server.
// Run directly (node setup.js) or via the double-clickable wrappers:
//   "Install AE MCP (Mac).command" / "Install AE MCP (Windows).bat"
//
// Does four things:
//   1. Installs npm dependencies (if missing) and builds the project
//   2. Installs the bridge panel into After Effects (ScriptUI Panels)
//   3. Registers the server in Claude Desktop's MCP config (with backup)
//   4. Prints the remaining manual steps

import { execSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';

function step(msg) { console.log(`\n=== ${msg} ===`); }
function run(cmd) {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd: __dirname, stdio: 'inherit' });
}

let failures = [];

// --- 1. Dependencies + build -------------------------------------------------
try {
  step('Installing dependencies & building');
  if (!fs.existsSync(path.join(__dirname, 'node_modules'))) {
    run('npm install'); // postinstall runs the build
  } else {
    run('npm run build');
  }
} catch (e) {
  failures.push('Build failed: ' + e.message);
}

// --- 2. Bridge panel into After Effects --------------------------------------
try {
  step('Installing bridge panel into After Effects');
  const r = spawnSync(process.execPath, [path.join(__dirname, 'install-bridge.js')], { stdio: 'inherit' });
  if (r.status !== 0) failures.push('Bridge panel install failed (see messages above).');
} catch (e) {
  failures.push('Bridge panel install failed: ' + e.message);
}

// --- 3. Claude Desktop config -------------------------------------------------
try {
  step('Registering server in Claude Desktop config');
  const configPath = isMac
    ? path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
    : isWindows
      ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json')
      : null;

  if (!configPath) {
    console.log('Unsupported platform for Claude Desktop config — skipping.');
  } else {
    let config = {};
    if (fs.existsSync(configPath)) {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      fs.copyFileSync(configPath, configPath + '.bak'); // backup
      console.log(`Backed up existing config to ${configPath}.bak`);
    } else {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
    }
    config.mcpServers = config.mcpServers || {};
    // Remove stale/duplicate AE server entries (old names, old paths) so there
    // is exactly ONE After Effects server with no overlapping tool names.
    for (const key of Object.keys(config.mcpServers)) {
      if (key === 'after-effects') continue;
      const entry = config.mcpServers[key];
      const argsStr = JSON.stringify(entry?.args || []);
      if (/after.?effects/i.test(key) || /after-effects-mcp/i.test(argsStr)) {
        delete config.mcpServers[key];
        console.log(`Removed duplicate AE server entry "${key}" from Claude config`);
      }
    }
    config.mcpServers['after-effects'] = {
      command: 'node',
      args: [path.join(__dirname, 'build', 'index.js')]
    };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    console.log(`Registered "after-effects" MCP server in ${configPath}`);
  }
} catch (e) {
  failures.push('Claude Desktop config update failed: ' + e.message);
}

// --- 4. Summary ----------------------------------------------------------------
step(failures.length ? 'Finished with problems' : 'Done!');
if (failures.length) {
  for (const f of failures) console.log(' ✗ ' + f);
  console.log('\nFix the above, then re-run this installer.');
}
console.log(`
Remaining steps (one time, inside After Effects):
  1. Open After Effects
  2. ${isMac ? 'After Effects > Settings' : 'Edit > Preferences'} > Scripting & Expressions
     -> enable "Allow Scripts to Write Files and Access Network"
  3. Restart After Effects
  4. Open the bridge panel: Window > mcp-bridge-auto.jsx
     (panel should say "Connected to MCP server (port 8790)")
  5. Restart Claude Desktop — the "after-effects" server will appear automatically
`);
