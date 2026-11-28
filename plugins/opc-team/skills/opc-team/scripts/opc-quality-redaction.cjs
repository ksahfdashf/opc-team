'use strict';

// Best-effort protection for recognizable credential formats. This is not a
// secret scanner or a replacement for keeping credentials out of command argv.
const crypto = require('node:crypto');
const KEY = '(?:(?:access|refresh|auth|bearer|id|github|gitlab|gh|aws|azure|openai)[_-]?)?token|api[_-]?key|client[_-]?secret|password|passwd|pwd|secret|authorization|proxy[_-]?authorization|cookie|set[_-]?cookie';
const FLAG = new RegExp('^--?(?:' + KEY + ')(?:[=:].*)?$', 'i');
const QUOTED = /"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'/.source;
const MASK = '[REDACTED]';
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

function redactText(value) {
  let text = String(value == null ? '' : value), count = 0;
  const rules = new Set();
  function replace(rule, expression, replacement) {
    text = text.replace(expression, (...args) => { count++; rules.add(rule); return replacement(...args); });
  }
  replace('private-key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g, () => MASK);
  replace('url-userinfo', /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+:[^\s/@]+@/gi, (_, prefix) => prefix + MASK + '@');
  replace('authorization', /\b((?:proxy[-_])?authorization\s*[:=]\s*)(?:(?:Bearer|Basic)\s+)?[^\r\n,;]+/gi, (_, prefix) => prefix + MASK);
  replace('cookie', /\b((?:set[-_])?cookie\s*:\s*)[^\r\n]+/gi, (_, prefix) => prefix + MASK);
  replace('json-credential', new RegExp('(["\'](?:' + KEY + ')["\']\\s*:\\s*)(' + QUOTED + ')', 'gi'), (_, prefix, value) => prefix + value[0] + MASK + value[0]);
  replace('quoted-credential', new RegExp('(\\b(?:' + KEY + ')\\s*[=:]\\s*)(' + QUOTED + ')', 'gi'), (_, prefix, value) => prefix + value[0] + MASK + value[0]);
  replace('credential-assignment', new RegExp('(\\b(?:' + KEY + ')\\s*[=:]\\s*)([^\\s,;\\r\\n&<>]+)', 'gi'), (_, prefix) => prefix + MASK);
  replace('credential-query', new RegExp('([?&](?:' + KEY + ')=)[^&#\\s]+', 'gi'), (_, prefix) => prefix + MASK);
  replace('known-key-format', /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16})\b/g, () => MASK);
  replace('jwt', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, () => MASK);
  return { text, count, rules: [...rules].sort() };
}

function redactCommand(command) {
  let count = 0; const rules = new Set(), indices = new Set();
  const argv = command.map((arg, index) => {
    const result = redactText(arg);
    if (result.count) { indices.add(index); count += result.count; result.rules.forEach(rule => rules.add(rule)); }
    return result.text;
  });
  for (let i = 0; i < command.length; i++) {
    if (!FLAG.test(command[i])) continue;
    indices.add(i); rules.add('credential-argument'); count++;
    const separator = command[i].search(/[=:]/);
    if (separator >= 0) argv[i] = command[i].slice(0, separator + 1) + MASK;
    else if (i + 1 < command.length) { indices.add(i + 1); argv[i + 1] = MASK; i++; }
  }
  return { argv, count, rules: [...rules].sort(), sensitiveIndices: [...indices].sort((a, b) => a - b) };
}

function sanitizeExecution(command, result) {
  const argv = redactCommand(command), stdout = redactText(result.stdout || ''), stderr = redactText(result.stderr || ''), error = redactText(result.error ? String(result.error.message || result.error) : '');
  return {
    command: argv.argv, stdout: stdout.text.slice(-12000), stderr: stderr.text.slice(-12000), error: result.error ? error.text : null,
    outputHashes: { algorithm: 'sha256', scope: result.outputHashes ? 'observed-command-stream' : 'captured-supervisor-output',
      stdout: result.outputHashes ? result.outputHashes.stdout : sha256(String(result.stdout || '')),
      stderr: result.outputHashes ? result.outputHashes.stderr : sha256(String(result.stderr || '')) },
    redaction: { version: 1, applied: argv.count + stdout.count + stderr.count + error.count > 0,
      replacements: argv.count + stdout.count + stderr.count + error.count,
      rules: [...new Set([...argv.rules, ...stdout.rules, ...stderr.rules, ...error.rules])].sort(),
      limitation: 'Recognizable patterns only; arbitrary or encoded secrets may not be detected.' }
  };
}

module.exports = { redactText, redactCommand, sanitizeExecution };
