var Mirobot = function(url){
  MimeDevice.call(this, url);

  this.addCmd('forward');
  this.addCmd('back');
  this.addCmd('left');
  this.addCmd('right');
  this.addCmd('penup');
  this.addCmd('pendown');
  this.addCmd('beep');
  this.addCmd('collide');
  this.addCmd('follow');
  this.addCmd('slackCalibration');
  this.addCmd('moveCalibration');
  this.addCmd('turnCalibration');
  this.addCmd('resetCalibration');
  this.addCmd('leftSlackCalibration');
  this.addCmd('wheelBalance');
  this.addCmd('speed');

  this.move = function(direction, distance, cb){
    this.send({cmd: direction, arg: distance}, cb);
  }

  this.turn = function(direction, angle, cb){
    if(angle < 0){
      angle = -angle;
      direction = (direction === 'left' ? 'right' : 'left')
    }
    this.send({cmd: direction, arg: angle}, cb);
  }

  // The angle is in degrees and the radius is in mm. A negative radius curves to the left.
  // Older firmware than 3.1.2 doesn't curve properly
  this.arc = function(angle, radius, cb){
    this.send({cmd: 'arc', arg: [Number(angle), Number(radius)]}, cb);
  }

  this.calibrateSlack = function(steps, cb){
    this.send({cmd: 'calibrateSlack', arg: "" + steps}, cb);
  }

  // These need firmware version 3.1.2 or newer
  this.calibrateRightSlack = function(steps, cb){
    this.send({cmd: 'calibrateRightSlack', arg: "" + steps}, cb);
  }

  this.calibrateLeftSlack = function(steps, cb){
    this.send({cmd: 'calibrateLeftSlack', arg: "" + steps}, cb);
  }

  this.calibrateBalance = function(amount, cb){
    this.send({cmd: 'calibrateBalance', arg: "" + amount}, cb);
  }

  // A percentage of the normal speed, from 25 to 100. This needs firmware version 3.1.2 or newer
  this.setSpeed = function(percent, cb){
    this.send({cmd: 'setSpeed', arg: "" + percent}, cb);
  }

  this.calibrateMove = function(factor, cb){
    this.send({cmd: 'calibrateMove', arg: "" + factor}, cb);
  }

  this.calibrateTurn = function(factor, cb){
    this.send({cmd: 'calibrateTurn', arg: "" + factor}, cb);
  }

  // The state is always fetched because the device doesn't tell us when a sensor is released
  this.collideState = function(cb){
    this.send({cmd: 'collideState'}, function(state, msg){
      if(state === 'complete' && cb) cb(msg.msg);
    });
  }

  this.followState = function(cb){
    this.send({cmd: 'followState'}, function(state, msg){
      if(state === 'complete' && cb) cb(msg.msg);
    });
  }

  // Changes are sent as 'collide' and 'follow' events
  this.collideSensorNotify = function(state, cb){
    this.send({cmd: 'collideNotify', arg: (state ? 'true' : 'false')}, cb);
  }

  this.followSensorNotify = function(state, cb){
    this.send({cmd: 'followNotify', arg: (state ? 'true' : 'false')}, cb);
  }
}
