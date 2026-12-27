import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (manifest.manifest_version !== 3 || manifest.version !== packageJson.version) throw new Error('Manifest/package version or format mismatch.');
for (const resource of [manifest.background.service_worker, manifest.action.default_popup, manifest.options_ui.page, ...manifest.content_scripts.flatMap(x => [...(x.js || []), ...(x.css || [])]), ...Object.values(manifest.icons)]) {
  if (!statSync(join(root, resource), { throwIfNoEntry: false })) throw new Error(`Missing manifest resource: ${resource}`);
}
const jsFiles = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (path.endsWith('.js') || path.endsWith('.mjs')) jsFiles.push(path);
  }
}
walk(root);
for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`Syntax check failed: ${file}\n${result.stderr}`);
}
console.log(`Manifest and ${jsFiles.length} JavaScript resources checked. v${manifest.version}`);
