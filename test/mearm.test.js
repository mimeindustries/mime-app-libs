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
  await until('the range', async () => await move.locator('.rangeHint').textContent() === '(0\u201380\u00b0)');
  assert.strictEqual(await page.locator('.preview, .previewSwitch').count(), 0, 'nothing to preview');
  await page.click('.editor .run');
  await until('the end', () => robot.finished.length === 5);
  assert.deepStrictEqual(robot.moves, ['moveRightTo:30', 'openGrip', 'moveRightTo:30', 'openGrip', 'closeGrip']);
  await move.locator('[name=angle]').fill('200');
  await move.locator('[name=angle]').press('Tab');
  assert.strictEqual(await move.locator('[name=angle]').inputValue(), '80');
});

for(const [name, width, height] of [['phone', 320, 568], ['sideways phone', 700, 360], ['tablet', 768, 1024], ['computer', 1280, 720]]) test(`menus fit on the screen of a ${name}`, async () => {
  const mobile = name !== 'computer';
  const context = await browser.newContext({viewport: {width, height}, isMobile: mobile, hasTouch: mobile});
  const robot = new Robot(1);
  await robot.start();
  try {
    for(const app of ['', '?python']){
      const page = await open(context, app);
      await page.waitForLoadState('networkidle');
      const problems = await page.evaluate(() => {
        const problems = [], width = document.documentElement.clientWidth;
        for(const item of document.querySelectorAll('#menu .menuItem')){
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
  for(const name of ['blockly', 'snap', 'python', 'javascript']){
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
