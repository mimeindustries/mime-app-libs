// Mirobot start-up code for the Python app (/a/python.js).
// The Python comes from Skulpt and is run by src/python/runner.js. The `mirobot` module is src/python/mirobot.py.
// index.html calls init() once this file has loaded.
var init = function(){
  loadFile('/a/editor.css', 'css', function(res){
    loadFile('/a/editor.js', 'js', function(res){
      loadFile('/a/py-mode.js', 'js', function(res){
        qs('#app').innerHTML =
          '<pre id="editor">from mirobot import Mirobot\n' +
          '\n' +
          'mirobot = Mirobot()\n' +
          '\n' +
          'def draw_square():\n' +
          '    for i in range(4):\n' +
          '        mirobot.forward(100)\n' +
          '        mirobot.right(90)\n' +
          '        \n' +
          'draw_square()\n' +
          '\n' +
          '</pre>' +
          '<button id="helpButton" data-l10n=":show-help">Show help</button>' +
          '<div id="help">' +
          '  <h2>Controlling Mirobot with Python</h2>' +
          '  <p data-l10n=":js-help-intro">Use these simple commands to get started controlling Mirobot:</p>' +
          '  <ul>' +
          '    <li><em>mirobot.forward(100)</em> - <span data-l10n=":js-forward-help">move 100 mm forward</span></li>' +
          '    <li><em>mirobot.back(100)</em> - <span data-l10n=":js-back-help">move 100mm back</span></li>' +
          '    <li><em>mirobot.left(90)</em> - <span data-l10n=":js-left-help">turn 90 degrees to the left</span></li>' +
          '    <li><em>mirobot.right(90)</em> - <span data-l10n=":js-right-help">turn 90 degrees to the right</span></li>' +
          '    <li><em>mirobot.arc(90, 50)</em> - <span>curve to the right for 90 degrees, with a radius of 50 mm. Use -50 to curve left</span></li>' +
          '    <li><em>mirobot.penup()</em> - <span data-l10n=":js-penup-help">lift the pen up</span></li>' +
          '    <li><em>mirobot.pendown()</em> - <span data-l10n=":js-pendown-help">lower the pen to draw</span></li>' +
          '    <li><em>mirobot.beep()</em> - <span data-l10n=":js-beep-help">make it beep</span></li>' +
          '  </ul>' +
          '  <p class="version">This is based on Python 3.7, using Skulpt 1.2.0. Some modules are not included.</p>' +
          '</div>' +
          '<div id="controlBar"><button class="run">&#9654; <span data-l10n=":run">Run</span></button>' +
          '<button class="pause" style="display:none;">&#10074;&#10074; <span data-l10n=":pause">Pause</span></button>' +
          '<button class="stop">&#9724; <span data-l10n=":stop">Stop</span></button>' +
          '<button class="clear">&#10006; <span data-l10n=":clear">Clear</span></button>' +
          '</div>';

        var editor = new Editor('editor', 'controlBar', 'python');

        // Python's input() shows a modal dialog
        Sk.inputfun = function(promptText){
          var el = document.createElement('div');
          el.id = 'inputModal';
          if(promptText){
            var p = document.createElement('p');
            p.textContent = promptText;
            el.appendChild(p);
          }
          var input = document.createElement('input');
          input.type = 'text';
          el.appendChild(input);
          return new Promise(function(resolve){
            nanoModal(el, {
              autoRemove: true,
              buttons: [{
                text: 'Cancel',
                primary: false,
                handler: function(modal){
                  modal.hide();
                  resolve('');
                }
              }, {
                text: 'OK',
                primary: true,
                handler: function(modal){
                  var val = document.querySelector('#inputModal input').value;
                  modal.hide();
                  resolve(val);
                }
              }]
            }).show();
          });
        };

        editor.setDevice(window.mirobot);

        // The Python module talks to the robot through this global
        window.__mirobot__ = window.mirobot;
        var runner = new PythonRunner({
          write: function(text){ editor.writeToConsole(text); },
          done: function(){ editor.completeHandler(); }
        });
        editor.onRun(function(prog){ runner.run(prog); });
        editor.onStop(function(){ runner.stop(); });

        if(hasLocalStorage()){
          new SaveMenu('#menu', {
            saveHandler: function(){ return editor.saveProgram(); },
            loadHandler: function(prog){ return editor.loadProgram(prog); },
            clearHandler: function(){ return editor.clearProgram(); },
            namespace: 'python',
            fileType: 'py'
          });
        }
      });
    });
  });
};
