// Runs Mirobot's pages in a browser with a pretend robot. Run with: npm test
const {test, assert, fs, path, wait, until, menu, openSaved, answer, title, showing, spaceNeeded, drawings, Robot, serve} = require('./support.js');
const {open, appTest, address, browser, cuts, requests, dist} = serve('mirobot');

// Put a program in the save menu, and open it
const openProgram = async (page, name, children) => {
  await page.evaluate(([name, children]) => {
    const block = ([fn, args = {}, children]) => ({fn, parent: !!children, args, children: (children || []).map(block)});
    localStorage['/default/programs/' + name] = JSON.stringify({fn: 'root', parent: true, args: {}, children: children.map(block)});
  }, [name, children]);
  await page.reload();
  await page.waitForSelector('#conn.connected', {state: 'attached'});
  await page.waitForSelector('#saveMenu', {state: 'attached'});
  await openSaved(page, name);
};
const move = (distance, direction = 'forward') => ['move', {direction, distance}], turn = (angle, direction = 'right') => ['turn', {direction, angle}];
const examples = {
  Square: [['repeat', {count: 4}, [move(120), turn(90)]]],
  Star: [['penup'], move(40, 'back'), ['pendown'], ['repeat', {count: 5}, [move(80.5), turn(144, 'left')]], ['beep', {duration: 0.2}]],
  Flower: [['repeat', {count: 6}, [['repeat', {count: 2}, [['repeat', {count: 9}, [move(7), turn(10)]], turn(90)]], turn(60)]]]
};
const openExample = (page, name) => openProgram(page, name, examples[name]);

const travel = commands => {
  let x = 0, y = 0, angle = 0, down = true, drawn = 0;
  for(const command of commands){
    const [name, amount] = command.split(':');
    if(name === 'penup') down = false;
    if(name === 'pendown') down = true;
    if(name === 'left') angle -= Number(amount);
    if(name === 'right') angle += Number(amount);
    if(!/forward|back/.test(name)) continue;
    const distance = Number(amount) * (name === 'back' ? -1 : 1);
    x += Math.sin(angle * Math.PI / 180) * distance;
    y -= Math.cos(angle * Math.PI / 180) * distance;
    if(down) drawn += Math.abs(distance);
  }
  return {x, y, angle, drawn};
};

const previewed = page => page.evaluate(() => {
  const [x, y, angle] = document.querySelector('.preview .robot').getAttribute('transform').match(/-?[\d.]+/g).map(Number);
  const drawn = [...document.querySelectorAll('.preview .pen-down')].reduce((total, line) => total + line.getTotalLength(), 0);
  return {x, y, angle, drawn};
});

appTest('turning the preview off, and the size of the paper', '', 1, async (page, robot) => {
  const preview = page.locator('.editor .preview'), button = '.previewSwitch .onoffswitch-label';
  const width = async selector => (await page.locator(selector).boundingBox()).width;
  await openExample(page, 'Square');
  await page.mouse.move(600, 700);
  const before = await width('.editor .right');
  await page.click(button);
  await preview.waitFor({state: 'hidden'});
  assert.ok(await width('.editor .right') > before * 1.5, 'the program uses the space');
  await page.reload();
  await page.waitForSelector('.editor .right');
  await wait(300);
  assert.ok(!await preview.isVisible(), 'it stays off');
  // Changes made while it's off are there when it's turned back on
  await openExample(page, 'Square');
  await page.click(button);
  await preview.waitFor();
  await until('the square', async () => Math.abs((await previewed(page)).drawn - 480) < 1);

  // The paper is the same in the preview and the simulator
  const sheet = () => page.evaluate(() => { const el = document.querySelector('.preview .sheet'); return el && el.getAttribute('width') + 'x' + el.getAttribute('height'); });
  // The size of the white part of the simulator, in mm, and whether all of it can be seen
  const simulated = () => page.evaluate(() => {
    const turtle = mirobot.sim.turtle, view = turtle.view(), canvas = turtle.canvas, data = turtle.context.getImageData(0, 0, canvas.width, canvas.height).data;
    let left = 1e6, right = 0, top = 1e6, bottom = 0;
    for(let y = 0; y < canvas.height; y++) for(let x = 0; x < canvas.width; x++){
      const i = (y * canvas.width + x) * 4;
      if(data[i] === 255 && data[i + 1] === 255 && data[i + 3] === 255){ left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
    }
    return {width: (right - left) / view.scale, height: (bottom - top) / view.scale, scale: view.scale, inside: left > 0 && top > 0 && right < canvas.width && bottom < canvas.height};
  });
  assert.strictEqual(await sheet(), null);
  await page.mouse.move(600, 700);
  await page.selectOption('.preview .paperControl select', 'A4');
  assert.strictEqual(await sheet(), '210x297');
  await page.click('.preview .paperControl button');
  assert.strictEqual(await sheet(), '297x210');
  await page.click('#sim');
  await page.waitForSelector('#simArea.show');
  assert.strictEqual(await page.inputValue('#simArea select'), 'A4');
  const near = (now, w, h) => assert.ok(now.inside && Math.abs(now.width - w) * now.scale < 3 && Math.abs(now.height - h) * now.scale < 3, JSON.stringify(now));
  near(await simulated(), 297, 210);
  await page.selectOption('#simArea select', 'A3');
  near(await simulated(), 420, 297);
  assert.strictEqual(await sheet(), '420x297');
  await page.click('#simArea .paperControl button');
  near(await simulated(), 297, 420);

  // It's only how it's shown that changes, so Mirobot still goes the same distance
  await page.check('.fastSim');
  await page.click('.editor .run');
  await until('the end', async () => await showing(page, '.editor') === 'run', 30000);
  const end = await page.evaluate(() => mirobot.sim.turtle.robotLoc), planned = await previewed(page);
  assert.ok(Math.hypot(end.x - planned.x, end.y - planned.y) < 0.1, JSON.stringify([end, planned]));
  assert.deepStrictEqual(robot.moves, []);

  await page.reload();
  await until('the same paper', async () => await sheet() === '297x420');
  await page.evaluate(() => Paper.set(''));
  assert.strictEqual(await sheet(), null);
  assert.strictEqual(await page.evaluate(() => mirobot.sim.turtle.view().scale), 1);
});

test('the preview is only shown where it fits', {timeout: 60000}, async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(address());
    await page.waitForSelector('.editor .preview', {state: 'attached'});
    for(const [width, height, shown] of [[1280, 720, true], [1024, 768, true], [768, 1024, false], [390, 664, false], [750, 342, false]]){
      await page.setViewportSize({width, height});
      await wait(200);
      const boxes = await page.evaluate(() => ['.left', '.right', '.preview'].map(s => document.querySelector('.editor ' + s)).filter(el => el.offsetParent).map(el => { const b = el.getBoundingClientRect(); return [b.left, b.right, b.bottom]; }));
      assert.strictEqual(boxes.length, shown ? 3 : 2, 'at ' + width);
      // No big gaps, and nothing off the edge
      if(width > 640) for(let i = 1; i < boxes.length; i++) assert.ok(Math.abs(boxes[i][0] - boxes[i - 1][1] - 16) < 1, `gap at ${width}`);
      if(shown) assert.ok(Math.abs(width - boxes.at(-1)[1] - 10) < 1, 'right edge at ' + width);
      assert.ok(height < 400 || boxes[1][2] <= height, 'bottom at ' + width);
    }
  } finally {
    await context.close();
  }
});

const programs = {
  javascript: 'for(var i = 1; i <= 8; i++) mirobot.forward(i);',
  python: 'from mirobot import Mirobot\nmirobot = Mirobot()\nfor i in range(1, 9):\n    mirobot.forward(i)\n'
};

for(const name of ['javascript', 'python', 'blockly']) appTest(`running, pausing and stopping ${name}`, '?' + name, 200, async (page, robot) => {
  if(name === 'blockly') await page.evaluate(() => {
    const block = n => `<block type="mirobot_move"><field name="DIRECTION">forward</field><value name="DISTANCE"><block type="math_number"><field name="NUM">${n}</field></block></value>${n < 8 ? `<next>${block(n + 1)}</next>` : ''}</block>`;
    Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(`<xml>${block(1)}</xml>`), Blockly.getMainWorkspace());
  });
  else await page.evaluate(program => ace.edit('editor').setValue(program), programs[name]);
  const bar = '#controlBar', all = [1, 2, 3, 4, 5, 6, 7, 8].map(n => 'forward:' + n);
  await page.click(bar + ' .run');
  await until('some moves', () => robot.moves.length > 2);
  assert.strictEqual(await showing(page, bar), 'pause');
  await page.click(bar + ' .pause');
  await until('pause', () => robot.paused);
  const count = robot.moves.length;
  await wait(600);
  assert.strictEqual(robot.moves.length, count, 'pause holds');
  assert.strictEqual(await showing(page, bar), 'run');
  await page.click(bar + ' .run');
  await until('the end', () => robot.finished.length === 8);
  await until('the run button', async () => await showing(page, bar) === 'run');
  assert.deepStrictEqual(robot.moves, all, 'everything runs once');

  robot.received.length = 0;
  await page.click(bar + ' .run');
  await until('some moves', () => robot.moves.length > 1);
  await page.click(bar + ' .pause');
  await page.click(bar + ' .stop');
  await until('stop', () => robot.commands.at(-1) === 'stop');
  await wait(500);
  assert.strictEqual(robot.commands.at(-1), 'stop', 'nothing is sent after stopping');
  robot.received.length = 0;
  await page.click(bar + ' .run');
  await until('it to start again', () => robot.moves.length > 1);
  assert.deepStrictEqual(robot.moves.slice(0, 2), all.slice(0, 2));
});

const runProgram = async (page, program) => {
  await page.evaluate(program => { document.querySelector('#console pre').textContent = ''; ace.edit('editor').setValue(program, 1); }, program);
  await page.click('#controlBar .run');
};

const printed = page => page.textContent('#console pre');

appTest('running up to date Python', '?python', 5, async (page, robot) => {
  await page.waitForSelector('#controlBar.ready');
  const start = 'from mirobot import Mirobot\nmirobot = Mirobot()\n';
  for(const [program, output] of [
    ['print(5 / 2, 5 // 2)', '2.5 2\n'],
    ['print("a", end="")\nprint("b")\nprint()\nprint("c")', 'ab\n\nc\n'],
    ['x = 3\nprint(f"x is {x}")', 'x is 3\n'],
    ['def double(n: int) -> int:\n    return n * 2\nprint(double(4))', '8\n'],
    ['print("<b>bold</b> 1 < 2")', '<b>bold</b> 1 < 2\n'],
    ['import math, random, time, datetime, collections, itertools, string, re, copy, operator\nprint(math.sqrt(16), random.randint(2, 2))', '4.0 2\n'],
    ['print(1)\nfoo()', "1\nNameError: name 'foo' is not defined on line 2\n"],
    ['print(1)\nexit()\nprint(2)', '1\n'],
    ['x = = 2', 'SyntaxError: bad input on line 1\n'],
    ['import turtle', 'ImportError: No module named turtle on line 1\n'],
    [start + 'print(mirobot.collideState() == "left")', 'New Mirobot\nTrue\n'],
    // Quick enough even though it can be stopped
    ['n = 0\nfor i in range(100000):\n    n += i\nprint(n)', '4999950000\n']
  ]){
    await runProgram(page, program);
    await until(program, async () => await showing(page, '#controlBar') === 'run' && await printed(page) !== '', 5000);
    assert.strictEqual(await printed(page), output);
  }
  // Decimals mustn't be lost, or shapes don't join up
  robot.received.length = 0;
  await runProgram(page, start + 'for i in range(2):\n    mirobot.forward(100 / 3)\n    mirobot.left(360 / 7)');
  await until('the moves', () => robot.moves.length === 4);
  assert.deepStrictEqual(robot.moves.map(m => Number(m.split(':')[1]).toFixed(3)), ['33.333', '51.429', '33.333', '51.429']);

  // Arcs
  await until('the end', async () => await showing(page, '#controlBar') === 'run');
  robot.received.length = 0;
  await runProgram(page, start + 'mirobot.arc(90, 50)\nmirobot.arc(360 / 7, -50.5)\nmirobot.forward(1)');
  await until('the arcs', () => robot.moves.includes('forward:1'));
  const arcs = robot.received.filter(m => m.cmd === 'arc').map(m => m.arg);
  assert.deepStrictEqual(arcs, [[90, 50], [360 / 7, -50.5]]);

  // Programs saved from the old version still work, in the same way
  await until('the end', async () => await showing(page, '#controlBar') === 'run');
  await runProgram(page, 'print "hi", 5 / 2');
  await until('the old program', async () => (await printed(page)).endsWith('\nhi 2\n'));
  assert.match(await printed(page), /Python 2/);

  // Asking for something
  await runProgram(page, 'name = input("Your <name>?")\nprint("Hello " + name)');
  await page.fill('#inputModal input', 'Sam');
  assert.strictEqual(await page.textContent('#inputModal p'), 'Your <name>?');
  await answer(page, 'OK');
  await until('the answer', async () => await printed(page) === 'Hello Sam\n');
});

appTest('stopping Python', '?python', 5, async (page, robot) => {
  await page.waitForSelector('#controlBar.ready');
  const start = 'from mirobot import Mirobot\nimport time\nmirobot = Mirobot()\n';
  // A loop that never ends doesn't stop the page working
  await runProgram(page, 'while True:\n    pass');
  await wait(300);
  await page.click('#controlBar .stop', {timeout: 3000});
  assert.strictEqual(await showing(page, '#controlBar'), 'run');
  // Something that's waiting doesn't carry on later, even if another program is started
  await runProgram(page, start + 'time.sleep(1)\nmirobot.forward(99)\nprint("late")');
  await wait(300);
  await page.click('#controlBar .stop');
  robot.received.length = 0;
  await runProgram(page, start + 'time.sleep(1.5)\nmirobot.forward(5)');
  await wait(1100);
  assert.strictEqual(await showing(page, '#controlBar'), 'pause');
  await until('the end', async () => await showing(page, '#controlBar') === 'run');
  assert.deepStrictEqual(robot.moves, ['forward:5']);
  assert.ok(!(await printed(page)).includes('late'));
});

for(const name of ['javascript', 'python']) test(`the ${name} editor`, {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport: {width: 1280, height: 720}});
  try {
    const page = await context.newPage();
    const failed = [], errors = [];
    page.on('response', res => { if(res.status() >= 400) failed.push(res.url()); });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(address() + `?${name}`);
    await page.waitForSelector('.ace_content');
    const size = () => page.evaluate(() => getComputedStyle(document.querySelector('.ace_content')).fontSize);
    assert.strictEqual(await size(), '18px');
    await page.setViewportSize({width: 390, height: 700});
    await until('smaller text', async () => await size() === '16px');
    await page.setViewportSize({width: 1280, height: 720});
    if(name === 'javascript'){
      const marks = () => page.evaluate(() => ace.edit('editor').session.getAnnotations().map(a => [a.type, a.row]));
      // The example and newer Javascript are fine, and mistakes are pointed out
      await wait(1000);
      assert.deepStrictEqual(await marks(), []);
      await page.evaluate(() => ace.edit('editor').setValue('const go = async (n = 1) => {\n  await mirobot?.forward(`${n}`)\n}\n', 1));
      await wait(1000);
      assert.deepStrictEqual(await marks(), []);
      await page.evaluate(() => ace.edit('editor').setValue('arty.forward(100);\n', 1));
      await until('the wrong name', async () => (await marks()).some(([type, row]) => type === 'warning' && row === 0));
      await page.evaluate(() => ace.edit('editor').setValue('mirobot.forward(100);\nmirobot.left(90;\n', 1));
      await until('the mistake', async () => (await marks()).some(([type, row]) => type === 'error' && row === 1));
    }
    // The help is about the right language
    await page.click('#helpButton');
    const help = await page.textContent('#help');
    assert.ok(help.includes(name === 'python' ? 'Mirobot with Python' : 'Mirobot with Javascript') && help.includes('mirobot.arc(90, 50)'), help);
    assert.strictEqual(help.includes('Python 3.7'), name === 'python');
    await page.click('#helpButton');
    // The output is in front of the line numbers, and on the screen
    await page.setViewportSize({width: 390, height: 700});
    await page.click('#console .showButton');
    assert.ok(await page.evaluate(() => {
      const el = document.querySelector('#console pre'), box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && document.elementFromPoint(box.left + 8, box.top + 20) === el;
    }));
    await page.click('#console .hideButton');
    // Searching, and keys for things which aren't included
    await page.click('.ace_content');
    for(const key of ['F1', 'Control+,', 'Control+l', 'Control+f']) await page.keyboard.press(key);
    await page.waitForSelector('.ace_search');
    await wait(300);
    assert.deepStrictEqual(failed, []);
    assert.deepStrictEqual(errors, []);
  } finally {
    await context.close();
  }
});

appTest('two browsers at once', '?javascript', 50, async (page, robot, context) => {
  const other = await open(context, '?javascript');
  const run = (page, program) => page.evaluate(program => {
    ace.edit('editor').setValue(program);
    document.querySelector('#controlBar .run').click();
  }, program);
  await run(page, 'for(var i = 1; i <= 5; i++) mirobot.forward(i); mirobot.send({cmd: "dance"}); mirobot.forward(6);');
  await run(other, 'for(var i = 1; i <= 4; i++) mirobot.back(i);');
  await until('both to finish', () => robot.finished.length === 10, 20000);
  assert.deepStrictEqual(robot.finished.filter(m => m.startsWith('forward')), [1, 2, 3, 4, 5, 6].map(n => 'forward:' + n));
  assert.deepStrictEqual(robot.finished.filter(m => m.startsWith('back')), [1, 2, 3, 4].map(n => 'back:' + n));
});

for(const [name, width, height] of [['phone', 320, 568], ['sideways phone', 700, 360], ['tablet', 768, 1024], ['computer', 1280, 720]]){
  test(`menus fit on the screen of a ${name}`, async () => {
    const mobile = name !== 'computer';
    const context = await browser.newContext({viewport: {width, height}, isMobile: mobile, hasTouch: mobile});
    // The simulator remembers its size, which could be from a bigger screen
    await context.addInitScript(() => { localStorage['mirobot-simulate-width'] = localStorage['mirobot-simulate-height'] = 2000; });
    const page = await context.newPage();
    try {
      for(const app of ['', '?python', '?calibrate']){
        await page.goto(address() + app);
        await page.waitForLoadState('networkidle');
        const problems = await page.evaluate(async () => {
          const problems = [], width = document.documentElement.clientWidth;
          const inside = (name, el, top) => {
            const box = el.getBoundingClientRect();
            if(box.left < 0 || box.top < top || box.right > width || box.bottom > innerHeight) problems.push(`${name} ${JSON.stringify(box)}`);
          };
          const programs = document.querySelector('#progs');
          for(let i = 0; programs && i < 40; i++) programs.insertAdjacentHTML('beforeend', '<li>A program with a long name</li>');
          for(const menu of document.querySelectorAll('#menu .menuItem')){
            if(!menu.offsetParent) continue;
            inside(menu.id + ' icon', menu, 0);
            const wrapper = menu.querySelector('.wrapper');
            if(!wrapper) continue;
            menu.dispatchEvent(new MouseEvent('mouseup', {bubbles: true}));
            if(!wrapper.offsetParent) problems.push(menu.id + ' did not open');
            inside(menu.id + ' menu', wrapper, menu.getBoundingClientRect().bottom - 1);
            menu.classList.remove('show');
          }
          inside('simulator', document.querySelector('#simArea'), 0);
          const help = document.querySelector('#helpButton');
          if(help) inside('help button', help, document.querySelector('#header').getBoundingClientRect().bottom);
          if(document.documentElement.scrollWidth > screen.width) problems.push('the page is too wide');
          return problems;
        });
        assert.deepStrictEqual(problems, [], app);
      }
    } finally {
      await context.close();
    }
  });
}

const blockly = page => ({
  // The shadow blocks which hold the numbers are left out
  blocks: () => page.evaluate(() => Blockly.getMainWorkspace().getAllBlocks().filter(b => !b.isShadow()).map(b => b.type).sort()),
  open: async name => {
    await page.locator('.blocklyToolboxCategory', {hasText: name}).click();
    await wait(100);
  },
  // The left edge of a block, which doesn't have any fields on it
  edge: (where, type) => page.evaluate(([where, type]) => {
    const main = Blockly.getMainWorkspace(), space = where === 'menu' ? main.getFlyout().getWorkspace() : main;
    const box = space.getAllBlocks().find(b => b.type === type).pathObject.svgPath.getBoundingClientRect();
    return {x: box.left + 4, y: box.top + box.height / 2, left: box.left, top: box.top, height: box.height, bottom: box.bottom};
  }, [where, type]),
  number: (type, input) => page.evaluate(([type, input]) => {
    const block = Blockly.getMainWorkspace().getAllBlocks().find(b => b.type === type);
    const box = block.getInputTargetBlock(input).getField('NUM').getSvgRoot().getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  }, [type, input])
});

appTest('dragging blocks in Blockly', '?blockly', 5, async (page, robot) => {
  const {blocks, open, edge, number} = blockly(page);
  const drag = async (from, to) => {
    await page.mouse.move(from.x - 3, from.y);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, {steps: 10});
    await page.mouse.move(to.x + 1, to.y);
    await page.mouse.up();
    await wait(50);
  };
  await open('Mirobot');
  await drag(await edge('menu', 'mirobot_move'), {x: 500, y: 300});
  assert.deepStrictEqual(await blocks(), ['mirobot_move']);
  // Join one onto the bottom of it
  const move = await edge('main', 'mirobot_move');
  await open('Mirobot');
  await drag(await edge('menu', 'mirobot_turn'), {x: move.x + 6, y: move.bottom + move.height / 2 - 4});
  assert.deepStrictEqual(await blocks(), ['mirobot_move', 'mirobot_turn']);
  assert.strictEqual(await page.evaluate(() => Blockly.getMainWorkspace().getTopBlocks().length), 1);
  // One from each of the other categories
  for(const [i, [name, type]] of [['Logic', 'controls_if'], ['Loops', 'controls_whileUntil'], ['Math', 'math_arithmetic'], ['Lists', 'lists_create_empty'], ['Functions', 'procedures_defnoreturn']].entries()){
    const before = (await blocks()).length;
    await open(name);
    await drag(await edge('menu', type), {x: 780 + i % 2 * 60, y: 190 + i * 110});
    assert.strictEqual((await blocks()).length, before + 1, name);
  }
  // Change a number
  await page.mouse.click(...await number('mirobot_move', 'DISTANCE'));
  await page.keyboard.press('Control+a');
  await page.keyboard.type('55');
  await page.keyboard.press('Enter');
  // Make a variable
  await open('Variables');
  await page.locator('.blocklyFlyoutButton').first().click();
  await page.keyboard.type('size');
  await page.keyboard.press('Enter');
  await until('the variable', () => page.evaluate(() => Blockly.getMainWorkspace().getVariableMap().getAllVariables().some(v => v.getName() === 'size')));
  await page.keyboard.press('Escape');
  // Put one in the bin
  const count = (await blocks()).length;
  const bin = await page.evaluate(() => { const r = document.querySelector('.blocklyTrash').getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; });
  await drag(await edge('main', 'controls_if'), bin);
  await wait(200);
  assert.strictEqual((await blocks()).length, count - 1, 'the bin');
  await page.evaluate(() => Blockly.getMainWorkspace().getTopBlocks().filter(b => b.type !== 'mirobot_move').forEach(b => b.dispose()));
  await page.click('#controlBar .run');
  await until('it to run', () => robot.moves.length === 2);
  assert.deepStrictEqual(robot.moves, ['forward:55', 'left:90']);
  // Saving it and opening it again
  await menu(page, 'Save as...');
  await page.fill('#saveAsModal input', 'mine');
  await answer(page, 'Save');
  const saved = await page.evaluate(() => Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(Blockly.getMainWorkspace())));
  await page.reload();
  await page.waitForSelector('#conn.connected', {state: 'attached'});
  await page.waitForSelector('#saveMenu', {state: 'attached'});
  if(!(await blocks()).length) await menu(page, 'mine');
  await until('the program', async () => (await blocks()).length === 2);
  assert.strictEqual(await page.evaluate(() => Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(Blockly.getMainWorkspace()))), saved);
});

appTest('programs from the older version of Blockly', '?blockly', 3, async (page, robot) => {
  const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
  await page.waitForSelector('#saveMenu', {state: 'attached'});
  await page.setInputFiles('#uploader', path.join(__dirname, 'fixtures', 'old-blockly.xml'));
  await until('the program', () => page.evaluate(() => Blockly.getMainWorkspace().getAllBlocks().length > 100));
  const missing = await page.evaluate(() => {
    const used = Blockly.getMainWorkspace().getAllBlocks().map(b => b.type);
    return [...document.querySelectorAll('#toolbox block')].map(b => b.getAttribute('type')).filter(type => type !== 'mirobot_beep' && !used.includes(type));
  });
  assert.deepStrictEqual(missing, []);
  const expected = JSON.parse(fixture('old-blockly.json'));
  await page.click('#controlBar .run');
  await until('it to finish', () => robot.finished.length >= expected.length);
  assert.deepStrictEqual(robot.moves, expected);
});

const snapProgram = async (page, count) => {
  await page.waitForFunction(() => document.querySelector('#world').width > 400);
  return page.evaluate(async count => {
    if(!window.snapWorld){
      const cycle = WorldMorph.prototype.doOneCycle;
      await new Promise(resolve => { WorldMorph.prototype.doOneCycle = function(){ window.snapWorld = this; cycle.call(this); resolve(); }; });
      window.ide = snapWorld.children.find(m => m instanceof IDE_Morph);
    }
    const scripts = ide.currentSprite.scripts;
    scripts.children.slice().forEach(block => block.destroy());
    let previous;
    for(let i = 0; i < count; i++){
      const block = SpriteMorph.prototype.blockForSelector(i % 2 ? 'mirobotLeft' : 'mirobotForward', true);
      if(previous) previous.nextBlock(block);
      else { scripts.add(block); window.program = block; }
      previous = block;
    }
    program.setPosition(scripts.topLeft().add(new Point(20, 20)));
    program.changed();
    const slot = program.inputs()[0].center();
    return {x: program.left() + 6, y: program.top() + 8, slot: [slot.x, slot.y]};
  }, count);
};

const snapRunning = page => page.evaluate(() => ide.stage.threads.processes.filter(p => p.isRunning()).length);

const snapPalette = async page => {
  await snapProgram(page, 1);
  return page.evaluate(() => {
    ide.currentSprite.scripts.children.slice().forEach(block => block.destroy());
    ide.categories.buttons.find(b => b.category === 'mirobot').mouseClickLeft();
    const block = ide.palette.contents.children.find(m => m.selector === 'mirobotForward');
    return {x: block.left() + 6, y: block.top() + 8, names: ide.palette.contents.children.map(m => m.selector).filter(s => /^mirobot/.test(s))};
  });
};

const snapBlocks = page => page.evaluate(() => ide.currentSprite.scripts.children.filter(m => m instanceof BlockMorph).map(b => b.selector));

appTest('dragging blocks in Snap', '?snap', 5, async (page, robot) => {
  const {x, y, names} = await snapPalette(page);
  assert.deepStrictEqual(names, ['mirobotForward', 'mirobotBack', 'mirobotLeft', 'mirobotRight', 'mirobotStop', 'mirobotPenup', 'mirobotPendown', 'mirobotBeep',
    'mirobotBumpSensor', 'mirobotLineSensor', 'mirobotBumpEvent', 'mirobotLineEvent']);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(500, 500, {steps: 10});
  await page.mouse.up();
  await until('the block', async () => (await snapBlocks(page)).length === 1);
  const at = await page.evaluate(() => { const b = ide.currentSprite.scripts.children.find(m => m instanceof BlockMorph); return [b.left() + 6, b.top() + 8]; });
  assert.ok(Math.abs(at[0] - 500) < 15 && Math.abs(at[1] - 500) < 15, 'dropped at ' + at);
  await wait(300);
  await page.mouse.click(...at);
  await until('Mirobot to move', () => robot.moves.length === 1);
  assert.deepStrictEqual(robot.moves, ['forward:100']);
  // Programs which have been opened can be moved as well
  await page.waitForSelector('#saveMenu', {state: 'attached'});
  await page.setInputFiles('#uploader', path.join(__dirname, 'fixtures', 'old-snap.xml'));
  const top = () => page.evaluate(() => { const b = ide.currentSprite.scripts.children.find(m => m instanceof BlockMorph && m.selector === 'receiveGo'); return b && [b.left() + 6, b.top() + 22]; });
  await until('the program', top);
  const before = await top();
  await page.mouse.move(...before);
  await page.mouse.down();
  await page.mouse.move(before[0] + 200, before[1] + 50, {steps: 10});
  await page.mouse.up();
  await until('it to move', async () => { const now = await top(); return now && Math.abs(now[0] - before[0] - 200) < 5; });
});

appTest('programs from the older version of Snap', '?snap', 3, async (page, robot) => {
  const file = name => path.join(__dirname, 'fixtures', name);
  await snapProgram(page, 1);
  await page.waitForSelector('#saveMenu', {state: 'attached'});
  await page.setInputFiles('#uploader', file('old-snap-blocks.xml'));
  await until('the blocks', () => page.evaluate(() => ide.currentSprite.scripts.children.length > 140));
  const missing = await page.evaluate(() => ide.currentSprite.scripts.allChildren()
    .filter(m => m instanceof BlockMorph && (!m.selector || /obsolete/i.test(m.blockSpec + m.selector))).map(m => m.blockSpec));
  assert.deepStrictEqual(missing, []);
  await page.setInputFiles('#uploader', file('old-snap.xml'));
  await until('the program', () => page.evaluate(() => ide.currentSprite.scripts.children.length === 1));
  const expected = JSON.parse(fs.readFileSync(file('old-snap.json'), 'utf8'));
  await page.evaluate(() => ide.runScripts());
  await until('it to finish', () => robot.commands.length >= expected.length);
  await wait(200);
  assert.deepStrictEqual(robot.commands, expected);
});

appTest('keeping a Snap program', '?snap', 5, async page => {
  await snapProgram(page, 3);
  await page.waitForSelector('#saveMenu', {state: 'attached'});
  await menu(page, 'Save as...');
  await page.fill('#saveAsModal input', 'mine');
  await answer(page, 'Save');
  // Saving it again has to give the same thing, because that's how it knows if something has changed
  const same = await page.evaluate(async () => {
    const save = () => ide.serializer.serialize(new Project(ide.scenes, ide.scene));
    const first = save();
    await new Promise(resolve => setTimeout(resolve, 1200));
    return first === save() && first === localStorage.getItem('/snap/programs/mine');
  });
  assert.ok(same);
  await page.reload();
  await page.waitForFunction(() => window.IDE_Morph && document.querySelector('#world'));
  await page.evaluate(() => { delete window.snapWorld; });
  await page.evaluate(async () => {
    const cycle = WorldMorph.prototype.doOneCycle;
    await new Promise(resolve => { WorldMorph.prototype.doOneCycle = function(){ window.snapWorld = this; cycle.call(this); resolve(); }; });
    window.ide = snapWorld.children.find(m => m instanceof IDE_Morph);
  });
  await until('the program', async () => (await snapBlocks(page)).length === 1);
  assert.strictEqual(await page.evaluate(() => ide.getProjectName()), 'mine');
});

test("Snap's menus only use what's on Mirobot", {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport: {width: 1200, height: 800}});
  try {
    const page = await context.newPage(), problems = [];
    page.on('pageerror', e => problems.push(e.message));
    page.on('dialog', d => { problems.push(d.message()); d.accept(); });
    page.on('response', r => { if(r.status() >= 400) problems.push(r.url()); });
    page.on('request', r => { if(!/^(http:\/\/localhost|data:|blob:)/.test(r.url())) problems.push(r.url()); });
    await page.goto(address() + `?snap`);
    await snapProgram(page, 1);
    const labels = await page.evaluate(() => {
      const labels = [];
      for(const name of ['projectMenu', 'settingsMenu', 'snapMenu']){
        ide[name]();
        const menu = snapWorld.children.find(m => m instanceof MenuMorph);
        labels.push(...menu.items.flatMap(item => item[0]).filter(label => typeof label === 'string'));
        menu.destroy();
      }
      return labels;
    });
    assert.ok(labels.includes('Import...') && labels.includes('Language...'), labels.join());
    for(const missing of ['Libraries...', 'Costumes...', 'Backgrounds...', 'Sounds...']) assert.ok(!labels.includes(missing), missing);
    for(const open of ['openProjectsBrowser', 'saveProjectsBrowser']){
      await page.evaluate(open => ide[open](), open);
      await wait(300);
      assert.ok(await page.evaluate(() => { const d = snapWorld.children.find(m => m instanceof ProjectDialogMorph); if(d) d.destroy(); return !!d; }), open);
    }
    await wait(300);
    assert.deepStrictEqual(problems, []);
  } finally {
    await context.close();
  }
});

appTest('stopping a Snap program stops Mirobot', '?snap', 1500, async (page, robot) => {
  const {x, y} = await snapProgram(page, 4);
  const button = await page.evaluate(() => { const c = ide.controlBar.children.find(m => m.action === 'stopAllScripts').center(); return [c.x, c.y]; });
  for(const stop of [() => page.mouse.click(...button), () => page.keyboard.press('Escape')]){
    robot.received = [];
    await page.mouse.click(x, y);
    await until('the first move', () => robot.moves.length === 1);
    await stop();
    await until('Mirobot to stop', () => robot.commands.includes('stop') && !robot.current);
    assert.strictEqual(await snapRunning(page), 0);
    await wait(200);
    assert.deepStrictEqual(robot.commands, ['forward:100', 'stop']);
    // It has to be ready to go again straight away
    await page.mouse.click(x, y);
    await until('it to start again', () => robot.moves.length === 2 && robot.current);
    await stop();
    await until('Mirobot to stop again', () => !robot.current);
    await wait(100);
  }
});

appTest('Snap says when Mirobot is not connected', '?snap', 1500, async (page, robot) => {
  const {x, y} = await snapProgram(page, 2);
  // The message is a picture by the time it's shown, so remember what's in it
  await page.evaluate(() => {
    const bubble = Process.prototype.errorBubble;
    Process.prototype.errorBubble = function(error){ window.snapError = error.message; return bubble.apply(this, arguments); };
  });
  const message = () => page.evaluate(() => snapWorld.allChildren().some(m => m instanceof SpeechBubbleMorph) ? window.snapError : '');
  // While it's moving
  await page.mouse.click(x, y);
  await until('the first move', () => robot.moves.length === 1);
  await robot.stop();
  await until('the program to stop', async () => await snapRunning(page) === 0);
  assert.match(await message(), /Mirobot is not connected/);
  await page.mouse.click(900, 700);
  await until('the message to go', async () => !await message());
  // And before it starts
  await page.mouse.click(x, y);
  await until('the message', async () => /Mirobot is not connected/.test(await message()));
  assert.strictEqual(await snapRunning(page), 0);
  // One click is enough to run it again afterwards
  await page.mouse.click(900, 700);
  await robot.start();
  robot.received = [];
  await until('it to connect again', () => page.evaluate(() => !!mirobot.ready()), 12000);
  await page.mouse.click(x, y);
  await until('it to run', () => robot.moves.length === 1);
});

appTest('typing in Snap', '?snap', 5, async (page, robot, context) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const {slot} = await snapProgram(page, 2);
  const values = () => page.evaluate(() => [program, program.nextBlock()].map(block => block.inputs()[0].evaluate()));
  const paste = async text => {
    await page.evaluate(text => navigator.clipboard.writeText(text), text);
    await page.keyboard.press('Control+v');
    await wait(100);
  };
  await page.mouse.click(...slot);
  await page.keyboard.press('Control+a');
  await paste('77');
  await paste('8 blocks'); // Not a number
  await page.keyboard.press('Tab');
  await page.keyboard.type('456', {delay: 40});
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.type('12', {delay: 40});
  await page.keyboard.press('Enter');
  assert.deepStrictEqual(await values(), [12, 45]);
  await page.mouse.click(...slot);
  await page.keyboard.press('Control+a');
  await paste('77');
  await page.keyboard.press('Enter');
  assert.deepStrictEqual(await values(), [77, 45]);
});

appTest('sensors and the simulator', '?javascript', 5, async page => {
  await page.evaluate(() => {
    ace.edit('editor').setValue('mirobot.collideState(function(s){ console.log("collide " + s); })');
    document.querySelector('#controlBar .run').click();
  });
  await until('the console', async () => (await page.textContent('#console pre')).includes('collide left'));
  const result = await page.evaluate(async () => {
    const run = (cmd, arg) => new Promise(resolve => mirobot[cmd](arg, state => state === 'complete' && resolve()));
    const turtle = mirobot.sim.turtle;
    mirobot.setSimulating(true);
    turtle.init();
    await run('left', 0);
    await run('right', 90);
    await run('forward', 10);
    const position = [turtle.angle, Math.round(turtle.robotLoc.x), Math.round(turtle.robotLoc.y) + 0];
    mirobot.forward(500);
    await new Promise(resolve => setTimeout(resolve, 100));
    mirobot.pause();
    await new Promise(resolve => mirobot.stop(resolve));
    await run('forward', 5); // times out if it's still paused
    return position;
  });
  assert.deepStrictEqual(result, [90, 10, 0]);
});

appTest('point and click', '?point-click', 5, async (page, robot) => {
  const box = await page.locator('.turtle').boundingBox();
  const click = async (x, y, moves) => {
    await page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2 + y);
    await until('the move', () => robot.moves.length === moves);
    await page.waitForTimeout(1000); // while it's drawn on the page
  };
  await click(100, 0, 2);
  await click(100, -100, 4);
  assert.deepStrictEqual(robot.moves, ['right:90', 'forward:100', 'left:90', 'forward:100']);
  // The rounding mustn't add up. These are all in slightly different directions from (100, -100)
  const points = [[37, -37], [-20, -60], [-41, 33], [52, 47], [90, -31], [11, -88]];
  for(const [i, [px, py]] of points.entries()) await click(px, py, 6 + i * 2);
  let x = 0, y = 0, angle = 0;
  for(const move of robot.moves){
    const [name, amount] = move.split(':');
    if(name === 'right') angle += Number(amount);
    if(name === 'left') angle -= Number(amount);
    if(name !== 'forward') continue;
    x += Math.sin(angle * Math.PI / 180) * amount;
    y -= Math.cos(angle * Math.PI / 180) * amount;
  }
  assert.ok(Math.hypot(x - 11, y + 88) < 3, `ended at ${x}, ${y}`);
});

appTest('drawing an SVG', '?svg-draw', 2, async (page, robot) => {
  const status = text => until(text, async () => (await page.textContent('.svgDraw .status')).startsWith(text));
  await page.setInputFiles('.svgDraw .file', {name: 'square.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80"/><circle cx="50" cy="50" r="20"/></svg>')});
  await until('the preview', () => page.isEnabled('.svgDraw .draw'));
  await page.click('.svgDraw .draw');
  await status('Finished');
  assert.ok(robot.moves.filter(m => /forward|arc/.test(m)).length > 5);
  assert.strictEqual(robot.moves.at(-1).split(':')[0] === 'forward', false, 'the pen is lifted at the end');
});

appTest('changing the speed', '?calibrate', 2, async (page, robot) => {
  const select = '#speed select';
  await until('the speed', () => page.isVisible(select));
  assert.strictEqual(await page.inputValue(select), '100');
  await page.selectOption(select, '50');
  await until('it to be saved', () => robot.speed === 50);
  // The time for a drawing takes it into account
  const time = async () => {
    await page.goto(page.url().replace('?calibrate', '?svg-draw'));
    await page.waitForSelector('body #conn.connected');
    await page.setInputFiles('.svgDraw .file', {name: 'square.svg', mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0H10V10H0ZH5V5H0"/></svg>')});
    await page.fill('.svgDraw .size', '1000');
    await page.press('.svgDraw .size', 'Tab');
    await page.waitForTimeout(500);
    return Number((await page.textContent('.svgDraw .info')).match(/(\d+) min/)[1]);
  };
  const slow = await time();
  robot.speed = 100;
  await page.reload();
  const normal = await time();
  assert.ok(Math.abs(slow / normal - 2) < 0.3, `${slow} and ${normal} minutes`);
  // Something that isn't in the list, which was set with a command
  robot.speed = 60;
  await page.goto(page.url().replace('?svg-draw', '?calibrate'));
  await until('the other speed', async () => await page.isVisible(select) && await page.inputValue(select) === '60');
});

for(const [version, decimals] of [['3.1.2', true], ['3.1.1', false]]){
  appTest(`small curves with firmware ${version}`, '?svg-draw', 2, async (page, robot) => {
    await until('the version', () => robot.received.some(m => m.cmd === 'version'));
    await page.waitForTimeout(200);
    await page.setInputFiles('.svgDraw .file', {name: 'curve.svg', mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><path d="M0 0q3 9 9 9t30 40"/></svg>')});
    await until('the preview', () => page.isEnabled('.svgDraw .draw'));
    await page.click('.svgDraw .draw');
    await until('it to finish', async () => (await page.textContent('.svgDraw .status')).startsWith('Finished'), 20000);
    const numbers = robot.received.filter(m => /forward|left|right/.test(m.cmd)).map(m => m.arg);
    assert.ok(numbers.length > 5);
    assert.strictEqual(numbers.some(n => !Number.isInteger(n)), decimals);
  }, robot => { robot.version = version; });
}

appTest('drawing arcs, with the simulator as well', '?svg-draw', 2, async (page, robot) => {
  await until('the version', () => robot.received.some(m => m.cmd === 'version'));
  await page.waitForTimeout(200);
  const draw = async () => {
    robot.received.length = 0;
    await page.click('.svgDraw .draw');
    await until('it to finish', async () => (await page.textContent('.svgDraw .status')).startsWith('Finished'), 40000);
    return robot.received.filter(m => m.cmd === 'arc').map(m => m.arg);
  };
  await page.selectOption('.svgDraw .drawings', 'example:flower');
  await until('the flower', async () => await page.textContent('.svgDraw .fileName') === 'Flower');
  const arcs = await draw();
  assert.ok(arcs.length > 10 && arcs.every(a => a.length === 2 && a[0] > 0 && Number.isFinite(a[1])), JSON.stringify(arcs));

  // The simulator should end up in the place that was planned
  await page.setInputFiles('.svgDraw .file', {name: 'curve.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><path d="M0 0C20-60 40 60 60 0"/></svg>')});
  await until('the curve', async () => await page.textContent('.svgDraw .fileName') === 'curve.svg');
  await page.fill('.svgDraw .size', '40');
  await page.press('.svgDraw .size', 'Tab');
  await page.click('#sim');
  await page.check('.fastSim', {force: true});
  const wanted = await page.evaluate(() => {
    let plan, convert = SvgConverter.convert;
    SvgConverter.convert = function(){ return plan = convert.apply(this, arguments); };
    document.querySelector('.svgDraw .size').dispatchEvent(new Event('change'));
    SvgConverter.convert = convert;
    return plan.positions[plan.positions.length - 1];
  });
  await draw();
  const end = await page.evaluate(() => mirobot.sim.turtle.robotLoc);
  assert.ok(Math.hypot(end.x - wanted.x, end.y - wanted.y) < 0.1, JSON.stringify([end, wanted]));
}, robot => { robot.version = '3.1.2'; });

appTest('the paper in the drawing preview', '?svg-draw', 1, async page => {
  // What's at places on the canvas, in mm from where Mirobot starts. The scale is found from the width of the paper
  const look = () => page.evaluate(() => {
    const canvas = document.querySelector('.svgDraw canvas'), ctx = canvas.getContext('2d');
    // Just off the lines of the grid
    const row = Math.floor(canvas.height / 2) + 12, column = Math.floor(canvas.width / 2) + 12;
    const line = (count, data) => { let first = -1, last = -1; for(let i = 0; i < count; i++) if(data[i * 4] === 255 && data[i * 4 + 1] === 255 && data[i * 4 + 2] === 255){ if(first < 0) first = i; last = i; } return [first, last - first, count]; };
    const across = line(canvas.width, ctx.getImageData(0, row, canvas.width, 1).data), down = line(canvas.height, ctx.getImageData(column, 0, 1, canvas.height).data);
    return {ratio: across[1] / down[1], width: across[1], height: down[1], inside: across[0] > 0 && down[0] > 0 && across[0] + across[1] < across[2] - 1 && down[0] + down[1] < down[2] - 1};
  });
  const near = (now, ratio) => assert.ok(now.inside && Math.abs(now.ratio - ratio) < 0.03, JSON.stringify([now, ratio]));
  const select = '.svgDraw .paperControl select';
  await page.selectOption(select, 'A4');
  near(await look(), 210 / 297);
  await page.click('.svgDraw .paperControl button');
  near(await look(), 297 / 210);
  await page.selectOption('.svgDraw .drawings', 'example:star');
  await until('the star', async () => await page.textContent('.svgDraw .fileName') === 'Star');
  // It fits on the paper so nothing moves, until it's too big and then all of the drawing can be seen
  const before = await look();
  near(before, 297 / 210);
  await page.fill('.svgDraw .size', '600');
  await page.press('.svgDraw .size', 'Tab');
  const bigger = await look();
  assert.ok(bigger.height < before.height * 0.6, JSON.stringify([before, bigger]));
  // The simulator has the same one
  assert.strictEqual(await page.inputValue('#simArea select'), 'A4');
  await page.reload();
  await page.waitForSelector(select);
  assert.strictEqual(await page.inputValue(select), 'A4');
  near(await look(), 297 / 210);
});

appTest('example drawings', '?svg-draw', 2, async (page, robot) => {
  const lines = {};
  for(const name of ['star', 'house', 'flower']){
    await page.selectOption('.svgDraw .drawings', 'example:' + name);
    await until(name, async () => (await page.textContent('.svgDraw .fileName')).toLowerCase() === name);
    assert.ok(await page.isEnabled('.svgDraw .draw'));
    assert.strictEqual(await page.textContent('.svgDraw .skipped'), '');
    robot.received.length = robot.finished.length = 0;
    await page.click('.svgDraw .draw');
    assert.ok(await page.isDisabled('.svgDraw .drawings') && await page.isDisabled('.svgDraw .save'), 'it can\'t be changed while drawing');
    await until('it to finish', async () => (await page.textContent('.svgDraw .status')).startsWith('Finished'), 20000);
    lines[name] = robot.moves.filter(m => m === 'pendown').length;
  }
  assert.deepStrictEqual(lines, {star: 1, house: 6, flower: 7});
});

appTest('saving drawings on Mirobot', '?svg-draw', 2, async (page, robot, context) => {
  drawings.clear();
  const status = text => until(text, async () => (await page.textContent('.svgDraw .status')) === text);
  const names = page => page.$$eval('.svgDraw .drawings option', els => els.map(el => el.value).filter(v => v.startsWith('saved:')));
  let answer = '', asked = '';
  page.removeAllListeners('dialog');
  page.on('dialog', d => { asked = d.message(); return answer === null ? d.dismiss() : d.type() === 'prompt' ? d.accept(answer) : d.accept(); });
  const file = (name, d) => ({name, mimeType: 'image/svg+xml', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${d}</svg>`)});
  const load = async (name, d) => {
    await page.setInputFiles('.svgDraw .file', file(name, d));
    await until(name, async () => await page.textContent('.svgDraw .fileName') === name);
  };
  await until('the list', () => page.isVisible('.svgDraw .save'));
  assert.ok(await page.isDisabled('.svgDraw .save') && await page.isDisabled('.svgDraw .delete'));

  await load('box.svg', '<path d="M0 0H10V10Z"/>');
  answer = 'Zoë\'s "$& box"';
  await page.click('.svgDraw .save');
  await status(`Saved ${answer}`);
  await until('it to be listed', async () => (await names(page)).length === 1);
  assert.match(drawings.get(answer), /M0 0H10V10Z/);

  // It's there in another browser, and looks the same
  const other = await open(context, '?svg-draw');
  await until('the list', async () => (await names(other)).length === 1);
  await other.selectOption('.svgDraw .drawings', 'saved:' + answer);
  await until('it to load', async () => await other.textContent('.svgDraw .fileName') === answer);
  assert.strictEqual(await other.textContent('.svgDraw .info'), await page.textContent('.svgDraw .info'));

  // Replacing it asks first
  await load('other.svg', '<path d="M0 0H5"/>');
  answer = null;
  await page.click('.svgDraw .save');
  assert.strictEqual(drawings.size, 1);
  answer = 'Zoë\'s "$& box"';
  await page.click('.svgDraw .save');
  await status(`Saved ${answer}`);
  assert.match(asked, /already.*replace/);
  assert.match(drawings.get(answer), /M0 0H5/);
  assert.strictEqual(drawings.size, 1);

  // Names that Mirobot can't use are tidied up
  answer = ' a/b\\c with a very long name that goes on ';
  await page.click('.svgDraw .save');
  await status('Saved a b c with a very long name');
  answer = ' / ';
  await page.click('.svgDraw .save');
  await status('It needs a name to be saved');

  await load('big.svg', `<!--${'x'.repeat(102400)}--><path d="M0 0H5"/>`);
  answer = 'big';
  await page.click('.svgDraw .save');
  await until('it to be refused', async () => /too big to save/.test(await page.textContent('.svgDraw .status')));

  // One which has been deleted by another browser
  drawings.delete('a b c with a very long name');
  await page.selectOption('.svgDraw .drawings', 'saved:a b c with a very long name');
  await status('Sorry, that drawing couldn\'t be loaded');
  await until('it to go from the list', async () => (await names(page)).length === 1);

  await page.selectOption('.svgDraw .drawings', {index: 4});
  await until('it to load', () => page.isEnabled('.svgDraw .delete'));
  await page.click('.svgDraw .delete');
  await until('it to be deleted', () => drawings.size === 0);
  await until('the message', async () => /^Deleted/.test(await page.textContent('.svgDraw .status')));
  await until('it to be ready to save again', async () => await page.isDisabled('.svgDraw .delete') && await page.isEnabled('.svgDraw .save'));
  await other.close();

  // Older firmware can't save them
  await context.route('**/drawings', route => route.fulfill({status: 404, body: 'Not Found'}));
  page.problems.length = 0;
  await page.reload();
  await page.waitForLoadState('networkidle');
  assert.ok(!await page.isVisible('.svgDraw .save') && await page.isVisible('.svgDraw .drawings'));
  page.problems.length = 0;
});

appTest('calibrating twice', '?calibrate', 2, async (page, robot) => {
  const shown = (section, step) => page.waitForSelector(`${section} ${step}`, {state: 'visible'});
  await page.waitForSelector('body.connected');
  await page.click('#distance .draw');
  await shown('#distance', '.stepthree');
  await page.fill('#distance .actual', '147');
  await page.click('#distance .calibrate');
  await shown('#distance', '.stepfour');
  const move = robot.moveCal;
  assert.ok(Math.abs(move - 150 / 147) < 0.0001);
  // The first measurement mustn't be used again for the second line
  await page.click('#distance .again');
  await page.click('#distance .draw');
  await shown('#distance', '.stepthree');
  await page.click('#distance .calibrate');
  await wait(100);
  assert.strictEqual(robot.moveCal, move);
  assert.match(await page.textContent('#distance .error'), /check the length/);
  await page.fill('#distance .actual', '150');
  await page.click('#distance .calibrate');
  await shown('#distance', '.stepfour');
  assert.ok(Math.abs(robot.moveCal - move) < 0.0001);

  const draw = async () => {
    await page.click('#turn .drawRight');
    await shown('#turn', '.steptwo');
    await page.click('#turn .drawLeft');
    await shown('#turn', '.stepthree');
  };
  await draw();
  await page.fill('#turn .rightGap', '4');
  await page.fill('#turn .leftGap', '1');
  await page.click('#turn .calibrate');
  await shown('#turn', '.stepfour');
  const {turnCal: turn, balance} = robot;
  assert.ok(turn !== 1 && balance !== 0);
  await page.click('#turn .again');
  await draw();
  await page.click('#turn .calibrate');
  await shown('#turn', '.stepfour');
  assert.ok(Math.abs(robot.turnCal - turn) < 0.0001 && Math.abs(robot.balance - balance) < 0.0001, 'the old gaps are not used again');
});

test('losing the connection while calibrating', {timeout: 60000}, async () => {
  const robot = new Robot(300);
  await robot.start();
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('dialog', d => d.accept());
  try {
    await page.goto(address() + `?calibrate#m=localhost`);
    for(const [section, button, shown] of [['#distance', '.draw', '.draw'], ['#turn', '.drawRight', '.drawRight']]){
      await page.waitForSelector('body.connected', {timeout: 15000});
      await page.click(`${section} ${button}`);
      await until('it to start', () => robot.moves.length > 0);
      assert.ok(!await page.isVisible(`${section} ${shown}`));
      robot.server.clients.forEach(c => c.terminate());
      await page.waitForSelector(`${section} ${shown}`, {state: 'visible'});
      assert.match(await page.textContent(`${section} .error`), /connection.*lost/);
      robot.received.length = 0;
    }
    await page.waitForSelector('body.connected', {timeout: 15000});
    await page.click('#distance .draw');
    await page.waitForSelector('#distance .stepthree', {state: 'visible', timeout: 10000});
    assert.strictEqual(await page.textContent('#distance .error'), '');
  } finally {
    await page.close();
    await robot.stop();
  }
});

appTest('downloads have the right file type', '?python', 5, async (page, robot, context) => {
  for(const [name, type] of [['python', 'py'], ['javascript', 'js'], ['blockly', 'xml'], ['snap', 'xml']]){
    const app = name === 'python' ? page : await open(context, '?' + name);
    await app.waitForSelector('#saveMenu', {state: 'attached'});
    await menu(app, 'Save as...');
    await app.fill('#saveAsModal input', 'mine');
    await answer(app, 'Save');
    const [download] = await Promise.all([app.waitForEvent('download'), menu(app, 'Download current program')]);
    assert.strictEqual(download.suggestedFilename(), `${name}-mine.${type}`);
    assert.ok(fs.statSync(await download.path()).size > 0);
  }
});

appTest('running, pausing and stopping Mirobot UI', '', 300, async (page, robot) => {
  await openExample(page, 'Star');
  await page.click('.editor .run');
  await until('some moves', () => robot.moves.length > 2);
  assert.strictEqual(await showing(page, '.editor'), 'pause');
  await page.click('.editor .pause');
  await until('pause', () => robot.paused);
  const count = robot.moves.length;
  await wait(800);
  assert.strictEqual(robot.moves.length, count, 'pause holds');
  await page.click('.editor .run');
  await until('it to carry on', () => robot.moves.length > count);
  await page.click('.editor .stop');
  await until('stop', () => robot.commands.at(-1) === 'stop');
  await wait(600);
  assert.strictEqual(robot.commands.at(-1), 'stop', 'nothing is sent after stopping');
  assert.strictEqual(await showing(page, '.editor'), 'run');
});

appTest('the preview is what gets drawn', '', 1, async (page, robot) => {
  for(const name of Object.keys(examples)){
    await openExample(page, name);
    await until(name, () => page.evaluate(() => document.querySelectorAll('.preview .pen-down').length > 0));
    await wait(50);
    const shown = await previewed(page);
    robot.received.length = 0;
    await page.click('.editor .run');
    await until('it to start', () => robot.moves.length > 0);
    await until('the end of ' + name, async () => await showing(page, '.editor') === 'run', 20000);
    const real = travel(robot.commands);
    assert.ok(Math.hypot(real.x - shown.x, real.y - shown.y) < 0.1, `${name} ended at ${JSON.stringify([real, shown])}`);
    assert.ok(Math.abs(real.drawn - shown.drawn) < 1, `${name} drew ${JSON.stringify([real, shown])}`);
    if(name === 'Star') assert.strictEqual(robot.moves.at(-1), 'beep:200');
  }
});

appTest('a missing number in Mirobot UI', '', 5, async (page, robot) => {
  await openExample(page, 'Square');
  const distance = page.locator('.editor ol.program [name=distance]');
  await distance.fill('');
  await page.waitForSelector('.preview.waiting');
  await page.click('.editor .run');
  await wait(100);
  assert.deepStrictEqual(robot.moves, []);
  assert.strictEqual(await page.locator('input.invalid').count(), 1);
  await distance.fill('2.5');
  await page.click('.editor .run');
  await until('it to run', () => robot.moves.includes('forward:2.5'));
  assert.strictEqual(await page.locator('.invalid, .waiting').count(), 0);
});

appTest('beeping, and the sensors in Snap', '?snap', 5, async (page, robot) => {
  await snapProgram(page, 1);
  // Make programs from the names of blocks and their inputs
  const run = programs => page.evaluate(programs => {
    const scripts = ide.currentSprite.scripts;
    scripts.children.slice().forEach(block => block.destroy());
    programs.forEach((names, i) => {
      let previous;
      for(const [name, value] of names){
        const block = SpriteMorph.prototype.blockForSelector(name, true);
        if(value !== undefined) block.inputs()[0].setContents(value);
        if(previous) previous.nextBlock(block);
        else { scripts.add(block); block.setPosition(scripts.topLeft().add(new Point(20, 20 + i * 100))); }
        previous = block;
      }
    });
    ide.runScripts();
  }, programs);
  await run([[['receiveGo'], ['mirobotBeep', 0.25], ['mirobotForward', 5]]]);
  await until('the beep', () => robot.finished.length === 2);
  assert.deepStrictEqual(robot.moves, ['beep:250', 'forward:5']);

  assert.deepStrictEqual(await page.evaluate(async () => {
    const values = [];
    for(const name of ['mirobotBumpSensor', 'mirobotLineSensor']){
      const block = SpriteMorph.prototype.blockForSelector(name, true);
      ide.currentSprite.scripts.add(block);
      values.push(await new Promise(resolve => ide.stage.threads.startProcess(block, ide.currentSprite, false, true, resolve)));
      block.destroy();
    }
    return values;
  }), ['left', 12]);

  // Only asks to be told about the sensors that are used
  robot.received.length = 0;
  await run([[['receiveGo'], ['mirobotForward', 1]], [['mirobotBumpEvent'], ['mirobotBack', 20]]]);
  await until('it to listen', () => robot.commands.some(c => c.startsWith('collideNotify')));
  assert.ok(!robot.commands.some(c => c.startsWith('followNotify')));
  await until('the first move', () => robot.finished.includes('forward:1'));
  for(const count of [1, 2]){
    robot.notify('collide', 'left');
    await until('it to back away', () => robot.moves.filter(m => m === 'back:20').length === count);
    await wait(100);
  }
  await page.evaluate(() => ide.stopAllScripts());
  await until('it to stop listening', () => robot.commands.some(c => /^collideNotify:false/.test(c)));
  robot.notify('collide', 'left');
  await wait(200);
  assert.strictEqual(robot.moves.filter(m => m === 'back:20').length, 2);
});

appTest('downloads that get cut off are tried again', '', 2, async (_, robot, context) => {
  const all = ['/base.css', '/base.js', '/a/apps.json', '/a/svg-draw.js', '/a/svg-draw.css'];
  all.forEach(name => { cuts[name] = 1; });
  const page = await context.newPage();
  await page.goto(address() + '?svg-draw#m=localhost');
  await page.waitForSelector('#conn.connected', {state: 'attached', timeout: 20000});
  await page.waitForSelector('.svgDraw .draw', {timeout: 15000});
  await page.waitForSelector('#apps li', {state: 'attached'});
  assert.deepStrictEqual(all.map(name => cuts[name]), all.map(() => 0));
  // It gives up in the end, and says so
  cuts['/base.js'] = 5;
  await page.goto(address() + '?calibrate#m=localhost');
  await page.waitForSelector('#loading button', {timeout: 15000});
  assert.match(await page.textContent('#loading'), /Mirobot is having trouble loading/);
  await page.click('#loading button');
  await page.waitForSelector('#slackStep', {timeout: 15000});
});

appTest('every app loads, with the version in its addresses', '', 2, async (first, robot, context) => {
  await first.waitForSelector('#apps li', {state: 'attached'});
  requests.length = 0;
  for(const name of ['blockly', 'snap', 'python', 'javascript', 'point-click', 'svg-draw', 'remote', 'calibrate']){
    const page = await open(context, '?' + name);
    await page.waitForLoadState('networkidle');
    assert.deepStrictEqual(page.problems, [], name);
    await page.close();
  }
  const files = requests.filter(r => /\.(js|css|json)/.test(r));
  assert.ok(files.length > 20);
  assert.deepStrictEqual(files.filter(r => !/\?v=[0-9a-f]{8}$/.test(r)), []);
});

test('the files fit on Mirobot', () => {
  // 4MB (FS:2MB), with room for the biggest drawing that can be saved and the space that the firmware leaves free
  const used = spaceNeeded(dist, 8192);
  assert.ok(used + 102400 + 32768 <= 2072576, `${used} bytes used`);
});

appTest('beeping in Blockly', '?blockly', 5, async (page, robot) => {
  await page.evaluate(() => Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom('<xml><block type="mirobot_beep"><value name="DURATION"><block type="math_number"><field name="NUM">0.25</field></block></value></block></xml>'), Blockly.getMainWorkspace()));
  await page.click('#controlBar .run');
  await until('the beep', () => robot.finished.length === 1);
  assert.deepStrictEqual(robot.moves, ['beep:250']);
});
