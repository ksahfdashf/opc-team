'use strict';
// Only macOS-owned aliases are normalized. Arbitrary linked evidence remains
// subject to each caller's no-link checks; this is not a generic realpath bypass.
const fs = require('node:fs');
const path = require('node:path');
const SYSTEM_ALIASES = Object.freeze([['/tmp', '/private/tmp'], ['/var', '/private/var'], ['/etc', '/private/etc']]);
function systemPath(absolute, platform = process.platform, probe = fs) {
  if (platform !== 'darwin') return absolute;
  for (const [alias, target] of SYSTEM_ALIASES) {
    if (absolute !== alias && !absolute.startsWith(alias + '/')) continue;
    try {
      if (probe.lstatSync(alias).isSymbolicLink() && probe.realpathSync(alias) === target)
        return target + absolute.slice(alias.length);
    } catch (_) { /* Preserve the ordinary path when its system alias cannot be verified. */ }
  }
  return absolute;
}
function resolve(...segments) { return systemPath(path.resolve(...segments)); }
function unlinkedAncestors(file) {
  const parsed = path.parse(file);
  let current = parsed.root;
  for (const part of file.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) return false;
  }
  return true;
}
function same(left, right) {
  const a = resolve(left), b = resolve(right);
  if (process.platform === 'win32') return a.toLowerCase() === b.toLowerCase();
  if (a === b) return true;
  // A default macOS volume may ignore case, while a case-sensitive volume may
  // contain different files with case-only names. Verify identity, not the OS.
  if (process.platform === 'darwin' && a.toLowerCase() === b.toLowerCase()) {
    try {
      if (!unlinkedAncestors(a) || !unlinkedAncestors(b)) return false;
      const x = fs.statSync(a), y = fs.statSync(b);
      return x.dev === y.dev && x.ino === y.ino;
    } catch (_) { return false; }
  }
  return false;
}
function systemExecutable(kind) {
  let executable;
  if (process.platform === 'win32') {
    if (!['powershell', 'taskkill'].includes(kind)) throw new Error('Unsupported Windows system command');
    const root = process.env.SystemRoot;
    // An absolute environment value alone is not proof of the Windows root:
    // anchor it to ntdll already loaded by this Node process, without spawning.
    if (typeof root !== 'string' || !/^[A-Za-z]:[\\/]/.test(root)) throw new Error('Windows SystemRoot is unavailable or not absolute');
    const canonicalRoot = fs.realpathSync(root);
    const loaded = process.report.getReport().sharedObjects;
    const verified = loaded.some(file => /[\\/]System32[\\/]ntdll\.dll$/i.test(file) && same(fs.realpathSync(path.dirname(path.dirname(file))), canonicalRoot));
    if (!verified) throw new Error('Windows SystemRoot does not match the loaded operating system');
    executable = path.join(canonicalRoot, 'System32', ...(kind === 'powershell' ? ['WindowsPowerShell', 'v1.0', 'powershell.exe'] : ['taskkill.exe']));
  } else {
    if (kind !== 'ps') throw new Error('Unsupported POSIX system command');
    executable = '/bin/ps';
  }
  const info = fs.lstatSync(executable);
  if (!info.isFile() || info.isSymbolicLink() || !unlinkedAncestors(executable) || !same(fs.realpathSync(executable), executable))
    throw new Error('System command is unavailable or traverses a symbolic link: ' + executable);
  return executable;
}
module.exports = { resolve, same, systemPath, systemExecutable };
