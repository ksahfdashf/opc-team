'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const cp = require('node:child_process'), crypto = require('node:crypto');
test('doctor requires all relay modules and remains read only when a module is missing', () => {
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporaryRoot, 'opc-doctor-relay-')), plugin = path.join(root, 'plugin');
  fs.cpSync(path.resolve(__dirname, '../../plugins/opc-team'), plugin, { recursive: true });
  const runtime = path.join(plugin, 'skills/opc-team/scripts');
  const run = () => cp.spawnSync(process.execPath, [path.join(runtime, 'opc-doctor.cjs'), '--json'], {
    cwd: root, encoding: 'utf8', shell: false, windowsHide: true, timeout: 15000 });
  function snapshot() {
    const result = {};
    function visit(dir) { for (const name of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, name), info = fs.lstatSync(file);
      if (info.isDirectory()) visit(file);
      else result[path.relative(root, file)] = { mtimeMs: info.mtimeMs,
        sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') };
    } }
    visit(root); return result;
  }
  try {
    const ready = run(); assert.ifError(ready.error); assert.equal(ready.status, 0, ready.stderr);
    assert.equal(JSON.parse(ready.stdout).runtimeReady, true);
    for (const name of ['opc-relay.cjs', 'opc-relay-control.cjs', 'opc-relay-runtime.cjs']) {
      const file = path.join(runtime, name), original = fs.readFileSync(file);
      fs.unlinkSync(file);
      const before = snapshot(), missing = run(); assert.ifError(missing.error); assert.equal(missing.status, 1);
      const report = JSON.parse(missing.stdout); assert.equal(report.runtimeReady, false);
      assert.ok(report.files.some(item => item.path.endsWith('/' + name) && !item.present));
      assert.equal(report.host.pluginLoaded, null); assert.equal(report.host.multiAgentAvailable, null);
      assert.deepEqual(snapshot(), before);
      fs.writeFileSync(file, original);
    }
  } finally {
    assert.equal(path.dirname(root), temporaryRoot); assert.ok(path.basename(root).startsWith('opc-doctor-relay-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
