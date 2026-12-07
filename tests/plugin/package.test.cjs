'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const common = require('../../scripts/plugin-files.cjs');
const { validate } = require('../../scripts/validate-plugin.cjs');
const { build } = require('../../scripts/build-plugin.cjs');
const { pack, crc32, zip } = require('../../scripts/pack-plugin.cjs');
const temp = fs.realpathSync(os.tmpdir());
const root = fs.mkdtempSync(path.join(temp, 'opc-plugin-package-'));
let serial = 0;
function write(folder, relative, value) { const file = path.join(folder, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2)); }
function fixture() {
  const dir = path.join(root, 'workspace ' + (++serial)); fs.mkdirSync(dir);
  for (const relative of ['VERSION', 'package.json', 'LICENSE', '.agents/plugins/marketplace.json', 'plugins/opc-team/plugin.json', 'plugins/opc-team/.codex-plugin/plugin.json', 'plugins/opc-team/provenance.json', 'plugins/opc-team/assets/opc-team.svg']) write(dir, relative, fs.readFileSync(path.join(common.ROOT, relative)));
  write(dir, 'plugins/opc-team/skills/opc-team/SKILL.md', '---\nname: opc-team\ndescription: Synthetic package test workflow.\n---\n\n[Workflow](references/workflow.md)\n');
  write(dir, 'plugins/opc-team/skills/opc-team/references/workflow.md', '# Synthetic package fixture\nNo real agent work is claimed.\n');
  write(dir, 'plugins/opc-team/skills/opc-team/scripts/opc-sample.cjs', 'module.exports = 7;\n');
  write(dir, 'plugins/opc-team/skills/opc-setup/SKILL.md', '---\nname: opc-setup\ndescription: Synthetic read-only onboarding.\n---\n\nCheck the local environment.\n');
  return dir;
}
function snapshot(folder) { return Object.fromEntries(common.walk(folder).map(file => [file.path, { sha256: common.sha256(fs.readFileSync(file.absolute)), mtime: fs.statSync(file.absolute).mtimeMs }])); }
function assertReleaseMetadata(readOutput, dir) {
  assert.deepEqual(readOutput('LICENSE'), fs.readFileSync(path.join(dir, 'LICENSE')), 'The license bytes survive distribution unchanged');
  for (const relative of ['plugin.json', '.codex-plugin/plugin.json']) {
    assert.deepEqual(readOutput(relative), fs.readFileSync(path.join(dir, 'plugins/opc-team', relative)), 'Publisher and other manifest metadata survive distribution unchanged: ' + relative);
  }
}
function unzipStored(bytes) {
  const entries = new Map(); let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(bytes.readUInt16LE(offset + 8), 0, 'Package entries use the interoperable stored ZIP method');
    const flags = bytes.readUInt16LE(offset + 6), crc = bytes.readUInt32LE(offset + 14), size = bytes.readUInt32LE(offset + 18), nameLength = bytes.readUInt16LE(offset + 26), extra = bytes.readUInt16LE(offset + 28);
    assert.ok(flags & 0x800, 'ZIP paths are UTF-8');
    const name = bytes.subarray(offset + 30, offset + 30 + nameLength).toString('utf8'), start = offset + 30 + nameLength + extra, data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), crc, 'Actual archived bytes match the ZIP CRC'); assert.ok(!entries.has(name)); entries.set(name, data); offset = start + size;
  }
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50, 'Central directory exists');
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50, 'End-of-central-directory exists');
  assert.equal(bytes.readUInt16LE(bytes.length - 12), entries.size);
  return entries;
}
test.after(() => { assert.equal(path.dirname(root), temp); assert.ok(path.basename(root).startsWith('opc-plugin-package-')); fs.rmSync(root, { recursive: true, force: true }); });
test('local manifest and link validation is strictly read-only', () => {
  const dir = fixture(), before = snapshot(dir), result = validate(dir);
  assert.equal(result.passed, true, JSON.stringify(result)); assert.equal(result.skills, 2); assert.equal(result.localLinks, 1); assert.deepEqual(snapshot(dir), before);
  write(dir, 'plugins/opc-team/skills/opc-team/references/workflow.md', '[Escaping](../../../../../../outside.md)');
  assert.equal(validate(dir).passed, false);
});
test('versions, onboarding paths, hooks and release hygiene cannot silently drift', () => {
  for (const kind of ['version', 'provenance', 'onboarding', 'hook', 'fixture', 'avatar', 'personal', 'credential', 'missing-icon', 'unknown-asset']) {
    const dir = fixture(), file = path.join(dir, 'plugins/opc-team/plugin.json'), manifest = JSON.parse(fs.readFileSync(file));
    if (kind === 'version') { manifest.version = '9.9.9'; write(dir, 'plugins/opc-team/plugin.json', manifest); }
    if (kind === 'provenance') { const data = JSON.parse(fs.readFileSync(path.join(dir, 'plugins/opc-team/provenance.json'))); data.pluginVersion = '9.9.9'; write(dir, 'plugins/opc-team/provenance.json', data); }
    if (kind === 'onboarding') { manifest.extensions['com.openai'].onboardingSkill = './../outside.md'; write(dir, 'plugins/opc-team/plugin.json', manifest); }
    if (kind === 'hook') write(dir, 'plugins/opc-team/hooks/hooks.json', '{}');
    if (kind === 'fixture') write(dir, 'plugins/opc-team/skills/opc-team/scripts/opc-sample.test.cjs', 'module.exports = 1;');
    if (kind === 'avatar') write(dir, 'plugins/opc-team/skills/opc-team/assets/avatars/avatar.png', Buffer.from([137, 80, 78, 71]));
    if (kind === 'personal') write(dir, 'plugins/opc-team/skills/opc-team/references/workflow.md', 'Local path: C:/Users/fixture-user/private/file');
    if (kind === 'credential') write(dir, 'plugins/opc-team/skills/opc-team/references/workflow.md', 'Synthetic test token: ghp_' + 'a'.repeat(30));
    if (kind === 'missing-icon') fs.unlinkSync(path.join(dir, 'plugins/opc-team/assets/opc-team.svg'));
    if (kind === 'unknown-asset') write(dir, 'plugins/opc-team/assets/unknown.svg', '<svg/>');
    assert.equal(validate(dir).passed, false, kind);
  }
});
test('build copies only declared runtime files, hashes every copy and is repeatable', () => {
  const dir = fixture(), result = build({ root: dir });
  const manifest = JSON.parse(fs.readFileSync(result.manifest)); assert.equal(manifest.version, fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim());
  assert.equal(manifest.files.filter(file => file.path === 'assets/opc-team.svg').length, 1);
  for (const file of manifest.files) assert.equal(common.sha256(fs.readFileSync(path.join(result.output, file.path))), file.sha256);
  assertReleaseMetadata(relative => fs.readFileSync(path.join(result.output, relative)), dir);
  assert.ok(!manifest.files.some(file => /test|avatars|installer|marketplace/.test(file.path)));
  const before = snapshot(result.output); assert.equal(build({ root: dir }).files, result.files); assert.deepEqual(snapshot(result.output), before);
});
test('build preserves unknown or locally modified output files instead of recursive cleaning', () => {
  for (const kind of ['unknown', 'modified']) {
    const dir = fixture(), result = build({ root: dir }), target = path.join(result.output, kind === 'unknown' ? 'user-note.txt' : 'plugin.json'); fs.writeFileSync(target, 'Human content');
    const before = fs.readFileSync(target); assert.throws(() => build({ root: dir }), /preserved/); assert.deepEqual(fs.readFileSync(target), before);
  }
  const dir = fixture(), unmanaged = path.join(dir, 'dist/opc-team'); write(dir, 'dist/opc-team/sentinel.txt', 'Unmanaged human file');
  assert.throws(() => build({ root: dir }), /unmanaged/); assert.equal(fs.readFileSync(path.join(unmanaged, 'sentinel.txt'), 'utf8'), 'Unmanaged human file');
});
test('release sources and output ancestors refuse junction or symlink escapes', () => {
  const dir = fixture(), external = path.join(root, 'outside-' + (++serial)); fs.mkdirSync(external); fs.writeFileSync(path.join(external, 'secret.txt'), 'Outside marker');
  const link = path.join(dir, 'plugins/opc-team/skills/opc-team/references/alias'); fs.symlinkSync(external, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(validate(dir).passed, false); assert.throws(() => build({ root: dir }), /links|junctions/);
  const clean = fixture(), outAlias = path.join(clean, 'out-alias'); fs.symlinkSync(external, outAlias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => build({ root: clean, outDir: path.join(outAlias, 'new') }), /links|junctions/); assert.deepEqual(fs.readdirSync(external), ['secret.txt']);
});
test('ZIP contains one plugin root with actual bytes, CRCs and SHA256 checksums', () => {
  const dir = fixture(), result = pack({ root: dir }), bytes = fs.readFileSync(result.output), entries = unzipStored(bytes);
  assert.equal(common.sha256(bytes), result.sha256); assert.equal(fs.readFileSync(result.checksum, 'utf8').trim(), result.sha256 + '  ' + path.basename(result.output));
  assert.ok(entries.has('opc-team/plugin.json')); assert.ok(entries.has('opc-team/.codex-plugin/plugin.json')); assert.ok(entries.has('opc-team/skills/opc-team/SKILL.md')); assert.ok(entries.has('opc-team/BUILD-MANIFEST.json'));
  assert.ok(entries.has('opc-team/assets/opc-team.svg'));
  assertReleaseMetadata(relative => entries.get('opc-team/' + relative), dir);
  for (const name of entries.keys()) assert.ok(name.startsWith('opc-team/') && !name.includes('..') && !/avatars|test-helper|\.test\./.test(name));
  const manifest = JSON.parse(entries.get('opc-team/BUILD-MANIFEST.json').toString('utf8'));
  for (const entry of manifest.files) assert.equal(common.sha256(entries.get('opc-team/' + entry.path)), entry.sha256);
  const repeated = pack({ root: dir }); assert.equal(repeated.sha256, result.sha256);
  assert.throws(() => zip([{ path: '../escape', bytes: Buffer.from('bad') }]), /inside/);
});
test('system archive reader recognizes the generated ZIP', t => {
  const result = pack({ root: fixture() }), external = cp.spawnSync('tar', ['-tf', result.output], { encoding: 'utf8', windowsHide: true });
  if (external.error?.code === 'ENOENT') { t.skip('System tar reader is unavailable'); return; }
  assert.equal(external.status, 0, external.stderr); assert.match(external.stdout, /opc-team\/plugin\.json/); assert.match(external.stdout, /opc-team\/skills\/opc-team\/SKILL\.md/);
});
test('ZIP and checksum conflicts preserve existing human files', () => {
  const dir = fixture(), output = path.join(dir, 'dist/custom.zip'); write(dir, 'dist/custom.zip.sha256', 'Human checksum');
  assert.throws(() => pack({ root: dir, output }), /Checksum sidecar/); assert.equal(fs.existsSync(output), false); assert.equal(fs.readFileSync(output + '.sha256', 'utf8'), 'Human checksum');
});
test('portable archive paths reject backslashes, drive roots and NUL bytes', () => {
  for (const value of ['../escape', '/outside', 'C:/outside', 'part' + String.fromCharCode(92) + 'outside', 'bad' + String.fromCharCode(0) + 'name', 'assets/aux.txt', 'assets/trailing.', 'assets/colon:name']) assert.throws(() => common.portable(value), /path|inside/i);
  assert.throws(() => zip([{ path: 'opc-team/Plan.md', bytes: Buffer.from('one') }, { path: 'opc-team/plan.md', bytes: Buffer.from('two') }]), /colliding/);
});
test('hardlinked build output cannot overwrite a file outside the managed artifact', () => {
  const dir = fixture(), result = build({ root: dir }), original = path.join(result.output, 'plugin.json'), external = path.join(root, 'human-copy-' + (++serial));
  fs.linkSync(original, external); const before = fs.readFileSync(external); assert.throws(() => build({ root: dir }), /unlinked/); assert.deepEqual(fs.readFileSync(external), before);
});

function changeFixture(dir) {
  write(dir, 'plugins/opc-team/skills/opc-team/references/workflow.md', '# Updated synthetic fixture\nNo real agent work is claimed.\n');
  write(dir, 'plugins/opc-team/skills/opc-team/scripts/opc-sample.cjs', 'module.exports = 8;\n');
}
function buildMetadata(output, suffix) {
  return fs.readdirSync(path.dirname(output)).filter(name => name.startsWith('.opc-build-') && name.endsWith(suffix)).map(name => path.join(path.dirname(output), name));
}
function interruptedBuild(dir, afterRename) {
  const output = path.join(dir, 'dist/opc-team');
  const before = afterRename === 'audit' ? "if(String(from).endsWith('.tmp')&&String(to).endsWith('.audit.json'))process.exit(74);" : '';
  const after = afterRename === 'backup' ? "path.resolve(from)===output&&String(to).endsWith('.backup')" : afterRename === 'promotion' ? "String(from).endsWith('.stage')&&path.resolve(to)===output" : 'false';
  const script = "const fs=require('node:fs'),path=require('node:path');const {build}=require(" + JSON.stringify(require.resolve('../../scripts/build-plugin.cjs')) + ");const original=fs.renameSync;const output=" + JSON.stringify(output) + ";fs.renameSync=function(from,to){" + before + "const result=original.apply(this,arguments);if(" + after + ")process.exit(74);return result;};build({root:" + JSON.stringify(dir) + "});";
  const child = cp.spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  assert.equal(child.status, 74, child.stderr);
  return output;
}
test('staging write failures preserve the previous complete build and allow retry', () => {
  const dir = fixture(), first = build({ root: dir }), before = snapshot(first.output);
  changeFixture(dir);
  const original = fs.writeFileSync; let writes = 0;
  fs.writeFileSync = function(file, ...args) {
    if (typeof file === 'string' && file.includes('.stage' + path.sep) && ++writes === 2) throw new Error('Synthetic staging write interruption');
    return original.call(this, file, ...args);
  };
  try { assert.throws(() => build({ root: dir }), /Synthetic staging write interruption/); }
  finally { fs.writeFileSync = original; }
  assert.deepEqual(snapshot(first.output), before);
  assert.equal(buildMetadata(first.output, '.transaction.json').length, 0);
  assert.ok(buildMetadata(first.output, '.audit.json').some(file => JSON.parse(fs.readFileSync(file)).outcome === 'rolled-back'));
  build({ root: dir });
  assert.match(fs.readFileSync(path.join(first.output, 'skills/opc-team/scripts/opc-sample.cjs'), 'utf8'), /8/);
});
test('a failed first build can be retried without treating staging as user output', () => {
  const dir = fixture(), output = path.join(dir, 'dist/opc-team'), original = fs.writeFileSync;
  fs.writeFileSync = function(file, ...args) {
    if (typeof file === 'string' && file.includes('.stage' + path.sep)) throw new Error('Synthetic first write interruption');
    return original.call(this, file, ...args);
  };
  try { assert.throws(() => build({ root: dir }), /Synthetic first write interruption/); }
  finally { fs.writeFileSync = original; }
  assert.equal(fs.existsSync(output), false);
  assert.equal(build({ root: dir }).output, output);
});
test('a failed commit rename restores the old directory before returning the error', () => {
  const dir = fixture(), first = build({ root: dir }), before = snapshot(first.output), original = fs.renameSync;
  changeFixture(dir);
  fs.renameSync = function(from, to) {
    if (String(from).endsWith('.stage') && path.resolve(to) === first.output) throw new Error('Synthetic commit rename interruption');
    return original.apply(this, arguments);
  };
  try { assert.throws(() => build({ root: dir }), /Synthetic commit rename interruption/); }
  finally { fs.renameSync = original; }
  assert.deepEqual(snapshot(first.output), before);
  build({ root: dir });
});
test('process exit between directory renames is recovered before validating new sources', () => {
  const dir = fixture(), first = build({ root: dir }), before = snapshot(first.output);
  changeFixture(dir);
  const output = interruptedBuild(dir, 'backup');
  assert.equal(fs.existsSync(output), false);
  assert.equal(buildMetadata(output, '.transaction.json').length, 1);
  const version = fs.readFileSync(path.join(dir, 'VERSION'));
  write(dir, 'VERSION', 'invalid');
  assert.throws(() => build({ root: dir }), /semantic version/);
  assert.deepEqual(snapshot(output), before);
  assert.equal(buildMetadata(output, '.transaction.json').length, 0);
  write(dir, 'VERSION', version);
  build({ root: dir });
});
test('process exit after promotion is confirmed without rewriting the committed files', () => {
  const dir = fixture(); build({ root: dir }); changeFixture(dir);
  const output = interruptedBuild(dir, 'promotion'), before = snapshot(output);
  assert.equal(buildMetadata(output, '.transaction.json').length, 1);
  build({ root: dir });
  assert.deepEqual(snapshot(output), before);
  assert.equal(buildMetadata(output, '.transaction.json').length, 0);
  assert.equal(buildMetadata(output, '.backup').length, 0);
});
test('process exit before audit promotion does not let an old temporary file block recovery', () => {
  const dir = fixture(); build({ root: dir }); changeFixture(dir);
  const output = interruptedBuild(dir, 'audit'), before = snapshot(output);
  const temporary = buildMetadata(output, '.tmp');
  assert.equal(temporary.length, 1);
  const original = fs.readFileSync(temporary[0]);
  assert.equal(buildMetadata(output, '.transaction.json').length, 1);
  build({ root: dir });
  assert.deepEqual(snapshot(output), before);
  assert.deepEqual(fs.readFileSync(temporary[0]), original);
  assert.equal(buildMetadata(output, '.transaction.json').length, 0);
});
test('recovery preserves a manually modified backup and its unresolved transaction', () => {
  const dir = fixture(); build({ root: dir }); changeFixture(dir);
  const output = interruptedBuild(dir, 'backup'), backups = buildMetadata(output, '.backup');
  assert.equal(backups.length, 1);
  const protectedFile = path.join(backups[0], 'plugin.json'); fs.writeFileSync(protectedFile, 'Human recovery note');
  assert.throws(() => build({ root: dir }), /recovery conflicts|preserved/);
  assert.equal(fs.readFileSync(protectedFile, 'utf8'), 'Human recovery note');
  assert.equal(buildMetadata(output, '.transaction.json').length, 1);
  assert.equal(fs.existsSync(output), false);
});
test('another build cannot enter the output while staging holds its cooperative lock', () => {
  const dir = fixture(), original = fs.writeFileSync; let competitor;
  fs.writeFileSync = function(file, ...args) {
    if (!competitor && typeof file === 'string' && file.includes('.stage' + path.sep)) {
      const script = 'require(' + JSON.stringify(require.resolve('../../scripts/build-plugin.cjs')) + ').build({root:' + JSON.stringify(dir) + '})';
      competitor = cp.spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    }
    return original.call(this, file, ...args);
  };
  try { build({ root: dir }); } finally { fs.writeFileSync = original; }
  assert.equal(competitor.status, 1);
  assert.match(competitor.stderr, /Another update holds/);
});
