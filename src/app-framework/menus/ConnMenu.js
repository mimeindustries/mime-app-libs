// options.labels: {connected, error, connecting} to show next to the icon, as well as in the menu
ConnMenu = function(el, device, options){
  var self = this;
  this.connectCb = undefined;
  
  this.updateMenu = function(){
    this.menu.setDevices(this.devices, this.address);
  }

  this.connHandler = function(e){
    if(e.state === 'connected'){
      this.connState = 'connected';
      this.has_connected = true;
    }else if(e.state === 'disconnected'){
      if(!this.has_connected){
        this.connState = 'cant_connect';
      }else{
        this.connState = 'disconnected';
      }
    }
    this.updateMenu();
  }

  this.init = function(){    
    var container = document.querySelector(el);
    container.insertAdjacentHTML('beforeend', '<div id="conn" class="menuItem"><i class="icon icon-wifi fa-2x"></i>' + (options.labels ? '<span class="state" role="status"></span>' : '') + '<div class="wrapper"><ul class="subMenu"><li class="selected"></li></ul></div></div>');
    this.el = container.querySelector('#conn');
    this.device = device;
    this.device.addEventListener('connectedStateChange', function(r){ self.connHandler(r) });
    this.connState = 'not_set';
    new MainMenu(this.el)
    this.updateMenu();
  }
  
  var showLabel = function(state){
    if(options.labels) self.el.querySelector('.state').textContent = options.labels[state];
  }

  this.updateMenu = function(){
    switch(this.connState){
      case 'connected':
        this.el.classList.add('connected');
        this.el.classList.remove('error');
        this.el.querySelector('li').innerHTML = options.connected;
        showLabel('connected');
        break;
      case 'disconnected':
      case 'connected':
        this.el.classList.remove('connected');
        this.el.classList.add('error');
        this.el.querySelector('li').innerHTML = options.error;
        showLabel('error');
        break;
      case 'not_set':
        this.el.classList.remove('error');
        this.el.classList.remove('connected');
        this.el.querySelector('li').innerHTML = options.connecting;
        showLabel('connecting');
        break;
    }
  }
  
  this.init();
}