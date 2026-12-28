var isChromeApp = function(){
  return window.chrome && chrome.runtime && chrome.runtime.id;
}

var hasLocalStorage = function(){
  try {
    return 'localStorage' in window && window['localStorage'] !== null;
  } catch (e) {
    return false;
  }
}

// pull out any hash parameters into an easily accessible variable
window.hashConfig = {};
if(window.location.hash !== ''){
  window.location.hash.replace('#', '').split('&').map(function(el){
    var split = el.split('=');
    hashConfig[split[0]] = split[1];
  });
}

/*
  Update the links so that they preserve the language and Mirobot config
*/
var updateLinks = function(){
  [].forEach.call(document.links, function(l) {
    if(l.getAttribute('data-relink') && l.getAttribute('data-relink') === 'false') return;
    if(l.href.startsWith('mailto')) return;
    l.href = l.href.split('?')[0];
    l.href = l.href.split('#')[0];
    // Make the URL have index.html if running as a chrome app
    if(isChromeApp()){
      if(l.href.slice(-1) === '/'){
        l.href += 'index.html';
      }
    }
    // Add the query for the language
    l.href += document.location.search;
    // Add the hash for configuring Mirobot
    l.href += document.location.hash;
  });
}

var qs = function(e){
  return document.querySelector(e);
}

var qsa = function(e){
  return document.querySelectorAll(e);
}

var remove = function(e){
  if(e.parentNode){
    e.parentNode.removeChild(e);
  }
}

// The address changes whenever the apps are updated, so that the browser doesn't use old copies
var versioned = function(src){
  return window.appsVersion ? src + '?v=' + window.appsVersion : src;
}

var loadFile = function( src, type, cb ){
  var finished = false, tries = 0;
  var finish = function(loaded){
    if(finished) return;
    finished = true;
    window.clearTimeout(timeout);
    if(cb) cb(loaded);
  }
  var load = function(){
    var el;
    if(type === 'js'){
      el = document.createElement('script');
      el.setAttribute("type","text/javascript");
      el.setAttribute("src", versioned(src));
    }else if(type === 'css'){
      el = document.createElement("link");
      el.setAttribute("rel", "stylesheet");
      el.setAttribute("type", "text/css");
      el.setAttribute("href", versioned(src));
    }
    // The robots drop connections when they're busy, so try again a few times
    el.onerror = function(){
      if(finished) return;
      if(++tries > 3) return finish(false);
      remove(el);
      window.setTimeout(load, 500 * tries);
    }
    el.onload = function(){ finish(true); }
    document.getElementsByTagName('head')[0].appendChild(el);
  }
  var timeout = window.setTimeout(function(){ finish(false); }, 60000);
  load();
}

// The header is fixed to the top of the page, and gets taller on phones where the menus go onto another line. The CSS
// uses this to keep everything else below it
var trackHeaderHeight = function(){
  var header = document.getElementById('header');
  var update = function(){
    document.documentElement.style.setProperty('--header-height', header.getBoundingClientRect().height + 'px');
  }
  update();
  if(window.ResizeObserver) new ResizeObserver(update).observe(header);
  else window.addEventListener('resize', update);
}
