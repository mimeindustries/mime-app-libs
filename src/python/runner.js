// Runs Python programs with Skulpt. The callbacks are write(text), and done() when it finishes by itself
var PythonRunner = function(callbacks){
  this.callbacks = callbacks;
  this.current = null;
}

PythonRunner.prototype = {
  // The oldest programs were written for Python 2, where print doesn't need brackets
  versionFor: function(program){
    var works = function(version){
      Sk.configure({__future__: version, read: function(){ throw 'not needed'; }});
      try {
        Sk.compile(program, '<stdin>.py', 'exec', true);
        return true;
      } catch(e) {
        return false;
      }
    }
    return !works(Sk.python3) && works(Sk.python2) ? Sk.python2 : Sk.python3;
  },

  run: function(program){
    var self = this, run = {stopped: false};
    this.stop();
    this.current = run;
    var write = function(text){ if(!run.stopped) self.callbacks.write(text); }

    var version = this.versionFor(program);
    if(version === Sk.python2) write('This was written for Python 2, which is out of date. In Python 3, print needs brackets: print("hello")\n');
    Sk.configure({
      __future__: version,
      output: write,
      read: function(name){
        if(Sk.builtinFiles === undefined || Sk.builtinFiles.files[name] === undefined) throw "File not found: '" + name + "'";
        return Sk.builtinFiles.files[name];
      },
      inputfun: Sk.inputfun,
      inputfunTakesPrompt: true,
      // Long loops have to be able to wait as well, so that they can be stopped
      yieldLimit: 100,
      killableWhile: true,
      killableFor: true
    });

    var rested = Date.now();
    // Everything that waits comes through here. If it was stopped while waiting then it never carries on
    var wait = function(suspension){
      var type = suspension.data.type;
      if(type !== 'Sk.promise' && type !== 'Sk.yield' && type !== 'Sk.delay') return null;
      var waiting;
      if(type === 'Sk.promise'){
        waiting = suspension.data.promise;
      }else if(Date.now() - rested > 50){
        // Let the page do other things, such as noticing that stop has been clicked
        waiting = new Promise(function(resolve){ window.setTimeout(function(){ rested = Date.now(); resolve(); }, 0); });
      }else{
        // This happens every time round a loop, so doing it each time would be very slow
        waiting = Promise.resolve();
      }
      return waiting.then(function(result){
        suspension.data.result = result;
      }, function(error){
        suspension.data.error = error;
      }).then(function(){
        return run.stopped ? new Promise(function(){}) : suspension.resume();
      });
    }

    return Sk.misceval.asyncToPromise(function(){
      return Sk.importMainWithBody('<stdin>', false, program, true);
    }, {'*': wait}).catch(function(e){
      // It's fine for a program to use exit()
      if(!(Sk.builtin.SystemExit && e instanceof Sk.builtin.SystemExit)) write(e.toString() + '\n');
    }).then(function(){
      if(run.stopped) return;
      self.current = null;
      self.callbacks.done();
    });
  },

  stop: function(){
    if(this.current) this.current.stopped = true;
    this.current = null;
  }
}
