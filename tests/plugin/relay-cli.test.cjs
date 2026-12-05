'use strict';
// Real local CLI execution with synthetic task/member/message data only.
// This never dispatches real agents or verifies native-client delivery.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const scripts = path.resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');

test('public relay CLIs enforce audited completion and keep strict unavailable without an adapter', { timeout: 180000 }, () => {
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporaryRoot, 'opc-audited-cli-'));
  const project = path.join(root, 'synthetic project 中文');
  fs.mkdirSync(project);
  let sequence = 0;
  function cli(module, args, failure) {
    const result = cp.spawnSync(process.execPath, [path.join(scripts, module + '.cjs'), ...args], {
      cwd: project, encoding: 'utf8', windowsHide: true, shell: false, timeout: 30000, maxBuffer: 2 * 1024 * 1024
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null, result.stderr);
    if (failure) {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr || result.stdout, failure);
      return result;
    }
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  }
  function spec(taskDir, action, value) {
    const name = 'synthetic-spec-' + (++sequence) + '.json';
    fs.writeFileSync(path.join(taskDir, name), JSON.stringify(value) + '\n');
    return cli('opc-relay-control', [action, taskDir, '--spec', name]);
  }
  function snapshot(taskDir) {
    return Object.fromEntries(fs.readdirSync(taskDir).sort().map(name => {
      const file = path.join(taskDir, name), stat = fs.lstatSync(file);
      return [name, { mtime: stat.mtimeMs, bytes: stat.size, hash: stat.isFile()
        ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null }];
    }));
  }
  function task(id, mode) {
    const created = cli('opc-state', ['init', project, '--id', id, '--mode', 'review',
      '--title', 'Synthetic audited CLI fixture', '--goal', 'Verify local relay gates without real agents or business acceptance']);
    cli('opc-state', ['configure-relay', created.taskDir, '--mode', mode]);
    return created.taskDir;
  }
  function member(taskDir) {
    spec(taskDir, 'register', { assignmentId: 'QA-1', role: 'qa', phase: 'intake' });
    spec(taskDir, 'bind', { assignmentId: 'QA-1', agentId: 'synthetic-qa-agent', name: '沈岚' });
    const event = spec(taskDir, 'event', { assignmentId: 'QA-1', sourceEventId: 'synthetic-public-1',
      phase: 'intake', public: true, text: 'This public report is synthetic CLI test data, not a real agent response.' });
    spec(taskDir, 'finish', { assignmentId: 'QA-1', outcome: 'completed' });
    return event.eventId;
  }
  try {
    const audited = task('audited-cli', 'audited');
    const eventId = member(audited);
    const before = snapshot(audited);
    cli('opc-state', ['update', audited, '--phase', 'qa'], /Relay presentation gate failed/);
    const rendered = cli('opc-relay-control', ['render', audited, '--id', eventId]);
    assert.match(rendered.markdown, /主持人转播/);
    assert.equal(cli('opc-state', ['diagnose', audited]).presentationReady, false);
    assert.deepEqual(snapshot(audited), before, 'Failed gates, rendering and diagnosis are read only');
    spec(audited, 'declare', { eventId });
    const checked = cli('opc-relay-control', ['check', audited]);
    assert.equal(checked.passed, true);
    assert.equal(checked.deliveryProof, false);
    assert.equal(checked.verifiedCoverageComplete, false);
    cli('opc-state', ['update', audited, '--phase', 'qa']);
    assert.equal(cli('opc-state', ['update', audited, '--status', 'completed', '--phase', 'delivery']).status, 'completed');

    const strict = task('strict-cli', 'strict');
    const strictEvent = member(strict);
    spec(strict, 'declare', { eventId: strictEvent });
    const strictBefore = snapshot(strict);
    cli('opc-state', ['update', strict, '--status', 'completed'], /Relay presentation gate failed/);
    cli('opc-relay-control', ['verify', strict], /no CLI verification/);
    assert.equal(cli('opc-state', ['diagnose', strict]).presentationReady, false);
    assert.deepEqual(snapshot(strict), strictBefore, 'Strict rejection never grants approval or rewrites evidence');
  } finally {
    assert.equal(path.dirname(root), temporaryRoot);
    assert.ok(path.basename(root).startsWith('opc-audited-cli-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
