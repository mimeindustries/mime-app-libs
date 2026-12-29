#!/usr/bin/env node
// Builds the browser UI that the robots' WiFi firmware serves.
//
// Targets:
//   mearm-wifi   MeArm WiFi (https://github.com/mimeindustries/MeArm-Wifi, examples/MeArm-WiFi)
//   mirobot      Mirobot v3 (https://github.com/mimeindustries/mirobot-arduino, examples/firmware-v3)
//
// Output (default dist/<target>/, or the folder given with --out):
//   web.h   the main page, favicon, base.css/js and BuiltinUI.css/js as PROGMEM byte arrays, compiled
//           into the firmware. Replaces web.h in the sketch folder. Starts with a comment giving the
//           build date and time and the commit it was built from.
//   data/   the apps served from the board's filesystem under /a/. Replaces the sketch's data/ folder.
//
// Usage:
//   npm run build:mearm-wifi
//   npm run build:mirobot
//   node tools/build-ui.js <target> [--out <sketch folder>] [--small | --embed]
//
// The filesystem needs to be about 1.5MB. --small makes it fit in 1MB on a Pico W, by leaving out the checking of
// JavaScript programs while they're being typed, and Blockly's sounds.
//
// --embed puts everything in web.h, so there's no data/ folder and the board doesn't need a filesystem. That's for
// boards with space for a 1.6MB sketch: a Pico W, or a Pico 2 W. It doesn't fit on an ESP8266.

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { minify } = require('terser');
const sass = require('sass');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');

// ---------------------------------------------------------------------------------------------------------------
// What goes where. Each JS bundle is the listed files joined in order, so later files can use globals from
// earlier ones (and from base.js, which every page loads first).
//
// The two robots share everything except their device library and the robot-specific parts of each app,
// which are named in a target's settings below. The start-up code for each app (the init() that index.html
// calls) is in src/<target>/apps/.

const TARGETS = {
  'mearm-wifi': {
    dir: 'mearm-wifi',
    device: 'device-libs/mearm.js',
    // The joint sliders in the header (ranges come from the firmware's getLimits)
    baseJs: ['app-framework/menus/nouislider.js', 'app-framework/menus/MeArmControlMenu.js'],
    baseScss: ['mearm-wifi/theme/base.scss'],
    builtinScss: ['mearm-wifi/theme/builtin.scss'],
    editorScss: ['mearm-wifi/theme/editor.scss'],
    blockly: ['blockly/mearm-blockly.js', 'blockly/mearm-blocks.js'],
    snap: 'snap/mearm-snap.js',
    builtin: [],
    python: ['python/mearm.py', 'python/_mearm.js'],
    apps: [
      { name: 'calibrate.js.gz', js: ['calibrate/joint-maths.js', 'mearm-wifi/apps/calibrate.js'] },
      { name: 'calibrate.css.gz', scss: ['calibrate/calibrate-mearm.scss'] },
      { name: 'roboto.woff2', copy: 'mearm-wifi/theme/roboto.woff2' }
    ]
  },
  mirobot: {
    dir: 'mirobot',
    device: 'device-libs/mirobot.js',
    // The simulator that draws what Mirobot would do
    baseJs: ['app-framework/paper.js', 'app-framework/menus/MirobotSimMenu.js'],
    baseScss: ['app-framework/menus/MirobotSimMenu.scss'],
    builtinScss: [],
    editorScss: [],
    blockly: ['blockly/mirobot-blockly.js', 'blockly/mirobot-blocks.js'],
    snap: 'snap/mirobot-snap.js',
    // Shows what a program will draw next to it
    builtin: ['builtin-ui/Preview.js'],
    python: ['python/mirobot.py', 'python/_mirobot.js'],
    apps: [
      { name: 'point-click.js.gz', js: ['point-click/turtle.js', 'mirobot/apps/point-click.js'] },
      { name: 'point-click.css.gz', scss: ['point-click/main.css'] },
      { name: 'remote.js.gz', js: ['remote/remote.js', 'mirobot/apps/remote.js'] },
      { name: 'remote.css.gz', scss: ['remote/main.scss'] },
      { name: 'svg-draw.js.gz', js: [
        'svg-draw/en.js',
        'svg-draw/converter.js',
        'svg-draw/importer.js',
        'svg-draw/drawings.js',
        'svg-draw/SvgDraw.js',
        'mirobot/apps/svg-draw.js'
      ]},
      { name: 'svg-draw.css.gz', scss: ['svg-draw/main.css'] },
      { name: 'calibrate.js.gz', js: ['calibrate/calibration-maths.js', 'mirobot/apps/calibrate.js'] },
      { name: 'calibrate.css.gz', scss: ['calibrate/calibrate.scss'] }
    ]
  }
};

// Files compiled into the firmware via web.h. Served by the board's web server at these paths.
function firmwareFiles(t) {
  return [
    { name: '/index.html', mime: 'text/html', html: t.dir + '/index.html' },
    { name: '/favicon.ico', mime: 'image/x-icon', copy: 'general/favicon.ico' },
    { name: '/base.css.gz', mime: 'text/css', scss: [
      'app-framework/nouislider.scss',
      'app-framework/main.scss',
      ...t.baseScss
    ]},
    { name: '/base.js.gz', mime: 'application/javascript', js: [
      'general/polyfills.min.js',
      'app-framework/l10n.js',
      'app-framework/en.js',
      'general/base.js',
      'device-libs/mimedevice.js',
      t.device,
      'app-framework/menus/nanomodal.min.js',
      'app-framework/menus/MainMenu.js',
      'app-framework/menus/FullscreenMenu.js',
      'app-framework/menus/SaveMenu.js',
      'app-framework/menus/ConfigMenu.js',
      ...t.baseJs,
      'app-framework/menus/ConnMenu.js',
      'app-framework/menus/AppsMenu.js',
      'app-framework/FileSaver.min.js',
      'app-framework/persist.js',
      'app-framework/mime-conn.js'
    ]},
    { name: '/BuiltinUI.css.gz', mime: 'text/css', scss: ['builtin-ui/BuiltinUI.scss', ...t.builtinScss] },
    { name: '/BuiltinUI.js.gz', mime: 'application/javascript', js: [
      'builtin-ui/DraggableList.js',
      ...t.builtin,
      'builtin-ui/BuiltinUI.js',
      t.dir + '/apps/builtin.js'
    ]}
  ];
}

// Files for the board's filesystem (the sketch's data/ folder). Served at /a/<name> without the .gz.
function dataFiles(t) {
  return [
    { name: 'apps.json', copy: t.dir + '/apps.json' },

    // Apps listed in apps.json, loaded by index.html as /a/<id>.js
    { name: 'blockly.js.gz', js: [
      'blockly/13.5.1/blockly_compressed.js',
      'blockly/13.5.1/blocks_compressed.js',
      'blockly/13.5.1/javascript_compressed.js',
      'blockly/13.5.1/msg/en.js',
      ...t.blockly,
      t.dir + '/apps/blockly.js'
    ]},
    { name: 'javascript.js.gz', js: [t.dir + '/apps/javascript.js'] },
    { name: 'python.js.gz', js: [
      'python/skulpt/1.2.0/skulpt.min.js',
      { pythonLibrary: 'python/skulpt/1.2.0/skulpt-stdlib.js', modules: t.python },
      'python/runner.js',
      t.dir + '/apps/python.js'
    ]},
    { name: 'snap.js.gz', js: [
      // locale.js replaces functions in morphic.js, so it has to come after it
      ...[
        'morphic', 'locale', 'symbols', 'widgets', 'blocks', 'threads', 'objects', 'scenes', 'gui', 'paint', 'lists', 'byob',
        'tables', 'sketch', 'video', 'maps', 'extensions', 'xml', 'store', 'cloud', 'api', 'embroider', 'sha512'
      ].map((f) => 'snap/12.4.6/' + f + '.js'),
      'snap/robot-snap.js',
      t.snap,
      t.dir + '/apps/snap.js'
    ]},
    ...t.apps,

    // Shared by the JavaScript and Python apps
    { name: 'editor.js.gz', js: [
      'editor/ace/1.45.2/ace.js',
      'editor/ace/1.45.2/theme-xcode.js',
      'editor/ace/1.45.2/ext-searchbox.js',
      'editor/editor.js'
    ]},
    { name: 'editor.css.gz', scss: ['editor/editor.scss', ...t.editorScss] },
    { name: 'js-mode.js.gz', js: ['editor/ace/1.45.2/mode-javascript.js'] },
    ...small ? [] : [{ name: 'worker-javascript.js.gz', js: ['editor/ace/1.45.2/worker-javascript.js'] }],
    { name: 'py-mode.js.gz', js: ['editor/ace/1.45.2/mode-python.js'] },

    // Blockly media
    ...['sprites.svg', ...small ? [] : ['click.mp3', 'delete.mp3', 'disconnect.mp3', 'drop.mp3'], 'handopen.cur', 'handclosed.cur', 'handdelete.cur',
      'delete-icon.svg', 'foldout-icon.svg', 'resize-handle.svg']
      .map((f) => ({ name: 'bm/' + f, copy: 'blockly/13.5.1/media/' + f }))
  ];
}

// Files that are already minified are joined as they are.
const PREMINIFIED = /(\.min\.js|_compressed\.js)$|\/ace\/|skulpt-stdlib/;

const TERSER_OPTIONS = {
  // Each file is a plain script whose top-level names are shared with the other files, so they must not be
  // renamed. keep_fnames/keep_classnames because Snap! and the device libs look things up by function name.
  compress: { passes: 1 },
  mangle: true,
  keep_fnames: true,
  keep_classnames: true,
  format: { comments: false }
};

// Snap!'s copyright notices are kept
const SNAP_TERSER_OPTIONS = { ...TERSER_OPTIONS, format: { comments: /copyright/i } };

// ---------------------------------------------------------------------------------------------------------------

const args = process.argv.slice(2);
const targetName = args[0];
const target = TARGETS[targetName];
if (!target) {
  console.error('Usage: node tools/build-ui.js <' + Object.keys(TARGETS).join('|') + '> [--out <folder>] [--small] [--embed]');
  process.exit(1);
}
const small = args.includes('--small');
const embed = args.includes('--embed');
const outIndex = args.indexOf('--out');
const customOut = outIndex !== -1;
if (customOut && !args[outIndex + 1]) {
  console.error('--out needs a folder');
  process.exit(1);
}
const OUT = customOut ? path.resolve(args[outIndex + 1]) : path.join(ROOT, 'dist', targetName);

const srcPath = (rel) => path.join(SRC, rel);
const read = (rel) => fs.readFileSync(srcPath(rel));

// Python's library, with the robot's module and without the parts that can't be used here
function pythonLibrary({ pythonLibrary, modules }) {
  const src = read(pythonLibrary).toString('utf8');
  const files = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1)).files;
  for (const name of Object.keys(files)) {
    if (/^raise NotImplementedError/.test(files[name]) ||
      /^src\/lib\/(test|pythonds|webgl|unittest|turtle|processing|image|document|webbrowser|antigravity|urllib)\b/.test(name)) delete files[name];
  }
  for (const rel of modules) files['src/lib/' + path.basename(rel)] = read(rel).toString('utf8');
  return 'Sk.builtinFiles = ' + JSON.stringify({ files }) + ';';
}

async function buildJs(files) {
  const parts = [];
  for (const rel of files) {
    if (rel.pythonLibrary) {
      parts.push(pythonLibrary(rel));
      continue;
    }
    const code = read(rel).toString('utf8');
    if (PREMINIFIED.test(rel)) {
      parts.push(code);
      continue;
    }
    try {
      const result = await minify({ [rel]: code }, rel.startsWith('snap/') ? SNAP_TERSER_OPTIONS : TERSER_OPTIONS);
      parts.push(result.code);
    } catch (e) {
      throw new Error('Minifying ' + rel + ' failed: ' + e.message + (e.line ? ' (line ' + e.line + ')' : ''));
    }
  }
  // The semicolon guards against a file that doesn't end in one, and the newline before it against a file that
  // ends in a line comment
  return Buffer.from(parts.join('\n;\n') + '\n', 'utf8');
}

function buildCss(files) {
  const css = files.map((rel) => sass.compile(srcPath(rel), {
    style: 'compressed',
    loadPaths: [path.dirname(srcPath(rel))],
    silenceDeprecations: ['import', 'global-builtin', 'slash-div'],
    quietDeps: true
  }).css
    // url(inline:logo.png) puts a picture in the CSS, so that it isn't another file to get from the robot
    .replace(/url\(inline:([\w.-]+)\)/g, (match, name) =>
      'url(data:' + MIME_TYPES[path.extname(name)] + ';base64,' + read(path.join(path.dirname(rel), name)).toString('base64') + ')')
    // Sass puts a byte order mark at the start if there's anything that isn't ASCII, which breaks the first rule when
    // it's after another file. The reset in main.scss has always been broken by it, and the pages are designed around
    // that, so it's only taken off MeArm's own files
    .replace(/^\uFEFF/, rel.startsWith('mearm-wifi/') ? '' : '\uFEFF'));
  return Buffer.from(css.join('\n'), 'utf8');
}

async function buildHtml(rel) {
  let html = read(rel).toString('utf8');
  // Scripts that are part of the page
  for (const [comment, file] of html.matchAll(/\/\* include (\S+) \*\//g)) {
    const { code } = await minify(read(file).toString('utf8'), TERSER_OPTIONS);
    html = html.replace(comment, () => code);
  }
  // Strip the indentation between tags. The inline script is left as written.
  return Buffer.from(html.replace(/>\s*\n\s*</g, '><'), 'utf8');
}

async function build(entry) {
  let content;
  if (entry.js) content = await buildJs(entry.js);
  else if (entry.scss) content = buildCss(entry.scss);
  else if (entry.html) content = await buildHtml(entry.html);
  else content = read(entry.copy);

  if (entry.name.endsWith('.gz')) {
    content = zlib.gzipSync(content, { level: 9 });
  }
  return content;
}

// Which commit of this repository the build came from, e.g. "master @ 1a2b3c4 (with uncommitted changes)"
function sourceVersion() {
  const git = (args) => execSync('git ' + args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    const branch = git('rev-parse --abbrev-ref HEAD');
    const commit = git('rev-parse --short HEAD');
    const dirty = git('status --porcelain -- src tools') !== '';
    return branch + ' @ ' + commit + (dirty ? ' (with uncommitted changes)' : '');
  } catch (e) {
    return 'unknown (not a git checkout)';
  }
}

// A comment at the top of web.h saying when and from what it was built, so it's easy to check which UI
// a sketch is about to compile in.
function buildInfo(builtAt) {
  const local = builtAt.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'long' });
  const utc = builtAt.toISOString().replace(/\.\d+Z$/, 'Z');
  return '// Generated by mime-app-libs tools/build-ui.js. Don\'t edit by hand: rebuild it instead.\n' +
    '//   Built:  ' + local + ' (' + utc + ')\n' +
    '//   Target: ' + targetName + '\n' +
    '//   Source: ' + sourceVersion() + '\n\n';
}

// The type of a file in data/, for when it's served from web.h instead
const MIME_TYPES = {
  '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.mp3': 'audio/mpeg', '.cur': 'image/x-icon',
  '.woff2': 'font/woff2'
};
function embedded(f) {
  const mime = MIME_TYPES[path.extname(f.name.replace(/\.gz$/, ''))];
  if (!mime) throw new Error('No type for ' + f.name);
  return { name: '/a/' + f.name, mime, content: f.content };
}

// Same layout as the web.h shipped with the firmware, which includes it and serves the files from webFiles[].
function webHeader(files, builtAt) {
  const varName = (name) => name.replace(/^\//, '').replace(/[^A-Za-z0-9_]/g, '_');
// No board check: the firmware includes this on every board Marceau supports (ESP32, ESP8266, Pico W and
// Pico 2 W). It used to be wrapped in #ifdef ESP8266, which left every other board without its built-in pages.
  let out = buildInfo(builtAt) + '#include <lib/webFiles.h>\n\n';
  for (const f of files) {
    const bytes = Array.from(f.content, (b) => embed ? b : '0x' + b.toString(16)).join(',');
    out += 'const uint8_t ' + varName(f.name) + '[] PROGMEM = { ' + bytes + ' };\n';
  }
  out += 't_webfiles webFiles[] = {\n';
  out += files.map((f) => '  {.filename = "' + f.name + '", .mime = "' + f.mime + '", .len = ' + f.content.length +
    ', .content = &' + varName(f.name) + '[0]}').join(',\n');
  out += '};\nuint8_t webFileCount = ' + files.length + ';\n';
  return out;
}

const kb = (n) => (n / 1024).toFixed(1).padStart(8) + ' KB';

async function main() {
  if (!customOut) fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  console.log('Building ' + targetName + '\n');
  const firmware = [];
  for (const entry of firmwareFiles(target)) firmware.push({ ...entry, content: await build(entry) });
  const data = [];
  for (const entry of dataFiles(target)) data.push({ ...entry, content: await build(entry) });

  // The page adds this to the addresses of the files. It's made from their contents, so it only changes when they do
  const hash = crypto.createHash('sha256');
  for (const f of [...firmware, ...data]) hash.update(f.name + '\0').update(f.content);
  const version = hash.digest('hex').slice(0, 8);
  for (const f of firmware) {
    if (f.html) f.content = Buffer.from(f.content.toString('utf8').replace(/APPS_VERSION/g, version).replace(/SMALL_BUILD/g, small), 'utf8');
  }

  const list = (title, files) => {
    console.log(title);
    for (const f of files) console.log(kb(f.content.length) + '  ' + f.name);
    console.log(kb(files.reduce((n, f) => n + f.content.length, 0)) + '  total\n');
  };
  const builtAt = new Date();
  fs.writeFileSync(path.join(OUT, 'web.h'), webHeader(embed ? [...firmware, ...data.map(embedded)] : firmware, builtAt));
  list('Firmware files (web.h):', firmware);
  if (!embed) for (const f of data) {
    const dest = path.join(OUT, 'data', f.name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, f.content);
  }
  list(embed ? 'Apps (also in web.h):' : 'Filesystem files (data/):', data);

  console.log('Written to ' + path.relative(process.cwd(), OUT) + '/');
  console.log('web.h built ' + builtAt.toISOString().replace(/\.\d+Z$/, 'Z') + ' from ' + sourceVersion());
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
