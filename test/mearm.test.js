// Runs MeArm's pages in a browser with a pretend arm. Run with: npm test
const {assert, wait, until, menu, openSaved, answer, showing, spaceNeeded, test, Robot, serve} = require('./support.js');
const {open, appTest, browser, dist} = serve('mearm-wifi');

const programs = {
  javascript: 'for(let i = 1; i <= 8; i++) mearm.moveBaseTo(i);',
  python: 'from mearm import Mearm\nm = Mearm()\nfor i in range(1, 9):\n    m.moveBaseTo(i)\n'
};
for(const name of ['javascript', 'python', 'blockly']) appTest(`running, pausing and stopping ${name}`, '?' + name, 200, async (page, robot) => {
  if(name === 'blockly') await page.evaluate(() => {
    const block = n => `<block type="mearm_moveBaseTo"><value name="ANGLE"><block type="math_number"><field name="NUM">${n}</field></block></value>${n < 8 ? `<next>${block(n + 1)}</next>` : ''}</block>`;
    Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(`<xml>${block(1)}</xml>`), Blockly.getMainWorkspace());
  });
  else await page.evaluate(program => ace.edit('editor').setValue(program), programs[name]);
  const bar = '#controlBar', all = [1, 2, 3, 4, 5, 6, 7, 8].map(n => 'moveBaseTo:' + n);
  await page.click(bar + ' .run');
  await until('some moves', () => robot.moves.length > 2);
  assert.strictEqual(await showing(page, bar), 'pause');
  await page.click(bar + ' .pause');
  await until('pause', () => robot.paused);
  const count = robot.moves.length;
  await wait(600);
  assert.strictEqual(robot.moves.length, count, 'pause holds');
  await page.click(bar + ' .run');
  await until('the end', () => robot.finished.length === 8);
  await until('the run button', async () => await showing(page, bar) === 'run');
  assert.deepStrictEqual(robot.moves, all, 'everything runs once');
  robot.received.length = 0;
  await page.click(bar + ' .run');
  await until('some moves', () => robot.moves.length > 1);
  await page.click(bar + ' .stop');
  await until('stop', () => robot.commands.at(-1) === 'stop');
  await wait(500);
  assert.strictEqual(robot.commands.at(-1), 'stop', 'nothing is sent after stopping');
});

for(const [name, moves] of [['javascript', 12], ['python', 12]]) appTest(`the example ${name} program`, '?' + name, 2, async (page, robot) => {
  await page.waitForSelector('#controlBar.ready');
  await page.click('#controlBar .run');
  await until('the end', () => robot.finished.length === moves);
  assert.deepStrictEqual([robot.moves[0], robot.moves[3]], ['moveRightTo:85', 'openGrip']);
  await page.click('#helpButton');
  const help = await page.textContent('#help');
  assert.ok(help.includes(name === 'python' ? 'MeArm with Python' : 'MeArm with Javascript') && help.includes(name === 'python' ? 'm.openGrip()' : 'mearm.openGrip()'), help);
  assert.strictEqual(help.includes('Python 3.7'), name === 'python');
});

appTest('every block in Blockly', '?blockly', 2, async (page, robot) => {
  // The ones in the toolbox, with the numbers that they start with
  await page.evaluate(() => {
    const blocks = [...document.querySelectorAll('#toolbox category')].find(c => c.getAttribute('name') === 'MeArm').querySelectorAll(':scope > block');
    const join = ([first, ...rest]) => {
      const el = first.cloneNode(true);
      if(rest.length){ const next = document.createElement('next'); next.appendChild(join(rest)); el.appendChild(next); }
      return el;
    };
    const xml = Blockly.utils.xml.createElement('xml');
    xml.innerHTML = join([...blocks]).outerHTML;
    Blockly.Xml.domToWorkspace(xml, Blockly.getMainWorkspace());
  });
  await page.click('#controlBar .run');
  await until('the end', () => robot.finished.length === 6);
  assert.deepStrictEqual(robot.moves, ['moveBaseTo:0', 'moveRightTo:45', 'moveLeftTo:45', 'moveGripTo:90', 'openGrip', 'closeGrip']);
  await until('the run button', async () => await showing(page, '#controlBar') === 'run');
});

appTest('every block in Snap', '?snap', 20, async (page, robot) => {
  await page.waitForFunction(() => document.querySelector('#world').width > 400);
  await page.evaluate(async () => {
    const cycle = WorldMorph.prototype.doOneCycle;
    await new Promise(resolve => { WorldMorph.prototype.doOneCycle = function(){ window.snapWorld = this; cycle.call(this); resolve(); }; });
    window.ide = snapWorld.children.find(m => m instanceof IDE_Morph);
    ide.categories.buttons.find(b => b.category === 'mearm').mouseClickLeft();
    const scripts = ide.currentSprite.scripts;
    let previous = SpriteMorph.prototype.blockForSelector('receiveGo', true);
    scripts.add(previous);
    window.shown = ide.palette.contents.children.map(m => m.selector).filter(s => /^mearm/.test(s));
    shown.forEach((name, i) => {
      const block = SpriteMorph.prototype.blockForSelector(name, true);
      if(block.inputs()[0]) block.inputs()[0].setContents(10 + i);
      previous.nextBlock(block);
      previous = block;
    });
    ide.runScripts();
  });
  await until('the end', () => robot.commands.at(-1) === 'stop');
  assert.deepStrictEqual(robot.moves, ['openGrip', 'closeGrip', 'moveBaseTo:12', 'moveRightTo:13', 'moveLeftTo:14', 'moveGripTo:15']);
  // Saving it
  await page.waitForSelector('#saveMenu', {state: 'attached'});
  await menu(page, 'Save as...');
  await page.fill('#saveAsModal input', 'mine');
  await answer(page, 'Save');
  assert.match(await page.evaluate(() => localStorage['/snap/programs/mine']), /mearmMoveGripTo/);
});

appTest('MeArm UI, and the limits', '', 5, async (page, robot) => {
  await page.evaluate(() => {
    const block = (fn, args = {}, children) => ({fn, parent: !!children, args, children: children || []});
    localStorage['/default/programs/mine'] = JSON.stringify(block('root', {}, [block('repeat', {count: '2'}, [block('move', {servo: 'Right', angle: '30'}), block('opengrip')]), block('closegrip')]));
  });
  await page.reload();
  await page.waitForSelector('#conn.connected', {state: 'attached'});
  await page.waitForSelector('#saveMenu', {state: 'attached'});
  await openSaved(page, 'mine');
  const move = page.locator('.editor ol.program .fn-move');
  await until('the range', async () => await move.locator('.rangeHint').textContent() === '(0 to 80\u00b0)');
  assert.strictEqual(await page.locator('.preview, .previewSwitch').count(), 0, 'nothing to preview');
  await page.click('.editor .run');
  await until('the end', () => robot.finished.length === 5);
  assert.deepStrictEqual(robot.moves, ['moveRightTo:30', 'openGrip', 'moveRightTo:30', 'openGrip', 'closeGrip']);
  await move.locator('[name=angle]').fill('200');
  await move.locator('[name=angle]').press('Tab');
  assert.strictEqual(await move.locator('[name=angle]').inputValue(), '80');
});

const limits = robot => Object.assign(robot.limits, {right: {min: 0, max: 150, travelMin: 0, travelMax: 150}, left: {min: 0, max: 115, travelMin: 0, travelMax: 115}});
// Where each joint really is, on an arm whose servos aren't quite right
const real = {base: {zero: 1545, perDegree: 10.6}, right: {zero: 2440, perDegree: -11.4}, left: {zero: 760, perDegree: 10.9}};
const position = (robot, joint) => (robot.pulse(joint) - real[joint].zero) / real[joint].perDegree;
// Nudge a joint until it's lined up, like somebody would
const lineUp = async (page, robot, joint, angle) => {
  const box = `#${joint}Cal `;
  await page.waitForSelector(box + '.next:enabled');
  for(let i = 0; Math.abs(position(robot, joint) - angle) > 0.26; i++){
    assert.ok(i < 40, 'it never got there');
    const by = angle - position(robot, joint), size = [5, 1, 0.5].find(size => size <= Math.abs(by) + 0.25), count = robot.finished.length;
    await page.click(`${box}.nudge [data-by="${by < 0 ? -size : size}"]`);
    await until('the nudge', () => robot.finished.length > count);
  }
  await page.click(box + '.next');
};

appTest('calibrating every joint', '?calibrate', 5, async (page, robot) => {
  for(const [joint, first, second] of [['base', -45, 45], ['right', 90, 135], ['left', 70, 25]]){
    await page.click(`#${joint}Cal .stepone .start`);
    await lineUp(page, robot, joint, first);
    await until('the second one', () => Math.abs(robot.angles[joint] - second) < 0.1);
    await lineUp(page, robot, joint, second);
    await page.waitForSelector(`#${joint}Cal .done`);
    assert.match(await page.textContent(`#${joint}Cal .result`), /^Saved. It was up to \d\.\d\u00b0 out before/);
  }
  // Now it goes where it's told, including places that weren't lined up
  await page.evaluate(() => new Promise(resolve => mearm.moveJointsTo({base: 10, right: 60, left: 90}, state => state === 'complete' && resolve())));
  for(const [joint, angle] of [['base', 10], ['right', 60], ['left', 90]]) assert.ok(Math.abs(position(robot, joint) - angle) < 1.2, joint + ' ' + position(robot, joint));
  await page.click('#check button');
  await until('the check', () => robot.angles.right === 90 && robot.angles.left === 70 && robot.angles.base === 0);
  await page.click('#reset button');
  await until('the reset', () => robot.calibration.base.zero === 1500);
}, limits);

appTest('clicking quickly while calibrating', '?calibrate', 150, async (page, robot) => {
  await page.click('#baseCal .stepone .start');
  await page.waitForSelector('#baseCal .next:enabled');
  await page.evaluate(() => { for(let i = 0; i < 7; i++) document.querySelector('#baseCal [data-by="1"]').click(); });
  await until('all of them', () => robot.angles.base === -38);
  assert.ok(robot.moves.length <= 4, robot.moves.join());
}, limits);

appTest('problems while calibrating', '?calibrate', 5, async (page, robot) => {
  // Its limits are in the way
  robot.limits.right.max = 95;
  await page.click('#rightCal .stepone .start');
  await page.waitForSelector('#rightCal .next:enabled');
  await page.click('#rightCal .nudge [data-by="5"]');
  await until('it to get there', () => robot.angles.right === 95);
  assert.strictEqual(await page.textContent('#rightCal .error'), '');
  await page.click('#rightCal .nudge [data-by="1"]');
  await until('the message', async () => /limits/.test(await page.textContent('#rightCal .error')));
  // It only got to 95, so this would be a tiny part of a degree for each degree
  await page.click('#rightCal .next');
  await page.waitForFunction(() => /45/.test(document.querySelector('#rightCal .instruction').textContent));
  await page.waitForSelector('#rightCal .next:enabled');
  await page.click('#rightCal .next');
  await until('it to be refused', async () => /too far out/.test(await page.textContent('#rightCal .error')));
  assert.strictEqual(robot.calibration.right.perDegree, -11.11);
  // Cancelling part way through a move
  robot.moveTime = 1000;
  await page.click('#leftCal .stepone .start');
  await until('the move', () => robot.current);
  await page.click('#leftCal .cancel');
  await until('stop', () => robot.commands.at(-1) === 'stop');
  await page.waitForSelector('#leftCal .stepone .start:enabled');
}, limits);

appTest('calibrating with older firmware', '?calibrate', 5, async (page, robot) => {
  await page.waitForSelector('#oldFirmware:not(.hidden)');
  assert.strictEqual(await page.isVisible('#joints'), false);
}, robot => { robot.unsupported = ['getCalibration']; });

for(const [name, width, height] of [['phone', 320, 568], ['sideways phone', 700, 360], ['tablet', 768, 1024], ['computer', 1280, 720]]) test(`menus fit on the screen of a ${name}`, async () => {
  const mobile = name !== 'computer';
  const context = await browser.newContext({viewport: {width, height}, isMobile: mobile, hasTouch: mobile});
  const robot = new Robot(1);
  await robot.start();
  try {
    for(const app of ['', '?python', '?calibrate']){
      const page = await open(context, app);
      await page.waitForLoadState('networkidle');
      const problems = await page.evaluate(() => {
        // Phones have a button to show some of the menus
        const more = document.querySelector('#more');
        if(more.offsetWidth) more.click();
        const problems = [], width = document.documentElement.clientWidth;
        for(const item of document.querySelectorAll('#menu .menuItem')){
          if(item === more) continue;
          const wrapper = item.querySelector('.wrapper');
          for(const el of [item, wrapper]){
            if(!el) continue;
            if(el === wrapper) { item.dispatchEvent(new MouseEvent('mouseup', {bubbles: true})); item.classList.add('show'); }
            const box = el.getBoundingClientRect();
            if(!el.offsetWidth || box.left < 0 || box.top < 0 || box.right > width || box.bottom > innerHeight) problems.push(`${item.id} ${JSON.stringify(box)}`);
          }
          item.classList.remove('show');
        }
        if(document.documentElement.scrollWidth > screen.width) problems.push('the page is too wide');
        return problems;
      });
      assert.deepStrictEqual(problems, [], app);
    }
  } finally {
    await context.close();
    await robot.stop();
  }
});

appTest('every app loads', '', 2, async (first, robot, context) => {
  await first.waitForSelector('#apps li', {state: 'attached'});
  for(const name of ['blockly', 'snap', 'python', 'javascript', 'calibrate']){
    const page = await open(context, '?' + name);
    await page.waitForLoadState('networkidle');
    assert.deepStrictEqual(page.problems, [], name);
    await page.close();
  }
});

test('the files fit on MeArm', () => {
  const used = spaceNeeded(dist, 8192);
  assert.ok(used + 32768 <= 2072576, `${used} bytes used`);
});

appTest('losing the connection to MeArm', '', 1, async (page, robot) => {
  const state = () => page.textContent('#conn .state');
  assert.strictEqual(await state(), 'Connected');
  await robot.stop();
  await page.waitForSelector('#lost[open]', {timeout: 20000});
  assert.strictEqual(await state(), 'Not connected');
  assert.ok(!await page.isVisible('#control'), 'the joints are hidden');
  // It isn't in the way of writing a program, and only comes up once
  await page.click('#lost .close');
  await wait(8000);
  assert.ok(!await page.isVisible('#lost'), 'it stays closed');
  await robot.start();
  await until('it to connect again', async () => await state() === 'Connected');
  assert.ok(await page.isVisible('#control'));
  // It closes by itself if MeArm comes back
  await robot.stop();
  await page.waitForSelector('#lost[open]', {timeout: 20000});
  await robot.start();
  await page.click('#lost .main');
  await until('it to close', async () => !await page.isVisible('#lost'));
});

test('the pages say which app is open', async () => {
  const context = await browser.newContext();
  const robot = new Robot(1);
  await robot.start();
  try {
    for(const [app, name] of [['', 'Build a program'], ['?blockly', 'Blockly'], ['?calibrate', 'Calibrate MeArm']]){
      const page = await open(context, app);
      await page.waitForSelector('#apps li.current', {state: 'attached'});
      assert.strictEqual(await page.textContent('#header .title'), name);
      assert.strictEqual(await page.title(), name + ' - MeArm');
      assert.deepStrictEqual(await page.locator('#apps li.current .name').allTextContents(), [name]);
    }
  } finally {
    await context.close();
    await robot.stop();
  }
});
