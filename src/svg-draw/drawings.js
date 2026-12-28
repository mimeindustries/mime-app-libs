/*
  The example drawings, and the ones that are saved on Mirobot. Firmware from version 3.1.2 can save them.
*/
var SvgExamples = (function(){
  var svg = function(body){
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g fill="none" stroke="#000">' + body + '</g></svg>';
  }
  var petals = '';
  for(var i = 0; i < 6; i++){
    petals += '<path transform="rotate(' + i * 60 + ' 100 100)" d="M100 82C70 60 80 15 100 10C120 15 130 60 100 82Z"/>';
  }
  return {
    star: svg('<path d="M100 10L122 74L190 75L136 116L156 181L100 142L44 181L64 116L10 75L78 74Z"/>'),
    house: svg('<path d="M20 90L100 20L180 90"/><rect x="35" y="90" width="130" height="90"/>' +
      '<rect x="85" y="125" width="30" height="55"/><rect x="50" y="105" width="24" height="24"/>' +
      '<rect x="126" y="105" width="24" height="24"/><circle cx="108" cy="154" r="3"/>'),
    flower: svg('<circle cx="100" cy="100" r="18"/>' + petals)
  };
})();

var SvgStore = (function(){
  var MAX_NAME = 27;     // bytes
  var MAX_SIZE = 102400; // bytes

  var bytes = function(text){
    return unescape(encodeURIComponent(text)).length;
  }

  // Calls back with an error, or null and the text of the reply. The error is the last part of the name of a message
  var request = function(method, name, body, cb){
    var req = new XMLHttpRequest();
    req.open(method, './drawings' + (name === null ? '' : '?name=' + encodeURIComponent(name)));
    req.timeout = 30000;
    req.onload = function(){
      var errors = {200: null, 413: 'save-big', 507: 'save-full'};
      cb(errors.hasOwnProperty(req.status) ? errors[req.status] : 'save-failed', req.responseText);
    }
    req.onerror = req.ontimeout = function(){ cb('save-failed'); }
    if(body !== null) req.setRequestHeader('Content-Type', 'image/svg+xml');
    req.send(body);
  }

  return {
    // Calls back with the names in order, or null if this Mirobot can't save drawings
    list: function(cb){
      request('GET', null, null, function(error, text){
        var names = null;
        try{
          if(!error) names = JSON.parse(text).map(function(d){ return d.name; }).sort(function(a, b){ return a.localeCompare(b); });
        }catch(e){}
        cb(names);
      });
    },
    load: function(name, cb){ request('GET', name, null, cb); },
    remove: function(name, cb){ request('DELETE', name, null, cb); },
    save: function(name, text, cb){
      if(bytes(text) > MAX_SIZE) return cb('save-big');
      request('PUT', name, text, cb);
    },
    // Make a name that Mirobot can use, which could be empty
    cleanName: function(name){
      name = name.replace(/[\x00-\x1f\x7f\/\\]/g, ' ').replace(/[\ud800-\udfff]/g, '').trim();
      while(bytes(name) > MAX_NAME) name = name.slice(0, -1);
      return name.trim();
    }
  };
})();

if(typeof module !== 'undefined' && module.exports) module.exports = {SvgExamples: SvgExamples, SvgStore: SvgStore};
