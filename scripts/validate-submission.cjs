#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const common = require('./plugin-files.cjs');
const { validate, selectConfiguration } = require('./validate-plugin.cjs');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const placeholder = /\b(?:REPLACE(?:_[A-Z]+)*|TODO|TBD|PLACEHOLDER|YOUR[ _-]+(?:NAME|TEAM|COMPANY|PUBLISHER))\b/i;
const MAX_ICON_BYTES = 5 * 1024 * 1024;
const SVG_NUMBER_SOURCE = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
function separatedNumbers(value) {
  const values = []; let end = 0;
  for (const token of value.matchAll(new RegExp(SVG_NUMBER_SOURCE, 'g'))) {
    const gap = value.slice(end, token.index);
    const separated = values.length === 0 ? /^\s*$/.test(gap) : /^(?:\s+|\s*,\s*)$/.test(gap) || (gap === '' && /^[+-]/.test(token[0]));
    common.assert(separated, 'SVG numeric lists require complete numbers and valid separators');
    const numeric = Number(token[0]); common.assert(Number.isFinite(numeric), 'SVG numeric values must be finite');
    values.push(numeric); end = token.index + token[0].length;
  }
  common.assert(values.length > 0 && /^\s*$/.test(value.slice(end)), 'SVG numeric list contains invalid or missing numbers');
  return values;
}
function inspectLinearPath(value) {
  // Intentional repository subset: M/L/H/V/Z only, with SVG repeated groups.
  // Curves and arcs are not used by the bundled original and are rejected.
  let command, parameters = 0, end = 0, previousWasCommand = true, tokens = 0;
  const finish = () => {
    if (!command) return;
    const size = /^[MmLl]$/.test(command) ? 2 : /^[HhVv]$/.test(command) ? 1 : 0;
    common.assert(size === 0 ? parameters === 0 : parameters >= size && parameters % size === 0, 'SVG path command requires complete parameter groups');
  };
  for (const token of value.matchAll(new RegExp('[MmLlHhVvZz]|' + SVG_NUMBER_SOURCE, 'g'))) {
    const part = token[0], isCommand = /^[A-Za-z]$/.test(part), gap = value.slice(end, token.index);
    const separated = tokens === 0 || isCommand || previousWasCommand ? /^\s*$/.test(gap) : /^(?:\s+|\s*,\s*)$/.test(gap) || (gap === '' && /^[+-]/.test(part));
    common.assert(separated, 'SVG path supports only complete M/L/H/V/Z syntax and numeric separators');
    if (isCommand) {
      finish(); if (!command) common.assert(/^[Mm]$/.test(part), 'SVG path must start with a move command');
      command = part; parameters = 0;
    } else {
      common.assert(command && !/^[Zz]$/.test(command), 'SVG path numbers require an active drawing command');
      common.assert(Number.isFinite(Number(part)), 'SVG path numbers must be finite'); parameters++;
    }
    end = token.index + part.length; previousWasCommand = isCommand; tokens++;
  }
  common.assert(tokens > 0 && /^\s*$/.test(value.slice(end)), 'SVG path contains unsupported or incomplete syntax'); finish();
}

// This repository accepts a small inert SVG vocabulary, not arbitrary SVG/XML.
// Reject unparsed markup and attributes rather than attempting to sanitize them.
function inspectSvg(bytes) {
  common.assert(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= MAX_ICON_BYTES, 'SVG must contain at most 5 MiB');
  const source = bytes.toString('utf8');
  common.assert(Buffer.from(source, 'utf8').equals(bytes), 'SVG must be valid UTF-8');
  common.assert(!/[\u0000-\u0008\u000b-\u001f\u007f]|<!|<\?/.test(source), 'SVG declarations and control characters are not allowed');
  const attributes = {
    svg: new Set(['xmlns', 'width', 'height', 'viewBox']),
    rect: new Set(['x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'stroke-width']),
    path: new Set(['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']),
    circle: new Set(['cx', 'cy', 'r', 'fill', 'stroke', 'stroke-width']),
    ellipse: new Set(['cx', 'cy', 'rx', 'ry', 'fill', 'stroke', 'stroke-width']),
    line: new Set(['x1', 'x2', 'y1', 'y2', 'stroke', 'stroke-width', 'stroke-linecap']),
    polyline: new Set(['points', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']),
    polygon: new Set(['points', 'fill', 'stroke', 'stroke-width', 'stroke-linejoin']),
    g: new Set(['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'])
  };
  let offset = 0, root, roots = 0; const stack = [];
  for (const token of source.matchAll(/<[^>]*>/g)) {
    common.assert(source.slice(offset, token.index).trim() === '', 'SVG contains unparsed text or markup');
    offset = token.index + token[0].length;
    const match = token[0].match(/^<(\/?)([A-Za-z][\w:-]*)([^<>]*?)(\/?)>$/);
    common.assert(match && Object.hasOwn(attributes, match[2]), 'SVG contains an unsafe or unsupported element');
    const [, closing, name, tail, selfClosing] = match;
    if (closing) {
      common.assert(!selfClosing && tail.trim() === '' && stack.pop() === name, 'SVG closing tags must be balanced');
      continue;
    }
    if (!stack.length) { roots++; common.assert(name === 'svg' && roots === 1, 'SVG must have one svg root'); }
    else common.assert(name !== 'svg', 'Nested SVG roots are not allowed');
    const values = {}; let rest = tail;
    while (rest.trim()) {
      const attribute = rest.match(/^\s+([A-Za-z][\w:-]*)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/);
      common.assert(attribute, 'SVG attributes must be fully quoted and parsed');
      const key = attribute[1], value = attribute[2] ?? attribute[3];
      common.assert(attributes[name].has(key) && !Object.hasOwn(values, key), 'SVG contains an unsafe, duplicate or unsupported attribute');
      common.assert(!/[&\\]|url\s*\(/i.test(value), 'SVG entities, links and CSS URLs are not allowed');
      if (key === 'xmlns') common.assert(value === 'http://www.w3.org/2000/svg', 'SVG namespace is invalid');
      else if (key === 'fill' || key === 'stroke') common.assert(/^(?:none|#[0-9a-f]{3}|#[0-9a-f]{6})$/i.test(value), 'SVG paint must be an inert color');
      else if (key === 'stroke-linecap') common.assert(/^(?:butt|round|square)$/.test(value), 'SVG linecap is invalid');
      else if (key === 'stroke-linejoin') common.assert(/^(?:miter|round|bevel)$/.test(value), 'SVG linejoin is invalid');
      else if (key === 'd') inspectLinearPath(value);
      else {
        const numbers = separatedNumbers(value);
        if (key === 'viewBox') common.assert(numbers.length === 4, 'SVG viewBox requires four finite numbers');
        else if (key === 'points') common.assert(numbers.length % 2 === 0 && numbers.length >= (name === 'polygon' ? 6 : 4), 'SVG points require complete coordinate pairs');
        else {
          common.assert(numbers.length === 1, 'SVG ' + key + ' must be one finite number');
          if (['width', 'height', 'r', 'rx', 'ry', 'stroke-width'].includes(key)) common.assert(numbers[0] >= 0, 'SVG sizes and radii must be nonnegative');
        }
      }
      values[key] = value; rest = rest.slice(attribute[0].length);
    }
    if (name === 'svg') root = values;
    if (!selfClosing) stack.push(name);
  }
  common.assert(roots === 1 && stack.length === 0 && source.slice(offset).trim() === '', 'SVG markup is incomplete');
  common.assert(root.xmlns === 'http://www.w3.org/2000/svg', 'SVG namespace must be explicitly declared');
  const numeric = value => value === undefined ? NaN : separatedNumbers(value)[0];
  let square = false;
  if (root.width !== undefined || root.height !== undefined) {
    const width = numeric(root.width), height = numeric(root.height);
    common.assert(Number.isFinite(width) && width === height && width >= 48, 'SVG dimensions must be square numeric values of at least 48'); square = true;
  }
  if (root.viewBox !== undefined) {
    const values = separatedNumbers(root.viewBox);
    common.assert(values.length === 4 && values.every(Number.isFinite) && values[2] === values[3] && values[2] >= 48, 'SVG viewBox must be square and at least 48 by 48'); square = true;
  }
  common.assert(square, 'SVG requires numeric square dimensions or viewBox');
  return { format: 'svg', bytes: bytes.length };
}

function validateSubmission(root = common.ROOT, options = {}) {
  root = path.resolve(root); const profile = options.profile || 'public', errors = [];
  common.assert(profile === 'public' || profile === 'codex', 'Unknown submission profile');
  const add = (field, message) => errors.push({ field, message });
  const text = (value, field, required, limit, singleLine = true) => {
    if (value === undefined || value === null) { if (required) add(field, 'Required text is missing'); return; }
    if (typeof value !== 'string' || !value.trim()) { add(field, 'Must be nonempty text'); return; }
    if (limit && value.length > limit) add(field, 'Exceeds ' + limit + ' characters');
    if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(value) || (singleLine && /[\r\n]/.test(value))) add(field, 'Contains unsupported control characters or line breaks');
    if (placeholder.test(value)) add(field, 'Publisher or listing placeholder must be replaced with confirmed information');
  };
  const https = (value, field, limit) => {
    if (value === undefined) return; text(value, field, false, limit);
    try { const url = new URL(value); if (url.protocol !== 'https:' || url.username || url.password) throw Error(); }
    catch (_) { add(field, 'Must be an HTTPS URL without embedded credentials'); }
  };
  const author = (value, field, required) => {
    if (value === undefined) { if (required) add(field + '.name', 'Confirmed publisher name is required for Codex'); return; }
    if (!record(value)) { add(field, 'Must be an author object'); return; }
    text(value.name, field + '.name', true, 120); text(value.email, field + '.email', false, 320); https(value.url, field + '.url', 2048);
  };
  const list = (value, field, required, count, length) => {
    if (value === undefined) { if (required) add(field, 'Required array is missing'); return; }
    if (!Array.isArray(value)) { add(field, 'Must be an array'); return; }
    if (value.length > count) add(field, 'Exceeds ' + count + ' items');
    value.forEach((item, index) => text(item, field + '[' + index + ']', true, length));
  };
  let manifest, compat, selection; const icons = new Map();
  try {
    const local = validate(root); for (const message of local.errors) add('package', message);
    const read = relative => JSON.parse(fs.readFileSync(path.join(root, common.PLUGIN, relative), 'utf8').replace(/^\uFEFF/, ''));
    manifest = read('plugin.json'); compat = read('.codex-plugin/plugin.json'); selection = selectConfiguration(manifest, compat);
    for (const [label, value] of [['portable', manifest], ['compatibility', compat]]) {
      text(value.name, label + '.name', true, 64); text(value.version, label + '.version', true, 128); text(value.description, label + '.description', true, 4000, false);
      if (typeof value.name === 'string' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.name)) add(label + '.name', 'Use lowercase letters, numbers and single hyphens');
      author(value.author, label + '.author', label === 'compatibility'); list(value.keywords, label + '.keywords', false, 25, 120);
    }
    for (const [label, settings] of [['selected', selection.selected], ['compatibility', selection.compatibility]]) {
      if (settings.requires_local_executor !== true) add(label + '.requires_local_executor', 'OPC Team requires the boolean true for desktop execution');
      const ui = settings.interface;
      if (!record(ui)) { add(label + '.interface', 'Interface object is required'); continue; }
      const prefix = label + '.interface.';
      text(ui.displayName, prefix + 'displayName', true, 30); text(ui.shortDescription, prefix + 'shortDescription', true, 30);
      text(ui.longDescription, prefix + 'longDescription', profile === 'public', 4000, false);
      text(ui.developerName, prefix + 'developerName', profile === 'public', 80); text(ui.category, prefix + 'category', true, 120);
      list(ui.capabilities, prefix + 'capabilities', true, 20, 120);
      if (ui.defaultPrompt !== undefined) list(typeof ui.defaultPrompt === 'string' ? [ui.defaultPrompt] : ui.defaultPrompt, prefix + 'defaultPrompt', false, 3, 128);
      for (const key of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) https(ui[key], prefix + key, 1024);
      for (const key of ['brandColor', 'brandColorDark']) if (ui[key] !== undefined && (typeof ui[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(ui[key]))) add(prefix + key, 'Must use #RRGGBB');
      for (const key of ['composerIcon', 'logo', 'composerIconDark', 'logoDark']) {
        const value = ui[key], required = key === 'composerIcon' || key === 'logo';
        if (value === undefined) { if (required) add(prefix + key, 'Packaged icon is required'); continue; }
        try {
          common.assert(typeof value === 'string' && value.startsWith('./'), 'Icon must use a ./ package-relative path');
          const relative = common.portable(value.slice(2));
          common.assert(relative === 'assets/opc-team.svg', 'Only the original assets/opc-team.svg is approved by this package whitelist');
          if (!icons.has(relative)) {
            const file = common.safeOutput(path.join(root, common.PLUGIN, relative)), info = fs.lstatSync(file);
            common.assert(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'Icon must be an ordinary unlinked file');
            icons.set(relative, inspectSvg(fs.readFileSync(file)));
          }
        } catch (error) { add(prefix + key, error.message); }
      }
      const publication = settings.publication;
      if (publication !== undefined) {
        if (!record(publication)) add(label + '.publication', 'Must be an object');
        else {
          text(publication.release_notes, label + '.publication.release_notes', false, undefined, false);
          const translations = publication.translations;
          if (translations !== undefined && translations !== null) {
            if (!record(translations)) add(label + '.publication.translations', 'Must be a locale map');
            else for (const [locale, translation] of Object.entries(translations)) {
              const field = label + '.publication.translations.' + locale;
              if (!locale.trim() || !record(translation)) { add(field, 'Each nonempty locale must contain a translation object'); continue; }
              text(translation.subtitle, field + '.subtitle', false, 30); text(translation.description, field + '.description', false, 4000, false);
            }
          }
        }
      }
    }
    for (const [label, object] of [['portable', manifest], ['compatibility', compat], ['selected', selection.selected], ['compatibility.extensions.com.openai', compat.extensions?.['com.openai']]]) {
      if (!record(object)) continue;
      for (const key of ['hooks', 'apps', 'mcpServers']) if (Object.hasOwn(object, key)) add(label + '.' + key, 'This skills-only public package must not declare ' + key);
    }
  } catch (error) { add('package', error.message); }
  return { schemaVersion: 1, check: 'OPC Team Codex/public metadata readiness; not official review or publishing approval', profile,
    passed: errors.length === 0, status: errors.length ? 'not-ready' : 'ready-for-submission-checks', name: manifest?.name, version: manifest?.version,
    configurationSource: selection?.source, icons: [...icons.keys()], errors };
}
function main(argv) {
  if (argv.length === 1 && argv[0] === '--help') return console.log('node scripts/validate-submission.cjs [--root WORKSPACE] [--profile public|codex]');
  let root = common.ROOT, profile = 'public'; const seen = new Set();
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index], value = argv[index + 1];
    common.assert((key === '--root' || key === '--profile') && value && !value.startsWith('--') && !seen.has(key), 'Unknown, duplicate or incomplete submission arguments');
    seen.add(key); if (key === '--root') root = path.resolve(value); else profile = value;
  }
  const result = validateSubmission(root, { profile }); console.log(JSON.stringify(result, null, 2)); if (!result.passed) process.exitCode = 1; return result;
}
module.exports = { inspectSvg, validateSubmission, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
