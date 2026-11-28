'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const redaction = require(RUNTIME_SCRIPTS + '/opc-quality-redaction.cjs');

test('recognizable credentials are removed from headers, JSON, assignments, URLs and known formats', () => {
  const values = [
    ['Authorization: Bearer synthetic-header-secret', 'synthetic-header-secret'],
    ['{"password":"synthetic password with spaces"}', 'synthetic password with spaces'],
    [JSON.stringify({ password: 'synthetic "quoted secret' }), 'quoted secret'],
    ['password="synthetic spaced secret"', 'spaced secret'],
    ['token=synthetic-assignment-secret', 'synthetic-assignment-secret'],
    ['https://synthetic-user:synthetic-password@example.invalid/path', 'synthetic-password'],
    ['https://example.invalid/?api_key=synthetic-query-secret&keep=yes', 'synthetic-query-secret'],
    ['sk-proj-' + 'A'.repeat(30), 'sk-proj-' + 'A'.repeat(30)],
    ['-----BEGIN PRIVATE KEY-----\nsynthetic-body\n-----END PRIVATE KEY-----', 'synthetic-body']
  ];
  for (const [input, secret] of values) {
    const result = redaction.redactText(input);
    assert.equal(result.text.includes(secret), false, input);
    assert.ok(result.count > 0); assert.match(result.text, /\[REDACTED\]/);
  }
  assert.equal(redaction.redactText('CHECK-001 passed; files=4; timeoutMs=30000').text, 'CHECK-001 passed; files=4; timeoutMs=30000');
});

test('argv preview masks secret option values without exposing them in metadata', () => {
  const result = redaction.redactCommand(['node', 'test.cjs', '--token', 'synthetic-token-value', '--password=synthetic-password']);
  assert.deepEqual(result.argv, ['node', 'test.cjs', '--token', '[REDACTED]', '--password=[REDACTED]']);
  assert.ok(result.sensitiveIndices.length > 0);
  assert.equal(JSON.stringify(result).includes('synthetic-'), false);
});

test('full capture is redacted before persisted tails and raw output hashes remain independently verifiable', () => {
  const stdout = 'token=' + 'S'.repeat(15000) + '\nresult=ok\n';
  const result = redaction.sanitizeExecution(['node', 'test.cjs'], { stdout, stderr: '', error: null });
  assert.equal(result.stdout.includes('S'.repeat(20)), false);
  assert.match(result.stdout, /token=\[REDACTED\]/);
  assert.equal(result.outputHashes.stdout, crypto.createHash('sha256').update(stdout).digest('hex'));
  assert.equal(result.redaction.applied, true);
});
