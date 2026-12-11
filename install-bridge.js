// install-bridge.js
// Installs the After Effects MCP bridge panel (mcp-bridge-auto.jsx) for EVERY After Effects
// version on this machine, so a newer AE never runs without it or with an old copy.
//
// macOS: into each version's per-user Scripts folder
//   ~/Library/Preferences/Adobe/After Effects/<NN.x>/Scripts/ScriptUI Panels/
//   (After Effects loads it from there; no admin password needed).
//   `--app-folder` installs into /Applications/Adobe After Effects <year>/Scripts/ScriptUI Panels/ instead (admin).
// Windows: into each version's ...\Support Files\Scripts\ScriptUI Panels\ (elevated copy).
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// AE_MCP_PLATFORM / AE_MCP_APP_BASE exist for tests (simulate a Mac's /Applications)
const platform = process.env.AE_MCP_PLATFORM || process.platform;
const isMac = platform === 'darwin';
const useAppFolder = !isMac || process.argv.includes('--app-folder');

const sourceScript = path.join(__dirname, 'build', 'scripts', 'mcp-bridge-auto.jsx');
if (!fs.existsSync(sourceScript)) {
  console.error(`Error: Source script not found at ${sourceScript}`);
  console.error('Please run "npm run build" first to generate the script.');
  process.exit(1);
}
const sourceContent = fs.readFileSync(sourceScript);
const versionMatch = /MCP_BRIDGE_VERSION\s*=\s*"([^"]+)"/.exec(sourceContent.toString('utf8'));
const bridgeVersion = versionMatch ? versionMatch[1] : 'unknown';

// --- find installed After Effects versions -------------------------------------------------
const appBase = process.env.AE_MCP_APP_BASE || (isMac ? '/Applications' : 'C:\\Program Files\\Adobe');
let installs = [];
try {
  installs = fs.readdirSync(appBase)
    .map(name => ({ name, m: /^Adobe After Effects (\d{4})$/.exec(name) }))
    .filter(x => x.m)
    .map(x => ({ year: Number(x.m[1]), major: Number(x.m[1]) - 2000, appPath: path.join(appBase, x.name) }))
    .sort((a, b) => b.year - a.year);
} catch { /* no app folder */ }

if (!installs.length) {
  console.error('Error: Could not find any After Effects installation in ' + appBase + '.');
  console.error('Easiest fix: in After Effects, File > Scripts > Install ScriptUI Panel..., pick:');
  console.error(`  ${sourceScript}`);
  process.exit(1);
}

function appPanelsFolder(inst) {
  return isMac ? path.join(inst.appPath, 'Scripts', 'ScriptUI Panels')
    : path.join(inst.appPath, 'Support Files', 'Scripts', 'ScriptUI Panels');
}

// Per-user folders for one major version: every existing "<major>.x" prefs folder, or "<major>.0"
function userPanelsFolders(inst) {
  const prefsRoot = path.join(os.homedir(), 'Library', 'Preferences', 'Adobe', 'After Effects');
  let versions = [];
  try { versions = fs.readdirSync(prefsRoot).filter(v => v.split('.')[0] === String(inst.major)); } catch { /* none yet */ }
  if (!versions.length) versions = [`${inst.major}.0`];
  return versions.map(v => path.join(prefsRoot, v, 'Scripts', 'ScriptUI Panels'));
}

function sameAsSource(file) {
  try { return fs.readFileSync(file).equals(sourceContent); } catch { return false; }
}

function copyElevated(destFolder) {
  const dest = path.join(destFolder, 'mcp-bridge-auto.jsx');
  if (isMac) {
    // Stage via /tmp: macOS privacy protection blocks even root from reading Downloads/Documents
    const staged = path.join(os.tmpdir(), 'mcp-bridge-auto.jsx');
    fs.copyFileSync(sourceScript, staged);
    const shellCmd = `mkdir -p '${destFolder}' && cp '${staged}' '${dest}' && chmod 644 '${dest}'`;
    const osa = `do shell script "${shellCmd.replace(/"/g, '\\"')}" with administrator privileges`;
    execSync(`osascript -e "${osa.replace(/"/g, '\\"')}"`, { stdio: 'inherit' });
    fs.unlinkSync(staged);
  } else {
    const command = `
      Start-Process PowerShell -Verb RunAs -Wait -ArgumentList "-Command New-Item -ItemType Directory -Force -Path '${destFolder.replace(/\\/g, '\\\\')}'; Copy-Item -Path '${sourceScript.replace(/\\/g, '\\\\')}' -Destination '${dest.replace(/\\/g, '\\\\')}' -Force"
    `;
    execSync(`powershell -Command "${command}"`, { stdio: 'inherit' });
  }
}

function install(destFolder, elevatedFallback) {
  const dest = path.join(destFolder, 'mcp-bridge-auto.jsx');
  if (sameAsSource(dest)) return 'up to date';
  try {
    fs.mkdirSync(destFolder, { recursive: true });
    fs.copyFileSync(sourceScript, dest);
  } catch (error) {
    if (!elevatedFallback) throw error;
    copyElevated(destFolder);
  }
  if (!sameAsSource(dest)) throw new Error('copy did not complete');
  return 'installed';
}

console.log(`Bridge panel version ${bridgeVersion}`);
let failures = 0;
for (const inst of installs) {
  const targets = useAppFolder ? [appPanelsFolder(inst)] : userPanelsFolders(inst);
  for (const folder of targets) {
    try {
      const result = install(folder, useAppFolder);
      console.log(`  After Effects ${inst.year}: ${result} -> ${folder}`);
    } catch (error) {
      failures++;
      console.error(`  After Effects ${inst.year}: FAILED (${error.message}) -> ${folder}`);
    }
  }
  if (!useAppFolder) {
    const appCopy = path.join(appPanelsFolder(inst), 'mcp-bridge-auto.jsx');
    if (fs.existsSync(appCopy) && !sameAsSource(appCopy)) {
      console.warn(`  After Effects ${inst.year}: an OLDER copy is also in ${appCopy}.`);
      console.warn(`    Remove it (admin) or update it with: npm run install-bridge -- --app-folder`);
    }
  }
}

console.log('\nNext steps:');
console.log(`1. In After Effects: ${isMac ? 'After Effects > Settings' : 'Edit > Preferences'} > Scripting & Expressions >`);
console.log('   enable "Allow Scripts to Write Files and Access Network"');
console.log('2. Restart After Effects, then open Window > mcp-bridge-auto.jsx');
console.log('3. Call bridge-status: it reports the panel version and warns if it is out of date');
if (failures) {
  console.error(`\n${failures} install(s) failed. Fallback: in After Effects, File > Scripts > Install ScriptUI Panel..., pick:`);
  console.error(`  ${sourceScript}`);
  process.exit(1);
}
