// Serves the pages in the same way as the robots do, and opens them in a browser
const {test, before, after} = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const Robot = require('./robot.js');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// Wait for something to become true
const until = async (what, check, ms = 8000) => {
  for(const end = Date.now() + ms; Date.now() < end; await wait(20)) if(await check()) return;
  assert.fail('Timed out waiting for ' + what);
};

const types = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg'};

// The files in web.h, which are part of the firmware, and the ones in the data folder
const readFiles = dist => {
  const files = new Map(), header = fs.readFileSync(path.join(dist, 'web.h'), 'utf8'), contents = {};
  for(const [, name, bytes] of header.matchAll(/const uint8_t (\w+)\[\] PROGMEM = \{ ([^}]*) \};/g)) contents[name] = Buffer.from(bytes.split(',').map(Number));
  for(const [, file, name] of header.matchAll(/\.filename = "([^"]+)".*?&(\w+)\[0\]/g)) files.set(file, contents[name]);
  const data = path.join(dist, 'data');
  if(!fs.existsSync(data)) return files; // built with --embed
  for(const f of fs.readdirSync(data, {withFileTypes: true, recursive: true})){
    if(f.isFile()) files.set('/a/' + path.relative(data, path.join(f.parentPath, f.name)), fs.readFileSync(path.join(f.parentPath, f.name)));
  }
  return files;
};

// Mirobot can save drawings
const drawings = new Map();
const handleDrawings = (req, res, url) => {
  const name = url.searchParams.get('name'), body = [];
  const reply = (code, text) => { res.writeHead(code, {'Cache-Control': 'no-store', 'Content-Type': 'text/plain'}); res.end(text ?? (code === 200 ? 'OK' : 'Error')); };
  req.on('data', d => body.push(d));
  req.on('end', () => {
    const svg = Buffer.concat(body).toString();
    if(req.method === 'GET' && name === null) return reply(200, JSON.stringify([...drawings].map(([name, svg]) => ({name, size: Buffer.byteLength(svg)}))));
    if(!name || Buffer.byteLength(name) > 27) return reply(400);
    if(req.method === 'PUT') return Buffer.byteLength(svg) > 102400 ? reply(413) : (drawings.set(name, svg), reply(200));
    if(!drawings.has(name)) return reply(404);
    if(req.method === 'GET') return reply(200, drawings.get(name));
    drawings.delete(name);
    reply(200);
  });
};

const serve = target => {
  // Built separately, so that this doesn't change what's in dist
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), target + '-'));
  let server, chrome, files;
  // Set these to the number of times that a file should get cut off part way through, like the robots do when they run out of memory
  const cuts = {}, requests = [];

  before(async () => {
    execFileSync('node', [path.join(__dirname, '../tools/build-ui.js'), target, '--out', dist], {stdio: ['ignore', 'ignore', 'pipe']});
    files = readFiles(dist);
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost'), name = url.pathname === '/' ? '/index.html' : url.pathname;
      requests.push(req.url);
      if(name === '/drawings') return handleDrawings(req, res, url);
      const zipped = !files.has(name) && files.has(name + '.gz'), file = files.get(zipped ? name + '.gz' : name);
      if(!file){ res.writeHead(404); return res.end(); }
      res.writeHead(200, {'Content-Length': file.length, 'Content-Type': types[path.extname(name)] || 'application/octet-stream', ...(zipped && {'Content-Encoding': 'gzip'})});
      if(!(cuts[name] > 0)) return res.end(file);
      cuts[name]--;
      res.write(file.subarray(0, file.length * 0.7));
      setTimeout(() => res.destroy(), 100);
    });
    await new Promise(resolve => server.listen(0, resolve));
    chrome = await chromium.launch();
  });
  after(async () => {
    await chrome?.close();
    server?.closeAllConnections();
    server?.close();
    fs.rmSync(dist, {recursive: true, force: true});
  });

  const address = () => `http://localhost:${server.address().port}/`;
  // Load a page and wait for it to connect. Anything that goes wrong ends up in page.problems
  const open = async (context, name) => {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.problems = [];
    page.dialogs = [];
    page.on('pageerror', e => page.problems.push(e.message));
    page.on('response', r => { if(r.status() >= 400 && !r.url().includes('/drawings')) page.problems.push(r.url()); });
    page.on('request', r => { if(!r.url().startsWith(address()) && !/^(data|blob|ws):/.test(r.url())) page.problems.push(r.url()); });
    page.on('dialog', d => { page.dialogs.push(d.message()); d.accept(); });
    await page.goto(address() + name + '#m=localhost');
    await page.waitForSelector('#conn.connected', {state: 'attached'});
    return page;
  };

  const appTest = (title, name, moveTime, run, setup) => test(title, {timeout: 60000}, async () => {
    const robot = new Robot(moveTime);
    if(setup) setup(robot);
    drawings.clear();
    await robot.start();
    const context = await chrome.newContext({viewport: {width: 1100, height: 900}});
    try {
      const page = await open(context, name);
      await run(page, robot, context);
      assert.deepStrictEqual(page.problems, []);
    } finally {
      await context.close();
      await robot.stop();
    }
  });

  return {open, appTest, address, cuts, requests, dist, browser: {newContext: options => chrome.newContext(options), newPage: () => chrome.newPage()}};
};

// The save menu only shows while the mouse is over it, so click on things in it directly
const menu = (page, name) => page.evaluate(name => {
  [...document.querySelectorAll('#saveMenu li')].find(el => el.textContent.trim().replace(/ \[.*/, '') === name).click();
}, name);
const answer = (page, button) => page.locator('.nanoModal button', {hasText: button}).last().click();
// Open something in the save menu, and lose any changes to the last thing
const openSaved = async (page, name) => {
  await menu(page, name);
  if(await page.locator('.nanoModal button', {hasText: 'OK'}).last().isVisible()) await answer(page, 'OK');
};
const title = page => page.textContent('#save .title');
const showing = async (page, buttons) => await page.isVisible(buttons + ' .pause') ? 'pause' : 'run';

// The part of the robot's filesystem that the data folder needs. Each file uses at least one block and each folder uses two
const spaceNeeded = (dist, block) => fs.readdirSync(path.join(dist, 'data'), {withFileTypes: true, recursive: true})
  .reduce((sum, f) => sum + block * (f.isDirectory() ? 2 : Math.max(1, Math.ceil(fs.statSync(path.join(f.parentPath, f.name)).size / block))), 2 * block);

module.exports = {readFiles, test, assert, fs, path, wait, until, menu, openSaved, answer, title, showing, spaceNeeded, drawings, Robot, serve};
