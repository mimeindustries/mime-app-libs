function MearmRunner(mearm, workspace){
  var self = this;
  this.mearm = mearm;
  this.stack = [];
  
  this.run = function(prog){
    var self = this;
    this.stack = [];
    try {
      eval(prog);
    } catch (e) {
      // Null is thrown for infinite loop.
      // Otherwise, abnormal termination is a user error.
      if (e !== Infinity) {
        alert(e);
      }
    }
    this.runNext();
  }
  
  var done = function(){
    return function(msg){
      if(msg === 'complete') self.runNext();
    }
  }
  
  var runCmd = function(fn, el){
    return function(){
      self.highlight(el);
      fn();
    }
  }
  
  this.highlight = function(id){
    workspace.highlightBlock(id || null);
  }
  
  this.runNext = function(){
    if(this.stack.length > 0){
      var next = this.stack.shift();
      next();
    }else{
      this.highlight();
    }
  }
  
  this.openGrip = function(el){
    this.stack.push(runCmd(function(){ self.mearm.openGrip(done()) }, el));
  }
  this.closeGrip = function(el){
    this.stack.push(runCmd(function(){ self.mearm.closeGrip(done()) }, el));
  }
  this.moveBaseTo = function(angle, el){
    this.stack.push(runCmd(function(){ self.mearm.moveBaseTo(angle, done()) }, el));
  }
  this.moveRightTo = function(angle, el){
    this.stack.push(runCmd(function(){ self.mearm.moveRightTo(angle, done()) }, el));
  }
  this.moveLeftTo = function(angle, el){
    this.stack.push(runCmd(function(){ self.mearm.moveLeftTo(angle, done()) }, el));
  }
  this.moveGripTo = function(angle, el){
    this.stack.push(runCmd(function(){ self.mearm.moveGripTo(angle, done()) }, el));
  }
}


// options (optional): extra Blockly.inject options, e.g. {media: '/images/'} for where Blockly's images and sounds are
function MearmBlockly(editorId, controlsId, lang, options){
  this.editorId = editorId;
  this.el = document.getElementById(editorId);
  this.lang = lang;
  this.options = options || {};
  this.initControls(controlsId);
  this.init(editorId);
  this.el.classList.remove('hidden');
  this.resize();
}

MearmBlockly.prototype = {
  init: function(id){
    var self = this;

    var injectOptions = {
      toolbox: document.getElementById('toolbox'),
      media: '/a/bm/',
      sounds: !window.smallBuild,
      // Rounded blocks, like the ones in Scratch
      renderer: 'zelos',
      theme: this.theme(),
      grid: {spacing: 30, length: 2, colour: '#c3d0de'},
      trashcan: true,
      zoom: {controls: true, wheel: false, pinch: true, startScale: 0.75, minScale: 0.4, maxScale: 2},
      move: {scrollbars: true, drag: true, wheel: true}
    };
    for(var key in this.options){
      if(this.options.hasOwnProperty(key)) injectOptions[key] = this.options[key];
    }
    this.workspace = Blockly.inject(this.editorId, injectOptions);

    window.addEventListener('resize', function(){ self.resize(); });
  },
  theme: function(){
    var blocks = {}, categories = {};
    // MeArm's own colours (src/mearm-wifi/theme/base.scss)
    var blue = '#2f63d8', navy = '#1b365d', slate = '#4a5f7d', ice = '#edf4fa', line = '#c3d0de';
    var colours = {robot: blue, logic: slate, loop: navy, math: slate, list: slate, variable: slate, procedure: slate};
    for(var name in colours){
      blocks[name + '_blocks'] = {colourPrimary: colours[name]};
      categories[name + '_category'] = {colour: colours[name]};
    }
    return Blockly.Theme.defineTheme('robot', {
      name: 'robot',
      base: Blockly.Themes.Zelos,
      blockStyles: blocks,
      categoryStyles: categories,
      componentStyles: {toolboxBackgroundColour: ice, toolboxForegroundColour: navy, flyoutBackgroundColour: ice, flyoutForegroundColour: navy, flyoutOpacity: 1, scrollbarColour: line},
      fontStyle: {family: 'Roboto, Arial, sans-serif'}
    });
  },
  initControls: function(id){ 
    var self = this;
    this.controls = document.getElementById(id);
    this.controls.querySelector('.run').addEventListener('click', function(){ self.clickRun(); })
    this.controls.querySelector('.pause').addEventListener('click', function(){ self.clickPause(); })
    this.controls.querySelector('.stop').addEventListener('click', function(){ self.clickStop(); })
    this.controls.querySelector('.clear').addEventListener('click', function(){ self.clickClear(); })
    this.controls.classList.remove('hidden');
  },
  resize: function(){
    // Find the top of the buttons
    var height = window.innerHeight - document.getElementById(this.editorId).offsetTop - this.controls.getBoundingClientRect().height - 10;
    document.getElementById(this.editorId).style.height = height + "px";
    Blockly.svgResize(this.workspace);
  },
  helpHandler: function(){
    if(this.help.style.display !== 'block'){
      this.help.style.display = 'block';
      document.querySelector('#helpButton').innerText = l(':hide-help');
    }else{
      this.help.style.display = '';
      document.querySelector('#helpButton').innerText = l(':show-help');
    }
  },
  setRunButtonState: function(state){
    this.controls.querySelector('.run').style.display = (state==='run' ? '' : 'none');
    this.controls.querySelector('.pause').style.display = (state==='pause' ? '' : 'none');
  },
  clickRun: function(){
    if(!this.mearm.ready()) return;
    var resuming = this.paused && this.mearm.msg_stack.length > 0;
    if(this.paused) this.mearm.resume();
    this.paused = false;
    this.setRunButtonState('pause');
    if(resuming) return;
    
    var code = Blockly.JavaScript.workspaceToCode(this.workspace);
    this.runner.run(code);
    // There might not have been anything to send
    if(this.mearm.msg_stack.length === 0) this.setRunButtonState('run');
  },
  clickPause: function(){
    if(!this.mearm.ready()) return;
    this.paused = true;
    this.mearm.pause();
    this.setRunButtonState('run');
  },
  clickStop: function(){
    if(!this.mearm.ready()) return;
    this.mearm.stop();
    this.paused = false;
    if(this.runner) this.runner.stack = [];
    this.setRunButtonState('run');
  },
  clickClear: function(){
    this.clearProgram();
  },
  completeHandler: function(msg){
    if(this.paused) this.mearm.resume();
    this.paused = false;
    this.setRunButtonState('run');
  },
  setMearm: function(mearm){
    var self = this;
    this.mearm = mearm;
    this.runner = new MearmRunner(mearm, this.workspace);
    this.mearm.addEventListener('programComplete', function(msg){ self.completeHandler(msg); });
    this.mearm.addEventListener('readyStateChange', function(){ self.updateMearmState() });
    this.updateMearmState();
  },
  updateMearmState: function(){
    if(this.mearm.ready()){
      this.controls.classList.add('ready');
      this.controls.classList.remove('notReady');
    }else{
      this.controls.classList.remove('ready');
      this.controls.classList.add('notReady');
      // We've lost the robot, so whatever it was doing has gone
      this.setRunButtonState('run');
    }
  },
  saveProgram: function(){
    return Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(this.workspace));
  },
  loadProgram: function(prog){
    var xml = Blockly.utils.xml.textToDom(prog);
    // The blocks were smaller in the older version of Blockly, so move them apart in programs which it saved
    if(xml.namespaceURI !== Blockly.utils.xml.NAME_SPACE){
      for(var i = 0; i < xml.children.length; i++){
        ['x', 'y'].forEach(function(name){
          var value = parseFloat(xml.children[i].getAttribute(name));
          if(value) xml.children[i].setAttribute(name, Math.round(value * 1.4));
        });
      }
    }
    return Blockly.Xml.domToWorkspace(xml, this.workspace);
  },
  clearProgram: function(){
    return this.workspace.clear();
  }
}
