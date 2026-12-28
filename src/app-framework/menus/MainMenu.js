var MainMenu = function(el, options){
  var timer, autohide;

  if(options && typeof options.autohide !== 'undefined'){
    autohide = options.autohide;
  }else{
    autohide = true;
  }
  
  // Menus line up with the right of their icon. Move them if that puts them off the side of the
  // screen, and make them scroll if they're too tall for it.
  var fitMenu = function(){
    var wrapper = el.querySelector('.wrapper');
    if(!el.classList.contains('show')) return;
    wrapper.style.right = '';
    wrapper.style.maxHeight = '';
    var margin = 5;
    var icon = el.getBoundingClientRect();
    var box = wrapper.getBoundingClientRect();
    var pageWidth = document.documentElement.clientWidth;
    var left = Math.max(margin, Math.min(box.left, pageWidth - margin - box.width));
    if(left !== box.left) wrapper.style.right = (icon.right - left - box.width) + 'px';
    wrapper.style.maxHeight = Math.max(100, window.innerHeight - box.top - margin) + 'px';
  }

  var toggleMenu = function(e){
    el.classList.toggle('show');
    fitMenu();
    e.preventDefault();
    return false;
  }

  var hideMenu = function(e){
    el.classList.remove('show');
    if(e) e.preventDefault();
    return false;
  }  

  var handleKeyboard = function(e){
    if(e.keyCode === 27){
      hideMenu();
      e.preventDefault();
      return false;
    }
  }

  el.addEventListener('mouseup', toggleMenu);
  el.querySelector('.wrapper').addEventListener('mouseup', function(e){
    e.stopPropagation();
  });
  if(autohide){
    el.addEventListener('mouseleave', function(){
      timer = window.setTimeout(hideMenu, 500);
    });
    el.addEventListener('mouseenter', function(){
      if(timer){
        window.clearTimeout(timer);
        timer = undefined;
      }
    });
  }
  window.addEventListener('resize', fitMenu);
  window.addEventListener("keydown", function(e){ handleKeyboard(e);}, false);
  
  this.addItem = function(text, click){
    var sub = el.querySelector('ul.subMenu')
    var li = document.createElement('li');
    li.innerHTML = text;
    li.addEventListener('click', click);
    sub.appendChild(li);
  }
}
