'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const TEST_TEMP = require('node:fs').realpathSync(require('node:os').tmpdir());
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const zlib = require('node:zlib');
const root = fs.mkdtempSync(path.join(TEST_TEMP, 'opc-speech-test-'));
const base = path.join(root, 'isolated-skill'), scripts = path.join(base, 'scripts');
fs.mkdirSync(scripts, { recursive: true });
for (const file of fs.readdirSync(RUNTIME_SCRIPTS).filter(name => name.endsWith('.cjs') && !name.includes('.test'))) fs.copyFileSync(path.join(RUNTIME_SCRIPTS, file), path.join(scripts, file));
fs.mkdirSync(path.join(base, 'assets', 'speech'), { recursive: true });
fs.copyFileSync(path.resolve(RUNTIME_SCRIPTS, '..', 'assets', 'speech', 'speech.html'), path.join(base, 'assets', 'speech', 'speech.html'));
const state = require(path.join(scripts, 'opc-state.cjs'));
const roster = require(path.join(scripts, 'opc-roster.cjs'));
const speech = require(path.join(scripts, 'opc-speech.cjs'));
const project = path.join(root, 'public project');
fs.mkdirSync(project);
let sequence = 0;

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const kind = Buffer.from(type), size = Buffer.alloc(4), checksum = Buffer.alloc(4);
  size.writeUInt32BE(data.length); checksum.writeUInt32BE(crc32(Buffer.concat([kind, data])));
  return Buffer.concat([size, kind, data, checksum]);
}
function png(edge = 512) {
  const header = Buffer.alloc(13); header.writeUInt32BE(edge); header.writeUInt32BE(edge, 4); header[8] = 8; header[9] = 6;
  const scanlines = Buffer.alloc(edge * (edge * 4 + 1));
  for (let y = 0; y < edge; y++) for (let x = 0; x < edge; x++) { const offset = y * (edge * 4 + 1) + 1 + x * 4; scanlines[offset] = x % 256; scanlines[offset + 1] = y % 256; scanlines[offset + 2] = 144; scanlines[offset + 3] = 255; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0))]);
}
const PORTRAIT = png();
fs.mkdirSync(path.join(base, 'assets', 'avatars'));
for (const asset of roster.AVATARS) fs.writeFileSync(path.join(base, asset), PORTRAIT);
function create(text = '公开进展已写入。\n\n下一步复核交付。', actual = 'real-agent') {
  const id = 'speech-' + (++sequence);
  state.initTask(project, { '--id': id, '--title': '公开发言测试', '--goal': 'Render only explicit public text' });
  const dir = path.join(project, '.opc', 'tasks', id);
  const member = roster.assign(dir, { '--agent': actual, '--role': 'engineer' }).members[0];
  fs.writeFileSync(path.join(dir, 'public.txt'), text, 'utf8');
  return { dir, member };
}
function options(overrides = {}) { return { '--agent': 'real-agent', '--event': 'M04', '--text-file': 'public.txt', ...overrides }; }
function read(dir, name = 'speech-M04.html') { return fs.readFileSync(path.join(dir, name), 'utf8'); }
function snapshot(dir) {
  return Object.fromEntries(fs.readdirSync(dir).sort().map(name => { const file = path.join(dir, name), info = fs.lstatSync(file); return [name, { bytes: info.isFile() ? fs.readFileSync(file).toString('base64') : null, mtime: info.mtimeMs, ctime: info.ctimeMs, link: info.isSymbolicLink() }]; }));
}
function core(dir) { return Object.fromEntries(['task.json', 'quality.json', 'roster.json'].map(name => [name, snapshot(dir)[name]])); }
function linkDirectory(source, target) { fs.symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir'); }
function cli(...args) { return cp.spawnSync(process.execPath, [path.join(scripts, 'opc-speech.cjs'), ...args], { encoding: 'utf8' }); }

// A small strict tree reader checks the generated component's parent/child and
// attribute contract. It deliberately accepts only this script-free vocabulary;
// real browser layout inspection remains a separate acceptance step.
function tree(html) {
  const document = { tag: '#fragment', children: [] }, stack = [document];
  const tokens = html.match(/<\/?[A-Za-z][^>]*>|[^<]+/g) || [];
  assert.equal(tokens.join(''), html, 'Every input character must be parsed');
  for (const token of tokens) {
    if (!token.startsWith('<')) { if (token.trim()) stack.at(-1).children.push({ tag: '#text', text: token }); continue; }
    if (token.startsWith('</')) { const close = token.slice(2, -1).trim(); assert.equal(stack.pop().tag, close); continue; }
    const match = /^<([a-z]+)([\s\S]*?)>$/.exec(token); assert.ok(match, token.slice(0, 100));
    assert.ok(['article', 'style', 'header', 'img', 'div', 'span', 'p'].includes(match[1]), 'Unexpected markup ' + match[1]);
    const attrs = {}, remainder = match[2].replace(/\s+([a-z][a-z0-9-]*)="([^"]*)"/g, (_, key, value) => { assert.equal(Object.hasOwn(attrs, key), false); attrs[key] = value; return ''; });
    assert.equal(remainder.trim(), '', 'All attributes must be quoted');
    const node = { tag: match[1], attrs, children: [] }; stack.at(-1).children.push(node);
    if (node.tag !== 'img') stack.push(node);
  }
  assert.equal(stack.length, 1); assert.equal(document.children.length, 1); return document.children[0];
}
function elements(node, tag) { return (node.tag === tag ? [node] : []).concat((node.children || []).flatMap(child => elements(child, tag))); }
function cssRules(article) {
  const css = elements(article, 'style')[0].children.map(item => item.text).join('');
  return new Map(Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), match => [match[1].trim(), Object.fromEntries(match[2].split(';').map(declaration => declaration.trim()).filter(Boolean).map(declaration => { const split = declaration.indexOf(':'); return [declaration.slice(0, split).trim(), declaration.slice(split + 1).trim()]; }))]));
}
test.after(() => { assert.equal(path.dirname(root), TEST_TEMP); assert.ok(path.basename(root).startsWith('opc-speech-test-')); fs.rmSync(root, { recursive: true, force: true }); });

test('renders an existing member name, role and speech without any portrait or placeholder', () => {
  const { dir, member } = create();
  const result = speech.render(dir, options()), html = read(dir), article = tree(html);
  assert.equal(result.action, 'rendered'); assert.equal(result.avatarAvailable, false);
  assert.equal(article.tag, 'article'); assert.equal(article.attrs.id, result.rootId); assert.equal(article.attrs['data-opc-event'], 'M04');
  const header = article.children.find(node => node.tag === 'header');
  assert.equal(elements(article, 'img').length, 0);
  assert.doesNotMatch(html, /data:image|role="img"|avatar|头像/);
  assert.ok(html.includes(member.displayName));
  assert.equal(elements(header, 'span').find(node => node.attrs.class === 'opc-speech-identity').children[0].text, member.title);
  assert.equal(elements(header, 'span').find(node => node.attrs.class === 'opc-speech-event').children[0].text, 'M04');
  const css = cssRules(article);
  for (const selector of ['#' + result.rootId, '#' + result.rootId + ' .opc-speech-header']) { const rule = css.get(selector); for (const [key, value] of Object.entries({ background: 'transparent', border: '0', outline: '0', padding: '0', 'box-shadow': 'none' })) assert.equal(rule[key], value, selector + ' ' + key); }
  for (const selector of css.keys()) assert.ok(selector.split(',').every(part => part.trim().startsWith('#' + result.rootId)), 'Every selector must stay inside its unique root');
  assert.equal(elements(article, 'p').length, 2); assert.ok(Buffer.byteLength(html) < speech.MAX_FRAGMENT_BYTES);
  assert.equal(fs.statSync(result.file).nlink, 1); assert.equal(fs.readdirSync(dir).some(name => name.endsWith('.tmp') || name.endsWith('.lock')), false);
});

test('public prose is escaped as text, with no executable tags, URLs, or fake status markup', () => {
  const input = `</style><script>alert("x")</script> & 'quoted'\n\n<img src="https://example.invalid/a" onerror="alert(1)">`;
  const { dir } = create(input); speech.render(dir, options()); const article = tree(read(dir)), paragraphs = elements(article, 'p');
  assert.equal(paragraphs.length, 2); assert.ok(paragraphs.every(node => node.children.every(child => child.tag === '#text')));
  assert.equal(paragraphs[0].children[0].text, '&lt;/style&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quoted&#39;');
  assert.equal(paragraphs[1].children[0].text, '&lt;img src=&quot;https://example.invalid/a&quot; onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(elements(article, 'script').length, 0); assert.equal(elements(article, 'img').length, 0);
  assert.ok(elements(article, 'span').every(node => !Object.hasOwn(node.attrs, 'onclick')));
});

test('same content is a true no-op and a differing reuse of the output is refused', () => {
  const { dir } = create(); speech.render(dir, options()); const before = snapshot(dir), directoryMtime = fs.statSync(dir).mtimeMs;
  assert.equal(speech.render(dir, options()).action, 'unchanged'); assert.deepEqual(snapshot(dir), before); assert.equal(fs.statSync(dir).mtimeMs, directoryMtime);
  fs.writeFileSync(path.join(dir, 'public.txt'), '另一段明确公开的进展。'); const changed = snapshot(dir);
  assert.throws(() => speech.render(dir, options()), /different content/); assert.deepEqual(snapshot(dir), changed);
  const next = speech.render(dir, options({ '--event': 'M05' })); assert.equal(next.action, 'rendered'); assert.notEqual(next.rootId, tree(read(dir)).attrs.id);
});

test('only a preexisting actual agent is accepted, without inventing or mutating identities', () => {
  const { dir } = create(), before = snapshot(dir);
  assert.throws(() => speech.render(dir, options({ '--agent': 'unknown-agent' })), /already exist/); assert.deepEqual(snapshot(dir), before);
  const other = path.join(project, '.opc', 'tasks', 'no-roster'); state.initTask(project, { '--id': 'no-roster', '--title': '没有名册', '--goal': 'Read only' }); fs.writeFileSync(path.join(other, 'public.txt'), '公开文本'); const initial = snapshot(other);
  assert.throws(() => speech.render(other, options()), /already exist/); assert.deepEqual(snapshot(other), initial);
});

test('rendering preserves task, quality, proposal approval, roster and public text exactly', () => {
  const { dir } = create(); fs.writeFileSync(path.join(dir, 'proposal.md'), '已提交的方案。'); require('./opc-plan-review.test-helper.cjs').seedReviews(dir); state.submitPlan(dir, { '--plan': 'proposal.md' }); state.approvePlan(dir, { '--by': 'user', '--message': 'Approved' });
  const before = snapshot(dir), protectedState = core(dir); speech.render(dir, options()); const after = snapshot(dir);
  assert.deepEqual(core(dir), protectedState); for (const name of Object.keys(before)) assert.deepEqual(after[name], before[name], name);
  assert.equal(state.approvalCurrent(state.readTask(dir).task, dir), true);
});

test('invalid basenames, traversal, reserved names and malformed arguments fail without writes', () => {
  const { dir } = create(), before = snapshot(dir);
  for (const output of ['../speech.html', 'sub/speech.html', 'sub\\speech.html', 'C:\\speech.html', 'https://example.invalid/speech.html', '.hidden.html', 'CON.html', 'x..html', 'out.txt', 'file.html:stream']) assert.throws(() => speech.render(dir, options({ '--output': output })), /basename|reserved/);
  for (const file of ['../public.txt', 'sub/public.txt', 'task.json', 'public.txt:secret', 'C:\\public.txt']) assert.throws(() => speech.render(dir, options({ '--text-file': file })), /basename/);
  for (const overrides of [{ '--event': '<img>' }, { '--event': '../M04' }, { '--agent': '' }, { '--agent': ' real-agent ' }, { '--agent': 'real-agent\n' }, { '--unknown': true }]) assert.throws(() => speech.render(dir, options(overrides)));
  assert.throws(() => speech.render(dir + path.sep + '..' + path.sep + path.basename(dir), options()), /traversal/);
  assert.deepEqual(snapshot(dir), before);
});

test('symlink or junction text, output, task and parent paths cannot escape', () => {
  for (const name of ['public.txt', 'speech-M04.html', '.opc-speech.lock']) {
    const { dir } = create(), outside = fs.mkdtempSync(path.join(root, 'outside-')); fs.writeFileSync(path.join(outside, 'sentinel.txt'), 'unchanged');
    if (fs.existsSync(path.join(dir, name))) fs.unlinkSync(path.join(dir, name)); linkDirectory(outside, path.join(dir, name));
    const before = snapshot(dir), external = snapshot(outside); assert.throws(() => speech.render(dir, options()), /real|link/); assert.deepEqual(snapshot(dir), before); assert.deepEqual(snapshot(outside), external);
  }
  const { dir } = create(), alias = path.join(root, 'task-alias'), parentAlias = path.join(root, 'tasks-alias'); linkDirectory(dir, alias); linkDirectory(path.dirname(dir), parentAlias);
  assert.throws(() => speech.render(alias, options()), /real|link/); assert.throws(() => speech.render(path.join(parentAlias, path.basename(dir)), options()), /real|link/);
});

test('hard-linked text and output are refused, and cooperative output lock is preserved', () => {
  const { dir } = create(); fs.linkSync(path.join(dir, 'public.txt'), path.join(dir, 'linked.txt')); const linked = snapshot(dir);
  assert.throws(() => speech.render(dir, options()), /unlinked/); assert.deepEqual(snapshot(dir), linked); fs.unlinkSync(path.join(dir, 'linked.txt'));
  fs.writeFileSync(path.join(dir, '.opc-speech.lock'), 'another renderer'); const before = snapshot(dir); assert.throws(() => speech.render(dir, options()), /holds.*lock/); assert.deepEqual(snapshot(dir), before); fs.unlinkSync(path.join(dir, '.opc-speech.lock'));
  speech.render(dir, options()); fs.linkSync(path.join(dir, 'speech-M04.html'), path.join(dir, 'copy.html')); const output = snapshot(dir); assert.throws(() => speech.render(dir, options()), /unlinked/); assert.deepEqual(snapshot(dir), output);
});

test('missing, unsafe, non-PNG and undersized legacy assets cannot reintroduce portraits or placeholders', () => {
  for (const reason of ['missing', 'invalid', 'small', 'linked']) {
    const { dir, member } = create(), asset = path.join(base, member.avatar), original = fs.readFileSync(asset);
    try {
      fs.unlinkSync(asset);
      if (reason === 'invalid') fs.writeFileSync(asset, 'not a PNG');
      if (reason === 'small') fs.writeFileSync(asset, png(1));
      if (reason === 'linked') linkDirectory(path.join(base, 'assets', 'speech'), asset);
      const result = speech.render(dir, options()), article = tree(read(dir)); assert.equal(result.avatarAvailable, false); assert.equal(elements(article, 'img').length, 0);
      assert.equal(elements(article, 'span').some(node => node.attrs.role === 'img'), false);
      assert.doesNotMatch(read(dir), /data:image|avatar|头像/);
    } finally { if (fs.existsSync(asset)) { if (fs.lstatSync(asset).isSymbolicLink() && process.platform === 'win32') fs.rmdirSync(asset); else fs.unlinkSync(asset); } fs.writeFileSync(asset, original); }
  }
});

test('UTF-8 text limits, control characters and empty text are enforced before writes', () => {
  for (const bytes of [Buffer.alloc(speech.MAX_TEXT_BYTES + 1, 120), Buffer.from([0xc3, 0x28]), Buffer.from(' \n\n '), Buffer.from('public\0secret')]) { const { dir } = create(); fs.writeFileSync(path.join(dir, 'public.txt'), bytes); const before = snapshot(dir); assert.throws(() => speech.render(dir, options()), /size limit|UTF-8|public speech|control/); assert.deepEqual(snapshot(dir), before); }
  const { dir } = create('a'.repeat(speech.MAX_TEXT_BYTES)); assert.equal(speech.render(dir, options()).action, 'rendered'); assert.ok(Buffer.byteLength(read(dir)) < speech.MAX_FRAGMENT_BYTES);
});

test('CLI accepts the documented render contract and rejects duplicate options without writes', () => {
  const { dir } = create(), invalid = cli('render', dir, '--agent', 'real-agent', '--agent', 'other', '--event', 'M04', '--text-file', 'public.txt'); assert.equal(invalid.status, 1); assert.match(invalid.stderr, /duplicate/); assert.equal(fs.existsSync(path.join(dir, 'speech-M04.html')), false);
  const result = cli('render', dir, '--agent', 'real-agent', '--event', 'M04', '--text-file', 'public.txt', '--output', 'speech-public.html'); assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).action, 'rendered'); assert.ok(fs.existsSync(path.join(dir, 'speech-public.html')));
  assert.match(cli('--help').stdout, /Native Markdown.*unchanged/);
});
