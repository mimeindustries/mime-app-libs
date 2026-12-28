var SvgDraw = function(el, device){
  this.el = el;
  this.device = device;
  this.state = 'idle'; // idle, running, paused or stopping
  this.lines = null;
  this.source = null;  // The text of the SVG
  this.loading = 0;    // Counts the loads, so that a slow one can't replace a newer one
  this.drawing = '';   // Which one is chosen in the menu
  this.busy = false;
  this.saved = null;   // The names of the drawings on Mirobot, or null if it can't save them
  this.plan = null;
  this.done = 0;       // How many of the commands have been completed
  this.run = 0;        // Which drawing we are on, so that we can ignore callbacks from old ones
  this.needsReset = false;
  this.wholeNumbers = false; // Older firmware can't do decimals
  this.arcs = false;         // Needs newer firmware
  this.speed = 100;    // Percentage of the normal speed
  this.skipped = false; // Whether there was anything in the file that can't be drawn
  this.init();
}

SvgDraw.prototype = {
  // How far the lines can be from the original in mm for each position of the detail slider
  detailLevels: [2, 1, 0.5, 0.3, 0.15],
  minSize: 20,
  maxSize: 1000,

  init: function(){
    var self = this;
    this.el.innerHTML = '\
<div class="svgDraw">\
  <div class="panel">\
    <input type="file" class="file" accept=".svg,image/svg+xml">\
    <button class="choose"></button>\
    <label><span class="drawingsLabel"></span> <select class="drawings"></select></label>\
    <p class="fileName"></p>\
    <div class="saving"><button class="save"></button><button class="delete"></button></div>\
    <label><span class="sizeLabel"></span> <input type="number" class="size" value="150" min="' + this.minSize + '" max="' + this.maxSize + '" step="10"> mm</label>\
    <div class="paperSize"><span class="paperLabel"></span> </div>\
    <label><span class="detailLabel"></span> <input type="range" class="detail" value="4" min="1" max="' + this.detailLevels.length + '" step="1"></label>\
    <p class="info"></p>\
    <p class="counts"></p>\
    <p class="skipped"></p>\
    <p class="place"></p>\
    <div class="buttons">\
      <button class="draw"></button><button class="pause"></button><button class="stop"></button>\
    </div>\
    <p class="status"></p>\
  </div>\
  <div class="preview"><canvas></canvas><span class="gridLabel"></span><p class="drop"></p></div>\
</div>';
    this.ui = {};
    ['file', 'choose', 'drawingsLabel', 'drawings', 'fileName', 'saving', 'save', 'delete', 'sizeLabel', 'size', 'paperSize', 'paperLabel', 'detailLabel', 'detail', 'info', 'counts', 'skipped', 'place',
     'draw', 'pause', 'stop', 'status', 'preview', 'gridLabel', 'drop'].forEach(function(name){
      self.ui[name] = self.el.querySelector('.' + name);
    });
    this.canvas = this.el.querySelector('canvas');
    this.ui.choose.textContent = l(':svg-choose');
    this.ui.drawingsLabel.textContent = l(':svg-drawings');
    this.ui.save.textContent = l(':svg-save');
    this.ui.delete.textContent = l(':svg-delete');
    this.ui.sizeLabel.textContent = l(':svg-size');
    this.ui.paperLabel.textContent = l(':paper-size');
    this.ui.paperSize.appendChild(Paper.control());
    Paper.onChange(function(){ self.render(); });
    this.ui.detailLabel.textContent = l(':svg-detail');
    this.ui.place.textContent = l(':svg-place');
    this.ui.stop.textContent = l(':stop');
    this.ui.gridLabel.textContent = l(':100mm-grid');
    this.ui.drop.textContent = l(':svg-drop');

    this.ui.choose.addEventListener('click', function(){ self.ui.file.click(); });
    this.ui.file.addEventListener('change', function(){
      if(self.ui.file.files[0]) self.loadFile(self.ui.file.files[0]);
      // Make sure that choosing the same file again still works
      self.ui.file.value = '';
    });
    this.ui.drawings.addEventListener('change', function(){ self.chooseDrawing(self.ui.drawings.value); });
    this.ui.save.addEventListener('click', function(){ self.save(); });
    this.ui.delete.addEventListener('click', function(){ self.deleteDrawing(); });
    this.ui.size.addEventListener('change', function(){
      var size = Number(self.ui.size.value) || 150;
      self.ui.size.value = Math.max(self.minSize, Math.min(self.maxSize, size));
      self.convert();
    });
    this.ui.detail.addEventListener('change', function(){ self.convert(); });
    this.ui.draw.addEventListener('click', function(){ self.draw(); });
    this.ui.pause.addEventListener('click', function(){ self.pause(); });
    this.ui.stop.addEventListener('click', function(){ self.stop(); });

    // Handle drops anywhere on the page, otherwise a near miss makes the browser open the file
    document.addEventListener('dragover', function(e){ e.preventDefault(); });
    document.addEventListener('drop', function(e){
      e.preventDefault();
      if(self.state === 'idle' && e.dataTransfer.files[0]) self.loadFile(e.dataTransfer.files[0]);
    });

    // The commands are sent from this page so leaving it would stop the drawing
    window.addEventListener('beforeunload', function(e){
      if(self.state !== 'idle'){
        e.preventDefault();
        e.returnValue = '';
      }
    });
    window.addEventListener('resize', function(){ self.render(); });
    this.device.addEventListener('connectedStateChange', function(e){
      if(e.state !== 'connected') return;
      self.checkVersion();
      // Another browser could have changed them
      if(self.state === 'idle') self.listDrawings();
    });
    if(this.device.connected) this.checkVersion();
    this.device.addEventListener('readyStateChange', function(e){
      if(e.state === 'notReady' && self.state !== 'idle') self.interrupted();
      self.updateControls();
    });

    this.showDrawings();
    this.listDrawings();
    this.updateControls();
    this.render();
  },

  // Fill in the menu of drawings. The values are 'example:' or 'saved:' and then the name
  showDrawings: function(){
    var self = this, menu = this.ui.drawings;
    menu.innerHTML = '';
    var add = function(parent, value, text){
      var option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      parent.appendChild(option);
    }
    var group = function(label){
      var el = document.createElement('optgroup');
      el.label = label;
      menu.appendChild(el);
      return el;
    }
    add(menu, '', l(':svg-pick'));
    var examples = group(l(':svg-examples'));
    Object.keys(SvgExamples).forEach(function(name){ add(examples, 'example:' + name, l(':svg-' + name)); });
    if(this.saved && this.saved.length){
      var saved = group(l(':svg-on-robot'));
      this.saved.forEach(function(name){ add(saved, 'saved:' + name, name); });
    }
    menu.value = this.drawing || '';
    if(menu.selectedIndex < 0) menu.value = this.drawing = '';
    this.updateControls();
  },
  listDrawings: function(){
    var self = this;
    SvgStore.list(function(names){
      // Keep the last list if it's only a problem with the connection
      if(names || !self.saved) self.saved = names;
      self.showDrawings();
    });
  },
  chooseDrawing: function(drawing){
    var self = this, name = drawing.replace(/^\w*:/, '');
    if(!drawing) return this.showDrawings();
    if(drawing.indexOf('example:') === 0) return this.loadText(SvgExamples[name], l(':svg-' + name), drawing);
    var loading = ++this.loading;
    SvgStore.load(name, function(error, text){
      if(loading !== self.loading || self.state !== 'idle') return;
      if(error){
        self.setStatus(l(':svg-load-failed'), true);
        return self.listDrawings();
      }
      self.loadText(text, name, drawing);
    });
  },
  save: function(){
    var self = this, source = this.source;
    var name = prompt(l(':svg-save-name'), SvgStore.cleanName(this.ui.fileName.textContent.replace(/\.svg$/i, '')));
    if(name === null) return;
    name = SvgStore.cleanName(name);
    if(!name) return this.setStatus(l(':svg-no-name'), true);
    if(this.saved.indexOf(name) >= 0 && !confirm(l(':svg-replace').replace('[[name]]', function(){ return name; }))) return;
    this.setBusy(l(':svg-saving'));
    SvgStore.save(name, source, function(error){
      self.setBusy(error ? l(':svg-' + error) : l(':svg-saved').replace('[[name]]', function(){ return name; }), !!error, true);
      if(!error && self.source === source){
        self.drawing = 'saved:' + name;
        self.ui.fileName.textContent = name;
      }
      self.listDrawings();
    });
  },
  deleteDrawing: function(){
    var self = this, name = this.drawing.slice('saved:'.length);
    if(!confirm(l(':svg-confirm-delete').replace('[[name]]', function(){ return name; }))) return;
    this.setBusy('');
    // It's still on the screen, so it can be saved again
    SvgStore.remove(name, function(error){
      self.setBusy(error ? l(':svg-delete-failed') : l(':svg-deleted').replace('[[name]]', function(){ return name; }), !!error, true);
      if(!error) self.drawing = '';
      self.listDrawings();
    });
  },
  // Mirobot is saving or deleting something
  setBusy: function(message, isError, finished){
    this.busy = !finished;
    this.setStatus(message, isError);
    this.updateControls();
  },

  loadFile: function(file){
    var self = this;
    var reader = new FileReader();
    reader.onload = function(){ self.loadText(reader.result, file.name, ''); }
    reader.onerror = function(){ self.setStatus(l(':svg-bad-file'), true); }
    reader.readAsText(file);
  },
  // drawing is its value in the menu, or empty if it isn't from there
  loadText: function(text, name, drawing){
    var self = this, loading = ++this.loading;
    SvgImporter.load(text, function(error, result){
      if(loading !== self.loading || self.state !== 'idle') return;
      self.lines = error ? null : result.lines;
      self.source = error ? null : text;
      self.drawing = drawing;
      self.ui.fileName.textContent = name;
      self.skipped = !error && result.skipped > 0;
      self.setStatus(error ? l(':svg-' + error) : '', !!error);
      self.convert();
      self.showDrawings();
    });
  },

  // Firmware version 3.1.2 added decimals, arcs which use the turn calibration, and a speed which can be changed on
  // the calibration page
  checkVersion: function(){
    var self = this;
    this.device.version(function(state, msg){
      var version = String(msg && msg.msg).split('.').map(Number);
      if(!(version.length > 2)) return;
      var old = version[1] < 1 || (version[1] === 1 && version[2] < 2);
      // Don't change the commands in the middle of a drawing
      if((old !== self.wholeNumbers || self.arcs === old) && self.state === 'idle'){
        self.wholeNumbers = old;
        self.arcs = !old;
        if(self.lines) self.convert();
      }
      if(old) return;
      self.device.speed(function(state, msg){
        if(state !== 'complete' || !msg || !(msg.msg > 0)) return;
        self.speed = Number(msg.msg);
        self.showSize();
      });
    });
  },

  showSize: function(){
    if(!this.plan) return;
    var time = this.plan.time + this.plan.moving * (100 / this.speed - 1);
    this.ui.info.textContent = Math.round(this.plan.width) + ' x ' + Math.round(this.plan.height) + ' mm. ' +
      l(':svg-time').replace('[[minutes]]', Math.max(1, Math.round(time / 60)));
  },

  convert: function(){
    this.plan = null;
    this.done = 0;
    this.ui.info.textContent = this.ui.counts.textContent = '';
    var notes = this.skipped ? [l(':svg-skipped')] : [];
    if(this.lines){
      this.plan = SvgConverter.convert(this.lines, Number(this.ui.size.value), this.detailLevels[this.ui.detail.value - 1], this.wholeNumbers, this.arcs);
      // Changing the size or detail can fix this
      this.setStatus(this.plan ? '' : l(':svg-too-big'), !this.plan);
    }
    if(this.plan){
      if(this.plan.tooSmall) notes.push(l(':svg-too-small').replace('[[count]]', this.plan.tooSmall.toLocaleString()));
      this.showSize();
      var counts = SvgConverter.countCommands(this.plan.commands);
      this.ui.counts.textContent = l(':svg-commands').replace(/\[\[(\w+)\]\]/g, function(match, name){
        return counts[name].toLocaleString();
      });
    }
    this.ui.skipped.textContent = notes.join(' ');
    this.updateControls();
    this.render();
  },

  setStatus: function(text, isError){
    this.ui.status.textContent = text;
    this.ui.status.className = 'status' + (isError ? ' error' : '');
  },

  updateControls: function(){
    var idle = this.state === 'idle';
    this.ui.draw.textContent = l(this.state === 'paused' ? ':svg-resume' : ':svg-draw');
    this.ui.pause.textContent = l(':pause');
    this.ui.draw.style.display = this.state === 'running' ? 'none' : '';
    this.ui.pause.style.display = this.state === 'running' ? '' : 'none';
    this.ui.draw.disabled = !this.device.ready() || !this.plan || !this.plan.lineCount || this.state === 'stopping' || this.busy;
    this.ui.drawings.disabled = !idle || this.busy;
    this.ui.saving.style.display = this.saved ? '' : 'none';
    this.ui.save.disabled = !idle || this.busy || !this.source;
    this.ui.delete.disabled = !idle || this.busy || !/^saved:/.test(this.drawing);
    this.ui.stop.disabled = idle || this.state === 'stopping';
    this.ui.choose.disabled = this.ui.size.disabled = this.ui.detail.disabled = !idle;
    this.ui.drop.style.display = this.plan ? 'none' : '';
  },

  setState: function(state){
    this.state = state;
    this.updateControls();
  },

  draw: function(){
    var self = this;
    if(!this.device.ready() || !this.plan) return;
    if(this.state === 'paused'){
      this.device.resume();
      this.showProgress();
      return this.setState('running');
    }
    if(this.state !== 'idle') return;
    this.setState('running');
    this.done = 0;
    this.showProgress();
    var run = ++this.run;
    if(this.needsReset){
      // The connection dropped during the last drawing so clear out what was left of it
      this.needsReset = false;
      this.device.stop(function(){
        window.setTimeout(function(){ if(run === self.run) self.sendNext(run); }, 0);
      });
    }else{
      this.sendNext(run);
    }
  },

  // Send the commands one by one instead of filling up the device's queue. If a command finishes
  // just as we stop, the queue would send the next one before it hears back about the stop.
  sendNext: function(run){
    var self = this;
    var cmd = this.plan.commands[this.done];
    var cb = function(state, msg, cancelled){
      if(state !== 'complete' || cancelled || run !== self.run) return;
      self.done++;
      self.render();
      if(self.done === self.plan.commands.length){
        self.setState('idle');
        self.setStatus(l(':svg-finished'));
      }else{
        if(self.state === 'running') self.showProgress();
        self.sendNext(run);
      }
    }
    this.device[cmd[0]].apply(this.device, cmd.slice(1).concat(cb));
  },

  showProgress: function(){
    var percent = Math.floor(100 * this.done / this.plan.commands.length);
    this.setStatus(l(':svg-drawing').replace('[[percent]]', percent));
  },

  pause: function(){
    if(this.state !== 'running') return;
    this.device.pause();
    this.setState('paused');
    this.setStatus(l(':svg-paused'));
  },

  stop: function(){
    var self = this;
    if(this.state !== 'running' && this.state !== 'paused') return;
    var wasPaused = this.state === 'paused';
    this.run++;
    this.setState('stopping');
    this.device.stop(function(){
      // The simulator only finishes stopping after this callback
      window.setTimeout(function(){
        // Stopping doesn't clear the pause, which would block the next drawing
        if(wasPaused) self.device.resume();
        self.device.penup();
        self.setState('idle');
        self.setStatus(l(':svg-stopped'));
      }, 0);
    });
  },

  interrupted: function(){
    this.run++;
    this.needsReset = true;
    this.setState('idle');
    this.setStatus(l(':svg-lost'), true);
  },

  // Draw the preview from the commands, so it shows what Mirobot will really do
  render: function(){
    var ratio = window.devicePixelRatio || 1;
    var w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.canvas.width = w * ratio;
    this.canvas.height = h * ratio;
    var ctx = this.canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.translate(w / 2, h / 2);
    ctx.lineJoin = ctx.lineCap = 'round';

    // Always leave some room around the drawing, and show all of the paper if there is any
    var paper = Paper.current();
    var scale = Math.min(w / 220, h / 220);
    if(this.plan) scale = Math.min(w / (this.plan.width * 1.15), h / (this.plan.height * 1.15));
    if(paper){
      var paperScale = Math.min(w / (paper.width * 1.08), h / (paper.height * 1.08));
      scale = this.plan ? Math.min(scale, paperScale) : paperScale;
      ctx.fillStyle = '#F2F2F2';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      // Mirobot starts in the middle of it
      var sheet = [-paper.width / 2, -paper.height / 2, paper.width, paper.height].map(function(n){ return n * scale; });
      ctx.fillStyle = '#FFF';
      ctx.fillRect.apply(ctx, sheet);
      ctx.strokeStyle = '#CCC';
      ctx.lineWidth = 1;
      ctx.strokeRect.apply(ctx, sheet);
    }

    ctx.beginPath();
    ctx.strokeStyle = '#E6E6E6';
    ctx.lineWidth = 1;
    var grid = 100 * scale;
    for(var x = -Math.floor(w / 2 / grid) * grid; x < w / 2; x += grid){
      ctx.moveTo(x, -h / 2);
      ctx.lineTo(x, h / 2);
    }
    for(var y = -Math.floor(h / 2 / grid) * grid; y < h / 2; y += grid){
      ctx.moveTo(-w / 2, y);
      ctx.lineTo(w / 2, y);
    }
    ctx.stroke();

    var robot = {x: 0, y: 0};
    if(this.plan){
      this.renderMoves(ctx, scale, 0, this.plan.positions.length, false, '#C5DDE8', 1);
      this.renderMoves(ctx, scale, this.done, this.plan.positions.length, true, '#333', 1.5);
      this.renderMoves(ctx, scale, 0, this.done, true, '#F25803', 2.5);
      if(this.done > 0) robot = this.plan.positions[this.done - 1];
    }

    ctx.beginPath();
    ctx.fillStyle = '#F00';
    ctx.arc(robot.x * scale, robot.y * scale, 4, 0, 2 * Math.PI);
    ctx.fill();
  },

  renderMoves: function(ctx, scale, from, to, penDown, colour, width){
    var positions = this.plan.positions;
    var prev = from > 0 ? positions[from - 1] : {x: 0, y: 0};
    ctx.beginPath();
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    for(var i = from; i < to; i++){
      if(positions[i].penDown === penDown){
        ctx.moveTo(prev.x * scale, prev.y * scale);
        (positions[i].via || []).forEach(function(p){ ctx.lineTo(p[0] * scale, p[1] * scale); });
        ctx.lineTo(positions[i].x * scale, positions[i].y * scale);
      }
      prev = positions[i];
    }
    ctx.stroke();
  }
}
