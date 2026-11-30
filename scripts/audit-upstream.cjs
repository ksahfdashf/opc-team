#!/usr/bin/env node
'use strict';
// Development-only, read-only comparison. Runtime never loads an upstream checkout.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');
const ROOT = path.resolve(__dirname, '..');
const PROVENANCE = 'plugins/opc-team/provenance.json';
const SHA256 = /^[a-f0-9]{64}$/;
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
function assert(ok, message) { if (!ok) throw new Error(message); }
function portable(value) {
  assert(typeof value === 'string' && value && !value.includes('\\') && !path.posix.isAbsolute(value) && !/^[A-Za-z]:/.test(value), 'Expected a portable relative path');
  assert(value.split('/').every(part => part && part !== '.' && part !== '..' && !/[<>:"|?*\x00-\x1f\x7f]/.test(part) && !/[. ]$/.test(part) && !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part)), 'Path must stay inside its root without reserved components: ' + value);
  return value;
}
function ancestors(file) {
  for (let current = file; ;) {
    const info = fs.lstatSync(current);
    assert(!info.isSymbolicLink(), 'Symbolic links/junctions are not allowed: ' + current);
    const parent = path.dirname(current); if (parent === current) break; current = parent;
  }
}
function directory(value, label) {
  assert(typeof value === 'string' && value.trim() && !/[\x00-\x1f\x7f]/.test(value), label + ' must be an explicit nonempty directory');
  let absolute = path.resolve(value);
  // Accept macOS OS-owned aliases; links below them still fail closed.
  if (process.platform === 'darwin') for (const prefix of ['/tmp', '/var', '/etc']) {
    if (absolute === prefix || absolute.startsWith(prefix + '/')) {
      const real = fs.realpathSync(prefix); if (real === '/private' + prefix) absolute = real + absolute.slice(prefix.length); break;
    }
  }
  ancestors(absolute);
  assert(fs.lstatSync(absolute).isDirectory(), label + ' must be a real directory');
  return absolute;
}
function readSafe(root, relative) {
  portable(relative);
  const file = path.resolve(root, ...relative.split('/')), within = path.relative(root, file);
  assert(within && !path.isAbsolute(within) && within !== '..' && !within.startsWith('..' + path.sep), 'File must stay inside its root');
  ancestors(file);
  const before = fs.lstatSync(file);
  assert(before.isFile() && before.nlink === 1, 'Only unlinked regular files may be audited: ' + relative);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd);
    assert(opened.isFile() && opened.nlink === 1 && opened.dev === before.dev && opened.ino === before.ino, 'File changed while opening: ' + relative);
    const bytes = fs.readFileSync(fd), after = fs.lstatSync(file);
    ancestors(file);
    assert(!after.isSymbolicLink() && after.nlink === 1 && after.dev === opened.dev && after.ino === opened.ino && after.size === opened.size && after.mtimeMs === opened.mtimeMs && path.relative(fs.realpathSync(file), file) === '', 'File changed while reading: ' + relative);
    return bytes;
  } finally { fs.closeSync(fd); }
}
function decode(bytes) { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
function validateProvenance(value) {
  assert(value && typeof value === 'object' && !Array.isArray(value), 'Provenance must be an object');
  assert(typeof value.runtimeSourceVersion === 'string' && Array.isArray(value.importedFiles) && value.importedFiles.length, 'Original import history is required');
  const baseline = value.reviewedUpstream;
  assert(baseline && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(baseline.version), 'A fixed reviewed upstream version is required');
  assert(baseline.versionFile?.path === 'VERSION' && SHA256.test(baseline.versionFile.upstreamSha256), 'The VERSION original bytes must be pinned');
  portable(baseline.importedRoot);
  assert(Array.isArray(baseline.files) && baseline.files.length, 'Reviewed upstream files are required');
  const sources = new Set(), targets = new Set(), history = new Set();
  const key = file => file.normalize('NFC').toLowerCase();
  for (const entry of baseline.files) {
    portable(entry.path);
    assert(key(entry.path) !== 'version' && !sources.has(key(entry.path)), 'Duplicate/colliding upstream file: ' + entry.path); sources.add(key(entry.path));
    assert(SHA256.test(entry.upstreamSha256), 'Original upstream SHA-256 is required: ' + entry.path);
    assert(['ported', 'plugin-adapted', 'excluded'].includes(entry.classification), 'Unregistered classification: ' + entry.path);
    assert(typeof entry.reason === 'string' && entry.reason.trim(), 'Classification reason is required: ' + entry.path);
    if (entry.classification === 'excluded') assert(!Object.hasOwn(entry, 'pluginPath'), 'Excluded upstream files cannot declare a plugin target: ' + entry.path);
    else {
      portable(entry.pluginPath);
      assert(!targets.has(key(entry.pluginPath)), 'Duplicate/colliding plugin target: ' + entry.pluginPath); targets.add(key(entry.pluginPath));
    }
  }
  for (const entry of value.importedFiles) {
    portable(entry.path);
    assert(SHA256.test(entry.upstreamSha256) && !history.has(key(entry.path)), 'Original import history is malformed: ' + entry.path); history.add(key(entry.path));
    assert(sources.has(key(baseline.importedRoot + '/' + entry.path)), 'Imported file is missing from reviewed classifications: ' + entry.path);
  }
  return baseline;
}
function audit(options = {}) {
  const result = { schemaVersion: 1, check: 'Read-only development upstream audit; adapted output integrity belongs to the build manifest and ZIP checksum', passed: false, reviewedVersion: null, sourceVersion: null, historicalImportVersion: null, historicalImportFiles: 0, files: [], errors: [] };
  const fail = (code, file, error) => result.errors.push({ code, path: file, message: error.message || String(error) });
  let root, source, provenance, baseline;
  try {
    assert(options && typeof options === 'object' && !Array.isArray(options), 'Audit options must be an object');
    assert(Object.keys(options).every(key => ['root', 'source'].includes(key)), 'Unknown audit option');
    source = directory(options.source, 'source');
    root = directory(options.root === undefined ? ROOT : options.root, 'root');
    provenance = JSON.parse(decode(readSafe(root, PROVENANCE)));
    baseline = validateProvenance(provenance);
    result.reviewedVersion = baseline.version; result.historicalImportVersion = provenance.runtimeSourceVersion; result.historicalImportFiles = provenance.importedFiles.length;
  } catch (error) { fail('input-or-provenance', PROVENANCE, error); return result; }
  try {
    const bytes = readSafe(source, baseline.versionFile.path);
    result.sourceVersion = decode(bytes).trim();
    if (result.sourceVersion !== baseline.version) fail('upstream-version', 'VERSION', new Error('Expected reviewed version ' + baseline.version + ', found ' + result.sourceVersion));
    if (sha256(bytes) !== baseline.versionFile.upstreamSha256) fail('upstream-drift', 'VERSION', new Error('VERSION bytes differ from the fixed review baseline'));
  } catch (error) { fail('upstream-read', 'VERSION', error); }
  for (const entry of baseline.files) {
    const item = { path: entry.path, classification: entry.classification, upstream: 'unread', plugin: entry.classification === 'excluded' ? 'intentionally-excluded' : 'unread' };
    if (entry.pluginPath) item.pluginPath = entry.pluginPath;
    try {
      const bytes = readSafe(source, entry.path); item.upstream = sha256(bytes) === entry.upstreamSha256 ? 'matches-baseline' : 'drift';
      if (item.upstream === 'drift') fail('upstream-drift', entry.path, new Error('Original upstream bytes differ from the fixed review baseline'));
    } catch (error) { fail('upstream-read', entry.path, error); }
    if (entry.classification !== 'excluded') try {
      const same = sha256(readSafe(root, entry.pluginPath)) === entry.upstreamSha256;
      item.plugin = same ? 'matches-upstream' : entry.classification === 'plugin-adapted' ? 'registered-adaptation' : 'unregistered-difference';
      if (item.plugin === 'unregistered-difference') fail('unregistered-difference', entry.pluginPath, new Error('Plugin bytes differ from a ported original without a registered adaptation'));
    } catch (error) { fail('plugin-read', entry.pluginPath, error); }
    result.files.push(item);
  }
  result.counts = Object.fromEntries(['ported', 'plugin-adapted', 'excluded'].map(kind => [kind, baseline.files.filter(file => file.classification === kind).length]));
  result.passed = result.errors.length === 0;
  return result;
}
function parse(args) {
  assert(Array.isArray(args) && args.every(value => typeof value === 'string'), 'Arguments must be strings');
  if (args.length === 1 && args[0] === '--help') return { help: true };
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]; assert(['--source', '--root'].includes(flag), 'Unknown option: ' + flag);
    assert(i + 1 < args.length && !args[i + 1].startsWith('--'), 'Missing value for ' + flag);
    const name = flag.slice(2); assert(!Object.hasOwn(options, name), 'Duplicate option: ' + flag); options[name] = args[++i];
  }
  assert(Object.hasOwn(options, 'source'), 'An explicit --source directory is required');
  return options;
}
function main(args) {
  const options = parse(args);
  if (options.help) { console.log('node scripts/audit-upstream.cjs --source UPSTREAM_ROOT [--root PLUGIN_WORKSPACE]\nDevelopment-only and read-only. Published runtime does not need the upstream checkout.'); return; }
  const result = audit(options); console.log(JSON.stringify(result, null, 2)); if (!result.passed) process.exitCode = 1; return result;
}
module.exports = { ROOT, PROVENANCE, audit, parse, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
