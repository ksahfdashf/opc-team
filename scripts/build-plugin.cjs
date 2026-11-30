#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const common = require('./plugin-files.cjs');
const { validate } = require('./validate-plugin.cjs');
const locks = require('../plugins/opc-team/skills/opc-team/scripts/opc-lock.cjs');
const hash = bytes => common.sha256(bytes);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sort = files => files.sort((a, b) => a.path.localeCompare(b.path, 'en'));

function tree(directory) {
  common.safeOutput(directory);
  if (!fs.existsSync(directory)) return null;
  return sort(common.walk(directory).map(file => ({ path: file.path, sha256: hash(fs.readFileSync(file.absolute)) })));
}
function sameTree(directory, expected) { return equal(tree(directory), expected); }
function ordinaryFile(file) {
  common.safeOutput(file);
  const info = fs.lstatSync(file);
  common.assert(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= 1024 * 1024, 'Build transaction metadata must be an ordinary unlinked file');
  return fs.readFileSync(file, 'utf8');
}
function layout(output, token) {
  const parent = path.dirname(output);
  const key = hash(Buffer.from(process.platform === 'win32' ? output.toLowerCase() : output)).slice(0, 16);
  const prefix = '.opc-build-' + key;
  return { parent, lock: prefix + '.lock', journal: path.join(parent, prefix + '.transaction.json'),
    stage: path.join(parent, prefix + '-' + token + '.stage'), backup: path.join(parent, prefix + '-' + token + '.backup'),
    audit: path.join(parent, prefix + '-' + token + '.audit.json') };
}
function atomicMetadata(file, text, token) {
  // A process may exit after fsync but before rename. A fresh temporary name
  // lets the next owner complete the same journal without deleting that evidence.
  const temporary = common.safeOutput(file + '.' + token + '.' + crypto.randomBytes(8).toString('hex') + '.tmp');
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(fd, text, 'utf8'); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    common.safeOutput(file);
    common.assert(!fs.existsSync(file), 'Build transaction metadata already exists; preserved');
    fs.renameSync(temporary, file);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}
function snapshotValid(value) {
  if (value === null) return true;
  if (!Array.isArray(value)) return false;
  const names = new Set();
  return value.every(file => {
    if (!file || typeof file.path !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256 || '')) return false;
    common.portable(file.path);
    const key = file.path.normalize('NFC').toLowerCase();
    if (names.has(key)) return false; names.add(key); return true;
  });
}
function readTransaction(output) {
  const location = layout(output, '');
  if (!fs.existsSync(location.journal)) return null;
  const raw = ordinaryFile(location.journal), intent = JSON.parse(raw);
  common.assert(intent.schemaVersion === 1 && intent.generator === 'opc-team-build-transaction' && intent.output === output && /^[a-f0-9]{48}$/.test(intent.token || '') && snapshotValid(intent.before) && Array.isArray(intent.after) && snapshotValid(intent.after), 'Invalid build transaction; metadata and artifacts preserved');
  return { intent, raw, location: layout(output, intent.token) };
}
function finishTransaction(transaction, outcome) {
  const { intent, raw, location } = transaction;
  if (fs.existsSync(location.audit)) {
    const existing = JSON.parse(ordinaryFile(location.audit));
    common.assert(equal(existing.intent, intent) && existing.outcome === outcome, 'Conflicting build recovery audit; preserved');
  } else atomicMetadata(location.audit, JSON.stringify({ schemaVersion: 1, intent, outcome, finishedAt: new Date().toISOString() }, null, 2) + '\n', intent.token);
  common.assert(ordinaryFile(location.journal) === raw, 'Build transaction changed before completion; preserved');
  fs.unlinkSync(location.journal);
}
function removeExact(directory, expected) {
  // Never recursively clean an unrecognized, changed or linked directory.
  try {
    if (expected !== null && sameTree(directory, expected)) {
      common.assert(path.dirname(directory) === path.dirname(common.safeOutput(directory)) && /^\.opc-build-[a-f0-9]{16}-[a-f0-9]{48}\.(?:stage|backup)$/.test(path.basename(directory)), 'Invalid transaction cleanup target');
      fs.rmSync(directory, { recursive: true });
    }
  } catch (_) { /* A completed artifact remains usable; preserve cleanup failures for inspection. */ }
}
function recoverTransaction(output) {
  const transaction = readTransaction(output);
  if (!transaction) return;
  const { intent, location } = transaction;
  const current = tree(output), previous = tree(location.backup);
  if (equal(current, intent.after)) {
    common.assert(previous === null || equal(previous, intent.before), 'Recovery backup changed; preserved');
    finishTransaction(transaction, 'committed');
    removeExact(location.backup, intent.before); removeExact(location.stage, intent.after);
    return;
  }
  if (current === null && previous !== null && equal(previous, intent.before)) {
    // Windows cannot rename over a nonempty directory. Restore the complete old
    // directory if the process stopped between the two commit renames.
    fs.renameSync(location.backup, output);
  } else common.assert(equal(current, intent.before) && previous === null, 'Build recovery conflicts with changed or unknown output; all artifacts preserved');
  finishTransaction(transaction, 'rolled-back');
  // Incomplete staging directories are retained with their immutable audit.
  removeExact(location.stage, intent.after);
}
function acquireBuildLock(parent, name) {
  try { return locks.acquire(parent, name, { purpose: 'transactional plugin build' }); }
  catch (error) {
    const diagnosis = locks.doctor(parent, name);
    if (!diagnosis.recoverable || diagnosis.status !== 'stale') throw error;
    locks.recover(parent, name, { pid: diagnosis.owner.pid, processStart: diagnosis.owner.processStart, token: diagnosis.owner.token, reason: 'Resume a plugin build after its recorded owner stopped' });
    return locks.acquire(parent, name, { purpose: 'resume transactional plugin build' });
  }
}
function inspectOutput(output) {
  const existing = tree(output);
  if (!existing || !existing.length) return existing;
  const manifestPath = path.join(output, common.BUILD_MANIFEST);
  common.assert(fs.existsSync(manifestPath), 'Refusing to overwrite an unmanaged output directory');
  const previous = JSON.parse(ordinaryFile(manifestPath));
  common.assert(previous.generator === 'opc-team-build' && Array.isArray(previous.files), 'Unrecognized build ownership manifest');
  const owned = new Map(previous.files.map(file => [common.portable(file.path), file.sha256]));
  for (const file of existing) {
    if (file.path === common.BUILD_MANIFEST) continue;
    common.assert(owned.has(file.path), 'Unmanaged output file is preserved: ' + file.path);
    common.assert(file.sha256 === owned.get(file.path), 'Locally modified output file is preserved: ' + file.path);
  }
  return existing;
}
function build(options = {}) {
  const root = path.resolve(options.root || common.ROOT), output = common.safeOutput(options.outDir || path.join(root, 'dist/opc-team'));
  common.assert(!common.inside(output, root) && !common.inside(path.join(root, common.PLUGIN), output), 'Build output must not overlap source or workspace');
  const location = layout(output, crypto.randomBytes(24).toString('hex'));
  fs.mkdirSync(location.parent, { recursive: true });
  const release = acquireBuildLock(location.parent, location.lock);
  let transaction;
  try {
    recoverTransaction(output);
    const validation = validate(root); common.assert(validation.passed, validation.errors.join('; '));
    const files = common.listPackage(root);
    const manifest = { schemaVersion: 1, generator: 'opc-team-build', name: validation.name, version: validation.version, files: files.map(file => ({ path: file.path, bytes: file.bytes.length, sha256: hash(file.bytes) })) };
    const encoded = JSON.stringify(manifest, null, 2) + '\n';
    const artifact = [...files, { path: common.BUILD_MANIFEST, bytes: Buffer.from(encoded) }];
    const after = sort(artifact.map(file => ({ path: file.path, sha256: hash(file.bytes) }))), before = inspectOutput(output);
    const result = { action: 'built', output, name: manifest.name, version: manifest.version, files: manifest.files.length, manifest: path.join(output, common.BUILD_MANIFEST) };
    if (equal(before, after)) return result; // Do not touch mtimes on repeat builds.
    const token = path.basename(location.stage).match(/-([a-f0-9]{48})\.stage$/)[1];
    const intent = { schemaVersion: 1, generator: 'opc-team-build-transaction', output, token, before, after, createdAt: new Date().toISOString() };
    const raw = JSON.stringify(intent, null, 2) + '\n';
    atomicMetadata(location.journal, raw, token);
    transaction = { intent, raw, location };
    fs.mkdirSync(location.stage);
    for (const file of artifact) {
      const destination = path.join(location.stage, file.path);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, file.bytes, { flag: 'wx' });
    }
    common.assert(sameTree(location.stage, after), 'Build staging verification failed; original output preserved');
    common.assert(sameTree(output, before), 'Output changed during staging; preserved');
    common.safeOutput(output); common.safeOutput(location.backup);
    if (before !== null) fs.renameSync(output, location.backup);
    fs.renameSync(location.stage, output);
    common.assert(sameTree(output, after), 'Committed output verification failed; recovery metadata retained');
    finishTransaction(transaction, 'committed'); transaction = null;
    removeExact(location.backup, before);
    return result;
  } catch (error) {
    if (transaction) {
      try { recoverTransaction(output); }
      catch (recovery) { error.message += '; recovery deferred: ' + recovery.message; }
    }
    throw error;
  } finally { release(); }
}
function main(argv) { if (argv.includes('--help')) return console.log('node scripts/build-plugin.cjs [--out DIRECTORY]'); common.assert(argv.length === 0 || (argv.length === 2 && argv[0] === '--out'), 'Unknown build arguments'); const result = build(argv.length ? { outDir: argv[1] } : {}); console.log(JSON.stringify(result, null, 2)); return result; }
module.exports = { build, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
