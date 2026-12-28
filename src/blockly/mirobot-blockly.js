function MirobotRunner(mirobot, workspace){
  var self = this;
  this.mirobot = mirobot;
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
  
  this.forward = function(distance, el){
    this.stack.push(runCmd(function(){ self.mirobot.forward(distance, done()) }, el));
  }
  this.back = function(distance, el){
    this.stack.push(runCmd(function(){ self.mirobot.back(distance, done()) }, el));
  }
  this.left = function(angle, el){
    this.stack.push(runCmd(function(){ self.mirobot.left(angle, done()) }, el));
  }
  this.right = function(angle, el){
    this.stack.push(runCmd(function(){ self.mirobot.right(angle, done()) }, el));
  }
  this.penup = function(el){
    this.stack.push(runCmd(function(){ self.mirobot.penup(done()) }, el));
  }
  this.pendown = function(el){
    this.stack.push(runCmd(function(){ self.mirobot.pendown(done()) }, el));
  }
  this.beep = function(duration, el){
    this.stack.push(runCmd(function(){ self.mirobot.beep(duration, done()) }, el));
  }
}


function MirobotBlockly(editorId, controlsId, lang){
  this.editorId = editorId;
  this.el = document.getElementById(editorId);
  this.lang = lang;
  this.initControls(controlsId);
  this.init(editorId);
  this.el.classList.remove('hidden');
  this.resize();
}

MirobotBlockly.prototype = {
  init: function(id){
    var self = this;

    this.workspace = Blockly.inject(this.editorId, {
      toolbox: document.getElementById('toolbox'),
      media: '/a/bm/',
      sounds: !window.smallBuild,
      // Rounded blocks, like the ones in Scratch
      renderer: 'zelos',
      theme: this.theme(),
      trashcan: true,
      zoom: {controls: true, wheel: false, pinch: true, startScale: 0.75, minScale: 0.4, maxScale: 2},
      move: {scrollbars: true, drag: true, wheel: true}
    });

    window.addEventListener('resize', function(){ self.resize(); });
  },
  theme: function(){
    var blocks = {}, categories = {};
    var colours = {
      robot: '#e8453c', logic: '#3f8ee0', loop: '#e39a0b', math: '#3fa34d', list: '#7a5cc9', variable: '#e0701f', procedure: '#d6457f'
    };
    for(var name in colours){
      blocks[name + '_blocks'] = {colourPrimary: colours[name]};
      categories[name + '_category'] = {colour: colours[name]};
    }
    return Blockly.Theme.defineTheme('robot', {
      name: 'robot',
      base: Blockly.Themes.Zelos,
      blockStyles: blocks,
      categoryStyles: categories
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
    if(!this.mirobot.ready()) return;
    var resuming = this.paused && this.mirobot.msg_stack.length > 0;
    if(this.paused) this.mirobot.resume();
    this.paused = false;
    this.setRunButtonState('pause');
    if(resuming) return;
    
    var code = Blockly.JavaScript.workspaceToCode(this.workspace);
    this.runner.run(code);
    // There might not have been anything to send
    if(this.mirobot.msg_stack.length === 0) this.setRunButtonState('run');
  },
  clickPause: function(){
    if(!this.mirobot.ready()) return;
    this.paused = true;
    this.mirobot.pause();
    this.setRunButtonState('run');
  },
  clickStop: function(){
    if(!this.mirobot.ready()) return;
    this.mirobot.stop();
    this.paused = false;
    if(this.runner) this.runner.stack = [];
    this.setRunButtonState('run');
  },
  clickClear: function(){
    this.clearProgram();
  },
  completeHandler: function(msg){
    if(this.paused) this.mirobot.resume();
    this.paused = false;
    this.setRunButtonState('run');
  },
  setMirobot: function(mirobot){
    var self = this;
    this.mirobot = mirobot;
    this.runner = new MirobotRunner(mirobot, this.workspace);
    this.mirobot.addEventListener('programComplete', function(msg){ self.completeHandler(msg); });
    this.mirobot.addEventListener('readyStateChange', function(){ self.updateMirobotState() });
    this.updateMirobotState();
  },
  updateMirobotState: function(){
    if(this.mirobot.ready()){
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
