#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const inside = (root, file) => { const relative = path.relative(root, file); return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep); };
const blank = text => text.replace(/[^\n]/g, ' ');
function prose(source) {
  const text = source.replace(/<!--[^]*?-->/g, blank);
  let fence = null, frontmatter = false;
  return text.split('\n').map((line, index) => {
    if (index === 0 && /^---\s*$/.test(line)) { frontmatter = true; return blank(line); }
    if (frontmatter) { if (/^---\s*$/.test(line)) frontmatter = false; return blank(line); }
    const match = line.match(/^ {0,3}(\x60{3,}|~{3,})(.*)$/);
    if (fence) {
      if (match && match[1][0] === fence.character && match[1].length >= fence.length && !match[2].trim()) fence = null;
      return blank(line);
    }
    if (match) { fence = { character: match[1][0], length: match[1].length }; return blank(line); }
    return /^(?: {4}|\t)/.test(line) ? blank(line) : line;
  }).join('\n');
}
function withoutInlineCode(text) { return text.replace(/(\x60+)([^]*?)\1(?!\x60)/g, blank); }
function slug(text) {
  const decoded = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, String.fromCharCode(34)).replace(/&#39;/g, String.fromCharCode(39))
    .replace(/&#(?:x([0-9a-f]+)|([0-9]+));/gi, (_, hex, decimal) => String.fromCodePoint(parseInt(hex || decimal, hex ? 16 : 10)))
    .replace(/\\([\\\x60*_{}\[\]()#+.!-])/g, '$1').trim().toLowerCase();
  return [...decoded].filter(character => character === '-' || character === '_' || !/[\p{P}\p{S}\p{C}]/u.test(character)).join('').replace(/\s/g, '-');
}
function anchors(source) {
  const text = prose(source), found = new Set(), used = new Set(), lines = text.split('\n');
  function add(title) {
    const base = slug(title); let value = base, duplicate = 0;
    while (used.has(value)) value = base + '-' + (++duplicate);
    used.add(value); found.add(value);
  }
  for (let index = 0; index < lines.length; index++) {
    const heading = lines[index].match(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (heading) add(heading[1]);
    else if (index && /^ {0,3}(?:=+|-+)\s*$/.test(lines[index]) && lines[index - 1].trim()) add(lines[index - 1].trim());
  }
  for (const match of text.matchAll(/<(?:a|[a-z][a-z0-9]*)\b[^>]*\b(?:id|name)\s*=\s*["']([^"']+)["'][^>]*>/gi)) found.add(match[1]);
  return found;
}
function destinations(source) {
  const text = withoutInlineCode(prose(source)), result = [];
  const lineAt = index => text.slice(0, index).split('\n').length;
  for (let index = 0; index < text.length; index++) {
    if (text[index] !== ']' || text[index + 1] !== '(' || text[index - 1] === '\\') continue;
    let end = index + 2, depth = 1;
    for (; end < text.length && depth; end++) {
      if (text[end] === '\\') { end++; continue; }
      if (text[end] === '(') depth++;
      else if (text[end] === ')') depth--;
    }
    if (depth) continue;
    const value = text.slice(index + 2, end - 1).trim();
    const target = value.startsWith('<') ? value.slice(1, value.indexOf('>')) : (value.match(/^(?:\\.|[^\s])+/) || [''])[0];
    result.push({ target: target.replace(/\\([ ()])/g, '$1'), line: lineAt(index) });
    index = end - 1;
  }
  for (const match of text.matchAll(/^ {0,3}\[[^\]\n]+\]:\s*(<[^>]+>|\S+)/gm)) result.push({ target: match[1].replace(/^<|>$/g, ''), line: lineAt(match.index) });
  return result;
}
function documents(root) {
  const found = [];
  function walk(directory) {
    if (!fs.existsSync(directory)) return;
    if (fs.lstatSync(directory).isSymbolicLink()) throw Error('Documentation paths may not traverse symbolic links: ' + directory);
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw Error('Documentation paths may not traverse symbolic links: ' + file);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && /\.md$/i.test(file)) found.push(file);
    }
  }
  for (const name of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'SUPPORT.md', 'CODE_OF_CONDUCT.md', 'THIRD_PARTY_NOTICES.md']) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    const info = fs.lstatSync(file);
    if (info.isSymbolicLink() || !info.isFile()) throw Error('Community documentation must be an ordinary file: ' + name);
    found.push(file);
  }
  walk(path.join(root, 'docs')); walk(path.join(root, '.github')); walk(path.join(root, 'plugins/opc-team/skills'));
  return found;
}
function validateDocs(input = ROOT) {
  const root = fs.realpathSync(path.resolve(input)), files = documents(root), errors = [], cache = new Map();
  let localLinks = 0, anchorsChecked = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const link of destinations(source)) {
      const target = link.target;
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) continue;
      localLinks++;
      try {
        const separator = target.indexOf('#'), name = decodeURIComponent(separator < 0 ? target : target.slice(0, separator));
        const fragment = separator < 0 ? '' : decodeURIComponent(target.slice(separator + 1));
        const resolved = name ? (name.startsWith('/') ? path.resolve(root, '.' + name) : path.resolve(path.dirname(file), name)) : file;
        if (!inside(root, resolved) || !fs.existsSync(resolved) || !inside(root, fs.realpathSync(resolved))) throw Error('Local link is missing or escapes the repository');
        if (fragment && /\.md$/i.test(resolved)) {
          if (!cache.has(resolved)) cache.set(resolved, anchors(fs.readFileSync(resolved, 'utf8')));
          anchorsChecked++;
          if (!cache.get(resolved).has(fragment)) throw Error('Markdown heading or explicit anchor does not exist');
        }
      } catch (error) { errors.push({ file: path.relative(root, file).split(path.sep).join('/'), line: link.line, target, message: error.message }); }
    }
  }
  return { check: 'README, community, GitHub, docs and skill Markdown local links and heading anchors', passed: errors.length === 0, files: files.length, localLinks, anchorsChecked, errors };
}
function main(argv) {
  if (argv.length === 1 && argv[0] === '--help') return console.log('node scripts/validate-docs.cjs [--root WORKSPACE]');
  if (argv.length && (argv.length !== 2 || argv[0] !== '--root')) throw Error('Unknown documentation validator arguments');
  const result = validateDocs(argv.length ? argv[1] : ROOT);
  console.log(JSON.stringify(result, null, 2)); if (!result.passed) process.exitCode = 1; return result;
}
module.exports = { prose, slug, anchors, destinations, documents, validateDocs, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
