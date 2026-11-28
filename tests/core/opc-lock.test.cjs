'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const TEST_TEMP = require('node:fs').realpathSync(require('node:os').tmpdir());
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { once } = require('node:events');
const locks = require(RUNTIME_SCRIPTS + '/opc-lock.cjs');
const root = fs.mkdtempSync(path.join(TEST_TEMP, 'opc-lock-tests-'));
let next = 0;
const fixture = () => { const d = path.join(root, String(++next)); fs.mkdirSync(d); return d; };
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
async function holder(d, name = '.opc-test.lock') {
  const child = cp.spawn(process.execPath, ['-e', "const locks=require(process.argv[1]);const release=locks.acquire(process.argv[2],process.argv[3],{purpose:'isolated crash fixture'});process.stdout.write(JSON.stringify(release.owner)+'\\n');setInterval(()=>{},1000);", path.join(RUNTIME_SCRIPTS, 'opc-lock.cjs'), d, name], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let output = '', error = ''; child.stderr.on('data', value => { error += value; });
  const metadata = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('Owner fixture timed out: ' + error)); }, 15000);
    child.stdout.on('data', value => { output += value; try { const data = JSON.parse(output.trim()); clearTimeout(timer); resolve(data); } catch (_) {} });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('Owner fixture exited before readiness: ' + error)); });
  });
  return { child, metadata };
}
async function stop(child) { if (child.exitCode !== null || child.signalCode !== null) return; const ended = once(child, 'exit'); child.kill(); await ended; }
test('owner metadata, read-only doctor, cooperative exclusion and idempotent release', () => {
  const d = fixture(), name = '.opc-test.lock', release = locks.acquire(d, name, { purpose: 'basic test' });
  const file = path.join(d, name), raw = fs.readFileSync(file, 'utf8'), modified = fs.statSync(file).mtimeMs;
  const shown = locks.doctor(d, name); assert.equal(shown.status, 'active'); assert.equal(shown.owner.pid, process.pid); assert.ok(shown.owner.processStart); assert.match(shown.owner.token, /^[a-f0-9]{48}$/);
  assert.throws(() => locks.acquire(d, name), /holds/); assert.equal(fs.readFileSync(file, 'utf8'), raw); assert.equal(fs.statSync(file).mtimeMs, modified);
  release(); release(); assert.equal(locks.doctor(d, name).status, 'absent');
});
test('an old timestamp never makes a live owner recoverable', async t => {
  const d = fixture(), name = '.opc-test.lock', { child, metadata } = await holder(d, name); t.after(() => stop(child));
  metadata.acquiredAt = '2000-01-01T00:00:00.000Z'; fs.writeFileSync(path.join(d, name), JSON.stringify(metadata));
  const diagnosis = locks.doctor(d, name); assert.ok(['active', 'unknown'].includes(diagnosis.status)); assert.equal(diagnosis.recoverable, false);
  assert.throws(() => locks.recover(d, name, { ...metadata, reason: 'Age must not authorize recovery' }), /Refusing recovery/);
  assert.ok(fs.existsSync(path.join(d, name)));
});
test('abrupt exit requires exact owner confirmation and produces an audit before safe reuse', async () => {
  const d = fixture(), name = '.opc-test.lock', { child, metadata } = await holder(d, name); await stop(child);
  assert.equal(locks.doctor(d, name).status, 'stale');
  for (const wrong of [{ token: 'a'.repeat(48) }, { pid: metadata.pid + 1 }, { processStart: 'wrong start' }]) {
    assert.throws(() => locks.recover(d, name, { ...metadata, ...wrong, reason: 'Wrong owner fixture' }), /owner changed/);
    assert.ok(fs.existsSync(path.join(d, name)));
  }
  assert.throws(() => locks.recover(d, name, metadata), /reason/);
  const result = locks.recover(d, name, { ...metadata, reason: 'Confirmed isolated owner process exited' });
  assert.equal(result.action, 'recovered');
  const audit = JSON.parse(fs.readFileSync(result.audit, 'utf8')); assert.equal(audit.status, 'recovered'); assert.equal(audit.owner.token, metadata.token); assert.ok(audit.recoveredBy.processStart);
  const release = locks.acquire(d, name); release();
});
test('a reused PID is distinguished by its creation time, not by pid liveness alone', () => {
  const d = fixture(), script = "const cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path');Object.defineProperty(process,'platform',{value:'win32'});cp.execFileSync=()=> '222';const locks=require(process.argv[1]),d=process.argv[2],name='.opc-test.lock';const old={...locks.owner('synthetic PID reuse fixture'),processStart:'win-ticks:111',processStartVerified:true};fs.writeFileSync(path.join(d,name),JSON.stringify(old));const diagnosis=locks.doctor(d,name);locks.recover(d,name,{...old,reason:'Synthetic reused-pid regression'});process.stdout.write(JSON.stringify({diagnosis,after:locks.doctor(d,name)}));";
  const result = cp.spawnSync(process.execPath, ['-e', script, path.join(RUNTIME_SCRIPTS, 'opc-lock.cjs'), d], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr); const shown = JSON.parse(result.stdout);
  assert.equal(shown.diagnosis.status, 'stale'); assert.match(shown.diagnosis.reason, /reused/); assert.equal(shown.after.status, 'absent');
});
test('legacy, malformed, foreign-host and linked locks are never guessed to be stale', t => {
  const d = fixture(), name = '.opc-test.lock', file = path.join(d, name); fs.writeFileSync(file, '');
  assert.equal(locks.doctor(d, name).status, 'invalid');
  assert.throws(() => locks.recover(d, name, { ...locks.owner('invalid fixture'), reason: 'Must refuse' }));
  fs.writeFileSync(file, JSON.stringify({ ...locks.owner('foreign fixture'), hostname: 'another-host.invalid' }));
  assert.equal(locks.doctor(d, name).status, 'unknown');
  fs.unlinkSync(file); fs.writeFileSync(path.join(d, 'outside'), 'unchanged');
  try { fs.symlinkSync(path.join(d, 'outside'), file, 'file'); } catch (error) { if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('File links unavailable'); return; } throw error; }
  assert.equal(locks.doctor(d, name).status, 'invalid'); assert.equal(fs.readFileSync(path.join(d, 'outside'), 'utf8'), 'unchanged');
});
test('release never removes a replacement owner or traverses an unsafe basename', () => {
  const d = fixture(), name = '.opc-test.lock', release = locks.acquire(d, name), replacement = locks.owner('replacement fixture');
  fs.unlinkSync(path.join(d, name)); fs.writeFileSync(path.join(d, name), JSON.stringify(replacement)); release();
  assert.equal(locks.doctor(d, name).owner.token, replacement.token);
  assert.throws(() => locks.acquire(d, '../outside.lock'), /basename/);
  assert.throws(() => locks.doctor(d, 'anything.txt'), /basename/);
});
test('CLI doctor is read only and CLI recovery preserves exact-owner audit evidence', async () => {
  const d = fixture(), name = '.opc-test.lock', { child, metadata } = await holder(d, name); await stop(child);
  const file = path.join(d, name), before = fs.readFileSync(file, 'utf8'), list = fs.readdirSync(d);
  const shown = cp.spawnSync(process.execPath, [path.join(RUNTIME_SCRIPTS, 'opc-lock.cjs'), 'doctor', d, '--lock', name], { encoding: 'utf8', windowsHide: true });
  assert.equal(shown.status, 0, shown.stderr); assert.equal(JSON.parse(shown.stdout).status, 'stale'); assert.equal(fs.readFileSync(file, 'utf8'), before); assert.deepEqual(fs.readdirSync(d), list);
  const recovered = cp.spawnSync(process.execPath, [path.join(RUNTIME_SCRIPTS, 'opc-lock.cjs'), 'recover-lock', d, '--lock', name, '--pid', String(metadata.pid), '--process-start', metadata.processStart, '--token', metadata.token, '--reason', 'CLI isolated crash recovery'], { encoding: 'utf8', windowsHide: true });
  assert.equal(recovered.status, 0, recovered.stderr); assert.equal(JSON.parse(recovered.stdout).action, 'recovered'); assert.ok(!fs.existsSync(file));
});
test('unavailable OS creation-time query permits writes but never claims PID reuse for unknown starts', () => {
  const d = fixture(), helper = path.join(RUNTIME_SCRIPTS, 'opc-lock.cjs');
  const script = "const cp=require('node:child_process');Object.defineProperty(process,'platform',{value:'win32'});cp.execFileSync=()=>{throw new Error('simulated cold-start timeout')};const locks=require(process.argv[1]);const release=locks.acquire(process.argv[2],'.opc-fallback.lock');const current=locks.doctor(process.argv[2],'.opc-fallback.lock');const unknown=locks.ownerStatus({...release.owner,processStart:'unverified:another-owner'});process.stdout.write(JSON.stringify({owner:release.owner,current,unknown}));release();";
  const result = cp.spawnSync(process.execPath, ['-e', script, helper, d], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  const shown = JSON.parse(result.stdout); assert.equal(shown.owner.processStartVerified, false); assert.match(shown.owner.processStart, /^unverified:/);
  assert.equal(shown.current.status, 'active'); assert.equal(shown.unknown.status, 'unknown'); assert.equal(shown.unknown.recoverable, false);
  assert.ok(!fs.existsSync(path.join(d, '.opc-fallback.lock')));
});
test('a crashed recovery coordination guard is diagnosable but online self-recovery is always refused', async () => {
  const d = fixture(), name = '.opc-lock-recovery.lock', { child, metadata } = await holder(d, name); await stop(child);
  assert.equal(locks.doctor(d, name).status, 'stale');
  const before = fs.readFileSync(path.join(d, name), 'utf8'), files = fs.readdirSync(d);
  assert.throws(() => locks.recover(d, name, { ...metadata, reason: 'A recovery guard must not bypass its own serialization' }), /cannot be recovered online/);
  assert.equal(fs.readFileSync(path.join(d, name), 'utf8'), before); assert.deepEqual(fs.readdirSync(d), files);
  assert.throws(() => locks.acquire(d, '.opc-another.lock'), /holds/);
});
test('a dead owner is not recoverable while a separately tracked command process is still alive', async t => {
  const d = fixture(), name = '.opc-command.lock', original = await holder(d, name); await stop(original.child);
  const dependent = await holder(d, '.opc-dependent.lock'); t.after(() => stop(dependent.child));
  const token = original.metadata.token, markerName = '.opc-quality-execution-' + token + '.json';
  original.metadata.details = { executionFile: markerName };
  fs.writeFileSync(path.join(d, name), JSON.stringify(original.metadata));
  fs.writeFileSync(path.join(d, markerName), JSON.stringify({ token, phase: 'running', processes: [dependent.metadata] }));
  const diagnosis = locks.doctor(d, name); assert.ok(['active', 'unknown'].includes(diagnosis.status)); assert.equal(diagnosis.recoverable, false);
  assert.throws(() => locks.recover(d, name, { ...original.metadata, reason: 'Live command must prevent parent-lock recovery' }), /Refusing recovery/);
  await stop(dependent.child); assert.equal(locks.doctor(d, name).status, 'stale');
  assert.equal(locks.recover(d, name, { ...original.metadata, reason: 'Both owner and tracked command have exited' }).action, 'recovered');
});
