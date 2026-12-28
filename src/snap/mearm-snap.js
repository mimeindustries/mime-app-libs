// MeArm's blocks for Snap! robot-snap.js adds them
addRobotToSnap({
  category: 'mearm',
  name: 'MeArm',
  device: function(){ return mearm; },
  blocks: {
    mearmOpenGrip: {command: 'openGrip', spec: 'open grip'},
    mearmCloseGrip: {command: 'closeGrip', spec: 'close grip'},
    mearmMoveBaseTo: {command: 'moveBaseTo', spec: 'move base to %n degrees', defaults: [0]},
    mearmMoveRightTo: {command: 'moveRightTo', spec: 'move right to %n degrees', defaults: [0]},
    mearmMoveLeftTo: {command: 'moveLeftTo', spec: 'move left to %n degrees', defaults: [0]},
    mearmMoveGripTo: {command: 'moveGripTo', spec: 'move grip to %n degrees', defaults: [0]},
    mearmStop: {command: 'stop', spec: 'stop'}
  },
  palette: ['mearmOpenGrip', 'mearmCloseGrip', 'mearmMoveBaseTo', 'mearmMoveRightTo', 'mearmMoveLeftTo', 'mearmMoveGripTo', 'mearmStop']
});
