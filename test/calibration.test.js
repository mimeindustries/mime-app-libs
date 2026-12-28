// Run with: npm test
var test = require('node:test');
var assert = require('node:assert');
var maths = require('../src/calibrate/calibration-maths.js');

// A Mirobot with a different track and wheel sizes to what the firmware thinks. Returns where the end is
var draw = function(robot, cal, length, direction){
  var x = 0, y = 0, angle = 0;
  var move = function(left, right){
    left *= (1 - cal.balance) * robot.leftSize;
    right *= (1 + cal.balance) * robot.rightSize;
    for(var i = 0; i < 1000; i++){
      angle += (left - right) / robot.track / 1000;
      x += Math.sin(angle) * (left + right) / 2000;
      y += Math.cos(angle) * (left + right) / 2000;
    }
  }
  var turn = Math.PI * 120 / 2 * cal.turn * direction;
  move(length, length);
  move(turn, -turn);
  move(length, length);
  return x;
}

test('distance', function(){
  assert.strictEqual(maths.distance(-1, 150, 147).toFixed(4), '-1.0204');
  assert.strictEqual(maths.distance(-1, 150, 0), null);
  assert.strictEqual(maths.distance(-1, 150, NaN), null);
});

[
  {track: 120, leftSize: 1, rightSize: 1},
  {track: 103, leftSize: 1, rightSize: 1},
  {track: 98, leftSize: 1.004, rightSize: 0.997},
  {track: 102, leftSize: 0.995, rightSize: 1.004}
].forEach(function(robot){
  test('turn and balance for ' + JSON.stringify(robot), function(){
    var cal = {turn: 1, balance: 0}, gaps;
    var measure = function(){ gaps = [draw(robot, cal, 200, 1), draw(robot, cal, 200, -1)]; }
    // Measuring to the nearest mm, like with a ruler
    for(var i = 0; i < 2; i++){
      measure();
      cal = maths.turnAndBalance(cal.turn, cal.balance, 200, Math.round(gaps[0]), Math.round(gaps[1]));
    }
    measure();
    assert.ok(Math.abs(gaps[0]) < 1.2 && Math.abs(gaps[1]) < 1.2, gaps.join());
  });
});

test('ignores measurements that are far too big', function(){
  assert.strictEqual(maths.turnAndBalance(1, 0, 200, 1000, 1000), null);
  assert.strictEqual(maths.turnAndBalance(1, 0, 200, NaN, 0), null);
});

var joints = require('../src/calibrate/joint-maths.js');
test('MeArm joints', () => {
  const real = {zero: 2440, perDegree: -11.4}, cal = {zero: 2500, perDegree: -11.11};
  const sent = angle => (real.zero + real.perDegree * angle - cal.zero) / cal.perDegree;
  const worked = joints.calibrate(cal, [90, 135].map(angle => ({angle, sent: sent(angle)})));
  assert.ok(joints.same(worked, real), JSON.stringify(worked));
  assert.ok(Math.abs(joints.error(cal, worked, 90) - (cal.zero + cal.perDegree * 90 - real.zero) / real.perDegree + 90) < 0.001);
  assert.ok(Math.abs(joints.error(real, worked, 20)) < 0.001);
  assert.ok(!joints.same(worked, cal));
});
