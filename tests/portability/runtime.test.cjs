'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const scripts = path.resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const paths = require(path.join(scripts, 'opc-paths.cjs'));
const doctor = require(path.join(scripts, 'opc-doctor.cjs'));
const state = require(path.join(scripts, 'opc-state.cjs'));
const quality = require(path.join(scripts, 'opc-quality.cjs'));
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function snapshot(directory) {
  const result = {};
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, item.name);
    if (item.isDirectory()) result[item.name] = snapshot(file);
    else result[item.name] = { modified: fs.statSync(file).mtimeMs, hash: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') };
  }
  return result;
}
function temporary(prefix) { return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix)); }
function running(pid) {
  try {
    process.kill(pid, 0);
    if (process.platform !== 'win32') {
      const status = cp.execFileSync('/bin/ps', ['-p', String(pid), '-o', 'stat='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      return !!status && !status.startsWith('Z');
    }
    return true;
  } catch (_) { return false; }
}
function awaitStopped(pid) { const deadline = Date.now() + 3000; while (Date.now() < deadline && running(pid)) sleep(25); return !running(pid); }
test('only verified macOS system aliases are normalized', () => {
  const probe = { lstatSync: p => ({ isSymbolicLink: () => ['/tmp', '/var', '/etc'].includes(p) }), realpathSync: p => '/private' + p };
  assert.equal(paths.systemPath('/tmp/空间/a', 'darwin', probe), '/private/tmp/空间/a');
  assert.equal(paths.systemPath('/var/folders/example', 'darwin', probe), '/private/var/folders/example');
  assert.equal(paths.systemPath('/etc/example', 'darwin', probe), '/private/etc/example');
  assert.equal(paths.systemPath('/tmpfile/example', 'darwin', probe), '/tmpfile/example');
  assert.equal(paths.systemPath('/Users/me/link/example', 'darwin', probe), '/Users/me/link/example');
  assert.equal(paths.systemPath('/tmp/example', 'linux', probe), '/tmp/example');
  assert.equal(paths.systemPath('/tmp/example', 'darwin', { lstatSync: () => ({ isSymbolicLink: () => true }), realpathSync: () => '/unrelated' }), '/tmp/example');
  assert.equal(paths.systemPath('/tmp/example', 'darwin', { lstatSync: () => { throw Error('unreadable'); } }), '/tmp/example');
});
test('read-only doctor uses no command, task, lock or write and handles a missing project', t => {
  const root = temporary('opc-doctor-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, '项目 With Spaces');
  fs.mkdirSync(project); fs.writeFileSync(path.join(project, 'keep.txt'), 'unchanged');
  const before = snapshot(root), restore = [];
  try {
    for (const [object, names] of [[fs, ['writeFileSync', 'mkdirSync', 'renameSync', 'unlinkSync', 'rmSync']], [cp, ['spawn', 'spawnSync', 'execFileSync', 'execSync']]]) {
      for (const name of names) { const original = object[name]; restore.push(() => { object[name] = original; }); object[name] = () => { throw Error('Doctor side effect: ' + name); }; }
    }
    const report = doctor.doctor({ project });
    assert.equal(report.readOnly, true); assert.equal(report.runtimeReady, true, JSON.stringify(report));
    assert.equal(report.host.pluginLoaded, null); assert.equal(report.host.multiAgentAvailable, null);
    assert.equal(report.dependencies.rtkRequired, false); assert.equal(report.dependencies.powerShellRequiredOnMac, false);
    assert.equal(report.project.writeProbePerformed, false);
    const missing = doctor.doctor({ project: path.join(root, 'not-created') });
    assert.equal(missing.runtimeReady, false); assert.equal(missing.project.exists, false);
  } finally { restore.reverse().forEach(fn => fn()); }
  assert.deepEqual(snapshot(root), before);
});
test('doctor CLI works from a directory outside the plugin and never initializes a missing project', () => {
  const root = temporary('opc-doctor-cli-');
  try {
    const file = path.join(scripts, 'opc-doctor.cjs');
    const help = cp.spawnSync(process.execPath, [file, '--help'], { cwd: root, encoding: 'utf8' });
    assert.equal(help.status, 0); assert.match(help.stdout, /read-only/);
    const result = cp.spawnSync(process.execPath, [file, '--json', '--project', path.join(root, 'missing')], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 1); assert.equal(JSON.parse(result.stdout).readOnly, true);
    assert.deepEqual(fs.readdirSync(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('task paths work through native macOS system aliases without assuming volume case sensitivity', () => {
  const root = temporary('opc-native-path-');
  try {
    const project = path.join(root, '中文 Project'); fs.mkdirSync(project);
    const task = state.initTask(project, { '--id': 'native-path', '--title': 'Synthetic native paths', '--goal': 'Path test only', '--mode': 'review' });
    assert.equal(state.readTask(task.taskDir).task.projectPath, fs.realpathSync(project));
    assert.equal(paths.same(project, fs.realpathSync(project)), true);
    const upper = path.join(root, 'CasePath'); fs.mkdirSync(upper);
    const lower = path.join(root, 'casepath');
    if (fs.existsSync(lower)) assert.equal(paths.same(upper, lower), true);
    else { fs.mkdirSync(lower); assert.equal(paths.same(upper, lower), false); }
    if (process.platform === 'darwin') {
      const nativeTemp = path.resolve(os.tmpdir());
      const canonicalTemp = fs.realpathSync(nativeTemp);
      const alias = task.taskDir.startsWith(canonicalTemp + path.sep) ? nativeTemp + task.taskDir.slice(canonicalTemp.length) : task.taskDir;
      assert.equal(state.readTask(alias).task.id, 'native-path');
      assert.equal(require(path.join(scripts, 'opc-lock.cjs')).doctor(alias, '.opc-quality.lock').status, 'absent');
      assert.equal(state.planSnapshot(alias, 'proposal.md').file, 'proposal.md');
      const record = state.readTask(alias);
      const aliasProject = project.startsWith(canonicalTemp + path.sep) ? nativeTemp + project.slice(canonicalTemp.length) : project;
      record.task.projectPath = aliasProject;
      fs.writeFileSync(record.file, JSON.stringify(record.task));
      quality.init(alias, {});
      fs.writeFileSync(path.join(project, 'input.txt'), 'legacy system alias input');
      fs.writeFileSync(path.join(task.taskDir, 'normal.json'), JSON.stringify({ command: [process.execPath, '-e', 'process.stdout.write("alias success");'], cwd: '.', inputs: ['input.txt'], timeoutMs: 3000 }));
      const checked = quality.recordCheck(alias, { '--id': 'CHECK-001', '--stage': 'qa', '--spec': 'normal.json' });
      assert.equal(checked.check.exitCode, 0);
      const evidence = quality.readLedger(alias).checks[0];
      assert.equal(evidence.inputs[0].file, 'input.txt');
      assert.equal(evidence.stdout, 'alias success');
      assert.equal(evidence.processCleanup, null);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('platform path normalization never permits arbitrary linked task or evidence directories', () => {
  const root = temporary('opc-linked-path-');
  try {
    const td = state.initTask(root, { '--id': 'links', '--title': 'Synthetic link boundary', '--goal': 'No link bypass', '--mode': 'review' }).taskDir;
    const external = path.join(root, 'other'); fs.mkdirSync(external);
    fs.writeFileSync(path.join(external, 'plan.md'), '# Not a task-local real file');
    fs.symlinkSync(external, path.join(td, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => state.planSnapshot(td, 'linked/plan.md'), /symbolic link/);
    const alias = path.join(root, 'task-alias');
    fs.symlinkSync(td, alias, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => state.readTask(alias), /Task directory/);
    assert.throws(() => require(path.join(scripts, 'opc-lock.cjs')).doctor(alias, '.opc-quality.lock'), /symbolic links/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
for (const reason of ['timeout', 'output-limit']) {
  test('aborted check reclaims its command descendants without killing an unrelated process: ' + reason, { timeout: 25000 }, () => {
    const root = temporary('opc-command-tree-');
    const unrelated = cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore', windowsHide: true });
    let descendant;
    const originalPath = process.env.PATH;
    try {
      if (process.platform === 'win32') {
        for (const name of ['powershell.exe', 'taskkill.exe']) fs.writeFileSync(path.join(root, name), 'Poisoned CWD/PATH candidate must never be executed');
        process.env.PATH = root + path.delimiter + originalPath;
      }
      const td = state.initTask(root, { '--id': 'tree-check', '--title': 'Synthetic process tree', '--goal': 'Bounded local regression only', '--mode': 'review', '--quality-profile': 'light' }).taskDir;
      quality.init(td, {});
      fs.writeFileSync(path.join(root, 'source.txt'), 'fixture input');
      const childCode = 'const fs=require("fs");setInterval(()=>fs.appendFileSync("heartbeat.txt","x"),25);';
      const code = 'const fs=require("fs"),cp=require("child_process");const c=cp.spawn(process.execPath,["-e",' + JSON.stringify(childCode) + '],{stdio:"ignore"});fs.writeFileSync("descendant.pid",String(c.pid));' +
        (reason === 'output-limit' ? 'setTimeout(()=>process.stdout.write("x".repeat(1024*1024+65536)),250);' : '') + 'setInterval(()=>{},1000);';
      fs.writeFileSync(path.join(td, 'command.json'), JSON.stringify({ command: [process.execPath, '-e', code], cwd: '.', inputs: ['source.txt'], timeoutMs: reason === 'timeout' ? 1500 : 5000 }));
      const result = quality.recordCheck(td, { '--id': 'CHECK-001', '--stage': 'qa', '--spec': 'command.json' });
      assert.equal(result.check.exitCode, null);
      assert.match(result.check.error, reason === 'timeout' ? /timed out/ : /output exceeded/);
      descendant = Number(fs.readFileSync(path.join(root, 'descendant.pid'), 'utf8'));
      assert.ok(Number.isSafeInteger(descendant) && descendant > 0);
      assert.equal(awaitStopped(descendant), true, 'Owned descendant is still running');
      assert.equal(running(unrelated.pid), true, 'Unrelated process must survive owned-tree cleanup');
      const check = quality.readLedger(td).checks[0];
      assert.equal(check.processCleanup.reason, reason); assert.equal(check.processCleanup.attempted, true);
      assert.equal(check.processCleanup.strategy, process.platform === 'win32' ? 'windows-taskkill-tree' : 'posix-owned-process-group');
      if (process.platform === 'win32') assert.equal(check.processCleanup.systemCommand, paths.systemExecutable('taskkill'));
    } finally {
      if (originalPath === undefined) delete process.env.PATH; else process.env.PATH = originalPath;
      if (descendant && running(descendant)) { try { process.kill(descendant); } catch (_) {} }
      unrelated.kill();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}
test('POSIX guardian retains its group until a TERM-ignoring grandchild is reaped', {
  timeout: 20000, skip: process.platform === 'win32' ? 'POSIX process-group signals require macOS or Linux' : false
}, () => {
  const root = temporary('opc-posix-guardian-');
  const unrelated = cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });
  let descendant;
  try {
    const td = state.initTask(root, { '--id': 'guardian', '--title': 'Synthetic POSIX guardian', '--goal': 'Owned group cleanup only', '--mode': 'review' }).taskDir;
    quality.init(td, {}); fs.writeFileSync(path.join(root, 'source.txt'), 'fixture');
    const grandchild = 'const fs=require("fs");process.on("SIGTERM",()=>fs.writeFileSync("ignored-term.txt","still alive after TERM"));fs.writeFileSync("ready.txt","ready");setInterval(()=>fs.appendFileSync("heartbeat.txt","x"),25);';
    const command = 'const fs=require("fs"),cp=require("child_process");const child=cp.spawn(process.execPath,["-e",' + JSON.stringify(grandchild) + '],{stdio:"ignore"});fs.writeFileSync("descendant.pid",String(child.pid));setInterval(()=>{},1000);';
    fs.writeFileSync(path.join(td, 'command.json'), JSON.stringify({ command: [process.execPath, '-e', command], cwd: '.', inputs: ['source.txt'], timeoutMs: 4000 }));
    const result = quality.recordCheck(td, { '--id': 'CHECK-001', '--stage': 'qa', '--spec': 'command.json' });
    assert.match(result.check.error, /timed out/);
    descendant = Number(fs.readFileSync(path.join(root, 'descendant.pid'), 'utf8'));
    assert.equal(fs.existsSync(path.join(root, 'ready.txt')), true);
    assert.equal(fs.existsSync(path.join(root, 'ignored-term.txt')), true, 'Grandchild should have ignored the graceful group signal');
    assert.equal(awaitStopped(descendant), true, 'Escalation must clean the still-owned group after the actual command exits');
    assert.equal(running(unrelated.pid), true);
    const cleanup = quality.readLedger(td).checks[0].processCleanup;
    assert.equal(cleanup.preparationConfirmed, true); assert.equal(cleanup.forceAttempted, true);
  } finally {
    if (descendant && running(descendant)) { try { process.kill(descendant, 'SIGKILL'); } catch (_) {} }
    unrelated.kill(); fs.rmSync(root, { recursive: true, force: true });
  }
});
