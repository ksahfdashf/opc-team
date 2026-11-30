'use strict';
// Public CLI integration only. Review identities, reports and user replies below
// are synthetic fixtures, never evidence of real model/agent or business acceptance.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const scripts = path.resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');

test('public CLIs complete a temporary build with synthetic reviews, real checks and enforced approval/return gates', { timeout: 120000 }, () => {
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporaryRoot, 'opc-cli-workflow-'));
  const project = path.join(root, 'synthetic project 中文');
  fs.mkdirSync(project);
  function cli(name, args, expectedFailure) {
    const result = cp.spawnSync(process.execPath, [path.join(scripts, name + '.cjs'), ...args], {
      cwd: project, encoding: 'utf8', shell: false, windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024
    });
    const detail = name + ' ' + args[0] + ': ' + (result.stderr || result.stdout || 'no output');
    assert.ifError(result.error);
    assert.equal(result.signal, null, detail);
    if (expectedFailure) {
      assert.notEqual(result.status, 0, detail);
      assert.match(result.stderr || result.stdout, expectedFailure, detail);
      return result;
    }
    assert.equal(result.status, 0, detail);
    return JSON.parse(result.stdout.trim());
  }
  function write(directory, file, value) {
    fs.writeFileSync(path.join(directory, file), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
  }
  function snapshot(directory) {
    const result = [];
    function walk(current) {
      for (const name of fs.readdirSync(current).sort()) {
        const file = path.join(current, name), stat = fs.lstatSync(file);
        assert.equal(stat.isSymbolicLink(), false);
        if (stat.isDirectory()) walk(file);
        else result.push({ file: path.relative(directory, file), mtimeMs: stat.mtimeMs,
          sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
      }
    }
    walk(directory);
    return result;
  }
  try {
    const initialized = cli('opc-state', ['init', project, '--id', 'synthetic-cli', '--mode', 'build',
      '--title', 'Synthetic public CLI integration', '--goal', 'Verify local CLI contracts without real agents or accounts']);
    const taskDir = initialized.taskDir;
    assert.equal(initialized.mode, 'build');
    assert.equal(path.relative(project, taskDir), path.join('.opc', 'tasks', 'synthetic-cli'));
    write(project, 'source.cjs', 'module.exports = (a, b) => a + b;\n');
    write(project, 'synthetic-check.cjs', "const assert = require('node:assert/strict');\nassert.equal(require('./source.cjs')(2, 3), 5);\n");
    write(taskDir, 'requirements.md', '# Synthetic acceptance fixture\n\nAC-001: The temporary addition fixture returns five for two plus three.\n');
    write(taskDir, 'proposal.md', '# Synthetic proposal fixture\n\nExercise the public local CLI lifecycle. All identities, reviews and replies are synthetic; no real model, independent agent or business acceptance is claimed.\n');
    write(taskDir, 'architecture.md', '# Synthetic architecture fixture\n\nARCH-001: Run a dependency-free Node assertion in this temporary project.\n');
    cli('opc-quality', ['set-requirement', taskDir, '--id', 'AC-001', '--summary', 'Synthetic addition fixture: 2 + 3 = 5',
      '--architecture', 'ARCH-001', '--files', 'source.cjs', '--checks', 'CHECK-001']);
    cli('opc-plan-review', ['init', taskDir, '--plan', 'proposal.md',
      '--author-agent', 'synthetic-author-agent', '--author-context', 'synthetic-author-context']);
    let index = 0;
    for (const role of ['product', 'architect', 'engineer', 'qa']) {
      const id = String(++index).padStart(3, '0');
      const reportFile = 'synthetic-review-' + role + '.md';
      const specFile = 'synthetic-review-' + role + '.json';
      write(taskDir, reportFile, '# Synthetic ' + role + ' review fixture\n\nThis is controlled test data. No real reviewer, model response or business approval is represented.\n');
      write(taskDir, specFile, { id: 'REVIEW-' + id, role, agentId: 'synthetic-' + role + '-agent',
        contextId: 'synthetic-' + role + '-context', verdict: 'pass', reportFile,
        summary: 'Synthetic ' + role + ' perspective for CLI contract testing',
        basis: ['Synthetic fixture exercises current-candidate binding for ' + role], findings: [] });
      cli('opc-plan-review', ['record-review', taskDir, '--spec', specFile]);
    }
    assert.equal(cli('opc-plan-review', ['check', taskDir]).passed, true);
    const submitted = cli('opc-state', ['submit-plan', taskDir, '--plan', 'proposal.md']);
    assert.equal(submitted.approval.status, 'pending');
    const pending = fs.readFileSync(path.join(taskDir, 'task.json'), 'utf8');
    cli('opc-state', ['approve', taskDir, '--by', 'user', '--message', '同意方案，但不是现在实施。'], /APPROVAL_DENIED_OR_DEFERRED/);
    assert.equal(fs.readFileSync(path.join(taskDir, 'task.json'), 'utf8'), pending);
    cli('opc-state', ['update', taskDir, '--phase', 'engineering', '--status', 'running'], /explicit user approval/);
    const approved = cli('opc-state', ['approve', taskDir, '--by', 'user', '--message', '同意方案，开始实施']);
    assert.equal(approved.approvalCurrent, true);
    cli('opc-state', ['update', taskDir, '--phase', 'engineering', '--status', 'running']);
    write(taskDir, 'synthetic-command.json', { command: [process.execPath, 'synthetic-check.cjs'],
      inputs: ['source.cjs', 'synthetic-check.cjs'], timeoutMs: 10000 });
    assert.equal(cli('opc-quality', ['record-check', taskDir, '--id', 'CHECK-001', '--stage', 'qa', '--spec', 'synthetic-command.json']).check.exitCode, 0);
    cli('opc-quality', ['record-return', taskDir, '--code', 'SOURCE_DEFECT', '--ref', 'AC-001',
      '--evidence', 'Synthetic post-check return; no real product defect is claimed', '--fix', 'Run a new synthetic regression after return registration']);
    cli('opc-quality', ['resolve-return', taskDir, '--id', 'RETURN-001', '--check', 'CHECK-001',
      '--summary', 'Synthetic attempt to reuse evidence from before registration'], /recorded after the return/);
    const unresolved = cli('opc-quality', ['check', taskDir, '--stage', 'qa'], /./);
    assert.equal(JSON.parse(unresolved.stdout).passed, false);
    write(project, 'source.cjs', '// Synthetic repair fixture; addition behavior is unchanged.\nmodule.exports = (a, b) => a + b;\n');
    assert.equal(cli('opc-quality', ['record-check', taskDir, '--id', 'CHECK-002', '--stage', 'qa', '--spec', 'synthetic-command.json']).check.exitCode, 0);
    cli('opc-quality', ['revise-requirement', taskDir, '--id', 'AC-001', '--reason', 'Synthetic repair was rechecked with a new immutable CHECK', '--checks', 'CHECK-002']);
    cli('opc-quality', ['resolve-return', taskDir, '--id', 'RETURN-001', '--check', 'CHECK-002', '--summary', 'Synthetic repair was actually rechecked by Node after registration']);
    assert.equal(cli('opc-quality', ['check', taskDir, '--stage', 'qa']).passed, true);
    cli('opc-state', ['update', taskDir, '--status', 'completed', '--phase', 'delivery'], /Quality delivery gate failed/);
    write(taskDir, 'acceptance.md', '# Synthetic CLI acceptance fixture\n\nThe temporary Node assertion executed successfully after the synthetic return. This is local toolchain integration, not real model, agent, customer or production acceptance.\n');
    cli('opc-quality', ['record-delivery', taskDir, '--tier', '开发版', '--entry', 'node synthetic-check.cjs',
      '--reviewer', 'synthetic-cli-director', '--evidence', 'acceptance.md']);
    assert.equal(cli('opc-quality', ['check', taskDir, '--stage', 'delivery']).passed, true);
    assert.equal(cli('opc-state', ['update', taskDir, '--status', 'completed', '--phase', 'delivery']).status, 'completed');
    const beforeShow = snapshot(project);
    const shown = cli('opc-state', ['show', taskDir]);
    assert.equal(shown.status, 'completed');
    assert.equal(shown.phase, 'delivery');
    assert.equal(shown.approvalCurrent, true);
    assert.equal(cli('opc-quality', ['show', taskDir]).returns, 1);
    const reviewLedger = cli('opc-plan-review', ['show', taskDir]);
    assert.equal(reviewLedger.reviews.length, 4);
    assert.ok(reviewLedger.reviews.every(review => review.agentId.startsWith('synthetic-')));
    assert.deepEqual(snapshot(project), beforeShow, 'show commands must not change project bytes, timestamps or file membership');
  } finally {
    assert.equal(path.dirname(root), temporaryRoot);
    assert.ok(path.basename(root).startsWith('opc-cli-workflow-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
