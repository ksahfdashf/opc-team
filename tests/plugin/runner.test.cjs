'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'opc-plugin-reporter-'));
const source = path.resolve(__dirname, '../../scripts'); let serial = 0;
function fixture(sourceText) {
  const dir = path.join(root, 'workspace-' + (++serial)); fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  for (const file of ['run-tests.cjs', 'test-event-reporter.cjs']) fs.copyFileSync(path.join(source, file), path.join(dir, 'scripts', file));
  fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0'); fs.mkdirSync(path.join(dir, 'tests/core'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tests/core/synthetic.test.cjs'), sourceText);
  return { dir, runner: path.join(dir, 'scripts/run-tests.cjs') };
}
function run(f, ...args) { return cp.spawnSync(process.execPath, [f.runner, ...args], { encoding: 'utf8', windowsHide: true, env: { ...process.env, NODE_TEST_CONTEXT: '' } }); }
test.after(() => { assert.ok(path.basename(root).startsWith('opc-plugin-reporter-')); fs.rmSync(root, { recursive: true, force: true }); });
test('report counts come from real Node events and historical files are never overwritten', () => {
  const f = fixture("const t=require('node:test');t('actual pass',()=>{});t('intentional skip',{skip:'Synthetic fixture skip'},()=>{});");
  const output = path.join(f.dir, 'test-results/result.json'), log = path.join(f.dir, 'test-results/events.jsonl');
  const first = run(f, '--output', output, '--log', log); assert.equal(first.status, 0, first.stderr);
  const result = JSON.parse(fs.readFileSync(output, 'utf8')); assert.equal(result.success, true); assert.equal(result.sourceStable, true); assert.equal(result.counts.total, 2); assert.equal(result.counts.passed, 1); assert.equal(result.counts.skipped, 1);
  const events = fs.readFileSync(log, 'utf8').trim().split(/\r?\n/).map(JSON.parse); assert.ok(events.some(e => e.type === 'test:summary'));
  const before = fs.readFileSync(output), repeated = run(f, '--output', output); assert.equal(repeated.status, 1); assert.match(JSON.parse(repeated.stdout).error, /already exists/); assert.deepEqual(fs.readFileSync(output), before);
});
test('a real failed test remains failed and test output cannot be placed into plugin source', () => {
  const f = fixture("require('node:test')('actual failure',()=>{throw new Error('Synthetic deliberate failure')});");
  const failed = run(f); assert.equal(failed.status, 1); const result = JSON.parse(failed.stdout); assert.equal(result.success, false); assert.equal(result.counts.failed, 1); assert.ok(result.failures.some(x => x.name === 'actual failure'));
  const unsafe = path.join(f.dir, 'plugins/opc-team/result.json'), rejected = run(f, '--output', unsafe); assert.equal(rejected.status, 1); assert.equal(fs.existsSync(unsafe), false);
});
test('tracked source mutation during a test invalidates a green exit code', () => {
  const f = fixture("const fs=require('node:fs'),path=require('node:path');require('node:test')('source drift',()=>fs.appendFileSync(path.resolve(__dirname,'../../VERSION'),'changed'));");
  const r = run(f); assert.equal(r.status, 1); const result = JSON.parse(r.stdout); assert.equal(result.exitCode, 0); assert.equal(result.sourceStable, false); assert.equal(result.success, false); assert.match(result.error, /source changed/i);
});
test('report paths cannot follow a junction back into plugin source', () => {
  const f = fixture("require('node:test')('pass',()=>{});"), production = path.join(f.dir, 'plugins/opc-team'), alias = path.join(f.dir, 'test-results/alias');
  fs.mkdirSync(production, { recursive: true }); fs.mkdirSync(path.dirname(alias), { recursive: true }); fs.symlinkSync(production, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const result = run(f, '--output', path.join(alias, 'report.json')); assert.equal(result.status, 1); assert.match(JSON.parse(result.stdout).error, /links|junctions/); assert.equal(fs.existsSync(path.join(production, 'report.json')), false);
});

test('schema, validator metadata and documentation drift invalidate a green test run', () => {
  for (const relative of ['schemas/agent-plugins/1.0.0/plugin.schema.json', 'schemas/validator/package.json', 'schemas/validator/package-lock.json', 'docs/VALIDATION.md', 'CONTRIBUTING.md', 'SECURITY.md', 'SUPPORT.md', 'CODE_OF_CONDUCT.md', '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/pull_request_template.md']) {
    const f = fixture("const fs=require('node:fs'),path=require('node:path');require('node:test')('tracked metadata drift',()=>fs.appendFileSync(path.resolve(__dirname,'../../'," + JSON.stringify(relative) + "),'changed'));");
    const target = path.join(f.dir, relative); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, '{}');
    const result = run(f); assert.equal(result.status, 1, relative);
    const report = JSON.parse(result.stdout); assert.equal(report.exitCode, 0); assert.equal(report.sourceStable, false);
    assert.equal(report.success, false); assert.match(report.error, /source changed/i);
  }
});

test('source snapshots include validation inputs without scanning installed dependencies', () => {
  const f = fixture("require('node:test')('pass',()=>{});");
  for (const relative of ['schemas/agent-plugins/1.0.0/source.json', 'schemas/validator/package.json', 'schemas/validator/package-lock.json', 'schemas/validator/node_modules/fixture/index.js']) {
    const target = path.join(f.dir, relative); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, '{}');
  }
  const tracked = require(f.runner).trackedFiles([]);
  assert.ok(tracked.includes(path.join(f.dir, 'schemas/agent-plugins/1.0.0/source.json')));
  assert.ok(tracked.includes(path.join(f.dir, 'schemas/validator/package-lock.json')));
  assert.ok(!tracked.some(file => file.includes('node_modules')));
});
