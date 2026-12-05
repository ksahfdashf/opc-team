#!/usr/bin/env node
'use strict';
const platformPaths = require('./opc-paths.cjs');

// Local document state only. This helper never starts an agent or a service.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { classifyApproval, explicitApproval } = require('./opc-approval.cjs');

const STATUSES = new Set(['ready', 'running', 'blocked', 'review', 'completed', 'cancelled']);
const PHASES = new Set(['intake', 'product', 'deliberation', 'proposal', 'architecture', 'engineering', 'qa', 'acceptance', 'delivery']);
const MODES = new Set(['build', 'plan', 'review']);
const IMPLEMENTATION_PHASES = new Set(['engineering', 'qa', 'acceptance', 'delivery']);
const APPROVAL_STATUSES = new Set(['pending', 'approved', 'not_required']);
const HASH_PATTERN = /^[a-f0-9]{64}$/;
const ROLES = ['director', 'product', 'architect', 'engineer', 'qa'];
const ROLE_STATUSES = new Set(['idle', 'running', 'done', 'blocked']);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function samePath(left, right) { return platformPaths.same(left, right); }

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value));
}

function taskMode(task) {
  return task.mode === undefined ? 'build' : task.mode;
}

function newApproval(mode) {
  return {
    status: mode === 'build' ? 'pending' : 'not_required',
    planFile: null, planHash: null, planVersion: 0, submittedAt: null,
    approvedHash: null, approvedVersion: null, approvedAt: null,
    approvedBy: null, evidence: null, evidenceSource: null, scopeReview: null
  };
}

function relativePlanPath(directory, input) {
  assert(typeof input === 'string' && input.trim().length > 0, 'A plan Markdown path is required');
  directory = platformPaths.resolve(directory);
  const absolute = platformPaths.resolve(directory, input);
  const relative = path.relative(directory, absolute);
  assert(relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep), 'Plan must be inside the task directory');
  assert(/\.md$/i.test(relative), 'Plan must be a Markdown (.md) file');
  return { absolute: absolute, relative: relative.split(path.sep).join('/') };
}

function planSnapshot(directory, input) {
  const resolved = relativePlanPath(directory, input);
  const segments = path.relative(directory, resolved.absolute).split(path.sep);
  let current = directory;
  segments.forEach(function (segment, index) {
    current = path.join(current, segment);
    const info = fs.lstatSync(current);
    assert(!info.isSymbolicLink(), 'Plan and its parent directories may not be symbolic links');
    assert(index === segments.length - 1 ? info.isFile() : info.isDirectory(), 'Plan must be a real Markdown file');
  });
  assert(samePath(fs.realpathSync(resolved.absolute), resolved.absolute), 'Plan may not escape through a symbolic link');
  const data = fs.readFileSync(resolved.absolute);
  assert(data.length > 0 && data.toString('utf8').replace(/^\uFEFF/, '').trim().length > 0, 'Plan Markdown file must not be empty');
  return { file: resolved.relative, hash: crypto.createHash('sha256').update(data).digest('hex') };
}

function validateApproval(approval, mode, taskDir) {
  assert(plainObject(approval), 'approval must be an object');
  assert(APPROVAL_STATUSES.has(approval.status), 'Invalid approval status');
  assert(approval.planFile === null || typeof approval.planFile === 'string', 'Invalid approval planFile');
  if (approval.planFile !== null) {
    assert(!path.isAbsolute(approval.planFile) && !path.win32.isAbsolute(approval.planFile), 'approval planFile must be relative');
    relativePlanPath(taskDir, approval.planFile);
  }
  ['planHash', 'approvedHash'].forEach(function (key) {
    assert(approval[key] === null || (typeof approval[key] === 'string' && HASH_PATTERN.test(approval[key])), 'Invalid approval ' + key);
  });
  if (approval.planReviewFingerprint !== undefined) {
    assert(typeof approval.planReviewFingerprint === 'string' && HASH_PATTERN.test(approval.planReviewFingerprint), 'Invalid approval planReviewFingerprint');
  }
  assert(Number.isSafeInteger(approval.planVersion) && approval.planVersion >= 0, 'Invalid approval planVersion');
  assert(approval.approvedVersion === null || (Number.isSafeInteger(approval.approvedVersion) && approval.approvedVersion > 0), 'Invalid approval approvedVersion');
  ['submittedAt', 'approvedAt'].forEach(function (key) {
    assert(approval[key] === null || isIsoDate(approval[key]), 'Invalid approval ' + key);
  });
  ['approvedBy', 'evidence'].forEach(function (key) {
    assert(approval[key] === null || (typeof approval[key] === 'string' && approval[key].trim().length > 0), 'Invalid approval ' + key);
  });
  if (approval.planVersion === 0) {
    assert(approval.planFile === null && approval.planHash === null && approval.submittedAt === null, 'Unsubmitted approval must have empty plan fields');
  } else {
    assert(typeof approval.planFile === 'string' && HASH_PATTERN.test(approval.planHash) && isIsoDate(approval.submittedAt), 'Submitted plan fields are incomplete');
  }
  if (mode !== 'build') assert(approval.status === 'not_required', 'Plan and review modes must use approval status not_required');
  if (mode === 'build') assert(approval.status !== 'not_required', 'Build mode requires a proposal approval');
  if (approval.status === 'approved') {
    assert(approval.planVersion > 0 && approval.approvedVersion !== null && approval.approvedHash !== null && isIsoDate(approval.approvedAt) && approval.approvedBy === 'user' && typeof approval.evidence === 'string', 'Approved plan evidence is incomplete');
  }
  if (approval.scopeReview !== undefined && approval.scopeReview !== null) {
    const scoped = approval.scopeReview;
    assert(plainObject(scoped) && scoped.status === 'compatible' && scoped.planHash === approval.approvedHash &&
      scoped.planVersion === approval.approvedVersion && isIsoDate(scoped.reviewedAt) && typeof scoped.basis === 'string' && scoped.basis.trim().length > 0 && scoped.basis.length <= 4000 && Array.isArray(scoped.constraints) &&
      scoped.constraints.length > 0 && scoped.constraints.every(value => typeof value === 'string' && value.trim()), 'Invalid scope compatibility review');
  }
}

function diagnostic(code, message, ref, nextAction, extra) {
  return Object.assign({ code, message, ref, nextAction }, extra || {});
}

function approvalDiagnosis(task, taskDir) {
  // Evidence freshness only: neither the text classifier nor this diagnosis
  // authenticates a speaker or grants external permissions. This path never writes.
  const approval = task.approval;
  const outcome = { current: false, required: taskMode(task) === 'build',
    status: approval ? approval.status : 'missing', planVersion: approval ? approval.planVersion : null,
    approvedVersion: approval ? approval.approvedVersion : null, diagnostics: [], planReview: null };
  const add = (code, message, ref, nextAction, extra) => outcome.diagnostics.push(diagnostic(code, message, ref, nextAction, extra));
  if (!outcome.required) return outcome;
  if (!approval) {
    add('APPROVAL_MISSING', 'No implementation approval record exists.', 'task.json#approval', 'Submit the current reviewed proposal, then record the actual user authorization.');
    return outcome;
  }
  if (approval.status !== 'approved') {
    add(approval.planVersion > 0 ? 'APPROVAL_PENDING' : 'PLAN_NOT_SUBMITTED', approval.planVersion > 0
      ? 'The submitted current proposal has not been approved.' : 'No reviewed proposal has been submitted.',
    'task.json#approval', approval.planVersion > 0 ? 'Record the real user reply for this proposal version; do not invent or repeat an existing valid approval.' : 'Complete the independent proposal gate and submit-plan first.');
    return outcome;
  }
  if (approval.approvedHash !== approval.planHash || approval.approvedVersion !== approval.planVersion)
    add('APPROVAL_BINDING_MISMATCH', 'The approved hash/version does not match the submitted proposal.', 'task.json#approval', 'Submit the current reviewed proposal and bind its real authorization.');
  let current;
  try {
    current = planSnapshot(taskDir, approval.planFile);
    if (current.file !== approval.planFile || current.hash !== approval.planHash)
      add('PLAN_CHANGED', 'The proposal file differs from the submitted and approved snapshot.', approval.planFile, 'Review the actual scope change, submit the current proposal, and obtain authorization if required.');
  } catch (error) {
    add(error.code === 'ENOENT' ? 'PLAN_MISSING' : 'PLAN_UNAVAILABLE', error.message, approval.planFile || 'task.json#approval.planFile', 'Restore or inspect the referenced proposal before continuing.', { causeCode: error.code || null });
  }
  if (current) try {
    // Existing approved tasks keep their authorization. New submissions bind the
    // exact independent review evidence as well as the proposal content.
    if (approval.planReviewFingerprint !== undefined) {
      const review = require('./opc-plan-review.cjs').check(taskDir, { plan: current.file });
      outcome.planReview = review;
      if (!review.passed) add('REVIEW_GATE_FAILED', 'Current independent proposal evidence does not pass.', 'plan-review.json', 'Resolve the listed review findings or refresh evidence with the actual original reviewers.', { details: review.details || [], errors: review.errors || [] });
      if (review.fingerprint !== approval.planReviewFingerprint)
        add('REVIEW_FINGERPRINT_CHANGED', 'Current review evidence differs from the submitted approval binding.', 'plan-review.json', 'Submit the current reviewed proposal; do not reuse a stale review binding.');
      const latest = planSnapshot(taskDir, current.file);
      if (latest.hash !== current.hash) add('PLAN_CHANGED_DURING_DIAGNOSIS', 'The proposal changed while its evidence was being inspected.', current.file, 'Wait for the writer to finish, then repeat this read-only diagnosis.');
    }
  } catch (error) {
    add('REVIEW_UNAVAILABLE', error.message, 'plan-review.json', 'Inspect the referenced review ledger and source reports.', { causeCode: error.code || null });
  }
  outcome.current = outcome.diagnostics.length === 0;
  return outcome;
}

function approvalCurrent(task, taskDir) { return approvalDiagnosis(task, taskDir).current; }

function requirePlanQuality(directory, plan) {
  const checked = require('./opc-quality.cjs').check(directory, { '--stage': 'plan', '--plan': plan.file });
  assert(checked.passed, 'Quality plan gate failed: ' + checked.errors.join('; '));
  assert(checked.planReview && checked.planReview.passed && HASH_PATTERN.test(checked.planReview.fingerprint || ''), 'Quality plan gate requires current independent proposal reviews');
  const latest = planSnapshot(directory, plan.file);
  assert(latest.hash === plan.hash, 'Proposal changed while checking plan quality; submit-plan the current version again');
  return checked.planReview.fingerprint;
}

function verifyPlanQuality(directory, plan, fingerprint, action) {
  const latest = planSnapshot(directory, plan.file);
  assert(latest.hash === plan.hash, 'Proposal changed while ' + action + '; submit-plan and approve the current version again');
  if (fingerprint !== undefined) {
    assert(requirePlanQuality(directory, plan) === fingerprint, 'Proposal reviews changed while ' + action + '; submit-plan the current reviews again');
  }
}

function requireImplementationApproval(task, taskDir, stoppingRecord) {
  if (taskMode(task) !== 'build') return false;
  if (!IMPLEMENTATION_PHASES.has(task.phase) && task.status !== 'completed') return false;
  // A stale proposal must never prevent recording a cancellation or a blocker.
  // A stop record cannot simultaneously advance to a new implementation phase.
  if (stoppingRecord && task.status !== 'completed') return false;
  if (task.approval && task.approval.status === 'approved') {
    assert(approvalCurrent(task, taskDir), 'Approved proposal has changed or is unavailable; submit-plan and approve the current version again');
  }
  assert(approvalCurrent(task, taskDir), 'Build implementation and completion require explicit user approval of the submitted current proposal');
  return true;
}

function validateApprovalSource(source, approval, taskId) {
  assert(plainObject(source), 'Invalid approval evidenceSource');
  assert(['conversation-text', 'user-message-reference'].includes(source.kind), 'Invalid approval evidenceSource kind');
  assert(source.taskId === taskId && source.planVersion === approval.approvedVersion && source.planHash === approval.approvedHash, 'Approval evidenceSource must bind the current task and approved proposal');
  for (const key of ['messageId', 'sessionId']) {
    assert(source[key] === null || (typeof source[key] === 'string' && source[key].trim() === source[key] && source[key].length > 0 && source[key].length <= 256 && !/[\x00-\x1f\x7f]/.test(source[key])), 'Invalid approval evidenceSource ' + key);
  }
  assert(source.kind !== 'user-message-reference' || source.messageId !== null, 'Referenced approval requires a message id');
}

function validateTask(task, taskDir) {
  assert(plainObject(task), 'task.json must contain an object');
  if (task.qualityRequired !== undefined) assert(typeof task.qualityRequired === 'boolean', 'qualityRequired must be boolean');
  if (task.relayPolicyRequired !== undefined) {
    assert(task.relayPolicyRequired === true, 'A configured relay policy cannot be disabled through task updates');
    assert(['audited', 'strict'].includes(task.relayPolicyMode), 'Invalid bound relay policy mode');
    assert(isIsoDate(task.relayPolicyStartedAt), 'Invalid relay policy effective time');
    assert(PHASES.has(task.relayPolicyFromPhase), 'Invalid relay policy starting phase');
  }
  assert(task.schemaVersion === 1 || task.schemaVersion === 2, 'Unsupported schemaVersion; expected 1 or 2');
  assert(MODES.has(taskMode(task)), 'Invalid task mode');
  if (task.schemaVersion === 2) {
    assert(MODES.has(task.mode), 'Schema 2 requires a task mode');
    validateApproval(task.approval, task.mode, taskDir);
  } else if (task.approval !== undefined) {
    validateApproval(task.approval, taskMode(task), taskDir);
  }
  assert(typeof task.id === 'string' && ID_PATTERN.test(task.id), 'Invalid task id');
  if (task.approval && task.approval.evidenceSource !== undefined && task.approval.evidenceSource !== null) validateApprovalSource(task.approval.evidenceSource, task.approval, task.id);
  ['title', 'goal', 'projectPath'].forEach(function (key) {
    assert(typeof task[key] === 'string' && task[key].trim().length > 0, 'Missing or invalid ' + key);
  });
  assert(path.isAbsolute(task.projectPath), 'projectPath must be absolute');
  assert(fs.statSync(task.projectPath).isDirectory(), 'projectPath must be a directory');
  assert(isIsoDate(task.createdAt) && isIsoDate(task.updatedAt), 'createdAt and updatedAt must be UTC ISO dates');
  assert(STATUSES.has(task.status), 'Invalid task status');
  assert(PHASES.has(task.phase), 'Invalid task phase');
  assert(plainObject(task.roles), 'roles must be an object');
  ROLES.forEach(function (role) {
    const value = task.roles[role];
    assert(plainObject(value), 'Missing role ' + role);
    assert(ROLE_STATUSES.has(value.status), 'Invalid status for role ' + role);
    assert(typeof value.summary === 'string', 'Invalid summary for role ' + role);
  });
  assert(task.run === null || plainObject(task.run), 'run must be null or an object');
  const projectReal = fs.realpathSync(task.projectPath);
  const expected = path.join(projectReal, '.opc', 'tasks', task.id);
  assert(samePath(taskDir, expected), 'Task directory must be <projectPath>/.opc/tasks/<id>');
  assert(samePath(fs.realpathSync(taskDir), expected), 'Task directory may not escape the project through a symbolic link');
  return task;
}

function readTask(taskDir) {
  const directory = platformPaths.resolve(taskDir);
  const file = path.join(directory, 'task.json');
  assert(!fs.lstatSync(file).isSymbolicLink(), 'task.json may not be a symbolic link');
  const raw = fs.readFileSync(file, 'utf8');
  let task;
  try { task = JSON.parse(raw.replace(/^\uFEFF/, '')); }
  catch (error) { throw new Error('Invalid task.json JSON: ' + error.message); }
  validateTask(task, directory);
  return { directory: directory, file: file, raw: raw, task: task };
}

// Presentation readiness is separate from business approval, QA and rework.
// Legacy tasks remain unchanged; once bound, a missing sidecar fails closed.
function readRelayGate(task, directory, options = {}) {
  const exists = fs.existsSync(path.join(directory, 'relay-control.json'));
  if (!task.relayPolicyRequired && !exists) return { configured: false, passed: true, ledgerHash: null };
  assert(exists, 'Relay presentation gate failed: bound relay-control.json is missing; restore the existing record rather than recreating history');
  const checked = require('./opc-relay-control.cjs').readGate(directory, options);
  assert(checked.configured, 'Relay presentation gate failed: policy is unavailable');
  if (task.relayPolicyRequired) assert(checked.mode === task.relayPolicyMode, 'Relay presentation gate failed: policy mode differs from task binding');
  return checked;
}
function requireRelayGate(task, directory, options = {}) {
  const checked = readRelayGate(task, directory, options);
  const errors = checked.errors || checked.missing || [];
  assert(checked.passed, 'Relay presentation gate failed: ' + errors.map(item => typeof item === 'string' ? item : JSON.stringify(item)).join('; '));
  return checked;
}
function verifyRelayGate(task, directory, options, previous) {
  const current = requireRelayGate(task, directory, options);
  assert(current.ledgerHash === previous.ledgerHash, 'Relay presentation evidence changed during commit; inspect pending events again');
}
function configureRelay(taskDir, options) {
  Object.keys(options).forEach(key => assert(key === '--mode', 'Unknown configure-relay option ' + key));
  const mode = options['--mode'];
  assert(['audited', 'strict'].includes(mode), 'configure-relay requires --mode audited|strict');
  const current = readTask(taskDir);
  assert(!['completed', 'cancelled'].includes(current.task.status), 'Configure relay on an active task; historical completion is not retroactively verified');
  if (current.task.relayPolicyRequired) assert(current.task.relayPolicyMode === mode, 'The bound relay policy cannot be downgraded or switched');
  if (current.task.relayPolicyRequired) assert(fs.existsSync(path.join(current.directory, 'relay-control.json')), 'The bound relay ledger is missing; restore it instead of initializing an empty replacement');
  return mutateTask(current.directory, function (task, directory) {
    assert(!['completed', 'cancelled'].includes(task.status), 'Task stopped before relay policy binding; do not retrofit completed history');
    const configured = require('./opc-relay-control.cjs').inspect(directory);
    assert(configured.configured && configured.mode === mode, 'Relay policy initialization changed before task binding');
    if (task.relayPolicyRequired) { assert(task.relayPolicyMode === mode, 'The bound relay policy cannot be switched'); return; }
    task.relayPolicyRequired = true;
    task.relayPolicyMode = mode;
    task.relayPolicyStartedAt = new Date().toISOString();
    task.relayPolicyFromPhase = task.phase;
    return function () {
      const latest = require('./opc-relay-control.cjs').inspect(directory);
      assert(latest.configured && latest.mode === mode && latest.ledgerHash === configured.ledgerHash, 'Relay policy changed while binding');
    };
  }, 'relay-configured', function (directory) {
    // Reserve lifecycle state before initializing its sidecar, so an active
    // task cannot complete between the initial read and policy activation.
    const latest = readTask(directory).task;
    assert(!['completed', 'cancelled'].includes(latest.status), 'Configure relay on an active task; historical completion is not retroactively verified');
    if (latest.relayPolicyRequired) {
      assert(latest.relayPolicyMode === mode, 'The bound relay policy cannot be downgraded or switched');
      assert(fs.existsSync(path.join(directory, 'relay-control.json')), 'The bound relay ledger is missing; restore it instead of initializing an empty replacement');
    }
    require('./opc-relay-control.cjs').init(directory, { mode });
  });
}

function diagnoseTask(taskDir, options = {}) {
  Object.keys(options).forEach(key => assert(key === '--stage', 'Unknown diagnose option ' + key));
  const directory = platformPaths.resolve(taskDir), stages = ['plan', 'architecture', 'qa', 'delivery'];
  if (options['--stage'] !== undefined) assert(stages.includes(options['--stage']), 'Invalid diagnostic quality stage');
  const outcome = { action: 'diagnosed', readOnly: true, taskDir: directory, readable: false,
    implementationReady: false, diagnostics: [], approval: null, planReview: null, quality: null, locks: [] };
  const add = (code, message, ref, nextAction, extra) => outcome.diagnostics.push(diagnostic(code, message, ref, nextAction, extra));
  let task;
  try { task = readTask(directory).task; } catch (error) {
    add(error.code === 'ENOENT' ? 'TASK_MISSING' : 'TASK_INVALID', error.message, 'task.json', 'Locate an existing task or inspect its current record; diagnosis never initializes or repairs files.', { causeCode: error.code || null });
    return outcome;
  }
  outcome.readable = true; outcome.id = task.id; outcome.mode = taskMode(task);
  outcome.status = task.status; outcome.phase = task.phase; outcome.recordedAt = task.updatedAt;
  const stage = options['--stage'] || (['intake', 'product', 'deliberation', 'proposal'].includes(task.phase) ? 'plan'
    : ['architecture', 'engineering'].includes(task.phase) ? 'architecture' : task.phase === 'delivery' ? 'delivery' : 'qa');
  outcome.stage = stage; outcome.approval = approvalDiagnosis(task, directory);
  outcome.diagnostics.push(...outcome.approval.diagnostics);
  try {
    const legacyAuthorized = outcome.approval.current && task.approval && task.approval.planReviewFingerprint === undefined;
    outcome.planReview = legacyAuthorized ? { required: false, exempt: true, legacy: true, passed: null,
      reason: 'Existing valid authorization predates the review fingerprint. No retrospective review is required; a new submission still uses the current gate.', errors: [], details: [] }
      : outcome.approval.planReview || require('./opc-plan-review.cjs').check(directory, { plan: task.approval && task.approval.planFile || 'proposal.md' });
    if (!outcome.planReview.exempt && !outcome.planReview.passed && !outcome.approval.diagnostics.some(item => item.code === 'REVIEW_GATE_FAILED'))
      add('REVIEW_GATE_FAILED', 'The current proposal review gate has unresolved or unavailable evidence.', 'plan-review.json', 'Inspect the listed evidence and complete the actual independent review process.', { details: outcome.planReview.details || [], errors: outcome.planReview.errors || [] });
  } catch (error) { add('REVIEW_UNAVAILABLE', error.message, 'plan-review.json', 'Inspect the proposal review records and referenced files.'); }
  const quality = require('./opc-quality.cjs');
  try {
    if (task.qualityRequired || fs.existsSync(path.join(directory, 'quality.json'))) {
      const ledger = quality.readLedger(directory);
      outcome.quality = { profile: ledger.profile, status: ledger.status, reworkCount: ledger.reworkCount,
        maxRework: ledger.maxRework, remainingRework: Math.max(0, ledger.maxRework - ledger.reworkCount),
        maxAttemptsPerStage: ledger.maxAttemptsPerStage, openReturns: ledger.returns.filter(item => item.status !== 'resolved').map(item => ({ id: item.id, code: item.code, ref: item.ref, owner: item.owner, status: item.status })),
        requirements: ledger.requirements.length, checks: ledger.checks.length, gate: quality.check(directory, { '--stage': stage }) };
      if (!outcome.quality.gate.passed) add('QUALITY_GATE_FAILED', 'The ' + stage + ' quality gate is not satisfied.', 'quality.json', 'Resolve the listed quality failures using actual evidence; diagnosis does not change approval, checks or budgets.', { details: outcome.quality.gate.details || [], errors: outcome.quality.gate.errors || [] });
    }
  } catch (error) { add('QUALITY_UNAVAILABLE', error.message, 'quality.json', 'Inspect the current quality ledger and evidence; preserve existing history and budgets.'); }
  try {
    outcome.relay = readRelayGate(task, directory);
    outcome.presentationReady = outcome.relay.passed;
    if (!outcome.relay.passed) add('RELAY_GATE_FAILED', 'Public member reports or their relay evidence are incomplete.', 'relay-control.json',
      'Inspect relay obligations and pending public events; strict policies require the controlled runtime, not a host declaration.', { errors: outcome.relay.errors || outcome.relay.missing || [] });
  } catch (error) { outcome.presentationReady = false; add('RELAY_UNAVAILABLE', error.message, 'relay-control.json', 'Restore and inspect the bound presentation record; do not reset approval or rework budgets.'); }
  try {
    const locks = require('./opc-lock.cjs');
    for (const name of fs.readdirSync(directory).filter(value => /^\.opc-[A-Za-z0-9_.-]+\.lock$/.test(value)).sort()) {
      const lock = locks.doctor(directory, name); outcome.locks.push(lock);
      if (lock.status !== 'absent') add('LOCK_' + lock.status.toUpperCase(), lock.reason || 'A cooperative writer lock exists.', name, lock.recoverable
        ? 'Inspect the exact owner and use the documented explicit recovery workflow only after verifying it is stale.'
        : 'Wait for an active writer or inspect unknown ownership; do not delete or recover an unverified lock.');
    }
  } catch (error) { add('LOCK_DIAGNOSIS_UNAVAILABLE', error.message, directory, 'Inspect task-directory access before retrying read-only diagnosis.'); }
  outcome.implementationReady = outcome.approval.required && outcome.approval.current &&
    (!task.qualityRequired || !!(outcome.quality && outcome.quality.gate && outcome.quality.gate.passed)) && outcome.locks.every(lock => lock.status === 'absent');
  return outcome;
}

function parseOptions(args, allowed) {
  const values = {};
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    assert(allowed.has(key), 'Unknown option ' + key);
    assert(!Object.prototype.hasOwnProperty.call(values, key), 'Duplicate option ' + key);
    assert(index + 1 < args.length && !args[index + 1].startsWith('--'), 'Missing value for ' + key);
    values[key] = args[index + 1];
  }
  return values;
}

function summary(task, taskDir, action) {
  return {
    action: action,
    taskDir: taskDir,
    id: task.id,
    title: task.title,
    projectPath: task.projectPath,
    status: task.status,
    phase: task.phase,
    schemaVersion: task.schemaVersion,
    mode: taskMode(task),
    qualityRequired: task.qualityRequired === true,
    relayPolicy: task.relayPolicyRequired ? { mode: task.relayPolicyMode, startedAt: task.relayPolicyStartedAt, fromPhase: task.relayPolicyFromPhase } : null,
    approval: task.approval ? {
      status: task.approval.status, planFile: task.approval.planFile,
      planHash: task.approval.planHash, planVersion: task.approval.planVersion,
      planReviewFingerprint: task.approval.planReviewFingerprint,
      submittedAt: task.approval.submittedAt, approvedHash: task.approval.approvedHash,
      approvedVersion: task.approval.approvedVersion, approvedAt: task.approval.approvedAt,
      approvedBy: task.approval.approvedBy, evidence: task.approval.evidence,
      evidenceSource: task.approval.evidenceSource, scopeReview: task.approval.scopeReview || null
    } : null,
    approvalCurrent: approvalCurrent(task, taskDir),
    updatedAt: task.updatedAt,
    roles: task.roles,
    hasRunRecord: task.run !== null
  };
}

function initTask(projectPath, options) {
  assert(typeof options['--title'] === 'string' && options['--title'].trim(), '--title is required');
  assert(typeof options['--goal'] === 'string' && options['--goal'].trim(), '--goal is required');
  const mode = options['--mode'] || 'build';
  assert(MODES.has(mode), 'Invalid task mode');
  const qualityProfile = options['--quality-profile'] || 'standard';
  assert(['light', 'standard', 'strict'].includes(qualityProfile), 'Invalid quality profile');
  const project = fs.realpathSync(platformPaths.resolve(projectPath));
  assert(fs.statSync(project).isDirectory(), 'Project must be a directory');
  const id = options['--id'] || 'opc-' + new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + crypto.randomBytes(3).toString('hex');
  assert(ID_PATTERN.test(id), 'Invalid task id');
  const root = path.join(project, '.opc', 'tasks');
  [path.join(project, '.opc'), root].forEach(function (directory) {
    if (fs.existsSync(directory)) assert(samePath(fs.realpathSync(directory), directory), '.opc/tasks may not escape the project through a symbolic link');
  });
  fs.mkdirSync(root, { recursive: true });
  assert(samePath(fs.realpathSync(root), root), '.opc/tasks may not escape the project through a symbolic link');
  const taskDir = path.join(root, id);
  fs.mkdirSync(taskDir); // EEXIST deliberately refuses to overwrite a task.
  const now = new Date().toISOString();
  const task = {
    schemaVersion: 2, mode: mode, approval: newApproval(mode), id: id, title: options['--title'].trim(), goal: options['--goal'].trim(),
    projectPath: project, createdAt: now, updatedAt: now, status: 'ready', phase: 'intake',
    roles: Object.fromEntries(ROLES.map(function (role) { return [role, { status: 'idle', summary: '尚未执行' }]; })),
    run: null, qualityRequired: mode === 'build'
  };
  const content = {
    'brief.md': '# ' + task.title + '\n\n## 目标\n\n' + task.goal + '\n\n## 意图、范围与约束\n\n待主负责人根据用户指令填写。\n',
    'requirements.md': '# 需求与验收\n\n尚未分析。填写用户流程、范围、边界与逐项验收条件。\n',
    'architecture.md': '# 架构与实施边界\n\n尚未分析。按任务需要记录接口、数据、修改范围与依赖。\n',
    'proposal.md': '# 待确认方案\n\n尚未提交。形成范围、取舍、实施路径与验收标准后提交当前方案，开发任务须取得用户明确批准再实施。\n',
    'discussion.md': '# 团队论证\n\n尚未论证。记录方案选项、角色意见、分歧及结论，不虚构角色执行。\n',
    'acceptance.md': '# 交付验收\n\n尚未验收。按用户批准的范围记录逐项结果、证据和未验证事项。\n',
    'tasks.md': '# 任务与归属\n\n尚未派工。由主负责人记录依赖、文件归属、实际状态和阻塞。\n',
    'test-report.md': '# 验证报告\n\n未执行验证。此文件的存在不代表测试通过。\n',
    'delivery.md': '# 交付记录\n\n尚未交付。完成时填写结果、实际验证及剩余事项。\n',
    'prompt.md': '# 任务续接\n\n使用 $opc-team:opc-team 续接任务：' + taskDir + '\n\n目标：' + task.goal + '\n\n先核对实际插件来源、任务文档和当前代码，再决定下一步；不要仅凭旧状态推断运行中。\n'
  };
  // Light tasks keep their acceptance and evidence documents, and create
  // supplementary discussion/handoff documents only when the task needs them.
  if (qualityProfile === 'light' && mode !== 'review') {
    for (const name of ['discussion.md', 'tasks.md', 'delivery.md', 'prompt.md']) delete content[name];
  }
  if (mode !== 'review') content['quality.json'] = JSON.stringify(require('./opc-quality.cjs').emptyLedger(qualityProfile), null, 2) + '\n';
  const created = [];
  try {
    validateTask(task, taskDir);
    Object.entries(content).forEach(function (entry) {
      const file = path.join(taskDir, entry[0]);
      fs.writeFileSync(file, entry[1], { encoding: 'utf8', flag: 'wx' });
      created.push(file);
    });
    const file = path.join(taskDir, 'task.json');
    fs.writeFileSync(file, JSON.stringify(task, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    created.push(file);
  } catch (error) {
    created.reverse().forEach(function (file) { try { fs.unlinkSync(file); } catch (_) {} });
    try { fs.rmdirSync(taskDir); } catch (_) {}
    throw error;
  }
  return summary(task, taskDir, 'created');
}

function mutateTask(taskDir, operation, action, beforeRelay) {
  const directory = platformPaths.resolve(taskDir);
  // Read/validate before creating any file, including the cooperative writer lock.
  readTask(directory);
  let release;
  let releaseRelay;
  let temporary;
  try {
    release = require('./opc-lock.cjs').acquire(directory, '.opc-state.lock', { purpose: 'state ' + (action || 'update') });
    if (typeof beforeRelay === 'function') beforeRelay(directory);
    // Supported relay writers share this lease through the final task rename.
    // Always take it, including before initial policy configuration, so policy
    // activation and a last-moment public report cannot race task completion.
    releaseRelay = require('./opc-lock.cjs').acquire(directory, '.opc-relay-control.lock', { purpose: 'state presentation commit' });
    const current = readTask(directory);
    const task = current.task;
    const before = JSON.stringify(task);
    const verify = operation(task, directory);
    if (before === JSON.stringify(task)) return summary(task, directory, 'unchanged');
    task.updatedAt = new Date().toISOString();
    validateTask(task, directory);
    temporary = path.join(directory, '.task-' + process.pid + '-' + crypto.randomBytes(4).toString('hex') + '.tmp');
    fs.writeFileSync(temporary, JSON.stringify(task, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    assert(fs.readFileSync(current.file, 'utf8') === current.raw, 'task.json changed outside the state helper; retry after reconciling');
    if (typeof verify === 'function') verify();
    fs.renameSync(temporary, current.file);
    temporary = undefined;
    return summary(task, directory, action || 'updated');
  } finally {
    if (temporary) { try { fs.unlinkSync(temporary); } catch (_) {} }
    try { if (releaseRelay) releaseRelay(); } finally { if (release) release(); }
  }
}

function updateTask(taskDir, options) {
  const allowed = new Set(['--status', '--phase', '--role', '--role-status', '--message']);
  Object.keys(options).forEach(function (key) { assert(allowed.has(key), 'Unknown update option ' + key); });
  const recognized = ['--status', '--phase', '--role-status', '--message'];
  assert(recognized.some(function (key) { return Object.prototype.hasOwnProperty.call(options, key); }), 'No update supplied');
  if (options['--status'] !== undefined) assert(STATUSES.has(options['--status']), 'Invalid task status');
  if (options['--phase'] !== undefined) assert(PHASES.has(options['--phase']), 'Invalid task phase');
  if (options['--role'] !== undefined) assert(ROLES.includes(options['--role']), 'Invalid role');
  if (options['--role-status'] !== undefined) {
    assert(options['--role'], '--role-status requires --role');
    assert(ROLE_STATUSES.has(options['--role-status']), 'Invalid role status');
  }
  return mutateTask(taskDir, function (task, directory) {
    const previousPhase = task.phase;
    if (options['--status'] !== undefined) task.status = options['--status'];
    if (options['--phase'] !== undefined) task.phase = options['--phase'];
    const role = options['--role'] || 'director';
    if (options['--role-status'] !== undefined) task.roles[role].status = options['--role-status'];
    if (options['--message'] !== undefined) task.roles[role].summary = options['--message'];
    const stoppingRecord = ['cancelled', 'blocked', 'review'].includes(task.status) &&
      (task.phase === previousPhase || !IMPLEMENTATION_PHASES.has(task.phase)) &&
      options['--role-status'] !== 'running';
    const approvedRequired = requireImplementationApproval(task, directory, stoppingRecord);
    const relayOptions = task.status === 'completed' ? {} : { phase: previousPhase, allowEmptyPhase: true };
    const relayGate = task.status === 'completed' || task.phase !== previousPhase
      ? requireRelayGate(task, directory, relayOptions) : null;
    let qualityHash = null;
    if (taskMode(task) === 'build' && task.qualityRequired === true && task.status === 'completed') {
      const checked = require('./opc-quality.cjs').check(directory, { '--stage': 'delivery' });
      assert(checked.passed, 'Quality delivery gate failed: ' + checked.errors.join('; '));
      qualityHash = checked.ledgerHash;
    }
    if (approvedRequired || qualityHash || relayGate) {
      return function () {
        if (approvedRequired) assert(approvalCurrent(task, directory), 'Approved proposal changed while updating; submit-plan and approve again');
        if (qualityHash) {
          const checked = require('./opc-quality.cjs').check(directory, { '--stage': 'delivery' });
          assert(checked.passed && checked.ledgerHash === qualityHash, 'Quality delivery evidence changed while completing');
        }
        if (relayGate) verifyRelayGate(task, directory, relayOptions, relayGate);
      };
    }
  }, 'updated');
}

function submitPlan(taskDir, options) {
  Object.keys(options).forEach(function (key) { assert(key === '--plan', 'Unknown submit-plan option ' + key); });
  assert(typeof options['--plan'] === 'string' && options['--plan'].trim(), '--plan is required');
  return mutateTask(taskDir, function (task, directory) {
    const plan = planSnapshot(directory, options['--plan']);
    const relayOptions = { phase: task.phase, allowEmptyPhase: true };
    const relayGate = requireRelayGate(task, directory, relayOptions);
    const mode = taskMode(task);
    // A formerly submitted identical file may now have stale reviews or open
    // returns. The mandatory gate precedes even the unchanged fast path.
    const fingerprint = mode === 'review' ? undefined : requirePlanQuality(directory, plan);
    if (task.approval && task.approval.planVersion > 0 && task.approval.planFile === plan.file && task.approval.planHash === plan.hash && task.approval.planReviewFingerprint === fingerprint) return;
    const previous = task.approval || newApproval(mode);
    assert(Number.isSafeInteger(previous.planVersion + 1), 'Plan version limit reached');
    task.schemaVersion = 2;
    task.mode = mode;
    task.approval = Object.assign({}, previous, newApproval(mode), {
      planFile: plan.file, planHash: plan.hash, planVersion: previous.planVersion + 1,
      submittedAt: new Date().toISOString()
    });
    if (fingerprint !== undefined) task.approval.planReviewFingerprint = fingerprint;
    task.status = 'review';
    task.phase = 'proposal';
    return function () {
      verifyPlanQuality(directory, plan, fingerprint, 'submitting');
      verifyRelayGate(task, directory, relayOptions, relayGate);
    };
  }, 'submitted');
}

function approvePlan(taskDir, options) {
  const allowed = new Set(['--by', '--message', '--message-id', '--session-id', '--plan-version', '--scope-reviewed', '--scope-note']);
  Object.keys(options).forEach(function (key) { assert(allowed.has(key), 'Unknown approve option ' + key); });
  assert(options['--by'] === 'user', 'approve requires --by user and the actual explicit user reply');
  const classification = classifyApproval(options['--message']);
  assert(classification.accepted, 'Explicit approval of the current proposal is required [' + classification.code + ']: ' + classification.reason);
  if (options['--scope-reviewed'] !== undefined) assert(options['--scope-reviewed'] === 'compatible', '--scope-reviewed must be compatible after comparing the real restriction with the submitted proposal');
  if (options['--scope-note'] !== undefined) assert(typeof options['--scope-note'] === 'string' && options['--scope-note'].trim().length > 0 && options['--scope-note'].length <= 4000, 'A non-empty --scope-note of at most 4000 characters is required');
  if (classification.scopeReviewRequired) assert(options['--scope-reviewed'] === 'compatible' && options['--scope-note'],
    'Scope compatibility review required [SCOPE_REVIEW_REQUIRED]: compare the restrictions with the submitted current proposal, then record --scope-reviewed compatible --scope-note <actual basis>. This is an internal scope check, not a request for another user approval. A changed scope needs a revised reviewed proposal.');
  else assert(options['--scope-reviewed'] === undefined && options['--scope-note'] === undefined, 'Scope review options require a recognized scope restriction');
  for (const key of ['--message-id', '--session-id']) {
    if (options[key] !== undefined) assert(typeof options[key] === 'string' && options[key].trim() === options[key] && options[key].length > 0 && options[key].length <= 256 && !/[\x00-\x1f\x7f]/.test(options[key]), 'Invalid approval ' + key);
  }
  assert(options['--session-id'] === undefined || options['--message-id'] !== undefined, '--session-id requires --message-id');
  return mutateTask(taskDir, function (task, directory) {
    assert(taskMode(task) === 'build', 'Plan and review modes do not require implementation approval');
    const approval = task.approval;
    assert(approval && approval.planVersion > 0 && approval.planFile && approval.planHash, 'submit-plan is required before approving a proposal');
    if (options['--plan-version'] !== undefined) assert(/^[1-9][0-9]*$/.test(String(options['--plan-version'])) && Number(options['--plan-version']) === approval.planVersion, 'Approval plan version does not match the submitted current proposal');
    const plan = planSnapshot(directory, approval.planFile);
    assert(plan.file === approval.planFile && plan.hash === approval.planHash, 'Submitted proposal has changed; submit-plan the current version before approving');
    assert(approval.planReviewFingerprint !== undefined, 'Submitted proposal predates the independent review gate; submit-plan the current proposal before approving');
    const fingerprint = requirePlanQuality(directory, plan);
    assert(fingerprint === approval.planReviewFingerprint, 'Submitted proposal reviews have changed; submit-plan the current reviews before approving');
    const evidence = options['--message'].trim();
    const evidenceSource = { kind: options['--message-id'] ? 'user-message-reference' : 'conversation-text', taskId: task.id,
      planVersion: approval.planVersion, planHash: approval.planHash, messageId: options['--message-id'] || null, sessionId: options['--session-id'] || null };
    if (approvalCurrent(task, directory) && approval.approvedBy === 'user' && approval.evidence === evidence &&
        (options['--message-id'] === undefined || JSON.stringify(approval.evidenceSource) === JSON.stringify(evidenceSource)) &&
        (classification.scopeReviewRequired ? approval.scopeReview && approval.scopeReview.basis === options['--scope-note'].trim() &&
          JSON.stringify(approval.scopeReview.constraints) === JSON.stringify(classification.constraints) : !approval.scopeReview)) return;
    task.schemaVersion = 2;
    task.mode = taskMode(task);
    approval.status = 'approved';
    approval.approvedHash = approval.planHash;
    approval.approvedVersion = approval.planVersion;
    approval.approvedAt = new Date().toISOString();
    approval.approvedBy = 'user';
    approval.evidence = evidence;
    approval.evidenceSource = evidenceSource;
    approval.scopeReview = classification.scopeReviewRequired ? { status: 'compatible', constraints: classification.constraints,
      basis: options['--scope-note'].trim(), planVersion: approval.planVersion, planHash: approval.planHash, reviewedAt: approval.approvedAt } : null;
    return function () {
      verifyPlanQuality(directory, plan, fingerprint, 'approving');
    };
  }, 'approved');
}

function main(args) {
  const command = args[0];
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write('opc-state.cjs: local task documents only\n' +
      '  init <projectPath> --title <title> --goal <goal> [--id <id>] [--mode build|plan|review] [--quality-profile light|standard|strict]\n' +
      '  show <taskDir>\n' +
      '  diagnose <taskDir> [--stage plan|architecture|qa|delivery] (strictly read-only)\n' +
      '  configure-relay <taskDir> --mode audited|strict (explicit policy cutover; no historical backfill)\n' +
      '  submit-plan <taskDir> --plan <task-relative-or-absolute-inside-task.md>\n' +
      '  approve <taskDir> --by user --message <explicit-user-reply> [--message-id <actual-id>] [--session-id <actual-id>] [--plan-version <version>] [--scope-reviewed compatible --scope-note <actual-compatibility-basis>]\n' +
      '  update <taskDir> [--status <status>] [--phase <phase>] [--role <role>] [--role-status <status>] [--message <summary>]\n');
    return;
  }
  assert(['init', 'show', 'diagnose', 'configure-relay', 'update', 'submit-plan', 'approve'].includes(command), 'Unknown command ' + command);
  assert(args[1] && !args[1].startsWith('--'), 'A project or task directory is required');
  let result;
  if (command === 'init') result = initTask(args[1], parseOptions(args.slice(2), new Set(['--title', '--goal', '--id', '--mode', '--quality-profile'])));
  if (command === 'show') {
    assert(args.length === 2, 'show accepts only a task directory');
    const current = readTask(args[1]);
    result = summary(current.task, current.directory, 'read');
  }
  if (command === 'diagnose') result = diagnoseTask(args[1], parseOptions(args.slice(2), new Set(['--stage'])));
  if (command === 'configure-relay') result = configureRelay(args[1], parseOptions(args.slice(2), new Set(['--mode'])));
  if (command === 'update') result = updateTask(args[1], parseOptions(args.slice(2), new Set(['--status', '--phase', '--role', '--role-status', '--message'])));
  if (command === 'submit-plan') result = submitPlan(args[1], parseOptions(args.slice(2), new Set(['--plan'])));
  if (command === 'approve') result = approvePlan(args[1], parseOptions(args.slice(2), new Set(['--by', '--message', '--message-id', '--session-id', '--plan-version', '--scope-reviewed', '--scope-note'])));
  process.stdout.write(JSON.stringify(result) + '\n');
}

module.exports = { main: main, validateTask: validateTask, readTask: readTask, initTask: initTask, updateTask: updateTask, submitPlan: submitPlan, approvePlan: approvePlan, approvalCurrent: approvalCurrent, approvalDiagnosis, diagnoseTask, classifyApproval, explicitApproval, planSnapshot: planSnapshot, configureRelay, readRelayGate, requireRelayGate, verifyRelayGate };
if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { process.stderr.write('opc-state: ' + error.message + '\n'); process.exitCode = 1; }
}

