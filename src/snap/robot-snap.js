/*
  Adds a robot's blocks to Snap! and fits it in with the rest of the page. Everything is done from here so that the
  files in the 12.4.6 folder can stay the same as the original ones. mirobot-snap.js and mearm-snap.js say what each
  robot's blocks are.

  config:
    category   the name of the category
    name       the name of the robot, for error messages
    device     returns the device library
    blocks     selector: {spec, defaults (optional), and one of these:
                 command: the device's function, which is called with the block's input and then a callback
                 state: one of the device's functions that calls back with a value, for reporters
                 event: for hats. Something for fireSnapRobotEvent()}
    palette    the order to show them in. '-' leaves a gap
*/
var addRobotToSnap = function(config){
  var category = config.category, blocks = config.blocks;
  SpriteMorph.prototype.categories.push(category);
  SpriteMorph.prototype.blockColor[category] = new Color(232, 69, 60);

  var primitiveBlocks = SpriteMorph.prototype.primitiveBlocks;
  SpriteMorph.prototype.primitiveBlocks = function(){
    var all = primitiveBlocks.apply(this, arguments);
    for(var name in blocks){
      var block = blocks[name];
      all[name] = {only: Process, type: block.event ? 'hat' : (block.state ? 'reporter' : 'command'), category: category, spec: block.spec, defaults: block.defaults};
    }
    return all;
  }

  // The stage can have programs as well
  ;[SpriteMorph, StageMorph].forEach(function(kind){
    var blockTemplates = kind.prototype.blockTemplates;
    kind.prototype.blockTemplates = function(cat, all){
      if(cat !== category) return blockTemplates.apply(this, arguments);
      return config.palette.map(function(name){
        if(name === '-') return name;
        if(StageMorph.prototype.hiddenPrimitives[name] && !all) return null;
        var block = SpriteMorph.prototype.blockForSelector(name, true);
        block.isDraggable = false;
        block.isTemplate = true;
        return block;
      });
    }

    var allHatBlocksFor = kind.prototype.allHatBlocksFor;
    kind.prototype.allHatBlocksFor = function(message){
      var event = /^__robot_(.+)__$/.exec(message);
      if(!event) return allHatBlocksFor.apply(this, arguments);
      return this.scripts.children.filter(function(morph){
        return morph.selector && blocks[morph.selector] && blocks[morph.selector].event === event[1];
      });
    }
  });

  // The program stops and the message is shown next to the block
  var notConnected = function(){
    var error = new Error(config.name + ' is not connected');
    error.name = config.name;
    return error;
  }

  // Makes a block which sends a command to the robot, and waits for it to finish
  var makeProcess = function(block){
    return function(arg){
      var device = config.device();
      // A program which has been stopped still runs until the next time it waits
      if(this.readyToTerminate){
        this.readyToYield = true;
        return;
      }
      // It could have been lost while waiting, in which case it's never going to finish
      if(!device.ready()) throw notConnected();
      if(typeof this.context.proceed === 'undefined'){
        var context = this.context;
        context.proceed = false;
        if(block.state){
          device[block.state](function(value){
            context.result = value;
            context.proceed = true;
          });
        }else{
          var done = function(state){
            if(state === 'complete') context.proceed = true;
          };
          var name = block.command;
          if(typeof arg === 'undefined'){
            device[name](done);
          }else{
            device[name](block.convert ? block.convert(arg) : arg, done);
          }
        }
      }
      if(this.context.proceed) return block.state ? this.context.result : null;
      // Run the block again next time
      this.pushContext('doYield');
      this.pushContext();
    }
  }
  for(var name in blocks){
    if(!blocks[name].event) Process.prototype[name] = makeProcess(blocks[name]);
  }

  // Stopping the program has to stop the robot as well, or it carries on until the end of the move. This is
  // used by the stop button, the escape key and the block which stops everything
  var stop = Scene.prototype.stop;
  Scene.prototype.stop = function(){
    var result = stop.apply(this, arguments);
    if(config.device().ready()) config.device().stop();
    if(config.onStop) config.onStop();
    return result;
  }

  // Snap! starts the programs with these at the same time as the ones with a green flag
  if(config.onStart){
    var fireGreenFlagEvent = StageMorph.prototype.fireGreenFlagEvent;
    StageMorph.prototype.fireGreenFlagEvent = function(){
      var result = fireGreenFlagEvent.apply(this, arguments);
      config.onStart(this);
      return result;
    }
  }
};

// Whether there are any programs which start with an event from the robot
var hasSnapRobotEvent = function(stage, event){
  return stage.children.concat(stage).some(function(morph){
    return isSnapObject(morph) && morph.allHatBlocksFor('__robot_' + event + '__').length > 0;
  });
};

// Start all of the programs for an event from the robot, unless they're already running
var fireSnapRobotEvent = function(stage, event){
  stage.children.concat(stage).forEach(function(morph){
    if(!isSnapObject(morph)) return;
    morph.allHatBlocksFor('__robot_' + event + '__').forEach(function(block){
      if(!stage.threads.findProcess(block, morph)) stage.threads.startProcess(block, morph, stage.isThreadSafe);
    });
  });
};

(function(){
  // Clicking on a program which stopped because of an error should run it again, instead of only clearing the error
  var toggleProcess = ThreadManager.prototype.toggleProcess;
  ThreadManager.prototype.toggleProcess = function(block, receiver){
    var active = this.findProcess(block, receiver);
    if(active && active.errorFlag){
      active.stop();
      this.removeTerminatedProcesses();
    }
    return toggleProcess.apply(this, arguments);
  }
})();

// Fitting in with the rest of the page
(function(){
  // The other languages aren't on the robots
  SnapTranslator.dict = {en: SnapTranslator.dict.en};

  IDE_Morph.prototype.resourceURL = function(){
    return versioned('/a/snap/' + [].slice.call(arguments).join('/'));
  }

  // Snap! selects everything in an input a moment after it's opened, and if something has been typed by then
  // the next key replaces it
  InputSlotMorph.prototype.freshTextEdit = function(input){
    var before = input.text;
    this.onNextStep = function(){
      if(input.text === before) input.selectAll();
    };
  }

  // The robots aren't on the internet and don't have space for the libraries, pictures and sounds that come
  // with Snap!, so leave them out of the menu. Files can still be imported from the computer.
  var projectMenu = IDE_Morph.prototype.projectMenu;
  IDE_Morph.prototype.projectMenu = function(){
    var addItem = MenuMorph.prototype.addItem;
    var missing = ['Libraries...'].concat(['Costumes', 'Backgrounds', 'Sounds'].map(function(name){ return localize(name) + '...'; }));
    MenuMorph.prototype.addItem = function(label){
      if(missing.indexOf(label) === -1) return addItem.apply(this, arguments);
    }
    try{
      return projectMenu.apply(this, arguments);
    }finally{
      MenuMorph.prototype.addItem = addItem;
    }
  }
  var addSourceButton = ProjectDialogMorph.prototype.addSourceButton;
  ProjectDialogMorph.prototype.addSourceButton = function(source){
    if(source !== 'examples') return addSourceButton.apply(this, arguments);
  }
})();

// Set up the page. The apps use this as their init()
var startSnap = function(){
  qs('#app').innerHTML = '<canvas id="world" tabindex="1" style="position: absolute; top: 0; left: 0;" />';

  // The world is everything below the header. Snap also uses its size when it changes the layout by itself
  var reactToWorldResize = IDE_Morph.prototype.reactToWorldResize;
  IDE_Morph.prototype.reactToWorldResize = function(){
    var world = this.world();
    var top = document.getElementById('header').getBoundingClientRect().height;
    world.bounds = new Rectangle(0, top / ZOOM, world.worldCanvas.width / ZOOM, world.worldCanvas.height / ZOOM);
    reactToWorldResize.call(this, world.bounds);
  };

  var world = new WorldMorph(document.getElementById('world'));
  world.worldCanvas.focus();
  // Programs are saved with the menu as well
  var IDE = new IDE_Morph({noCloud: true, preserveTitle: true, noExitWarning: true});
  IDE.openIn(world);
  IDE.toggleStageSize(true);

  // Initialise the save menu
  if(hasLocalStorage()){
    var saveMenu = new SaveMenu('#menu', {
      saveHandler: function(name){
        if(name) IDE.setProjectName(name);
        return IDE.serializer.serialize(new Project(IDE.scenes, IDE.scene));
      },
      loadHandler: function(prog){ return IDE.rawOpenProjectString(prog); },
      clearHandler: function(){ return IDE.newProject(); },
      namespace: 'snap',
      fileType: 'xml'
    });
  }

  // Keep below the header, which takes up two lines if the menus don't fit on one
  var belowHeader = function(){ world.fillPage(); }
  belowHeader();
  if(window.ResizeObserver) new ResizeObserver(belowHeader).observe(qs('#header'));

  // Unlike requestAnimationFrame, this carries on when the page is in the background
  setInterval(function(){ world.doOneCycle(); }, 8);
};
