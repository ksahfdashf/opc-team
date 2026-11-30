'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const scripts = path.resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const state = require(path.join(scripts, 'opc-state.cjs'));
const quality = require(path.join(scripts, 'opc-quality.cjs'));

function fixture(t, file = 'src/value.cjs') {
  const temporary = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporary, 'opc-quality-paths-'));
  t.after(() => {
    assert.equal(path.dirname(root), temporary);
    assert.ok(path.basename(root).startsWith('opc-quality-paths-'));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const project = path.join(root, 'Project With Spaces');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src/value.cjs'), 'module.exports = 7;\n');
  const taskDir = state.initTask(project, { '--id': 'quality-paths', '--title': 'Synthetic path coverage',
    '--goal': 'Compare project-relative file identity', '--mode': 'review' }).taskDir;
  quality.init(taskDir, {});
  quality.setRequirement(taskDir, { '--id': 'AC-001', '--summary': 'Value is covered',
    '--architecture': 'ARCH-001', '--files': file, '--checks': 'CHECK-001' });
  fs.writeFileSync(path.join(taskDir, 'command.json'), JSON.stringify({
    command: [process.execPath, '-e', 'require("node:assert/strict").equal(require("./src/value.cjs"), 7);'],
    inputs: ['src/value.cjs'], timeoutMs: 10000
  }));
  return { root, project, taskDir };
}
function record(taskDir, id = 'CHECK-001') {
  const result = quality.recordCheck(taskDir, { '--id': id, '--stage': 'qa', '--spec': 'command.json' });
  assert.equal(result.check.exitCode, 0, JSON.stringify(result));
  return quality.readLedger(taskDir).checks.find(check => check.id === id);
}
function assertPassed(taskDir) {
  const result = quality.check(taskDir, { '--stage': 'qa' });
  assert.equal(result.passed, true, result.errors.join('; '));
}
function patchLedger(taskDir, change) {
  const file = path.join(taskDir, 'quality.json');
  const ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(ledger);
  fs.writeFileSync(file, JSON.stringify(ledger, null, 2) + '\n');
  return fs.readFileSync(file, 'utf8');
}

test('native path.join requirement paths match normalized command snapshots', t => {
  const native = path.join('src', 'value.cjs');
  const { taskDir } = fixture(t, native);
  const check = record(taskDir);
  assert.equal(quality.readLedger(taskDir).requirements[0].files[0], native);
  assert.ok(check.inputs.some(input => input.file === 'src/value.cjs'));
  assertPassed(taskDir);
});

test('dot and parent-segment spellings cover the same project file', t => {
  for (const file of ['./src/value.cjs', 'src/../src/value.cjs']) {
    const { taskDir } = fixture(t, file);
    record(taskDir);
    assertPassed(taskDir);
  }
});

test('revised equivalent paths retain coverage and can resolve a return', t => {
  const { taskDir } = fixture(t);
  record(taskDir);
  quality.recordReturn(taskDir, { '--code': 'TRACE_GAP', '--ref': 'AC-001',
    '--evidence': 'Synthetic mapping review', '--fix': 'Use the native relative spelling' });
  assert.throws(() => quality.resolveReturn(taskDir, { '--id': 'RETURN-001', '--check': 'CHECK-001',
    '--summary': 'An old check cannot verify a newly reviewed mapping' }), /recorded after the return/);
  const native = '.' + path.sep + path.join('src', 'value.cjs');
  quality.reviseRequirement(taskDir, { '--id': 'AC-001', '--reason': 'Equivalent native spelling and fresh verification', '--files': native, '--checks': 'CHECK-002' });
  assert.equal(quality.readLedger(taskDir).revisions[0].previous.files[0], 'src/value.cjs');
  assert.equal(quality.readLedger(taskDir).requirements[0].files[0], native);
  record(taskDir, 'CHECK-002');
  quality.resolveReturn(taskDir, { '--id': 'RETURN-001', '--check': 'CHECK-002', '--summary': 'Fresh verification confirms the same source remains covered' });
  assertPassed(taskDir);
});

test('legacy ledger input spellings remain compatible without rewriting records', t => {
  const { taskDir } = fixture(t);
  record(taskDir);
  const before = patchLedger(taskDir, ledger => {
    for (const input of ledger.checks[0].inputs) input.file = '.' + path.sep + path.join(...input.file.split('/'));
  });
  assertPassed(taskDir);
  assert.equal(fs.readFileSync(path.join(taskDir, 'quality.json'), 'utf8'), before);
});

test('same basename and contents in a different directory do not count as coverage', t => {
  const { project, taskDir } = fixture(t);
  record(taskDir);
  fs.mkdirSync(path.join(project, 'different'));
  fs.copyFileSync(path.join(project, 'src/value.cjs'), path.join(project, 'different/value.cjs'));
  quality.reviseRequirement(taskDir, { '--id': 'AC-001', '--reason': 'Actually different file', '--files': 'different/value.cjs' });
  const result = quality.check(taskDir, { '--stage': 'qa' });
  assert.equal(result.passed, false);
  assert.ok(result.errors.some(error => error.includes('check does not cover different/value.cjs')), result.errors.join('; '));
});

test('equally spelled out-of-project requirements and inputs remain rejected', t => {
  const { root, taskDir } = fixture(t);
  record(taskDir);
  fs.writeFileSync(path.join(root, 'outside.cjs'), 'module.exports = 7;\n');
  const outside = '../outside.cjs';
  const before = patchLedger(taskDir, ledger => {
    ledger.requirements[0].files = [outside];
    ledger.checks[0].inputs[0].file = outside;
  });
  const result = quality.check(taskDir, { '--stage': 'qa' });
  assert.equal(result.passed, false);
  assert.ok(result.errors.some(error => /escapes/.test(error)), result.errors.join('; '));
  assert.equal(fs.readFileSync(path.join(taskDir, 'quality.json'), 'utf8'), before);
});
