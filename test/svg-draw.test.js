// Run with: npm test
var test = require('node:test');
var assert = require('node:assert');
var conv = require('../src/svg-draw/converter.js');

var flat = function(d){ return conv.flattenAll(conv.parsePath(d)); }
var ends = function(d){
  return conv.parsePath(d).map(function(sub){
    return [sub.start].concat(sub.segs.map(function(seg){ return seg[seg.length - 1]; }));
  });
}
var distToLine = function(p, line){
  var best = Infinity;
  for(var i = 1; i < line.length; i++){
    var a = line[i - 1], b = line[i], dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
    var t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}
// Act out the commands the way the firmware does and return the lines that get drawn
// Older firmware cuts off the decimals
var act = function(commands, old){
  var x = 0, y = 0, angle = 0, down = false, drawn = [];
  commands.forEach(function(cmd){
    var arg = old ? Math.trunc(cmd[1]) : cmd[1];
    if(cmd[0] === 'pendown'){ down = true; drawn.push([[x, y]]); }
    if(cmd[0] === 'penup') down = false;
    if(cmd[0] === 'right') angle += arg;
    if(cmd[0] === 'left') angle -= arg;
    if(cmd[0] === 'back') arg = -arg;
    if(cmd[0] === 'arc'){
      // The centre is out to the right, or the left if the radius is negative
      for(var i = 0; i < 100; i++){
        var from = angle * Math.PI / 180, to = from + arg / 100 * Math.PI / 180 * Math.sign(cmd[2]);
        x += cmd[2] * (Math.cos(from) - Math.cos(to));
        y += cmd[2] * (Math.sin(from) - Math.sin(to));
        angle = to * 180 / Math.PI;
        if(down) drawn[drawn.length - 1].push([x, y]);
      }
    }
    if(cmd[0] === 'forward' || cmd[0] === 'back'){
      x += Math.sin(angle * Math.PI / 180) * arg;
      y -= Math.cos(angle * Math.PI / 180) * arg;
      if(down) drawn[drawn.length - 1].push([x, y]);
    }
  });
  return drawn;
}

test('parses absolute and relative lines', function(){
  assert.deepStrictEqual(ends('M10 10 L20 10 l0 10 H5 v-5 z'), [[[10, 10], [20, 10], [20, 20], [5, 20], [5, 15], [10, 10]]]);
});

test('extra coordinates after a move are lines', function(){
  assert.deepStrictEqual(ends('m1,1 2,0 0,2'), [[[1, 1], [3, 1], [3, 3]]]);
});

test('parses squashed up numbers and arc flags', function(){
  assert.deepStrictEqual(ends('M.5.5-1-1L1e1-2'), [[[0.5, 0.5], [-1, -1], [10, -2]]]);
  assert.deepStrictEqual(ends('M0 0a5 5 0 0110 0')[0].pop(), [10, 0]);
});

test('a relative move after closing starts from the closed point', function(){
  assert.deepStrictEqual(ends('M10 10h5v5zm1 1h2')[1], [[11, 11], [13, 11]]);
});

test('stops at the first error', function(){
  assert.deepStrictEqual(ends('M0 0L5 5L7 oops L9 9'), [[[0, 0], [5, 5]]]);
  assert.deepStrictEqual(ends('L5 5'), []);
});

test('arcs stay on the circle', function(){
  ['M50 0A50 50 0 1 1 -50 0A50 50 0 1 1 50 0Z', 'M50 0A50 50 0 0 0 0 -50', 'M50 0A50 50 0 1 0 0 50'].forEach(function(d){
    flat(d)[0].forEach(function(p){ assert.ok(Math.abs(Math.hypot(p[0], p[1]) - 50) < 0.05, d + ' ' + p); });
  });
});

test('smooth curves mirror the last control point', function(){
  assert.deepStrictEqual(conv.parsePath('M0 0C0 10 10 10 10 0S20 -10 20 0')[0].segs[1][0], [10, -10]);
  // Without a curve before it there is nothing to mirror
  assert.deepStrictEqual(conv.parsePath('M0 0L10 0S20 -10 20 0')[0].segs[1][0], [10, 0]);
});

test('fits the longest side to the size and centres it', function(){
  var b = conv.bounds(conv.fit([[[10, 10], [30, 20]]], 100));
  assert.deepStrictEqual([b.minX, b.maxX, b.minY, b.maxY], [-50, 50, -25, 25]);
});

test('draws the nearest line first, backwards if needed, and joins lines that touch', function(){
  assert.deepStrictEqual(
    conv.order([[[50, 0], [40, 0]], [[20, 0], [10, 0]], [[20, 0], [20, 9]]]),
    [[[10, 0], [20, 0], [20, 9]], [[40, 0], [50, 0]]]
  );
});

test('closed shapes start at the nearest point and stay closed', function(){
  assert.deepStrictEqual(
    conv.order([[[9, 9], [9, 1], [1, 1], [1, 9], [9, 9]]]),
    [[[1, 1], [1, 9], [9, 9], [9, 1], [1, 1]]]
  );
});

var drawings = {
  circle: 'M50 0A50 50 0 1 1 -50 0A50 50 0 1 1 50 0Z',
  star: 'M0-75L18-24L71-23L29 9L44 61L0 30L-44 61L-29 9L-71-23L-18-24Z',
  wave: 'M0 0C20-60 40 60 60 0S100-60 120 0S160 60 180 0',
  'long line': 'M0 0L300 77',
  'separate shapes': 'M0 0h30v30h-30z M80 5l40 13 M10 90a20 9 30 1 0 1 1z'
};
Object.keys(drawings).forEach(function(name){
  [40, 150, 400].forEach(function(size){
    ['whole number', 'decimal', 'arc'].forEach(function(type){
    test(name + ' at ' + size + 'mm is accurate with ' + type + ' commands', function(){
      var whole = type === 'whole number', arcs = type === 'arc';
      var lines = flat(drawings[name]), wanted = conv.fit(lines, size);
      var result = conv.convert(lines, size, 0.3, whole, arcs), drawn = act(result.commands, whole);
      result.commands.forEach(function(cmd){
        if(cmd[0] === 'arc'){
          assert.ok(arcs && cmd[1] > 0 && cmd[1] <= 300 && Math.abs(cmd[2]) > 0, cmd.join(' '));
        }else if(cmd.length > 1) assert.ok(cmd[1] > 0 && String(cmd[1]).length < 8 && (!whole || Number.isInteger(cmd[1])), cmd.join(' '));
      });
      assert.strictEqual(drawn.length, lines.length);
      // Everything drawn should be close to the original and nothing should be missing
      drawn.forEach(function(line){
        line.forEach(function(p){
          assert.ok(Math.min.apply(null, wanted.map(function(w){ return distToLine(p, w); })) < (whole ? 1.3 : 0.4), 'stray ' + p);
        });
      });
      wanted.forEach(function(line){
        line.forEach(function(p){
          assert.ok(Math.min.apply(null, drawn.map(function(d){ return distToLine(p, d); })) < (whole ? 1.5 : 0.65), 'missing ' + p);
        });
      });
      assert.deepStrictEqual(result.commands[0], ['penup']);
      assert.deepStrictEqual(result.commands[result.commands.length - 1], ['penup']);
    });
    });
  });
});

test('curves are drawn as arcs without stopping to turn', function(){
  var kinds = function(d, size){
    var counts = {};
    conv.convert(flat(d), size, 0.3, false, true).commands.forEach(function(cmd){ counts[cmd[0]] = (counts[cmd[0]] || 0) + 1; });
    return counts;
  }
  assert.ok(kinds(drawings.circle, 100).arc <= 2);
  assert.strictEqual(kinds(drawings.star, 100).arc, undefined);
  // Turning to get to the start, and to face the right way
  assert.ok(kinds('M10 0h80a10 10 0 0 1 10 10v40a10 10 0 0 1-10 10h-80a10 10 0 0 1-10-10v-40a10 10 0 0 1 10-10z', 150).right <= 2);
  // Older firmware can't draw arcs accurately
  assert.ok(!conv.convert(flat(drawings.circle), 100, 0.3, false).commands.some(function(cmd){ return cmd[0] === 'arc'; }));
  assert.ok(!conv.convert(flat(drawings.circle), 100, 0.3, true, true).commands.some(function(cmd){ return cmd[0] === 'arc'; }));
});

test('arcs are accurate on random curves', function(){
  var seed = 1, random = function(){ seed = seed * 16807 % 2147483647; return seed / 2147483647; }
  var num = function(){ return (random() * 100).toFixed(random() < 0.3 ? 0 : 2); }
  for(var n = 0; n < 150; n++){
    var d = 'M' + num() + ' ' + num();
    for(var i = 0; i < 1 + random() * 6; i++){
      var type = 'LCSQTA'[Math.floor(random() * 6)], args = [];
      for(var j = 0; j < {L: 2, C: 6, S: 4, Q: 4, T: 2, A: 2}[type]; j++) args.push(num());
      d += type === 'A' ? 'A' + [num(), num(), num(), +(random() < 0.5), +(random() < 0.5)] + ',' + args : type + args;
    }
    if(random() < 0.5) d += 'z';
    [0.15, 0.3, 1].forEach(function(tolerance){
      var lines = flat(d), wanted = conv.fit(lines, 120)[0], drawn = act(conv.convert(lines, 120, tolerance, false, true).commands)[0];
      var stray = Math.max.apply(null, drawn.map(function(p){ return distToLine(p, wanted); }));
      var missing = Math.max.apply(null, wanted.map(function(p){ return distToLine(p, drawn); }));
      assert.ok(stray < tolerance + 0.35 && missing < tolerance + 0.5, [n, tolerance, stray, missing, d].join(' '));
    });
  }
});

test('closed shapes start at a corner, facing the right way before the pen goes down', function(){
  var petal = 'C20-10 20-60 0-80C-20-60-20-10 0 0Z';
  [false, true].forEach(function(arcs){
    var result = conv.convert(flat('M0 0' + petal), 100, 0.3, false, arcs);
    result.commands.forEach(function(cmd, i){
      if(cmd[0] === 'pendown') assert.ok(!/left|right/.test(result.commands[i + 1][0]), result.commands[i + 1].join(' '));
    });
  });
  // The nearest point to the middle is half way along the side
  var box = conv.convert(flat('M0 0H100V100H0Z'), 100, 0.3, false, true), down = box.commands.findIndex(function(c){ return c[0] === 'pendown'; });
  assert.ok(Math.abs(Math.abs(box.positions[down].x) - 50) < 0.2 && Math.abs(Math.abs(box.positions[down].y) - 50) < 0.2);
  assert.strictEqual(conv.countCommands(box.commands.slice(down)).moves, 4);
});

test('shapes are drawn in both directions so that errors in the turns cancel out', function(){
  var d = '';
  for(var i = 0; i < 10; i++) d += 'M' + i * 20 + ' 0h10v10h-10z';
  [false, true].forEach(function(arcs){
    var wound = 0, most = 0;
    conv.convert(flat(d), 200, 0.3, false, arcs).commands.forEach(function(cmd){
      if(cmd[0] === 'right') wound += cmd[1];
      if(cmd[0] === 'left') wound -= cmd[1];
      most = Math.max(most, Math.abs(wound));
    });
    assert.ok(most <= 540, most);
  });
});

test('counts the commands', function(){
  var counts = conv.countCommands(conv.convert(flat('M0 0h10v10h-10z'), 100, 0.3).commands);
  assert.strictEqual(counts.total, counts.moves + counts.turns + counts.pen);
  assert.deepStrictEqual(conv.countCommands([['penup'], ['back', 10], ['forward', 10], ['pendown'], ['left', 5]]),
    {total: 5, moves: 2, turns: 1, pen: 2});
});

test('small shapes are counted instead of vanishing', function(){
  var box = 'M0 0H100V100H0Z';
  var circle = function(r){ return 'M50 ' + (50 - r) + 'a' + [r, r, 0, 1, 1, 0, 2 * r] + 'a' + [r, r, 0, 1, 1, 0, -2 * r]; }
  assert.strictEqual(conv.convert(flat(box), 100, 0.3).tooSmall, 0);
  assert.strictEqual(conv.convert(flat(box + circle(5)), 100, 0.3).tooSmall, 0);
  assert.strictEqual(conv.convert(flat(box + circle(0.8)), 100, 0.3).tooSmall, 0);
  assert.strictEqual(conv.convert(flat(box + circle(0.8)), 100, 0.3, true).tooSmall, 1); // a dot
  assert.strictEqual(conv.convert(flat(box + circle(0.2) + circle(0.2)), 100, 0.3).tooSmall, 2);
  assert.strictEqual(conv.convert(flat(box + circle(0.2)), 1000, 0.3).tooSmall, 0);
  // Nothing at all to draw
  var dots = conv.convert(flat('M0 0h.1M100 100h.1'), 100, 0.3);
  assert.strictEqual(dots.lineCount, 0);
  assert.strictEqual(dots.tooSmall, 2);
});

test('big drawings are converted quickly, and huge ones are refused', function(){
  var seed = 7;
  var random = function(){ seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % 1000; }
  var points = function(n){
    var d = 'M0 0';
    while(n--) d += 'L' + random() + ' ' + random();
    return d;
  }
  var start = Date.now();
  assert.strictEqual(conv.convert(flat(points(50000)), 150, 0.3), null);
  var shapes = '';
  for(var i = 0; i < 5000; i++) shapes += 'M' + random() + ' ' + random() + 'h20v20h-20z';
  assert.ok(conv.convert(flat(shapes), 150, 0.3).lineCount === 5000);
  assert.ok(Date.now() - start < 5000, 'took ' + (Date.now() - start) + ' ms');
});
