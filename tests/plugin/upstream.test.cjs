'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const { ROOT, PROVENANCE, audit, parse } = require('../../scripts/audit-upstream.cjs');
const script = require.resolve('../../scripts/audit-upstream.cjs');
const temp = fs.realpathSync(os.tmpdir());
const root = fs.mkdtempSync(path.join(temp, 'opc-upstream-audit-'));
let serial = 0;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function write(directory, relative, value) {
  const file = path.join(directory, relative); fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n');
}
function manifest(f) { return JSON.parse(fs.readFileSync(path.join(f.workspace, PROVENANCE), 'utf8')); }
function alter(f, change) { const value = manifest(f); change(value); write(f.workspace, PROVENANCE, value); }
function fixture() {
  const base = path.join(root, '夹具 with spaces ' + (++serial)), workspace = path.join(base, 'plugin workspace'), source = path.join(base, 'original upstream');
  fs.mkdirSync(workspace, { recursive: true }); fs.mkdirSync(source);
  const original = 'module.exports = 1;\n', adapted = 'module.exports = 2;\n';
  const files = [
    { path: 'skill/opc-team/scripts/core.cjs', upstreamSha256: hash(original), classification: 'ported', pluginPath: 'plugins/opc-team/skills/opc-team/scripts/core.cjs', reason: 'Keep original bytes.' },
    { path: 'skill/opc-team/scripts/relay.cjs', upstreamSha256: hash(original), classification: 'plugin-adapted', pluginPath: 'plugins/opc-team/skills/opc-team/scripts/relay.cjs', reason: 'Adapt plugin resource paths.' },
    { path: 'scripts/installer.cjs', upstreamSha256: hash(original), classification: 'excluded', reason: 'Do not ship a global installer.' }
  ];
  write(source, 'VERSION', '3.6.1\n');
  for (const entry of files) {
    write(source, entry.path, original);
    if (entry.pluginPath) write(workspace, entry.pluginPath, entry.classification === 'plugin-adapted' ? adapted : original);
  }
  write(workspace, PROVENANCE, { runtimeSourceVersion: '3.6.0', pluginVersion: '1.1.0', importedFiles: [{ path: 'scripts/core.cjs', upstreamSha256: hash('historical original bytes') }], reviewedUpstream: { version: '3.6.1', importedRoot: 'skill/opc-team', versionFile: { path: 'VERSION', upstreamSha256: hash('3.6.1\n') }, files } });
  return { base, workspace, source };
}
function snapshot(directory) {
  const result = {};
  function visit(current, relative) {
    const info = fs.lstatSync(current);
    if (info.isSymbolicLink()) result[relative] = { link: fs.readlinkSync(current), mtime: info.mtimeMs };
    else if (info.isDirectory()) { result[relative] = { directory: true, mtime: info.mtimeMs }; for (const name of fs.readdirSync(current).sort()) visit(path.join(current, name), relative + '/' + name); }
    else result[relative] = { sha256: hash(fs.readFileSync(current)), mtime: info.mtimeMs };
  }
  visit(directory, '.'); return result;
}
const inspect = f => audit({ root: f.workspace, source: f.source });
function cli(args, cwd = root, entry = script) { return cp.spawnSync(process.execPath, [entry, ...args], { cwd, encoding: 'utf8', windowsHide: true, timeout: 15000 }); }
test.after(() => { assert.equal(path.dirname(root), temp); assert.ok(path.basename(root).startsWith('opc-upstream-audit-')); fs.rmSync(root, { recursive: true, force: true }); });
test('fixed 3.6.1 review keeps all 19 original 3.6.0 import records and both hash meanings', () => {
  const value = JSON.parse(fs.readFileSync(path.join(ROOT, PROVENANCE), 'utf8'));
  assert.equal(value.runtimeSourceVersion, '3.6.0'); assert.equal(value.importedFiles.length, 19);
  assert.equal(hash(JSON.stringify(value.importedFiles)), '60aec59354b15f39ef3def9b5b80ab23e58ebb8e934ccfe5c334702cae655f5a');
  assert.equal(value.pluginVersion, fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim()); assert.equal(value.reviewedUpstream.version, '3.6.1');
  assert.equal(value.reviewedUpstream.versionFile.path, 'VERSION');
  assert.match(value.hashMeaning, /originals before plugin adaptation/); assert.match(value.reviewedUpstream.hashMeaning, /original upstream bytes/);
  for (const relative of ['scripts/opc-relay.cjs', 'scripts/opc-relay.test.cjs']) assert.ok(value.reviewedUpstream.files.some(entry => entry.path === 'skill/opc-team/' + relative && entry.classification === 'plugin-adapted'));
  for (const entry of value.reviewedUpstream.files) assert.ok(!Object.hasOwn(entry, 'pluginSha256'), 'Final concurrent output hashes do not enter provenance');
  const history = value.importedFiles.find(entry => entry.path === 'SKILL.md'), reviewed = value.reviewedUpstream.files.find(entry => entry.path === 'skill/opc-team/SKILL.md');
  assert.notEqual(reviewed.upstreamSha256, history.upstreamSha256, 'A new review does not overwrite the older import hash');
});
test('matching review distinguishes originals, registered adaptations and exclusions with no writes', () => {
  const f = fixture(), before = snapshot(f.base), result = inspect(f);
  assert.equal(result.passed, true, JSON.stringify(result)); assert.equal(result.sourceVersion, '3.6.1');
  assert.deepEqual(result.counts, { ported: 1, 'plugin-adapted': 1, excluded: 1 });
  assert.equal(result.historicalImportVersion, '3.6.0'); assert.equal(result.historicalImportFiles, 1);
  assert.deepEqual(result.files.map(file => file.plugin), ['matches-upstream', 'registered-adaptation', 'intentionally-excluded']);
  if (process.platform === 'win32') assert.equal(audit({ root: f.workspace.toUpperCase(), source: f.source.toUpperCase() }).passed, true, 'Windows path case aliases keep their native meaning');
  assert.deepEqual(snapshot(f.base), before, 'Bytes, directory membership and mtimes stay unchanged');
});
test('missing VERSION, wrong versions and byte-only VERSION drift return failure and CLI nonzero', () => {
  for (const kind of ['missing', 'wrong-version', 'changed-bytes']) {
    const f = fixture(), file = path.join(f.source, 'VERSION');
    if (kind === 'missing') fs.unlinkSync(file); else fs.writeFileSync(file, kind === 'wrong-version' ? '3.6.2\n' : '3.6.1\r\n');
    const before = snapshot(f.base), result = inspect(f); assert.equal(result.passed, false, kind);
    assert.ok(result.errors.some(error => error.path === 'VERSION'));
    const child = cli(['--source', f.source, '--root', f.workspace]); assert.equal(child.status, 1, child.stderr); assert.equal(JSON.parse(child.stdout).passed, false);
    assert.deepEqual(snapshot(f.base), before);
  }
});
test('missing or changed pinned source files fail even when classified as adapted or excluded', () => {
  for (const index of [0, 1, 2]) for (const kind of ['missing', 'changed']) {
    const f = fixture(), entry = manifest(f).reviewedUpstream.files[index], file = path.join(f.source, entry.path);
    if (kind === 'missing') fs.unlinkSync(file); else fs.appendFileSync(file, '// upstream drift\n');
    const before = snapshot(f.base), result = inspect(f); assert.equal(result.passed, false);
    assert.ok(result.errors.some(error => error.path === entry.path && error.code === (kind === 'missing' ? 'upstream-read' : 'upstream-drift'))); assert.deepEqual(snapshot(f.base), before);
  }
});
test('unregistered plugin differences fail until an explicit explained adaptation is registered', () => {
  const f = fixture(), value = manifest(f), entry = value.reviewedUpstream.files[0];
  fs.appendFileSync(path.join(f.workspace, entry.pluginPath), '// plugin change\n');
  assert.equal(inspect(f).passed, false); assert.ok(inspect(f).errors.some(error => error.code === 'unregistered-difference'));
  alter(f, p => { p.reviewedUpstream.files[0].classification = 'plugin-adapted'; p.reviewedUpstream.files[0].reason = 'Register an explicit plugin path adjustment.'; });
  const before = snapshot(f.base), result = inspect(f); assert.equal(result.passed, true, JSON.stringify(result)); assert.equal(result.files[0].plugin, 'registered-adaptation'); assert.deepEqual(snapshot(f.base), before);
  assert.deepEqual(manifest(f).importedFiles, value.importedFiles);
});
test('missing plugin targets and malformed or unregistered classifications cannot pass', () => {
  for (const kind of ['target', 'classification', 'reason', 'history', 'hash', 'duplicate-source', 'duplicate-target', 'excluded-target', 'json']) {
    const f = fixture();
    if (kind === 'target') fs.unlinkSync(path.join(f.workspace, manifest(f).reviewedUpstream.files[1].pluginPath));
    else if (kind === 'json') write(f.workspace, PROVENANCE, '{invalid');
    else alter(f, p => {
      const entry = p.reviewedUpstream.files[1];
      if (kind === 'classification') entry.classification = 'assumed-adapted';
      if (kind === 'reason') entry.reason = '';
      if (kind === 'history') p.importedFiles[0].path = 'scripts/not-reviewed.cjs';
      if (kind === 'hash') entry.upstreamSha256 = 'not-a-hash';
      if (kind === 'duplicate-source') p.reviewedUpstream.files.push({ ...entry, path: entry.path.toUpperCase() });
      if (kind === 'duplicate-target') entry.pluginPath = p.reviewedUpstream.files[0].pluginPath;
      if (kind === 'excluded-target') p.reviewedUpstream.files[2].pluginPath = 'forged.cjs';
    });
    const before = snapshot(f.base); assert.equal(inspect(f).passed, false, kind); assert.deepEqual(snapshot(f.base), before);
  }
});
test('relative traversal, absolute paths, Windows aliases and malformed inputs fail closed', () => {
  const badPaths = ['../outside.cjs', '/outside.cjs', 'C:/outside.cjs', 'scripts\\outside.cjs', 'scripts/./outside.cjs', 'scripts/../outside.cjs', 'scripts/aux.txt', 'scripts/trailing.', 'scripts/stream:secret', 'scripts/' + String.fromCharCode(0)];
  for (const key of ['path', 'pluginPath']) for (const value of badPaths) {
    const f = fixture(); alter(f, p => { p.reviewedUpstream.files[0][key] = value; }); assert.equal(inspect(f).passed, false, key + ':' + value);
  }
  for (const value of [undefined, null, '', ' ', 7, true, 'bad' + String.fromCharCode(0)]) assert.equal(audit({ source: value }).passed, false);
  assert.equal(audit({ source: root, unexpected: true }).passed, false);
  for (const args of [[], ['--source'], ['--source', '--root'], ['--source', 'x', '--source', 'y'], ['--root', 'x'], ['--unknown', 'x'], ['--help', '--source', 'x']]) assert.throws(() => parse(args));
  assert.deepEqual(parse(['--source', 'source', '--root', 'plugin']), { source: 'source', root: 'plugin' });
});
test('directory junctions and hardlinked sources cannot escape the selected roots', t => {
  const f = fixture(), alias = path.join(f.base, 'source alias'), outside = path.join(f.base, 'outside'); fs.mkdirSync(outside); write(outside, 'marker.txt', 'External marker');
  try { fs.symlinkSync(f.source, alias, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('Directory link creation is unavailable on this platform'); return; } throw error; }
  const before = snapshot(f.base); assert.equal(audit({ root: f.workspace, source: alias }).passed, false); assert.deepEqual(snapshot(f.base), before);
  const nested = path.join(f.source, 'skill/opc-team/scripts'), moved = path.join(f.base, 'external scripts'); fs.renameSync(nested, moved); fs.symlinkSync(moved, nested, process.platform === 'win32' ? 'junction' : 'dir');
  const linked = snapshot(f.base); assert.equal(inspect(f).passed, false); assert.deepEqual(snapshot(f.base), linked);
  const g = fixture(), target = path.join(g.source, 'VERSION'), external = path.join(g.base, 'shared VERSION'); fs.linkSync(target, external);
  const hardlinked = snapshot(g.base); assert.equal(inspect(g).passed, false); assert.match(JSON.stringify(inspect(g).errors), /unlinked/); assert.deepEqual(snapshot(g.base), hardlinked);
});
test('plugin and provenance ancestors cannot be replaced by links', t => {
  const f = fixture(), original = path.join(f.workspace, 'plugins'), external = path.join(f.base, 'external plugin files'); fs.renameSync(original, external);
  try { fs.symlinkSync(external, original, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('Directory link creation is unavailable on this platform'); return; } throw error; }
  const before = snapshot(f.base); assert.equal(inspect(f).passed, false); assert.deepEqual(snapshot(f.base), before);
});
test('CLI derives its default workspace from its script location regardless of cwd', () => {
  const f = fixture(), localScript = path.join(f.workspace, 'scripts/audit-upstream.cjs'); write(f.workspace, 'scripts/audit-upstream.cjs', fs.readFileSync(script));
  const before = snapshot(f.base), child = cli(['--source', f.source], root, localScript);
  assert.equal(child.status, 0, child.stderr); assert.equal(JSON.parse(child.stdout).passed, true); assert.deepEqual(snapshot(f.base), before);
  assert.equal(cli(['--help'], root, localScript).status, 0);
  const missing = cli([], root, localScript); assert.equal(missing.status, 1); assert.match(missing.stderr, /explicit --source/);
  assert.equal(path.resolve(ROOT), path.resolve(__dirname, '../..'));
});
