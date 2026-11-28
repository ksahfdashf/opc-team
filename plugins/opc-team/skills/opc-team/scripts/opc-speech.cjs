#!/usr/bin/env node
'use strict';
const platformPaths = require('./opc-paths.cjs');

// Public presentation only. This helper never changes a roster or task state,
// starts an agent, or alters Codex's native Markdown/activity-card rendering.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const roster = require('./opc-roster.cjs');
const MAX_TEXT_BYTES = 16 * 1024;
const MAX_FRAGMENT_BYTES = 1024 * 1024;
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const same = (a, b) => platformPaths.same(a, b);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

function infoIfExists(file) {
  try { return fs.lstatSync(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function regularFile(file, label, optional = false) {
  const info = infoIfExists(file);
  if (!info && optional) return null;
  assert(info && info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && same(fs.realpathSync(file), file), label + ' must be a real, unlinked regular file');
  return info;
}
function directory(taskDir) {
  assert(typeof taskDir === 'string' && taskDir.trim(), 'A task directory is required');
  assert(!taskDir.split(/[\\/]/).includes('..'), 'Task directory traversal is not allowed');
  const resolved = platformPaths.resolve(taskDir), info = fs.lstatSync(resolved);
  assert(info.isDirectory() && !info.isSymbolicLink() && same(fs.realpathSync(resolved), resolved), 'Task directory must be real, without symbolic links');
  return resolved;
}
function basename(value, extension, label) {
  assert(typeof value === 'string' && value.length <= 160 && value === path.basename(value) && value === path.win32.basename(value) && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) && !value.includes('..') && value.endsWith(extension), label + ' must be a task-local basename ending in ' + extension);
  assert(!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value), label + ' may not use a reserved filename');
  return value;
}
function readStable(file, label, limit) {
  const initial = regularFile(file, label);
  assert(initial.size <= limit, label + ' exceeds the size limit');
  let descriptor;
  try {
    descriptor = fs.openSync(file, 'r');
    const opened = fs.fstatSync(descriptor);
    assert(opened.isFile() && opened.nlink === 1 && opened.ino === initial.ino && opened.dev === initial.dev && opened.size <= limit, label + ' changed while opening');
    const bytes = fs.readFileSync(descriptor), latest = regularFile(file, label);
    assert(bytes.length <= limit && latest.ino === opened.ino && latest.dev === opened.dev && latest.size === opened.size && latest.mtimeMs === opened.mtimeMs && fs.fstatSync(descriptor).mtimeMs === opened.mtimeMs, label + ' changed while reading');
    return bytes;
  } finally { if (descriptor !== undefined) fs.closeSync(descriptor); }
}
function publicText(current, file) {
  const bytes = readStable(path.join(current, basename(file, '.txt', 'Public text file')), 'Public text file', MAX_TEXT_BYTES);
  const text = bytes.toString('utf8');
  assert(Buffer.from(text, 'utf8').equals(bytes), 'Public text file must use valid UTF-8');
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  assert(normalized.trim(), 'Public text file must contain public speech');
  assert(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized), 'Public text file contains unsupported control characters');
  return normalized;
}
function safeAsset(base, relative, label, limit) {
  assert(same(fs.realpathSync(base), base), label + ' directory may not contain links');
  let current = base;
  const parts = relative.split('/');
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    const info = fs.lstatSync(current);
    assert(!info.isSymbolicLink() && same(fs.realpathSync(current), current) && (i === parts.length - 1 ? info.isFile() : info.isDirectory()), label + ' may not contain symbolic links');
  }
  return readStable(current, label, limit);
}
function fragment(current, options) {
  const shown = roster.show(current, { '--format': 'json' });
  const member = shown.members.find(item => item.actualAgentId === options['--agent']);
  assert(member, 'Actual agent must already exist in roster.json');
  const text = publicText(current, options['--text-file']);
  const template = safeAsset(platformPaths.resolve(__dirname, '..'), 'assets/speech/speech.html', 'Speech template', 64 * 1024).toString('utf8');
  const event = options['--event'];
  const rootId = 'opc-speech-' + crypto.createHash('sha256').update(current + '\0' + member.actualAgentId + '\0' + event + '\0' + member.title + '\0' + text).update('text-only-v1').digest('hex').slice(0, 24);
  const replacements = {
    __OPC_ROOT_ID__: rootId,
    __OPC_TITLE__: escapeHtml(member.title),
    __OPC_EVENT__: escapeHtml(event),
    __OPC_PARAGRAPHS__: text.split(/\n[ \t]*\n+/).map(part => '<p>' + escapeHtml(part) + '</p>').join('\n    ')
  };
  for (const key of Object.keys(replacements)) assert(template.includes(key), 'Speech template is missing ' + key);
  assert(!/<(?:!doctype|html|head|body|script)\b/i.test(template), 'Speech template must be a script-free HTML fragment');
  const html = template.replace(/__OPC_[A-Z_]+__/g, token => { assert(Object.hasOwn(replacements, token), 'Unknown speech template token'); return replacements[token]; });
  assert(Buffer.byteLength(html, 'utf8') < MAX_FRAGMENT_BYTES, 'Speech fragment must be smaller than 1 MiB');
  return { html, rootId, avatarAvailable: false, memberId: member.id };
}
function outputStatus(file, encoded) {
  if (!regularFile(file, 'Speech output', true)) return false;
  assert(readStable(file, 'Speech output', MAX_FRAGMENT_BYTES).equals(encoded), 'Speech output already contains different content; append a new event file instead');
  return true;
}
function render(taskDir, options = {}) {
  const allowed = ['--agent', '--event', '--text-file', '--output'];
  assert(plain(options) && Object.keys(options).every(key => allowed.includes(key)), 'Unknown render option');
  assert(typeof options['--agent'] === 'string' && options['--agent'].trim() === options['--agent'] && options['--agent'].length > 0 && options['--agent'].length <= 512 && !/[\u0000-\u001f\u007f]/.test(options['--agent']), 'A nonempty actual agent id is required');
  assert(typeof options['--event'] === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(options['--event']), 'A simple public event id is required');
  const output = basename(options['--output'] === undefined ? 'speech-' + options['--event'] + '.html' : options['--output'], '.html', 'Speech output');
  const current = directory(taskDir), rendered = fragment(current, options), encoded = Buffer.from(rendered.html, 'utf8'), file = path.join(current, output);
  const result = action => ({ action, file, rootId: rendered.rootId, event: options['--event'], memberId: rendered.memberId, avatarAvailable: rendered.avatarAvailable, bytes: encoded.length });
  if (outputStatus(file, encoded)) return result('unchanged');
  const lock = path.join(current, '.opc-speech.lock');
  regularFile(lock, 'Speech lock', true);
  let release, temporary;
  try {
    release = require('./opc-lock.cjs').acquire(current, '.opc-speech.lock', { purpose: 'speech render' });
    directory(current);
    assert(fragment(current, options).html === rendered.html, 'Speech source changed before writing; retry with current public text');
    if (outputStatus(file, encoded)) return result('unchanged');
    temporary = path.join(current, '.speech-' + process.pid + '-' + crypto.randomBytes(8).toString('hex') + '.tmp');
    const tempDescriptor = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(tempDescriptor, encoded); fs.fsyncSync(tempDescriptor); } finally { fs.closeSync(tempDescriptor); }
    directory(current);
    // Publish the fully written inode atomically with no replacement. The
    // temporary name is then removed, leaving one ordinary task-local file.
    try { fs.linkSync(temporary, file); } catch (error) {
      if (error.code === 'EEXIST' && outputStatus(file, encoded)) return result('unchanged');
      throw error;
    }
    fs.unlinkSync(temporary); temporary = undefined;
    assert(outputStatus(file, encoded), 'Speech output verification failed');
    return result('rendered');
  } finally {
    if (temporary) { try { fs.unlinkSync(temporary); } catch (_) {} }
    if (release) release();
  }
}
function parse(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    assert(['--agent', '--event', '--text-file', '--output'].includes(args[i]) && !Object.hasOwn(options, args[i]), 'Unknown or duplicate option ' + args[i]);
    assert(typeof args[i + 1] === 'string' && !args[i + 1].startsWith('--'), 'Missing value for ' + args[i]);
    options[args[i]] = args[i + 1];
  }
  return options;
}
function main(args) {
  if (!args[0] || ['--help', '-h'].includes(args[0])) {
    process.stdout.write("opc-speech.cjs: render an existing member's public speech for a supported conversation preview\n  render <taskDir> --agent <actual-id> --event M04 --text-file <task-local-public.txt> [--output speech-M04.html]\nPublic text must already be suitable for the user. Native Markdown/activity cards and live commentary are unchanged.\n"); return;
  }
  assert(args[0] === 'render', 'Unknown command ' + args[0]);
  assert(args[1] && !args[1].startsWith('--'), 'A task directory is required');
  process.stdout.write(JSON.stringify(render(args[1], parse(args.slice(2)))) + '\n');
}
module.exports = { render, main, MAX_TEXT_BYTES, MAX_FRAGMENT_BYTES };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { process.stderr.write('opc-speech: ' + error.message + '\n'); process.exitCode = 1; }
}
