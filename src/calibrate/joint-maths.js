/*
  Works out a MeArm joint's calibration. The firmware turns an angle into a pulse width for the servo with

    pulse = zero + perDegree * angle

  When the joint has been lined up with two angles by eye, we know the pulse width for both of them, which
  gives us the line. Lining it up means telling the arm to go to some other angle, which it converts with the
  calibration that it has at the time.
*/
var JointMaths = (function(){
  var pulse = function(cal, angle){
    return cal.zero + cal.perDegree * angle;
  }

  /*
    points is two of {angle: where the joint really is, sent: the angle that the arm was told to get it there}
    Returns {zero: x, perDegree: x}
  */
  var calibrate = function(cal, points){
    var pulses = points.map(function(p){ return pulse(cal, p.sent); });
    var perDegree = (pulses[1] - pulses[0]) / (points[1].angle - points[0].angle);
    return {zero: pulses[0] - perDegree * points[0].angle, perDegree: perDegree};
  }

  // How many degrees out the joint would be with one calibration if the other is right
  var error = function(cal, right, angle){
    return (pulse(cal, angle) - right.zero) / right.perDegree - angle;
  }

  // Whether the arm has used the calibration we sent. It ignores ones that are too far out, and rounds the numbers
  var same = function(a, b){
    return Math.abs(a.zero - b.zero) < 1 && Math.abs(a.perDegree - b.perDegree) < 0.02;
  }

  return {calibrate: calibrate, error: error, same: same};
})();

if(typeof module !== 'undefined' && module.exports) module.exports = JointMaths;
