#!/usr/bin/env node
'use strict';
const platformPaths = require('./opc-paths.cjs');
// Cooperative local file locks. Metadata is diagnostic evidence, not identity authentication.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const GUARD = '.opc-lock-recovery.lock';
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const equalPath = (a, b) => platformPaths.same(a, b);
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function location(directory, name) {
  const d = platformPaths.resolve(directory);
  assert(/^\.[A-Za-z0-9][A-Za-z0-9.-]*\.lock$/.test(name) && name === path.basename(name), 'Invalid lock basename');
  const info = fs.lstatSync(d);
  assert(info.isDirectory() && !info.isSymbolicLink() && equalPath(fs.realpathSync(d), d), 'Lock directory must be real and may not traverse symbolic links');
  return { directory: d, file: path.join(d, name), name };
}
function identity(pid) {
  assert(Number.isSafeInteger(pid) && pid > 0, 'Invalid process id');
  if (pid === process.pid && ownStart) return { state: 'alive', processStart: ownStart };
  try { process.kill(pid, 0); } catch (error) {
    if (error.code === 'ESRCH') return { state: 'dead', processStart: null };
    return { state: 'unknown', processStart: null, reason: error.code || error.message };
  }
  try {
    let started;
    if (process.platform === 'win32') {
      started = cp.execFileSync(platformPaths.systemExecutable('powershell'), ['-NoProfile', '-NonInteractive', '-Command', '[System.Diagnostics.Process]::GetProcessById(' + pid + ').StartTime.ToUniversalTime().Ticks.ToString()'], { encoding: 'utf8', windowsHide: true, timeout: 2000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      assert(/^\d+$/.test(started), 'Invalid Windows process creation time');
      started = 'win-ticks:' + started;
    } else if (process.platform === 'linux') {
      const stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
      const fields = stat.slice(stat.lastIndexOf(') ') + 2).trim().split(/\s+/);
      assert(/^\d+$/.test(fields[19]), 'Invalid Linux process start ticks');
      started = 'linux:' + fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() + ':' + fields[19];
    } else {
      started = cp.execFileSync(platformPaths.systemExecutable('ps'), ['-p', String(pid), '-o', 'lstart='], { encoding: 'utf8', timeout: 5000, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }).trim();
      assert(started, 'Process start time unavailable');
      started = (process.platform === 'darwin' ? 'darwin-utc-v2:' : process.platform + ':') + started;
    }
    return { state: 'alive', processStart: started };
  } catch (error) {
    try { process.kill(pid, 0); } catch (probe) { if (probe.code === 'ESRCH') return { state: 'dead', processStart: null }; }
    return { state: 'unknown', processStart: null, reason: error.message };
  }
}
let ownStart;
function owner(purpose = 'local task update') {
  if (!ownStart) {
    const current = identity(process.pid);
    // A cold/overloaded OS query must not make ordinary writes unavailable.
    // This explicit unknown marker is NEVER compared as proof of PID reuse.
    ownStart = current.state === 'alive' && current.processStart ? current.processStart : 'unverified:' + crypto.randomBytes(16).toString('hex');
  }
  assert(typeof purpose === 'string' && purpose.trim() && purpose.length <= 500, 'Lock purpose is required');
  return { schemaVersion: 1, pid: process.pid, processStart: ownStart, processStartVerified: !ownStart.startsWith('unverified:'), hostname: os.hostname(), token: crypto.randomBytes(24).toString('hex'), acquiredAt: new Date().toISOString(), purpose: purpose.trim() };
}
function read(file) {
  const info = fs.lstatSync(file);
  assert(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= 16384, 'Lock must be an ordinary unlinked file of at most 16 KiB');
  const raw = fs.readFileSync(file, 'utf8');
  const current = fs.lstatSync(file);
  assert(info.ino === current.ino && info.dev === current.dev && info.size === current.size && info.mtimeMs === current.mtimeMs, 'Lock changed while reading');
  const value = JSON.parse(raw);
  assert(value.schemaVersion === 1 && Number.isSafeInteger(value.pid) && value.pid > 0 && typeof value.processStart === 'string' && value.processStart && typeof value.hostname === 'string' && /^[a-f0-9]{48}$/.test(value.token) && Number.isFinite(Date.parse(value.acquiredAt)) && typeof value.purpose === 'string', 'Lock metadata is missing or malformed; legacy/unknown owners cannot be recovered automatically');
  return { owner: value, raw, info };
}
function dependentStatus(value, directory) {
  if (!value.details || !value.details.executionFile) return null;
  const name = value.details.executionFile;
  if (!directory || !/^\.opc-quality-execution-[a-f0-9]{48}\.json$/.test(name)) return { status: 'unknown', recoverable: false, reason: 'Cannot verify command execution marker' };
  try {
    const file = path.join(directory, name), info = fs.lstatSync(file);
    assert(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= 16384, 'Unsafe command execution marker');
    const run = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert(run.token === value.token && ['launching', 'running', 'finished'].includes(run.phase) && Array.isArray(run.processes), 'Invalid command execution marker');
    if (run.phase === 'finished') return null;
    for (const processOwner of run.processes) {
      const status = ownerStatus(processOwner);
      if (status.status !== 'stale') return { status: status.status === 'active' ? 'active' : 'unknown', recoverable: false, reason: 'Command process remains active or unverifiable', dependentPid: processOwner.pid };
    }
    if (run.phase === 'launching') return { status: 'unknown', recoverable: false, reason: 'Executor stopped during process creation; command exit cannot be proved' };
    return null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    return { status: 'unknown', recoverable: false, reason: error.message };
  }
}
function ownerStatus(value, directory) {
  if (value.hostname !== os.hostname()) return { status: 'unknown', recoverable: false, reason: 'Lock belongs to a different host' };
  if (value.processStartVerified === false || value.processStart.startsWith('unverified:')) {
    try { process.kill(value.pid, 0); } catch (error) {
      if (error.code === 'ESRCH') return dependentStatus(value, directory) || { status: 'stale', recoverable: true, reason: 'Owner process is no longer running' };
      return { status: 'unknown', recoverable: false, reason: 'Cannot verify owner process liveness' };
    }
    if (value.pid === process.pid && value.processStart === ownStart) return { status: 'active', recoverable: false, reason: 'Current process still owns this lock' };
    return { status: 'unknown', recoverable: false, reason: 'Live PID cannot be matched to an unverified process creation time' };
  }
  const observed = identity(value.pid);
  if (observed.state === 'dead') return dependentStatus(value, directory) || { status: 'stale', recoverable: true, reason: 'Owner process is no longer running' };
  if (observed.state === 'alive' && observed.processStart !== value.processStart) {
    if (value.processStartVerified === false || value.processStart.startsWith('unverified:') || observed.processStart.startsWith('unverified:')) return { status: 'unknown', recoverable: false, reason: 'Live PID cannot be matched to an unverified process creation time' };
    // Legacy macOS lstart text inherited the caller's timezone. A changed
    // representation of one live process is not evidence that its PID was reused.
    if (value.processStart.startsWith('darwin:') || observed.processStart.startsWith('darwin:')) return { status: 'unknown', recoverable: false, reason: 'Legacy macOS process creation time cannot be compared across timezones or fingerprint versions' };
    return dependentStatus(value, directory) || { status: 'stale', recoverable: true, reason: 'PID was reused by a different process', observedProcessStart: observed.processStart };
  }
  if (observed.state === 'alive') return { status: 'active', recoverable: false, reason: 'Owner process and creation time still match' };
  return { status: 'unknown', recoverable: false, reason: observed.reason || 'Cannot verify owner process' };
}
function doctor(directory, name) {
  const target = location(directory, name);
  try { const saved = read(target.file); return { lock: target.file, ...ownerStatus(saved.owner, target.directory), owner: saved.owner }; }
  catch (error) { if (error.code === 'ENOENT') return { lock: target.file, status: 'absent', recoverable: false }; return { lock: target.file, status: 'invalid', recoverable: false, reason: error.message }; }
}
function acquire(directory, name, options = {}) {
  const target = location(directory, name), waitMs = options.waitMs === undefined ? 0 : options.waitMs;
  assert(Number.isInteger(waitMs) && waitMs >= 0 && waitMs <= 30000, 'waitMs must be an integer in 0..30000');
  const value = owner(options.purpose);
  if (options.details !== undefined) value.details = options.details;
  const encoded = JSON.stringify(value) + '\n', deadline = Date.now() + waitMs;
  assert(Buffer.byteLength(encoded) <= 16384, 'Lock metadata exceeds 16 KiB');
  let fd;
  while (fd === undefined) {
    try {
      if (name !== GUARD && fs.existsSync(path.join(target.directory, GUARD))) { const e = new Error('Lock recovery is in progress'); e.code = 'EEXIST'; throw e; }
      fd = fs.openSync(target.file, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() >= deadline) throw new Error('Another update holds ' + name + '; run opc-lock.cjs doctor before considering explicit recovery');
      pause(Math.min(25, Math.max(1, deadline - Date.now())));
    }
  }
  const inode = fs.fstatSync(fd);
  let released = false;
  const release = () => {
    if (released) return; released = true;
    try {
      const saved = read(target.file);
      if (saved.info.ino === inode.ino && saved.info.dev === inode.dev && saved.owner.token === value.token && !dependentStatus(saved.owner, target.directory)) fs.unlinkSync(target.file);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    finally { fs.closeSync(fd); }
  };
  release.owner = value;
  try { fs.writeFileSync(fd, encoded, 'utf8'); fs.fsyncSync(fd); if (name !== GUARD) assert(!fs.existsSync(path.join(target.directory, GUARD)), 'Lock recovery began while acquiring; retry'); }
  catch (error) { try { const now = fs.lstatSync(target.file); if (now.ino === inode.ino && now.dev === inode.dev) fs.unlinkSync(target.file); } finally { fs.closeSync(fd); } throw error; }
  return release;
}
function recover(directory, name, options = {}) {
  const target = location(directory, name);
  assert(name.toLowerCase() !== GUARD, 'Recovery coordination guard cannot be recovered online; stop all related processes and verify the guard offline before manual removal');
  assert(typeof options.reason === 'string' && options.reason.trim() && options.reason.length <= 2000, 'Recovery reason is required');
  assert(Number.isSafeInteger(options.pid) && options.pid > 0 && typeof options.processStart === 'string' && /^[a-f0-9]{48}$/.test(options.token || ''), 'Recovery requires the exact doctor pid, processStart, and owner token');
  const perform = () => {
    const saved = read(target.file);
    assert(saved.owner.token === options.token && saved.owner.pid === options.pid && saved.owner.processStart === options.processStart, 'Lock owner changed; inspect the current doctor result');
    const status = ownerStatus(saved.owner, target.directory);
    assert(status.recoverable === true, 'Refusing recovery: ' + status.reason);
    const latest = read(target.file);
    assert(latest.raw === saved.raw && latest.info.ino === saved.info.ino && latest.info.dev === saved.info.dev, 'Lock changed before recovery');
    const archive = path.join(target.directory, '.opc-lock-recovery-' + Date.now() + '-' + crypto.randomBytes(8).toString('hex') + '.json');
    const entry = { schemaVersion: 1, action: 'recover-lock', status: 'authorized', lock: name, owner: saved.owner, recoveredBy: owner('explicit lock recovery'), reason: options.reason.trim(), diagnosis: status.reason, at: new Date().toISOString() };
    fs.writeFileSync(archive, JSON.stringify(entry, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    // All cooperative acquisitions observe GUARD. Never remove a replacement owner.
    const final = read(target.file);
    assert(final.raw === saved.raw && final.info.ino === saved.info.ino && final.info.dev === saved.info.dev && ownerStatus(final.owner, target.directory).recoverable, 'Lock changed or owner became unverifiable before removal');
    fs.unlinkSync(target.file);
    entry.status = 'recovered'; fs.writeFileSync(archive, JSON.stringify(entry, null, 2) + '\n', { flag: 'w', mode: 0o600 });
    return { action: 'recovered', lock: target.file, audit: archive, owner: saved.owner };
  };
  const release = acquire(target.directory, GUARD, { purpose: 'explicit recovery of ' + name });
  try { return perform(); } finally { release(); }
}
function main(argv) {
  const [command, directory, ...rest] = argv;
  if (!command || ['--help', '-h'].includes(command)) { console.log('opc-lock.cjs doctor <directory> --lock <.opc-name.lock> | recover-lock <directory> --lock <name> --pid <pid> --process-start <start> --token <owner-token> --reason <reason>'); return; }
  assert(['doctor', 'recover-lock'].includes(command) && directory, 'A supported command and directory are required');
  const args = {}; for (let i = 0; i < rest.length; i += 2) { assert(['--lock', '--pid', '--process-start', '--token', '--reason'].includes(rest[i]) && rest[i + 1] && !Object.hasOwn(args, rest[i]), 'Unknown, missing, or duplicate argument'); args[rest[i]] = rest[i + 1]; }
  assert(args['--lock'], '--lock is required');
  if (command === 'doctor') { assert(Object.keys(args).length === 1, 'doctor accepts only --lock'); return console.log(JSON.stringify(doctor(directory, args['--lock']))); }
  console.log(JSON.stringify(recover(directory, args['--lock'], { pid: Number(args['--pid']), processStart: args['--process-start'], token: args['--token'], reason: args['--reason'] })));
}
module.exports = { acquire, doctor, recover, owner, ownerStatus, processIdentity: identity, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error('opc-lock: ' + error.message); process.exitCode = 1; } }
