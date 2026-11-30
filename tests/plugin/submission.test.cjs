'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const common = require('../../scripts/plugin-files.cjs');
const { validate, selectConfiguration } = require('../../scripts/validate-plugin.cjs');
const { inspectSvg, validateSubmission } = require('../../scripts/validate-submission.cjs');
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'opc-submission-')); let serial = 0;
const read = (dir, relative) => JSON.parse(fs.readFileSync(path.join(dir, relative), 'utf8'));
function write(dir, relative, value) { const file = path.join(dir, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n'); }
const portable = 'plugins/opc-team/plugin.json', compatibility = 'plugins/opc-team/.codex-plugin/plugin.json';
function change(dir, modify) { const a = read(dir, portable), b = read(dir, compatibility); modify(a, b, a.extensions?.['com.openai']); write(dir, portable, a); write(dir, compatibility, b); }
function fixture(publisher = true) {
  const dir = path.join(root, 'fixture ' + (++serial)); fs.mkdirSync(dir);
  for (const file of ['VERSION', 'package.json', 'LICENSE', '.agents/plugins/marketplace.json', portable, compatibility, 'plugins/opc-team/provenance.json', 'plugins/opc-team/assets/opc-team.svg']) write(dir, file, fs.readFileSync(path.join(common.ROOT, file)));
  for (const name of ['opc-team', 'opc-setup']) write(dir, 'plugins/opc-team/skills/' + name + '/SKILL.md', '---\nname: ' + name + '\ndescription: Synthetic submission fixture only.\n---\n');
  change(dir, (a, b, inline) => {
    // Test-only synthetic identity. It is never written into the actual plugin.
    if (publisher) { a.author = b.author = { name: 'Fixture Publisher' }; inline.interface.developerName = b.interface.developerName = 'Fixture Publisher'; }
    else { delete a.author; delete b.author; delete inline.interface.developerName; delete b.interface.developerName; }
  }); return dir;
}
function messages(result) { return result.errors.map(item => item.field + ': ' + item.message).join('\n'); }
function snapshot(dir) { return common.walk(dir).map(file => [file.path, common.sha256(fs.readFileSync(file.absolute)), fs.statSync(file.absolute).mtimeMs]); }
function bothInterfaces(dir, modify) { change(dir, (a, b, inline) => { modify(inline.interface); modify(b.interface); }); }
function expectFailure(dir, expression, profile = 'public') { const result = validateSubmission(dir, { profile }); assert.equal(result.passed, false); assert.equal(result.status, 'not-ready'); assert.match(messages(result), expression); return result; }
test.after(() => { assert.equal(path.dirname(root), fs.realpathSync(os.tmpdir())); assert.ok(path.basename(root).startsWith('opc-submission-')); fs.rmSync(root, { recursive: true, force: true }); });

test('complete skills-only public fixture passes read-only without MCP URLs, cases or video', () => {
  const dir = fixture(), before = snapshot(dir), result = validateSubmission(dir);
  assert.equal(result.passed, true, messages(result)); assert.equal(result.profile, 'public'); assert.equal(result.configurationSource, 'inline');
  assert.deepEqual(result.icons, ['assets/opc-team.svg']); assert.deepEqual(snapshot(dir), before);
  assert.equal(validateSubmission(dir, { profile: 'codex' }).passed, true);
});
test('missing real publisher stays locally buildable but explicitly fails public and Codex readiness', () => {
  const dir = fixture(false); assert.equal(validate(dir).passed, true);
  const result = expectFailure(dir, /compatibility.author.name/);
  assert.ok(result.errors.some(item => item.field === 'selected.interface.developerName'));
  assert.ok(result.errors.some(item => item.field === 'compatibility.interface.developerName'));
  expectFailure(dir, /compatibility.author.name/, 'codex');
});
test('publisher and listing placeholders cannot be passed off as public readiness', () => {
  for (const value of ['REPLACE_WITH_VERIFIED_PUBLISHER', 'TODO', 'Your Company', '   ']) {
    const dir = fixture(); change(dir, (a, b, inline) => { a.author.name = b.author.name = value; inline.interface.developerName = b.interface.developerName = value; });
    expectFailure(dir, /placeholder|nonempty/);
  }
});
test('modern onboarding, historical onboarding and non-merging fallback are explicit', () => {
  const modern = fixture(); assert.equal(validate(modern).passed, true);
  const old = fixture(); change(old, (a, b) => { b.onboardingSkill = b.extensions['com.openai'].onboardingSkill; delete b.extensions['com.openai'].onboardingSkill; });
  assert.equal(validate(old).passed, true); assert.equal(validateSubmission(old).passed, true);
  const conflict = fixture(); change(conflict, (a, b) => { b.onboardingSkill = './skills/opc-team/SKILL.md'; }); expectFailure(conflict, /Conflicting compatibility onboarding/);
  const fallback = fixture(); change(fallback, a => { delete a.extensions['com.openai']; });
  const selected = validateSubmission(fallback); assert.equal(selected.passed, true, messages(selected)); assert.equal(selected.configurationSource, 'compatibility');
  const noMerge = fixture(); change(noMerge, (a, b, inline) => { delete inline.requires_local_executor; });
  const result = expectFailure(noMerge, /selected.requires_local_executor/); assert.equal(result.configurationSource, 'inline');
  const empty = selectConfiguration({ extensions: { 'com.openai': {} } }, { interface: { displayName: 'Fallback' }, requires_local_executor: true });
  assert.deepEqual(empty.selected, {}); assert.equal(empty.source, 'inline');
  for (const value of [null, [], true]) assert.throws(() => selectConfiguration({ extensions: value }, {}), /extensions must be an object/);
});
test('desktop flags must be true booleans on both selected and compatibility settings', () => {
  for (const value of [false, 'true', 1, null]) {
    const dir = fixture(); change(dir, (a, b, inline) => { inline.requires_local_executor = b.requires_local_executor = value; });
    expectFailure(dir, /requires_local_executor/);
  }
  const missing = fixture(); change(missing, (a, b) => { delete b.requires_local_executor; }); expectFailure(missing, /requires_local_executor/);
});
test('interfaces cannot diverge and Codex requires capabilities and both icons', () => {
  const mismatch = fixture(); change(mismatch, (a, b) => { b.interface.shortDescription = 'Different text'; }); expectFailure(mismatch, /settings must match/);
  for (const field of ['capabilities', 'composerIcon', 'logo']) {
    const dir = fixture(); bothInterfaces(dir, ui => { delete ui[field]; }); expectFailure(dir, new RegExp(field));
  }
  const empty = fixture(); bothInterfaces(empty, ui => { ui.capabilities = []; }); assert.equal(validateSubmission(empty).passed, true);
});
test('metadata types, exact lengths, control characters and prompt limits are enforced', () => {
  const cases = [
    ['displayName', 4], ['displayName', 'x'.repeat(31)], ['shortDescription', 'x'.repeat(31)],
    ['longDescription', 'x'.repeat(4001)], ['developerName', 'x'.repeat(81)], ['category', false],
    ['capabilities', 'Review'], ['capabilities', Array(21).fill('Review')], ['capabilities', ['x'.repeat(121)]], ['capabilities', [3]],
    ['defaultPrompt', ['one', 'two', 'three', 'four']], ['defaultPrompt', 'x'.repeat(129)],
    ['shortDescription', 'line\nbreak'], ['longDescription', 'text\twith tab'], ['brandColor', 'blue']
  ];
  for (const [field, value] of cases) { const dir = fixture(); bothInterfaces(dir, ui => { ui[field] = value; }); expectFailure(dir, new RegExp(field)); }
  const author = fixture(); change(author, (a, b) => { b.author.name = 'x'.repeat(121); }); expectFailure(author, /author.name/);
  const valid = fixture(); bothInterfaces(valid, ui => { ui.defaultPrompt = 'x'.repeat(128); ui.longDescription = 'First line\nSecond line'; }); assert.equal(validateSubmission(valid).passed, true);
});
test('optional listing URLs are validated if supplied and cannot embed credentials', () => {
  for (const value of ['http://example.invalid/support', 'https://user:secret@example.invalid/support', 7]) {
    const dir = fixture(); bothInterfaces(dir, ui => { ui.supportURL = value; }); expectFailure(dir, /supportURL/);
  }
});
test('icon paths must resolve to the one declared original packaged asset', () => {
  for (const value of ['./../outside.svg', './assets/missing.svg', 'https://example.invalid/icon.svg', 7]) {
    const dir = fixture(); bothInterfaces(dir, ui => { ui.logo = value; }); expectFailure(dir, /logo|package/);
  }
  const missing = fixture(); fs.unlinkSync(path.join(missing, 'plugins/opc-team/assets/opc-team.svg')); expectFailure(missing, /included package file|ENOENT/);
  const unknown = fixture(); write(unknown, 'plugins/opc-team/assets/unknown.svg', '<svg/>'); expectFailure(unknown, /whitelist/);
});
test('inert SVG parser rejects unsafe markup, malformed XML, external content and invalid geometry', () => {
  const safe = fs.readFileSync(path.join(common.ROOT, 'plugins/opc-team/assets/opc-team.svg'), 'utf8'); assert.equal(inspectSvg(Buffer.from(safe)).format, 'svg');
  const cases = [
    safe.replace('<rect', '<script'), safe.replace('<rect ', '<rect onload="alert(1)" '), safe.replace('<rect ', '<image href="https://example.invalid/a" '),
    safe.replace('fill="#FFFFFF"', 'fill="url(https://example.invalid/a)"'), safe.replace('<svg ', '<svg xmlns:xlink="http://www.w3.org/1999/xlink" '),
    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///private">]>' + safe, '<?xml version="1.0"?>' + safe,
    safe.replace('width="64"', 'width="32"'), safe.replace('height="64"', 'height="60"'), safe.replace('0 0 64 64', '0 0 64 60'),
    safe.replace('</svg>', ''), safe + '<svg viewBox="0 0 64 64"/>', safe.replace('rx="14"', 'rx="14" rx="14"'), safe.replace('rx="14"', 'rx=14'),
    safe.replace('<path ', 'unparsed<path ')
  ];
  for (const value of cases) assert.throws(() => inspectSvg(Buffer.from(value)), /SVG/);
  assert.throws(() => inspectSvg(Buffer.alloc(5 * 1024 * 1024 + 1)), /5 MiB/);
  assert.throws(() => inspectSvg(Buffer.from([0xff, 0xfe])), /UTF-8/);
  const dir = fixture(); write(dir, 'plugins/opc-team/assets/opc-team.svg', safe.replace('<rect ', '<rect onload="alert(1)" ')); expectFailure(dir, /unsafe/);
});
test('SVG namespace and actual numeric grammar reject QA-COMP-001 false positives', () => {
  const start = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">', end = '</svg>';
  const invalid = [
    "<svg width='64' height='64'><rect width='64' height='64' fill='#fff'/></svg>",
    start + "<path d='M' fill='#fff'/>" + end,
    start + "<rect width='e' height='64' fill='#fff'/>" + end,
    start + "<rect width='1e309' height='64' fill='#fff'/>" + end,
    start + "<rect width='1 2' height='64' fill='#fff'/>" + end,
    start + "<rect width='-1' height='64' fill='#fff'/>" + end,
    start + "<polyline points='0 0 10' stroke='#fff'/>" + end,
    start + "<polygon points='0 0 10 10' fill='#fff'/>" + end,
    start + "<polyline points='0 0 1e309 10' stroke='#fff'/>" + end,
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 e e'/>",
    start + "<path d='M0' fill='#fff'/>" + end,
    start + "<path d='M0 0L1' fill='#fff'/>" + end,
    start + "<path d='M0 0H' fill='#fff'/>" + end,
    start + "<path d='M0 0Z1' fill='#fff'/>" + end,
    start + "<path d='L0 0' fill='#fff'/>" + end,
    start + "<path d='M0 0L1e309 0' fill='#fff'/>" + end,
    start + "<path d='M0 0C0 0 1 1 2 2' fill='#fff'/>" + end,
    start + "<path d='M0 0L1.2.3' fill='#fff'/>" + end,
    start + "<path d='M0,,0' fill='#fff'/>" + end
  ];
  for (const source of invalid) assert.throws(() => inspectSvg(Buffer.from(source)), /SVG/, source);
  const valid = start + "<path d='M1 2 3 4l5-6 7 8H10 20v1 2Z' fill='#fff'/>" +
    "<polyline points='0,0 32,32 64,0' stroke='#fff'/><rect x='-1e1' y='.5' width='64' height='64' fill='#fff'/>" + end;
  assert.equal(inspectSvg(Buffer.from(valid)).format, 'svg');
});
test('icon validation never reads through a linked asset ancestor', () => {
  const dir = fixture(), assets = path.join(dir, 'plugins/opc-team/assets'), outside = path.join(root, 'external-assets-' + (++serial));
  fs.mkdirSync(outside); const external = path.join(outside, 'opc-team.svg'); fs.writeFileSync(external, 'External content is not an icon input');
  fs.rmSync(assets, { recursive: true }); fs.symlinkSync(outside, assets, process.platform === 'win32' ? 'junction' : 'dir');
  const original = fs.readFileSync; let escapedReads = 0;
  fs.readFileSync = function(file, ...args) {
    if (typeof file === 'string') { try { if (fs.realpathSync(file) === fs.realpathSync(external)) escapedReads++; } catch (_) { /* Missing paths are checked by the validator. */ } }
    return original.call(this, file, ...args);
  };
  try { expectFailure(dir, /links|junctions/); } finally { fs.readFileSync = original; }
  assert.equal(escapedReads, 0); assert.equal(fs.readFileSync(external, 'utf8'), 'External content is not an icon input');
});
test('publication translations keep their own type and length constraints', () => {
  const dir = fixture(); change(dir, (a, b, inline) => { inline.publication.translations['zh-CN'].subtitle = b.extensions['com.openai'].publication.translations['zh-CN'].subtitle = '中'.repeat(31); });
  expectFailure(dir, /translations.zh-CN.subtitle/);
  const malformed = fixture(); change(malformed, (a, b, inline) => { inline.publication.translations = false; }); expectFailure(malformed, /translations/);
});
test('public package cannot smuggle lifecycle hooks, app references or MCP declarations', () => {
  for (const key of ['hooks', 'apps', 'mcpServers']) { const dir = fixture(); change(dir, (a, b, inline) => { inline[key] = false; }); expectFailure(dir, new RegExp(key)); }
});
test('CLI public check uses a real nonzero exit and rejects unsupported arguments', () => {
  const script = path.join(common.ROOT, 'scripts/validate-submission.cjs');
  const run = args => cp.spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  const good = run(['--root', fixture(), '--profile', 'public']); assert.equal(good.status, 0, good.stderr + good.stdout); assert.equal(JSON.parse(good.stdout).passed, true);
  const pending = run(['--root', fixture(false)]); assert.equal(pending.status, 1); assert.equal(JSON.parse(pending.stdout).passed, false);
  const invalid = run(['--profile', 'warning']); assert.equal(invalid.status, 1); assert.match(invalid.stderr, /Unknown submission profile/);
  for (const args of [['--allow-pending'], ['--profile'], ['--root', fixture(), '--root', fixture()]]) { const result = run(args); assert.equal(result.status, 1); assert.match(result.stderr, /arguments/); }
});
