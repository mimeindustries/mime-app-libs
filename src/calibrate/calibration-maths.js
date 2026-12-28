/*
  Works out the turning and wheel balance calibration from two drawings. In each one Mirobot draws a
  line, turns around on the spot and comes back: turning right the first time and left the second.

  If the wheels are different sizes then the lines curve, which puts the end on the same side both
  times. If the turns are too big or small then the end is on opposite sides. So the average of the
  two gaps gives us the balance and the difference between them gives us the turn.
*/
var CalibrationMaths = (function(){
  var WHEEL_DISTANCE = 120; // mm, from the firmware
  var MAX_BALANCE = 0.1;

  // The firmware resets everything if these are out of range
  var valid = function(cal){
    return Math.abs(cal) > 0.5 && Math.abs(cal) < 1.5;
  }

  // Returns the new move calibration, or null if the measurements can't be right
  var distance = function(moveCal, desired, actual){
    var cal = moveCal * desired / actual;
    return valid(cal) ? cal : null;
  }

  /*
    The gaps are how far the end of the line is from the start in mm. They are positive if the end
    is to the right, looking the way that Mirobot faced at the start.
    Returns {turn: x, balance: x}, or null if the measurements can't be right.
  */
  var turnAndBalance = function(turnCal, balance, length, rightGap, leftGap){
    var missing = (rightGap - leftGap) / (2 * length); // radians short of a half turn
    var turn = turnCal * Math.PI / (Math.PI - missing);
    var newBalance = balance - (rightGap + leftGap) / 2 * WHEEL_DISTANCE / (2 * length * length);
    if(!valid(turn) || !(Math.abs(newBalance) <= MAX_BALANCE)) return null;
    return {turn: turn, balance: newBalance};
  }

  return {distance: distance, turnAndBalance: turnAndBalance};
})();

if(typeof module !== 'undefined' && module.exports) module.exports = CalibrationMaths;
