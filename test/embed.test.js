// Building everything into web.h, for boards without a filesystem
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {readFiles} = require('./support.js');

test('--embed has the same files as the normal build', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'embed-'));
  try {
    const [normal, embed] = [[], ['--embed']].map((options, i) => {
      const out = path.join(folder, String(i));
      execFileSync('node', [path.join(__dirname, '../tools/build-ui.js'), 'mearm-wifi', '--out', out, ...options], {stdio: ['ignore', 'ignore', 'pipe']});
      return out;
    });
    assert.ok(!fs.existsSync(path.join(embed, 'data')));
    const a = readFiles(normal), b = readFiles(embed);
    assert.ok(a.size > 20 && b.has('/a/blockly.js.gz'));
    assert.deepStrictEqual([...b.keys()].sort(), [...a.keys()].sort());
    for(const [name, content] of a) assert.ok(content.equals(b.get(name)), name);
    const header = fs.readFileSync(path.join(embed, 'web.h'), 'utf8');
    // The sizes and types that the firmware sends
    assert.strictEqual(Number(header.match(/webFileCount = (\d+)/)[1]), b.size);
    for(const [, name, mime, length] of header.matchAll(/\.filename = "([^"]+)", \.mime = "([^"]+)", \.len = (\d+)/g)){
      assert.strictEqual(Number(length), b.get(name).length, name);
      if(/\.js(\.gz)?$/.test(name)) assert.strictEqual(mime, 'application/javascript', name);
    }
  } finally {
    fs.rmSync(folder, {recursive: true, force: true});
  }
});
