// Test runner: plain .mjs tests run directly; .ts tests are bundled with esbuild first.
// The integration tests need a fresh build (npm run build).
import { build } from "esbuild";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = fs.readdirSync(dir).filter(f => /\.(test|integration)\.(mjs|ts)$/.test(f)).sort();
let failed = 0;
for (const f of files) {
  let target = path.join(dir, f);
  if (f.endsWith(".ts")) {
    const bundled = path.join(dir, `.${f}.bundle.mjs`);
    await build({ entryPoints: [target], bundle: true, platform: "node", format: "esm", outfile: bundled, logLevel: "warning",
      packages: "external", banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" } });
    target = bundled;
  }
  try {
    execFileSync(process.execPath, [target], { stdio: "inherit" });
  } catch {
    failed++;
    console.error(`FAILED: ${f}`);
  } finally {
    if (target.endsWith(".bundle.mjs")) fs.rmSync(target, { force: true });
  }
}
if (failed) { console.error(`${failed} test file(s) failed`); process.exit(1); }
console.log(`all ${files.length} test files passed`);
