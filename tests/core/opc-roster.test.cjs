'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const TEST_TEMP = require('node:fs').realpathSync(require('node:os').tmpdir());
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const state = require(RUNTIME_SCRIPTS + '/opc-state.cjs');
const roster = require(RUNTIME_SCRIPTS + '/opc-roster.cjs');
const root = fs.mkdtempSync(path.join(TEST_TEMP, 'opc-roster-test-'));
const project = path.join(root, '中文 project');
fs.mkdirSync(project);
let counter = 0;
function create() {
  const id = 'roster-' + (++counter);
  state.initTask(project, { '--id': id, '--title': '隔离名册测试', '--goal': 'Test presentation identities only' });
  return path.join(project, '.opc', 'tasks', id);
}
function assign(dir, id = 'fixture-agent', role = 'engineer') { return roster.assign(dir, { '--role': role, '--agent': id }); }
function write(dir, file, value) { fs.writeFileSync(path.join(dir, file), typeof value === 'string' ? value : JSON.stringify(value, null, 2)); }
function saved(dir) { return JSON.parse(fs.readFileSync(path.join(dir, 'roster.json'), 'utf8')); }
function snapshot(dir) {
  return Object.fromEntries(fs.readdirSync(dir).sort().map(name => {
    const file = path.join(dir, name), info = fs.lstatSync(file);
    return [name, { bytes: info.isFile() ? fs.readFileSync(file).toString('base64') : null, mtime: info.mtimeMs, ctime: info.ctimeMs, link: info.isSymbolicLink() }];
  }));
}
function core(dir) { return ['task.json', 'quality.json'].map(file => ({ bytes: fs.readFileSync(path.join(dir, file), 'utf8'), mtime: fs.statSync(path.join(dir, file)).mtimeMs })); }
function cli(...args) { return cp.spawnSync(process.execPath, [path.join(RUNTIME_SCRIPTS, 'opc-roster.cjs'), ...args], { encoding: 'utf8' }); }
function link(source, target) { fs.symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir'); }
function fixture() {
  const base = fs.mkdtempSync(path.join(root, 'skill-fixture-')), scripts = path.join(base, 'scripts');
  fs.mkdirSync(scripts);
  for (const file of fs.readdirSync(RUNTIME_SCRIPTS).filter(name => name.endsWith('.cjs') && !name.includes('.test'))) fs.copyFileSync(path.join(RUNTIME_SCRIPTS, file), path.join(scripts, file));
  return { base, helper: require(path.join(scripts, 'opc-roster.cjs')) };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqYQAAAAASUVORK5CYII=', 'base64');
test.after(() => { assert.equal(path.dirname(root), TEST_TEMP); assert.ok(path.basename(root).startsWith('opc-roster-test-')); fs.rmSync(root, { recursive: true, force: true }); });

test('show with no ledger is strictly read only and has no invented identities', () => {
  const dir = create(), before = snapshot(dir), time = fs.statSync(dir).mtimeMs;
  assert.deepEqual(roster.show(dir).members, []);
  assert.equal(roster.show(dir).createdAt, null);
  assert.match(roster.show(dir, { '--format': 'markdown' }), /尚未分配/);
  assert.deepEqual(snapshot(dir), before);
  assert.equal(fs.statSync(dir).mtimeMs, time);
});
test('assign creates a minimal controlled record with derived presentation fields', () => {
  const dir = create(), result = assign(dir), raw = saved(dir), member = result.members[0];
  assert.equal(result.action, 'assigned');
  assert.equal(raw.schemaVersion, 1);
  assert.equal(raw.taskId, path.basename(dir));
  assert.deepEqual(Object.keys(raw), ['schemaVersion', 'taskId', 'createdAt', 'updatedAt', 'members']);
  assert.deepEqual(Object.keys(raw.members[0]), ['id', 'actualAgentId', 'roles', 'displayName', 'avatar', 'createdAt']);
  assert.equal(member.id, 'MEMBER-001');
  assert.match(member.displayName, /^[\u4e00-\u9fff]{3}$/u);
  assert.ok(roster.AVATARS.includes(member.avatar));
  assert.equal(member.avatarAbsolute, member.avatarAvailable ? path.resolve(RUNTIME_SCRIPTS, '..', member.avatar) : null);
  assert.equal(member.title, member.displayName + '（工程师）');
  assert.equal(Object.hasOwn(raw.members[0], 'avatarAbsolute'), false);
  assert.equal(Object.hasOwn(raw.members[0], 'status'), false);
});
test('retry and existing show preserve exact bytes, file times, and directory time', () => {
  const dir = create(); assign(dir);
  const before = snapshot(dir), time = fs.statSync(dir).mtimeMs;
  assert.equal(assign(dir).action, 'unchanged');
  roster.show(dir); roster.show(dir, { '--format': 'markdown' });
  assert.deepEqual(snapshot(dir), before);
  assert.equal(fs.statSync(dir).mtimeMs, time);
});
test('one actual agent may hold several roles but retains only one persona', () => {
  const dir = create(), first = assign(dir, 'actual-main', 'director').members[0];
  const changed = assign(dir, 'actual-main', 'engineer');
  assert.equal(changed.action, 'role-added');
  assert.equal(changed.members.length, 1);
  assert.deepEqual(changed.members[0], { ...first, roles: ['director', 'engineer'], title: first.displayName + '（总负责人、工程师）' });
  const before = snapshot(dir); assert.equal(assign(dir, 'actual-main', 'engineer').action, 'unchanged'); assert.deepEqual(snapshot(dir), before);
});
test('new actual ids get new people, with unique names and avatars until exhaustion', () => {
  const dir = create(), first = assign(dir, 'source-0').members[0];
  for (let index = 1; index < 30; index++) assign(dir, 'source-' + index, index % 2 ? 'qa' : 'delivery');
  const members = roster.show(dir).members;
  assert.equal(members.length, 30);
  assert.deepEqual(members[0], first);
  assert.equal(new Set(members.map(member => member.displayName)).size, 30);
  assert.equal(new Set(members.slice(0, roster.AVATARS.length).map(member => member.avatar)).size, roster.AVATARS.length);
  assert.ok(members.every(member => roster.AVATARS.includes(member.avatar)));
  assert.equal(members.at(-1).id, 'MEMBER-030');
});
test('new task assignments are randomized across many tasks without pairwise assumptions', () => {
  const personas = new Set();
  for (let index = 0; index < 12; index++) { const member = assign(create(), 'same-fixture').members[0]; personas.add(member.displayName + '/' + member.avatar); }
  assert.ok(personas.size > 1, 'Twelve independent tasks must not all share one fixed persona');
});
test('all roster operations leave task, quality, approval, and other documents untouched', () => {
  const dir = create(); require('./opc-plan-review.test-helper.cjs').seedReviews(dir); state.submitPlan(dir, { '--plan': 'proposal.md' });
  state.approvePlan(dir, { '--by': 'user', '--message': 'Approved' });
  const before = core(dir), original = snapshot(dir);
  assign(dir, 'main', 'director'); assign(dir, 'main', 'delivery'); assign(dir, 'qa', 'qa');
  roster.show(dir); roster.show(dir, { '--format': 'markdown' });
  assert.deepEqual(core(dir), before);
  const after = snapshot(dir); for (const name of Object.keys(original)) assert.deepEqual(after[name], original[name]);
  assert.equal(state.approvalCurrent(state.readTask(dir).task, dir), true);
});
test('invalid role, id, options, format, and traversal fail before any write', () => {
  const dir = create(), before = snapshot(dir), time = fs.statSync(dir).mtimeMs;
  for (const options of [{ '--role': 'fake', '--agent': 'agent' }, { '--role': 'qa', '--agent': '' }, { '--role': 'qa', '--agent': '  ' }, { '--role': 'qa', '--agent': 'agent\nnext' }, { '--role': 'qa', '--agent': 'agent', '--avatar': '../arbitrary.png' }, { '--role': 'qa' }]) assert.throws(() => roster.assign(dir, options));
  assert.throws(() => roster.show(dir, { '--format': 'html' }));
  assert.throws(() => roster.show(dir + path.sep + '..' + path.sep + path.basename(dir)), /traversal/);
  assert.deepEqual(snapshot(dir), before); assert.equal(fs.statSync(dir).mtimeMs, time);
});
test('malformed, mismatched, duplicate, or arbitrary roster fields are rejected', () => {
  const patches = [r => { r.taskId = 'other-task'; }, r => { r.members[0].avatar = '../evil.png'; }, r => { r.members[0].displayName = '任意名'; }, r => { r.members[0].status = 'running'; }, r => { r.members[0].roles = ['qa', 'qa']; }, r => { r.members.push({ ...r.members[0], id: 'MEMBER-002' }); }];
  for (const patch of patches) {
    const dir = create(); assign(dir); const bad = saved(dir); patch(bad); write(dir, 'roster.json', bad); const before = snapshot(dir);
    assert.throws(() => roster.show(dir)); assert.throws(() => assign(dir, 'new-agent')); assert.deepEqual(snapshot(dir), before);
  }
  const dir = create(); write(dir, 'roster.json', '{bad'); const before = snapshot(dir); assert.throws(() => assign(dir), /JSON/); assert.deepEqual(snapshot(dir), before);
});
test('cooperative writer lock blocks mutation and read-only show leaves it intact', () => {
  const dir = create(); write(dir, '.opc-roster.lock', 'held'); const before = snapshot(dir);
  assert.throws(() => assign(dir), /lock/); assert.deepEqual(roster.show(dir).members, []); assert.deepEqual(snapshot(dir), before);
});
test('directory links used as state, roster, or lock cannot escape the task', () => {
  for (const target of ['task.json', 'roster.json', '.opc-roster.lock']) {
    const dir = create(), outside = fs.mkdtempSync(path.join(root, 'outside-'));
    if (target === 'task.json') fs.renameSync(path.join(dir, target), path.join(outside, target));
    write(outside, 'sentinel', 'untouched'); link(outside, path.join(dir, target));
    const before = snapshot(dir), external = snapshot(outside);
    assert.throws(() => assign(dir), /real file|symbolic/); assert.throws(() => roster.show(dir), /real file|symbolic/);
    assert.deepEqual(snapshot(dir), before); assert.deepEqual(snapshot(outside), external);
  }
});
test('task directory junctions and parent junctions are rejected', () => {
  const dir = create(), alias = path.join(root, 'task-alias'); link(dir, alias);
  assert.throws(() => assign(alias), /real directory|symbolic/); assert.throws(() => roster.show(alias), /real directory|symbolic/);
  const parentAlias = path.join(root, 'tasks-alias'); link(path.dirname(dir), parentAlias);
  assert.throws(() => assign(path.join(parentAlias, path.basename(dir))), /Task directory|symbolic/);
  assert.equal(fs.existsSync(path.join(dir, 'roster.json')), false);
});
test('CLI assign/show/default JSON, Markdown, and invalid arguments work', () => {
  const dir = create(); let result = cli('show', dir); assert.equal(result.status, 0, result.stderr); assert.deepEqual(JSON.parse(result.stdout).members, []);
  result = cli('assign', dir, '--role', 'product', '--agent', 'tool-returned-fixture'); assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).members[0].actualAgentId, 'tool-returned-fixture');
  const before = snapshot(dir); result = cli('show', dir, '--format', 'markdown'); assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /虚拟团队名册/); assert.match(result.stdout, /产品负责人/); assert.deepEqual(snapshot(dir), before);
  for (const args of [['assign', dir, '--role', 'fake', '--agent', 'x'], ['assign', dir, '--role', 'qa'], ['show', dir, '--format'], ['show', dir, '--format', 'json', '--format', 'markdown'], ['show', dir, '--avatar', '../evil.png']]) { result = cli(...args); assert.equal(result.status, 1); assert.match(result.stderr, /opc-roster:/); }
  assert.deepEqual(snapshot(dir), before);
});
test('name-only roster has no image link or missing-avatar placeholder', () => {
  const dir = create(), isolated = fixture(), result = isolated.helper.assign(dir, { '--role': 'qa', '--agent': 'actual-qa' });
  assert.equal(result.members[0].avatarAvailable, false); assert.equal(result.members[0].avatarAbsolute, null);
  assert.match(result.members[0].avatarUnavailableReason, /disabled/);
  const before = snapshot(dir), markdown = isolated.helper.show(dir, { '--format': 'markdown' });
  assert.match(markdown, /质量负责人/); assert.ok(markdown.includes(result.members[0].displayName)); assert.doesNotMatch(markdown, /头像|avatar|!\[/); assert.deepEqual(snapshot(dir), before);
});
test('existing legacy PNGs stay hidden while names and roles remain available', () => {
  const dir = create(), isolated = fixture();
  for (const relative of roster.AVATARS) {
    const absolute = path.resolve(isolated.base, relative); fs.mkdirSync(path.dirname(absolute), { recursive: true }); fs.writeFileSync(absolute, PNG);
  }
  for (let index = 0; index < roster.AVATARS.length; index++) isolated.helper.assign(dir, { '--role': 'engineer', '--agent': 'asset-fixture-' + index });
  for (const member of isolated.helper.show(dir).members) {
    assert.equal(member.avatarAvailable, false); assert.match(member.avatarUnavailableReason, /disabled/);
    assert.equal(member.avatarAbsolute, null); assert.ok(member.title.includes(member.displayName));
  }
  const markdown = isolated.helper.show(dir, { '--format': 'markdown' });
  assert.doesNotMatch(markdown, /!\[/);
  assert.doesNotMatch(markdown, /头像|avatar|\.png/);
});
test('linked assets and non-PNG files stay unavailable without following external files', () => {
  const dir = create(), isolated = fixture(), outside = fs.mkdtempSync(path.join(root, 'external-assets-'));
  for (const relative of roster.AVATARS) fs.writeFileSync(path.join(outside, path.basename(relative)), PNG);
  fs.mkdirSync(path.join(isolated.base, 'assets')); link(outside, path.join(isolated.base, 'assets', 'avatars'));
  isolated.helper.assign(dir, { '--role': 'qa', '--agent': 'fixture-qa' });
  let member = isolated.helper.show(dir).members[0];
  assert.equal(member.avatarAvailable, false); assert.equal(member.avatarAbsolute, null); assert.match(member.avatarUnavailableReason, /disabled/);
  fs.unlinkSync(path.join(isolated.base, 'assets', 'avatars')); fs.mkdirSync(path.join(isolated.base, 'assets', 'avatars'));
  fs.writeFileSync(path.join(isolated.base, member.avatar), 'not a PNG');
  member = isolated.helper.show(dir).members[0]; assert.equal(member.avatarAvailable, false); assert.match(member.avatarUnavailableReason, /disabled/);
});
