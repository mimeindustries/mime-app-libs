// Mirobot start-up code for the Calibrate app (/a/calibrate.js).
// index.html calls init() once this file has loaded.
var init = function(){
  loadFile('/a/calibrate.css', 'css');

  var slackWheel = function(side, name){
    return '<div class="wheel" id="' + side + 'Slack">' + name + ' wheel: <button class="start">Start</button> <button class="less">-1</button> <span class="steps">0</span> steps <button class="more">+1</button> <button class="stop">Stop</button></div>';
  }
  var gap = function(side){
    return '<input type="text" value="0" class="' + side + 'Gap"> mm to the <select class="' + side + 'Side"><option value="1">right</option><option value="-1">left</option></select>';
  }

  qs('#app').innerHTML = '\
<h1>Calibrate Mirobot</h1>\
<p>This app will help you make Mirobot more accurate. Do the steps in order, with a pen fitted and Mirobot on a piece of paper.</p>\
<div id="slackStep">\
  <h2>Step one: the slack in the gears</h2>\
  <p>The gears in Mirobot\'s motors have some play in them, which makes Mirobot less accurate when the motors change direction. When you click start, the motor will turn one way, stop for a moment and then turn back, over and over.</p>\
  <p>Rest a finger lightly on the edge of the wheel, because the first movements are too small to see. You will hear the motor every time, but only the wheel matters. Add steps until you feel the wheel just start to twitch, then take one off and click stop. If it is moving straight away, take steps off until it stops. Then do the other wheel. Right and left are from behind Mirobot, looking forwards.</p>\
  <p>It doesn\'t need to be perfect. What matters most is judging both wheels in the same way, so if you can\'t tell, use the same number for both. 14 is the normal setting.</p>\
  <div id="slack" class="cal connectrequired">' + slackWheel('right', 'Right') + slackWheel('left', 'Left') + '</div>\
</div>\
<p id="oldFirmware" class="hidden">Update Mirobot\'s firmware to calibrate the slack in the gears and the balance of the wheels.</p>\
<h2>Step two: the distance</h2>\
<p>Enter the longest length of line that you can fit on the paper and click the draw button. The longer the line is, the more accurate the calibration will be. You will need a ruler. Measure from the middle of one end to the middle of the other, because the thickness of the pen makes the line look longer.</p>\
<div id="distance" class="cal connectrequired">\
  <div class="step stepone">Enter the length of line you want to draw: <input type="text" value="150" class="desired"> mm <button class="draw">Draw</button></div>\
  <div class="step steptwo hidden">Drawing the line</div>\
  <div class="step stepthree hidden">Enter the length of the line that was drawn: <input type="text" value="" class="actual"> mm <button class="calibrate">Calibrate</button></div>\
  <div class="step stepfour hidden">Distance calibration complete <button class="again">Check it again</button></div>\
  <p class="error"></p>\
</div>\
<h2>Step three: turning and wheel balance</h2>\
<p>Mirobot will draw a line away from you, turn around and come back. The end should meet the start. Do this twice, turning right the first time and left the second time.</p>\
<div id="turn" class="cal connectrequired">\
  <div class="step stepone">Length of the lines: <input type="text" value="200" class="length"> mm <button class="drawRight">Draw the first one</button></div>\
  <div class="step steptwo hidden">Now move Mirobot to a clean bit of paper. <button class="drawLeft">Draw the second one</button></div>\
  <div class="step drawing hidden">Drawing</div>\
  <div class="step stepthree hidden">\
    <p>Look at each drawing from the end where Mirobot started. How far to the side of the start did the line end?</p>\
    <p>First one: ' + gap('right') + '</p><p>Second one: ' + gap('left') + '</p>\
    <button class="calibrate">Calibrate</button>\
  </div>\
  <div class="step stepfour hidden">Great job! Your Mirobot is now calibrated and ready to draw! <button class="again">Check it again</button></div>\
  <p class="error"></p>\
</div>\
<div id="speedStep" class="hidden">\
  <h2>Speed</h2>\
  <p>Mirobot can be more accurate when moving slowly, but drawings take longer. This is used for everything that Mirobot does. You don\'t need to calibrate again after changing it.</p>\
  <div id="speed" class="cal connectrequired"><label>Speed: <select><option value="100">Normal</option><option value="75">Slower</option><option value="50">Half speed</option></select></label></div>\
</div>\
<h2>Reset</h2>\
<p>To reset the calibration to the factory default, click the button below:</p>\
<div id="reset" class="cal connectrequired"><button>Reset</button></div>';

  function click(el, fn){
    qs(el).addEventListener('click', fn);
  }

  function Calibrator(){
    var self = this;
    this.mirobot = new Mirobot();
    this.setupSlack('right');
    this.setupSlack('left');
    this.setupDistance();
    this.setupTurn();
    click('#reset button', this.reset.bind(this));
    qs('#speed select').addEventListener('change', function(){ self.mirobot.setSpeed(this.value); });
    this.updateConnectionState();
    this.connect();
    // Otherwise the motors carry on after leaving the page
    window.addEventListener('pagehide', function(){ if(self.rocking && self.connected) self.mirobot.stop(); });
  }

  Calibrator.prototype = {
    connected: false,
    // Older firmware doesn't use the slack and can't balance the wheels
    canBalance: false,
    canSetSpeed: false,
    moveCal: 1,
    turnCal: 1,
    balance: 0,
    maxSlack: 49,

    showStep: function(section, step){
      [].forEach.call(qsa(section + ' .step'), function(el){ el.classList.add('hidden'); });
      qs(section + ' ' + step).classList.remove('hidden');
      this.showError(section, '');
    },
    showError: function(section, message){
      qs(section + ' .error').textContent = message;
    },

    // The gears may be loose from Mirobot being picked up, so do a small move to tighten them
    prepare: function(){
      this.mirobot.penup();
      this.mirobot.back(10);
      this.mirobot.forward(10);
      this.mirobot.pendown();
    },
    // Lift the pen and call back when all of the drawing is finished
    // section and step are what to go back to if it gets interrupted
    finish: function(section, step, cb){
      var self = this;
      this.drawing = {section: section, step: step};
      this.mirobot.penup(function(state, msg, cancelled){
        if(state !== 'complete' || cancelled) return;
        self.drawing = undefined;
        cb();
      });
    },

    setupSlack: function(side){
      var self = this, el = '#' + side + 'Slack ', steps = 0;
      var calibrate = side === 'right' ? 'calibrateRightSlack' : 'calibrateLeftSlack';
      var show = function(amount){
        steps = Math.max(0, Math.min(self.maxSlack, amount));
        qs(el + '.steps').textContent = steps;
      }
      var set = function(amount){
        show(amount);
        self.mirobot[calibrate](steps);
        self.rocking = true;
      }
      click(el + '.start', function(){ set(steps); });
      click(el + '.more', function(){ set(steps + 1); });
      click(el + '.less', function(){ set(steps - 1); });
      click(el + '.stop', function(){ self.rocking = false; self.mirobot.stop(); });
      this[side + 'SlackLoaded'] = show;
    },

    setupDistance: function(){
      click('#distance .draw', this.distanceDraw.bind(this));
      click('#distance .calibrate', this.distanceCalibrate.bind(this));
      click('#distance .again', this.showStep.bind(this, '#distance', '.stepone'));
    },
    distanceDraw: function(){
      var distance = Math.round(Number(qs('#distance .desired').value));
      if(!(distance > 0)) return this.showError('#distance', 'Please enter the length as a number');
      if(!confirm("Running the calibration program will make changes to Mirobot’s software. Are you sure you want to do this?")) return;
      // Otherwise the measurement of the last line could be used again by mistake, which corrects it twice
      qs('#distance .actual').value = '';
      this.showStep('#distance', '.steptwo');
      this.prepare();
      this.mirobot.forward(distance);
      this.finish('#distance', '.stepone', this.showStep.bind(this, '#distance', '.stepthree'));
    },
    distanceCalibrate: function(){
      var self = this;
      var desired = Math.round(Number(qs('#distance .desired').value));
      var newCal = CalibrationMaths.distance(this.moveCal, desired, Number(qs('#distance .actual').value));
      if(newCal === null) return this.showError('#distance', 'That doesn\'t look right. Please check the length');
      this.mirobot.calibrateMove(newCal, function(state, msg, cancelled){
        if(state !== 'complete' || cancelled) return;
        self.moveCal = newCal;
        self.showStep('#distance', '.stepfour');
      });
    },

    setupTurn: function(){
      click('#turn .drawRight', this.turnDraw.bind(this, 'right', '.steptwo'));
      click('#turn .drawLeft', this.turnDraw.bind(this, 'left', '.stepthree'));
      click('#turn .calibrate', this.turnCalibrate.bind(this));
      click('#turn .again', this.showStep.bind(this, '#turn', '.stepone'));
    },
    turnDraw: function(direction, nextStep){
      var length = Math.round(Number(qs('#turn .length').value));
      if(!(length >= 50)) return this.showError('#turn', 'Please enter a length of at least 50 mm');
      this.turnLength = length;
      if(direction === 'right') qs('#turn .rightGap').value = qs('#turn .leftGap').value = '0';
      this.showStep('#turn', '.drawing');
      this.prepare();
      this.mirobot.forward(length);
      this.mirobot.turn(direction, 180);
      this.mirobot.forward(length);
      this.finish('#turn', direction === 'right' ? '.stepone' : '.steptwo', this.showStep.bind(this, '#turn', nextStep));
    },
    turnCalibrate: function(){
      var self = this;
      var gap = function(side){
        return Number(qs('#turn .' + side + 'Gap').value) * Number(qs('#turn .' + side + 'Side').value);
      }
      var cal = CalibrationMaths.turnAndBalance(this.turnCal, this.balance, this.turnLength, gap('right'), gap('left'));
      if(cal === null) return this.showError('#turn', 'That doesn\'t look right. Please check the measurements');
      if(this.canBalance) this.mirobot.calibrateBalance(cal.balance.toFixed(5));
      this.mirobot.calibrateTurn(cal.turn, function(state, msg, cancelled){
        if(state !== 'complete' || cancelled) return;
        self.turnCal = cal.turn;
        if(self.canBalance) self.balance = cal.balance;
        self.showStep('#turn', '.stepfour');
      });
    },

    reset: function(){
      var self = this;
      if(confirm("Are you sure you want to reset the calibration values?")){
        this.mirobot.resetCalibration(function(state, msg, cancelled){
          if(state === 'complete' && !cancelled) self.loadCalibration();
        });
      }
    },

    connect: function(){
      this.mirobot.addEventListener('connectedStateChange', this.connectionHandler.bind(this));
      this.mirobot.connect('ws://' + (window.hashConfig['m'] || window.location.hostname) + ':8899/websocket');
    },
    connectionHandler: function(e){
      var self = this;
      this.connected = e.state === 'connected';
      this.updateConnectionState();
      if(!this.connected){
        if(this.drawing){
          this.showStep(this.drawing.section, this.drawing.step);
          this.showError(this.drawing.section, 'The connection to Mirobot was lost. Please try that again on a clean bit of paper');
          this.drawing = undefined;
        }
        return;
      }
      this.mirobot.version(function(state, msg){
        if(!msg) return;
        // The version is like 3.1.2, where the first number is the hardware
        var version = String(msg.msg).split('.').map(Number);
        self.canBalance = version[1] > 1 || (version[1] === 1 && version[2] >= 2);
        self.canSetSpeed = version[1] > 1 || (version[1] === 1 && version[2] >= 2);
        qs('#speedStep').classList.toggle('hidden', !self.canSetSpeed);
        qs('#slackStep').classList.toggle('hidden', !self.canBalance);
        qs('#oldFirmware').classList.toggle('hidden', self.canBalance);
        self.loadCalibration();
      });
    },
    loadCalibration: function(){
      var self = this;
      var load = function(cmd, cb){
        self.mirobot[cmd](function(state, msg){
          if(state === 'complete' && msg) cb(Number(msg.msg));
        });
      }
      load('moveCalibration', function(value){ self.moveCal = value; });
      load('turnCalibration', function(value){ self.turnCal = value; });
      if(this.canSetSpeed) load('speed', this.showSpeed);
      if(this.canBalance){
        load('wheelBalance', function(value){ self.balance = value; });
        load('slackCalibration', this.rightSlackLoaded);
        load('leftSlackCalibration', this.leftSlackLoaded);
      }
    },
    showSpeed: function(speed){
      var select = qs('#speed select');
      select.value = speed;
      if(select.value === String(speed)) return;
      // It was set to something else with a command
      select.insertAdjacentHTML('beforeend', '<option value="' + speed + '">' + speed + '%</option>');
      select.value = speed;
    },
    updateConnectionState: function(){
      var connected = this.connected;
      document.body.classList.toggle('connected', connected);
      document.body.classList.toggle('disconnected', !connected);
      [].forEach.call(qsa('.cal.connectrequired button, #speed select'), function(button){ button.disabled = !connected; });
    }
  }
  new Calibrator();

};
