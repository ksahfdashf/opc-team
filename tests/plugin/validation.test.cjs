'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { compile, negativeControls, validateSchema } = require('../../scripts/validate-schema.cjs');
const { anchors, destinations, validateDocs } = require('../../scripts/validate-docs.cjs');
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'opc-validation-'));
let serial = 0;
const canonical = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
function fixture() { const directory = path.join(root, 'fixture-' + (++serial)); fs.mkdirSync(directory); return directory; }
function write(directory, relative, value) { const file = path.join(directory, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); }
test.after(() => { assert.ok(path.basename(root).startsWith('opc-validation-')); fs.rmSync(root, { recursive: true, force: true }); });

test('pinned complete official draft 2020-12 schema validates portable manifests', () => {
  const directory = fixture();
  write(directory, 'plugins/opc-team/plugin.json', { $schema: canonical, name: 'valid-plugin', version: '1.0.0', extensions: { 'com.example': { clientSpecific: true } } });
  const result = validateSchema(directory);
  assert.equal(result.passed, true, JSON.stringify(result));
  assert.equal(result.draft, '2020-12'); assert.equal(result.validator, 'Ajv 8.17.1');
  assert.match(result.schemaSha256, /^[a-f0-9]{64}$/);
  assert.equal(result.negativeControls.length, 8);
  assert.ok(result.negativeControls.every(item => item.rejected));
});
test('official schema rejects missing, malformed and unknown fields beyond local manifest checks', () => {
  const { validate } = compile();
  const controls = negativeControls(validate);
  assert.ok(controls.every(item => item.rejected), JSON.stringify(controls));
  const directory = fixture();
  write(directory, 'plugins/opc-team/plugin.json', { $schema: canonical, name: 'valid-plugin', author: { email: 7 } });
  const result = validateSchema(directory);
  assert.equal(result.passed, false); assert.equal(result.manifestPassed, false);
  assert.ok(result.errors.some(error => error.instancePath === '/author/email'));
});

test('documentation validation covers README, docs, skills, Unicode and duplicate heading anchors', () => {
  const directory = fixture();
  write(directory, 'README.md', '# Overview\n[Unicode](docs/指南.md#中文-标题)\n[Encoded](docs/%E6%8C%87%E5%8D%97.md#%E9%87%8D%E5%A4%8D-1)\n[Explicit](docs/指南.md#custom-id)\n[Setext](docs/指南.md#setext-heading)\n[Reference][guide]\n\n[guide]: docs/指南.md#重复\n');
  write(directory, 'docs/指南.md', '# 中文 标题\n## 重复\n## 重复\n<a id="custom-id"></a>\nSetext Heading\n---\n[Back](../README.md#overview)\n');
  write(directory, 'plugins/opc-team/skills/example/SKILL.md', '# Skill\n[README](../../../../README.md#overview)\n');
  const result = validateDocs(directory);
  assert.equal(result.passed, true, JSON.stringify(result));
  assert.equal(result.files, 3); assert.equal(result.localLinks, 7); assert.equal(result.anchorsChecked, 7);
});
test('broken relative files, missing anchors and malformed encodings fail with source locations', () => {
  const directory = fixture();
  write(directory, 'README.md', '# Overview\n[Missing](docs/missing.md)\n[Anchor](#does-not-exist)\n[Encoding](docs/%QQ.md)\n');
  const result = validateDocs(directory);
  assert.equal(result.passed, false); assert.equal(result.errors.length, 3);
  assert.deepEqual(result.errors.map(item => item.line), [2, 3, 4]);
  assert.ok(result.errors.every(item => item.file === 'README.md'));
});
test('fenced and inline examples, indented code and comments do not create links or anchors', () => {
  const directory = fixture(), tick = String.fromCharCode(96), fence = tick.repeat(3);
  write(directory, 'README.md', ['# Overview', fence + 'md', '[Example](missing.md)', '# Hidden heading', fence,
    '~~~text', '[Example](also-missing.md)', '~~~', '    [Indented](missing.md)', tick + '[Inline](missing.md)' + tick,
    '<!-- [Comment](missing.md) -->', '[Self](#overview)', '[External](https://example.invalid/missing#none)', ''].join('\n'));
  const result = validateDocs(directory);
  assert.equal(result.passed, true, JSON.stringify(result)); assert.equal(result.localLinks, 1);
  assert.equal(anchors(fs.readFileSync(path.join(directory, 'README.md'), 'utf8')).has('hidden-heading'), false);
});
test('longer fences remain open across shorter fence examples and Markdown formatting is slugged', () => {
  const tick = String.fromCharCode(96), fence = tick.repeat(4);
  const source = ['# API ' + tick + 'GET' + tick + ' & 安全', fence, tick.repeat(3), '[Hidden](missing.md)', fence, '[Visible](#api-get--安全)'].join('\n');
  assert.deepEqual(destinations(source).map(item => item.target), ['#api-get--安全']);
  assert.equal(anchors(source).has('api-get--安全'), true);
});
test('angle destinations, spaces and balanced parentheses in local filenames are checked', () => {
  const directory = fixture();
  write(directory, 'README.md', '# Overview\n[Spaces](<docs/guide with spaces.md#hello>)\n[Parentheses](docs/guide(v1).md#hello)\n');
  write(directory, 'docs/guide with spaces.md', '# Hello\n'); write(directory, 'docs/guide(v1).md', '# Hello\n');
  assert.equal(validateDocs(directory).passed, true);
});
test('repository escaping paths are rejected without reading the outside document', () => {
  const directory = fixture();
  write(root, 'outside.md', '# Outside\n'); write(directory, 'README.md', '# Overview\n[Outside](../outside.md#outside)\n');
  const result = validateDocs(directory);
  assert.equal(result.passed, false); assert.match(result.errors[0].message, /escapes/);
});
