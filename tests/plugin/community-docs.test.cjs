'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { validateDocs } = require('../../scripts/validate-docs.cjs');
const { trackedFiles } = require('../../scripts/run-tests.cjs');
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'opc-community-docs-'));
let serial = 0;
const community = ['CONTRIBUTING.md', 'SECURITY.md', 'SUPPORT.md', 'CODE_OF_CONDUCT.md', '.github/pull_request_template.md'];
function fixture() { const dir = path.join(root, String(++serial)); fs.mkdirSync(dir); return dir; }
function write(dir, name, text) { const file = path.join(dir, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
test.after(() => { assert.ok(path.basename(root).startsWith('opc-community-docs-')); fs.rmSync(root, { recursive: true, force: true }); });

test('all community and PR Markdown participates in link validation', () => {
  const dir = fixture();
  write(dir, 'README.md', '# Project\n');
  for (const file of community) write(dir, file, '# Community\n[Broken](missing.md)\n');
  const result = validateDocs(dir);
  assert.equal(result.passed, false);
  assert.equal(result.files, 6);
  assert.deepEqual(result.errors.map(item => item.file).sort(), [...community].sort());
});

test('community and PR links resolve relative to their own files', () => {
  const dir = fixture();
  write(dir, 'README.md', '# Project\n');
  for (const file of community) write(dir, file, '# Community\n[Home](' + (file.startsWith('.github/') ? '../' : '') + 'README.md#project)\n');
  const result = validateDocs(dir);
  assert.equal(result.passed, true, JSON.stringify(result));
  assert.equal(result.localLinks, community.length);
  assert.equal(result.anchorsChecked, community.length);
});

test('source snapshots cover community and issue inputs without capturing dependencies', () => {
  const dir = fixture(), inputs = [...community, '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/ISSUE_TEMPLATE/config.yml'];
  for (const file of inputs) write(dir, file, 'content\n');
  write(dir, 'node_modules/ignored.md', 'not a validation input\n');
  const files = trackedFiles([], dir);
  for (const file of inputs) assert.ok(files.includes(path.join(dir, file)), file);
  assert.ok(!files.some(file => file.includes('node_modules')));
});
