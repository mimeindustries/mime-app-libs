/*
  Reads the shapes out of an SVG file, using the browser to work out the styles and transforms.

  The file could have come from anywhere, so it is loaded into a sandboxed iframe which can't run
  scripts or load anything from the network. That also stops its styles affecting our page.
*/
var SvgImporter = (function(){
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  var MAX_ELEMENTS = 20000;
  var MAX_EXPANDED = 100000; // including the ones that aren't drawn
  var MAX_POINTS = 500000;
  var GROUPS = ['svg', 'g', 'a', 'switch'];
  var CANT_DRAW = ['text', 'image', 'foreignObject'];

  var ellipse = function(cx, cy, rx, ry){
    if(!(rx > 0 && ry > 0)) return '';
    return 'M' + [cx + rx, cy] + 'A' + [rx, ry, 0, 1, 1, cx - rx, cy] + 'A' + [rx, ry, 0, 1, 1, cx + rx, cy] + 'Z';
  }

  // The path data for each type of shape
  var shapes = {
    path: function(el){
      return el.getAttribute('d') || '';
    },
    line: function(el, val){
      return 'M' + [val('x1'), val('y1')] + 'L' + [val('x2'), val('y2')];
    },
    polyline: function(el){
      return 'M' + (el.getAttribute('points') || '');
    },
    polygon: function(el){
      return 'M' + (el.getAttribute('points') || '') + 'Z';
    },
    circle: function(el, val){
      return ellipse(val('cx'), val('cy'), val('r'), val('r'));
    },
    ellipse: function(el, val){
      return ellipse(val('cx'), val('cy'), val('rx'), val('ry'));
    },
    rect: function(el, val){
      var x = val('x'), y = val('y'), w = val('width'), h = val('height');
      if(!(w > 0 && h > 0)) return '';
      // If only one of the corner radiuses is set then it's used for both
      var rx = el.hasAttribute('rx') ? val('rx') : val('ry');
      var ry = el.hasAttribute('ry') ? val('ry') : val('rx');
      rx = Math.min(rx, w / 2);
      ry = Math.min(ry, h / 2);
      if(!(rx > 0 && ry > 0)) return 'M' + [x, y] + 'h' + w + 'v' + h + 'h' + -w + 'Z';
      var corner = function(dx, dy){ return 'a' + [rx, ry, 0, 0, 1, dx, dy]; }
      return 'M' + [x + rx, y] + 'h' + (w - 2 * rx) + corner(rx, ry) + 'v' + (h - 2 * ry) + corner(-rx, ry) +
        'h' + (2 * rx - w) + corner(-rx, -ry) + 'v' + (2 * ry - h) + corner(rx, -ry) + 'Z';
    }
  };

  var findTarget = function(use){
    var id = (use.getAttribute('href') || use.getAttributeNS(XLINK_NS, 'href') || '').replace(/^#/, '');
    return id && use.ownerDocument.getElementById(id);
  }

  // Replace a <use> with a copy of what it points at, because we can't measure the browser's copy
  var expandUse = function(use, parents){
    var target = findTarget(use);
    // Ignore missing targets and shapes which include themselves
    if(!target || parents.indexOf(target) >= 0 || target.contains(use)) return null;

    var group = use.ownerDocument.createElementNS(SVG_NS, 'g');
    ['class', 'style', 'fill', 'stroke', 'display', 'visibility'].forEach(function(name){
      if(use.hasAttribute(name)) group.setAttribute(name, use.getAttribute(name));
    });
    group.setAttribute('transform', (use.getAttribute('transform') || '') +
      ' translate(' + use.x.baseVal.value + ',' + use.y.baseVal.value + ')');

    var copy = target.cloneNode(true);
    if(target.localName === 'symbol' || target.localName === 'svg'){
      var svg = use.ownerDocument.createElementNS(SVG_NS, 'svg');
      [].forEach.call(target.attributes, function(attr){
        svg.setAttribute(attr.name, attr.value);
      });
      ['width', 'height'].forEach(function(name){
        if(use.hasAttribute(name)) svg.setAttribute(name, use.getAttribute(name));
      });
      while(copy.firstChild) svg.appendChild(copy.firstChild);
      copy = svg;
    }
    group.appendChild(copy);
    use.parentNode.insertBefore(group, use);
    return {group: group, target: target};
  }

  // Work out how many elements there will be when every <use> has been replaced. Each one can point at
  // a group of others, so a small file can turn into billions of shapes. This has to be checked before
  // the file is added to the page, because the browser would try to draw them all.
  var countElements = function(root){
    var counts = new Map();
    var count = function(el){
      if(counts.has(el)) return counts.get(el);
      counts.set(el, 0); // in case it includes itself
      var total = 1;
      if(el.localName === 'use'){
        var target = findTarget(el);
        if(target) total += count(target);
      }
      for(var child = el.firstElementChild; child; child = child.nextElementSibling) total += count(child);
      counts.set(el, total);
      return total;
    }
    return count(root);
  }

  var readShapes = function(root, win){
    var subpaths = [], skipped = 0, count = 0;

    var walk = function(el, parents){
      if(++count > MAX_ELEMENTS) throw new Error('too-big');
      var style = win.getComputedStyle(el);
      if(style.display === 'none') return;

      if(el.localName === 'use'){
        var expanded = expandUse(el, parents);
        if(expanded) walk(expanded.group, parents.concat(expanded.target));
      }else if(GROUPS.indexOf(el.localName) >= 0){
        [].slice.call(el.children).forEach(function(child){ walk(child, parents); });
      }else if(CANT_DRAW.indexOf(el.localName) >= 0){
        skipped++;
      }else if(shapes.hasOwnProperty(el.localName)){
        // Drawing programs often add invisible boxes around the artwork
        if(style.visibility !== 'visible' || (style.fill === 'none' && style.stroke === 'none')) return;
        var matrix = el.getScreenCTM();
        if(!matrix) return;
        var d = shapes[el.localName](el, function(name){ return el[name].baseVal.value; });
        SvgConverter.parsePath(d).forEach(function(sub){
          subpaths.push(SvgConverter.transform(sub, matrix));
        });
      }
    }
    walk(root, []);

    var lines = SvgConverter.flattenAll(subpaths);
    var points = lines.reduce(function(sum, line){ return sum + line.length; }, 0);
    if(points > MAX_POINTS) throw new Error('too-big');
    var b = SvgConverter.bounds(lines);
    if(!(Math.max(b.width, b.height) > 0)) throw new Error('no-lines');
    return {lines: lines, skipped: skipped};
  }

  // Calls back with (error, result). The error is one of 'bad-file', 'too-big' or 'no-lines'.
  // The result has the lines and the number of things like text and photos that were skipped.
  var load = function(text, cb){
    var root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
    if(root.localName !== 'svg' || root.namespaceURI !== SVG_NS || root.querySelector('parsererror')){
      return cb('bad-file');
    }
    if(countElements(root) > MAX_EXPANDED) return cb('too-big');

    var frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    // It has to be laid out for the measurements to work so it can't be display:none
    frame.style.cssText = 'position:absolute;left:-10000px;top:0;width:1000px;height:1000px;visibility:hidden';
    frame.onload = function(){
      var error = null, result;
      try{
        var doc = frame.contentDocument;
        var svg = doc.importNode(root, true);
        // Stop the drawing being squashed to fit the iframe
        svg.removeAttribute('preserveAspectRatio');
        doc.body.appendChild(svg);
        result = readShapes(svg, frame.contentWindow);
      }catch(e){
        if(e.message !== 'too-big' && e.message !== 'no-lines') console.log(e);
        error = e.message === 'too-big' || e.message === 'no-lines' ? e.message : 'bad-file';
      }
      frame.onload = null;
      document.body.removeChild(frame);
      cb(error, result);
    }
    frame.srcdoc = '<!DOCTYPE html><meta http-equiv="Content-Security-Policy" ' +
      'content="default-src \'none\'; style-src \'unsafe-inline\'"><body></body>';
    document.body.appendChild(frame);
  }

  return {load: load};
})();
