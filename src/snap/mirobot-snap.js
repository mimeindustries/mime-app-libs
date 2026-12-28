// Mirobot's blocks for Snap! robot-snap.js adds them
(function(){
  var stage;

  addRobotToSnap({
    category: 'mirobot',
    name: 'Mirobot',
    device: function(){ return mirobot; },
    blocks: {
      mirobotForward: {command: 'forward', spec: 'move forward by %n mm', defaults: [100]},
      mirobotBack: {command: 'back', spec: 'move back by %n mm', defaults: [100]},
      mirobotLeft: {command: 'left', spec: 'turn $counterclockwise %n degrees', defaults: [90]},
      mirobotRight: {command: 'right', spec: 'turn $clockwise %n degrees', defaults: [90]},
      mirobotStop: {command: 'stop', spec: 'stop'},
      mirobotPenup: {command: 'penup', spec: 'pen up'},
      mirobotPendown: {command: 'pendown', spec: 'pen down'},
      mirobotBeep: {command: 'beep', spec: 'beep for %n seconds', defaults: [0.5], convert: function(seconds){ return Math.round(seconds * 1000); }},
      mirobotBumpSensor: {state: 'collideState', spec: 'bump sensor'},
      mirobotLineSensor: {state: 'followState', spec: 'line sensor'},
      mirobotBumpEvent: {event: 'bump', spec: 'when I bump into something'},
      mirobotLineEvent: {event: 'line', spec: 'when the line sensor changes'}
    },
    palette: ['mirobotForward', 'mirobotBack', 'mirobotLeft', 'mirobotRight', 'mirobotStop', '-', 'mirobotPenup', 'mirobotPendown', '-',
      'mirobotBeep', '-', 'mirobotBumpSensor', '-', 'mirobotLineSensor', '-', 'mirobotBumpEvent', 'mirobotLineEvent'],

    // Mirobot only tells us about its sensors when something needs them
    onStart: function(newStage){
      var alreadyListening = !!stage;
      stage = newStage;
      if(!alreadyListening){
        mirobot.addEventListener('collide', function(){ if(stage.listenForBumps) fireSnapRobotEvent(stage, 'bump'); });
        mirobot.addEventListener('follow', function(){ if(stage.listenForLines) fireSnapRobotEvent(stage, 'line'); });
      }
      stage.listenForBumps = hasSnapRobotEvent(stage, 'bump');
      stage.listenForLines = hasSnapRobotEvent(stage, 'line');
      if(stage.listenForBumps) mirobot.collideSensorNotify(true);
      if(stage.listenForLines) mirobot.followSensorNotify(true);
    },
    onStop: function(){
      if(!stage) return;
      if(stage.listenForBumps && mirobot.connected) mirobot.collideSensorNotify(false);
      if(stage.listenForLines && mirobot.connected) mirobot.followSensorNotify(false);
      stage.listenForBumps = stage.listenForLines = false;
    }
  });
})();
