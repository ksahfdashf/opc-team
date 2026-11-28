'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const TEST_TEMP = require('node:fs').realpathSync(require('node:os').tmpdir());
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const state = require(RUNTIME_SCRIPTS + '/opc-state.cjs'), quality = require(RUNTIME_SCRIPTS + '/opc-quality.cjs'), review = require(RUNTIME_SCRIPTS + '/opc-plan-review.cjs');
const root = fs.mkdtempSync(path.join(TEST_TEMP, 'opc-proposal-review-'));
let n = 0, serial = 0;
test.after(() => { assert.equal(path.dirname(path.resolve(root)), path.resolve(TEST_TEMP)); assert.ok(path.basename(root).startsWith('opc-proposal-review-')); fs.rmSync(root, { recursive: true, force: true }); });
function fixture({ profile = 'standard', mode = 'build', initialized = true } = {}) {
  const project = path.join(root, 'project-' + (++n)); fs.mkdirSync(project);
  const d = state.initTask(project, { '--title': 'Proposal gate fixture', '--goal': 'Test synthetic evidence only', '--id': 'fixture', '--mode': mode, '--quality-profile': profile }).taskDir;
  fs.writeFileSync(path.join(d, 'proposal.md'), '# Synthetic proposal\nBuild a tested addition function.\n');
  if (!fs.existsSync(path.join(d, 'quality.json'))) quality.init(d, { '--profile': profile });
  quality.setRequirement(d, { '--id': 'AC-001', '--summary': 'Addition returns correct result' });
  if (initialized) review.init(d, { '--plan': 'proposal.md', '--author-agent': 'runtime-author-001', '--author-context': 'runtime-author-context-001' });
  return { d, project };
}
function spec(d, value) { const file = 'spec-' + (++serial) + '.json'; fs.writeFileSync(path.join(d, file), JSON.stringify(value)); return { '--spec': file }; }
function report(d, label) { const file = 'report-' + (++serial) + '.md'; fs.writeFileSync(path.join(d, file), '# Synthetic fixture evidence\n' + label + '\nNot a real agent or live acceptance claim.\n'); return file; }
function record(d, role, override = {}) {
  const s = { id: 'REVIEW-' + String(++serial).padStart(3, '0'), role, agentId: 'runtime-child-' + role, contextId: 'runtime-context-' + role, verdict: 'pass', reportFile: report(d, role), summary: 'Synthetic independent ' + role + ' review', basis: ['Candidate and AC-001 fixture inspected'], findings: [], ...override };
  return review.recordReview(d, spec(d, s)).record;
}
function all(d, override = {}) { return ['product', 'architect', 'engineer', 'qa'].map(role => record(d, role, override)); }
function finding(overrides = {}) { return { id: 'ISSUE-' + String(++serial).padStart(3, '0'), severity: 'major', ref: 'AC-001', evidence: 'AC-001 lacks a failure-state flow', requestedChange: 'Define failure states and acceptance conditions', owner: 'product', ...overrides }; }
function close(d, origin, f, override = {}) {
  return review.recheck(d, spec(d, { id: 'RECHECK-' + String(++serial).padStart(3, '0'), issueId: f.id, agentId: origin.agentId, contextId: origin.contextId, verdict: 'resolved', reportFile: report(d, 'Original reviewer rechecked changed failure flow'), summary: 'Compared changed flow against AC-001', basis: ['Updated candidate inspected against original finding'], rationale: 'Candidate now defines failure states and matching acceptance conditions', ...override }));
}
function revise(d, text = 'Define observable failure states and AC-001 acceptance.') { fs.appendFileSync(path.join(d, 'proposal.md'), '\n' + text); }
function raw(d) { return fs.readFileSync(path.join(d, 'plan-review.json'), 'utf8'); }

test('missing ledger rejects build and plan candidates read-only, review mode is exempt', () => {
  for (const mode of ['build', 'plan']) { const { d } = fixture({ initialized: false, mode }); const before = fs.readdirSync(d); const x = review.check(d, { plan: 'proposal.md' }); assert.equal(x.passed, false); assert.ok(x.details.some(e => e.code === 'SOURCE_MISSING')); assert.deepEqual(fs.readdirSync(d), before); assert.match(x.fingerprint, /^[a-f0-9]{64}$/); }
  const { d } = fixture({ initialized: false, mode: 'review' }); assert.equal(review.check(d).exempt, true); assert.equal(review.check(d).passed, true);
});
test('four real-identity perspectives can pass with no invented conflict or finding quota', () => {
  for (const profile of ['light', 'standard']) { const { d } = fixture({ profile }); assert.equal(review.check(d).passed, false); all(d); const x = review.check(d); assert.equal(x.passed, true, JSON.stringify(x.errors)); assert.equal(x.correctionRounds, 0); }
});
test('strict profile requires two independent reviewers per perspective', () => {
  const { d } = fixture({ profile: 'strict' }); all(d); assert.equal(review.check(d).passed, false);
  for (const role of ['product', 'architect', 'engineer', 'qa']) record(d, role, { agentId: 'runtime-child-second-' + role, contextId: 'runtime-context-second-' + role });
  assert.equal(review.check(d).passed, true);
});
test('author, shared agent, shared context, role labels, and duplicate findings reject atomically', () => {
  for (const change of [{ agentId: 'runtime-author-001' }, { contextId: 'runtime-author-context-001' }, { agentId: 'runtime-child-product' }, { contextId: 'runtime-context-product' }, { agentId: 'qa' }]) { const { d } = fixture(); record(d, 'product'); const before = raw(d); assert.throws(() => record(d, 'qa', change), /author|perspectives|contexts|runtime identity/); assert.equal(raw(d), before); }
  const { d } = fixture(); const f = finding(); record(d, 'product', { verdict: 'revise', findings: [f] }); assert.throws(() => record(d, 'qa', { verdict: 'revise', findings: [f] }), /unique/);
});
test('review and report identities are immutable and nonpassing reviews require actionable findings', () => {
  const { d } = fixture(); const r = record(d, 'product');
  assert.throws(() => record(d, 'product', { id: r.id }), /already exists/);
  assert.throws(() => record(d, 'qa', { reportFile: r.report.file }), /reused/);
  assert.throws(() => record(d, 'qa', { verdict: 'revise' }), /actionable/);
  assert.throws(() => record(d, 'qa', { basis: [] }), /basis/);
});
test('candidate, semantic requirements, requirement document and report bytes bind freshness', () => {
  for (const target of ['proposal', 'semantic', 'document', 'report']) {
    const { d } = fixture(); const records = all(d); const before = review.check(d); assert.equal(before.passed, true);
    if (target === 'proposal') revise(d);
    if (target === 'semantic') { const file = path.join(d, 'quality.json'), q = JSON.parse(fs.readFileSync(file)); q.requirements[0].summary += ' and errors'; fs.writeFileSync(file, JSON.stringify(q)); }
    if (target === 'document') fs.appendFileSync(path.join(d, 'requirements.md'), '\nNew user flow');
    if (target === 'report') fs.appendFileSync(path.join(d, records[0].report.file), '\nEdited report');
    const after = review.check(d); assert.equal(after.passed, false, target); assert.notEqual(after.fingerprint, before.fingerprint, target);
  }
});
test('later mapping changes do not invalidate semantic candidate or approval fingerprint', () => {
  const { d } = fixture(); all(d); const before = review.check(d);
  const p = path.join(d, 'quality.json'), q = JSON.parse(fs.readFileSync(p)); q.requirements[0].files = ['src/later.cjs']; q.requirements[0].checkIds = ['CHECK-009']; q.requirements[0].architectureId = 'ARCH-002'; fs.writeFileSync(p, JSON.stringify(q));
  const after = review.check(d); assert.equal(after.passed, true); assert.equal(after.fingerprint, before.fingerprint);
});
test('preapproval revise -> actual plan change -> original reviewer recheck -> full ratification', () => {
  const { d } = fixture(); const f = finding({ sourceReturnId: 'RETURN-001' }); const original = record(d, 'product', { verdict: 'revise', findings: [f] });
  for (const role of ['architect', 'engineer', 'qa']) record(d, role);
  assert.equal(review.check(d).passed, false); assert.throws(() => close(d, original, f), /actual changes/);
  revise(d); assert.throws(() => close(d, original, f, { agentId: 'runtime-owner-other' }), /original reviewer/); assert.throws(() => close(d, original, f, { contextId: 'runtime-other-context' }), /original reviewer/);
  close(d, original, f); assert.equal(review.resolvedIssue(d, f.id).issue.sourceReturnId, 'RETURN-001'); assert.equal(review.resolvedIssue(d, f.id).issue.owner, 'product');
  assert.equal(review.check(d).passed, false, 'Recheck alone does not ratify four perspectives');
  all(d); assert.equal(review.check(d).passed, true); assert.equal(review.check(d).correctionRounds, 1);
  assert.equal(state.readTask(d).task.approval.status, 'pending');
});
test('later revision reopens resolved finding until original reviewer confirms current candidate', () => {
  const { d } = fixture(); const f = finding(), original = record(d, 'product', { verdict: 'revise', findings: [f] }); revise(d); close(d, original, f); all(d); assert.equal(review.check(d).passed, true);
  revise(d, 'Refine user-visible retry behavior.'); all(d); assert.equal(review.check(d).passed, false); assert.throws(() => review.resolvedIssue(d, f.id), /stale/); close(d, original, f); assert.equal(review.check(d).passed, true);
});
test('unresolved blocking or major findings cannot be bypassed by a later passing role review', () => {
  for (const severity of ['blocking', 'major']) { const { d } = fixture(); const f = finding({ severity }); record(d, 'product', { verdict: 'block', findings: [f] }); all(d); const x = review.check(d); assert.equal(x.passed, false); assert.ok(x.details.some(e => e.issueId === f.id)); }
});
test('minor acceptance needs written original-reviewer disposition, not owner completion', () => {
  const { d } = fixture(); const f = finding({ severity: 'minor' }), original = record(d, 'product', { findings: [f] });
  for (const role of ['architect', 'engineer', 'qa']) record(d, role); assert.equal(review.check(d).passed, false);
  assert.throws(() => close(d, original, f), /actual changes/); assert.throws(() => close(d, original, f, { disposition: 'accept-minor', rationale: '' }), /rationale/);
  close(d, original, f, { disposition: 'accept-minor', rationale: 'Minor wording ambiguity accepted because AC-001 already defines the observable result.' }); assert.equal(review.check(d).passed, true);
});
test('three global correction rounds count changed candidates, not parallel findings; fourth escalates persistently', () => {
  const { d } = fixture(); const origins = [];
  for (const role of ['product', 'architect', 'engineer', 'qa']) { const f = finding(); origins.push({ f, r: record(d, role, { verdict: 'revise', findings: [f] }) }); }
  assert.equal(review.check(d).correctionRounds, 0);
  for (let i = 0; i < 3; i++) { revise(d, 'Correction iteration ' + i); for (const x of origins) close(d, x.r, x.f); all(d); assert.equal(review.check(d).passed, true); assert.equal(review.check(d).correctionRounds, i + 1); }
  revise(d, 'Fourth correction'); assert.throws(() => close(d, origins[0].r, origins[0].f), /exhausted/); assert.equal(review.readLedger(d).status, 'blocked-review'); assert.equal(review.check(d).passed, false); assert.throws(() => record(d, 'product'), /blocked-review/); assert.throws(() => review.init(d, { '--author-agent': 'runtime-reset' }), /already exists/);
});
test('unsafe absolute, traversal, report alias and symlink paths never execute or write outside task', t => {
  const { d } = fixture(); const outside = path.join(root, 'outside.md'); fs.writeFileSync(outside, 'Outside immutable');
  for (const reportFile of [outside, '../outside.md', 'C:\\outside.md', 'proposal.md', 'quality.json', 'task.json']) assert.throws(() => record(d, 'product', { reportFile }), /relative|traversal|separate/);
  const link = path.join(d, 'linked.md'); try { fs.symlinkSync(outside, link, 'file'); } catch (e) { t.diagnostic('Symlink creation unavailable: ' + e.code); return; }
  assert.throws(() => record(d, 'product', { reportFile: 'linked.md' }), /links|junctions/); assert.equal(fs.readFileSync(outside, 'utf8'), 'Outside immutable');
});
test('check is read-only, malformed sources produce structured errors, and lock blocks writes', () => {
  const { d } = fixture(); all(d); const before = raw(d), names = fs.readdirSync(d), stamp = fs.statSync(path.join(d, 'plan-review.json')).mtimeMs;
  const x = review.check(d); assert.equal(x.passed, true); assert.equal(raw(d), before); assert.equal(fs.statSync(path.join(d, 'plan-review.json')).mtimeMs, stamp); assert.deepEqual(fs.readdirSync(d), names);
  fs.writeFileSync(path.join(d, '.opc-plan-review.lock'), 'Another writer'); assert.throws(() => record(d, 'qa'), /holds/); fs.unlinkSync(path.join(d, '.opc-plan-review.lock'));
  fs.writeFileSync(path.join(d, 'plan-review.json'), '{malformed'); const invalid = review.check(d); assert.equal(invalid.passed, false); assert.ok(invalid.details.every(e => e.code && e.message));
});
test('CLI preapproval operations never evaluate arbitrary command properties', () => {
  const { d } = fixture(); const marker = path.join(d, 'must-not-exist'); const s = { id: 'REVIEW-9999', role: 'product', agentId: 'runtime-child-product', contextId: 'runtime-context-product', verdict: 'pass', reportFile: report(d, 'CLI fixture'), summary: 'CLI test fixture', basis: ['Synthetic only'], findings: [], command: [process.execPath, '-e', 'require("node:fs").writeFileSync(' + JSON.stringify(marker) + ',"bad")'] };
  const args = spec(d, s); const result = cp.spawnSync(process.execPath, [path.join(RUNTIME_SCRIPTS, 'opc-plan-review.cjs'), 'record-review', d, '--spec', args['--spec']], { encoding: 'utf8' }); assert.equal(result.status, 0, result.stderr); assert.equal(fs.existsSync(marker), false); assert.equal(JSON.parse(result.stdout).action, 'review-recorded');
});
test('legacy director-owned findings remain migratable and resolvedIssue validates every source and profile', () => {
  const { d } = fixture(); const f = finding({ owner: 'director', sourceReturnId: 'RETURN-001' });
  const origin = record(d, 'qa', { verdict: 'revise', findings: [f] }); revise(d); close(d, origin, f); const records = all(d);
  assert.equal(review.resolvedIssue(d, f.id).issue.owner, 'director');
  const changed = path.join(d, records.find(r => r.role === 'engineer').report.file), saved = fs.readFileSync(changed);
  fs.appendFileSync(changed, '\nUnrelated historical report mutation'); assert.throws(() => review.resolvedIssue(d, f.id), /report changed/); fs.writeFileSync(changed, saved);
  const qualityFile = path.join(d, 'quality.json'), q = JSON.parse(fs.readFileSync(qualityFile)); q.profile = 'light'; fs.writeFileSync(qualityFile, JSON.stringify(q)); assert.throws(() => review.resolvedIssue(d, f.id), /profile changed/);
});
test('Windows case aliases cannot reuse or masquerade as separate immutable sources', { skip: process.platform !== 'win32' }, () => {
  const { d } = fixture(); const r = record(d, 'product');
  assert.throws(() => record(d, 'qa', { reportFile: r.report.file.toUpperCase() }), /reused/);
  assert.throws(() => record(d, 'qa', { reportFile: 'PROPOSAL.MD' }), /separate/);
});
test('directory junction traversal and dangling links reject without reading outside sources', t => {
  const { d } = fixture(); const target = path.join(root, 'junction-target-' + (++serial)); fs.mkdirSync(target); fs.writeFileSync(path.join(target, 'report.md'), 'External evidence');
  const link = path.join(d, 'junction');
  try { fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir'); } catch (e) { t.skip('OS cannot create test junction: ' + e.code); return; }
  assert.throws(() => record(d, 'product', { reportFile: 'junction/report.md' }), /links|junctions/);
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(root, 'does-not-exist'), path.join(d, 'dangling.md'));
    assert.throws(() => record(d, 'qa', { reportFile: 'dangling.md' }), /links|junctions/);
  }
});
test('raw ledger whitespace changes its approval fingerprint while read-only semantic gate still passes', () => {
  const { d } = fixture(); all(d); const before = review.check(d);
  fs.appendFileSync(path.join(d, 'plan-review.json'), '\n'); const after = review.check(d);
  assert.equal(after.passed, true); assert.notEqual(after.fingerprint, before.fingerprint);
});
