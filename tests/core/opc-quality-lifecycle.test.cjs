'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const scripts = path.resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const state = require(path.join(scripts, 'opc-state.cjs'));
const quality = require(path.join(scripts, 'opc-quality.cjs'));
const { seedReviews } = require('./opc-plan-review.test-helper.cjs');
const temporaryRoot = fs.realpathSync(os.tmpdir());
const root = fs.mkdtempSync(path.join(temporaryRoot, 'opc-quality-lifecycle-'));
let fixtureNumber = 0;
test.after(() => {
  assert.equal(path.dirname(root), temporaryRoot);
  assert.ok(path.basename(root).startsWith('opc-quality-lifecycle-'));
  fs.rmSync(root, { recursive: true, force: true });
});
function fixture(mode = 'build') {
  const project = path.join(root, 'project-' + (++fixtureNumber));
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'source.cjs'), 'module.exports = 1;\n');
  const taskDir = state.initTask(project, { '--id': 'example', '--title': 'Synthetic lifecycle fixture',
    '--goal': 'Exercise quality evidence ordering and initialization', '--mode': mode }).taskDir;
  if (mode !== 'review') {
    fs.writeFileSync(path.join(taskDir, 'proposal.md'), '# Synthetic fixture proposal\n');
    quality.setRequirement(taskDir, { '--id': 'AC-001', '--summary': 'Synthetic source exports one',
      '--architecture': 'ARCH-001', '--files': 'source.cjs', '--checks': 'CHECK-001' });
    seedReviews(taskDir, { requirements: false });
    state.submitPlan(taskDir, { '--plan': 'proposal.md' });
    state.approvePlan(taskDir, { '--by': 'user', '--message': '同意方案，开始实施' });
  }
  return { project, taskDir };
}
function command(taskDir, id = 'CHECK-001', stage = 'qa') {
  const spec = id + '.json';
  fs.writeFileSync(path.join(taskDir, spec), JSON.stringify({
    command: [process.execPath, '-e', "require('node:assert/strict').equal(require('./source.cjs'), 1)"],
    inputs: ['source.cjs'], timeoutMs: 10000
  }));
  return quality.recordCheck(taskDir, { '--id': id, '--stage': stage, '--spec': spec });
}
function defect(taskDir) {
  return quality.recordReturn(taskDir, { '--code': 'SOURCE_DEFECT', '--ref': 'AC-001',
    '--evidence': 'Synthetic additional defect found after the original check',
    '--fix': 'Repair and run a new regression check' });
}
function resolve(taskDir, checkId) {
  return quality.resolveReturn(taskDir, { '--id': 'RETURN-001', '--check': checkId,
    '--summary': 'Synthetic repair and regression evidence' });
}
function mapCheck(taskDir, checkId) {
  quality.reviseRequirement(taskDir, { '--id': 'AC-001', '--reason': 'Map current regression evidence', '--checks': checkId });
}
function editLedger(taskDir, edit) {
  const file = path.join(taskDir, 'quality.json');
  const ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
  edit(ledger);
  fs.writeFileSync(file, JSON.stringify(ledger, null, 2) + '\n');
}
test('a return rejects old passing evidence and accepts a new mapped check even when timestamps are identical', () => {
  const { taskDir } = fixture();
  const original = Date.prototype.toISOString;
  Date.prototype.toISOString = () => '2026-01-01T00:00:00.000Z';
  try {
    command(taskDir);
    defect(taskDir);
    assert.throws(() => resolve(taskDir, 'CHECK-001'), /recorded after the return/);
    assert.equal(quality.readLedger(taskDir).returns[0].status, 'open');
    command(taskDir, 'CHECK-002');
    mapCheck(taskDir, 'CHECK-002');
    resolve(taskDir, 'CHECK-002');
    assert.equal(quality.check(taskDir, { '--stage': 'qa' }).passed, true);
  } finally { Date.prototype.toISOString = original; }
});
test('QA and delivery gates reject a return resolution restored with evidence older than its registration', () => {
  const { taskDir } = fixture();
  command(taskDir);
  fs.writeFileSync(path.join(taskDir, 'acceptance.md'), '# Synthetic acceptance\n');
  quality.recordDelivery(taskDir, { '--tier': '开发版', '--entry': 'Synthetic fixture',
    '--reviewer': 'synthetic-director', '--evidence': 'acceptance.md' });
  defect(taskDir);
  editLedger(taskDir, ledger => {
    ledger.returns[0].status = 'resolved';
    ledger.returns[0].resolution = { checkId: 'CHECK-001', summary: 'Synthetic restored stale resolution', at: new Date().toISOString() };
  });
  for (const stage of ['qa', 'delivery']) {
    const result = quality.check(taskDir, { '--stage': stage });
    assert.equal(result.passed, false, stage);
    assert.ok(result.errors.some(error => /recorded after the return/.test(error)), result.errors.join('; '));
  }
});
test('legacy returns without a check snapshot reject old evidence but retain fresh-check compatibility', () => {
  const { taskDir } = fixture();
  command(taskDir);
  defect(taskDir);
  editLedger(taskDir, ledger => {
    delete ledger.returns[0].checkIdsAtReturn;
    ledger.returns[0].at = ledger.checks[0].observedAt;
  });
  assert.throws(() => resolve(taskDir, 'CHECK-001'), /recorded after the return/);
  command(taskDir, 'CHECK-002');
  mapCheck(taskDir, 'CHECK-002');
  resolve(taskDir, 'CHECK-002');
  assert.equal(quality.check(taskDir, { '--stage': 'qa' }).passed, true);
});
test('malformed return check snapshots fail closed instead of falling back to timestamps', () => {
  const { taskDir } = fixture();
  command(taskDir);
  defect(taskDir);
  command(taskDir, 'CHECK-002');
  mapCheck(taskDir, 'CHECK-002');
  editLedger(taskDir, ledger => { ledger.returns[0].checkIdsAtReturn = 'invalid'; });
  assert.throws(() => resolve(taskDir, 'CHECK-002'), /Return check history snapshot is invalid/);
});
test('quality initialization owns the writer lock before publishing and rejects a competing initializer', () => {
  const { taskDir } = fixture('review');
  const original = fs.writeFileSync;
  let raced = false, competitor;
  fs.writeFileSync = function (file, ...args) {
    if (!raced && path.dirname(String(file)) === taskDir && /^\.quality-.*\.tmp$/.test(path.basename(String(file)))) {
      raced = true;
      const code = 'const q=require(' + JSON.stringify(path.join(scripts, 'opc-quality.cjs')) + ');' +
        'q.init(' + JSON.stringify(taskDir) + ',{});' +
        'q.setRequirement(' + JSON.stringify(taskDir) + ',{"--id":"AC-001","--summary":"Competing writer requirement"});';
      competitor = cp.spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    }
    return original.call(fs, file, ...args);
  };
  try { quality.init(taskDir, {}); } finally { fs.writeFileSync = original; }
  assert.equal(raced, true);
  assert.notEqual(competitor.status, 0, 'a competing initializer must not report success and then lose its registered requirement');
  assert.match(competitor.stderr, /Another update holds \.opc-quality\.lock/);
  quality.setRequirement(taskDir, { '--id': 'AC-001', '--summary': 'Preserved after successful initialization' });
  const saved = fs.readFileSync(path.join(taskDir, 'quality.json'), 'utf8');
  assert.throws(() => quality.init(taskDir, {}), /already exists/);
  assert.equal(fs.readFileSync(path.join(taskDir, 'quality.json'), 'utf8'), saved);
});
