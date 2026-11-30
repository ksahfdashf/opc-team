'use strict';
// Temporary synthetic records only, never real user or agent acceptance.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const crypto = require('node:crypto'), cp = require('node:child_process');
const { seedReviews } = require('../core/opc-plan-review.test-helper.cjs');
const scripts = path.resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
function snapshot(directory) {
  const result = {};
  function visit(current) { for (const name of fs.readdirSync(current).sort()) {
    const file = path.join(current, name), stat = fs.lstatSync(file);
    assert.equal(stat.isSymbolicLink(), false);
    if (stat.isDirectory()) visit(file);
    else result[path.relative(directory, file)] = { mtimeMs: stat.mtimeMs,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') };
  } }
  visit(directory); return result;
}
test('relay public CLIs preserve an approved synthetic build and never imply client delivery', { timeout: 120000 }, () => {
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporaryRoot, 'opc-relay-cli-'));
  const project = path.join(root, 'synthetic project 中文'); fs.mkdirSync(project);
  function write(directory, file, value) { fs.writeFileSync(path.join(directory, file),
    typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'); }
  function cli(name, args, options = {}) {
    const result = cp.spawnSync(process.execPath, [path.join(scripts, name + '.cjs'), ...args], {
      cwd: project, encoding: 'utf8', shell: false, windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024 });
    assert.ifError(result.error); assert.equal(result.signal, null, result.stderr || result.stdout);
    if (options.failure) { assert.notEqual(result.status, 0); assert.match(result.stderr || result.stdout, options.failure); return result; }
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return options.markdown ? result.stdout : JSON.parse(result.stdout);
  }
  try {
    write(project, 'host.json', { id: 'M-D01', kind: 'opening', origin: 'host', agentId: 'synthetic-main',
      hostAgentId: 'synthetic-main', name: '林予安', role: 'director', public: true,
      identitySource: 'reported', text: 'Synthetic opening.\n\nNo client delivery is asserted.' });
    const noTaskBefore = snapshot(project);
    const formatted = cli('opc-relay', ['format', '--spec', path.join(project, 'host.json')]);
    assert.equal(formatted.deliveryProof, false);
    assert.match(formatted.markdown, /^主持人播报｜林予安·交付负责人·M-D01\n\n> /);
    assert.deepEqual(snapshot(project), noTaskBefore, 'format must not create a task, lock or ledger');
    const taskDir = cli('opc-state', ['init', project, '--id', 'synthetic-relay', '--mode', 'build',
      '--title', 'Synthetic relay integration', '--goal', 'Verify presentation and business separation']).taskDir;
    write(project, 'source.cjs', 'module.exports = 1;\n');
    write(taskDir, 'proposal.md', '# Synthetic relay proposal\n\nControlled test data; no actual business approval.\n');
    write(taskDir, 'requirements.md', '# Synthetic acceptance\n\nAC-001: relay preserves business records.\n');
    write(taskDir, 'architecture.md', '# Synthetic design\n\nARCH-001: independent presentation ledger.\n');
    cli('opc-quality', ['set-requirement', taskDir, '--id', 'AC-001', '--summary', 'Synthetic relay separation',
      '--architecture', 'ARCH-001', '--files', 'source.cjs']);
    assert.equal(seedReviews(taskDir).passed, true);
    cli('opc-state', ['submit-plan', taskDir, '--plan', 'proposal.md']);
    assert.equal(cli('opc-state', ['approve', taskDir, '--by', 'user', '--message', '同意方案，开始实施']).approvalCurrent, true);
    cli('opc-state', ['update', taskDir, '--phase', 'engineering', '--status', 'running']);
    const businessSnapshot = () => Object.fromEntries(['task.json', 'quality.json', 'plan-review.json'].map(file => {
      const absolute = path.join(taskDir, file);
      return [file, { bytes: fs.readFileSync(absolute).toString('base64'), mtimeMs: fs.statSync(absolute).mtimeMs }];
    }));
    const businessBefore = businessSnapshot();
    write(taskDir, 'public.md', 'Synthetic private context.\nSource review complete.\n\n> Nested public quote.\nNext: verify deliverable.\nSynthetic appendix.');
    write(taskDir, 'member.json', { id: 'M-Q01', phase: 'qa', kind: 'review', origin: 'member',
      agentId: 'synthetic-qa', name: '唐知微', role: 'qa', public: true, identitySource: 'reported',
      source: { file: 'public.md', startLine: 2, endLine: 5 } });
    const missingBefore = snapshot(project);
    assert.equal(cli('opc-relay', ['show', taskDir]).exists, false);
    cli('opc-relay', ['check', taskDir], { failure: /No relay ledger/ });
    assert.deepEqual(snapshot(project), missingBefore);
    assert.equal(cli('opc-relay', ['record', taskDir, '--spec', 'member.json']).status, 'pending');
    const recorded = snapshot(project);
    assert.equal(cli('opc-relay', ['record', taskDir, '--spec', 'member.json']).action, 'unchanged');
    assert.deepEqual(snapshot(project), recorded, 'idempotent record must preserve timestamps');
    const rendered = cli('opc-relay', ['render', taskDir, '--id', 'M-Q01']);
    assert.equal(rendered.deliveryProof, false);
    assert.match(rendered.markdown, /^主持人转播｜唐知微·质量负责人·M-Q01\n\n> Source review complete\./);
    assert.ok(rendered.markdown.includes('> > Nested public quote.'));
    assert.ok(!rendered.markdown.includes('private context') && !rendered.markdown.includes('appendix'));
    assert.equal(cli('opc-relay', ['render', taskDir, '--id', 'M-Q01', '--format', 'markdown'], { markdown: true }), rendered.markdown);
    cli('opc-relay', ['check', taskDir], { failure: /host has not registered relay/ });
    cli('opc-relay', ['mark-relayed', taskDir, '--id', 'M-Q01', '--render-hash', '0'.repeat(64)], { failure: /hash/ });
    assert.deepEqual(snapshot(project), recorded, 'reads and rejected registration must preserve the project');
    const args = ['mark-relayed', taskDir, '--id', 'M-Q01', '--render-hash', rendered.renderHash, '--message-id', 'synthetic-host-message'];
    assert.equal(cli('opc-relay', args).deliveryProof, false);
    const acknowledged = snapshot(project);
    assert.equal(cli('opc-relay', args).action, 'unchanged');
    assert.equal(cli('opc-relay', ['check', taskDir]).passed, true);
    const shown = cli('opc-relay', ['show', taskDir]);
    assert.deepEqual(shown.pending, []); assert.deepEqual(shown.registered, ['M-Q01']);
    assert.equal(shown.deliveryProof, false); assert.deepEqual(snapshot(project), acknowledged);
    assert.deepEqual(businessSnapshot(), businessBefore, 'relay must preserve approval, quality and review bytes and mtime');
    fs.appendFileSync(path.join(taskDir, 'public.md'), '\nChanged synthetic appendix.');
    cli('opc-relay', ['render', taskDir, '--id', 'M-Q01'], { failure: /stale/ });
    assert.equal(JSON.parse(cli('opc-relay', ['check', taskDir], { failure: /stale/ }).stdout).passed, false);
    assert.deepEqual(businessSnapshot(), businessBefore);
  } finally {
    assert.equal(path.dirname(root), temporaryRoot); assert.ok(path.basename(root).startsWith('opc-relay-cli-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
