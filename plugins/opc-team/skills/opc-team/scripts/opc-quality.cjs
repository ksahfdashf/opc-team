#!/usr/bin/env node
'use strict';
const platformPaths = require('./opc-paths.cjs');

/**
 * OPC quality ledger. This is a bounded evidence checker, not an identity,
 * permission, model, or delivery guarantee.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const locks = require('./opc-lock.cjs');
const redaction = require('./opc-quality-redaction.cjs');

const PROFILES = new Set(['light', 'standard', 'strict']);
const STAGES = new Set(['plan', 'architecture', 'qa', 'delivery']);
const RETURN_CODES = new Set(['INFEASIBLE', 'AC_UNTESTABLE', 'REQUIREMENT_GAP', 'CONTRACT_CONFLICT', 'SOURCE_DEFECT', 'TEST_DEFECT', 'TRACE_GAP', 'DELIVERY_GAP']);
const OWNER = {
  INFEASIBLE: 'product', AC_UNTESTABLE: 'product', REQUIREMENT_GAP: 'product',
  CONTRACT_CONFLICT: 'architect', SOURCE_DEFECT: 'engineer', TEST_DEFECT: 'qa',
  TRACE_GAP: 'qa', DELIVERY_GAP: 'director'
};
const ID = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/;
const CHECK_ID = /^CHECK-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const HASH = /^[a-f0-9]{64}$/;
const assert = (x, m) => { if (!x) throw new Error(m); };
const plain = x => x && typeof x === 'object' && !Array.isArray(x);
const iso = x => typeof x === 'string' && Number.isFinite(Date.parse(x));
const hashBytes = b => crypto.createHash('sha256').update(b).digest('hex');
const digest = p => hashBytes(fs.readFileSync(p));
const modeOf = task => task.mode === undefined ? 'build' : task.mode;
function same(a, b) { return platformPaths.same(a, b); }
function taskDirOf(input) {
  const d = platformPaths.resolve(input);
  assert(fs.existsSync(d) && fs.statSync(d).isDirectory(), 'Task directory does not exist');
  assert(fs.existsSync(path.join(d, 'task.json')), 'Task directory lacks task.json');
  return d;
}
function loadTask(d) {
  const task = require('./opc-state.cjs').readTask(d).task;
  // A legacy task may retain a macOS system-alias spelling. Normalize only the
  // returned in-memory root, preserving its JSON bytes and relative input keys.
  return { ...task, projectPath: platformPaths.resolve(task.projectPath) };
}
function planCurrent(d, task) {
  return require('./opc-state.cjs').approvalCurrent(task, d);
}
function assertTaskCanCheck(d, task) {
  if (modeOf(task) === 'build') assert(planCurrent(d, task), 'Build quality evidence requires a current approved proposal');
}
function safeFile(base, input, label) {
  assert(typeof input === 'string' && input.trim(), label + ' path is required');
  const p = platformPaths.resolve(base, input);
  const rel = path.relative(platformPaths.resolve(base), p);
  assert(rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep), label + ' path escapes its allowed root');
  let current = platformPaths.resolve(base);
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    assert(!fs.lstatSync(current).isSymbolicLink(), label + ' path may not traverse a symbolic link');
  }
  assert(same(fs.realpathSync(p), p), label + ' path may not escape through a link');
  return p;
}
function emptyLedger(profile = 'standard') {
  assert(PROFILES.has(profile), 'Invalid quality profile');
  return {
    schemaVersion: 1, profile, status: 'open',
    maxAttemptsPerStage: 2, maxRework: 3, reworkCount: 0,
    requirements: [], revisions: [], checks: [], returns: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
}
function ledgerPath(d) { return path.join(d, 'quality.json'); }
function readLedger(d) {
  loadTask(d);
  const p = safeFile(d, 'quality.json', 'Quality ledger'); assert(fs.existsSync(p), 'quality.json is missing');
  const q = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  assert(q.schemaVersion === 1 && PROFILES.has(q.profile), 'Invalid quality ledger schema/profile');
  assert(['open', 'passed', 'blocked-review'].includes(q.status), 'Invalid quality ledger status');
  assert(Number.isInteger(q.reworkCount) && q.reworkCount >= 0, 'Invalid quality reworkCount');
  assert(q.maxAttemptsPerStage === 2 && q.maxRework === 3, 'Quality budget must use the supported bounded limits');
  assert(Array.isArray(q.requirements) && Array.isArray(q.checks) && Array.isArray(q.returns), 'Invalid quality arrays');
  assert(Array.isArray(q.revisions), 'Quality revisions must be an array');
  assert(q.reworkCount === q.returns.length, 'Quality rework counter does not match history');
  return q;
}
function writeLedger(d, q, verify) {
  q.updatedAt = new Date().toISOString();
  const tmp = path.join(d, '.quality-' + process.pid + '-' + crypto.randomBytes(4).toString('hex') + '.tmp');
  try {
    fs.writeFileSync(tmp, JSON.stringify(q, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    if (verify) verify();
    fs.renameSync(tmp, ledgerPath(d));
  } finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
}
function lock(d, waitMs = 0) {
  return locks.acquire(d, '.opc-quality.lock', { purpose: 'quality ledger update', waitMs });
}
function parse(args, allowed) {
  const o = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i]; assert(allowed.has(k), 'Unknown option ' + k);
    assert(!Object.hasOwn(o, k), 'Duplicate option ' + k);
    assert(i + 1 < args.length && !args[i + 1].startsWith('--'), 'Missing value for ' + k);
    o[k] = args[i + 1];
  }
  return o;
}
function csv(s) { return !s ? [] : s.split(',').map(x => x.trim()).filter(Boolean); }
function summary(d, q, action) { return { action, taskDir: d, status: q.status, profile: q.profile, reworkCount: q.reworkCount, requirements: q.requirements.length, checks: q.checks.length, returns: q.returns.length }; }
function validateRequirement(r) {
  assert(plain(r) && /^AC-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(r.id), 'Requirement id must be AC-001 style');
  assert(typeof r.summary === 'string' && r.summary.trim(), 'Requirement summary is required');
  assert(r.owner === 'product', 'Requirement owner must be product');
  assert(r.architectureId === null || /^ARCH-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(r.architectureId), 'Invalid architecture id');
  assert(Array.isArray(r.files) && r.files.every(x => typeof x === 'string') && new Set(r.files).size === r.files.length, 'Invalid or duplicate requirement files');
  assert(Array.isArray(r.checkIds) && r.checkIds.every(x => CHECK_ID.test(x)) && new Set(r.checkIds).size === r.checkIds.length, 'Invalid or duplicate check ids');
}
function snapshots(project, files, context) {
  // Deduplicate and sort the persisted spelling, so equivalent input aliases
  // cannot become duplicate snapshots or change order during commit rechecks.
  const inputs = new Map();
  for (const file of files) {
    const p = safeFile(project, file, 'Input');
    inputs.set(path.relative(project, p).split(path.sep).join('/'), p);
  }
  return [...inputs.keys()].sort().map(file => {
    const p = inputs.get(file);
    assert(fs.statSync(p).isFile() && fs.statSync(p).size > 0, 'Input must be a non-empty file: ' + file);
    return { file, sha256: context ? context.digest(p) : digest(p) };
  });
}
function checkLockName(id) { return '.opc-quality-check-' + id + '.lock'; }
function checkAvailable(d, q, id) {
  assert(!q.checks.some(x => x.id === id), 'Duplicate check id');
  assert(!fs.existsSync(path.join(d, checkLockName(id))), 'Duplicate check id is reserved by a running or interrupted check; inspect its lock before recovery');
}
function checkBasis(q) {
  // Checks from independent workers and their timestamps may advance freely.
  return hashBytes(JSON.stringify({ profile: q.profile, status: q.status, requirements: q.requirements, revisions: q.revisions, returns: q.returns, maxAttemptsPerStage: q.maxAttemptsPerStage, maxRework: q.maxRework, reworkCount: q.reworkCount, escalationFile: q.escalationFile }));
}
function approvalBasis(task) {
  return hashBytes(JSON.stringify({ id: task.id, projectPath: task.projectPath, mode: modeOf(task), approval: task.approval }));
}
// Kept in this module so installed payloads need no extra executable. A small
// supervisor makes both executor and direct command process identities visible
// if the synchronous caller is terminated while a check is running.
function commandExecutor() {
  const fs = require('node:fs'), cp = require('node:child_process'), crypto = require('node:crypto'), path = require('node:path');
  const spec = JSON.parse(fs.readFileSync(0, 'utf8'));
  function posixGroupLeader() {
    const fs = require('node:fs'), cp = require('node:child_process');
    let command = null, stopping = false, hold = null;
    const retain = () => { stopping = true; if (!hold) hold = setInterval(() => {}, 1000); };
    // The group leader outlives SIGTERM until its supervisor kills the group.
    // Its live PID anchors group ownership even if the real command exits first.
    process.on('SIGTERM', retain);
    process.on('message', message => {
      if (message && message.type === 'prepare-stop') {
        retain(); if (process.connected) process.send({ type: 'stop-ready' }); return;
      }
      if (!message || message.type !== 'start' || command || stopping) return;
      const owner = JSON.parse(fs.readFileSync(message.lock, 'utf8'));
      if (owner.token !== message.token || process.ppid !== message.supervisorPid) throw Error('Command group reservation changed');
      try { process.kill(owner.pid, 0); } catch (_) { throw Error('Check owner exited before command launch'); }
      let spawnError = null;
      command = cp.spawn(message.command[0], message.command.slice(1), { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      if (command.pid && process.connected) process.send({ type: 'command-started', pid: command.pid });
      command.stdout.pipe(process.stdout, { end: false }); command.stderr.pipe(process.stderr, { end: false });
      command.on('error', error => { spawnError = error.message; });
      command.on('close', (status, signal) => {
        if (process.connected) process.send({ type: 'command-result', status, signal, error: spawnError });
        // Give pending stop control a chance to arrive before a normal exit.
        setTimeout(() => {
          if (stopping) return;
          // Flush forwarded output before the guardian closes its pipes.
          process.stdout.write('', () => process.stderr.write('', () => {
            if (!stopping) process.exit(status === null ? 1 : status);
          }));
        }, 50);
      });
    });
    process.on('disconnect', () => {
      if (stopping) return;
      retain();
      // The supervisor disappeared. This live process owns its group ID.
      try { process.kill(-process.pid, 'SIGTERM'); } catch (_) {}
      setTimeout(() => { try { process.kill(-process.pid, 'SIGKILL'); } catch (_) {} }, 500);
    });
  }
  const callerAlive = value => {
    if (value.pid !== process.ppid) return false;
    try { process.kill(value.pid, 0); } catch (_) { return false; }
    return true;
  };
  const parent = JSON.parse(fs.readFileSync(spec.lock, 'utf8'));
  if (parent.token !== spec.token || !callerAlive(parent)) throw new Error('Check reservation is no longer active');
  // Native parent/child handles establish execution provenance. Deliberately
  // unverified creation markers avoid launching OS queries on the command hot
  // path; recovery still refuses any live or unverifiable PID, including reuse.
  const supervisor = { ...parent, pid: process.pid, processStart: 'unverified:supervisor-' + spec.token, processStartVerified: false, purpose: 'quality command supervisor' };
  delete supervisor.details;
  const run = { token: spec.token, phase: 'launching', processes: [supervisor] };
  fs.writeFileSync(spec.marker, JSON.stringify(run), { flag: 'wx', mode: 0o600 });
  // A recovery racing executor startup must prevent the command from launching.
  const current = JSON.parse(fs.readFileSync(spec.lock, 'utf8'));
  if (current.token !== spec.token || !callerAlive(current)) { run.phase = 'finished'; fs.writeFileSync(spec.marker, JSON.stringify(run)); throw new Error('Check owner exited before command launch'); }
  // A POSIX process group belongs only to this check. Its guardian survives TERM
  // so a stubborn grandchild cannot outlive an already-exited command leader.
  const posix = process.platform !== 'win32';
  const child = posix
    ? cp.spawn(process.execPath, ['-e', '(' + posixGroupLeader.toString() + ')()'], { cwd: spec.cwd, shell: false, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
    : cp.spawn(spec.command[0], spec.command.slice(1), { cwd: spec.cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let error = null, stdout = '', stderr = '', size = 0, forceTimer = null, prepareTimer = null, processCleanup = null, commandResult = null;
  const terminate = reason => {
    if (processCleanup) return;
    const pid = child.pid;
    processCleanup = { reason, strategy: process.platform === 'win32' ? 'windows-taskkill-tree' : 'posix-owned-process-group', attempted: false, forceAttempted: false, limitation: 'Best effort; descendants that deliberately detach or outlive an exited Windows leader may escape this process tree.' };
    if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid || pid === process.ppid) return;
    processCleanup.attempted = true;
    if (process.platform === 'win32') {
      // Never ask taskkill to traverse a PID after we observed its child exit.
      if (child.exitCode !== null || child.signalCode !== null) { processCleanup.leaderAlreadyExited = true; return; }
      let executable;
      try { executable = require(path.join(path.dirname(spec.helper), 'opc-paths.cjs')).systemExecutable('taskkill'); }
      catch (value) {
        processCleanup.error = 'Trusted tree termination command unavailable: ' + value.message;
        try { child.kill(); } catch (_) {}
        return;
      }
      processCleanup.systemCommand = executable;
      const killed = cp.spawnSync(executable, ['/PID', String(pid), '/T', '/F'], { shell: false, windowsHide: true, timeout: 5000, stdio: 'ignore' });
      processCleanup.forceAttempted = true;
      processCleanup.commandExitCode = killed.status;
      if (killed.error || killed.status !== 0) {
        processCleanup.error = killed.error ? killed.error.message : 'Tree termination exited ' + killed.status;
        try { child.kill(); } catch (_) {}
      }
      return;
    }
    const killGroup = signal => {
      if (child.exitCode !== null || child.signalCode !== null) { processCleanup.leaderAlreadyExited = true; return; }
      if (signal === 'SIGKILL') processCleanup.forceAttempted = true;
      try { process.kill(-pid, signal); } catch (value) {
        if (value.code !== 'ESRCH') processCleanup.error = value.code || value.message;
        try { child.kill(signal); } catch (_) {}
      }
    };
    const prepared = message => {
      if (!message || message.type !== 'stop-ready' || processCleanup.preparationConfirmed) return;
      processCleanup.preparationConfirmed = true; clearTimeout(prepareTimer);
      killGroup('SIGTERM'); forceTimer = setTimeout(() => killGroup('SIGKILL'), 500);
    };
    child.on('message', prepared);
    // A wedged guardian can still be killed while its native live handle anchors
    // this exact group. No PID-only escalation is attempted after it exits.
    prepareTimer = setTimeout(() => { processCleanup.preparationConfirmed = false; killGroup('SIGKILL'); }, 1000);
    if (child.connected) child.send({ type: 'prepare-stop' }, value => { if (value) processCleanup.controlError = value.code || value.message; });
  };
  const outputHashes = { stdout: crypto.createHash('sha256'), stderr: crypto.createHash('sha256') };
  child.on('error', value => { error = value.message; });
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  // Redact the complete bounded capture before taking persisted tails. Keeping
  // only raw tails here could remove a credential's key while retaining its value.
  const output = (chunk, kind) => {
    size += Buffer.byteLength(chunk, 'utf8'); outputHashes[kind].update(chunk);
    if (size > 1024 * 1024) { error = error || 'Command output exceeded 1 MiB'; terminate('output-limit'); return; }
    if (kind === 'stdout') stdout += chunk; else stderr += chunk;
  };
  child.stdout.on('data', chunk => output(chunk, 'stdout')); child.stderr.on('data', chunk => output(chunk, 'stderr'));
  if (child.pid) {
    run.processes.push({ ...supervisor, pid: child.pid, processStart: 'unverified:command-' + spec.token, purpose: posix ? 'quality command group leader' : 'quality command process' });
    run.phase = 'running';
    fs.writeFileSync(spec.marker, JSON.stringify(run));
  }
  if (posix) {
    child.on('message', message => {
      if (message && message.type === 'command-started' && Number.isSafeInteger(message.pid) && message.pid > 0) {
        run.processes.push({ ...supervisor, pid: message.pid, processStart: 'unverified:command-' + spec.token, purpose: 'quality command process' });
        fs.writeFileSync(spec.marker, JSON.stringify(run));
      }
      if (message && message.type === 'command-result') { commandResult = message; if (message.error) error = error || message.error; }
    });
    if (child.connected) child.send({ type: 'start', command: spec.command, lock: spec.lock, token: spec.token, supervisorPid: process.pid }, value => {
      if (value) error = error || value.message;
    });
  }
  const timer = setTimeout(() => { error = error || 'Command timed out after ' + spec.timeoutMs + 'ms'; terminate('timeout'); }, spec.timeoutMs);
  child.on('close', (status, signal) => {
    clearTimeout(timer); if (forceTimer) clearTimeout(forceTimer); if (prepareTimer) clearTimeout(prepareTimer); run.phase = 'finished'; fs.writeFileSync(spec.marker, JSON.stringify(run));
    process.stdout.write(JSON.stringify({ status: commandResult ? commandResult.status : status, signal: commandResult && commandResult.signal || signal, error, stdout, stderr,
      processCleanup,
      outputHashes: { stdout: outputHashes.stdout.digest('hex'), stderr: outputHashes.stderr.digest('hex') } }));
  });
}
function executeCommand(spec, cwd, timeoutMs, marker, token, lockFile) {
  const result = cp.spawnSync(process.execPath, ['-e', '(' + commandExecutor.toString() + ')()'], {
    input: JSON.stringify({ helper: path.join(__dirname, 'opc-lock.cjs'), lock: lockFile, token, marker, command: spec.command, cwd, timeoutMs }),
    shell: false, windowsHide: true, timeout: timeoutMs + 15000, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
  });
  if (result.error) return result;
  try {
    const value = JSON.parse(result.stdout);
    assert(plain(value) && typeof value.stdout === 'string' && typeof value.stderr === 'string', 'Malformed command supervisor result');
    return { ...value, error: value.error ? new Error(value.error) : null };
  } catch (error) { return { status: null, signal: result.signal, error: new Error('Command supervisor failed: ' + (result.stderr || error.message)), stdout: '', stderr: result.stderr || '' }; }
}
function freshness(d, task, c, requiredFiles = [], context) {
  const label = c && c.id || 'CHECK';
  // Coverage is AC-specific. Only the check's common evidence validation can be
  // reused when many ACs refer to the same CHECK during this one read operation.
  try {
    assert(plain(c) && CHECK_ID.test(c.id), 'invalid check');
    assert(Array.isArray(c.inputs) && c.inputs.length > 0, 'check inputs are missing');
    for (const file of requiredFiles) {
      const required = platformPaths.resolve(task.projectPath, file);
      assert(c.inputs.some(input => same(platformPaths.resolve(task.projectPath, input.file), required)), 'check does not cover ' + file);
    }
  } catch (e) { return label + ': ' + e.message; }
  if (context && context.checks.has(c.id)) return context.checks.get(c.id);
  let error = null;
  try {
    const current = () => context ? context.planCurrent() : planCurrent(d, task);
    const fingerprint = file => context ? context.digest(file) : digest(file);
    assert(modeOf(task) !== 'build' || (current() && c.planHash === task.approval.planHash && c.planVersion === task.approval.planVersion), 'check proposal is stale');
    for (const input of c.inputs) {
      const p = safeFile(task.projectPath, input.file, 'Input');
      assert(HASH.test(input.sha256 || '') && fs.statSync(p).isFile() && fs.statSync(p).size > 0 && fingerprint(p) === input.sha256, 'input stale: ' + input.file);
    }
    const evidence = safeFile(d, c.evidence, 'Evidence');
    assert(fs.statSync(evidence).isFile() && fs.statSync(evidence).size > 0 && fingerprint(evidence) === c.evidenceHash, 'evidence stale');
    if (c.kind === 'command') {
      const spec = safeFile(d, c.specFile, 'Spec');
      assert(fingerprint(spec) === c.specHash, 'spec stale');
      assert(c.exitCode === 0 && !c.error, 'command did not pass');
    } else assert(c.kind === 'observation' && typeof c.summary === 'string' && c.summary.trim(), 'invalid observation');
  } catch (e) { error = label + ': ' + e.message; }
  if (context) context.checks.set(c.id, error);
  return error;
}
function assertReturnCheckIsNew(item, check) {
  assert(['qa', 'delivery'].includes(check.stage), 'Return resolution requires QA/delivery evidence');
  if (item.checkIdsAtReturn !== undefined) {
    const ids = item.checkIdsAtReturn;
    assert(Array.isArray(ids) && ids.every(id => CHECK_ID.test(id)) && new Set(ids).size === ids.length, 'Return check history snapshot is invalid');
    // CHECK ids are immutable. A snapshot makes this ordering independent of
    // timestamp precision, equal timestamps and wall-clock adjustments.
    assert(!ids.includes(check.id), 'Resolution check must be recorded after the return');
  } else {
    // Existing schema-1 returns have no ID snapshot. Preserve their history,
    // but require strictly later dated evidence; missing/equal dates fail closed.
    assert(iso(item.at) && iso(check.observedAt) && Date.parse(check.observedAt) > Date.parse(item.at),
      'Legacy resolution check must be recorded after the return; run a new check when ordering cannot be established');
  }
}

function validationContext(td, task, ledger) {
  const files = new Map(), checks = new Map();
  let planChecked = false, current = false, cacheHits = 0, approvalChecks = 0;
  const context = {
    checks,
    digest(file) {
      if (files.has(file)) { cacheHits++; return files.get(file); }
      const value = digest(file); files.set(file, value); return value;
    },
    planCurrent() {
      if (!planChecked) { approvalChecks++; current = planCurrent(td, task); planChecked = true; }
      return current;
    },
    finish() {
      const errors = [];
      // Invocation-local caching must not hide changes during validation. Fresh
      // reads at the boundary are intentionally not served by the digest cache.
      for (const [file, expected] of files) {
        try {
          const rel = path.relative(td, file), root = rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep) ? td : task.projectPath;
          const currentFile = safeFile(root, file, 'Validation input');
          assert(digest(currentFile) === expected, 'validation input changed during check: ' + path.relative(task.projectPath, file));
        } catch (e) { errors.push(e.message); }
      }
      try {
        const latest = loadTask(td);
        assert(approvalBasis(latest) === approvalBasis(task), 'proposal approval changed during check');
        assert(JSON.stringify(readLedger(td)) === JSON.stringify(ledger), 'quality ledger changed during check');
        if (planChecked && modeOf(task) === 'build') {
          approvalChecks++;
          assert(planCurrent(td, latest) === current, 'proposal review or approval changed during check');
        }
      } catch (e) { errors.push(e.message); }
      return errors;
    },
    stats() { return { uniqueChecks: checks.size, hashedFiles: files.size, digestCacheHits: cacheHits, approvalChecks, boundaryFileRechecks: files.size }; }
  };
  return context;
}

function qualityDiagnostic(message) {
  let code = 'QUALITY_GATE_FAILED', nextAction = 'Inspect the referenced quality record and supply current evidence.';
  if (/approved proposal|proposal.*(?:approval|stale)|check proposal/.test(message)) { code = 'APPROVAL_STALE'; nextAction = 'Run opc-state diagnose and reconcile the current proposal and review evidence.'; }
  else if (/changed during check/.test(message)) { code = 'CONCURRENT_CHANGE'; nextAction = 'Finish the concurrent update, then run a fresh check.'; }
  else if (/blocked-review|budget exhausted/.test(message)) { code = 'QUALITY_BLOCKED'; nextAction = 'Read the escalation card and obtain the necessary decision without resetting the budget.'; }
  else if (/unresolved return/.test(message)) { code = 'RETURN_UNRESOLVED'; nextAction = 'Repair the responsible artifact, rerun verification and resolve the return with current evidence.'; }
  else if (/missing check|missing checkIds/.test(message)) { code = 'CHECK_MISSING'; nextAction = 'Associate the AC with an actual current CHECK record.'; }
  else if (/stale|evidence is missing/.test(message)) { code = 'EVIDENCE_STALE'; nextAction = 'Inspect the referenced source or evidence and repeat the actual verification.'; }
  else if (/missing architectureId|missing changed files|no acceptance requirements/.test(message)) { code = 'TRACE_MISSING'; nextAction = 'Complete the acceptance, design and changed-file mapping for the current scope.'; }
  return { code, message, ref: (message.match(/\b(?:AC|CHECK|RETURN)-[A-Z0-9-]+\b/) || [null])[0], nextAction };
}

function init(d, o) {
  const td = taskDirOf(d); loadTask(td); const done = lock(td);
  try {
    assert(!fs.existsSync(ledgerPath(td)), 'quality.json already exists');
    const q = emptyLedger(o['--profile'] || 'standard');
    writeLedger(td, q); return summary(td, q, 'created');
  } finally { done(); }
}
function setRequirement(d, o) {
  const td = taskDirOf(d), task = loadTask(td), done = lock(td);
  try {
    assert(ID.test(o['--id'] || '') && (o['--id'] || '').startsWith('AC-'), 'Requirement id must be AC-001 style');
    assert(o['--summary'], 'Requirement summary is required');
    const q = readLedger(td); assert(!q.requirements.some(x => x.id === o['--id']), 'Duplicate requirement id');
    const r = { id: o['--id'], summary: o['--summary'], owner: o['--owner'] || 'product',
      architectureId: o['--architecture'] || null, files: csv(o['--files']), checkIds: csv(o['--checks']) };
    validateRequirement(r); q.requirements.push(r); q.status = q.status === 'blocked-review' ? q.status : 'open';
    writeLedger(td, q); return summary(td, q, 'requirement-added');
  } finally { done(); }
}
function reviseRequirement(d, o) {
  const td = taskDirOf(d), task = loadTask(td), done = lock(td);
  try {
    const q = readLedger(td), index = q.requirements.findIndex(x => x.id === o['--id']);
    assert(index >= 0, 'Unknown requirement id'); assert(o['--reason'], 'Revision reason is required');
    const old = q.requirements[index], next = JSON.parse(JSON.stringify(old));
    if (o['--summary'] !== undefined) next.summary = o['--summary'];
    if (o['--architecture'] !== undefined) next.architectureId = o['--architecture'];
    if (o['--files'] !== undefined) next.files = csv(o['--files']);
    if (o['--checks'] !== undefined) next.checkIds = csv(o['--checks']);
    validateRequirement(next);
    assert(JSON.stringify(old) !== JSON.stringify(next), 'Revision must change a requirement field');
    q.revisions.push({ id: old.id, previous: old, reason: o['--reason'], at: new Date().toISOString() });
    q.requirements[index] = next; q.status = q.status === 'blocked-review' ? q.status : 'open';
    writeLedger(td, q); return summary(td, q, 'requirement-revised');
  } finally { done(); }
}
function checkSpecification(td, task, o) {
  assert(STAGES.has(o['--stage'] || ''), 'Invalid check stage');
  assert(CHECK_ID.test(o['--id'] || ''), 'Check id must be CHECK-001 style');
  const specPath = safeFile(td, o['--spec'], 'Spec');
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8').replace(/^\uFEFF/, ''));
  assert(Array.isArray(spec.command) && spec.command.length > 0 && spec.command.every(x => typeof x === 'string'), 'Spec command must be a non-empty argv array');
  assert(spec.command[0].trim().length > 0, 'Command executable is empty');
  assert(!/\.(?:cmd|bat)$/i.test(spec.command[0]), 'Windows command scripts require an explicit executable wrapper; implicit shell execution is not supported');
  assert(Array.isArray(spec.inputs) && spec.inputs.length > 0, 'Spec inputs must list source/test files to fingerprint');
  const timeoutMs = spec.timeoutMs === undefined ? 30000 : spec.timeoutMs;
  assert(Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 120000, 'timeoutMs must be an integer in 1..120000');
  const cwd = !spec.cwd || same(platformPaths.resolve(task.projectPath, spec.cwd), task.projectPath) ? task.projectPath : safeFile(task.projectPath, spec.cwd, 'Command cwd');
  assert(fs.statSync(cwd).isDirectory(), 'Command cwd must be a directory');
  return { specPath, spec, timeoutMs, cwd, command: redaction.redactCommand(spec.command) };
}
function inspectCheck(d, o) {
  const td = taskDirOf(d), task = loadTask(td), q = readLedger(td);
  const prepared = checkSpecification(td, task, o), blockers = [];
  const current = modeOf(task) === 'build' ? planCurrent(td, task) : null;
  if (modeOf(task) === 'build' && !current) blockers.push({ code: 'APPROVAL_REQUIRED', message: 'Build checks require the current proposal approval', ref: 'task.json', nextAction: 'Use opc-state diagnose to inspect the current approval and review evidence.' });
  if (q.status === 'blocked-review') blockers.push({ code: 'QUALITY_BLOCKED', message: 'Quality is blocked-review', ref: 'quality.json', nextAction: 'Resolve the escalation through an explicit decision.' });
  try { checkAvailable(td, q, o['--id']); } catch (e) { blockers.push({ code: 'CHECK_ID_UNAVAILABLE', message: e.message, ref: o['--id'], nextAction: 'Choose a new check ID or diagnose the existing reservation.' }); }
  if (prepared.command.sensitiveIndices.length) blockers.push({ code: 'CREDENTIALS_IN_ARGV', message: 'Command argv contains recognizable credentials', ref: path.relative(td, prepared.specPath).split(path.sep).join('/'), nextAction: 'Remove credentials from argv and use an appropriate inherited environment or protected credential source.' });
  const inputs = snapshots(task.projectPath, [...prepared.spec.inputs, ...q.requirements.flatMap(x => x.files)]);
  return { action: 'check-inspected', taskDir: td, readOnly: true, executed: false, id: o['--id'], stage: o['--stage'],
    command: prepared.command.argv, cwd: prepared.cwd, timeoutMs: prepared.timeoutMs, inputs,
    specFile: path.relative(td, prepared.specPath).split(path.sep).join('/'), specHash: digest(prepared.specPath),
    approval: { required: modeOf(task) === 'build', current, planVersion: task.approval ? task.approval.planVersion : null },
    redaction: { applied: prepared.command.count > 0, rules: prepared.command.rules },
    canExecute: blockers.length === 0, blockers,
    limitation: 'Read-only snapshot, not a reservation, authorization grant, sandbox, or execution guarantee.' };
}
function recordCheck(d, o) {
  const td = taskDirOf(d); let task = loadTask(td); assertTaskCanCheck(td, task);
  const { specPath, spec, timeoutMs, cwd, command } = checkSpecification(td, task, o);
  assert(command.sensitiveIndices.length === 0, 'Command argv contains recognizable credentials; remove them from argv and use an appropriate inherited environment or protected credential source');
  const done = lock(td, 10000);
  let reservation, inputs, specHash, basis, approval;
  const markerName = '.opc-quality-execution-' + crypto.randomBytes(24).toString('hex') + '.json', marker = path.join(td, markerName);
  try {
    task = loadTask(td); assertTaskCanCheck(td, task);
    const q = readLedger(td); checkAvailable(td, q, o['--id']);
    assert(q.status !== 'blocked-review', 'Quality is blocked-review; resolve escalation before executing more checks');
    const inputFiles = [...spec.inputs, ...q.requirements.flatMap(x => x.files)];
    inputs = snapshots(task.projectPath, inputFiles); specHash = digest(specPath);
    assert(hashBytes(JSON.stringify(JSON.parse(fs.readFileSync(specPath, 'utf8').replace(/^\uFEFF/, '')))) === hashBytes(JSON.stringify(spec)), 'Command spec changed before reserving the check');
    basis = checkBasis(q); approval = approvalBasis(task);
    reservation = locks.acquire(td, checkLockName(o['--id']), { purpose: 'running quality check ' + o['--id'], details: { checkId: o['--id'], stage: o['--stage'], specFile: path.relative(td, specPath).split(path.sep).join('/'), specHash, inputsHash: hashBytes(JSON.stringify(inputs)), approvalHash: approval, ledgerBasisHash: basis, executionFile: markerName } });
  } finally { done(); }
  // The per-ID reservation stays owned throughout execution; unrelated checks
  // and short ledger mutations no longer wait for the external command.
  let evidence, evidenceHash;
  try {
    const start = Date.now();
    const r = executeCommand(spec, cwd, timeoutMs, marker, reservation.owner.token, path.join(td, checkLockName(o['--id'])));
    const sanitized = redaction.sanitizeExecution(spec.command, r);
    const check = { id: o['--id'], stage: o['--stage'], command: sanitized.command, cwd,
      exitCode: r.error ? null : r.status, signal: r.signal || null, error: sanitized.error,
      stdout: sanitized.stdout, stderr: sanitized.stderr, outputHashes: sanitized.outputHashes, redaction: sanitized.redaction,
      processCleanup: r.processCleanup || null,
      specFile: path.relative(td, specPath).split(path.sep).join('/'), specHash, inputs,
      planHash: task.approval ? task.approval.planHash : null, planVersion: task.approval ? task.approval.planVersion : null,
      observedAt: new Date().toISOString(), durationMs: Date.now() - start, kind: 'command' };
    const commit = lock(td, 10000);
    try {
      const q = readLedger(td), ledgerHash = digest(ledgerPath(td));
      const verify = () => {
        const current = loadTask(td); assertTaskCanCheck(td, current);
        assert(approvalBasis(current) === approval, 'Proposal approval changed while check was running; run a new check against the current proposal');
        assert(checkBasis(readLedger(td)) === basis, 'Quality requirements, returns or budget changed while check was running; run a fresh check');
        assert(digest(ledgerPath(td)) === ledgerHash, 'Quality ledger changed outside its writer lock before committing check');
        assert(digest(safeFile(td, o['--spec'], 'Spec')) === specHash, 'Command spec changed while check was running');
        assert(JSON.stringify(snapshots(current.projectPath, inputs.map(x => x.file))) === JSON.stringify(inputs), 'Check inputs changed while command was running');
        const owned = locks.doctor(td, checkLockName(check.id));
        assert(owned.owner && owned.owner.token === reservation.owner.token, 'Check reservation owner changed before commit');
      };
      assert(!q.checks.some(x => x.id === check.id), 'Duplicate check id'); verify();
      const evidenceFolder = path.join(td, 'evidence');
      if (fs.existsSync(evidenceFolder)) assert(!fs.lstatSync(evidenceFolder).isSymbolicLink() && same(fs.realpathSync(evidenceFolder), evidenceFolder), 'Evidence directory may not be a link');
      fs.mkdirSync(evidenceFolder, { recursive: true });
      const output = path.join(evidenceFolder, check.id + '.json');
      fs.writeFileSync(output, JSON.stringify(check, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      evidence = output; evidenceHash = digest(output);
      check.evidence = path.relative(td, evidence).split(path.sep).join('/'); check.evidenceHash = evidenceHash;
      q.status = 'open'; q.checks.push(check); writeLedger(td, q, verify);
      evidence = undefined;
      return { ...summary(td, q, 'check-recorded'), check: { id: check.id, exitCode: check.exitCode, error: check.error } };
    } finally { commit(); }
  } finally {
    if (evidence && fs.existsSync(evidence) && digest(evidence) === evidenceHash) fs.unlinkSync(evidence);
    reservation();
    // Interrupted supervisors keep their marker and per-ID lock for doctor;
    // successful/failed completed commands do not accumulate temporary files.
    if (!fs.existsSync(path.join(td, checkLockName(o['--id']))) && fs.existsSync(marker)) {
      const info = fs.lstatSync(marker);
      if (info.isFile() && !info.isSymbolicLink() && info.nlink === 1) { const run = JSON.parse(fs.readFileSync(marker, 'utf8')); if (run.token === reservation.owner.token && run.phase === 'finished') fs.unlinkSync(marker); }
    }
  }
}
function recordObservation(d, o) {
  const td = taskDirOf(d), task = loadTask(td); assertTaskCanCheck(td, task);
  assert(STAGES.has(o['--stage'] || 'qa'), 'Invalid observation stage');
  assert(CHECK_ID.test(o['--id'] || ''), 'Observation id must be CHECK-001 style');
  assert(o['--evidence'] && o['--summary'], 'Observation evidence and summary are required');
  const ev = safeFile(td, o['--evidence'], 'Evidence');
  const done = lock(td);
  try { const q = readLedger(td); checkAvailable(td, q, o['--id']);
    assert(q.status !== 'blocked-review', 'Quality is blocked-review');
    assert(fs.statSync(ev).isFile() && fs.statSync(ev).size > 0, 'Observation evidence must be a non-empty file');
    const inputs = snapshots(task.projectPath, [...csv(o['--inputs']), ...q.requirements.flatMap(x => x.files)]);
    assert(inputs.length > 0, 'Observation requires source/test inputs');
    q.checks.push({ id: o['--id'], stage: o['--stage'] || 'qa', kind: 'observation', evidence: path.relative(td, ev).split(path.sep).join('/'), evidenceHash: digest(ev), inputs,
      planHash: task.approval ? task.approval.planHash : null, planVersion: task.approval ? task.approval.planVersion : null,
      summary: o['--summary'], observedAt: new Date().toISOString() }); q.status = 'open';
    writeLedger(td, q); return summary(td, q, 'observation-recorded');
  } finally { done(); }
}
function recordReturn(d, o) {
  const td = taskDirOf(d), code = o['--code'], task = loadTask(td);
  assert(modeOf(task) !== 'build' || planCurrent(td, task), 'Before proposal approval, record findings with opc-plan-review.cjs record-review; build/test returns require current approval');
  assert(RETURN_CODES.has(code), 'Unknown defect code'); assert(OWNER[code], 'Unknown defect owner');
  assert(['--ref', '--evidence', '--fix'].every(k => typeof o[k] === 'string' && o[k].trim()), 'Return requires ref, evidence, and fix');
  const done = lock(td);
  try { const currentTask = loadTask(td); const buildReturn = modeOf(currentTask) === 'build';
    assert(!buildReturn || planCurrent(td, currentTask), 'Build return approval changed while acquiring the quality lock; proposal review findings must use opc-plan-review.cjs');
    const q = readLedger(td); const stage = OWNER[code];
    assert(!o['--stage'] || o['--stage'] === stage, 'Return stage must match defect owner');
    assert(q.status !== 'blocked-review', 'Quality is blocked-review; no further automatic rework');
    assert(q.requirements.some(x => x.id === o['--ref']), 'Return ref must identify a current AC id');
    const attempt = q.returns.filter(x => x.owner === stage).length + 2;
    q.reworkCount += 1; q.returns.push({ id: 'RETURN-' + String(q.returns.length + 1).padStart(3, '0'), code, owner: OWNER[code], stage, ref: o['--ref'], evidence: o['--evidence'], fix: o['--fix'], status: 'open', approvalWasCurrent: buildReturn, checkIdsAtReturn: q.checks.map(check => check.id), planHash: currentTask.approval ? currentTask.approval.planHash : null, planVersion: currentTask.approval ? currentTask.approval.planVersion : null, at: new Date().toISOString() });
    if (buildReturn) {
      const latestTask = loadTask(td);
      assert(planCurrent(td, latestTask) && latestTask.approval.planHash === currentTask.approval.planHash && latestTask.approval.planVersion === currentTask.approval.planVersion && latestTask.approval.planReviewFingerprint === currentTask.approval.planReviewFingerprint, 'Build return approval changed before recording; no legacy return may be created');
    }
    q.status = 'open';
    if (attempt > q.maxAttemptsPerStage || q.reworkCount > q.maxRework) {
      q.status = 'blocked-review';
      const name = fs.existsSync(path.join(td, 'ESCALATION.md')) ? 'ESCALATION-' + crypto.randomBytes(6).toString('hex') + '.md' : 'ESCALATION.md';
      fs.writeFileSync(path.join(td, name), '# 质量升级卡\n\n' + JSON.stringify({ code, owner: OWNER[code], ref: o['--ref'], evidence: o['--evidence'], fix: o['--fix'], reason: '返工预算耗尽，需人工决定' }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      q.escalationFile = name;
    }
    writeLedger(td, q); return summary(td, q, 'return-recorded');
  } finally { done(); }
}
function resolveReturn(d, o) {
  const td = taskDirOf(d), task = loadTask(td), done = lock(td);
  try {
    const q = readLedger(td); assert(q.status !== 'blocked-review', 'Escalated quality requires a new decision, not automatic resolution');
    const item = q.returns.find(x => x.id === o['--id']); assert(item && item.status === 'open', 'Unknown or already resolved return');
    if (o['--plan-issue']) {
      assert(modeOf(task) === 'build' && !planCurrent(td, task), 'Plan issue resolution is only for preapproval legacy returns');
      assert(item.approvalWasCurrent !== true, 'Approved build returns require fresh build/test checks; legacy plan migration may not replace QA evidence');
      assert(typeof o['--summary'] === 'string' && o['--summary'].trim(), 'Resolution summary is required');
      const review = require('./opc-plan-review.cjs');
      return review.withReviewLock(td, () => {
        const gate = review.check(td, {});
        assert(gate.passed, 'Proposal review check failed: ' + gate.errors.join('; '));
        const resolved = review.resolvedIssue(td, o['--plan-issue']);
        const finding = resolved.issue;
        assert(finding.sourceReturnId === item.id && finding.ref === item.ref && finding.owner === item.owner && finding.evidence === item.evidence && finding.requestedChange === item.fix, 'Plan finding must adopt the exact legacy return, ownership, evidence and requested fix');
        const latest = review.check(td, {});
        assert(latest.passed && latest.fingerprint === gate.fingerprint, 'Proposal review changed before resolving legacy return; recheck the current full gate');
        item.status = 'resolved';
        item.resolution = { kind: 'plan-review', issueId: finding.id, fingerprint: gate.fingerprint, summary: o['--summary'].trim(), at: new Date().toISOString() };
        q.status = 'open'; writeLedger(td, q); return summary(td, q, 'return-resolved');
      });
    }
    assert(modeOf(task) !== 'build' || planCurrent(td, task), 'Preapproval legacy returns require --plan-issue with original-reviewer recheck');
    const requirement = q.requirements.find(x => x.id === item.ref);
    const c = q.checks.find(x => x.id === o['--check']);
    assert(c && requirement && requirement.checkIds.includes(c.id), 'Resolution check must belong to the returned requirement');
    assertReturnCheckIsNew(item, c);
    assert(o['--summary'], 'Resolution summary is required');
    const error = freshness(td, task, c, requirement.files); assert(!error, error);
    item.status = 'resolved'; item.resolution = { checkId: c.id, summary: o['--summary'], at: new Date().toISOString() };
    q.status = 'open'; writeLedger(td, q); return summary(td, q, 'return-resolved');
  } finally { done(); }
}
function check(d, o) {
  const td = taskDirOf(d), task = loadTask(td), q = readLedger(td);
  const stage = o['--stage']; assert(STAGES.has(stage), 'Invalid check stage');
  const context = validationContext(td, task, q);
  const errors = [], ids = new Set(), checkIds = new Set();
  let planReview = null;
  if (stage === 'plan' && modeOf(task) !== 'review') {
    planReview = require('./opc-plan-review.cjs').check(td, { plan: o['--plan'] || (task.approval && task.approval.planFile) || 'proposal.md' });
    if (!planReview.passed) errors.push(...planReview.errors.map(error => 'proposal review: ' + error));
  }
  for (const c of q.checks) {
    if (!plain(c) || !CHECK_ID.test(c.id || '') || checkIds.has(c.id)) errors.push('duplicate/invalid check id: ' + (c && c.id));
    checkIds.add(c && c.id);
  }
  for (const r of q.requirements) {
    try { validateRequirement(r); } catch (e) { errors.push(e.message); continue; }
    if (ids.has(r.id)) errors.push('duplicate requirement id: ' + r.id); ids.add(r.id);
    if (stage !== 'plan' && !r.architectureId) errors.push(r.id + ' missing architectureId');
    for (const file of r.files) {
      const rel = path.relative(task.projectPath, platformPaths.resolve(task.projectPath, file));
      if (!rel || path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) errors.push(r.id + ' file escapes project: ' + file);
    }
    if (stage === 'qa' || stage === 'delivery') {
      if (!r.files.length) errors.push(r.id + ' missing changed files');
      if (!r.checkIds.length) errors.push(r.id + ' missing checkIds');
      for (const file of r.files) {
        try { snapshots(task.projectPath, [file], context); } catch (e) { errors.push(r.id + ': ' + e.message); }
      }
      for (const cid of r.checkIds) {
        const c = q.checks.find(item => item.id === cid);
        if (!c) errors.push(r.id + ' references missing check ' + cid);
        else {
          if (!['qa', 'delivery'].includes(c.stage)) errors.push(cid + ' is not QA/delivery evidence');
          const error = freshness(td, task, c, r.files, context); if (error) errors.push(error);
        }
      }
    }
  }
  if (!q.requirements.length) errors.push('no acceptance requirements');
  if (q.status === 'blocked-review') errors.push('quality ledger is blocked-review');
  if (q.reworkCount > q.maxRework || Object.values(OWNER).some(owner => q.returns.filter(item => item.owner === owner).length + 1 > q.maxAttemptsPerStage)) errors.push('rework budget exhausted');
  if (stage === 'plan' || stage === 'architecture') {
    for (const item of q.returns) {
      if (!RETURN_CODES.has(item.code) || item.owner !== OWNER[item.code]) errors.push('invalid defect ownership');
      if (item.status !== 'resolved') errors.push(item.id + ' unresolved return');
      else if (item.resolution && item.resolution.kind === 'plan-review') {
        try { require('./opc-plan-review.cjs').resolvedIssue(td, item.resolution.issueId); }
        catch (error) { errors.push(item.id + ' plan resolution is missing or stale: ' + error.message); }
      }
    }
  }
  if (stage === 'qa' || stage === 'delivery') {
    if (modeOf(task) === 'build' && !context.planCurrent()) errors.push('current approved proposal is missing or stale');
    for (const item of q.returns) {
      if (!RETURN_CODES.has(item.code) || item.owner !== OWNER[item.code]) errors.push('invalid defect ownership');
      if (item.status !== 'resolved') errors.push(item.id + ' unresolved return');
      else if (item.resolution && item.resolution.kind === 'plan-review') {
        try { require('./opc-plan-review.cjs').resolvedIssue(td, item.resolution.issueId); }
        catch (error) { errors.push(item.id + ' plan resolution is missing or stale: ' + error.message); }
      }
      else {
        const requirement = q.requirements.find(r => r.id === item.ref);
        const check = q.checks.find(c => c.id === (item.resolution && item.resolution.checkId));
        if (!check || !requirement || !requirement.checkIds.includes(check.id) || freshness(td, task, check, requirement.files, context)) errors.push(item.id + ' resolution evidence is missing or stale');
        else {
          try { assertReturnCheckIsNew(item, check); }
          catch (error) { errors.push(item.id + ': ' + error.message); }
        }
      }
    }
  }
  if (stage === 'delivery') {
    const item = q.delivery;
    try {
      assert(plain(item) && ['开发版', '体验版', '待发布', '已发布'].includes(item.tier), 'delivery tier is missing');
      assert(typeof item.entry === 'string' && item.entry.trim() && typeof item.reviewer === 'string' && item.reviewer.trim(), 'delivery entry/reviewer are missing');
      const doc = safeFile(td, item.evidence, 'Acceptance');
      assert(fs.statSync(doc).isFile() && fs.statSync(doc).size > 0 && context.digest(doc) === item.evidenceHash, 'delivery acceptance evidence is missing or stale');
      assert(modeOf(task) !== 'build' || (item.planHash === task.approval.planHash && item.planVersion === task.approval.planVersion), 'delivery plan is stale');
      if (item.tier === '已发布') {
        const release = safeFile(td, item.releaseEvidence, 'Release evidence');
        assert(fs.statSync(release).isFile() && fs.statSync(release).size > 0 && context.digest(release) === item.releaseEvidenceHash, 'release evidence is missing or stale');
      }
    } catch (e) { errors.push(e.message); }
  }
  errors.push(...context.finish());
  if (planReview) {
    const latest = require('./opc-plan-review.cjs').check(td, { plan: o['--plan'] || (task.approval && task.approval.planFile) || 'proposal.md' });
    if (latest.fingerprint !== planReview.fingerprint) errors.push('proposal review changed during check');
  }
  return { action: 'checked', taskDir: td, stage, passed: errors.length === 0, errors, details: errors.map(qualityDiagnostic), validationStats: context.stats(), profile: q.profile, status: q.status, reworkCount: q.reworkCount,
    ledgerHash: digest(ledgerPath(td)), planReview, evidence: q.checks.map(c => ({ id: c.id, kind: c.kind, exitCode: c.exitCode })) };
}
function recordDelivery(d, o) {
  const td = taskDirOf(d), task = loadTask(td);
  assertTaskCanCheck(td, task);
  assert(['开发版', '体验版', '待发布', '已发布'].includes(o['--tier']), 'Invalid delivery tier');
  assert(o['--entry'] && o['--reviewer'] && o['--evidence'], 'Delivery requires entry, reviewer and evidence');
  const evidence = safeFile(td, o['--evidence'], 'Acceptance');
  assert(fs.statSync(evidence).isFile() && fs.statSync(evidence).size > 0, 'Acceptance must be a non-empty file');
  const done = lock(td);
  let releaseRelay;
  try {
    releaseRelay = locks.acquire(td, '.opc-relay-control.lock', { purpose: 'delivery presentation commit' });
    const passed = check(td, { '--stage': 'qa' }); assert(passed.passed, 'QA quality check failed: ' + passed.errors.join('; '));
    const state = require('./opc-state.cjs');
    const relayGate = state.requireRelayGate(task, td);
    const q = readLedger(td);
    const delivery = { tier: o['--tier'], entry: o['--entry'], reviewer: o['--reviewer'],
      evidence: path.relative(td, evidence).split(path.sep).join('/'), evidenceHash: digest(evidence),
      planHash: task.approval ? task.approval.planHash : null, planVersion: task.approval ? task.approval.planVersion : null, acceptedAt: new Date().toISOString() };
    if (o['--tier'] === '已发布') {
      const release = safeFile(td, o['--release-evidence'], 'Release evidence');
      assert(fs.statSync(release).isFile() && fs.statSync(release).size > 0, 'Release evidence must be non-empty');
      delivery.releaseEvidence = path.relative(td, release).split(path.sep).join('/'); delivery.releaseEvidenceHash = digest(release);
    }
    q.delivery = delivery;
    writeLedger(td, q, () => state.verifyRelayGate(task, td, {}, relayGate));
    return summary(td, q, 'delivery-recorded');
  } finally { try { if (releaseRelay) releaseRelay(); } finally { done(); } }
}
function main(argv) {
  const cmd = argv[0]; if (!cmd || cmd === '--help') { console.log('opc-quality.cjs init|show|set-requirement|revise-requirement|inspect-check|record-check|record-observation|record-return|resolve-return|record-delivery|check'); return; }
  assert(['init','show','set-requirement','revise-requirement','inspect-check','record-check','record-observation','record-return','resolve-return','record-delivery','check'].includes(cmd), 'Unknown command');
  assert(argv[1] && !argv[1].startsWith('--'), 'Task directory required');
  const td = taskDirOf(argv[1]); let result;
  if (cmd === 'init') result = init(td, parse(argv.slice(2), new Set(['--profile'])));
  if (cmd === 'show') { assert(argv.length === 2, 'show accepts only task directory'); result = summary(td, readLedger(td), 'read'); }
  if (cmd === 'set-requirement') result = setRequirement(td, parse(argv.slice(2), new Set(['--id','--summary','--architecture','--owner','--files','--checks'])));
  if (cmd === 'revise-requirement') result = reviseRequirement(td, parse(argv.slice(2), new Set(['--id','--reason','--summary','--architecture','--files','--checks'])));
  if (cmd === 'inspect-check') result = inspectCheck(td, parse(argv.slice(2), new Set(['--id','--stage','--spec'])));
  if (cmd === 'record-check') result = recordCheck(td, parse(argv.slice(2), new Set(['--id','--stage','--spec'])));
  if (cmd === 'record-observation') result = recordObservation(td, parse(argv.slice(2), new Set(['--id','--stage','--evidence','--summary','--inputs'])));
  if (cmd === 'record-return') result = recordReturn(td, parse(argv.slice(2), new Set(['--code','--stage','--ref','--evidence','--fix'])));
  if (cmd === 'resolve-return') result = resolveReturn(td, parse(argv.slice(2), new Set(['--id','--check','--plan-issue','--summary'])));
  if (cmd === 'record-delivery') result = recordDelivery(td, parse(argv.slice(2), new Set(['--tier','--entry','--reviewer','--evidence','--release-evidence'])));
  if (cmd === 'check') result = check(td, parse(argv.slice(2), new Set(['--stage','--plan'])));
  console.log(JSON.stringify(result));
  if (cmd === 'check' && !result.passed) process.exitCode = 1;
}
module.exports = { init, readLedger, setRequirement, reviseRequirement, inspectCheck, recordCheck, recordObservation, recordReturn, resolveReturn, recordDelivery, check, planCurrent, emptyLedger };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (e) { console.error('opc-quality: ' + e.message); process.exitCode = 1; } }

