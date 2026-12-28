// Run with: npm test
var test = require('node:test');
var assert = require('node:assert');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');

// The libraries are plain scripts, so load them in the same way that a browser would
var load = function(files, globals){
  var context = vm.createContext(Object.assign({console: {log: function(){}, warn: function(){}, error: function(){}}, setTimeout: function(f, ms){ return setTimeout(f, ms); }, clearTimeout: function(t){ clearTimeout(t); }}, globals));
  context.window = context;
  files.forEach(function(f){
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', f), 'utf8'), context);
  });
  return context;
}

// A robot which only replies when it's told to
var connect = function(){
  var context = load(['device-libs/mimedevice.js', 'device-libs/mirobot.js']);
  var robot = new context.Mirobot();
  var sent = [];
  robot.connected = true;
  robot.send_msg = function(msg){ sent.push(msg); };
  var reply = function(cmd, msg){
    var i = sent.findIndex(function(m){ return m.cmd === cmd && !m.done; });
    sent[i].done = true;
    robot.handle_msg({status: 'complete', id: sent[i].id, msg: msg});
  }
  var error = function(msg, noId){
    robot.handle_msg({status: 'error', id: noId ? undefined : sent[sent.length - 1].id, msg: msg});
  }
  return {robot: robot, reply: reply, error: error, sent: sent, cmds: function(){ return sent.map(function(m){ return m.cmd; }); }};
}

test('stop clears the queue even if a callback fails', function(){
  var c = connect(), completed = 0, stopped = false;
  c.robot.addEventListener('programComplete', function(){ completed++; });
  c.robot.forward(10);
  c.robot.slackCalibration(function(){ throw new Error('oops'); });
  c.robot.forward(20);
  c.robot.stop(function(){ stopped = true; });
  c.reply('stop');
  c.reply('forward'); // the robot reports the move that was cut short after replying to the stop
  assert.deepStrictEqual(c.cmds(), ['forward', 'stop']);
  assert.ok(stopped);
  assert.strictEqual(completed, 1);
  c.robot.forward(30);
  assert.deepStrictEqual(c.cmds(), ['forward', 'stop', 'forward']);
});

test('commands that are not recognised are skipped', function(){
  var c = connect(), results = [], completed = 0;
  c.robot.addEventListener('programComplete', function(){ completed++; });
  c.robot.send({cmd: 'dance'}, function(state, msg){ results.push(state, msg.error, msg.msg); });
  c.robot.forward(10);
  c.error('Command not recognised');
  assert.deepStrictEqual(c.cmds(), ['dance', 'forward']);
  assert.deepStrictEqual(results, ['complete', 'Command not recognised', undefined]);
  c.reply('forward');
  assert.strictEqual(completed, 1);
});

test('an error in a callback does not hold up the queue', function(){
  var c = connect();
  c.robot.forward(10, function(state){ if(state === 'complete') throw new Error('oops'); });
  c.robot.back(10);
  c.reply('forward');
  assert.deepStrictEqual(c.cmds(), ['forward', 'back']);
});

test('commands are sent again if the robot is busy', function(t){
  t.mock.timers.enable({apis: ['setTimeout']});
  var c = connect(), finished = 0;
  c.robot.forward(10, function(state){ if(state === 'complete') finished++; });
  c.robot.back(10);
  for(var i = 0; i < 30; i++){
    c.error('Previous command not finished');
    t.mock.timers.tick(500);
  }
  assert.strictEqual(c.sent.length, 31);
  assert.ok(c.cmds().every(function(cmd){ return cmd === 'forward'; }));
  assert.strictEqual(finished, 0);
  c.robot.handle_msg({status: 'accepted', id: c.sent[0].id});
  c.robot.handle_msg({status: 'complete', id: c.sent[0].id});
  assert.strictEqual(finished, 1);
  assert.strictEqual(c.cmds()[31], 'back');

  // Stopping while it's waiting to try again
  c.error('Previous command not finished');
  c.robot.stop();
  c.reply('stop');
  t.mock.timers.tick(5000);
  assert.deepStrictEqual(c.cmds().slice(31), ['back', 'stop']);
});

test('errors without an id', function(t){
  t.mock.timers.enable({apis: ['setTimeout']});
  var c = connect(), dropped = 'Message dropped: busy or too long';
  // Someone else's message was dropped and ours was fine
  c.robot.forward(10);
  c.error(dropped, true);
  c.robot.handle_msg({status: 'accepted', id: c.sent[0].id});
  t.mock.timers.tick(1000);
  c.error(dropped, true);
  t.mock.timers.tick(1000);
  assert.deepStrictEqual(c.cmds(), ['forward']);
  c.robot.handle_msg({status: 'complete', id: c.sent[0].id});
  // Ours keeps being dropped, so give up on it in the end
  c.robot.back(10);
  c.robot.left(10);
  for(var i = 0; i < 11; i++){
    c.error(dropped, true);
    t.mock.timers.tick(500);
  }
  assert.strictEqual(c.cmds().filter(function(cmd){ return cmd === 'back'; }).length, 11);
  assert.strictEqual(c.cmds().pop(), 'left');
});

test('sensor state is always fetched', function(){
  var c = connect(), states = [];
  var add = function(s){ states.push(s); };
  c.robot.collideState(add);
  c.reply('collideState', 'left');
  c.robot.collideState(add);
  c.reply('collideState', 'none');
  c.robot.followState(add);
  c.reply('followState', 12);
  assert.deepStrictEqual(states, ['left', 'none', 12]);
});

test('numbers in programs', function(){
  var parse = load(['builtin-ui/BuiltinUI.js'], {l: String}).parseNumber;
  var good = {'10': 10, '10.': 10, '.5': 0.5, ' 5 ': 5, '-5': -5, '3 1/2': 3.5, '-3 1/2': -3.5, '1/4': 0.25, '0': 0};
  for(var i in good) assert.strictEqual(parse(i), good[i], i);
  assert.strictEqual(parse(90), 90);
  ['', ' ', 'abc', '1/0', '/', '.', '-', '5mm'].forEach(function(s){ assert.ok(isNaN(parse(s)), s); });
});

test('the preview of a program', function(){
  var context = load(['builtin-ui/BuiltinUI.js', 'builtin-ui/Preview.js'], {l: String});
  var Preview = context.Preview;
  var block = function(name, arg, children){
    return {
      fn: {type: name === 'repeat' ? 'parent' : 'child', run: function(node, robot, cb){ robot[name](arg && arg[0], arg && arg[1], cb); }},
      args: function(){ return {count: arg}; },
      children: children || []
    };
  }
  var trace = function(){ return Preview.trace({children: Array.prototype.slice.call(arguments)}); }
  var near = function(a, b){ assert.ok(Math.abs(a - b) < 1e-6, a + ' ' + b); }

  var square = trace(block('repeat', '4', [block('move', ['forward', 100]), block('turn', ['right', 90])]));
  assert.strictEqual(square.lines.length, 1);
  assert.strictEqual(square.lines[0].points.length, 5);
  near(square.x, 0);
  near(square.y, 0);
  near(square.lines[0].points[2][0], 100);
  near(square.lines[0].points[2][1], -100);

  // Separate lines for when the pen is up. Going back, and text from toFixed
  var lines = trace(block('move', ['forward', '25.4']), block('penup'), block('move', ['back', 10]), block('pendown'), block('pendown'), block('move', ['forward', -5]));
  assert.strictEqual(lines.lines.map(function(line){ return line.down; }).join(), 'true,false,true');
  near(lines.y, -25.4 + 10 + 5);

  // Too many, including when there's nothing in them
  var many = block('repeat', '99999999', [block('repeat', '99999999', [])]);
  assert.strictEqual(trace(many).complete, false);
  assert.strictEqual(trace(block('repeat', '99999999', [block('move', ['forward', 1])])).complete, false);
  assert.strictEqual(square.complete, true);

  // All of the paper is shown, and anything that goes off it
  var a4 = {width: 210, height: 297};
  var inside = function(view, left, top, right, bottom){
    assert.ok(view.x < left && view.y < top && view.x + view.width > right && view.y + view.height > bottom, JSON.stringify(view));
  }
  var view = Preview.fit(square, a4);
  inside(view, -105, -148.5, 105, 148.5);
  assert.ok(view.width < 240 && view.height < 330, JSON.stringify(view));
  near(view.x + view.width / 2, 0);
  inside(Preview.fit(trace(block('move', ['forward', 400])), a4), -105, -400, 105, 148.5);
  inside(Preview.fit(square), 0, -100, 100, 0);
});

test('paper sizes', function(){
  var start = function(storage){ return load(['app-framework/paper.js'], {l: String, localStorage: storage}).Paper; }
  var size = function(paper){ var now = paper.current(); return now && now.width + 'x' + now.height; }
  var storage = {}, changes = 0;
  var paper = start(storage);
  assert.strictEqual(size(paper), undefined);
  paper.onChange(function(){ changes++; });
  paper.set('A4', false);
  assert.strictEqual(size(paper), '210x297');
  paper.set('A4', true);
  assert.strictEqual(size(paper), '297x210');
  assert.strictEqual(changes, 2);
  // Remembered, unless it isn't one of them
  storage['mirobot-paper-sideways'] = String(storage['mirobot-paper-sideways']);
  assert.strictEqual(size(start(storage)), '297x210');
  assert.strictEqual(size(start({'mirobot-paper': 'toString'})), undefined);
  // The local ones are first
  var first = function(language){ return paper.names(language)[0]; };
  ['en-US', 'en-CA', 'fr-CA', 'es-MX', 'en-us'].forEach(function(lang){ assert.strictEqual(first(lang), 'Letter', lang); });
  ['en-GB', 'en', 'de', 'ca', 'es-419', 'zh-Hans-CN', 'pt-BR', '', undefined].forEach(function(lang){ assert.strictEqual(first(lang), 'A5', lang); });
  assert.strictEqual(paper.names('en-US').slice().sort().join(), paper.names('en-GB').slice().sort().join());
  // Works when nothing can be stored
  paper = start(undefined);
  paper.set('Letter', false);
  assert.strictEqual(size(paper), '215.9x279.4');
  paper.set('', false);
  assert.strictEqual(size(paper), undefined);
});

test('point and click turns the right way', function(){
  var turtle = Object.create(load(['point-click/turtle.js']).Turtle.prototype);
  turtle.program = [];
  turtle.js = {value: ''};
  // Clicking to the right, then above, then to the left
  [90, 0, -90].forEach(function(angle){
    turtle.prev_angle = turtle.curr_angle;
    turtle.curr_angle = angle;
    turtle.storeMove(angle, 10);
  });
  assert.strictEqual(turtle.js.value, 'mirobot.right(90)\nmirobot.forward(10)\nmirobot.left(90)\nmirobot.forward(10)\nmirobot.left(90)\nmirobot.forward(10)\n');
});
