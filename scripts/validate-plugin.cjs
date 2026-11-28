#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const common = require('./plugin-files.cjs');
function validate(root = common.ROOT) {
  root = path.resolve(root); const errors = [], add = message => errors.push(message);
  const read = relative => JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8').replace(/^\uFEFF/, ''));
  let manifest, version, files = [];
  try {
    version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
    common.assert(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version), 'VERSION must be a semantic version');
    manifest = read(common.PLUGIN + '/plugin.json');
    const compat = read(common.PLUGIN + '/.codex-plugin/plugin.json'), pkg = read('package.json'), market = read('.agents/plugins/marketplace.json');
    common.assert(manifest.name === 'opc-team' && compat.name === manifest.name, 'Portable and compatibility plugin names must match opc-team');
    common.assert(manifest.version === version && compat.version === version && pkg.version === version, 'VERSION/package/portable/compatibility versions must match');
    common.assert(manifest.$schema === 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', 'Portable manifest must declare the Agent Plugins schema');
    common.assert(typeof manifest.description === 'string' && manifest.description.trim(), 'Plugin description is required');
    common.assert(!Object.hasOwn(manifest, 'hooks') && !manifest.extensions?.['com.openai']?.hooks && !compat.hooks, 'This explicit-entry package must not install global lifecycle hooks');
    common.assert(compat.skills === './skills/', 'Compatibility skills path must be ./skills/');
    common.assert(market.name === 'opc-team-marketplace' && Array.isArray(market.plugins), 'Expected the OPC team marketplace');
    const entries = market.plugins.filter(entry => entry.name === manifest.name); common.assert(entries.length === 1, 'Marketplace must contain exactly one OPC entry');
    const entry = entries[0]; common.assert(entry.source?.source === 'local' && entry.source.path === './' + common.PLUGIN, 'Marketplace source must resolve to ./plugins/opc-team');
    common.assert(entry.policy?.installation === 'AVAILABLE' && entry.policy.authentication && entry.category, 'Marketplace installation/authentication/category metadata is required');
    const selected = manifest.extensions?.['com.openai'] || compat;
    common.assert(selected.onboardingSkill === compat.onboardingSkill && isDeepStrictEqual(selected.interface, compat.interface), 'Portable and compatibility onboarding/interface settings must match');
    for (const value of [selected.onboardingSkill, compat.onboardingSkill]) {
      common.assert(typeof value === 'string' && value.startsWith('./'), 'Onboarding skill must have a ./ relative path');
      const relative = common.portable(value.slice(2)); common.assert(relative.startsWith('skills/') && relative.endsWith('/SKILL.md') && fs.statSync(path.join(root, common.PLUGIN, relative)).isFile(), 'Onboarding skill is missing or outside skills');
    }
    files = common.listPackage(root);
  } catch (error) { add(error.message); }
  let localLinks = 0, skills = 0; const packageRoot = path.join(root, common.PLUGIN);
  for (const file of files) {
    const text = file.bytes.toString('utf8');
    if (/(?:[A-Za-z]:[\\/](?:Users|Project|otherFile|data|skills)[\\/]|\/(?:Users|home)\/[A-Za-z0-9_.-]+\/)/.test(text)) add(file.path + ': personal absolute path is not allowed');
    if (/\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}\b|\bsk-(?:proj-)?[A-Za-z0-9]{24,}\b/.test(text)) add(file.path + ': possible embedded credential');
    if (file.path.endsWith('/SKILL.md')) {
      skills++; const header = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (!header || !/^name:\s*[a-z0-9-]+\s*$/m.test(header[1]) || !/^description:\s*\S.+$/m.test(header[1])) add(file.path + ': skill frontmatter requires name and description');
    }
    if (!file.path.endsWith('.md')) continue;
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1].split('#')[0]; if (!target || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(target)) continue;
      localLinks++; const resolved = path.resolve(path.dirname(file.absolute), target);
      if (!common.inside(packageRoot, resolved) || !fs.existsSync(resolved)) add(file.path + ': broken or escaping local link ' + target);
    }
  }
  if (files.length && skills < 2) add('Main workflow and onboarding skills must both be packaged');
  return { schemaVersion: 1, check: 'Local plugin structure and publication hygiene; not a complete official JSON Schema validator', passed: errors.length === 0, name: manifest?.name, version, files: files.length, skills, localLinks, errors };
}
function main(argv) {
  if (argv.includes('--help')) return console.log('node scripts/validate-plugin.cjs [--root WORKSPACE]');
  let root = common.ROOT; if (argv.length) { common.assert(argv.length === 2 && argv[0] === '--root', 'Unknown validator arguments'); root = argv[1]; }
  const result = validate(root); console.log(JSON.stringify(result, null, 2)); if (!result.passed) process.exitCode = 1; return result;
}
module.exports = { validate, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
