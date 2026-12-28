// This is copied into the top of index.html by tools/build-ui.js, which also fills in the names in capitals. The version changes
// whenever any of the files do, so that browsers don't use old copies of them after an update
window.appsVersion = 'APPS_VERSION';
// Made with --small, which leaves out some files
window.smallBuild = SMALL_BUILD;

// The robots don't have much memory and drop connections if they get asked for too much at once. So this loads one file
// at a time, and tries again if there's a problem. It has to be before anything else, in case the page gets cut short
(function(){
  var files = ['/base.css', '/base.js'];
  var tries = 0;
  var reloads = function(count){
    try{
      if(count !== undefined) sessionStorage.setItem('reloads', count);
      return Number(sessionStorage.getItem('reloads'));
    }catch(e){ return 3; }
  }
  var failed = function(){
    reloads(0);
    var el = document.getElementById('loading') || document.documentElement;
    el.innerHTML = '<p>' + window.robotName + ' is having trouble loading this page. Check that you are connected to its WiFi.</p><button onclick="window.location.reload()">Try again</button>';
  }
  // startPage is at the end of this page. If the page gets cut short then browsers don't say so, they just carry on waiting
  var start = function(waits){
    if(window.startPage){
      reloads(0);
      document.body.className = document.body.className.replace(/ ?loading/, '');
      return window.startPage();
    }
    if(waits < 30) return window.setTimeout(function(){ start(waits + 1); }, 100);
    if(reloads() >= 3) return failed();
    reloads(reloads() + 1);
    window.location.reload();
  }
  var next = function(){
    if(!files.length) return start(0);
    var isCss = /css$/.test(files[0]);
    var el = document.createElement(isCss ? 'link' : 'script');
    if(isCss) el.rel = 'stylesheet';
    el.onload = function(){ tries = 0; files.shift(); next(); }
    el.onerror = function(){
      el.parentNode.removeChild(el);
      if(++tries > 4) return failed();
      window.setTimeout(next, 500 * tries);
    }
    el[isCss ? 'href' : 'src'] = files[0] + '?v=APPS_VERSION';
    document.head.appendChild(el);
  }
  next();
})();
