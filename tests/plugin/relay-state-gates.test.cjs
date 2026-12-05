'use strict';
// Synthetic local integration fixtures, not a native-client delivery test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const scripts = path.join(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const state = require(path.join(scripts, 'opc-state.cjs'));
const quality = require(path.join(scripts, 'opc-quality.cjs'));
const control = require(path.join(scripts, 'opc-relay-control.cjs'));
const legacy = require(path.join(scripts, 'opc-relay.cjs'));
const { seedReviews } = require('../core/opc-plan-review.test-helper.cjs');
const temporaryRoot = fs.realpathSync(os.tmpdir());
const root = fs.mkdtempSync(path.join(temporaryRoot, 'opc-relay-state-gates-'));
let serial = 0;
function fixture(mode = 'review') {
  const project = path.join(root, 'project-' + (++serial)); fs.mkdirSync(project);
  return state.initTask(project, { '--id': 'relay-gate', '--title': 'Synthetic relay lifecycle fixture', '--goal': 'Verify presentation gates separately from business QA', '--mode': mode }).taskDir;
}
function snapshot(d) {
  return Object.fromEntries(fs.readdirSync(d).filter(f => fs.statSync(path.join(d, f)).isFile()).sort().map(f => {
    const p = path.join(d, f); return [f, { hash: crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), mtime: fs.statSync(p).mtimeMs }];
  }));
}
function assignment(d, id = 'QA-1', phase = 'intake') {
  control.registerAssignment(d, { assignmentId: id, phase, role: 'qa' });
  control.bindAssignment(d, { assignmentId: id, agentId: 'synthetic-qa-agent', name: '沈岚' });
}
function report(d, id = 'QA-1', phase = 'intake', sourceEventId = 'synthetic-public-1') {
  const result = control.recordPublicEvent(d, { assignmentId: id, sourceEventId, phase, public: true, text: '本段是合成测试中的成员公开原文，不代表真实业务验收。' });
  return result.eventId;
}
function finish(d, id = 'QA-1') { control.finishAssignment(d, { assignmentId: id, outcome: 'completed' }); }
function declare(d, eventId) { control.declareSent(d, { eventId, threadId: 'synthetic-thread', messageId: 'synthetic-message-' + eventId }); }
test.after(() => { assert.equal(path.dirname(root), temporaryRoot); fs.rmSync(root, { recursive: true, force: true }); });

test('legacy tasks keep their lifecycle and do not create presentation records', () => {
  const d = fixture();
  state.updateTask(d, { '--status': 'completed' });
  assert.equal(state.readTask(d).task.status, 'completed');
  assert.equal(fs.existsSync(path.join(d, 'relay-control.json')), false);
});

test('explicit configuration is bound, idempotent and cannot downgrade or backfill a completed task', () => {
  const d = fixture();
  state.configureRelay(d, { '--mode': 'audited' });
  assert.equal(state.readTask(d).task.relayPolicyRequired, true);
  const before = snapshot(d);
  state.configureRelay(d, { '--mode': 'audited' });
  assert.deepEqual(snapshot(d), before);
  assert.throws(() => state.configureRelay(d, { '--mode': 'strict' }), /cannot|switch|mode/i);
  const completed = fixture(); state.updateTask(completed, { '--status': 'completed' });
  assert.throws(() => state.configureRelay(completed, { '--mode': 'audited' }), /active|historical/i);
  assert.equal(fs.existsSync(path.join(completed, 'relay-control.json')), false);
});

test('policy initialization reserves task lifecycle so a competing completion cannot create historical relay state', () => {
  const d = fixture(), originalInit = control.init, locks = require(path.join(scripts, 'opc-lock.cjs'));
  const originalAcquire = locks.acquire; let attempted = false, blocked = false;
  control.init = function (directory, options) {
    if (path.resolve(directory) === d) {
      attempted = true;
      assert.equal(fs.existsSync(path.join(d, '.opc-state.lock')), true);
      locks.acquire = (directory, file, settings) => originalAcquire(directory, file, { ...settings, waitMs: 0 });
      try { state.updateTask(d, { '--status': 'completed' }); } catch (error) { blocked = /holds|lock|update/i.test(error.message); }
      finally { locks.acquire = originalAcquire; }
    }
    return originalInit.call(this, directory, options);
  };
  try { state.configureRelay(d, { '--mode': 'audited' }); }
  finally { control.init = originalInit; locks.acquire = originalAcquire; }
  assert.equal(attempted, true); assert.equal(blocked, true);
  assert.equal(state.readTask(d).task.relayPolicyRequired, true);
  assert.equal(state.readTask(d).task.status, 'ready');
  assert.equal(fs.existsSync(path.join(d, '.opc-state.lock')), false);
  assert.equal(fs.existsSync(path.join(d, '.opc-relay-control.lock')), false);
});

test('empty unrelated phases may advance, but zero-member completion and host-only progress fail', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'audited' });
  state.updateTask(d, { '--phase': 'deliberation' });
  const formatted = legacy.formatHost({ id: 'M-D01', origin: 'host', kind: 'progress', agentId: 'synthetic-host', hostAgentId: 'synthetic-host', name: '林舟', role: 'director', public: true, identitySource: 'reported', text: '主持人自己的进度摘要。' });
  assert.match(formatted.markdown, /主持人播报/);
  assert.throws(() => state.updateTask(d, { '--status': 'completed' }), /Relay presentation gate failed/);
  assert.throws(() => control.registerAssignment(d, { assignmentId: 'HOST-1', phase: 'deliberation', role: 'director' }));
});

test('missing public original and undispatched members block phase closure without mutating task state', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'audited' });
  control.registerAssignment(d, { assignmentId: 'QA-1', phase: 'intake', role: 'qa' });
  const before = snapshot(d);
  assert.throws(() => state.updateTask(d, { '--phase': 'qa' }), /Relay presentation gate failed/);
  assert.deepEqual(snapshot(d), before);
  control.bindAssignment(d, { assignmentId: 'QA-1', agentId: 'synthetic-qa-agent', name: '沈岚' });
  finish(d);
  assert.throws(() => state.updateTask(d, { '--phase': 'qa' }), /Relay presentation gate failed/);
});

test('each new public event must be handled; host declarations remain explicitly below verified delivery', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'audited' }); assignment(d);
  const first = report(d); finish(d);
  assert.throws(() => state.updateTask(d, { '--phase': 'qa' }), /Relay presentation gate failed/);
  declare(d, first);
  const second = report(d, 'QA-1', 'intake', 'synthetic-public-recheck-2');
  assert.notEqual(first, second);
  assert.throws(() => state.updateTask(d, { '--phase': 'qa' }), /Relay presentation gate failed/);
  declare(d, second);
  state.updateTask(d, { '--phase': 'qa' });
  assignment(d, 'QA-2', 'qa');
  assert.throws(() => state.updateTask(d, { '--status': 'completed' }), /Relay presentation gate failed/);
  const third = report(d, 'QA-2', 'qa', 'synthetic-public-qa-3'); finish(d, 'QA-2'); declare(d, third);
  state.updateTask(d, { '--status': 'completed' });
  assert.equal(state.readTask(d).task.relayPolicyMode, 'audited');
  assert.equal(control.inspect(d).deliveryProof, false);
});

test('deleting a bound ledger cannot disable the gate or initialize replacement history', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'audited' });
  fs.unlinkSync(path.join(d, 'relay-control.json'));
  assert.throws(() => state.updateTask(d, { '--status': 'completed' }), /missing/);
  assert.throws(() => state.configureRelay(d, { '--mode': 'audited' }), /restore|missing/);
  assert.equal(fs.existsSync(path.join(d, 'relay-control.json')), false);
  for (const status of ['blocked', 'review', 'cancelled']) state.updateTask(d, { '--status': status });
  assert.equal(state.readTask(d).task.phase, 'intake');
  assert.equal(fs.existsSync(path.join(d, 'relay-control.json')), false);
});

test('stopping remains available; it cannot simultaneously advance an incomplete phase', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'audited' }); assignment(d);
  assert.throws(() => state.updateTask(d, { '--status': 'review', '--phase': 'proposal' }), /Relay presentation gate failed/);
  for (const status of ['blocked', 'review', 'cancelled']) state.updateTask(d, { '--status': status });
  assert.equal(state.readTask(d).task.phase, 'intake');
  assert.equal(control.check(d).passed, false);
});

test('strict CLI declarations cannot unlock completion, and diagnosis remains read-only', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'strict' }); assignment(d);
  const event = report(d); finish(d); declare(d, event);
  assert.throws(() => state.updateTask(d, { '--status': 'completed' }), /Relay presentation gate failed/);
  const before = snapshot(d);
  const diagnosed = state.diagnoseTask(d);
  assert.equal(diagnosed.presentationReady, false);
  assert.ok(diagnosed.diagnostics.some(item => item.code === 'RELAY_GATE_FAILED'));
  assert.deepEqual(snapshot(d), before);
  const child = cp.spawnSync(process.execPath, [path.join(scripts, 'opc-state.cjs'), 'update', d, '--status', 'completed'], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /Relay presentation gate failed/);
});

test('failed relay checks preserve business approval and QA rework budgets', () => {
  const d = fixture('build');
  const qualityBefore = fs.readFileSync(path.join(d, 'quality.json'), 'utf8');
  const approvalBefore = state.readTask(d).task.approval;
  state.configureRelay(d, { '--mode': 'audited' }); assignment(d);
  assert.throws(() => state.updateTask(d, { '--phase': 'deliberation' }), /Relay presentation gate failed/);
  assert.equal(fs.readFileSync(path.join(d, 'quality.json'), 'utf8'), qualityBefore);
  assert.deepEqual(state.readTask(d).task.approval, approvalBefore);
});

test('a competing public event cannot enter the final task-rename window', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'audited' }); assignment(d);
  const event = report(d); finish(d); declare(d, event);
  const locks = require(path.join(scripts, 'opc-lock.cjs'));
  const originalRename = fs.renameSync, originalAcquire = locks.acquire;
  let attempted = false, blocked = false;
  fs.renameSync = function (from, to) {
    if (!attempted && path.resolve(to) === path.join(d, 'task.json')) {
      attempted = true;
      assert.equal(fs.existsSync(path.join(d, '.opc-relay-control.lock')), true);
      // Zero wait makes supported-writer contention deterministic in this test.
      locks.acquire = (directory, file, options) => originalAcquire(directory, file, { ...options, waitMs: 0 });
      try { report(d, 'QA-1', 'intake', 'competing-final-window-event'); }
      catch (error) { blocked = /holds|lock|update/i.test(error.message); }
      finally { locks.acquire = originalAcquire; }
    }
    return originalRename.apply(this, arguments);
  };
  try { state.updateTask(d, { '--status': 'completed' }); }
  finally { fs.renameSync = originalRename; locks.acquire = originalAcquire; }
  assert.equal(attempted, true); assert.equal(blocked, true);
  assert.equal(control.inspect(d).events.length, 1);
  assert.equal(control.check(d).passed, true);
  assert.equal(fs.existsSync(path.join(d, '.opc-relay-control.lock')), false);
  assert.throws(() => report(d, 'QA-1', 'intake', 'after-completion-event'), /completed|closed|terminal|stopped|active/i);
});

test('schema-1 tasks bind an explicit cutover at their current phase without rewriting old approval or history', () => {
  const d = fixture(), file = path.join(d, 'task.json');
  const legacyTask = state.readTask(d).task;
  legacyTask.schemaVersion = 1; legacyTask.phase = 'qa'; legacyTask.status = 'running';
  delete legacyTask.mode; delete legacyTask.approval; delete legacyTask.qualityRequired;
  fs.writeFileSync(file, JSON.stringify(legacyTask, null, 2) + '\n');
  let before = snapshot(d);
  const diagnosed = state.diagnoseTask(d);
  assert.equal(diagnosed.relay.configured, false);
  assert.deepEqual(snapshot(d), before);
  const cutover = Date.now();
  state.configureRelay(d, { '--mode': 'audited' });
  const current = state.readTask(d).task;
  assert.equal(current.schemaVersion, 1); assert.equal(current.mode, undefined); assert.equal(current.approval, undefined);
  assert.equal(current.relayPolicyRequired, true); assert.equal(current.relayPolicyMode, 'audited');
  assert.equal(current.relayPolicyFromPhase, 'qa'); assert.ok(Date.parse(current.relayPolicyStartedAt) >= cutover);
  assert.equal(control.inspect(d).assignments.length, 0); assert.equal(control.inspect(d).events.length, 0);
  before = snapshot(d); state.configureRelay(d, { '--mode': 'audited' }); assert.deepEqual(snapshot(d), before);
});

test('legacy relay.json is preserved without being adopted as a new gate or verified delivery', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'relay.json'), JSON.stringify({ syntheticLegacyHistory: ['existing legacy record'] }) + '\n');
  const legacyBytes = fs.readFileSync(path.join(d, 'relay.json'), 'utf8'), before = snapshot(d);
  assert.equal(state.diagnoseTask(d).relay.configured, false);
  const shown = cp.spawnSync(process.execPath, [path.join(scripts, 'opc-state.cjs'), 'show', d], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  assert.equal(shown.status, 0, shown.stderr); assert.equal(JSON.parse(shown.stdout).relayPolicy, null);
  assert.deepEqual(snapshot(d), before);
  state.updateTask(d, { '--status': 'completed' });
  assert.equal(fs.readFileSync(path.join(d, 'relay.json'), 'utf8'), legacyBytes);
  assert.equal(fs.existsSync(path.join(d, 'relay-control.json')), false);
});

test('bound missing and malformed relay ledgers diagnose without writes, locks, migration or budget changes', () => {
  const d = fixture('build'); state.configureRelay(d, { '--mode': 'audited' });
  const ledger = path.join(d, 'relay-control.json'), valid = fs.readFileSync(ledger, 'utf8');
  const locks = require(path.join(scripts, 'opc-lock.cjs')), originalAcquire = locks.acquire, originalWrite = fs.writeFileSync;
  for (const content of [null, '{invalid']) {
    if (content === null) fs.unlinkSync(ledger); else originalWrite(ledger, content);
    const before = snapshot(d); let diagnosed;
    locks.acquire = () => { throw new Error('Read-only diagnosis must not acquire a lock'); };
    fs.writeFileSync = () => { throw new Error('Read-only diagnosis must not write'); };
    try { diagnosed = state.diagnoseTask(d); } finally { locks.acquire = originalAcquire; fs.writeFileSync = originalWrite; }
    assert.equal(diagnosed.presentationReady, false);
    assert.ok(diagnosed.diagnostics.some(item => item.code === 'RELAY_UNAVAILABLE'));
    assert.equal(diagnosed.quality.reworkCount, 0); assert.deepEqual(snapshot(d), before);
  }
  originalWrite(ledger, valid);
});

test('proposal submission and its unchanged fast path both enforce current phase relay obligations', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'audited' }); assignment(d);
  let event = report(d); finish(d);
  const before = snapshot(d);
  assert.throws(() => state.submitPlan(d, { '--plan': 'proposal.md' }), /Relay presentation gate failed/);
  assert.deepEqual(snapshot(d), before);
  declare(d, event); state.submitPlan(d, { '--plan': 'proposal.md' });
  const version = state.readTask(d).task.approval.planVersion;
  assignment(d, 'QA-2', 'proposal'); event = report(d, 'QA-2', 'proposal', 'synthetic-current-proposal-report'); finish(d, 'QA-2');
  assert.throws(() => state.submitPlan(d, { '--plan': 'proposal.md' }), /Relay presentation gate failed/);
  declare(d, event);
  const unchanged = snapshot(d);
  assert.equal(state.submitPlan(d, { '--plan': 'proposal.md' }).action, 'unchanged');
  assert.equal(state.readTask(d).task.approval.planVersion, version); assert.deepEqual(snapshot(d), unchanged);
});

function deliveryFixture(mode = 'review') {
  const d = fixture(mode), project = state.readTask(d).task.projectPath;
  fs.writeFileSync(path.join(project, 'source.cjs'), 'module.exports = 1;\n');
  if (mode === 'review') quality.init(d, {});
  quality.setRequirement(d, { '--id': 'AC-001', '--summary': 'Synthetic QA evidence exists', '--architecture': 'ARCH-001', '--files': 'source.cjs', '--checks': 'CHECK-001' });
  if (mode === 'build') {
    seedReviews(d, { requirements: false });
    state.submitPlan(d, { '--plan': 'proposal.md' });
    state.approvePlan(d, { '--by': 'user', '--message': '同意方案，开始实施' });
  }
  fs.writeFileSync(path.join(d, 'observation.md'), '# Synthetic observation\nThe fixture source exports one.\n');
  quality.recordObservation(d, { '--id': 'CHECK-001', '--stage': 'qa', '--evidence': 'observation.md', '--summary': 'Synthetic fixture observation', '--inputs': 'source.cjs' });
  fs.writeFileSync(path.join(d, 'acceptance.md'), '# Synthetic delivery acceptance\nAC-001 evidence reviewed in a local fixture.\n');
  return d;
}
const deliveryOptions = { '--tier': '开发版', '--entry': 'Synthetic local fixture', '--reviewer': 'synthetic-director', '--evidence': 'acceptance.md' };

test('delivery recording enforces relay independently and rechecks its hash after preparing the atomic quality write', () => {
  const d = deliveryFixture(); state.configureRelay(d, { '--mode': 'audited' }); assignment(d);
  const event = report(d); finish(d);
  const ledger = path.join(d, 'quality.json'), before = fs.readFileSync(ledger, 'utf8');
  assert.equal(quality.check(d, { '--stage': 'qa' }).passed, true);
  assert.throws(() => quality.recordDelivery(d, deliveryOptions), /Relay presentation gate failed/);
  assert.equal(fs.readFileSync(ledger, 'utf8'), before);
  declare(d, event);
  const originalWrite = fs.writeFileSync; let changed = false;
  fs.writeFileSync = function (file, ...args) {
    const result = originalWrite.call(fs, file, ...args);
    if (!changed && path.dirname(String(file)) === d && /^\.quality-.*\.tmp$/.test(path.basename(String(file)))) {
      changed = true; assert.equal(fs.existsSync(path.join(d, '.opc-relay-control.lock')), true);
      // An unsupported external edit still has to be detected before rename.
      fs.appendFileSync(path.join(d, 'relay-control.json'), '\n');
    }
    return result;
  };
  try { assert.throws(() => quality.recordDelivery(d, deliveryOptions), /Relay presentation evidence changed during commit/); }
  finally { fs.writeFileSync = originalWrite; }
  assert.equal(changed, true); assert.equal(fs.readFileSync(ledger, 'utf8'), before);
  assert.equal(fs.readdirSync(d).some(name => /^\.quality-.*\.tmp$/.test(name) || name === '.opc-relay-control.lock' || name === '.opc-quality.lock'), false);
  quality.recordDelivery(d, deliveryOptions);
  assert.equal(quality.check(d, { '--stage': 'delivery' }).passed, true);
});

test('a relay hash change after the task temporary write cannot publish completion', () => {
  const d = fixture(); state.configureRelay(d, { '--mode': 'audited' }); assignment(d);
  const event = report(d); finish(d); declare(d, event);
  const before = fs.readFileSync(path.join(d, 'task.json'), 'utf8');
  const originalWrite = fs.writeFileSync; let changed = false;
  fs.writeFileSync = function (file, ...args) {
    const result = originalWrite.call(fs, file, ...args);
    if (!changed && path.dirname(String(file)) === d && /^\.task-.*\.tmp$/.test(path.basename(String(file)))) {
      changed = true; fs.appendFileSync(path.join(d, 'relay-control.json'), '\n');
    }
    return result;
  };
  try { assert.throws(() => state.updateTask(d, { '--status': 'completed' }), /Relay presentation evidence changed during commit/); }
  finally { fs.writeFileSync = originalWrite; }
  assert.equal(changed, true); assert.equal(fs.readFileSync(path.join(d, 'task.json'), 'utf8'), before);
  assert.equal(fs.readdirSync(d).some(name => /^\.task-.*\.tmp$/.test(name) || name === '.opc-state.lock' || name === '.opc-relay-control.lock'), false);
});

test('completion rechecks relay after the final business quality validation and before its atomic rename', () => {
  const d = deliveryFixture('build'); state.configureRelay(d, { '--mode': 'audited' }); assignment(d, 'QA-1', 'proposal');
  const event = report(d, 'QA-1', 'proposal', 'synthetic-final-business-validation'); finish(d); declare(d, event);
  quality.recordDelivery(d, deliveryOptions);
  const before = fs.readFileSync(path.join(d, 'task.json'), 'utf8'), originalCheck = quality.check; let checks = 0;
  quality.check = function (directory, options) {
    const result = originalCheck.call(this, directory, options);
    if (directory === d && options['--stage'] === 'delivery' && ++checks === 2) fs.appendFileSync(path.join(d, 'relay-control.json'), '\n');
    return result;
  };
  try { assert.throws(() => state.updateTask(d, { '--status': 'completed' }), /Relay presentation evidence changed during commit/); }
  finally { quality.check = originalCheck; }
  assert.equal(checks, 2); assert.equal(fs.readFileSync(path.join(d, 'task.json'), 'utf8'), before);
  assert.equal(fs.readdirSync(d).some(name => /^\.task-.*\.tmp$/.test(name) || name === '.opc-state.lock' || name === '.opc-relay-control.lock'), false);
});
