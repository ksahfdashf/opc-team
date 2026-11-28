#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const common = require('./plugin-files.cjs');
const { validate } = require('./validate-plugin.cjs');
function build(options = {}) {
  const root = path.resolve(options.root || common.ROOT), output = common.safeOutput(options.outDir || path.join(root, 'dist/opc-team'));
  const validation = validate(root); common.assert(validation.passed, validation.errors.join('; '));
  common.assert(!common.inside(output, root) && !common.inside(path.join(root, common.PLUGIN), output), 'Build output must not overlap source or workspace');
  const files = common.listPackage(root), manifestPath = path.join(output, common.BUILD_MANIFEST); let previous = null;
  if (fs.existsSync(output)) {
    const existing = common.walk(output);
    if (existing.length) {
      common.assert(fs.existsSync(manifestPath), 'Refusing to overwrite an unmanaged output directory'); previous = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      common.assert(previous.generator === 'opc-team-build' && Array.isArray(previous.files), 'Unrecognized build ownership manifest');
      const owned = new Map(previous.files.map(file => [common.portable(file.path), file.sha256]));
      for (const file of existing) { if (file.path === common.BUILD_MANIFEST) continue; common.assert(owned.has(file.path), 'Unmanaged output file is preserved: ' + file.path); common.assert(common.sha256(fs.readFileSync(file.absolute)) === owned.get(file.path), 'Locally modified output file is preserved: ' + file.path); }
    }
  }
  fs.mkdirSync(output, { recursive: true }); const targetNames = new Set(files.map(file => file.path));
  for (const file of files) { const destination = path.join(output, file.path); fs.mkdirSync(path.dirname(destination), { recursive: true }); if (!fs.existsSync(destination) || common.sha256(fs.readFileSync(destination)) !== common.sha256(file.bytes)) fs.writeFileSync(destination, file.bytes); common.assert(common.sha256(fs.readFileSync(destination)) === common.sha256(file.bytes), 'Build copy verification failed: ' + file.path); }
  if (previous) for (const file of previous.files) if (!targetNames.has(file.path)) { const absolute = path.join(output, common.portable(file.path)); if (fs.existsSync(absolute)) { common.assert(common.sha256(fs.readFileSync(absolute)) === file.sha256, 'Stale build file changed; preserved'); fs.unlinkSync(absolute); } }
  const manifest = { schemaVersion: 1, generator: 'opc-team-build', name: validation.name, version: validation.version, files: files.map(file => ({ path: file.path, bytes: file.bytes.length, sha256: common.sha256(file.bytes) })) };
  const encoded = JSON.stringify(manifest, null, 2) + '\n'; if (!fs.existsSync(manifestPath) || fs.readFileSync(manifestPath, 'utf8') !== encoded) fs.writeFileSync(manifestPath, encoded);
  return { action: 'built', output, name: manifest.name, version: manifest.version, files: manifest.files.length, manifest: manifestPath };
}
function main(argv) { if (argv.includes('--help')) return console.log('node scripts/build-plugin.cjs [--out DIRECTORY]'); common.assert(argv.length === 0 || (argv.length === 2 && argv[0] === '--out'), 'Unknown build arguments'); const result = build(argv.length ? { outDir: argv[1] } : {}); console.log(JSON.stringify(result, null, 2)); return result; }
module.exports = { build, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
