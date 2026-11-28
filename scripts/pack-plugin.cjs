#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const common = require('./plugin-files.cjs');
const { build } = require('./build-plugin.cjs');
function crc32(bytes) { let crc = 0xffffffff; for (const byte of bytes) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; }
function zip(entries) {
  const local = [], central = [], names = new Set(); let offset = 0;
  for (const entry of entries) {
    const portable = common.portable(entry.path), key = portable.normalize('NFC').toLowerCase(); common.assert(!names.has(key), 'Duplicate or case-colliding archive name'); names.add(key);
    const name = Buffer.from(portable, 'utf8'), bytes = entry.bytes, checksum = crc32(bytes); common.assert(bytes.length < 0xffffffff && offset < 0xffffffff, 'ZIP64 is not supported');
    const header = Buffer.alloc(30); header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6); header.writeUInt16LE(0x21, 12); header.writeUInt32LE(checksum, 14); header.writeUInt32LE(bytes.length, 18); header.writeUInt32LE(bytes.length, 22); header.writeUInt16LE(name.length, 26); local.push(header, name, bytes);
    const index = Buffer.alloc(46); index.writeUInt32LE(0x02014b50); index.writeUInt16LE(20, 4); index.writeUInt16LE(20, 6); index.writeUInt16LE(0x800, 8); index.writeUInt16LE(0x21, 14); index.writeUInt32LE(checksum, 16); index.writeUInt32LE(bytes.length, 20); index.writeUInt32LE(bytes.length, 24); index.writeUInt16LE(name.length, 28); index.writeUInt32LE(offset, 42); central.push(index, name); offset += header.length + name.length + bytes.length;
  }
  common.assert(entries.length <= 65535, 'ZIP has too many entries'); const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16); return Buffer.concat([...local, directory, end]);
}
function pack(options = {}) {
  const root = path.resolve(options.root || common.ROOT), built = build({ root, ...(options.buildDir ? { outDir: options.buildDir } : {}) });
  const output = common.safeOutput(options.output || path.join(root, 'dist', 'opc-team-' + built.version + '.zip')); common.assert(!common.inside(path.join(root, common.PLUGIN), output), 'Archive may not be written into plugin source');
  const entries = common.walk(built.output).map(file => ({ path: 'opc-team/' + file.path, bytes: fs.readFileSync(file.absolute) })); const bytes = zip(entries), sha256 = common.sha256(bytes); fs.mkdirSync(path.dirname(output), { recursive: true });
  const checksum = common.safeOutput(output + '.sha256'), text = sha256 + '  ' + path.basename(output) + '\n';
  if (fs.existsSync(output)) common.assert(common.sha256(fs.readFileSync(output)) === sha256, 'Archive already exists with different content; use a new version or output');
  if (fs.existsSync(checksum)) common.assert(fs.readFileSync(checksum, 'utf8') === text, 'Checksum sidecar already exists with different content');
  if (!fs.existsSync(output)) fs.writeFileSync(output, bytes, { flag: 'wx' });
  if (!fs.existsSync(checksum)) fs.writeFileSync(checksum, text, { flag: 'wx' });
  return { action: 'packed', name: built.name, version: built.version, output, checksum, sha256, files: entries.length, bytes: bytes.length };
}
function main(argv) { if (argv.includes('--help')) return console.log('node scripts/pack-plugin.cjs [--output FILE.zip]'); common.assert(argv.length === 0 || (argv.length === 2 && argv[0] === '--output'), 'Unknown pack arguments'); const result = pack(argv.length ? { output: argv[1] } : {}); console.log(JSON.stringify(result, null, 2)); return result; }
module.exports = { pack, zip, crc32, main };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
