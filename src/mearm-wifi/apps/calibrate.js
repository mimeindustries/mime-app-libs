// MeArm-WiFi start-up code for the Calibrate app (/a/calibrate.js).
// index.html calls init() once this file has loaded.
//
// Each joint is lined up by eye with two angles that are easy to check, and the pulse widths that got it there are its
// calibration. After that the angles in programs are the real angles of the arm, which is what inverse kinematics needs:
//   base    0 is straight ahead
//   right   the upper arm, from the ground: 0 is level and 90 is straight up
//   left    the forearm: 70 is level, and more is higher. It stays at the same angle when the upper arm moves
var init = function(){
  loadFile('/a/calibrate.css', 'css');

  // Where the other joints go while one is being lined up, and what "Check it" goes to
  var HOME = {base: 0, right: 90, left: 70};
  var JOINTS = {
    base: {
      title: 'the base',
      intro: 'You need a sheet of paper with a square corner. Fold it so that the crease goes from the corner at exactly 45°, then put the corner under the middle of the base, with the crease pointing straight ahead.',
      poses: [
        {angle: -45, text: 'Turn the arm until it points along one edge of the paper, 45° to the side of straight ahead.'},
        {angle: 45, text: 'Now the same with the other edge.'}
      ]
    },
    right: {
      title: 'the upper arm (Right)',
      intro: 'This is the long upright part of the arm, which the Right servo moves. You need something with a square corner, like a book, and a corner of paper folded in half to make 45°.',
      poses: [
        {angle: 90, text: 'Move the upper arm until it is exactly upright. Stand the book on the table next to it to check.'},
        {angle: 135, text: 'Now move it until it leans back at 45°, half way between upright and level.'}
      ]
    },
    left: {
      title: 'the forearm (Left)',
      intro: 'This is the part of the arm from the elbow to the claw, which the Left servo moves.',
      poses: [
        {angle: 70, text: 'Move the forearm until it is exactly level. Both ends should be the same height above the table.'},
        {angle: 25, text: 'Now move it until it slopes down towards the claw at 45°.'}
      ]
    }
  };
  var NAMES = ['base', 'right', 'left'];

  // A picture of the pose, with the joint that's being lined up in blue
  var picture = function(joint, angle){
    var pose = {}, rad = Math.PI / 180;
    NAMES.forEach(function(name){ pose[name] = name === joint ? angle : HOME[name]; });
    var line = function(cls, x1, y1, x2, y2){
      return '<line class="' + cls + '" x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '"/>';
    }
    var svg;
    if(joint === 'base'){
      // From above. Which side it goes to depends on how the servo is fitted, so only the angle matters
      var x = 100 + 85 * Math.sin(angle * rad), y = 115 - 85 * Math.cos(angle * rad);
      svg = line('fixed', 100, 115, 30, 45) + line('fixed', 100, 115, 170, 45) + line('guide', 100, 115, 100, 15) + line('moving', 100, 115, x, y);
    }else{
      // From the side, with the claw on the right
      var sx = 70, sy = 115, length = 62, upper = pose.right * rad, fore = (pose.left - HOME.left) * rad;
      var ex = sx + length * Math.cos(upper), ey = sy - length * Math.sin(upper);
      var wx = ex + length * Math.cos(fore), wy = ey - length * Math.sin(fore);
      svg = line('fixed', 5, 130, 195, 130) + line('fixed', sx, 130, sx, sy);
      svg += joint === 'right' ? line('guide', sx, sy, sx, 40) + line('guide', sx, sy, 140, sy) : line('guide', ex, ey, ex + 80, ey);
      svg += line(joint === 'right' ? 'moving' : 'other', sx, sy, ex, ey) + line(joint === 'left' ? 'moving' : 'other', ex, ey, wx, wy);
    }
    return '<svg class="pose" viewBox="0 0 200 135" aria-hidden="true">' + svg + '</svg>';
  }

  var nudges = [-5, -1, -0.5, 0.5, 1, 5].map(function(by){
    return '<button data-by="' + by + '">' + (by > 0 ? '+' : '−') + Math.abs(by) + '°</button>';
  }).join('');

  qs('#app').innerHTML = '\
<p>This makes the angles that you use in programs match the real angles of the arm. The arm moves to a position, then you nudge it until it is lined up properly.</p>\
<p>Put MeArm on a flat table with nothing in its way. Start with the base, then do the upper arm, then the forearm.</p>\
<p id="oldFirmware" class="hidden">Update MeArm\'s firmware to calibrate it.</p>\
<div id="joints">' + NAMES.map(function(name, i){
    return '<section class="joint"><h2>Step ' + ['one', 'two', 'three'][i] + ': ' + JOINTS[name].title + '</h2>\
<p>' + JOINTS[name].intro + '</p>\
<div id="' + name + 'Cal" class="cal connectrequired">\
  <div class="step stepone"><button class="start">Start</button></div>\
  <div class="step lineup hidden">\
    <p class="instruction"></p>\
    <div class="picture"></div>\
    <div class="nudge">' + nudges + '</div>\
    <button class="next">It\'s lined up</button> <button class="cancel">Cancel</button>\
  </div>\
  <div class="step done hidden"><span class="result"></span> <button class="start">Do it again</button></div>\
  <p class="error"></p>\
</div></section>';
  }).join('') + '\
<section><h2>Check it</h2>\
<p>The arm should point straight ahead, with the upper arm upright and the forearm level.</p>\
<div id="check" class="cal connectrequired"><button>Move there</button></div></section>\
<section><h2>The claw</h2>\
<p>To change how far the claw opens and closes, use Adjust limits in the joints menu at the top of the page.</p></section>\
<section><h2>Reset</h2>\
<p>To remove the calibration from all of the joints, click the button below:</p>\
<div id="reset" class="cal connectrequired"><button>Reset</button></div></section>\
</div>';

  function click(el, fn){
    qs(el).addEventListener('click', fn);
  }

  function Calibrator(){
    var self = this;
    // Where the arm has been told to go
    this.angles = {};
    NAMES.forEach(function(name){
      var el = '#' + name + 'Cal ';
      [].forEach.call(qsa(el + '.start'), function(button){ button.addEventListener('click', function(){ self.start(name); }); });
      [].forEach.call(qsa(el + '.nudge button'), function(button){
        button.addEventListener('click', function(){ self.nudge(Number(button.getAttribute('data-by'))); });
      });
      click(el + '.next', self.next.bind(self));
      click(el + '.cancel', function(){ self.cancel(); });
    });
    click('#check button', function(){ self.cancel(); self.move(HOME, function(){ self.getAngles(function(){}); }); });
    click('#reset button', this.reset.bind(this));
    mearm.addEventListener('connectedStateChange', this.connectionHandler.bind(this));
    // The joysticks can be used to line it up as well
    mearm.addEventListener('servoChange', function(angles){
      if(self.moving || self.following) return;
      for(var name in self.angles) if(typeof angles[name] === 'number') self.angles[name] = angles[name];
    });
    // The arm lets go of its servos after a few seconds, and then it could sag while it's being lined up
    window.setInterval(function(){
      if(self.joint && self.connected && !self.moving && !self.following && !document.hidden) self.follow();
    }, 3000);
    if(mearm.connected) this.connectionHandler({state: 'connected'});
    this.updateState();
  }

  Calibrator.prototype = {
    connected: false,
    // The arm's calibration. We can't do anything until we have it
    calibration: undefined,
    // The joint that's being lined up, and which pose it's on
    joint: undefined,
    pose: 0,
    points: [],
    moving: false,
    following: false,
    again: false,

    showStep: function(joint, step){
      var el = '#' + joint + 'Cal ';
      [].forEach.call(qsa(el + '.step'), function(step){ step.classList.add('hidden'); });
      qs(el + step).classList.remove('hidden');
      this.showError(joint, '');
    },
    showError: function(joint, message){
      qs('#' + joint + 'Cal .error').textContent = message;
    },

    // A big move, which the buttons wait for
    move: function(angles, cb){
      var self = this, arg = {duration: 1500};
      for(var name in angles) arg[name] = this.angles[name] = angles[name];
      this.moving = true;
      this.updateState();
      mearm.moveJointsTo(arg, function(state, msg, cancelled){
        if(state !== 'complete') return;
        self.moving = false;
        self.updateState();
        if(cb && !cancelled) cb();
      });
    },
    // Send the arm to this.angles. If that's already happening then it goes to the latest ones afterwards, so that clicking
    // quickly doesn't build up a queue
    follow: function(){
      var self = this, arg = {};
      if(this.following) return this.again = true;
      for(var name in this.angles) arg[name] = this.angles[name];
      this.following = true;
      this.again = false;
      mearm.moveJointsTo(arg, function(state, msg, cancelled){
        if(state !== 'complete') return;
        self.following = false;
        if(cancelled) return;
        if(self.again) return self.follow();
        self.checkPosition();
      });
    },

    start: function(joint){
      if(this.joint) this.cancel();
      this.joint = joint;
      this.points = [];
      this.showPose(0);
    },
    showPose: function(number){
      var joint = this.joint, pose = JOINTS[joint].poses[number], el = '#' + joint + 'Cal ', angles = {};
      this.pose = number;
      this.showStep(joint, '.lineup');
      qs(el + '.instruction').textContent = pose.text;
      qs(el + '.picture').innerHTML = picture(joint, pose.angle);
      for(var name in HOME) angles[name] = name === joint ? pose.angle : HOME[name];
      this.move(angles, this.checkPosition.bind(this));
    },
    nudge: function(by){
      if(!this.joint || this.moving) return;
      this.angles[this.joint] += by;
      this.showError(this.joint, '');
      this.follow();
    },
    // Get where the arm is, and update the sliders in the header
    getAngles: function(cb){
      mearm.getServoState(function(state, msg, cancelled){
        if(state !== 'complete' || cancelled || !msg || !msg.msg) return;
        cb(msg.msg);
        mearm.emitEvent('servoChange', msg.msg);
      });
    },
    // It might not have gone all the way, because of the joint's limits
    checkPosition: function(){
      var self = this, joint = this.joint;
      this.getAngles(function(angles){
        if(!joint || self.joint !== joint || self.following || self.moving) return;
        if(Math.abs(angles[joint] - self.angles[joint]) < 0.1) return;
        self.showError(joint, 'The joint\'s limits don\'t let it go any further. If you have changed them, open Adjust limits at the top of the page and click Defaults. Otherwise, take the servo\'s arm off and put it back on closer to the right position.');
      });
    },
    next: function(){
      var self = this, joint = this.joint, pose = this.pose;
      if(!joint || this.moving) return;
      // This waits for any nudges to finish
      this.getAngles(function(angles){
        if(self.joint !== joint || self.pose !== pose || self.points.length !== pose) return;
        self.points.push({angle: JOINTS[joint].poses[pose].angle, sent: angles[joint]});
        if(self.points.length < 2) return self.showPose(1);
        self.save();
      });
    },
    save: function(){
      var self = this, joint = this.joint, before = this.calibration[joint], arg = {};
      var cal = JointMaths.calibrate(before, this.points);
      arg[joint] = {zero: Number(cal.zero.toFixed(2)), perDegree: Number(cal.perDegree.toFixed(4))};
      this.joint = undefined;
      mearm.setCalibration(arg, function(state, msg, cancelled){
        if(state !== 'complete' || cancelled) return;
        if(!msg || !msg.msg || !JointMaths.same(msg.msg[joint], cal)){
          self.showStep(joint, '.stepone');
          self.showError(joint, 'That\'s too far out to be right, so it hasn\'t been changed. Check that the servo\'s arm is fitted in the right position, and try again.');
          return;
        }
        self.calibration = msg.msg;
        var error = Math.max.apply(null, JOINTS[joint].poses.map(function(pose){ return Math.abs(JointMaths.error(before, cal, pose.angle)); }));
        qs('#' + joint + 'Cal .result').textContent = 'Saved. It was up to ' + error.toFixed(1) + '° out before.';
        self.showStep(joint, '.done');
        // The travel might be different now
        mearm.getLimits();
        self.getAngles(function(){});
      });
    },
    cancel: function(message){
      var joint = this.joint;
      if(!joint) return;
      this.joint = undefined;
      this.again = false;
      if(this.moving && this.connected) mearm.stop();
      this.showStep(joint, '.stepone');
      if(message) this.showError(joint, message);
    },

    reset: function(){
      var self = this;
      if(!confirm('Are you sure you want to remove the calibration?')) return;
      this.cancel();
      mearm.resetCalibration(function(state, msg, cancelled){
        if(state !== 'complete' || cancelled || !msg || !msg.msg) return;
        self.calibration = msg.msg;
        NAMES.forEach(function(name){ self.showStep(name, '.stepone'); });
        mearm.getLimits();
      });
    },

    connectionHandler: function(e){
      var self = this;
      this.connected = e.state === 'connected';
      this.moving = this.following = this.again = false;
      if(!this.connected){
        // It might have been turned off and on again, so we don't know where it is
        this.calibration = undefined;
        this.cancel('The connection to MeArm was lost. Please try that again.');
      }else{
        mearm.getCalibration(function(state, msg){
          if(state !== 'complete') return;
          self.calibration = msg && msg.msg && msg.msg.base ? msg.msg : undefined;
          qs('#oldFirmware').classList.toggle('hidden', !!self.calibration);
          qs('#joints').classList.toggle('hidden', !self.calibration);
          self.updateState();
        });
      }
      this.updateState();
    },
    updateState: function(){
      var ready = this.connected && !!this.calibration, moving = this.moving;
      document.body.classList.toggle('connected', this.connected);
      document.body.classList.toggle('disconnected', !this.connected);
      [].forEach.call(qsa('.cal.connectrequired button'), function(button){
        button.disabled = !ready || (moving && !button.classList.contains('cancel'));
      });
    }
  }
  window.calibrator = new Calibrator();
};
