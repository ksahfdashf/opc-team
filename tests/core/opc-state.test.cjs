'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const TEST_TEMP = require('node:fs').realpathSync(require('node:os').tmpdir());
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const state = require(RUNTIME_SCRIPTS + '/opc-state.cjs');
const root = fs.mkdtempSync(path.join(TEST_TEMP, '.opc-state-test-'));
const project = path.join(root, 'project with spaces');
fs.mkdirSync(project);
const helper = path.join(RUNTIME_SCRIPTS, 'opc-state.cjs');
const taskDir = path.join(project, '.opc', 'tasks', 'example-1');
const jsonPath = path.join(taskDir, 'task.json');
function snapshot(directory = taskDir) {
  const result = {};
  const visit = function (folder, prefix) {
    fs.readdirSync(folder).sort().forEach(function (name) {
      const file = path.join(folder, name), key = prefix + name, info = fs.statSync(file);
      if (info.isDirectory()) visit(file, key + '/');
      else result[key] = { contents: fs.readFileSync(file, 'utf8'), modified: info.mtimeMs };
    });
  };
  visit(directory, '');
  return result;
}
function create(id, mode = 'build') {
  state.initTask(project, { '--title': id, '--goal': '验证方案确认流程', '--id': id, '--mode': mode });
  return path.join(project, '.opc', 'tasks', id);
}
function prepareReviews(directory) {
  // Test evidence is deliberately labelled synthetic; it does not claim a real
  // subagent reviewed a product. Production identity checks still run unchanged.
  const quality = require(RUNTIME_SCRIPTS + '/opc-quality.cjs'), reviews = require(RUNTIME_SCRIPTS + '/opc-plan-review.cjs');
  if (!quality.readLedger(directory).requirements.length) {
    quality.setRequirement(directory, { '--id': 'AC-001', '--summary': 'Synthetic fixture: approval binds the reviewed proposal' });
    fs.writeFileSync(path.join(directory, 'requirements.md'), '# Synthetic fixture requirements\n\nAC-001: approval binds the reviewed proposal.\n');
  }
  if (!fs.existsSync(path.join(directory, 'plan-review.json'))) {
    reviews.init(directory, { '--plan': 'proposal.md', '--author-agent': 'synthetic-author-agent', '--author-context': 'synthetic-author-context' });
  }
  let next = reviews.readLedger(directory).reviews.length + 1;
  for (const role of ['product', 'architect', 'engineer', 'qa']) {
    const suffix = String(next++).padStart(3, '0'), reportFile = 'synthetic-review-' + suffix + '.md';
    const specFile = 'synthetic-review-' + suffix + '.json';
    fs.writeFileSync(path.join(directory, reportFile), '# Synthetic independent review fixture\n\nRole: ' + role + '\n\nThe current proposal and AC-001 satisfy this test fixture. No real product review is claimed.\n');
    fs.writeFileSync(path.join(directory, specFile), JSON.stringify({ id: 'REVIEW-' + suffix, role,
      agentId: 'synthetic-reviewer-' + role, contextId: 'synthetic-context-' + role, verdict: 'pass', reportFile,
      summary: 'Synthetic test fixture: current proposal reviewed from ' + role + ' perspective',
      basis: ['Synthetic fixture evidence only: proposal.md and AC-001 were evaluated for approval binding'], findings: [] }));
    reviews.recordReview(directory, { '--spec': specFile });
  }
  assert.equal(reviews.check(directory, { plan: 'proposal.md' }).passed, true);
}
function submit(directory, content = '# 当前方案\n\n范围、实施路径和验收标准。\n') {
  fs.writeFileSync(path.join(directory, 'proposal.md'), content);
  if (state.readTask(directory).task.mode !== 'review') prepareReviews(directory);
  return state.submitPlan(directory, { '--plan': 'proposal.md' });
}
function approve(directory, message = '同意方案开始实施') {
  return state.approvePlan(directory, { '--by': 'user', '--message': message });
}
test.after(function () {
  assert.equal(path.dirname(root), TEST_TEMP);
  assert.ok(path.basename(root).startsWith('.opc-state-test-'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('create a build task with twelve documents and no invented completion', function () {
  const result = state.initTask(project, { '--title': '中文任务', '--goal': '保留路径与事实', '--id': 'example-1' });
  assert.equal(result.status, 'ready');
  assert.equal(result.phase, 'intake');
  assert.equal(result.hasRunRecord, false);
  assert.equal(Object.keys(snapshot()).length, 12);
  assert.equal(result.qualityRequired, true);
  assert.equal(result.schemaVersion, 2);
  assert.equal(result.mode, 'build');
  assert.equal(result.approval.status, 'pending');
  assert.equal(result.approvalCurrent, false);
  assert.ok(fs.readFileSync(path.join(taskDir, 'brief.md'), 'utf8').includes('\n\n'));
  assert.equal(state.readTask(taskDir).task.title, '中文任务');
});

test('generated handoff uses the qualified plugin entry and checks its actual source', function () {
  const prompt = fs.readFileSync(path.join(taskDir, 'prompt.md'), 'utf8');
  assert.ok(prompt.includes('$opc-team:opc-team'), prompt);
  assert.doesNotMatch(prompt, /\$opc-team(?=\s)/);
  assert.match(prompt, /插件来源/);
});

test('light tasks create eight core files without reducing the independent review gate', function () {
  const result = state.initTask(project, { '--title': 'Light fixture', '--goal': 'Less paperwork with the same approval gate',
    '--id': 'light-documents', '--mode': 'build', '--quality-profile': 'light' });
  const directory = result.taskDir;
  assert.equal(Object.keys(snapshot(directory)).length, 8);
  for (const file of ['brief.md', 'requirements.md', 'proposal.md', 'architecture.md', 'test-report.md', 'acceptance.md', 'task.json', 'quality.json'])
    assert.ok(fs.existsSync(path.join(directory, file)), file);
  for (const file of ['discussion.md', 'tasks.md', 'delivery.md', 'prompt.md']) assert.equal(fs.existsSync(path.join(directory, file)), false, file);
  assert.equal(require(RUNTIME_SCRIPTS + '/opc-quality.cjs').readLedger(directory).profile, 'light');
  assert.throws(() => state.submitPlan(directory, { '--plan': 'proposal.md' }), /Quality plan gate/);
  assert.equal(submit(directory).approval.planVersion, 1);
  assert.equal(approve(directory).approvalCurrent, true);
});

test('show is strictly read only and produces a compact summary', function () {
  const before = snapshot();
  const result = cp.spawnSync(process.execPath, [helper, 'show', taskDir], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).action, 'read');
  assert.deepEqual(snapshot(), before);
});

test('update preserves other fields, other roles, documents, and real run metadata', function () {
  submit(taskDir);
  approve(taskDir);
  const original = state.readTask(taskDir).task;
  original.run = { note: 'record only', pid: null };
  fs.writeFileSync(jsonPath, JSON.stringify(original, null, 2) + '\n');
  const before = snapshot();
  const result = state.updateTask(taskDir, { '--status': 'running', '--phase': 'engineering', '--role': 'engineer', '--role-status': 'running', '--message': '实际开始实现' });
  const current = state.readTask(taskDir).task;
  assert.equal(result.action, 'updated');
  assert.equal(current.roles.engineer.summary, '实际开始实现');
  assert.equal(current.roles.qa.status, 'idle');
  assert.equal(current.createdAt, original.createdAt);
  assert.equal(current.goal, original.goal);
  assert.deepEqual(current.run, original.run);
  const after = snapshot();
  Object.keys(before).filter(function (name) { return name !== 'task.json'; }).forEach(function (name) { assert.deepEqual(after[name], before[name]); });
  assert.equal(Object.keys(after).length, Object.keys(before).length);
});

test('unchanged update does not rewrite state or its timestamp', function () {
  const before = snapshot();
  assert.equal(state.updateTask(taskDir, { '--status': 'running' }).action, 'unchanged');
  assert.deepEqual(snapshot(), before);
});

test('reject invalid updates, traversal ids, duplicate tasks, and misplaced task paths', function () {
  const before = snapshot();
  assert.throws(function () { state.updateTask(taskDir, { '--status': 'fake' }); }, /status/);
  assert.throws(function () { state.updateTask(taskDir, { '--role-status': 'done' }); }, /requires/);
  assert.throws(function () { state.initTask(project, { '--title': 'x', '--goal': 'y', '--id': '../escape' }); }, /id/);
  assert.throws(function () { state.initTask(project, { '--title': 'x', '--goal': 'y', '--id': 'example-1' }); }, /EEXIST/);
  const wrongDir = path.join(project, '.opc', 'tasks', 'wrong');
  fs.mkdirSync(wrongDir);
  fs.copyFileSync(jsonPath, path.join(wrongDir, 'task.json'));
  assert.throws(function () { state.readTask(wrongDir); }, /directory/);
  assert.deepEqual(snapshot(), before);
});

test('cooperative writer lock and bad schema fail without changing task data', function () {
  const raw = fs.readFileSync(jsonPath, 'utf8');
  const lock = path.join(taskDir, '.opc-state.lock');
  fs.writeFileSync(lock, 'other writer');
  assert.throws(function () { state.updateTask(taskDir, { '--status': 'review' }); }, /lock/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'other writer');
  assert.equal(fs.readFileSync(jsonPath, 'utf8'), raw);
  fs.unlinkSync(lock);
  const invalid = JSON.parse(raw);
  invalid.schemaVersion = 999;
  fs.writeFileSync(jsonPath, JSON.stringify(invalid));
  const before = snapshot();
  assert.throws(function () { state.updateTask(taskDir, { '--status': 'review' }); }, /schemaVersion/);
  assert.deepEqual(snapshot(), before);
  fs.writeFileSync(jsonPath, raw);
});

test('CLI rejects unsupported flags and reports errors only', function () {
  const before = snapshot();
  const result = cp.spawnSync(process.execPath, [helper, 'update', taskDir, '--unknown', 'x'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Unknown option/);
  assert.deepEqual(snapshot(), before);
});

test('unapproved build cannot enter implementation phases or complete and rejected updates do not write', function () {
  const directory = create('pending-build');
  const before = snapshot(directory);
  for (const phase of ['engineering', 'qa', 'acceptance', 'delivery']) {
    assert.throws(function () { state.updateTask(directory, { '--phase': phase }); }, /approval/);
  }
  assert.throws(function () { state.updateTask(directory, { '--status': 'completed' }); }, /approval/);
  assert.deepEqual(snapshot(directory), before);
  assert.equal(state.updateTask(directory, { '--phase': 'deliberation' }).phase, 'deliberation');
  assert.equal(state.updateTask(directory, { '--phase': 'architecture' }).phase, 'architecture');
});

test('ordinary requests, acknowledgements, questions and refusals are not approval and do not write', function () {
  const directory = create('ambiguous-replies');
  submit(directory);
  const before = snapshot(directory);
  for (const message of ['收到', '看看', '先看看', '状态', '我想做个客户管理系统', '帮我做一个导出功能', '这个方案看看再说', '同意方案，暂不实施', '同意但先不要开发', '批准，但先别做', '不批准', '不予批准', '批准方案但不允许实施', '等我批准再做', '批准后再做', '批准吗', '是否批准', '请批准方案', '考虑批准', '我想批准方案', '把批准写入方案', '如果同意方案就开始实施', 'I do not approve this plan']) {
    assert.throws(function () { approve(directory, message); }, /approval/, message);
  }
  assert.deepEqual(snapshot(directory), before);
});

test('read-only, conditional, and quoted affirmative replies are not implementation approval', function () {
  const directory = create('scoped-approval-replies');
  submit(directory);
  const before = snapshot(directory);
  for (const message of [
    '按这个方案做风险分析，保持只读',
    '按这个方案做技术评审',
    '按这个方案做一份说明',
    '同意方案，但实施前先给我成本预算',
    '同意方案，只做分析',
    '批准方案，仅进行评估',
    '同意方案，先给我一份预算',
    '例如“同意方案开始实施”',
    'I approve this plan for read-only review',
    'I approve this plan subject to budget confirmation',
    'I approve the plan only for analysis',
    '批准仅限方案，不包括实施',
    'I would approve this plan'
  ]) assert.throws(() => approve(directory, message), /approval/, message);
  assert.deepEqual(snapshot(directory), before);
});

test('approval optionally binds source message and rejects stale plan versions without writing', function () {
  const directory = create('approval-source-reference');
  const submitted = submit(directory);
  const before = snapshot(directory);
  assert.throws(() => state.approvePlan(directory, { '--by': 'user', '--message': '同意按当前方案实施', '--plan-version': '999' }), /version/);
  assert.throws(() => state.approvePlan(directory, { '--by': 'user', '--message': '同意按当前方案实施', '--session-id': 'session-1' }), /message-id/);
  assert.deepEqual(snapshot(directory), before);
  const result = state.approvePlan(directory, { '--by': 'user', '--message': '同意按当前方案实施，先检查现有代码',
    '--message-id': 'actual-message-fixture', '--session-id': 'actual-session-fixture', '--plan-version': String(submitted.approval.planVersion) });
  assert.equal(result.approvalCurrent, true);
  assert.deepEqual(result.approval.evidenceSource, { kind: 'user-message-reference', taskId: 'approval-source-reference',
    planVersion: submitted.approval.planVersion, planHash: submitted.approval.planHash, messageId: 'actual-message-fixture', sessionId: 'actual-session-fixture' });
  const approved = snapshot(directory);
  assert.equal(state.approvePlan(directory, { '--by': 'user', '--message': '同意按当前方案实施，先检查现有代码' }).action, 'unchanged');
  assert.deepEqual(snapshot(directory), approved);
  const changed = submit(directory, '# Synthetic changed proposal\n\nCurrent scope needs a new approval.\n');
  assert.equal(changed.approval.status, 'pending');
  assert.equal(changed.approval.evidenceSource, null);
});

test('a direct instruction to implement the current recommendations is accepted', function () {
  for (const [index, message] of ['按照你的建议进行修改', '同意按当前方案实施，新增只读查询接口', '同意方案，实施前先备份代码', 'I approve the plan; add a read-only API'].entries()) {
    const directory = create('implement-recommendations-' + index);
    submit(directory);
    assert.equal(approve(directory, message).approvalCurrent, true, message);
  }
});

test('approval requires submission and the user source marker', function () {
  const directory = create('must-submit-first');
  const before = snapshot(directory);
  assert.throws(function () { approve(directory); }, /submit-plan/);
  assert.throws(function () { state.approvePlan(directory, { '--by': 'agent', '--message': '批准' }); }, /by user/);
  assert.deepEqual(snapshot(directory), before);
});

test('build and plan submission require acceptance requirements and independent reviews with no bypass', function () {
  for (const mode of ['build', 'plan']) {
    const directory = create('mandatory-plan-gate-' + mode, mode);
    fs.writeFileSync(path.join(directory, 'proposal.md'), '# Synthetic test proposal\n\nThis is a fixture for the approval gate.\n');
    const before = snapshot(directory);
    assert.throws(function () { state.submitPlan(directory, { '--plan': 'proposal.md' }); }, /Quality plan gate.*acceptance/);
    assert.deepEqual(snapshot(directory), before);
    require(RUNTIME_SCRIPTS + '/opc-quality.cjs').setRequirement(directory, { '--id': 'AC-001', '--summary': 'Synthetic fixture: require an independently reviewed proposal' });
    const withRequirement = snapshot(directory);
    assert.throws(function () { state.submitPlan(directory, { '--plan': 'proposal.md' }); }, /Quality plan gate|independent.*review/i);
    assert.throws(function () { state.submitPlan(directory, { '--plan': 'proposal.md', '--skip-review': 'true' }); }, /Unknown submit-plan option/);
    assert.deepEqual(snapshot(directory), withRequirement);
  }
});

test('review mode submission remains exempt from proposal review and implementation approval', function () {
  const directory = create('review-submit-exempt', 'review');
  fs.writeFileSync(path.join(directory, 'proposal.md'), '# Synthetic review-only scope\n\nRead-only review task.\n');
  const result = state.submitPlan(directory, { '--plan': 'proposal.md' });
  assert.equal(result.approval.planVersion, 1);
  assert.equal(result.approval.status, 'not_required');
  assert.equal(result.approval.planReviewFingerprint, undefined);
  assert.equal(fs.existsSync(path.join(directory, 'quality.json')), false);
  assert.equal(state.updateTask(directory, { '--phase': 'engineering' }).phase, 'engineering');
});

test('optional review fingerprints validate strictly while old schema 2 approval records still read', function () {
  const directory = create('fingerprint-validation');
  const file = path.join(directory, 'task.json'), original = state.readTask(directory).task;
  for (const value of [null, '', 'g'.repeat(64), 'a'.repeat(63), 42]) {
    const invalid = JSON.parse(JSON.stringify(original));
    invalid.approval.planReviewFingerprint = value;
    fs.writeFileSync(file, JSON.stringify(invalid));
    assert.throws(function () { state.readTask(directory); }, /planReviewFingerprint/);
  }
  fs.writeFileSync(file, JSON.stringify(original));
  assert.equal(state.readTask(directory).task.approval.planReviewFingerprint, undefined);
});

test('legacy approved tasks keep ongoing authorization but a new submission cannot bypass current reviews', function () {
  const directory = create('legacy-approved');
  const file = path.join(directory, 'task.json'), task = state.readTask(directory).task;
  const content = '# Synthetic legacy approved proposal\n\nMigration fixture, previously approved under schema 2.\n';
  fs.writeFileSync(path.join(directory, 'proposal.md'), content);
  const hash = crypto.createHash('sha256').update(content).digest('hex'), now = new Date().toISOString();
  task.approval = { status: 'approved', planFile: 'proposal.md', planHash: hash, planVersion: 1, submittedAt: now,
    approvedHash: hash, approvedVersion: 1, approvedAt: now, approvedBy: 'user', evidence: 'Synthetic migration fixture: user approved previously' };
  fs.writeFileSync(file, JSON.stringify(task, null, 2) + '\n');
  assert.equal(state.updateTask(directory, { '--phase': 'engineering', '--status': 'running' }).approvalCurrent, true);
  const before = snapshot(directory);
  assert.throws(function () { state.submitPlan(directory, { '--plan': 'proposal.md' }); }, /Quality plan gate/);
  assert.deepEqual(snapshot(directory), before);
  assert.equal(state.updateTask(directory, { '--message': 'Continue the already approved task' }).approvalCurrent, true);
  const pending = state.readTask(directory).task;
  pending.approval.status = 'pending';
  pending.approval.approvedHash = null; pending.approval.approvedVersion = null; pending.approval.approvedAt = null;
  pending.approval.approvedBy = null; pending.approval.evidence = null;
  fs.writeFileSync(file, JSON.stringify(pending));
  const pendingBefore = snapshot(directory);
  assert.throws(function () { approve(directory); }, /submit-plan/);
  assert.deepEqual(snapshot(directory), pendingBefore);
  prepareReviews(directory);
  const resubmitted = state.submitPlan(directory, { '--plan': 'proposal.md' });
  assert.equal(resubmitted.approval.planVersion, 2);
  assert.match(resubmitted.approval.planReviewFingerprint, /^[a-f0-9]{64}$/);
  assert.equal(approve(directory).approvalCurrent, true);
});

test('explicit user replies approve the current version and permit implementation', function () {
  const messages = ['同意方案开始实施', '批准', '按这个做', '明确跳过确认直接做', '不要再确认，直接做', '同意这个方案，开始开发'];
  messages.forEach(function (message, index) {
    const directory = create('explicit-' + index);
    const submitted = submit(directory);
    assert.equal(submitted.action, 'submitted');
    assert.equal(submitted.status, 'review');
    assert.equal(submitted.phase, 'proposal');
    assert.equal(submitted.approval.planVersion, 1);
    const result = approve(directory, message);
    assert.equal(result.action, 'approved');
    assert.equal(result.approval.status, 'approved');
    assert.equal(result.approvalCurrent, true);
    assert.equal(result.approval.approvedHash, result.approval.planHash);
    assert.equal(result.approval.approvedVersion, 1);
    assert.equal(result.approval.evidence, message);
    assert.equal(state.updateTask(directory, { '--phase': 'engineering', '--status': 'running' }).approvalCurrent, true);
    assert.throws(function () { state.updateTask(directory, { '--status': 'completed', '--phase': 'delivery' }); }, /Quality/);
  });
});

test('changed approved proposal invalidates the old approval until resubmitted and explicitly approved', function () {
  const directory = create('proposal-changed');
  submit(directory);
  const original = approve(directory);
  state.updateTask(directory, { '--phase': 'engineering', '--status': 'running' });
  fs.appendFileSync(path.join(directory, 'proposal.md'), '\n新增范围与验收要求。\n');
  const before = snapshot(directory);
  const result = cp.spawnSync(process.execPath, [helper, 'show', directory], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).approvalCurrent, false);
  assert.deepEqual(snapshot(directory), before);
  assert.throws(function () { state.updateTask(directory, { '--message': '记录进度' }); }, /proposal.*changed/);
  assert.throws(function () { state.updateTask(directory, { '--status': 'completed' }); }, /proposal.*changed/);
  assert.throws(function () { approve(directory); }, /proposal has changed/);
  assert.deepEqual(snapshot(directory), before);
  prepareReviews(directory);
  const submitted = state.submitPlan(directory, { '--plan': 'proposal.md' });
  assert.equal(submitted.approval.planVersion, 2);
  assert.notEqual(submitted.approval.planHash, original.approval.planHash);
  assert.equal(submitted.approval.status, 'pending');
  assert.equal(submitted.approval.approvedHash, null);
  assert.equal(submitted.approval.approvedVersion, null);
  assert.equal(submitted.approval.evidence, null);
  assert.equal(submitted.status, 'review');
  assert.equal(submitted.phase, 'proposal');
  assert.throws(function () { state.updateTask(directory, { '--phase': 'engineering' }); }, /approval/);
  assert.equal(approve(directory, '按这个做').approvalCurrent, true);
  assert.equal(state.updateTask(directory, { '--phase': 'acceptance' }).phase, 'acceptance');
});

test('same plan submission, same approval and unchanged updates preserve timestamps and contents', function () {
  const directory = create('unchanged-approval');
  submit(directory);
  const submitted = snapshot(directory);
  assert.equal(state.submitPlan(directory, { '--plan': path.join(directory, 'proposal.md') }).action, 'unchanged');
  assert.deepEqual(snapshot(directory), submitted);
  approve(directory);
  const approved = snapshot(directory);
  assert.equal(approve(directory).action, 'unchanged');
  assert.equal(state.submitPlan(directory, { '--plan': 'proposal.md' }).action, 'unchanged');
  assert.equal(state.updateTask(directory, { '--status': 'review' }).action, 'unchanged');
  assert.deepEqual(snapshot(directory), approved);
});

test('stale review sources reject identical submissions and approvals before any state write', function () {
  const directory = create('stale-review-source');
  const submitted = submit(directory);
  assert.match(submitted.approval.planReviewFingerprint, /^[a-f0-9]{64}$/);
  const report = path.join(directory, 'synthetic-review-001.md');
  fs.appendFileSync(report, '\nChanged after independent review was recorded.\n');
  const before = snapshot(directory);
  assert.throws(function () { state.submitPlan(directory, { '--plan': 'proposal.md' }); }, /Quality plan gate.*report changed/i);
  assert.throws(function () { approve(directory); }, /Quality plan gate.*report changed/i);
  assert.deepEqual(snapshot(directory), before);
});

test('new reviews of identical plan bytes require a new plan version and fresh user approval', function () {
  const directory = create('review-fingerprint-changed');
  submit(directory);
  const original = approve(directory);
  state.updateTask(directory, { '--phase': 'engineering', '--status': 'running' });
  prepareReviews(directory);
  const task = state.readTask(directory).task;
  assert.equal(state.approvalCurrent(task, directory), false);
  const before = snapshot(directory);
  assert.throws(function () { approve(directory); }, /reviews have changed/);
  assert.throws(function () { state.updateTask(directory, { '--message': 'Continue implementing' }); }, /proposal.*changed/);
  assert.equal(require(RUNTIME_SCRIPTS + '/opc-quality.cjs').check(directory, { '--stage': 'qa' }).passed, false);
  assert.deepEqual(snapshot(directory), before);
  const submitted = state.submitPlan(directory, { '--plan': 'proposal.md' });
  assert.equal(submitted.approval.planHash, original.approval.planHash);
  assert.notEqual(submitted.approval.planReviewFingerprint, original.approval.planReviewFingerprint);
  assert.equal(submitted.approval.planVersion, 2);
  assert.equal(submitted.approval.status, 'pending');
  assert.equal(submitted.approval.approvedHash, null);
  assert.equal(submitted.approval.evidence, null);
  assert.equal(approve(directory).approvalCurrent, true);
  assert.equal(state.updateTask(directory, { '--phase': 'engineering', '--status': 'running' }).approvalCurrent, true);
});

test('mandatory plan gate rejects open quality returns and blocked ledgers even for identical content', function () {
  for (const problem of ['open-return', 'blocked-review']) {
    const directory = create('plan-quality-' + problem);
    submit(directory);
    approve(directory);
    const quality = require(RUNTIME_SCRIPTS + '/opc-quality.cjs');
    if (problem === 'open-return') {
      quality.recordReturn(directory, { '--code': 'REQUIREMENT_GAP', '--ref': 'AC-001',
        '--evidence': 'Synthetic fixture: proposal omits a required user flow', '--fix': 'Add the flow and request original-reviewer recheck' });
    } else {
      const ledger = quality.readLedger(directory); ledger.status = 'blocked-review';
      fs.writeFileSync(path.join(directory, 'quality.json'), JSON.stringify(ledger));
    }
    const before = snapshot(directory);
    assert.throws(function () { state.submitPlan(directory, { '--plan': 'proposal.md' }); }, /Quality plan gate/);
    assert.throws(function () { approve(directory); }, /Quality plan gate/);
    assert.deepEqual(snapshot(directory), before);
  }
});

test('submission and approval recheck proposal bytes, review sources and the full gate at commit', function () {
  for (const action of ['submit', 'approve']) for (const changed of ['proposal', 'review', 'quality']) {
    const directory = create('commit-' + action + '-' + changed);
    fs.writeFileSync(path.join(directory, 'proposal.md'), '# Synthetic commit race fixture\n\nApproval must use the current candidate.\n');
    prepareReviews(directory);
    if (action === 'approve') state.submitPlan(directory, { '--plan': 'proposal.md' });
    const raw = fs.readFileSync(path.join(directory, 'task.json'), 'utf8');
    const originalWrite = fs.writeFileSync; let raced = false;
    fs.writeFileSync = function (file) {
      const result = originalWrite.apply(fs, arguments);
      if (!raced && path.dirname(String(file)) === directory && /^\.task-.*\.tmp$/.test(path.basename(String(file)))) {
        raced = true;
        if (changed === 'quality') {
          const q = JSON.parse(fs.readFileSync(path.join(directory, 'quality.json'), 'utf8')); q.status = 'blocked-review';
          originalWrite.call(fs, path.join(directory, 'quality.json'), JSON.stringify(q));
        } else {
          const target = path.join(directory, changed === 'proposal' ? 'proposal.md' : 'synthetic-review-001.md');
          originalWrite.call(fs, target, fs.readFileSync(target, 'utf8') + '\nSynthetic external change during state commit.\n');
        }
      }
      return result;
    };
    try {
      assert.throws(function () {
        if (action === 'submit') state.submitPlan(directory, { '--plan': 'proposal.md' });
        else approve(directory);
      }, /changed|Quality plan gate/i, action + ' ' + changed);
    } finally { fs.writeFileSync = originalWrite; }
    assert.equal(raced, true);
    assert.equal(fs.readFileSync(path.join(directory, 'task.json'), 'utf8'), raw);
    assert.equal(fs.readdirSync(directory).some(name => name === '.opc-state.lock' || /^\.task-/.test(name)), false);
  }
});

test('stale approval permits stop and blocker records without rewriting approval or continuing implementation', function () {
  for (const status of ['cancelled', 'blocked', 'review']) {
    const directory = create('stale-stop-' + status);
    submit(directory);
    approve(directory);
    state.updateTask(directory, { '--phase': 'engineering', '--status': 'running' });
    fs.appendFileSync(path.join(directory, 'proposal.md'), '\n方案待重新确认。\n');
    const approvalBefore = state.readTask(directory).task.approval;
    const planBefore = fs.readFileSync(path.join(directory, 'proposal.md'), 'utf8');
    const stopped = state.updateTask(directory, { '--status': status, '--message': '记录用户停止或当前阻塞，未继续实施。' });
    assert.equal(stopped.status, status);
    assert.equal(stopped.phase, 'engineering');
    assert.equal(stopped.approvalCurrent, false);
    assert.deepEqual(state.readTask(directory).task.approval, approvalBefore);
    assert.equal(fs.readFileSync(path.join(directory, 'proposal.md'), 'utf8'), planBefore);
    assert.equal(state.updateTask(directory, { '--message': '补充停止或阻塞详情。' }).approvalCurrent, false);
    const beforeRejected = snapshot(directory);
    assert.throws(function () { state.updateTask(directory, { '--status': 'running' }); }, /proposal.*changed/);
    assert.throws(function () { state.updateTask(directory, { '--phase': 'acceptance' }); }, /proposal.*changed/);
    assert.throws(function () { state.updateTask(directory, { '--status': 'completed' }); }, /proposal.*changed/);
    assert.deepEqual(snapshot(directory), beforeRejected);
  }
});

test('identical content under an unreviewed plan path cannot reuse the reviewed candidate', function () {
  const directory = create('proposal-moved');
  submit(directory);
  const original = approve(directory);
  fs.copyFileSync(path.join(directory, 'proposal.md'), path.join(directory, 'alternative.md'));
  const before = snapshot(directory);
  assert.throws(function () { state.submitPlan(directory, { '--plan': 'alternative.md' }); }, /different candidate plan|Quality plan gate/);
  assert.deepEqual(snapshot(directory), before);
  assert.deepEqual(state.readTask(directory).task.approval, original.approval);
});

test('plan and review tasks do not require implementation approval and preserve their mode', function () {
  for (const mode of ['plan', 'review']) {
    const directory = create('mode-' + mode, mode);
    const initial = state.readTask(directory).task;
    assert.equal(initial.mode, mode);
    assert.equal(initial.approval.status, 'not_required');
    const result = state.updateTask(directory, { '--status': 'completed', '--phase': 'delivery' });
    assert.equal(result.status, 'completed');
    assert.equal(result.approvalCurrent, false);
    assert.equal(result.approval.status, 'not_required');
    assert.throws(function () { approve(directory); }, /do not require/);
  }
  assert.throws(function () { create('mode-invalid', 'invented'); }, /mode/);
  assert.equal(fs.existsSync(path.join(project, '.opc', 'tasks', 'mode-invalid')), false);
});

test('plan mode submission binds mandatory review evidence without inventing user approval', function () {
  const directory = create('plan-reviewed-submission', 'plan');
  const result = submit(directory);
  assert.equal(result.mode, 'plan');
  assert.equal(result.approval.status, 'not_required');
  assert.match(result.approval.planReviewFingerprint, /^[a-f0-9]{64}$/);
  assert.equal(result.approval.approvedBy, null);
  assert.equal(result.approvalCurrent, false);
  assert.equal(state.submitPlan(directory, { '--plan': 'proposal.md' }).action, 'unchanged');
});

test('legacy schema 1 is readable without invented approval and migrates only on explicit submission', function () {
  const directory = create('legacy-task');
  const file = path.join(directory, 'task.json');
  const legacy = state.readTask(directory).task;
  legacy.schemaVersion = 1;
  delete legacy.mode;
  delete legacy.approval;
  delete legacy.qualityRequired;
  legacy.custom = { preserved: true };
  fs.writeFileSync(file, JSON.stringify(legacy, null, 2) + '\n');
  const before = snapshot(directory);
  const shown = cp.spawnSync(process.execPath, [helper, 'show', directory], { encoding: 'utf8' });
  assert.equal(shown.status, 0, shown.stderr);
  const summary = JSON.parse(shown.stdout);
  assert.equal(summary.schemaVersion, 1);
  assert.equal(summary.mode, 'build');
  assert.equal(summary.approval, null);
  assert.equal(summary.approvalCurrent, false);
  assert.deepEqual(snapshot(directory), before);
  assert.throws(function () { state.updateTask(directory, { '--phase': 'engineering' }); }, /approval/);
  assert.throws(function () { state.updateTask(directory, { '--status': 'completed' }); }, /approval/);
  assert.deepEqual(snapshot(directory), before);
  assert.equal(submit(directory).schemaVersion, 2);
  assert.equal(approve(directory).approvalCurrent, true);
  assert.deepEqual(state.readTask(directory).task.custom, { preserved: true });
});

test('submission rejects outside, empty, non-Markdown and directory paths without changing state', function () {
  const directory = create('invalid-plan-paths');
  const outside = path.join(project, 'outside.md');
  fs.writeFileSync(outside, '# Outside');
  fs.writeFileSync(path.join(directory, 'empty.md'), ' \n\t');
  fs.writeFileSync(path.join(directory, 'notes.txt'), '# Not Markdown');
  fs.mkdirSync(path.join(directory, 'folder.md'));
  const raw = fs.readFileSync(path.join(directory, 'task.json'), 'utf8');
  for (const input of [outside, '../proposal.md', 'empty.md', 'notes.txt', 'folder.md']) {
    assert.throws(function () { state.submitPlan(directory, { '--plan': input }); }, /Plan|plan/);
    assert.equal(fs.readFileSync(path.join(directory, 'task.json'), 'utf8'), raw);
    assert.equal(fs.existsSync(path.join(directory, '.opc-state.lock')), false);
  }
});

test('submission rejects symlinked plans when the operating system permits file links', function (context) {
  const directory = create('linked-plan');
  const original = path.join(directory, 'proposal.md');
  const linkedFile = path.join(directory, 'linked.md');
  try { fs.symlinkSync(original, linkedFile, 'file'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { context.skip('File symbolic links are unavailable: ' + error.code); return; }
    throw error;
  }
  const raw = fs.readFileSync(path.join(directory, 'task.json'), 'utf8');
  assert.throws(function () { state.submitPlan(directory, { '--plan': 'linked.md' }); }, /symbolic/);
  assert.equal(fs.readFileSync(path.join(directory, 'task.json'), 'utf8'), raw);
});

test('submission rejects linked parent directories', function (context) {
  const directory = create('linked-parent');
  const raw = fs.readFileSync(path.join(directory, 'task.json'), 'utf8');
  const folder = path.join(directory, 'real');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'plan.md'), '# Real plan');
  try { fs.symlinkSync(folder, path.join(directory, 'alias'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { context.skip('Directory links are unavailable: ' + error.code); return; }
    throw error;
  }
  assert.throws(function () { state.submitPlan(directory, { '--plan': 'alias/plan.md' }); }, /symbolic/);
  assert.equal(fs.readFileSync(path.join(directory, 'task.json'), 'utf8'), raw);
});

test('submit and approve honor the cooperative writer lock', function () {
  const directory = create('approval-lock');
  submit(directory);
  const lock = path.join(directory, '.opc-state.lock');
  fs.writeFileSync(lock, 'other writer');
  const before = snapshot(directory);
  assert.throws(function () { state.submitPlan(directory, { '--plan': 'proposal.md' }); }, /lock/);
  assert.throws(function () { approve(directory); }, /lock/);
  assert.deepEqual(snapshot(directory), before);
  fs.unlinkSync(lock);
});

test('update cannot inject a mode or approval through direct or CLI options', function () {
  const directory = create('no-approval-injection');
  const before = snapshot(directory);
  assert.throws(function () { state.updateTask(directory, { '--mode': 'review', '--status': 'completed' }); }, /Unknown update option/);
  assert.throws(function () { state.updateTask(directory, { '--approval': 'approved', '--status': 'completed' }); }, /Unknown update option/);
  for (const option of ['--mode', '--approval']) {
    const result = cp.spawnSync(process.execPath, [helper, 'update', directory, option, 'review'], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Unknown option/);
  }
  assert.deepEqual(snapshot(directory), before);
});

test('CLI exposes v2 mode, submission and explicit approval commands', function () {
  const run = function (args) {
    const result = cp.spawnSync(process.execPath, [helper].concat(args), { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const created = run(['init', project, '--title', 'CLI v2', '--goal', 'CLI workflow', '--id', 'cli-v2', '--mode', 'build']);
  assert.equal(created.schemaVersion, 2);
  fs.writeFileSync(path.join(created.taskDir, 'proposal.md'), '# Synthetic CLI proposal\n\nVerify the current proposal approval flow.\n');
  prepareReviews(created.taskDir);
  const submitted = run(['submit-plan', created.taskDir, '--plan', 'proposal.md']);
  assert.equal(submitted.approval.status, 'pending');
  const approved = run(['approve', created.taskDir, '--by', 'user', '--message', '批准']);
  assert.equal(approved.approvalCurrent, true);
  assert.equal(run(['update', created.taskDir, '--phase', 'engineering']).phase, 'engineering');
});

test('scoped approval requires an internal compatibility basis and still binds the current plan and reviews', function () {
  const directory = create('scope-compatible-approval');
  const submitted = submit(directory, '# Synthetic fixture\n\nImplement the local feature without modifying database files.\n');
  const message = '同意当前方案，开始实施，但不要修改数据库。';
  const before = snapshot(directory);
  assert.throws(() => approve(directory, message), /SCOPE_REVIEW_REQUIRED/);
  assert.throws(() => state.approvePlan(directory, { '--by': 'user', '--message': message, '--scope-reviewed': 'compatible' }), /SCOPE_REVIEW_REQUIRED/);
  assert.deepEqual(snapshot(directory), before);
  const options = { '--by': 'user', '--message': message, '--scope-reviewed': 'compatible',
    '--scope-note': 'Synthetic fixture: the submitted proposal explicitly excludes database file changes.' };
  const result = state.approvePlan(directory, options);
  assert.equal(result.approvalCurrent, true);
  assert.deepEqual(result.approval.scopeReview.constraints, ['但不要修改数据库']);
  assert.equal(result.approval.scopeReview.basis, options['--scope-note']);
  assert.equal(result.approval.scopeReview.planHash, submitted.approval.planHash);
  assert.equal(result.approval.scopeReview.planVersion, submitted.approval.planVersion);
  const approved = snapshot(directory);
  assert.equal(state.approvePlan(directory, options).action, 'unchanged');
  assert.deepEqual(snapshot(directory), approved);
  assert.throws(() => state.approvePlan(directory, { ...options, '--plan-version': '999' }), /version/);
  fs.appendFileSync(path.join(directory, 'synthetic-review-001.md'), '\nReview evidence changed.\n');
  const stale = snapshot(directory);
  assert.throws(() => state.approvePlan(directory, options), /Quality plan gate/);
  assert.deepEqual(snapshot(directory), stale);
});

test('English scope constraints work through the CLI without treating the internal check as another user approval', function () {
  const directory = create('scope-cli-approval'); submit(directory);
  const message = 'I approve the plan, but do not change the database schema.';
  let result = cp.spawnSync(process.execPath, [helper, 'approve', directory, '--by', 'user', '--message', message], { encoding: 'utf8' });
  assert.equal(result.status, 1); assert.match(result.stderr, /SCOPE_REVIEW_REQUIRED/);
  result = cp.spawnSync(process.execPath, [helper, 'approve', directory, '--by', 'user', '--message', message,
    '--scope-reviewed', 'compatible', '--scope-note', 'Synthetic fixture: the current proposal does not require schema changes.'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const approved = JSON.parse(result.stdout);
  assert.equal(approved.approvalCurrent, true);
  assert.match(approved.approval.scopeReview.constraints[0], /database schema/);
  const resubmitted = submit(directory, '# Synthetic second version\n\nChanged local feature scope.\n');
  assert.equal(resubmitted.approval.scopeReview, null);
  assert.equal(resubmitted.approval.status, 'pending');
});

test('approval diagnostics distinguish pending, changed proposal, missing source and stale review bindings', function () {
  const directory = create('diagnostic-approval');
  assert.equal(state.approvalDiagnosis(state.readTask(directory).task, directory).diagnostics[0].code, 'PLAN_NOT_SUBMITTED');
  submit(directory);
  assert.equal(state.approvalDiagnosis(state.readTask(directory).task, directory).diagnostics[0].code, 'APPROVAL_PENDING');
  approve(directory);
  const task = state.readTask(directory).task, original = fs.readFileSync(path.join(directory, 'proposal.md'));
  const fresh = state.approvalDiagnosis(task, directory);
  assert.equal(fresh.current, true); assert.deepEqual(fresh.diagnostics, []);
  fs.appendFileSync(path.join(directory, 'proposal.md'), '\nChanged proposal.\n');
  assert.ok(state.approvalDiagnosis(task, directory).diagnostics.some(item => item.code === 'PLAN_CHANGED'));
  fs.writeFileSync(path.join(directory, 'proposal.md'), original);
  fs.unlinkSync(path.join(directory, 'proposal.md'));
  const missing = state.approvalDiagnosis(task, directory);
  assert.ok(missing.diagnostics.some(item => item.code === 'PLAN_MISSING' && item.ref === 'proposal.md' && item.nextAction));
  fs.writeFileSync(path.join(directory, 'proposal.md'), original);
  fs.appendFileSync(path.join(directory, 'synthetic-review-001.md'), '\nChanged review source.\n');
  const stale = state.approvalDiagnosis(task, directory);
  assert.ok(stale.diagnostics.some(item => item.code === 'REVIEW_GATE_FAILED' && item.details.length));
  assert.ok(stale.diagnostics.some(item => item.code === 'REVIEW_FINGERPRINT_CHANGED'));
  assert.equal(state.approvalCurrent(task, directory), false);
});

test('diagnose is strictly read only for valid, missing and invalid task records and existing writer locks', function () {
  const directory = create('diagnostic-readonly'); submit(directory); approve(directory);
  let before = snapshot(directory);
  let result = cp.spawnSync(process.execPath, [helper, 'diagnose', directory], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  let diagnosis = JSON.parse(result.stdout);
  assert.equal(diagnosis.readOnly, true); assert.equal(diagnosis.approval.current, true);
  assert.equal(diagnosis.quality.remainingRework, 3); assert.deepEqual(snapshot(directory), before);
  const release = require(RUNTIME_SCRIPTS + '/opc-lock.cjs').acquire(directory, '.opc-state.lock', { purpose: 'Synthetic diagnostic read-only fixture' });
  try {
    before = snapshot(directory); diagnosis = state.diagnoseTask(directory);
    assert.ok(diagnosis.diagnostics.some(item => item.code === 'LOCK_ACTIVE'));
    assert.equal(diagnosis.implementationReady, false); assert.deepEqual(snapshot(directory), before);
  } finally { release(); }
  const raw = fs.readFileSync(path.join(directory, 'task.json'));
  fs.writeFileSync(path.join(directory, 'task.json'), '{not valid JSON'); before = snapshot(directory);
  diagnosis = state.diagnoseTask(directory);
  assert.equal(diagnosis.readable, false); assert.equal(diagnosis.diagnostics[0].code, 'TASK_INVALID');
  assert.deepEqual(snapshot(directory), before); fs.writeFileSync(path.join(directory, 'task.json'), raw);
  const missing = path.join(project, '.opc', 'tasks', 'diagnosis-never-initializes');
  before = snapshot(project); diagnosis = state.diagnoseTask(missing);
  assert.equal(diagnosis.diagnostics[0].code, 'TASK_MISSING'); assert.equal(fs.existsSync(missing), false);
  assert.deepEqual(snapshot(project), before);
  assert.throws(() => state.diagnoseTask(directory, { '--repair': 'true' }), /Unknown diagnose option/);
});

test('read-only diagnosis preserves legacy authorization without inventing retrospective review requirements', function () {
  const directory = create('diagnostic-legacy-authorized'), file = path.join(directory, 'task.json');
  const task = state.readTask(directory).task, content = '# Synthetic legacy approved proposal\n\nContinue the previously authorized local change.\n';
  fs.writeFileSync(path.join(directory, 'proposal.md'), content);
  const hash = crypto.createHash('sha256').update(content).digest('hex'), now = new Date().toISOString();
  task.phase = 'engineering'; task.status = 'running'; delete task.qualityRequired;
  task.approval = { status: 'approved', planFile: 'proposal.md', planHash: hash, planVersion: 1, submittedAt: now,
    approvedHash: hash, approvedVersion: 1, approvedAt: now, approvedBy: 'user', evidence: 'Synthetic fixture: authorization granted before review fingerprints were introduced.' };
  fs.writeFileSync(file, JSON.stringify(task)); fs.unlinkSync(path.join(directory, 'quality.json'));
  let before = snapshot(directory), diagnosis = state.diagnoseTask(directory);
  assert.equal(diagnosis.approval.current, true); assert.equal(diagnosis.implementationReady, true);
  assert.equal(diagnosis.planReview.exempt, true); assert.equal(diagnosis.planReview.legacy, true);
  assert.equal(diagnosis.planReview.required, false); assert.equal(diagnosis.planReview.passed, null);
  assert.equal(diagnosis.quality, null); assert.deepEqual(diagnosis.diagnostics, []);
  assert.deepEqual(snapshot(directory), before);
  const shown = cp.spawnSync(process.execPath, [helper, 'diagnose', directory], { encoding: 'utf8' });
  assert.equal(shown.status, 0, shown.stderr); assert.equal(JSON.parse(shown.stdout).planReview.exempt, true);
  assert.deepEqual(snapshot(directory), before);
  task.qualityRequired = true; fs.writeFileSync(file, JSON.stringify(task)); before = snapshot(directory);
  diagnosis = state.diagnoseTask(directory);
  assert.equal(diagnosis.approval.current, true); assert.equal(diagnosis.planReview.exempt, true);
  assert.equal(diagnosis.implementationReady, false);
  assert.ok(diagnosis.diagnostics.some(item => item.code === 'QUALITY_UNAVAILABLE'));
  assert.deepEqual(snapshot(directory), before);
  delete task.qualityRequired; task.approval.status = 'pending'; task.approval.approvedHash = null;
  task.approval.approvedVersion = null; task.approval.approvedAt = null; task.approval.approvedBy = null; task.approval.evidence = null;
  fs.writeFileSync(file, JSON.stringify(task)); before = snapshot(directory); diagnosis = state.diagnoseTask(directory);
  assert.equal(diagnosis.approval.current, false); assert.equal(diagnosis.implementationReady, false);
  assert.notEqual(diagnosis.planReview.exempt, true);
  assert.ok(diagnosis.diagnostics.some(item => item.code === 'REVIEW_GATE_FAILED'));
  assert.deepEqual(snapshot(directory), before);
});
