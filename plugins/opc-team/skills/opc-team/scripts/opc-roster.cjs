#!/usr/bin/env node
'use strict';
const platformPaths = require('./opc-paths.cjs');

// Task-local presentation records only: source agent ids are not authentication.
// This helper never starts agents or updates task, approval, or quality state.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const state = require('./opc-state.cjs');
const ROLE_TITLES = { director: '总负责人', product: '产品负责人', architect: '架构师', engineer: '工程师', qa: '质量负责人', delivery: '交付负责人' };
const SURNAMES = Array.from('林沈顾陆江苏许程叶方周秦唐宋季温夏陈白乔安宁');
const GIVEN_FIRST = Array.from('清知言书景云星月明初予亦若思向南北远听怀时子安沐以承望松竹溪');
const GIVEN_LAST = Array.from('舟川宁禾岚棠羽澄然青墨辰遥夏秋白风山海桥林雨泉石庭霖竹音阳溪');
const AVATARS = Object.freeze(Array.from({ length: 5 }, (_, i) => 'assets/avatars/avatar-' + String(i + 1).padStart(2, '0') + '.png'));
const MAX_BYTES = 2 * 1024 * 1024;
const assert = (value, message) => { if (!value) throw new Error(message); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const iso = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value));
const same = (a, b) => platformPaths.same(a, b);
function exactKeys(value, keys, label) {
  assert(plain(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)), 'Invalid ' + label + ' fields');
}
function infoIfExists(file) {
  try { return fs.lstatSync(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function regularFile(file, label) {
  const info = infoIfExists(file);
  if (info) assert(!info.isSymbolicLink() && info.isFile() && same(fs.realpathSync(file), file), label + ' must be a real file, not a symbolic link');
  return info;
}
function context(taskDir) {
  assert(typeof taskDir === 'string' && taskDir.trim(), 'A task directory is required');
  assert(!taskDir.split(/[\\/]/).includes('..'), 'Task directory traversal is not allowed');
  const directory = platformPaths.resolve(taskDir), info = fs.lstatSync(directory);
  assert(!info.isSymbolicLink() && info.isDirectory(), 'Task directory must be a real directory');
  assert(regularFile(path.join(directory, 'task.json'), 'task.json'), 'task.json is missing');
  const current = state.readTask(directory);
  for (const parent of [path.dirname(directory), path.dirname(path.dirname(directory))]) {
    const stat = fs.lstatSync(parent);
    assert(!stat.isSymbolicLink() && stat.isDirectory() && same(fs.realpathSync(parent), parent), 'Task parents may not be symbolic links');
  }
  regularFile(path.join(directory, 'roster.json'), 'roster.json');
  regularFile(path.join(directory, '.opc-roster.lock'), '.opc-roster.lock');
  return current;
}
function validName(name) {
  const parts = Array.from(typeof name === 'string' ? name : '');
  return parts.length === 3 && SURNAMES.includes(parts[0]) && GIVEN_FIRST.includes(parts[1]) && GIVEN_LAST.includes(parts[2]);
}
function agentId(value) {
  assert(typeof value === 'string' && value.trim().length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value), 'A nonempty actual agent id is required');
  return value.trim();
}
function validateRoster(roster, taskId) {
  exactKeys(roster, ['schemaVersion', 'taskId', 'createdAt', 'updatedAt', 'members'], 'roster');
  assert(roster.schemaVersion === 1 && roster.taskId === taskId, 'Invalid roster schemaVersion or taskId');
  assert(iso(roster.createdAt) && iso(roster.updatedAt), 'Invalid roster timestamps');
  assert(Array.isArray(roster.members), 'Roster members must be an array');
  const names = new Set(), ids = new Set(), avatars = new Set();
  roster.members.forEach((member, index) => {
    exactKeys(member, ['id', 'actualAgentId', 'roles', 'displayName', 'avatar', 'createdAt'], 'member');
    assert(member.id === 'MEMBER-' + String(index + 1).padStart(3, '0'), 'Invalid member id sequence');
    assert(agentId(member.actualAgentId) === member.actualAgentId && !ids.has(member.actualAgentId), 'Invalid or duplicate actual agent id');
    assert(Array.isArray(member.roles) && member.roles.length > 0 && member.roles.every(role => Object.hasOwn(ROLE_TITLES, role)) && new Set(member.roles).size === member.roles.length, 'Invalid member roles');
    assert(validName(member.displayName) && !names.has(member.displayName), 'Invalid or duplicate virtual display name');
    assert(AVATARS.includes(member.avatar), 'Avatar must come from the controlled asset pool');
    assert(index >= AVATARS.length || !avatars.has(member.avatar), 'Avatars must be unique until the pool is exhausted');
    assert(iso(member.createdAt), 'Invalid member timestamp');
    names.add(member.displayName); ids.add(member.actualAgentId); avatars.add(member.avatar);
  });
  return roster;
}
function readRoster(current) {
  const file = path.join(current.directory, 'roster.json');
  const info = regularFile(file, 'roster.json');
  if (!info) return { file, raw: null, roster: null };
  assert(info.size <= MAX_BYTES, 'roster.json exceeds 2 MiB');
  const raw = fs.readFileSync(file, 'utf8');
  let roster;
  try { roster = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (error) { throw new Error('Invalid roster.json JSON: ' + error.message); }
  return { file, raw, roster: validateRoster(roster, current.task.id) };
}
function newName(members) {
  const used = new Set(members.map(member => member.displayName));
  const size = SURNAMES.length * GIVEN_FIRST.length * GIVEN_LAST.length, start = crypto.randomInt(size);
  for (let offset = 0; offset < size; offset++) {
    const index = (start + offset) % size;
    const name = SURNAMES[Math.floor(index / (GIVEN_FIRST.length * GIVEN_LAST.length))] + GIVEN_FIRST[Math.floor(index / GIVEN_LAST.length) % GIVEN_FIRST.length] + GIVEN_LAST[index % GIVEN_LAST.length];
    if (!used.has(name)) return name;
  }
  throw new Error('Virtual name pool exhausted');
}
function presentation(roster) {
  // Keep the stored v1 member schema intact; portraits are no longer displayed or read.
  return { ...roster, members: roster.members.map(member => ({ ...member, roles: [...member.roles], title: member.displayName + '（' + member.roles.map(role => ROLE_TITLES[role]).join('、') + '）', avatarAvailable: false, avatarAbsolute: null, avatarUnavailableReason: 'Avatar display disabled by user' })) };
}
function assign(taskDir, options = {}) {
  assert(plain(options) && Object.keys(options).every(key => ['--role', '--agent'].includes(key)), 'Unknown assign option');
  const role = options['--role'];
  assert(Object.hasOwn(ROLE_TITLES, role), 'Invalid role');
  const actualAgentId = agentId(options['--agent']);
  const first = context(taskDir), initial = readRoster(first);
  if (initial.roster && initial.roster.members.some(member => member.actualAgentId === actualAgentId && member.roles.includes(role))) return { action: 'unchanged', ...presentation(initial.roster) };
  let release, temporary;
  try {
    release = require('./opc-lock.cjs').acquire(first.directory, '.opc-roster.lock', { purpose: 'roster update' });
    const current = context(first.directory), saved = readRoster(current), now = new Date().toISOString();
    const roster = saved.roster || { schemaVersion: 1, taskId: current.task.id, createdAt: now, updatedAt: now, members: [] };
    const existing = roster.members.find(member => member.actualAgentId === actualAgentId);
    if (existing && existing.roles.includes(role)) return { action: 'unchanged', ...presentation(roster) };
    if (existing) existing.roles.push(role);
    else {
      const unused = AVATARS.filter(avatar => !roster.members.some(member => member.avatar === avatar));
      const pool = unused.length ? unused : AVATARS;
      roster.members.push({ id: 'MEMBER-' + String(roster.members.length + 1).padStart(3, '0'), actualAgentId, roles: [role], displayName: newName(roster.members), avatar: pool[crypto.randomInt(pool.length)], createdAt: now });
    }
    roster.updatedAt = now;
    validateRoster(roster, current.task.id);
    const presented = presentation(roster), encoded = JSON.stringify(roster, null, 2) + '\n';
    assert(Buffer.byteLength(encoded) <= MAX_BYTES, 'roster.json exceeds 2 MiB');
    temporary = path.join(current.directory, '.roster-' + process.pid + '-' + crypto.randomBytes(6).toString('hex') + '.tmp');
    fs.writeFileSync(temporary, encoded, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    context(current.directory);
    const latest = readRoster(current);
    assert(latest.raw === saved.raw, 'roster.json changed outside the roster helper; retry after reconciling');
    fs.renameSync(temporary, saved.file); temporary = undefined;
    return { action: existing ? 'role-added' : 'assigned', ...presented };
  } finally {
    if (temporary) { try { fs.unlinkSync(temporary); } catch (_) {} }
    if (release) release();
  }
}
const md = text => String(text).replace(/[\\\u0060*_{}\[\]()#+.!<>|]/g, '\\$&');
function show(taskDir, options = {}) {
  assert(plain(options) && Object.keys(options).every(key => key === '--format'), 'Unknown show option');
  const format = options['--format'] || 'json';
  assert(['json', 'markdown'].includes(format), 'Invalid format; expected json or markdown');
  const current = context(taskDir), saved = readRoster(current);
  const result = presentation(saved.roster || { schemaVersion: 1, taskId: current.task.id, createdAt: null, updatedAt: null, members: [] });
  if (format === 'json') return result;
  const lines = ['# 虚拟团队名册', '', '> 虚拟姓名仅供展示；实际代理 ID 是来源记录，不是身份认证或工作状态。', ''];
  if (!result.members.length) lines.push('尚未分配虚拟身份。');
  for (const member of result.members) {
    lines.push('## ' + md(member.title), '');
    lines.push('- 记录：' + member.id, '- 实际代理：' + md(member.actualAgentId), '');
  }
  return lines.join('\n') + '\n';
}
function parse(args, allowed) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    assert(allowed.includes(key) && !Object.hasOwn(options, key), 'Unknown or duplicate option ' + key);
    assert(typeof args[i + 1] === 'string' && !args[i + 1].startsWith('--'), 'Missing value for ' + key);
    options[key] = args[i + 1];
  }
  return options;
}
function main(args) {
  const command = args[0];
  if (!command || ['--help', '-h'].includes(command)) {
    process.stdout.write('opc-roster.cjs: task-local virtual presentation identities only\n  assign <taskDir> --role director|product|architect|engineer|qa|delivery --agent <actual-agent-id>\n  show <taskDir> [--format json|markdown]\n'); return;
  }
  assert(['assign', 'show'].includes(command), 'Unknown command ' + command);
  assert(args[1] && !args[1].startsWith('--'), 'A task directory is required');
  const options = parse(args.slice(2), command === 'assign' ? ['--role', '--agent'] : ['--format']);
  const result = command === 'assign' ? assign(args[1], options) : show(args[1], options);
  process.stdout.write(typeof result === 'string' ? result : JSON.stringify(result) + '\n');
}
module.exports = { assign, show, validateRoster, main, AVATARS };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { process.stderr.write('opc-roster: ' + error.message + '\n'); process.exitCode = 1; }
}
