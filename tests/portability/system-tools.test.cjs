'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const scripts = path.resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const windows = process.platform === 'win32';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'opc-system-shadow-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of ['powershell.exe', 'taskkill.exe', 'ps']) fs.writeFileSync(path.join(root, name), 'CWD/PATH poison fixture');
  return root;
}
function probe(root, extra = '', overrides = {}) {
  const marker = path.join(root, 'shadow-executed.txt');
  const script = `const fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path');
    let seen=null; cp.execFileSync=(file)=>{seen=file;if(!path.isAbsolute(file)||path.dirname(file)===process.cwd())fs.writeFileSync(${JSON.stringify(marker)},'unsafe command');return '123456789';};
    Object.assign(process.env,${JSON.stringify(overrides)});
    ${extra}
    const result=require(${JSON.stringify(path.join(scripts, 'opc-lock.cjs'))}).processIdentity(process.pid);
    process.stdout.write(JSON.stringify({result,seen}));`;
  // Keep Node's own Windows bootstrap environment valid; poison only the tool
  // lookup environment after startup, before loading or invoking the runtime.
  const result = cp.spawnSync(process.execPath, ['-e', script], { cwd: root, env: { ...process.env, PATH: root + path.delimiter + (process.env.PATH || '') }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(marker), false, 'Untrusted CWD/PATH executable was selected');
  return JSON.parse(result.stdout);
}
test('Windows identity ignores poisoned CWD/PATH and uses the verified operating system executable', { skip: !windows }, t => {
  const root = fixture(t), observed = probe(root);
  assert.equal(observed.result.state, 'alive');
  assert.equal(observed.result.processStart, 'win-ticks:123456789');
  assert.equal(observed.seen, require(path.join(scripts, 'opc-paths.cjs')).systemExecutable('powershell'));
  assert.equal(path.isAbsolute(observed.seen), true);
});
test('Windows identity rejects missing, relative and forged SystemRoot without executing any fallback', { skip: !windows }, t => {
  const root = fixture(t);
  const forged = path.join(root, 'FakeWindows');
  fs.mkdirSync(path.join(forged, 'System32', 'WindowsPowerShell', 'v1.0'), { recursive: true });
  fs.copyFileSync(process.execPath, path.join(forged, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  for (const SystemRoot of ['', '.', forged]) {
    const observed = probe(root, '', { SystemRoot });
    assert.equal(observed.result.state, 'unknown', SystemRoot);
    assert.equal(observed.result.processStart, null);
    assert.equal(observed.seen, null);
  }
});
test('Windows identity remains unknown when the trusted executable is missing or linked', { skip: !windows }, t => {
  const root = fixture(t);
  for (const body of [
    `if(/powershell\.exe$/i.test(String(file))){const e=new Error('missing trusted binary');e.code='ENOENT';throw e;}`,
    `if(/powershell\.exe$/i.test(String(file)))return {isFile:()=>true,isSymbolicLink:()=>true};`
  ]) {
    const observed = probe(root, `const original=fs.lstatSync;fs.lstatSync=(file,...args)=>{${body}return original(file,...args);};`);
    assert.equal(observed.result.state, 'unknown');
    assert.equal(observed.seen, null);
  }
});
test('macOS identity binds ps to its trusted absolute system path despite CWD/PATH poison', { skip: process.platform !== 'darwin' }, t => {
  const root = fixture(t), observed = probe(root);
  assert.equal(observed.result.state, 'alive');
  assert.equal(observed.seen, '/bin/ps');
  assert.equal(observed.result.processStart, 'darwin-utc-v2:123456789');
});
test('Windows cleanup records a missing trusted taskkill without trying CWD/PATH candidates', { skip: !windows, timeout: 15000 }, t => {
  const root = fixture(t);
  const state = require(path.join(scripts, 'opc-state.cjs'));
  const quality = require(path.join(scripts, 'opc-quality.cjs'));
  const td = state.initTask(root, { '--id': 'missing-system-tool', '--title': 'Missing system binary', '--goal': 'Conservative cleanup regression', '--mode': 'review' }).taskDir;
  quality.init(td, {}); fs.writeFileSync(path.join(root, 'input.txt'), 'fixture');
  fs.writeFileSync(path.join(td, 'check.json'), JSON.stringify({ command: [process.execPath, '-e', 'setInterval(()=>{},1000);'], cwd: '.', inputs: ['input.txt'], timeoutMs: 500 }));
  const marker = path.join(root, 'taskkill-fallback.txt'), original = cp.spawnSync;
  cp.spawnSync = (file, args, options) => {
    if (file === process.execPath && args[0] === '-e' && args[1].includes('function commandExecutor()')) {
      const preamble = `const fixtureFs=require('node:fs'),fixtureCp=require('node:child_process');const originalStat=fixtureFs.lstatSync;fixtureFs.lstatSync=(file,...args)=>{if(/taskkill\.exe$/i.test(String(file))){const e=new Error('missing trusted taskkill');e.code='ENOENT';throw e;}return originalStat(file,...args);};const originalSpawn=fixtureCp.spawnSync;fixtureCp.spawnSync=(file,...args)=>{if(/taskkill/i.test(String(file)))fixtureFs.writeFileSync(${JSON.stringify(marker)},String(file));return originalSpawn(file,...args);};`;
      return original(file, [args[0], preamble + args[1]], options);
    }
    return original(file, args, options);
  };
  try {
    quality.recordCheck(td, { '--id': 'CHECK-001', '--stage': 'qa', '--spec': 'check.json' });
  } finally { cp.spawnSync = original; }
  const check = quality.readLedger(td).checks[0];
  assert.match(check.error, /timed out/);
  assert.match(check.processCleanup.error, /Trusted tree termination command unavailable/);
  assert.equal(check.processCleanup.forceAttempted, false);
  assert.equal(fs.existsSync(marker), false);
});
