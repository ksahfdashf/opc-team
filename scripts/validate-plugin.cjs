#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const common = require('./plugin-files.cjs');
function record(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function selectConfiguration(manifest, compat) {
  common.assert(manifest.extensions === undefined || record(manifest.extensions), 'Portable extensions must be an object');
  common.assert(compat.extensions === undefined || record(compat.extensions), 'Compatibility extensions must be an object');
  const inline = manifest.extensions?.['com.openai'], nested = compat.extensions?.['com.openai'];
  common.assert(inline === undefined || record(inline), 'Portable com.openai settings must be an object');
  common.assert(nested === undefined || record(nested), 'Compatibility com.openai settings must be an object');
  const modern = nested?.onboardingSkill, legacy = compat.onboardingSkill;
  common.assert(modern === undefined || legacy === undefined || modern === legacy, 'Conflicting compatibility onboarding fields');
  const compatibility = { interface: compat.interface, requires_local_executor: compat.requires_local_executor,
    onboardingSkill: modern ?? legacy, publication: nested?.publication, review: nested?.review };
  // An inline object replaces the compatibility overlay; missing fields never merge back.
  return { source: inline === undefined ? 'compatibility' : 'inline', selected: inline === undefined ? compatibility : inline, compatibility };
}
function declaredIcons(settings, files) {
  if (settings.interface === undefined) return;
  common.assert(record(settings.interface), 'Plugin interface must be an object');
  const included = new Set(files.map(file => file.path));
  for (const field of ['composerIcon', 'composerIconDark', 'logo', 'logoDark']) {
    const value = settings.interface[field]; if (value === undefined) continue;
    common.assert(typeof value === 'string' && value.startsWith('./'), field + ' must use a ./ package-relative path');
    const relative = common.portable(value.slice(2));
    common.assert(included.has(relative), field + ' must refer to an included package file: ' + relative);
  }
}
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
    if (fs.existsSync(path.join(root, common.PLUGIN, 'provenance.json'))) common.assert(read(common.PLUGIN + '/provenance.json').pluginVersion === version, 'Provenance pluginVersion must match VERSION');
    common.assert(manifest.$schema === 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', 'Portable manifest must declare the Agent Plugins schema');
    common.assert(typeof manifest.description === 'string' && manifest.description.trim(), 'Plugin description is required');
    common.assert(!Object.hasOwn(manifest, 'hooks') && !manifest.extensions?.['com.openai']?.hooks && !compat.hooks, 'This explicit-entry package must not install global lifecycle hooks');
    common.assert(compat.skills === './skills/', 'Compatibility skills path must be ./skills/');
    common.assert(market.name === 'opc-team-marketplace' && Array.isArray(market.plugins), 'Expected the OPC team marketplace');
    const entries = market.plugins.filter(entry => entry.name === manifest.name); common.assert(entries.length === 1, 'Marketplace must contain exactly one OPC entry');
    const entry = entries[0]; common.assert(entry.source?.source === 'local' && entry.source.path === './' + common.PLUGIN, 'Marketplace source must resolve to ./plugins/opc-team');
    common.assert(entry.policy?.installation === 'AVAILABLE' && entry.policy.authentication && entry.category, 'Marketplace installation/authentication/category metadata is required');
    const { selected, compatibility } = selectConfiguration(manifest, compat);
    common.assert(selected.onboardingSkill === compatibility.onboardingSkill && isDeepStrictEqual(selected.interface, compatibility.interface), 'Portable and compatibility onboarding/interface settings must match');
    if (selected.requires_local_executor !== undefined || compatibility.requires_local_executor !== undefined) {
      common.assert(typeof selected.requires_local_executor === 'boolean' && selected.requires_local_executor === compatibility.requires_local_executor, 'Portable and compatibility local-executor flags must be matching booleans');
    }
    common.assert(!compat.extensions?.['com.openai']?.hooks, 'This explicit-entry package must not install global lifecycle hooks');
    for (const value of [selected.onboardingSkill, compatibility.onboardingSkill]) {
      common.assert(typeof value === 'string' && value.startsWith('./'), 'Onboarding skill must have a ./ relative path');
      const relative = common.portable(value.slice(2)); common.assert(relative.startsWith('skills/') && relative.endsWith('/SKILL.md') && fs.statSync(path.join(root, common.PLUGIN, relative)).isFile(), 'Onboarding skill is missing or outside skills');
    }
    files = common.listPackage(root);
    declaredIcons(selected, files); declaredIcons(compatibility, files);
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
module.exports = { validate, selectConfiguration, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
