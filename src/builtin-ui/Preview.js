// Shows what a program is going to draw. It uses what the blocks would send to the robot, so that it's always the same
var Preview = (function(){
  // Enough for anything sensible, so that repeating something a million times doesn't make the page stop
  var MAX_STEPS = 20000;

  // Work out the lines from the blocks. Each one is a list of points in mm, with Mirobot starting at 0,0 and facing up
  var trace = function(root){
    var x = 0, y = 0, angle = 0, steps = 0;
    var result = {lines: [], x: 0, y: 0, angle: 0, down: true, complete: true};
    var last;

    var pen = function(down){
      if(result.down !== down) last = undefined;
      result.down = down;
    }
    var robot = {
      move: function(direction, distance){
        distance = Number(distance) * (direction === 'back' ? -1 : 1);
        if(!distance) return;
        if(!last){
          last = {down: result.down, points: [[x, y]]};
          result.lines.push(last);
        }
        x += Math.sin(angle * Math.PI / 180) * distance;
        y -= Math.cos(angle * Math.PI / 180) * distance;
        last.points.push([x, y]);
      },
      turn: function(direction, amount){
        angle = (angle + Number(amount) * (direction === 'left' ? -1 : 1)) % 360;
      },
      penup: function(){ pen(false); },
      pendown: function(){ pen(true); },
      beep: function(){}
    };

    // Returns false when there's too much to show
    var run = function(blocks){
      return blocks.every(function(block){
        if(++steps > MAX_STEPS) return false;
        if(block.fn.type !== 'parent'){
          block.fn.run(block, robot, function(){});
          return true;
        }
        var count = parseNumber(block.args().count);
        for(var i = 0; i < count; i++){
          if(++steps > MAX_STEPS || !run(block.children)) return false;
        }
        return true;
      });
    }

    result.complete = run(root.children);
    result.x = x;
    result.y = y;
    result.angle = angle;
    return result;
  }

  // The area to show, with space around the edge. It's all of the paper, or at least 200 mm when there isn't any,
  // and always all of the drawing
  var fit = function(result, paper){
    var width = paper ? paper.width : 0, height = paper ? paper.height : 0;
    var left = -width / 2, right = width / 2, top = -height / 2, bottom = height / 2;
    result.lines.forEach(function(line){
      line.points.forEach(function(p){
        left = Math.min(left, p[0]);
        right = Math.max(right, p[0]);
        top = Math.min(top, p[1]);
        bottom = Math.max(bottom, p[1]);
      });
    });
    var least = paper ? 0 : 160;
    var w = Math.max(right - left, least), h = Math.max(bottom - top, least);
    var space = Math.max(w, h) * (paper ? 0.08 : 0.25);
    w += space;
    h += space;
    return {x: (left + right - w) / 2, y: (top + bottom - h) / 2, width: w, height: h, size: Math.max(w, h)};
  }

  var round = function(n){ return Math.round(n * 100) / 100; }

  var draw = function(svg, result, paper){
    var view = fit(result, paper);
    svg.setAttribute('viewBox', [view.x, view.y, view.width, view.height].map(round).join(' '));
    var out = '';
    if(paper){
      out += '<rect class="sheet" x="' + -paper.width / 2 + '" y="' + -paper.height / 2 + '" width="' + paper.width + '" height="' + paper.height + '"/>';
    }
    // The panel isn't square, so the grid carries on past the edges
    var from = Math.floor((view.x - view.size) / 100), to = Math.ceil((view.x + view.size * 2) / 100);
    var top = Math.floor((view.y - view.size) / 100), end = Math.ceil((view.y + view.size * 2) / 100);
    var grid = view.size <= 3000;
    if(grid){
      var d = '';
      for(var i = from; i <= to; i++) d += 'M' + i * 100 + ' ' + top * 100 + 'V' + end * 100;
      for(i = top; i <= end; i++) d += 'M' + from * 100 + ' ' + i * 100 + 'H' + to * 100;
      out += '<path class="grid" d="' + d + '"/>';
    }
    result.lines.forEach(function(line){
      out += '<polyline class="' + (line.down ? 'pen-down' : 'pen-up') + '" points="' +
        line.points.map(function(p){ return round(p[0]) + ',' + round(p[1]); }).join(' ') + '"/>';
    });
    // Where Mirobot starts and finishes, the same size however big the drawing is
    var scale = round(view.size / 300);
    out += '<circle class="start" r="' + 3 * scale + '"/>';
    out += '<path class="robot ' + (result.down ? 'down' : 'up') + '" d="M-6 7L0 -10L6 7Z" transform="translate(' +
      round(result.x) + ' ' + round(result.y) + ') rotate(' + round(result.angle) + ') scale(' + scale + ')"/>';
    svg.innerHTML = out;
    return grid;
  }

  return {trace: trace, fit: fit, draw: draw, MAX_STEPS: MAX_STEPS};
})();
