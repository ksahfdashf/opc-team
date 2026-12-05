#!/usr/bin/env node
'use strict';
// Read-only environment checks. No tasks, locks, global configuration, network
// calls or test commands are created by this helper.
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./opc-paths.cjs');
const MIN_NODE_MAJOR = 22;
const MODULES = ['opc-approval.cjs', 'opc-lock.cjs', 'opc-paths.cjs', 'opc-plan-review.cjs',
  'opc-quality-redaction.cjs', 'opc-quality.cjs', 'opc-roster.cjs', 'opc-speech.cjs',
  'opc-state.cjs', 'opc-visibility.cjs', 'opc-doctor.cjs', 'opc-relay.cjs',
  'opc-relay-control.cjs', 'opc-relay-runtime.cjs'];
function doctor(options = {}) {
  for (const key of Object.keys(options)) if (key !== 'project') throw Error('Unknown doctor option ' + key);
  const skillRoot = paths.resolve(__dirname, '..');
  const pluginRoot = paths.resolve(skillRoot, '../..');
  const required = [path.join(pluginRoot, 'plugin.json'), path.join(skillRoot, 'SKILL.md'),
    path.join(pluginRoot, 'skills/opc-setup/SKILL.md'),
    path.join(skillRoot, 'assets/speech/speech.html'), ...MODULES.map(file => path.join(__dirname, file))];
  const files = required.map(file => {
    try {
      const stat = fs.lstatSync(file);
      return { path: path.relative(pluginRoot, file).split(path.sep).join('/'),
        present: stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 };
    } catch (error) { return { path: path.relative(pluginRoot, file).split(path.sep).join('/'), present: false, error: error.code || error.message }; }
  });
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8').trimStart()); }
  catch (error) { manifest = { error: error.code || error.message }; }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) manifest = { error: 'Plugin manifest must be an object' };
  if (!manifest.error && (typeof manifest.name !== 'string' || !manifest.name.trim() ||
      typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?(?:\+[A-Za-z0-9.-]+)?$/.test(manifest.version)))
    manifest = { ...manifest, error: 'Plugin manifest needs a non-empty name and semantic version' };
  const node = { version: process.versions.node, minimumMajor: MIN_NODE_MAJOR, supported: Number(process.versions.node.split('.')[0]) >= MIN_NODE_MAJOR };
  let project = null;
  if (options.project !== undefined) {
    if (typeof options.project !== 'string' || !options.project.trim()) throw Error('A non-empty project path is required');
    const input = paths.resolve(options.project);
    try {
      const realPath = fs.realpathSync(input);
      const stat = fs.statSync(input);
      if (!stat.isDirectory()) throw Error('Project path is not a directory');
      let writable = true;
      try { fs.accessSync(realPath, fs.constants.W_OK); } catch (_) { writable = false; }
      project = { path: input, realPath, exists: true, writableAccessCheck: writable, writeProbePerformed: false };
    } catch (error) { project = { path: input, exists: false, error: error.code || error.message, writeProbePerformed: false }; }
  }
  const runtimeReady = node.supported && files.every(file => file.present) && !manifest.error &&
    (project === null || (project.exists && project.writableAccessCheck));
  return { action: 'doctor', readOnly: true, runtimeReady, plugin: { name: manifest.name || null, version: manifest.version || null, root: pluginRoot, manifestError: manifest.error || null },
    node, platform: { current: process.platform, architecture: process.arch, intendedTargets: ['win32', 'darwin'] }, files, project,
    dependencies: { rtkRequired: false, powerShellRequiredOnMac: false, networkRequiredForTheseChecks: false },
    host: { pluginLoaded: null, multiAgentAvailable: null, verification: 'Confirm plugin loading and independent-agent tools in the active Codex session; filesystem checks cannot establish them.' },
    limitations: ['Access checks do not perform a write probe.', 'A passing doctor is not a business test, identity check or proof of client integration.'] };
}
function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    if (argv.length !== 1) throw Error('--help does not accept other arguments');
    console.log('opc-doctor.cjs [--json] [--project EXISTING_PROJECT]\nStrictly read-only environment and required-file checks.'); return;
  }
  const options = {};
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json' && !json) { json = true; continue; }
    if (argv[i] === '--project' && options.project === undefined && argv[i + 1] && !argv[i + 1].startsWith('--')) { options.project = argv[++i]; continue; }
    throw Error('Unknown, duplicate or incomplete doctor option: ' + argv[i]);
  }
  const report = doctor(options);
  console.log(JSON.stringify(report, null, 2));
  if (!report.runtimeReady) process.exitCode = 1;
  return report;
}
module.exports = { doctor, main, MIN_NODE_MAJOR };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { process.stderr.write('opc-doctor: ' + error.message + '\n'); process.exitCode = 1; } }
