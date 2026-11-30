'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const PLUGIN = 'plugins/opc-team';
const BUILD_MANIFEST = 'BUILD-MANIFEST.json';
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function assert(ok, message) { if (!ok) throw new Error(message); }
function inside(root, file) { const rel = path.relative(root, file); return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep); }
function safeOutput(file) {
  let absolute = path.resolve(file);
  if (process.platform === 'darwin') for (const prefix of ['/tmp', '/var', '/etc']) {
    if (absolute === prefix || absolute.startsWith(prefix + '/')) { const expected = '/private' + prefix; if (fs.realpathSync(prefix) === expected) absolute = expected + absolute.slice(prefix.length); break; }
  }
  let current = absolute;
  while (true) { let info = null; try { info = fs.lstatSync(current); } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; } if (info) assert(!info.isSymbolicLink(), 'Output may not traverse symbolic links/junctions: ' + current); const parent = path.dirname(current); if (parent === current) break; current = parent; }
  return absolute;
}
function portable(relative) {
  assert(typeof relative === 'string' && relative && !relative.includes('\\') && !relative.includes('\0'), 'Invalid portable path');
  assert(!path.posix.isAbsolute(relative) && !/^[A-Za-z]:/.test(relative) && relative.split('/').every(part => part && part !== '.' && part !== '..'), 'Path must stay inside the package: ' + relative);
  assert(relative.split('/').every(part => !/[<>:"|?*\x00-\x1f]/.test(part) && !/[. ]$/.test(part) && !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part)), 'Path is not portable to Windows/macOS: ' + relative);
  return relative;
}
function walk(directory) {
  const files = [];
  assert(fs.lstatSync(directory).isDirectory() && !fs.lstatSync(directory).isSymbolicLink(), 'Package root must be a real directory');
  function visit(folder) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      const absolute = path.join(folder, entry.name), info = fs.lstatSync(absolute);
      assert(!info.isSymbolicLink(), 'Symbolic links/junctions may not enter a release: ' + absolute);
      if (info.isDirectory()) visit(absolute);
      else { assert(info.isFile() && info.nlink === 1, 'Only unlinked regular package files are supported'); files.push({ absolute, path: path.relative(directory, absolute).split(path.sep).join('/') }); }
    }
  }
  visit(directory); return files;
}
function allowed(relative) {
  if (['plugin.json', '.codex-plugin/plugin.json', 'provenance.json', 'LICENSE', 'assets/opc-team.svg'].includes(relative)) return true;
  if (!/^skills\/[a-z0-9-]+\//.test(relative)) return false;
  const inner = relative.split('/').slice(2).join('/');
  return inner === 'SKILL.md' || inner === 'agents/openai.yaml' ||
    /^references\/(?:[a-zA-Z0-9_-]+\/)*[^/]+\.md$/.test(inner) ||
    /^scripts\/opc-[a-z0-9-]+\.cjs$/.test(inner) || inner === 'assets/speech/speech.html';
}
function listPackage(root = ROOT) {
  root = path.resolve(root); const plugin = path.join(root, PLUGIN), list = walk(plugin);
  const names = new Set();
  for (const file of list) {
    portable(file.path); const key = file.path.normalize('NFC').toLowerCase(); assert(!names.has(key), 'Case/Unicode-colliding release path: ' + file.path); names.add(key);
    assert(allowed(file.path) && !/\.test\.|test-helper|(?:^|\/)avatars(?:\/|$)|(?:^|\/)opc-installation\.cjs$/i.test(file.path), 'File is outside the release whitelist: ' + file.path);
  }
  const result = list.map(file => ({ ...file, bytes: fs.readFileSync(file.absolute) }));
  if (!result.some(file => file.path === 'LICENSE') && fs.existsSync(path.join(root, 'LICENSE'))) {
    const file = path.join(root, 'LICENSE'), info = fs.lstatSync(file); assert(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'LICENSE must be an unlinked regular file');
    result.push({ absolute: file, path: 'LICENSE', bytes: fs.readFileSync(file) });
  }
  return result.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}
module.exports = { ROOT, PLUGIN, BUILD_MANIFEST, sha256, assert, inside, safeOutput, portable, walk, allowed, listPackage };
