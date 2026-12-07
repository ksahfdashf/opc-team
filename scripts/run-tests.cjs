'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const { pathToFileURL } = require('node:url');
const base = path.resolve(__dirname, '..');
const reporter = path.join(__dirname, 'test-event-reporter.cjs');
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function discover() {
  return ['core', 'plugin', 'portability'].flatMap(name => collect(path.join(base, 'tests', name)))
    .filter(file => /\.test\.(?:cjs|mjs)$/.test(file)).sort();
}
function collect(directory) {
  if (!fs.existsSync(directory)) return [];
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Source paths may not be symbolic links: ' + file);
    if (entry.isDirectory()) files.push(...collect(file));
    else if (entry.isFile()) files.push(file);
  }
  return files;
}
function trackedFiles(tests, packageRoot = base) {
  const dirs = ['plugins/opc-team', 'scripts', 'tests/core', 'tests/plugin', 'tests/portability', '.agents/plugins', '.github', 'docs', 'schemas/agent-plugins'];
  const files = dirs.flatMap(directory => collect(path.join(packageRoot, directory)));
  const roots = ['VERSION', 'package.json', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'CONTRIBUTING.md', 'SECURITY.md', 'SUPPORT.md', 'CODE_OF_CONDUCT.md', 'schemas/validator/package.json', 'schemas/validator/package-lock.json'].map(name => path.join(packageRoot, name)).filter(file => fs.existsSync(file));
  return [...new Set([...files, ...tests, ...roots])].sort();
}
function snapshot(files) { return Object.fromEntries(files.map(file => [file, sha256(file)])); }
function safeDestination(input) {
  let target = path.resolve(input);
  if (process.platform === 'darwin') for (const prefix of ['/tmp', '/var', '/etc']) {
    if (target === prefix || target.startsWith(prefix + '/')) { const expected = '/private' + prefix; if (fs.realpathSync(prefix) === expected) target = expected + target.slice(prefix.length); break; }
  }
  for (let current = target; ;) {
    let info = null; try { info = fs.lstatSync(current); } catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
    if (info && info.isSymbolicLink()) throw new Error('Report destination may not traverse symbolic links/junctions');
    const parent = path.dirname(current); if (parent === current) break; current = parent;
  }
  return target;
}
function destinations(options, inputs) {
  const result = {};
  for (const key of ['output', 'log']) {
    if (!options[key]) continue;
    const target = safeDestination(options[key]);
    const relative = path.relative(base, target);
    const within = !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
    if (within && !relative.startsWith('test-results' + path.sep)) throw new Error(key + ' must use test-results/ or a path outside the workspace');
    if (inputs.some(file => path.resolve(file).toLowerCase() === target.toLowerCase()))
      throw new Error(key + ' may not replace a source or test file');
    if (fs.existsSync(target)) throw new Error(key + ' already exists; use a new path to preserve previous evidence');
    if (Object.values(result).includes(target)) throw new Error('Output and log paths must differ');
    result[key] = target;
  }
  return result;
}
function persist(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value, { encoding: 'utf8', flag: 'wx' });
}
function runSuite(options = {}) {
  const at = new Date().toISOString();
  const report = { schemaVersion: 1, version: fs.readFileSync(path.join(base, 'VERSION'), 'utf8').trim(),
    scope: 'Actual local Node test execution; not production or business acceptance',
    at, finishedAt: null, executed: false, success: false, command: null, exitCode: null, signal: null, error: null,
    tests: 0, passed: 0, failed: 0, skipped: 0, cancelled: 0, todo: 0,
    sourceStable: false, sourceHashesBefore: {}, sourceHashes: {}, failures: [] };
  let raw = '', stderr = '', targets = {};
  try {
    const tests = [...new Set((options.files || discover()).map(file => path.resolve(file)))];
    if (!tests.length) throw new Error('No test files were selected');
    for (const file of tests) if (!fs.statSync(file).isFile()) throw new Error('Not a test file: ' + file);
    const inputs = trackedFiles(tests);
    targets = destinations(options, inputs);
    const timeoutMs = options.timeoutMs === undefined ? 300000 : options.timeoutMs;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 1800000)
      throw new Error('timeoutMs must be an integer in 1..1800000');
    report.sourceHashesBefore = snapshot(inputs);
    const argv = ['--test', '--test-reporter=' + pathToFileURL(reporter).href, ...tests];
    report.command = [process.execPath, ...argv];
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    const result = cp.spawnSync(process.execPath, argv, { cwd: base, encoding: 'utf8', env,
      timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, windowsHide: true, shell: false });
    report.executed = Number.isInteger(result.pid) && result.pid > 0;
    report.exitCode = result.status; report.signal = result.signal || null;
    report.error = result.error ? result.error.message : null;
    raw = String(result.stdout || ''); stderr = String(result.stderr || '');
    const events = [];
    for (const line of raw.split(/\r?\n/).filter(line => line.trim())) {
      try { events.push(JSON.parse(line)); }
      catch (_) { throw new Error('Invalid machine-readable test event: ' + line.slice(0, 160)); }
    }
    const summaries = events.filter(event => event.type === 'test:summary' && event.data && !event.data.file);
    const summary = summaries.at(-1);
    if (!summary || !summary.data.counts) throw new Error('No final test:summary event; execution did not finish reliably');
    for (const key of ['tests', 'passed', 'failed', 'skipped', 'cancelled', 'todo']) {
      const value = summary.data.counts[key];
      if (!Number.isInteger(value) || value < 0) throw new Error('Invalid test summary count: ' + key);
      report[key] = value;
    }
    report.failures = events.filter(event => event.type === 'test:fail').map(event => ({
      name: event.data.name, file: event.data.file, line: event.data.line, error: event.data.details && event.data.details.error
    }));
    report.sourceHashes = snapshot(trackedFiles(tests));
    report.sourceStable = JSON.stringify(report.sourceHashesBefore) === JSON.stringify(report.sourceHashes);
    report.success = report.executed && result.status === 0 && !report.error && !report.signal &&
      report.tests > 0 && report.passed > 0 && report.failed === 0 && report.cancelled === 0 && report.sourceStable && summary.data.success !== false;
    if (!report.sourceStable) report.error = 'Tracked source changed during test execution';
  } catch (error) { report.error = report.error ? report.error + '; ' + error.message : error.message; report.success = false; }
  report.finishedAt = new Date().toISOString();
  if (stderr) report.stderr = stderr.slice(-12000);
  report.counts = { total: report.tests, passed: report.passed, failed: report.failed,
    skipped: report.skipped, cancelled: report.cancelled, todo: report.todo };
  try {
    if (targets.log) { persist(targets.log, raw + (stderr ? '\nSTDERR:\n' + stderr : '')); report.log = targets.log; }
    if (targets.output) persist(targets.output, JSON.stringify(report, null, 2) + '\n');
  } catch (error) { report.error = error.message; report.success = false; }
  return report;
}
function parse(args) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!['--output', '--log', '--file', '--timeout-ms'].includes(key)) throw new Error('Unknown option: ' + key);
    if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error('Missing value for ' + key);
    const value = args[++i];
    if (key === '--file') (options.files ||= []).push(value);
    else {
      const name = key === '--timeout-ms' ? 'timeoutMs' : key.slice(2);
      if (Object.hasOwn(options, name)) throw new Error('Duplicate option: ' + key);
      options[name] = name === 'timeoutMs' ? Number(value) : value;
    }
  }
  return options;
}
function main(args) {
  if (args.includes('--help')) {
    console.log('node scripts/run-tests.cjs [--output NEW.json] [--log NEW.log] [--file TEST ...] [--timeout-ms MS]'); return;
  }
  let report;
  try { report = runSuite(parse(args)); }
  catch (error) { report = { executed: false, success: false, error: error.message, exitCode: null }; }
  console.log(JSON.stringify(report));
  if (!report.success) process.exitCode = 1;
  return report;
}
module.exports = { discover, trackedFiles, runSuite, parse, main };
if (require.main === module) main(process.argv.slice(2));
