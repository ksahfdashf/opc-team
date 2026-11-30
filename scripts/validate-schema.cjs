#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const SCHEMA_DIR = path.join(ROOT, 'schemas/agent-plugins/1.0.0');
const AJV_DIR = path.join(ROOT, 'schemas/validator/node_modules/ajv');
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
function compile() {
  const provenance = JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, 'source.json'), 'utf8'));
  const bytes = fs.readFileSync(path.join(SCHEMA_DIR, 'plugin.schema.json'));
  if (sha256(bytes) !== provenance.sha256) throw Error('Pinned official schema digest does not match source.json');
  const schema = JSON.parse(bytes);
  if (schema.$id !== provenance.schemaId || schema.$schema !== 'https://json-schema.org/draft/2020-12/schema') throw Error('Pinned schema identity or draft changed');
  let Ajv, version;
  try {
    Ajv = require(path.join(AJV_DIR, 'dist/2020.js'));
    version = JSON.parse(fs.readFileSync(path.join(AJV_DIR, 'package.json'), 'utf8')).version;
  } catch (error) {
    throw Error('Development schema validator is unavailable. Run npm ci --prefix schemas/validator --ignore-scripts --no-audit --no-fund. ' + error.message);
  }
  if (version !== '8.17.1') throw Error('Expected locked Ajv 8.17.1, got ' + version);
  return { validate: new Ajv({ strict: true, allErrors: true }).compile(schema), provenance, version };
}
function negativeControls(validate) {
  const base = { $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', name: 'valid-plugin' };
  const cases = [
    ['missing-name', { $schema: base.$schema }],
    ['double-hyphen-name', { ...base, name: 'invalid--name' }],
    ['double-dot-name', { ...base, name: 'invalid..name' }],
    ['non-string-version', { ...base, version: 7 }],
    ['unknown-root-property', { ...base, unexpected: true }],
    ['unknown-author-property', { ...base, author: { unexpected: true } }],
    ['invalid-keyword-item', { ...base, keywords: [7] }],
    ['non-object-extension', { ...base, extensions: { 'com.example': 'invalid' } }]
  ];
  return cases.map(([name, value]) => ({ name, rejected: !validate(value) }));
}
function validateSchema(root = ROOT) {
  const { validate, provenance, version } = compile();
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'plugins/opc-team/plugin.json'), 'utf8').replace(/^﻿/, ''));
  const manifestPassed = validate(manifest);
  const errors = manifestPassed ? [] : structuredClone(validate.errors);
  const controls = negativeControls(validate);
  return { check: 'Complete pinned official portable manifest JSON Schema', passed: manifestPassed && controls.every(item => item.rejected),
    manifestPassed, source: provenance.source, schemaSha256: provenance.sha256, draft: provenance.draft, validator: 'Ajv ' + version, strict: true, negativeControls: controls, errors };
}
function main(argv) {
  if (argv.length === 1 && argv[0] === '--help') return console.log('node scripts/validate-schema.cjs [--root WORKSPACE]');
  if (argv.length && (argv.length !== 2 || argv[0] !== '--root')) throw Error('Unknown schema validator arguments');
  const result = validateSchema(argv.length ? path.resolve(argv[1]) : ROOT);
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
  return result;
}
module.exports = { compile, negativeControls, validateSchema, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
