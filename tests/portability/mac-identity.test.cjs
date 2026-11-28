'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const vm = require('node:vm');
const scripts = path.resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const lockFile = path.join(scripts, 'opc-lock.cjs');
const source = fs.readFileSync(lockFile, 'utf8');
function isolated(platform = 'darwin', output = 'Sat Nov 28 04:05:06 2026') {
  const calls = [];
  let dead = false;
  const mockProcess = { platform, pid: 700001, env: { TZ: 'Pacific/Honolulu', LC_ALL: 'fr_FR.UTF-8', KEEP: 'preserved' }, kill: () => { if (dead) { const error = new Error('No such process'); error.code = 'ESRCH'; throw error; } } };
  const mockFs = Object.create(fs);
  mockFs.readFileSync = file => {
    if (file === '/proc/sys/kernel/random/boot_id') return 'fixture-boot-id\n';
    if (/^\/proc\/\d+\/stat$/.test(file)) return '700002 (fixture process) ' + [...Array(19).fill('0'), '987654'].join(' ');
    throw new Error('Unexpected fixture read: ' + file);
  };
  const localRequire = name => {
    if (name === './opc-paths.cjs') return { same: (a, b) => a === b, resolve: path.resolve, systemExecutable: kind => { calls.push({ kind }); return platform === 'win32' ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' : '/bin/ps'; } };
    if (name === 'node:child_process') return { execFileSync: (file, args, options) => { calls.push({ file, args, options }); return platform === 'win32' ? '123456789' : output; } };
    if (name === 'node:fs' && platform === 'linux') return mockFs;
    return require(name);
  };
  const module = { exports: {} };
  vm.runInNewContext(source, { module, require: localRequire, process: mockProcess, console }, { filename: lockFile });
  return { lock: module.exports, calls, dead: () => { dead = true; } };
}
function saved(processStart) { return { pid: 700002, processStart, hostname: os.hostname(), processStartVerified: true }; }
test('macOS identity fixes ps timezone and locale and versions the fingerprint on every host platform', () => {
  const fixture = isolated();
  const observed = fixture.lock.processIdentity(700002);
  assert.equal(observed.state, 'alive');
  assert.equal(observed.processStart, 'darwin-utc-v2:Sat Nov 28 04:05:06 2026');
  const call = fixture.calls.find(value => value.options);
  assert.equal(call.file, '/bin/ps');
  assert.equal(call.options.env.TZ, 'UTC');
  assert.equal(call.options.env.LC_ALL, 'C');
  assert.equal(call.options.env.KEEP, 'preserved');
});
test('live legacy macOS fingerprints never authorize recovery after UTC version migration', () => {
  const fixture = isolated();
  for (const old of ['darwin:Sat Nov 28 04:05:06 2026', 'darwin:Fri Nov 27 18:05:06 2026']) {
    const result = fixture.lock.ownerStatus(saved(old));
    assert.equal(result.status, 'unknown');
    assert.equal(result.recoverable, false);
    assert.match(result.reason, /Legacy macOS/);
  }
  assert.equal(fixture.lock.ownerStatus(saved('darwin-utc-v2:Sat Nov 28 04:05:06 2026')).status, 'active');
  const reused = fixture.lock.ownerStatus(saved('darwin-utc-v2:Sat Nov 28 03:05:06 2026'));
  assert.equal(reused.status, 'stale'); assert.equal(reused.recoverable, true);
  fixture.dead();
  const dead = fixture.lock.ownerStatus(saved('darwin:Fri Nov 27 18:05:06 2026'));
  assert.equal(dead.status, 'stale'); assert.equal(dead.recoverable, true);
});
test('Windows ticks and Linux boot/start fingerprints retain their existing encoding and comparisons', () => {
  for (const [platform, expected] of [['win32', 'win-ticks:123456789'], ['linux', 'linux:fixture-boot-id:987654']]) {
    const fixture = isolated(platform);
    assert.equal(fixture.lock.processIdentity(700002).processStart, expected);
    assert.equal(fixture.lock.ownerStatus(saved(expected)).status, 'active');
    const reused = fixture.lock.ownerStatus(saved(expected + '0'));
    assert.equal(reused.status, 'stale'); assert.equal(reused.recoverable, true);
  }
});
test('native macOS fingerprint remains equal across caller timezones and blocks live legacy lock recovery', { skip: process.platform !== 'darwin', timeout: 15000 }, t => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'opc-mac-timezone-'));
  const sentinel = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000);'], { stdio: 'ignore' });
  t.after(() => { sentinel.kill(); fs.rmSync(root, { recursive: true, force: true }); });
  const results = ['Pacific/Honolulu', 'Asia/Shanghai', 'UTC'].map(TZ => {
    const code = `process.stdout.write(JSON.stringify(require(${JSON.stringify(lockFile)}).processIdentity(${sentinel.pid})));`;
    const result = cp.spawnSync(process.execPath, ['-e', code], { env: { ...process.env, TZ }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const value = JSON.parse(result.stdout); assert.equal(value.state, 'alive');
    assert.match(value.processStart, /^darwin-utc-v2:/);
    return value.processStart;
  });
  assert.equal(new Set(results).size, 1);
  const oldStart = cp.execFileSync('/bin/ps', ['-p', String(sentinel.pid), '-o', 'lstart='], { env: { ...process.env, LC_ALL: 'C', TZ: 'Pacific/Honolulu' }, encoding: 'utf8' }).trim();
  const owner = { schemaVersion: 1, pid: sentinel.pid, processStart: 'darwin:' + oldStart, processStartVerified: true, hostname: os.hostname(), token: 'a'.repeat(48), acquiredAt: new Date().toISOString(), purpose: 'live legacy timezone fixture' };
  const file = path.join(root, '.opc-timezone.lock');
  fs.writeFileSync(file, JSON.stringify(owner));
  const lock = require(lockFile), observed = lock.doctor(root, '.opc-timezone.lock');
  assert.equal(observed.status, 'unknown'); assert.equal(observed.recoverable, false);
  assert.throws(() => lock.recover(root, '.opc-timezone.lock', { pid: owner.pid, processStart: owner.processStart, token: owner.token, reason: 'timezone regression must refuse' }), /Refusing recovery.*Legacy macOS/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), owner);
  assert.equal(fs.readdirSync(root).some(name => name.startsWith('.opc-lock-recovery-')), false);
});
