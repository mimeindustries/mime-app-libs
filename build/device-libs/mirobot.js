var MimeDevice = function(url){
  this.url = url;
  if(url) this.connect();
  this.cbs = {};
  this.listeners = [];
  this.connected = false;
  this.error = false;
  this.timeoutTimer = undefined;
  this.retryTimer = undefined;
  this.unreadable = 0;
  this.devices = {};
  this.discoveryURL = undefined;
  this.deviceState = 'idle',
  this.msg_stack = [],
  this.immediateCmds = ['stop', 'pause', 'resume', 'ping', 'version']

  this.connect = function(url){
    if(url) this.url = url;
    if(!this.connected && !this.error && this.url){
      var self = this;
      this.has_connected = false;
      this.ws = new WebSocket(this.url);
      this.ws.onmessage = function(ws_msg){self.handle_msg(ws_msg)};
      this.ws.onopen = function(){
        self.connected = true;
        self.version(function(){
          self.setConnectedState(true);
        });
      }
      this.ws.onerror = function(err){self.handleError(err)}
      this.ws.onclose = function(err){self.handleError(err)}
      this.connTimeout = window.setTimeout(function(){
        if(!self.connected){
          self.ws.close();
        }
      }, 1000);
    }
  }
  
  this.fetchDevices = function(cb){
    if(!this.discoveryURL) return cb(false);
    var self = this;
    var req = new XMLHttpRequest();
    req.addEventListener("load", function(){
      var resp = JSON.parse(this.responseText);
      if(resp.devices && resp.devices.length > 0){
        for(var i = 0; i< resp.devices.length; i++){
          self.devices[resp.devices[i].address] = resp.devices[i];
        }
        cb(self.devices);
      }
    });
    req.addEventListener("error", function(e){
      console.log('Error fetching devices list');
      console.log(e);
    });
    req.open("GET", this.discoveryURL);
    req.send();
  }

  this.disconnect = function(){
    this.connected = false;
    this.error = false
    this.ws.onerror = function(){};
    this.ws.onclose = function(){};
    this.ws.close();
  }

  this.setConnectedState = function(state){
    var self = this;
    clearTimeout(self.connTimeout);
    self.connected = state;
    if(state){ self.has_connected = true; }
    setTimeout(function(){
      self.emitEvent('readyStateChange', {state: (self.ready() ? 'ready' : 'notReady')});
      self.emitEvent('connectedStateChange', {state: (self.connected ? 'connected' : 'disconnected')});
    }, 500);
    // Try to auto reconnect if disconnected
    if(state){
      if(self.reconnectTimer){
        clearTimeout(self.reconnectTimer);
        self.reconnectTimer = undefined;
      }
    }else{
      if(!self.reconnectTimer){
        self.reconnectTimer = setTimeout(function(){
          self.reconnectTimer = undefined;
          self.connect();
        }, 5000);
      }
    }
  }

  this.setSimulator = function(sim){
    this.sim = sim;
  }

  this.setSimulating = function(s){
    this.simulating = s;
    this.emitEvent('readyStateChange', {state: (this.ready() ? 'ready' : 'notReady')});
  }

  this.ready = function(){
    return this.connected || this.simulating;
  }
  
  this.emitEvent = function(event, msg){
    if(typeof this.listeners[event] !== 'undefined'){
      for(var i = 0; i< this.listeners[event].length; i++){
        this.listeners[event][i](msg);
      }
    }
  }

  this.addEventListener = function(event, listener){
    this.listeners[event] =  this.listeners[event] || [];
    this.listeners[event].push(listener);
  }

  this.handleError = function(err){
    if(err instanceof CloseEvent || err === 'Timeout'){
      if(this.ws.readyState === WebSocket.OPEN){
        this.ws.close();
      }
      // Drop anything waiting for the device, but let the simulator carry on while we try to reconnect
      var self = this;
      var current = this.msg_stack[0];
      this.msg_stack = this.msg_stack.filter(function(msg){
        return self.simulating && self.sim && self.sim.supports(msg);
      });
      if(!current || this.msg_stack[0] !== current){
        this.deviceState = 'idle';
        this.process_msg_queue();
      }
    }else{
      console.log(err);
    }
    this.setConnectedState(false);
  }

  this.send = function(msg, cb){
    msg.id = Math.random().toString(36).substr(2, 10)
    if(cb){
      this.cbs[msg.id] = cb;
    }
    //if(msg.arg){ msg.arg = msg.arg.toString(); }
    if(this.immediateCmds.indexOf(msg.cmd) >= 0){
      this.send_msg(msg);
    }else{
      if(this.msg_stack.length === 0){
        this.emitEvent('programStart');
      }
      this.msg_stack.push(msg);
      this.process_msg_queue();
    }
  }
  
  this.send_msg = function(msg){
    var self = this;
    console.log(msg);
    if(this.simulating && this.sim && this.sim.supports(msg)){
      this.sim.send(msg, function(msg){ self.handle_msg(msg) });
    }else if(this.connected){
      this.ws.send(JSON.stringify(msg));
      if(this.timeoutTimer) clearTimeout(this.timeoutTimer);
      this.timeoutTimer = window.setTimeout(function(){ self.handleError("Timeout") }, 3000);
    }
  }
  
  this.process_msg_queue = function(){
    if(this.deviceState === 'idle' && this.msg_stack.length > 0){
      this.deviceState = 'receiving';
      this.send_msg(this.msg_stack[0]);
    }
  }
  
  // The first command in the queue has finished, so move on to the next one
  this.finish_msg = function(msg){
    var id = this.msg_stack[0].id;
    var cb = this.cbs[id];
    delete this.cbs[id];
    if(cb){
      // An error in here mustn't hold up the queue
      try {
        cb('complete', msg);
      } catch (e) {
        console.error(e);
      }
    }
    this.msg_stack.shift();
    this.unreadable = 0;
    if(this.msg_stack.length === 0){
      this.emitEvent('programComplete');
    }
    this.deviceState = 'idle';
    this.process_msg_queue();
  }

  this.skip_msg = function(error){
    console.warn('Skipped ' + this.msg_stack[0].cmd + ': ' + error);
    // There's no result, so msg is left out
    this.finish_msg({status: 'error', id: this.msg_stack[0].id, error: error});
  }

  // Send the first command in the queue again, unless something has happened to it in the meantime
  this.retry_msg = function(){
    var self = this;
    var msg = this.msg_stack[0];
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(function(){
      if(self.msg_stack[0] === msg && self.deviceState === 'receiving') self.send_msg(msg);
    }, 500);
  }

  this.handle_msg = function(msg){
    if(typeof msg === 'object' && typeof msg.data === 'string') msg = JSON.parse(msg.data);
    console.log(msg);
    clearTimeout(this.timeoutTimer);
    if(msg.status === 'notify'){
      this.emitEvent(msg.id, msg.msg);
      return;
    }
    if(this.msg_stack.length > 0 && this.msg_stack[0].id == msg.id){
      if(msg.status === 'accepted'){
        if(this.cbs[msg.id]){
          this.cbs[msg.id]('started', msg);
        }
        this.deviceState = 'running';
      }else if(msg.status === 'complete'){
        this.finish_msg(msg);
      }else if(msg.status === 'error' && this.deviceState === 'receiving'){
        if(msg.msg === 'Command not recognised' || msg.msg === 'No cmd'){
          // This is never going to work, so carry on without it
          this.skip_msg(msg.msg);
        }else{
          // It's still busy with something else, e.g. from another browser. Missing out a command
          // would spoil the rest of the program, so wait for it to finish
          this.retry_msg();
        }
      }
    }else if(msg.status === 'error' && !msg.id && msg.msg !== 'Too many connections'){
      // The device couldn't read a message and can't tell us which one. It's only likely to be ours
      // if we're waiting to hear back, and if it keeps happening then there's something wrong with it
      if(this.msg_stack.length > 0 && this.deviceState === 'receiving'){
        if(this.unreadable++ < 10){
          this.retry_msg();
        }else{
          this.skip_msg(msg.msg);
        }
      }
    }else{
      if(this.cbs[msg.id]){
        this.cbs[msg.id]('complete', msg);
        delete this.cbs[msg.id];
      }
    }
    if(msg.status && msg.status === 'error' && msg.msg === 'Too many connections'){
      this.error = true;
      this.emitEvent('error');
    }
  }
  
  this.stop = function(cb){
    var self = this;
    this.send({cmd:'stop'}, function(state, msg, recursion){
      if(state === 'complete' && !recursion){
        Object.keys(self.cbs).forEach(function(id){
          // An error in one of these mustn't prevent the queue from being cleared
          try {
            self.cbs[id]('complete', {status: 'complete', id: id}, true);
          } catch (e) {
            console.error(e);
          }
        });
        self.deviceState = 'idle';
        self.msg_stack = [];
        self.cbs = {};
        self.emitEvent('programComplete');
        if(cb){ cb(state); }
      }
    });
  },
  
  this.addCmd = function(cmd){
    this[cmd] = function(arg1, arg2){
      var msg = {cmd: cmd};
      if(typeof arg1 === 'undefined'){
        // No args or callback
        this.send(msg);
      }else if(typeof arg1 !== 'undefined'){
        if(typeof arg1 === 'function'){
          // No args, just a callback
          this.send(msg, arg1);
        }else if(typeof arg2 === 'undefined'){
          // Args but no callback
          msg.arg = arg1;
          this.send(msg);
        }else if(typeof arg2 === 'function'){
          // Args and a callback
          msg.arg = arg1;
          this.send(msg, arg2);
        }
      }
    }
  }
  
  this.addCmd('ping');
  this.addCmd('version');
  this.addCmd('getConfig');
  this.addCmd('setConfig');
  this.addCmd('resetConfig');
  this.addCmd('startWifiScan');
  this.addCmd('pause');
  this.addCmd('resume');
  this.addCmd('updateFirmware');
  this.addCmd('updateUI');
}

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
