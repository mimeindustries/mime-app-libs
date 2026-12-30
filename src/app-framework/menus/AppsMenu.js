// options.defaultName: what to call the built-in page
// options.defaultDescription: adds each app's description to the menu, and this is the one for the built-in page
// options.current: the id of the app that's open, which gets marked. It's an empty string for the built-in page
AppsMenu = function(el, config, options){
  var self = this;

  options = options || {};

  var label = function(id, name, description){
    if(!options.defaultDescription) return name;
    return '<span class="name">' + name + '</span>' +
      (id === options.current ? '<span class="now">&#10003; Open now</span>' : '') +
      '<span class="description">' + description + '</span>';
  }

  this.init = function(){
    var container = document.querySelector(el);
    container.insertAdjacentHTML('beforeend', '<div id="apps" class="menuItem"><i class="icon icon-apps"></i><div class="wrapper"><ul class="subMenu"></ul></div></div>');
    this.el = container.querySelector('#apps');
    
    this.el.innerHTML += '';
    var menu = new MainMenu(this.el)
    
    menu.addItem(label('', options.defaultName || "Default UI", options.defaultDescription), function(){
      window.location = '/';
    });
    config.apps.map(function(app){
      menu.addItem(label(app.id, app.name, app.description), function(){
        window.location = '/?' + app.id;
      });
    });
    [''].concat(config.apps.map(function(app){ return app.id; })).forEach(function(id, i){
      if(id === options.current) self.el.querySelectorAll('li')[i].classList.add('current');
    });
  }
  
  this.init();
}