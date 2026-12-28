// A pretend Mirobot or MeArm which speaks the same protocol as the firmware
const {WebSocketServer} = require('ws');

const immediate = {
  version: robot => robot.version,
  getConfig: robot => ({ap_ssid: robot.name, ap_encrypted: !!robot.password}),
  setConfig: (robot, arg) => {
    if(arg.ap_ssid) robot.name = arg.ap_ssid;
    if(arg.ap_pass) robot.password = arg.ap_pass;
  },
  collideState: () => 'left',
  followState: () => 12,
  speed: robot => robot.speed,
  slackCalibration: () => 14,
  leftSlackCalibration: () => 14,
  setSpeed: (robot, arg) => { robot.speed = Number(arg); },
  moveCalibration: robot => robot.moveCal,
  calibrateMove: (robot, arg) => { robot.moveCal = Number(arg); },
  turnCalibration: robot => robot.turnCal,
  calibrateTurn: (robot, arg) => { robot.turnCal = Number(arg); },
  wheelBalance: robot => robot.balance,
  calibrateBalance: (robot, arg) => { robot.balance = Number(arg); },
  collideNotify: () => undefined,
  followNotify: () => undefined,
  getLimits: robot => robot.limits,
  getServoState: robot => robot.angles,
  ping: () => undefined,
  pause: robot => { robot.paused = true; },
  resume: robot => { robot.paused = false; }
};
const moves = ['forward', 'back', 'left', 'right', 'penup', 'pendown', 'beep', 'arc', 'openGrip', 'closeGrip', 'moveBaseTo', 'moveRightTo', 'moveLeftTo', 'moveGripTo', 'moveJointsTo'];

class Robot {
  // moveTime is how long each move takes in ms
  constructor(moveTime){
    Object.assign(this, {moveTime, name: 'Mirobot-1234', password: 'longenough', version: '3.1.2', speed: 100, moveCal: 1, turnCal: 1, balance: 0, paused: false, received: [], finished: [],
      limits: {base: {min: -90, max: 90, travelMin: -90, travelMax: 90}, right: {min: 0, max: 80, travelMin: 0, travelMax: 90}, left: {min: 0, max: 135, travelMin: 0, travelMax: 135}, grip: {min: 0, max: 90, travelMin: 0, travelMax: 90}},
      angles: {base: 0, right: 45, left: 45, grip: 0}});
  }

  start(){
    this.server = new WebSocketServer({port: 8899});
    this.server.on('connection', socket => socket.on('message', data => this.handle(JSON.parse(data))));
    return new Promise(resolve => this.server.on('listening', resolve));
  }

  // Like turning it off
  async stop(){
    clearTimeout(this.timer);
    this.current = undefined;
    this.server.clients.forEach(c => c.terminate());
    await new Promise(resolve => this.server.close(resolve));
  }

  // Everything that has been received, apart from what the page sends by itself. E.g. 'forward:100'
  get commands(){
    return this.received.filter(m => !['version', 'getConfig', 'speed', 'startWifiScan', 'getLimits', 'getServoState', 'ping'].includes(m.cmd)).map(this.describe);
  }
  get moves(){
    return this.received.filter(m => moves.includes(m.cmd)).map(this.describe);
  }
  describe(m){ return m.arg === undefined ? m.cmd : m.cmd + ':' + (typeof m.arg === 'object' ? JSON.stringify(m.arg) : m.arg); }

  // The replies go to every browser that's connected
  reply(status, id, msg){
    this.server.clients.forEach(c => c.send(JSON.stringify({status, id, msg})));
  }

  // Tell the browsers about a sensor
  notify(id, msg){
    this.reply('notify', id, msg);
  }

  handle(m){
    this.received.push(m);
    if(m.cmd === 'stop'){
      // It replies to the stop first, and then says that the move which was cut short is complete
      this.paused = false;
      this.reply('complete', m.id);
      if(this.current){
        clearTimeout(this.timer);
        const id = this.current.id;
        this.current = undefined;
        this.reply('complete', id);
      }
    }else if(m.cmd === 'resetConfig'){
      // It restarts without replying
      this.password = '';
      this.name = 'Mirobot-1234';
      this.server.clients.forEach(c => c.terminate());
    }else if(immediate[m.cmd]){
      this.reply('complete', m.id, immediate[m.cmd](this, m.arg));
    }else if(!moves.includes(m.cmd)){
      this.reply('error', m.id, 'Command not recognised');
    }else if(this.current){
      this.reply('error', m.id, 'Previous command not finished');
    }else{
      this.current = m;
      this.reply('accepted', m.id);
      this.move();
    }
  }

  move(){
    this.timer = setTimeout(() => {
      if(this.paused) return this.move();
      const m = this.current;
      this.current = undefined;
      this.finished.push(this.describe(m));
      this.reply('complete', m.id);
    }, this.moveTime);
  }
}

module.exports = Robot;
