// install-bridge.js
// Script to install the After Effects MCP Bridge to the ScriptUI Panels folder
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';

// ES Modules replacement for __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Detect platform
const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';

// Possible After Effects installation paths (common locations)
const possiblePaths = isMac
  ? [
      '/Applications/Adobe After Effects 2026',
      '/Applications/Adobe After Effects 2025',
      '/Applications/Adobe After Effects 2024',
      '/Applications/Adobe After Effects 2023',
      '/Applications/Adobe After Effects 2022',
      '/Applications/Adobe After Effects 2021'
    ]
  : [
      'C:\\Program Files\\Adobe\\Adobe After Effects 2026',
      'C:\\Program Files\\Adobe\\Adobe After Effects 2025',
      'C:\\Program Files\\Adobe\\Adobe After Effects 2024',
      'C:\\Program Files\\Adobe\\Adobe After Effects 2023',
      'C:\\Program Files\\Adobe\\Adobe After Effects 2022',
      'C:\\Program Files\\Adobe\\Adobe After Effects 2021'
    ];

// Find valid After Effects installation
let afterEffectsPath = null;
for (const testPath of possiblePaths) {
  if (fs.existsSync(testPath)) {
    afterEffectsPath = testPath;
    break;
  }
}

if (!afterEffectsPath) {
  console.error('Error: Could not find After Effects installation.');
  console.error('Please manually copy the bridge script to your After Effects ScriptUI Panels folder.');
  console.error('Source: build/scripts/mcp-bridge-auto.jsx');
  if (isMac) {
    console.error('Target: /Applications/Adobe After Effects [VERSION]/Scripts/ScriptUI Panels/');
  } else {
    console.error('Target: C:\\Program Files\\Adobe\\Adobe After Effects [VERSION]\\Support Files\\Scripts\\ScriptUI Panels\\');
  }
  process.exit(1);
}

// Define source and destination paths
const sourceScript = path.join(__dirname, 'build', 'scripts', 'mcp-bridge-auto.jsx');
const destinationFolder = isMac
  ? path.join(afterEffectsPath, 'Scripts', 'ScriptUI Panels')
  : path.join(afterEffectsPath, 'Support Files', 'Scripts', 'ScriptUI Panels');
const destinationScript = path.join(destinationFolder, 'mcp-bridge-auto.jsx');

// Ensure source script exists
if (!fs.existsSync(sourceScript)) {
  console.error(`Error: Source script not found at ${sourceScript}`);
  console.error('Please run "npm run build" first to generate the script.');
  process.exit(1);
}

// Create destination folder if it doesn't exist
if (!fs.existsSync(destinationFolder)) {
  try {
    fs.mkdirSync(destinationFolder, { recursive: true });
  } catch (error) {
    console.error(`Error creating destination folder: ${error.message}`);
    console.error('You may need administrative privileges to install the script.');
    process.exit(1);
  }
}

// Verify a copy actually landed (guards against silent elevation failures)
function verifyInstalled() {
  try {
    const srcSize = fs.statSync(sourceScript).size;
    const dst = fs.statSync(destinationScript);
    return dst.size === srcSize && srcSize > 0;
  } catch {
    return false;
  }
}

// Copy the script
try {
  console.log(`Installing bridge script to ${destinationScript}...`);

  if (isMac) {
    // Try direct copy first; if blocked, use the native macOS admin dialog.
    // Stage via /tmp first: macOS privacy protection (TCC) blocks even root
    // from reading Downloads/Documents/Desktop, so the elevated cp must read
    // from an unprotected location.
    try {
      fs.copyFileSync(sourceScript, destinationScript);
    } catch {
      const staged = path.join(os.tmpdir(), 'mcp-bridge-auto.jsx');
      fs.copyFileSync(sourceScript, staged); // unprivileged read works here
      const shellCmd = `cp '${staged}' '${destinationScript}' && chmod 644 '${destinationScript}'`;
      const osa = `do shell script "${shellCmd.replace(/"/g, '\\"')}" with administrator privileges`;
      execSync(`osascript -e "${osa.replace(/"/g, '\\"')}"`, { stdio: 'inherit' });
      fs.unlinkSync(staged);
    }
  } else {
    // Use PowerShell with elevated privileges on Windows (-Wait so we can verify)
    const command = `
      Start-Process PowerShell -Verb RunAs -Wait -ArgumentList "-Command Copy-Item -Path '${sourceScript.replace(/\\/g, '\\\\')}' -Destination '${destinationScript.replace(/\\/g, '\\\\')}' -Force"
    `;
    execSync(`powershell -Command "${command}"`, { stdio: 'inherit' });
  }

  if (!verifyInstalled()) {
    throw new Error('Copy did not complete — the destination file is missing or incomplete.');
  }

  console.log('Bridge script installed and verified!');
  console.log('\nImportant next steps:');
  console.log('1. Open After Effects');
  if (isMac) {
    console.log('2. Go to After Effects > Settings > Scripting & Expressions');
  } else {
    console.log('2. Go to Edit > Preferences > Scripting & Expressions');
  }
  console.log('3. Enable "Allow Scripts to Write Files and Access Network"');
  console.log('4. Restart After Effects');
  console.log('5. Open the bridge panel: Window > mcp-bridge-auto.jsx');
} catch (error) {
  console.error(`Error installing script: ${error.message}`);
  console.error('\nEasiest fix — let After Effects install it for you (no admin/terminal needed):');
  console.error('1. In After Effects: File > Scripts > Install ScriptUI Panel...');
  console.error(`2. Pick: ${sourceScript}`);
  console.error('3. Restart After Effects, then open Window > mcp-bridge-auto.jsx');
  console.error('\nOr copy manually:');
  console.error(`   From: ${sourceScript}`);
  console.error(`   To:   ${destinationScript}`);
  process.exit(1);
}