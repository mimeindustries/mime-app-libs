// Understands whole numbers, decimals and fractions like "3 1/2". Returns NaN for anything else
var parseNumber = function(input){
  var res = String(input).trim().match(/^(-?)(?:(\d+\.?\d*|\.\d+)|(?:(\d+) +)?(\d+) *\/ *(\d+))$/);
  if(!res) return NaN;
  var num = res[2] ? Number(res[2]) : Number(res[3] || 0) + Number(res[4]) / Number(res[5]);
  if(!isFinite(num)) return NaN;
  return res[1] ? -num : num;
}

var FnInstance = function(fn, el, device){
  this.fn = fn;
  this.el = el;
  this.device = device;
  this.parent = false;
  this.children = [];
}

FnInstance.prototype = {
  run: function(children){
    var self = this;
    if(self.fn){
      // This is a function
      self.fn.run(self, self.device, function(state){ self.updateState(state)});
    }else{
      // This is the root container
      for(var i in self.children){
        self.children[i].run();
      }
    }
  },
  updateState: function(state){
    if(state === 'started'){
      this.el.classList.add('active');
    }else if(state === 'complete'){
      this.el.classList.remove('active');
    }
    if(this.parent && this.parent.el){
      this.parent.updateState(state);
    }
  },
  addChild: function(child){
    child.parent = this;
    this.children.push(child);
  },
  args: function(){
    var self = this;
    var args ={}
    if(this.fn){
      for(var key in this.fn.content){
        var item = this.fn.content[key];
        if(typeof item === 'object'){
          args[item.name] = self.el.querySelector('[name='+ item.name + ']').value;
        }
      };
    }
    return args;
  },
  toObject: function(){
    var out = {
      fn: this.fn ? this.fn.name : 'root',
      parent: this.fn ? this.fn.type === 'parent' : true,
      args: this.args(),
      children: []
    }
    if(this.children.length){
      out.children = this.children.map(function(c){ return c.toObject(); });
    }
    return out;
  }
}

var BuiltinUI = function(el, device, disableLocalstorage, functions){
  var self = this;
  this.functions = functions;
  this.el = qs(el);
  this.device = device;
  this.fns = {};
  this.paused = false;
  this.following = false;
  this.colliding = false;
  this.store = !disableLocalstorage;
  for(var i=0; i<this.functions.length; i++){
    self.fns[this.functions[i].name] = this.functions[i];
  };
  this.init();
}

BuiltinUI.prototype = {
  prog:null,
  setDevice: function(device){
    this.device = device;
    this.initDevice();
  },
  initDevice: function(){
    if(typeof this.device === 'undefined') return;
    var self = this;
    this.device.addEventListener('programComplete', function(){ self.progCompleteHandler() });
    this.device.addEventListener('readyStateChange', function(){ self.updateDeviceState() });
    this.updateDeviceState();
  },
  init: function(){
    var self = this;
    var adjustment;
    this.el.classList.add('editor');
    // Sizing and scrolling are handled by BuiltinUI.scss
    this.el.innerHTML = this.mainUI;
    // Only for robots that draw, which have Preview.js and paper.js
    this.hasPreview = !!(window.Preview && window.Paper);
    if(this.hasPreview){
      qs('.editor .right').insertAdjacentHTML('afterbegin', this.previewSwitchUI);
      this.el.insertAdjacentHTML('beforeend', this.previewUI);
    }

    this.runner = qs('.editor .run');
    this.pause = qs('.editor .pause');
    this.stop = qs('.editor .stop');
    this.clear = qs('.editor .clear');
    this.runner.addEventListener('click', function(e){self.runProgram()});
    this.pause.addEventListener('click', function(e){self.pauseProgram()});
    this.stop.addEventListener('click', function(e){self.stopProgram()});
    this.clear.addEventListener('click', function(e){self.clearProgram()});
    
    this.initDevice();

    this.addFunctions();
    this.resumeProgram();
    if(this.hasPreview) this.initPreview();
  },
  initPreview: function(){
    var self = this;
    var program = qs('.editor ol.program');
    var update = function(){
      // Wait for it to be dropped
      if(!document.body.classList.contains('dragging')) self.updatePreview();
    }
    // Blocks being added, moved or removed, and any change to what's in them, including while it's being typed
    new MutationObserver(update).observe(program, {childList: true, subtree: true});
    program.addEventListener('input', update);
    program.addEventListener('change', update);

    var preview = qs('.editor .preview');
    preview.querySelector('.heading').appendChild(Paper.control());
    Paper.onChange(update);

    // Turn it on and off, and remember it
    var on = qs('#previewOn');
    on.checked = !(this.supportsLocalStorage() && localStorage['device.preview'] === 'off');
    var toggle = function(){
      self.el.classList[on.checked ? 'remove' : 'add']('noPreview');
      update();
    }
    on.addEventListener('change', function(){
      if(self.supportsLocalStorage()) localStorage['device.preview'] = on.checked ? 'on' : 'off';
      toggle();
    });
    toggle();
  },
  updatePreview: function(){
    if(!qs('#previewOn').checked) return;
    var preview = qs('.editor .preview');
    // Keep the last one while a number is being changed
    var ok = Array.prototype.every.call(qsa('.editor ol.program input.number'), function(input){ return !isNaN(parseNumber(input.value)); });
    preview.classList[ok ? 'remove' : 'add']('waiting');
    if(!ok) return;
    var prog = new FnInstance(null, null, null);
    this.generate(qs('.editor ol.program'), prog);
    var grid = Preview.draw(preview.querySelector('svg'), Preview.trace(prog), Paper.current());
    preview.querySelector('.label').style.display = grid ? '' : 'none';
  },
  updateDeviceState: function(){
    if(this.device.ready()){
      this.el.classList.add('ready');
      this.el.classList.remove('notReady');
    }else{
      this.el.classList.remove('ready');
      this.el.classList.add('notReady');
      // We've lost the device, so whatever it was doing has gone
      this.progCompleteHandler();
    }
  },
  supportsLocalStorage: function(){
    try {
      localStorage.setItem('test', true);
      localStorage.removeItem('test');
      return true;
    } catch (e) {
      return false;
    }
  },
  saveProgram: function(){
    var prog = new FnInstance(null, null, null);
    this.generate(qs('.editor ol.program'), prog);
    return JSON.stringify(prog.toObject());
  },
  loadProgram: function(input){
    this.clearProgram();
    var prog = JSON.parse(input);
    if(prog.fn === 'root' && prog.children && prog.children.length > 0){
      this.instantiateProgram(prog.children, document.querySelectorAll('.editor .program')[0]);
      this.showHints();
      this.sortLists();
    }
  },
  storeProgram: function(){
    if(this.supportsLocalStorage() && this.store){
      localStorage['device.currentProgram'] = this.saveProgram();
    }
  },
  resumeProgram: function(){
    if(this.supportsLocalStorage() && localStorage['device.currentProgram'] && this.store){
      this.loadProgram(localStorage['device.currentProgram'])
    }
  },
  instantiateProgram: function(fns, el){
    var self = this;
    if(fns && fns.length){
      for(var i = 0; i< fns.length; i++){
        var newEl = document.querySelectorAll('.functionList .fn-' + fns[i].fn)[0].cloneNode(true);
        el.appendChild(newEl);
        for(var arg in fns[i].args){
          if(fns[i].args.hasOwnProperty(arg)){
            var input = newEl.querySelector("[name='" + arg + "']");
            input.value = fns[i].args[arg];
          }
        }
        self.checkForChanges(newEl);
        new DraggableList(newEl, {
          target: 'ol.program',
          placeholder: '<li class="placeholder"/>',
          copy: false,
          ondrag: function(){self.showHints()},
          onchange: function(){self.storeProgram(); self.sortLists();}
        });
        if(fns[i].parent){
          this.instantiateProgram(fns[i].children, newEl.getElementsByTagName('ol')[0]);
        }
      }
    }
  },
  progCompleteHandler: function(e){
    this.runner.style.display = '';
    this.pause.style.display = 'none';
  },
  // Show each list's "drag here" hint only while the list is empty. Each list's hint is in its own
  // last item, li.end; nested lists (inside Repeat) have their own.
  showHints: function(){
    var lists = this.el.querySelectorAll('.programWrapper ol');
    for(var i=0; i< lists.length; i++){
      var end = null, blocks = 0;
      for(var j=0; j< lists[i].children.length; j++){
        var child = lists[i].children[j];
        if(child.classList.contains('end')){
          end = child;
        }else if(!child.classList.contains('dragged')){
          blocks++;
        }
      }
      if(end){
        end.querySelector('.hint').style.display = (blocks === 0 ? 'block' : 'none');
      }
    };
  },
  sortLists: function(){
    var ends = this.el.querySelectorAll('.programWrapper li.end')
    for(var i=0; i< ends.length; i++){
      ends[i].parentNode.appendChild(ends[i]);
    };
  },
  checkForChanges: function(elem){
    var self = this;
    var inputs = elem.querySelectorAll('input, select');
    for(var i=0; i< inputs.length; i++){
      inputs[i].addEventListener('change', function(){ self.storeProgram();});
    };
  },
  generateInput: function(conf){
    if(conf.input === 'number'){
      return '<input type="number" step="any" class="number" size="4" name="' + conf.name + '" value="' + conf.default + '" />';
    }else if(conf.input === 'option'){
      var select = '<select name="'+ conf.name +'">';
      for(var j in conf.values){
        select += '<option value="' + conf.values[j] + '"';
        if(conf.default === conf.values[j]){
          select += 'selected="selected"';
        }
        select += '>' + conf.values[j] + '</option>';
      }
      select += '</select>';
      return select;
    }
  },
  addFunctions: function(){
    var self = this;
    for(var i=0; i< this.functions.length; i++){
      f = self.functions[i];
      var fn = '<li class="function fn-' + f.name + ' draggable" data-fntype="' + f.name + '">';
      var content = f.content.str;
      var re = /\[\[([^\ ]*)\]\]/g; 
      while ((m = re.exec(content)) !== null) {
          if (m.index === re.lastIndex) {
              re.lastIndex++;
          }
          content = content.replace('[[' + m[1] + ']]', self.generateInput(f.content[m[1]]));
      }
      fn += content;
      
      if(f.type === 'parent'){
        fn += '<ol><li class="end"><div class="hint">Drag functions into here!</div></li></li></ol>';
      }
      fn += '</li>';
      qs('.editor .functionList').innerHTML += fn;
    };
    new DraggableList(qsa('.functionList li.draggable'), {
      target: 'ol.program',
      placeholder: '<li class="placeholder"/>',
      copy: true,
      ondrag: function(){self.showHints()},
      onchange: function(){self.storeProgram(); self.sortLists();},
      onaddelem: function(elem){self.checkForChanges(elem);}
    });
  },
  runProgram: function(){
    if(!this.device.ready()) return;
    if(this.following || this.colliding || !this.device){ return; }
    if(this.paused) this.device.resume();
    if(!this.paused || this.device.msg_stack.length === 0){
      this.paused = false;
      if(!this.checkNumbers()) return;
      this.prog = new FnInstance(null, null, null);
      this.generate(qs('.editor ol.program'), this.prog);
      this.prog.run();
    }
    this.paused = false;
    // There might not have been anything to send
    if(this.device.msg_stack.length === 0) return;
    this.pause.style.display = '';
    this.runner.style.display = 'none';
  },
  // Highlight anything in the program that isn't a number but should be
  checkNumbers: function(){
    var inputs = qsa('.editor ol.program input.number');
    var firstBad;
    for(var i=0; i<inputs.length; i++){
      var ok = !isNaN(parseNumber(inputs[i].value));
      inputs[i].classList[ok ? 'remove' : 'add']('invalid');
      if(!ok && !firstBad) firstBad = inputs[i];
    }
    if(firstBad) firstBad.focus();
    return !firstBad;
  },
  pauseProgram: function(){
    if(!this.device.ready()) return;
    var self = this;
    this.paused = true;
    if(!this.device){ return; }
    this.device.pause(function(){
      self.runner.style.display = '';
      self.pause.style.display = 'none';
    });
  },
  stopProgram: function(cb){
    if(!this.device.ready()) return;
    var self = this;
    if(!this.device){ return; }
    this.device.stop(function(){
      self.runner.style.display = '';
      self.pause.style.display = 'none';
      self.paused = false;
      self.colliding = false;
      self.following = false;
      cb && cb();
    });
  },
  move: function(servo, angle){
  
  },
  clearProgram: function(){
    this.stopProgram();
    var fns = qsa('.editor ol.program li.function')
    for(var i=0; i<fns.length; i++){
      remove(fns[i]);
    }
    this.storeProgram();
    this.showHints();
  },
  generate: function(el, parent){
    var self = this;
    for(var i=0; i<el.childNodes.length; i++){
      var e = el.childNodes[i];
      if(e.nodeName.toLowerCase() === 'li' && e.className.match(/function/) && e.dataset.fntype){
        var fn = self.fns[e.dataset.fntype];
        var inst = new FnInstance(fn, e, self.device);
        parent.addChild(inst);
        if(fn.type === 'parent'){
          var children = e.childNodes;
          for(var j = 0; j< children.length; j++){
            if(children[j].nodeName.toLowerCase() === 'ol'){
              self.generate(children[j], inst);
            }
          }
        }
      }
    };
  }
}

BuiltinUI.prototype.mainUI = '\
<div class="left container">\
  <h2>Toolbox</h2>\
  <ol class="functionList"></ol>\
</div>\
<div class="right container">\
  <h2>Program</h2>\
  <div class="programWrapper">\
    <ol class="program" id="program">\
      <li class="end"><div class="hint">Drag functions here, or double-tap one to add it</div></li>\
    </ol>\
  </div>\
  <div class="buttons">\
<button class="run">&#9654; Run</button>\
<button class="pause" style="display:none;">&#10074;&#10074; Pause</button>\
<button class="stop">&#9724; Stop</button>\
<button class="clear">&#10006; Clear</button>\
  </div>\
</div>\
';

BuiltinUI.prototype.previewSwitchUI = '\
<div class="previewSwitch">\
  <label for="previewOn">Preview</label>\
  <div class="onoffswitch">\
    <input type="checkbox" class="onoffswitch-checkbox" id="previewOn">\
    <label class="onoffswitch-label" for="previewOn"></label>\
  </div>\
</div>';

BuiltinUI.prototype.previewUI = '\
<div class="preview container">\
  <div class="heading"><h2>Preview</h2></div>\
  <div class="paper">\
    <svg role="img" aria-label="Preview"></svg>\
    <span class="label">100mm grid</span>\
  </div>\
</div>';
