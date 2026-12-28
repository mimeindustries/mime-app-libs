// The size of the paper, which is shared by the simulator and the preview in Mirobot UI. Mirobot starts in the middle of it
var Paper = (function(){
  // Upright, in mm or inches
  var METRIC = {'A5': [148, 210], 'A4': [210, 297], 'A3': [297, 420], 'A2': [420, 594]};
  var INCHES = {'Letter': [8.5, 11], 'Legal': [8.5, 14], 'Tabloid': [11, 17]};
  // Where the paper in inches is what people normally use
  var INCH_COUNTRIES = ['US', 'CA', 'MX', 'PR', 'PH', 'CO', 'CL', 'VE', 'GT', 'CR', 'PA', 'SV', 'NI', 'DO'];

  // In mm
  var SIZES = {}, labels = {};
  Object.keys(METRIC).forEach(function(name){
    SIZES[name] = METRIC[name];
    labels[name] = name + ' (' + METRIC[name].join(' \u00d7 ') + ' mm)';
  });
  Object.keys(INCHES).forEach(function(name){
    SIZES[name] = INCHES[name].map(function(n){ return Math.round(n * 254) / 10; });
    labels[name] = name + ' (' + INCHES[name].map(function(n){ return n.toLocaleString(); }).join(' \u00d7 ') + ' in)';
  });

  // The names of the sizes with the local ones first, from a browser's language such as en-US or es-419
  var names = function(language){
    var country = (String(language || '').match(/[-_]([a-z]{2})(?![a-z])/i) || [])[1];
    var first = country && INCH_COUNTRIES.indexOf(country.toUpperCase()) >= 0 ? [INCHES, METRIC] : [METRIC, INCHES];
    return Object.keys(first[0]).concat(Object.keys(first[1]));
  }
  var listeners = [], size = '', sideways = false;

  var load = function(key){
    try { return window.localStorage[key]; } catch(e) {}
  }
  var save = function(key, value){
    try { window.localStorage[key] = value; } catch(e) {}
  }

  if(SIZES.hasOwnProperty(load('mirobot-paper'))) size = load('mirobot-paper');
  sideways = load('mirobot-paper-sideways') === 'true';

  // Undefined when there isn't any
  var current = function(){
    if(!size) return;
    var mm = SIZES[size];
    return {width: mm[sideways ? 1 : 0], height: mm[sideways ? 0 : 1]};
  }

  var onChange = function(cb){ listeners.push(cb); }

  var set = function(newSize, newSideways){
    size = SIZES.hasOwnProperty(newSize) ? newSize : '';
    sideways = !!newSideways;
    save('mirobot-paper', size);
    save('mirobot-paper-sideways', sideways);
    listeners.forEach(function(cb){ cb(); });
  }

  // A menu of the sizes and a button to turn it round. All of them stay the same as each other
  var control = function(){
    var el = document.createElement('div');
    el.className = 'paperControl';
    el.innerHTML = '<select><option value="" data-l10n=":no-paper">' + l(':no-paper') + '</option>' +
      names(window.navigator && navigator.language).map(function(name){ return '<option value="' + name + '">' + labels[name] + '</option>'; }).join('') +
      '</select><button type="button">&#8635;</button>';
    var select = el.querySelector('select'), turn = el.querySelector('button');
    select.title = l(':paper-size');
    turn.title = l(':turn-paper');
    select.setAttribute('aria-label', select.title);
    turn.setAttribute('aria-label', turn.title);
    select.addEventListener('change', function(){ set(select.value, sideways); });
    turn.addEventListener('click', function(){ set(size, !sideways); });
    var update = function(){
      select.value = size;
      turn.disabled = !size;
    }
    onChange(update);
    update();
    return el;
  }

  return {current: current, set: set, onChange: onChange, control: control, names: names};
})();
