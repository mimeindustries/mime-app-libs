// The part of mirobot.py that's in Javascript, which Skulpt loads when it's imported
var $builtinmodule = function(){
  return {
    send: new Sk.builtin.func(function(msg){
      return Sk.misceval.promiseToSuspension(new Promise(function(resolve, reject){
        window.__mirobot__.send(Sk.ffi.remapToJs(msg), function(state, reply){
          if(state === 'complete') resolve(reply && reply.msg !== undefined ? Sk.ffi.remapToPy(reply.msg) : Sk.builtin.none.none$);
          if(state === 'error') reject(new Sk.builtin.RuntimeError("Mirobot couldn't do " + Sk.ffi.remapToJs(msg).cmd));
        });
      }));
    })
  };
}
