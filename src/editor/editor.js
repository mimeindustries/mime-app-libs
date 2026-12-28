function Editor(editorId, controlsId, lang){
  this.editorId = editorId;
  this.el = document.getElementById(editorId);
  this.lang = lang;
  this.initControls(controlsId);
  this.init(editorId);
  this.resize();
}

Editor.prototype = {
  init: function(id){
    var self = this;
    // Checks for mistakes in Javascript while it's being typed
    if(window.smallBuild) ace.config.setDefaultValue('session', 'useWorker', false);
    ace.config.setModuleUrl('ace/mode/javascript_worker', versioned('/a/worker-javascript.js'));
    this.editor = ace.edit(id);
    this.editor.setTheme("ace/theme/xcode");
    this.editor.getSession().setMode("ace/mode/" + this.lang);
    if(this.lang === 'javascript' && this.editor.getSession().$worker){
      // Match the way that programs are run, where the robot is always there
      this.editor.getSession().$worker.call('setOptions', [{
        globals: {mirobot: 'readonly', mearm: 'readonly'},
        sourceType: 'script',
        jsx: false,
        'no-unused-vars': false,
        parserOptions: {allowImportExportEverywhere: false, allowAwaitOutsideFunction: false, ecmaFeatures: {globalReturn: false}}
      }]);
    }
    this.editor.setShowPrintMargin(false);
    // These need parts of the editor that aren't included
    ['showSettingsMenu', 'openCommandPalette', 'openCommandPallete', 'gotoline'].forEach(function(name){ self.editor.commands.removeCommand(name); });
    window.addEventListener('resize', function(){ self.resize(); });
    // The header gets taller if the last things to be added to it don't fit on one line
    var header = document.querySelector('#header');
    if(header && window.ResizeObserver) new ResizeObserver(function(){ if(self.controls) self.resize(); }).observe(header);
    this.help = document.querySelector('#help');
    document.querySelector('#helpButton').addEventListener('click', function(){ self.helpHandler(); });
    this.initConsole();
  },
  initControls: function(id){
    var self = this;
    this.controls = document.getElementById(id);
    this.controls.querySelector('.run').addEventListener('click', function(){ self.clickRun(); })
    this.controls.querySelector('.pause').addEventListener('click', function(){ self.clickPause(); })
    this.controls.querySelector('.stop').addEventListener('click', function(){ self.clickStop(); })
    this.controls.querySelector('.clear').addEventListener('click', function(){ self.clickClear(); })
  },
  printToConsole: function(text){
    this.writeToConsole(text + "\n");
  },
  // Doesn't start a new line afterwards
  writeToConsole: function(text){
    this.showConsole();
    var pre = this.console.querySelector('pre');
    // Only keep the end, so that a program that never stops printing doesn't slow everything down
    pre.textContent = (pre.textContent + text).slice(-20000);
    // Scroll to bottom
    pre.scrollTop = pre.scrollHeight;
  },
  showConsole: function(state){
    if(state || typeof state === 'undefined'){
      this.console.classList.remove('hide-console');
      this.console.classList.add('show-console');
    }else{
      this.console.classList.add('hide-console');
      this.console.classList.remove('show-console');
    }
  },
  initConsole: function(){
    var self = this;
    this.console = document.createElement('div');
    this.console.id = 'console';
    this.console.className = 'hide-console';
    this.console.innerHTML = '<button class="showButton">Show Console</button><button class="hideButton">Hide Console</button><pre></pre>';
    this.console.querySelector('.showButton').addEventListener('click', function(){ self.showConsole(); });
    this.console.querySelector('.hideButton').addEventListener('click', function(){ self.showConsole(false); });
    document.body.appendChild(this.console)
  },
  resize: function(){
    // Phones zoom in on anything smaller than 16px when it's being typed in
    this.editor.setFontSize(window.innerWidth < 600 ? 16 : 18);
    // Find the top of the buttons
    var height = window.innerHeight - document.getElementById(this.editorId).offsetTop - this.controls.getBoundingClientRect().height - 10;
    document.getElementById(this.editorId).style.height = height + "px";
    this.editor.resize();
    // Keep the help below the header, which gets taller when the menu doesn't fit next to the title
    var top = document.getElementById(this.editorId).getBoundingClientRect().top + window.pageYOffset + 5;
    document.querySelector('#helpButton').style.top = top + 'px';
    this.help.style.top = (top + 30) + 'px';
    this.help.style.height = (height - 70) + 'px'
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
  onRun: function(cb){
    this._onRun = cb;
  },
  onStop: function(cb){
    this._onStop = cb;
  },
  clickRun: function(){
    if(!this.device.ready()) return;
    var resuming = this.paused && this.isRunning();
    if(this.paused) this.device.resume();
    this.paused = false;
    this.setRunButtonState('pause');
    if(resuming) return;
    this.scriptRunning = true;
    if(this._onRun)this._onRun(this.editor.getValue());
  },
  clickPause: function(){
    if(!this.device.ready()) return;
    this.paused = true;
    this.device.pause();
    this.setRunButtonState('run');
  },
  clickStop: function(){
    if(!this.device.ready()) return;
    this.device.stop();
    this.paused = false;
    this.scriptRunning = false;
    this.setRunButtonState('run');
    if(this._onStop)this._onStop();
  },
  clickClear: function(){
    this.clearProgram();
  },
  // The script can finish before the device has done everything that it was asked to, and the
  // device can finish while the script is still working out what to do next
  isRunning: function(){
    return this.scriptRunning || this.device.msg_stack.length > 0;
  },
  // Call this when the script has finished
  completeHandler: function(){
    this.scriptRunning = false;
    this.checkComplete();
  },
  checkComplete: function(){
    if(this.isRunning()) return;
    if(this.paused) this.device.resume();
    this.paused = false;
    this.setRunButtonState('run');
  },
  setDevice: function(device){
    var self = this;
    this.device = device;
    this.device.addEventListener('programComplete', function(){ self.checkComplete(); });
    this.device.addEventListener('readyStateChange', function(){ self.updateDeviceState() });
    this.updateDeviceState();
  },
  updateDeviceState: function(){
    if(this.device.ready()){
      this.controls.classList.add('ready');
      this.controls.classList.remove('notReady');
    }else{
      this.controls.classList.remove('ready');
      this.controls.classList.add('notReady');
      // We've lost the device, so whatever it was doing has gone
      if(this.scriptRunning && this._onStop) this._onStop();
      this.scriptRunning = false;
      this.setRunButtonState('run');
    }
  },
  saveProgram: function(name){
    return this.editor.getValue();
  },
  loadProgram: function(prog){
    return this.editor.setValue(prog, -1);
  },
  clearProgram: function(){
    return this.editor.setValue('');
  }
}