#!/usr/bin/env node
'use strict';
const platformPaths = require('./opc-paths.cjs');

// Proposal evidence only: no commands, agents, approval grants, or services.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROLES = ['product', 'architect', 'engineer', 'qa'];
const OWNERS = [...ROLES, 'director']; // director supports migrated delivery-gap returns.
const HASH = /^[a-f0-9]{64}$/;
const PROFILES = ['light', 'standard', 'strict'];
const hash = x => crypto.createHash('sha256').update(x).digest('hex');
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const nonempty = x => typeof x === 'string' && x.trim().length > 0;
const iso = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(x) && Number.isFinite(Date.parse(x));
function fail(code, message, extra) { const e = new Error(message); e.code = code; Object.assign(e, extra); throw e; }
function need(ok, code, message) { if (!ok) fail(code, message); }
function same(a, b) { return platformPaths.same(a, b); }
function directory(input) {
  need(nonempty(input), 'TASK_INVALID', 'Task directory is required');
  const d = platformPaths.resolve(input);
  need(fs.statSync(d).isDirectory() && !fs.lstatSync(d).isSymbolicLink() && same(fs.realpathSync(d), d), 'PATH_UNSAFE', 'Task directory must be real and may not traverse links');
  return d;
}
function safe(d, input, exists = true) {
  need(nonempty(input) && !path.isAbsolute(input) && !path.win32.isAbsolute(input), 'PATH_UNSAFE', 'Evidence paths must be task-relative');
  need(!input.split(/[\\/]/).some(x => x === '..' || x === '' || x === '.'), 'PATH_UNSAFE', 'Evidence paths may not contain traversal or empty segments');
  need(!/[:\x00]/.test(input), 'PATH_UNSAFE', 'Evidence path contains an unsafe component');
  const p = platformPaths.resolve(d, input); const rel = path.relative(d, p);
  need(rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep), 'PATH_UNSAFE', 'Evidence path escapes task directory');
  let at = d;
  for (const [i, part] of rel.split(path.sep).entries()) {
    at = path.join(at, part);
    let st;
    try { st = fs.lstatSync(at); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (!st) {
      need(!fs.lstatSync(path.dirname(at)).isSymbolicLink(), 'PATH_UNSAFE', 'Evidence parent is a link');
      need(!exists && i === rel.split(path.sep).length - 1, 'SOURCE_MISSING', 'Evidence source is missing: ' + input);
      continue;
    }
    need(!st.isSymbolicLink() && same(fs.realpathSync(at), at), 'PATH_UNSAFE', 'Evidence may not traverse symbolic links or junctions');
    need(i === rel.split(path.sep).length - 1 || st.isDirectory(), 'PATH_UNSAFE', 'Evidence parent is not a directory');
  }
  return p;
}
function source(d, file, optional = false) {
  const p = safe(d, file, !optional);
  if (!fs.existsSync(p)) return null;
  const st = fs.statSync(p);
  need(st.isFile(), 'SOURCE_INVALID', 'Evidence is not a regular file: ' + file);
  const bytes = fs.readFileSync(p);
  need(bytes.length && bytes.toString('utf8').replace(/^\uFEFF/, '').trim(), 'SOURCE_EMPTY', 'Evidence source is empty: ' + file);
  return { file: path.relative(d, p).split(path.sep).join('/'), hash: hash(bytes), bytes };
}
function jsonSource(d, file) {
  const s = source(d, file); let value;
  try { value = JSON.parse(s.bytes.toString('utf8').replace(/^\uFEFF/, '')); } catch (_) { fail('JSON_INVALID', 'Malformed JSON: ' + file); }
  return { ...s, value };
}
function task(d) { return require('./opc-state.cjs').readTask(d).task; } // Lazy: state calls check.
function inputs(d, plan) {
  need(/\.md$/i.test(plan || ''), 'PLAN_INVALID', 'Candidate plan must be a Markdown file');
  const p = source(d, plan);
  const qp = safe(d, 'quality.json', false);
  let requirements = [], profile = 'standard';
  if (fs.existsSync(qp)) {
    const q = jsonSource(d, 'quality.json').value;
    need(plain(q) && q.schemaVersion === 1 && PROFILES.includes(q.profile) && Array.isArray(q.requirements), 'REQUIREMENTS_INVALID', 'Invalid quality requirements/profile');
    profile = q.profile; const ids = new Set();
    requirements = q.requirements.map(r => {
      need(plain(r) && /^AC-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(r.id || '') && nonempty(r.summary) && r.owner === 'product' && !ids.has(r.id), 'REQUIREMENTS_INVALID', 'Invalid or duplicate semantic requirement');
      ids.add(r.id); return { id: r.id, summary: r.summary, owner: r.owner };
    }).sort((a, b) => a.id.localeCompare(b.id));
  }
  const document = source(d, 'requirements.md', true);
  const result = { planFile: p.file, planHash: p.hash, requirementsHash: hash(JSON.stringify(requirements)), requirementsFileHash: document ? document.hash : null };
  result.hash = hash(JSON.stringify(result));
  return { candidate: result, profile };
}
function identity(value, field) {
  need(nonempty(value) && value === value.trim() && !/\s/.test(value) && value.length <= 256 && !['director', ...ROLES, 'reviewer', 'author', 'fake', 'unknown', 'placeholder'].includes(value.toLowerCase()), 'IDENTITY_INVALID', field + ' must contain an actual runtime identity, not a role label');
}
function basis(x) { need(Array.isArray(x) && x.length > 0 && x.every(nonempty), 'BASIS_REQUIRED', 'Review basis must be a nonempty array of concrete strings'); }
function candidateValid(c) {
  need(plain(c) && nonempty(c.planFile) && HASH.test(c.planHash || '') && HASH.test(c.requirementsHash || '') && (c.requirementsFileHash === null || HASH.test(c.requirementsFileHash || '')) && HASH.test(c.hash || ''), 'LEDGER_INVALID', 'Invalid review candidate snapshot');
  const data = { planFile: c.planFile, planHash: c.planHash, requirementsHash: c.requirementsHash, requirementsFileHash: c.requirementsFileHash };
  need(hash(JSON.stringify(data)) === c.hash, 'LEDGER_INVALID', 'Candidate snapshot hash does not match inputs');
}
function reportValid(x) { need(plain(x) && nonempty(x.file) && HASH.test(x.hash || ''), 'LEDGER_INVALID', 'Invalid report snapshot'); }
function reviewValid(r) {
  need(plain(r) && /^REVIEW-[0-9]{3,}$/.test(r.id || '') && ROLES.includes(r.role) && ['pass', 'revise', 'block'].includes(r.verdict), 'REVIEW_INVALID', 'Invalid review id, role, or verdict');
  identity(r.agentId, 'agentId'); identity(r.contextId, 'contextId');
  need(nonempty(r.summary), 'REVIEW_INVALID', 'Review summary is required'); basis(r.basis);
  need(Array.isArray(r.findings), 'REVIEW_INVALID', 'Review findings must be an array');
  need(r.verdict === 'pass' || r.findings.length > 0, 'REVIEW_INVALID', 'A nonpassing review requires actionable findings');
  for (const f of r.findings) {
    need(plain(f) && /^ISSUE-[0-9]{3,}$/.test(f.id || '') && ['blocking', 'major', 'minor'].includes(f.severity) && OWNERS.includes(f.owner) && nonempty(f.ref) && nonempty(f.evidence) && nonempty(f.requestedChange), 'FINDING_INVALID', 'Invalid finding: stable id, severity, concrete ref, evidence, change, and owner are required');
    need(f.sourceReturnId === undefined || /^RETURN-[0-9]{3,}$/.test(f.sourceReturnId), 'FINDING_INVALID', 'Invalid sourceReturnId');
    need(r.verdict !== 'pass' || f.severity === 'minor', 'REVIEW_INVALID', 'Passing reviews may contain only minor findings');
  }
}
function recheckValid(r) {
  need(plain(r) && /^RECHECK-[0-9]{3,}$/.test(r.id || '') && /^ISSUE-[0-9]{3,}$/.test(r.issueId || '') && ['resolved', 'open'].includes(r.verdict), 'RECHECK_INVALID', 'Invalid recheck id, issueId, or verdict');
  identity(r.agentId, 'agentId'); identity(r.contextId, 'contextId'); basis(r.basis);
  need(nonempty(r.summary), 'RECHECK_INVALID', 'Recheck summary is required');
  if (r.verdict === 'resolved') need(nonempty(r.rationale), 'RECHECK_INVALID', 'Resolved recheck requires a concrete resolution rationale');
  need(r.disposition === undefined || r.disposition === 'accept-minor', 'RECHECK_INVALID', 'Invalid finding disposition');
}
function validate(q) {
  need(plain(q) && q.schemaVersion === 1 && PROFILES.includes(q.profile) && ['open', 'blocked-review'].includes(q.status) && q.maxCorrectionRounds === 3, 'LEDGER_INVALID', 'Invalid proposal review schema, profile, status, or budget');
  need(plain(q.author), 'LEDGER_INVALID', 'Missing proposal author'); identity(q.author.agentId, 'author agentId');
  if (q.author.contextId !== null) identity(q.author.contextId, 'author contextId');
  need(nonempty(q.planFile) && Array.isArray(q.reviews) && Array.isArray(q.rechecks) && Array.isArray(q.rounds) && Array.isArray(q.history), 'LEDGER_INVALID', 'Invalid proposal review arrays');
  need(iso(q.createdAt) && iso(q.updatedAt), 'LEDGER_INVALID', 'Invalid proposal review timestamps');
  need(HASH.test(q.lastCandidateHash || '') && q.rounds.length <= 4, 'LEDGER_INVALID', 'Invalid correction rounds');
  need(q.rounds.every(r => plain(r) && HASH.test(r.candidateHash || '') && iso(r.at)), 'LEDGER_INVALID', 'Invalid correction round evidence');
  need(q.rounds.length <= 3 || q.status === 'blocked-review', 'LEDGER_INVALID', 'Correction budget exceeded without escalation');
  const reviews = new Set(), issues = new Set(), agents = new Map(), contexts = new Map(), reports = new Set();
  for (const r of q.reviews) {
    reviewValid(r); candidateValid(r.candidate); reportValid(r.report);
    need(iso(r.at) && r.candidate.planFile === q.planFile, 'LEDGER_INVALID', 'Review timestamp or candidate path is inconsistent');
    need(!reviews.has(r.id), 'LEDGER_INVALID', 'Duplicate immutable review id'); reviews.add(r.id);
    need(r.agentId !== q.author.agentId && r.contextId !== q.author.agentId && r.agentId !== q.author.contextId && r.contextId !== q.author.contextId, 'AUTHOR_REVIEW', 'Proposal author may not review their own proposal');
    need(!agents.has(r.agentId) || agents.get(r.agentId) === r.role, 'INDEPENDENCE_REQUIRED', 'An agent may not supply multiple role perspectives');
    need(!contexts.has(r.contextId) || contexts.get(r.contextId) === r.agentId, 'INDEPENDENCE_REQUIRED', 'Reviewers require distinct real contexts');
    agents.set(r.agentId, r.role); contexts.set(r.contextId, r.agentId);
    const reportKey = process.platform === 'win32' ? r.report.file.toLowerCase() : r.report.file;
    need(!reports.has(reportKey), 'SOURCE_REUSED', 'Review reports must be immutable and unique'); reports.add(reportKey);
    for (const f of r.findings) { need(!issues.has(f.id), 'FINDING_DUPLICATE', 'Finding ids are globally immutable and unique'); issues.add(f.id); }
  }
  const rechecks = new Set();
  for (const r of q.rechecks) {
    recheckValid(r); candidateValid(r.candidate); reportValid(r.report);
    need(iso(r.at) && r.candidate.planFile === q.planFile, 'LEDGER_INVALID', 'Recheck timestamp or candidate path is inconsistent');
    need(!rechecks.has(r.id), 'LEDGER_INVALID', 'Duplicate immutable recheck id'); rechecks.add(r.id);
    const reportKey = process.platform === 'win32' ? r.report.file.toLowerCase() : r.report.file;
    need(!reports.has(reportKey), 'SOURCE_REUSED', 'Recheck reports must be immutable and unique'); reports.add(reportKey);
    const origin = issue(q, r.issueId);
    need(origin && r.agentId === origin.review.agentId && r.contextId === origin.review.contextId, 'ORIGINAL_REVIEWER_REQUIRED', 'Only the original reviewer and original context may recheck a finding');
    if (r.disposition === 'accept-minor') need(origin.issue.severity === 'minor' && r.verdict === 'resolved', 'RECHECK_INVALID', 'Only original reviewers may accept a minor finding with written rationale');
    if (r.verdict === 'resolved' && r.disposition !== 'accept-minor') need(r.candidate.hash !== origin.review.candidate.hash, 'REVISION_REQUIRED', 'Resolution requires actual changes to candidate plan or semantic requirements');
  }
  const expected = q.reviews.map(x => 'review:' + x.id).concat(q.rechecks.map(x => 'recheck:' + x.id));
  need(q.history.every(x => plain(x) && ['review', 'recheck'].includes(x.kind) && nonempty(x.id) && iso(x.at)), 'LEDGER_INVALID', 'Invalid append-only review history');
  const actual = q.history.filter(x => x && ['review', 'recheck'].includes(x.kind)).map(x => x.kind + ':' + x.id);
  need(expected.length === actual.length && expected.every(x => actual.includes(x)), 'LEDGER_INVALID', 'Review history is incomplete or duplicated');
  return q;
}
function issue(q, id) { for (const review of q.reviews) { const finding = review.findings.find(x => x.id === id); if (finding) return { issue: finding, review }; } return null; }
function readLedger(d) { return validate(jsonSource(d, 'plan-review.json').value); }
function atomic(d, q) {
  safe(d, 'plan-review.json', false);
  const temp = '.plan-review-' + process.pid + '-' + crypto.randomBytes(6).toString('hex') + '.tmp'; const p = safe(d, temp, false);
  try { fs.writeFileSync(p, JSON.stringify(q, null, 2) + '\n', { flag: 'wx' }); fs.renameSync(p, safe(d, 'plan-review.json', false)); }
  finally { if (fs.existsSync(p)) fs.unlinkSync(p); }
}
function withLock(input, run) {
  const d = directory(input); task(d); safe(d, '.opc-plan-review.lock', false);
  const release = require('./opc-lock.cjs').acquire(d, '.opc-plan-review.lock', { purpose: 'proposal review update' });
  try { return run(d); } finally { release(); }
}
function init(input, o = {}) {
  return withLock(input, d => {
    need(!fs.existsSync(safe(d, 'plan-review.json', false)), 'ALREADY_INITIALIZED', 'plan-review.json already exists; review history and budgets may not be reset');
    identity(o['--author-agent'], 'author agentId');
    const context = o['--author-context'] || null; if (context !== null) identity(context, 'author contextId');
    const current = inputs(d, o['--plan'] || 'proposal.md'), now = new Date().toISOString();
    const q = { schemaVersion: 1, profile: current.profile, author: { agentId: o['--author-agent'], contextId: context }, planFile: current.candidate.planFile, status: 'open', maxCorrectionRounds: 3, lastCandidateHash: current.candidate.hash, rounds: [], reviews: [], rechecks: [], history: [], createdAt: now, updatedAt: now };
    atomic(d, q); return { action: 'created', taskDir: d, candidate: current.candidate, profile: q.profile };
  });
}
function freshReport(d, r) { const current = source(d, r.report.file); need(current.hash === r.report.hash, 'SOURCE_STALE', 'Immutable review report changed: ' + r.report.file); }
function assertSources(d, q) { for (const r of [...q.reviews, ...q.rechecks]) freshReport(d, r); }
function report(d, q, spec, specFile) {
  const s = source(d, spec.reportFile);
  need(![q.planFile, 'plan-review.json', 'quality.json', 'task.json', 'requirements.md', specFile].some(file => same(path.join(d, file), path.join(d, s.file))), 'SOURCE_INVALID', 'Report must be a separate immutable task-local evidence file');
  need(![...q.reviews, ...q.rechecks].some(r => same(path.join(d, r.report.file), path.join(d, s.file))), 'SOURCE_REUSED', 'A report source cannot be reused or overwritten');
  return { file: s.file, hash: s.hash };
}
function updateCandidate(d, q, candidate) {
  if (q.lastCandidateHash !== candidate.hash && q.reviews.some(r => r.findings.length)) {
    q.rounds.push({ candidateHash: candidate.hash, at: new Date().toISOString() });
    if (q.rounds.length > q.maxCorrectionRounds) { q.status = 'blocked-review'; q.updatedAt = new Date().toISOString(); atomic(d, q); fail('BUDGET_EXHAUSTED', 'Proposal correction rounds exhausted; escalation requires a new explicit decision, never a silent reset'); }
  }
  q.lastCandidateHash = candidate.hash;
}
function writeRecord(input, o, kind) {
  return withLock(input, d => {
    const q = readLedger(d); need(q.status !== 'blocked-review', 'ESCALATED', 'Proposal review is blocked-review; no further automatic corrections'); assertSources(d, q);
    const specSource = jsonSource(d, o['--spec']), s = specSource.value;
    if (kind === 'review') reviewValid(s); else recheckValid(s);
    const current = inputs(d, q.planFile); need(current.profile === q.profile, 'PROFILE_CHANGED', 'Review profile changed; existing independence requirements cannot be downgraded');
    const entry = { ...s, report: report(d, q, s, specSource.file), candidate: current.candidate, at: new Date().toISOString() }; delete entry.reportFile;
    if (kind === 'review') { need(!q.reviews.some(x => x.id === entry.id), 'ID_IMMUTABLE', 'Review id already exists'); q.reviews.push(entry); }
    else { need(!q.rechecks.some(x => x.id === entry.id), 'ID_IMMUTABLE', 'Recheck id already exists'); q.rechecks.push(entry); }
    q.history.push({ kind, id: entry.id, at: entry.at }); validate(q);
    // Count revisions only after a finding already existed, not parallel findings.
    const hadFinding = kind === 'review' ? q.reviews.slice(0, -1).some(r => r.findings.length) : q.reviews.some(r => r.findings.length);
    if (hadFinding) updateCandidate(d, q, current.candidate); else q.lastCandidateHash = current.candidate.hash;
    q.updatedAt = new Date().toISOString(); atomic(d, q);
    return { action: kind === 'review' ? 'review-recorded' : 'rechecked', taskDir: d, record: entry, correctionRounds: q.rounds.length, status: q.status };
  });
}
function recordReview(d, o) { return writeRecord(d, o, 'review'); }
function recheck(d, o) { return writeRecord(d, o, 'recheck'); }
function resolvedIn(d, q, id, candidate) {
  const found = issue(q, id); need(found, 'ISSUE_MISSING', 'Unknown proposal finding ' + id); freshReport(d, found.review);
  const r = q.rechecks.filter(x => x.issueId === id).at(-1);
  need(r && r.verdict === 'resolved', 'ISSUE_UNRESOLVED', id + ' has no original-reviewer resolved recheck');
  freshReport(d, r); need(r.candidate.hash === candidate.hash, 'RECHECK_STALE', id + ' resolution is stale for the current candidate');
  return { ...found, recheck: r, candidate };
}
function resolvedIssue(input, id) {
  const d = directory(input); task(d); const q = readLedger(d);
  need(q.status !== 'blocked-review', 'ESCALATED', 'Proposal review is blocked-review');
  assertSources(d, q); const current = inputs(d, q.planFile);
  need(current.profile === q.profile, 'PROFILE_CHANGED', 'Review profile changed after initialization');
  return resolvedIn(d, q, id, current.candidate);
}
function check(input, o = {}) {
  const errors = [], details = [], evidence = []; let d, q, candidate = null, profile = null, exempt = false;
  const add = (e, extra) => { errors.push(e.message); details.push({ code: e.code || 'EVIDENCE_INVALID', message: e.message, ...extra }); };
  try {
    d = directory(input); const t = task(d); exempt = t.mode === 'review';
    if (!exempt) {
      // Hash raw ledger as well as the parsed data so any history mutation invalidates approval.
      try { const raw = source(d, 'plan-review.json'); evidence.push({ file: raw.file, hash: raw.hash }); q = validate(JSON.parse(raw.bytes.toString('utf8').replace(/^\uFEFF/, ''))); } catch (e) { add(e); }
      const requested = o.plan || o['--plan'] || (q && q.planFile) || 'proposal.md';
      try { const c = inputs(d, requested); candidate = c.candidate; profile = c.profile; } catch (e) { add(e); }
      if (q) {
        if (candidate && q.planFile !== candidate.planFile) add({ code: 'PLAN_MISMATCH', message: 'Review ledger belongs to a different candidate plan' });
        if (profile && q.profile !== profile) add({ code: 'PROFILE_CHANGED', message: 'Review profile changed after initialization' });
        if (q.status === 'blocked-review' || q.rounds.length > 3) add({ code: 'ESCALATED', message: 'Proposal review is blocked-review or its correction budget is exhausted' });
        for (const r of [...q.reviews, ...q.rechecks]) {
          try { const s = source(d, r.report.file); evidence.push({ file: s.file, hash: s.hash }); freshReport(d, r); } catch (e) { evidence.push({ file: r.report.file, unavailable: true }); add(e, { recordId: r.id }); }
        }
        const latest = new Map(); for (const r of q.reviews) latest.set(r.agentId, r);
        for (const role of ROLES) {
          const reviews = [...latest.values()].filter(r => r.role === role); const required = q.profile === 'strict' ? 2 : 1;
          if (reviews.length < required) add({ code: 'PERSPECTIVE_MISSING', message: role + ' requires ' + required + ' independent proposal review(s)' }, { role });
          for (const r of reviews) {
            if (r.verdict !== 'pass') add({ code: 'REVIEW_NOT_PASSING', message: r.id + ' latest verdict is ' + r.verdict }, { role, recordId: r.id });
            if (candidate && r.candidate.hash !== candidate.hash) add({ code: 'REVIEW_STALE', message: r.id + ' must ratify the current candidate' }, { role, recordId: r.id });
          }
        }
        if (candidate) for (const r of q.reviews) for (const f of r.findings) { try { resolvedIn(d, q, f.id, candidate); } catch (e) { add(e, { issueId: f.id, severity: f.severity }); } }
      }
    }
  } catch (e) { add(e); }
  // The failure fingerprint is useful too; absence never looks like a passing ledger.
  const fingerprint = hash(JSON.stringify({ candidate, evidence, errors: details, exempt }));
  return { passed: errors.length === 0, errors, details, fingerprint, candidate, profile: q ? q.profile : profile, correctionRounds: q ? q.rounds.length : 0, exempt };
}
function options(argv, allowed) {
  const o = {}; for (let i = 0; i < argv.length; i += 2) { const key = argv[i]; need(allowed.includes(key) && !Object.hasOwn(o, key) && nonempty(argv[i + 1]) && !argv[i + 1].startsWith('--'), 'ARGUMENT_INVALID', 'Unknown, duplicate, or missing option: ' + key); o[key] = argv[i + 1]; } return o;
}
function main(argv) {
  const cmd = argv[0];
  if (!cmd || ['--help', '-h'].includes(cmd)) { process.stdout.write('opc-plan-review.cjs: init <taskDir> --plan <candidate.md> --author-agent <runtime-id> [--author-context <runtime-context>] | record-review <taskDir> --spec <review.json> | recheck <taskDir> --spec <recheck.json> | show <taskDir> | check <taskDir> [--plan <candidate.md>]\n'); return; }
  need(['init', 'record-review', 'recheck', 'show', 'check'].includes(cmd) && nonempty(argv[1]), 'ARGUMENT_INVALID', 'A supported command and task directory are required');
  let result;
  if (cmd === 'init') result = init(argv[1], options(argv.slice(2), ['--plan', '--author-agent', '--author-context']));
  if (cmd === 'record-review') result = recordReview(argv[1], options(argv.slice(2), ['--spec']));
  if (cmd === 'recheck') result = recheck(argv[1], options(argv.slice(2), ['--spec']));
  if (cmd === 'show') { need(argv.length === 2, 'ARGUMENT_INVALID', 'show accepts only task directory'); const d = directory(argv[1]); task(d); result = readLedger(d); }
  if (cmd === 'check') result = check(argv[1], options(argv.slice(2), ['--plan']));
  process.stdout.write(JSON.stringify(result) + '\n'); if (cmd === 'check' && !result.passed) process.exitCode = 1; return result;
}
module.exports = { check, main, init, readLedger, recordReview, recheck, resolvedIssue, withReviewLock: withLock };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (e) { process.stderr.write(JSON.stringify({ code: e.code || 'ERROR', message: e.message }) + '\n'); process.exitCode = 1; } }
