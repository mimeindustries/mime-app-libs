/*
  Turns vector paths into Mirobot commands. There is no DOM or device code in here
  so that it can be tested in Node (see test/svg-draw.test.js).

  Lines are arrays of [x, y] points. x goes right and y goes down, like SVG.
  Mirobot starts at 0,0 facing up the page, the same as in the simulator.
*/
var SvgConverter = (function(){
  // How finely moves are rounded. Firmware older than 3.1.2 only does whole mm and degrees
  // steps: how many there are in a mm or degree
  // minStep: mm. Shorter moves are left out, because the rounding makes their angle too rough
  // minLast: mm. The same for the end of a line
  // minGap: mm. How far from the start of a line the pen can go down
  var FINE = {steps: 100, minStep: 0.5, minLast: 0.3, minGap: 0.3};
  var WHOLE = {steps: 1, minStep: 2, minLast: 1, minGap: 0.5};
  var MAX_DRIFT = 0.4;        // mm. Sideways error allowed before a move gets split up
  var SPLIT_LENGTH = 25;      // mm. Length of the pieces of a split move
  var SETTLE_DISTANCE = 10;   // mm
  var JOIN_GAP = 0.3;         // mm. Lines closer than this are drawn without lifting the pen

  var MAX_BEND = 25;          // degrees. Lines which bend by more than this are corners instead of part of a curve
  var MIN_CORNER = 10;        // degrees
  var MIN_ARC = 1;            // mm
  var MAX_ARC = 300;          // degrees
  var MAX_RADIUS = 1e5;       // mm. After this it might as well be straight
  var WHEEL_OFFSET = 60;      // mm. How far the wheels are from the pen

  // From the stepper speed and gearing in the firmware (3ms per step at the normal speed)
  var SECS_PER_MM = 0.0239;
  var SECS_PER_DEGREE = 0.0250;
  var SECS_PER_START = 0.07;  // speeding up, and taking up the slack in the gears
  var SECS_PER_PEN_MOVE = 0.18;
  var SECS_PER_CMD = 0.05;    // rough allowance for the network round trip

  var MAX_HOURS = 24;         // Give up on drawings which would take longer than this

  var ARG_COUNT = {m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0};

  var dist = function(a, b){
    return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
  }

  var last = function(list){
    return list[list.length - 1];
  }

  // Split path data into [command, args] pairs. Stops at the first error, as the SVG spec requires
  var tokenise = function(d){
    var pos = 0, out = [], cmd = null;
    var separator = /[\s,]*/g, number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
    var skip = function(){
      separator.lastIndex = pos;
      separator.exec(d);
      pos = separator.lastIndex;
    }
    while(true){
      skip();
      if(pos >= d.length) return out;
      if(/[a-z]/i.test(d[pos])){
        cmd = d[pos++];
        if(ARG_COUNT[cmd.toLowerCase()] === undefined) return out;
      }else if(!cmd || cmd.toLowerCase() === 'z'){
        return out;
      }
      if(out.length === 0 && cmd.toLowerCase() !== 'm') return out;
      var args = [];
      for(var i = 0; i < ARG_COUNT[cmd.toLowerCase()]; i++){
        skip();
        if(cmd.toLowerCase() === 'a' && (i === 3 || i === 4)){
          // Arc flags are a single digit which can be run in to the next number
          if(d[pos] !== '0' && d[pos] !== '1') return out;
          args.push(Number(d[pos++]));
        }else{
          number.lastIndex = pos;
          var match = number.exec(d);
          if(!match || match.index !== pos) return out;
          pos = number.lastIndex;
          args.push(Number(match[0]));
        }
      }
      out.push([cmd, args]);
      // Extra coordinates after a move are lines
      if(cmd === 'm') cmd = 'l';
      if(cmd === 'M') cmd = 'L';
    }
  }

  // Convert an SVG arc into bezier curves, using the method in the SVG spec
  // http://www.w3.org/TR/SVG/implnote.html#ArcImplementationNotes
  var arcToCurves = function(from, rx, ry, rotation, large, sweep, to){
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    if(dist(from, to) === 0) return [];
    if(!rx || !ry) return [[to]];
    var phi = rotation * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi);
    var dx = (from[0] - to[0]) / 2, dy = (from[1] - to[1]) / 2;
    var x1 = cos * dx + sin * dy, y1 = cos * dy - sin * dx;
    var grow = Math.sqrt((x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry));
    if(grow > 1){
      rx *= grow;
      ry *= grow;
    }
    var div = rx * rx * y1 * y1 + ry * ry * x1 * x1;
    var co = Math.sqrt(Math.max(0, (rx * rx * ry * ry - div) / div)) * (large === sweep ? -1 : 1);
    var cx1 = co * rx * y1 / ry, cy1 = -co * ry * x1 / rx;
    var cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2;
    var cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2;
    var start = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
    var delta = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - start;
    if(sweep && delta < 0) delta += 2 * Math.PI;
    if(!sweep && delta > 0) delta -= 2 * Math.PI;

    var count = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-6));
    var step = delta / count, k = 4 / 3 * Math.tan(step / 4), curves = [];
    var place = function(x, y){
      return [cx + cos * rx * x - sin * ry * y, cy + sin * rx * x + cos * ry * y];
    }
    for(var i = 0; i < count; i++){
      var a = start + i * step, b = a + step;
      curves.push([
        place(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
        place(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
        i === count - 1 ? to : place(Math.cos(b), Math.sin(b))
      ]);
    }
    return curves;
  }

  /*
    Parse path data into subpaths of the form {start: point, segs: [...]}.
    Each segment is [end] for a line or [control1, control2, end] for a curve.
  */
  var parsePath = function(d){
    var subpaths = [], sub = null, cur = [0, 0], start = [0, 0], control = null, prev = '';

    var add = function(seg){
      if(!sub){
        sub = {start: cur, segs: []};
        subpaths.push(sub);
      }
      sub.segs.push(seg);
      cur = last(seg);
    }
    var quad = function(c, to){
      add([
        [cur[0] + 2 / 3 * (c[0] - cur[0]), cur[1] + 2 / 3 * (c[1] - cur[1])],
        [to[0] + 2 / 3 * (c[0] - to[0]), to[1] + 2 / 3 * (c[1] - to[1])],
        to
      ]);
    }

    tokenise(d).forEach(function(token){
      var cmd = token[0].toLowerCase(), a = token[1];
      var ox = token[0] === cmd ? cur[0] : 0, oy = token[0] === cmd ? cur[1] : 0;
      var pt = function(i){ return [a[i] + ox, a[i + 1] + oy]; }
      // The smooth commands mirror the previous control point
      var mirror = function(types){
        return types.indexOf(prev) >= 0 ? [2 * cur[0] - control[0], 2 * cur[1] - control[1]] : cur;
      }
      var c, to;
      switch(cmd){
        case 'm': cur = start = pt(0); sub = null; break;
        case 'l': add([pt(0)]); break;
        case 'h': add([[a[0] + ox, cur[1]]]); break;
        case 'v': add([[cur[0], a[0] + oy]]); break;
        case 'c': control = pt(2); add([pt(0), control, pt(4)]); break;
        case 's': c = mirror('cs'); control = pt(0); add([c, control, pt(2)]); break;
        case 'q': control = pt(0); quad(control, pt(2)); break;
        case 't': control = mirror('qt'); quad(control, pt(0)); break;
        case 'a': to = pt(5); arcToCurves(cur, a[0], a[1], a[2], a[3], a[4], to).forEach(add); break;
        case 'z':
          if(sub && dist(cur, start) > 0) add([start]);
          cur = start;
          sub = null;
          break;
      }
      prev = cmd;
    });
    return subpaths;
  }

  // Apply an SVG matrix ({a, b, c, d, e, f}) to a subpath
  var transform = function(sub, m){
    var apply = function(p){
      return [m.a * p[0] + m.c * p[1] + m.e, m.b * p[0] + m.d * p[1] + m.f];
    }
    return {
      start: apply(sub.start),
      segs: sub.segs.map(function(seg){ return seg.map(apply); })
    };
  }

  // The direction from one point to another in degrees. 0 is up the page and clockwise is positive
  var heading = function(from, to){
    return Math.atan2(to[0] - from[0], from[1] - to[1]) * 180 / Math.PI;
  }

  var normalise = function(angle){
    angle = angle % 360;
    if(angle > 180) angle -= 360;
    if(angle <= -180) angle += 360;
    return angle;
  }

  /*
    Convert a subpath to a list of points which stay within the tolerance of the curves. After x and y, each
    point has the direction of the line going in to it and coming out of it. They're different at corners.
  */
  var flatten = function(sub, tolerance){
    var points = [sub.start.slice(0, 2)];
    var add = function(p, start, end){
      last(points)[3] = start;
      points.push([p[0], p[1], end, end]);
    }
    sub.segs.forEach(function(seg){
      var p0 = last(points);
      if(seg.length === 1){
        // Lots of short lines are probably a curve, so make the direction change gradually between them
        var angle = heading(p0, seg[0]), length = dist(p0, seg[0]);
        if(!length) return;
        var before = points.length > 1 && p0.line ? dist(points[points.length - 2], p0) : 0;
        var bend = before ? normalise(angle - p0.line) : 0;
        var smooth = before && Math.abs(bend) < MAX_BEND && before < 3 * length && length < 3 * before;
        add(seg[0], angle, angle);
        if(smooth) p0[2] = p0[3] = normalise(p0.line + bend * before / (before + length));
        last(points).line = angle || 1e-9;
        return;
      }
      var bend = Math.max(
        dist([p0[0] + seg[1][0], p0[1] + seg[1][1]], [2 * seg[0][0], 2 * seg[0][1]]),
        dist([seg[0][0] + seg[2][0], seg[0][1] + seg[2][1]], [2 * seg[1][0], 2 * seg[1][1]])
      );
      var count = Math.min(500, Math.max(1, Math.ceil(Math.sqrt(0.75 * bend / tolerance))));
      // Control points can be in the same place as the ends
      var all = [p0].concat(seg), first = 1, final = 2;
      while(first < 3 && dist(all[first], p0) < 1e-9) first++;
      while(final > 0 && dist(all[final], seg[2]) < 1e-9) final--;
      if(dist(all[first], p0) < 1e-9) return;
      var start = heading(p0, all[first]), end = heading(all[final], seg[2]);
      for(var i = 1; i <= count; i++){
        var t = i / count, u = 1 - t;
        var p = [0, 1].map(function(n){
          return u * u * u * p0[n] + 3 * u * u * t * seg[0][n] + 3 * u * t * t * seg[1][n] + t * t * t * seg[2][n];
        });
        var slope = [0, 1].map(function(n){
          return u * u * (seg[0][n] - p0[n]) + 2 * u * t * (seg[1][n] - seg[0][n]) + t * t * (seg[2][n] - seg[1][n]);
        });
        var angle = i === count ? end : heading([0, 0], slope);
        add(p, i === 1 ? start : last(points)[2], angle);
      }
    });
    var from = points[0], to = last(points);
    if(points.length > 1){
      var closed = dist(from, to) < 1e-9;
      from[2] = closed ? to[2] : from[3];
      if(closed) to[3] = from[3];
    }
    return points.map(function(p){ return p.length > 2 ? p.slice(0, 4) : p; });
  }

  var bounds = function(lines){
    var b = {minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity};
    lines.forEach(function(line){
      line.forEach(function(p){
        b.minX = Math.min(b.minX, p[0]);
        b.minY = Math.min(b.minY, p[1]);
        b.maxX = Math.max(b.maxX, p[0]);
        b.maxY = Math.max(b.maxY, p[1]);
      });
    });
    b.width = b.maxX - b.minX;
    b.height = b.maxY - b.minY;
    return b;
  }

  // Flatten all of the subpaths, with the accuracy based on the size of the whole drawing
  var flattenAll = function(subpaths){
    var b = bounds(subpaths.map(function(sub){
      var points = [sub.start];
      sub.segs.forEach(function(seg){ points.push.apply(points, seg); });
      return points;
    }));
    var tolerance = Math.max(b.width, b.height) / 4000 || 1;
    return subpaths.map(function(sub){ return flatten(sub, tolerance); });
  }

  // Scale so that the longest side is the size given and move the middle to 0,0
  var fit = function(lines, size){
    var b = bounds(lines);
    var scale = size / Math.max(b.width, b.height);
    var cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    return lines.map(function(line){
      return line.map(function(p){ return [(p[0] - cx) * scale, (p[1] - cy) * scale].concat(p.slice(2)); });
    });
  }

  var distToSegment = function(p, a, b){
    var dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
    var t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
    return dist(p, [a[0] + t * dx, a[1] + t * dy]);
  }

  // Remove points which make less difference than the tolerance (Douglas-Peucker)
  var simplify = function(line, tolerance){
    var keep = {}, stack = [[0, line.length - 1]];
    keep[0] = keep[line.length - 1] = true;
    while(stack.length){
      var range = stack.pop(), furthest = tolerance, index = -1;
      for(var i = range[0] + 1; i < range[1]; i++){
        var d = distToSegment(line[i], line[range[0]], line[range[1]]);
        if(d > furthest){
          furthest = d;
          index = i;
        }
      }
      if(index >= 0){
        keep[index] = true;
        stack.push([range[0], index], [index, range[1]]);
      }
    }
    return line.filter(function(p, i){ return keep[i]; });
  }

  // Swap the ends of a line, so the directions change too
  var reverse = function(line){
    return line.slice().reverse().map(function(p){
      return p.length > 2 ? [p[0], p[1], normalise(p[3] + 180), normalise(p[2] + 180)] : p;
    });
  }

  // The points only have directions if they came from flatten
  var isCorner = function(p){
    return p.length > 2 && Math.abs(normalise(p[3] - p[2])) > MIN_CORNER;
  }

  // How far Mirobot turns altogether while drawing a line, in degrees
  var turning = function(line){
    var total = 0, before;
    for(var i = 1; i < line.length; i++){
      if(dist(line[i - 1], line[i]) < 1e-6) continue;
      var angle = heading(line[i - 1], line[i]);
      if(before !== undefined) total += normalise(angle - before);
      before = angle;
    }
    return total;
  }

  // Reduce pen up travel by always going to the nearest line next, drawing it backwards if that's
  // closer. Closed shapes can start from any of their corners, or from any point if they don't have any, because
  // that's where a gap shows the least. Lines which touch are joined together.
  var order = function(lines){
    var points = lines.reduce(function(sum, line){ return sum + line.length; }, 0);
    // Checking every point of closed shapes is too slow on really big drawings
    var anyStart = points * lines.length < 2e7;
    var todo = lines.map(function(line){
      return {line: line, closed: line.length > 2 && dist(line[0], last(line)) < 1e-3};
    });
    // This is the slow part, so keep the places that each line can start from together in one list
    // of numbers, with the number of the line and the point for each of them
    var x = [], y = [], owner = [], point = [];
    todo.forEach(function(item, i){
      var step = item.closed && anyStart ? 1 : item.line.length - 1;
      var corners = item.closed && item.line.some(isCorner);
      for(var j = 0; j < item.line.length; j += step){
        if(corners && step === 1 && !isCorner(item.line[j])) continue;
        x.push(item.line[j][0]);
        y.push(item.line[j][1]);
        owner.push(i);
        point.push(j);
      }
    });
    x = new Float64Array(x);
    y = new Float64Array(y);
    var count = x.length;
    var out = [], pos = [0, 0];

    while(count > 0){
      var best = Infinity, pick = 0, px = pos[0], py = pos[1];
      for(var i = 0; i < count; i++){
        var dx = x[i] - px, dy = y[i] - py, d = dx * dx + dy * dy;
        if(d < best){
          best = d;
          pick = i;
        }
      }
      best = Math.sqrt(best);
      var used = owner[pick], from = point[pick];
      var item = todo[used], next = item.line;
      // Close up the gap where this line was
      var kept = 0;
      for(i = 0; i < count; i++){
        if(owner[i] === used) continue;
        x[kept] = x[i];
        y[kept] = y[i];
        owner[kept] = owner[i];
        point[kept++] = point[i];
      }
      count = kept;
      if(item.closed){
        next = next.slice(from, -1).concat(next.slice(0, from + 1));
        if(from === item.line.length - 1) next = item.line;
      }else if(from > 0){
        next = reverse(next);
      }
      if(out.length && best < JOIN_GAP){
        var joined = last(out);
        // The direction that it carries on in is from the new line
        if(next[0].length > 2) joined.push(joined.pop().slice(0, 3).concat(next[0][3]));
        for(i = 1; i < next.length; i++) joined.push(next[i]);
      }else{
        out.push(next.slice());
      }
      pos = last(next);
    }
    return out;
  }

  // Arcs start in the direction that Mirobot is facing. radius and angle are negative when it goes to the left.
  // If it's straight then there is a length instead. A pose is {pos: [x, y], angle: heading}
  var arcTo = function(pose, target){
    var length = dist(pose.pos, target), bend = normalise(heading(pose.pos, target) - pose.angle);
    var radius = length / 2 / Math.sin(bend * Math.PI / 180);
    if(Math.abs(bend) < 0.01 || Math.abs(radius) > MAX_RADIUS) return Math.abs(bend) < 90 ? {length: Math.round(length * 100) / 100, angle: 0} : null;
    // Six digits is as much as the firmware can use
    return {radius: Number(radius.toPrecision(6)), angle: Number((2 * bend).toPrecision(6))};
  }
  var side = function(angle){
    return [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)];
  }
  // Where Mirobot is after a fraction of an arc
  var follow = function(pose, arc, fraction){
    var x = pose.pos[0], y = pose.pos[1], from = side(pose.angle), to = side(pose.angle + arc.angle * fraction);
    if(arc.length !== undefined) return {pos: [x + from[1] * arc.length * fraction, y - from[0] * arc.length * fraction], angle: pose.angle};
    return {
      pos: [x + arc.radius * (from[0] - to[0]), y + arc.radius * (from[1] - to[1])],
      angle: normalise(pose.angle + arc.angle * fraction)
    };
  }
  var arcLength = function(arc){
    return arc.length !== undefined ? arc.length : arc.radius * arc.angle * Math.PI / 180;
  }
  var distToArc = function(p, pose, arc, end){
    if(arc.length !== undefined) return distToSegment(p, pose.pos, end.pos);
    var from = side(pose.angle), centre = [pose.pos[0] + arc.radius * from[0], pose.pos[1] + arc.radius * from[1]];
    var sign = arc.radius < 0 ? -1 : 1;
    var at = Math.atan2((centre[1] - p[1]) * sign, (centre[0] - p[0]) * sign) * 180 / Math.PI;
    var along = ((at - pose.angle) * sign % 360 + 360) % 360;
    if(along <= Math.abs(arc.angle)) return Math.abs(dist(p, centre) - Math.abs(arc.radius));
    return Math.min(dist(p, pose.pos), dist(p, end.pos));
  }

  // Two arcs which join smoothly and finish facing in the direction given
  var twoArcs = function(pose, target, angle){
    var a = side(pose.angle), b = side(angle);
    var t1 = [a[1], -a[0]], t2 = [b[1], -b[0]], v = [target[0] - pose.pos[0], target[1] - pose.pos[1]];
    var dot = function(p, q){ return p[0] * q[0] + p[1] * q[1]; }
    var vt = dot(v, [t1[0] + t2[0], t1[1] + t2[1]]), bend = 2 * (1 - dot(t1, t2)), d;
    if(bend > 1e-9) d = (Math.sqrt(vt * vt + bend * dot(v, v)) - vt) / bend;
    else if(dot(v, t2) > 0) d = dot(v, v) / 4 / dot(v, t2);
    else return null;
    var first = arcTo(pose, [0, 1].map(function(n){ return (pose.pos[n] + target[n] + d * (t1[n] - t2[n])) / 2; }));
    if(!first) return null;
    var second = arcTo(follow(pose, first, 1), target);
    return second && [first, second];
  }

  // Whether the arcs stay close to the line between two of its points
  var arcsFit = function(pose, arcs, line, from, to, length, tolerance){
    var total = 0, parts = [], i, j;
    for(i = 0; i < arcs.length; i++){
      var end = follow(pose, arcs[i], 1);
      if(Math.abs(arcs[i].angle) > MAX_ARC) return false;
      total += arcLength(arcs[i]);
      parts.push([pose, arcs[i], end]);
      pose = end;
    }
    if(total > length * 1.1 + 0.5) return false;
    for(i = from + 1; i < to; i++){
      var best = Infinity;
      for(j = 0; j < parts.length; j++) best = Math.min(best, distToArc(line[i], parts[j][0], parts[j][1], parts[j][2]));
      if(best > tolerance) return false;
    }
    // There could be bulges between the points
    for(i = 0; i < parts.length; i++){
      for(var f = 0.25; f < 1; f += 0.25){
        var p = follow(parts[i][0], parts[i][1], f).pos, nearest = Infinity;
        for(j = from + 1; j <= to; j++) nearest = Math.min(nearest, distToSegment(p, line[j - 1], line[j]));
        if(nearest > tolerance) return false;
      }
    }
    return true;
  }

  // Find the longest bit of a line, starting from point number from, that can be drawn with one or two arcs.
  // Returns {arcs, to, length} or null. to is the number of the point that it gets to
  var fitArcs = function(pose, line, from, corner, tolerance){
    var single = null, double = null, length = dist(pose.pos, line[from]), misses = 0;
    for(var i = from + 1; i <= corner && misses < 4; i++){
      length += dist(line[i - 1], line[i]);
      if(dist(pose.pos, line[i]) < MIN_ARC && i < corner) continue;
      var arc = arcTo(pose, line[i]), found = false;
      // It doesn't matter which way it's facing when it gets to a corner
      if(arc && (i === corner || Math.abs(normalise(pose.angle + arc.angle - line[i][2])) < 3) &&
          arcsFit(pose, [arc], line, from, i, length, tolerance)){
        single = {arcs: [arc], to: i, length: length};
        found = true;
      }else{
        var arcs = twoArcs(pose, line[i], line[i][2]);
        if(arcs && arcsFit(pose, arcs, line, from, i, length, tolerance)){
          double = {arcs: arcs, to: i, length: length};
          found = true;
        }
      }
      misses = found ? 0 : misses + 1;
    }
    return double && (!single || double.length > 2 * single.length) ? double : single;
  }

  /*
    Work out the commands to draw the lines. The distances and angles are rounded, to whole numbers if
    wholeNumbers is true, so we keep track of where Mirobot really ends up and aim the next move from
    there. That way the errors don't build up over the drawing.

    If there is an arcTolerance then curves are drawn as arcs which stay that close to them, in mm. That way Mirobot
    only has to stop and turn at the corners. Arcs are ['arc', angle, radius] and their positions have some of
    the points along the way in via.

    Returns the commands as [name, arg] along with the position after each one, so that the preview
    can show what will really be drawn, an estimate of the time it takes in seconds, how much of that is
    spent moving, and the number of lines which were so small that they're only a dot.
  */
  var plan = function(lines, wholeNumbers, arcTolerance){
    var rounding = wholeNumbers ? WHOLE : FINE;
    var round = function(n){ return Math.round(n * rounding.steps) / rounding.steps; }
    var pos = [0, 0], angle = 0, penDown = false, time = 0, moving = 0;
    var commands = [], positions = [], dots = 0;
    var wound = 0; // How far it has turned altogether. Clockwise is positive

    var send = function(cmd, arg, arg2){
      commands.push([cmd, arg, arg2].filter(function(a){ return a !== undefined; }));
      positions.push({x: pos[0], y: pos[1], penDown: penDown});
      time += SECS_PER_CMD;
    }
    var setPen = function(down){
      penDown = down;
      time += SECS_PER_PEN_MOVE;
      send(down ? 'pendown' : 'penup');
    }
    var turnTo = function(target){
      return normalise(Math.atan2(target[0] - pos[0], pos[1] - target[1]) * 180 / Math.PI - angle);
    }
    var step = function(target){
      var distance = round(dist(pos, target));
      if(distance === 0) return;
      var turn = round(turnTo(target));
      if(turn !== 0){
        wound += turn;
        angle = normalise(angle + turn);
        moving += Math.abs(turn) * SECS_PER_DEGREE + SECS_PER_START;
        send(turn > 0 ? 'right' : 'left', Math.abs(turn));
      }
      var rads = angle * Math.PI / 180;
      pos = [pos[0] + Math.sin(rads) * distance, pos[1] - Math.cos(rads) * distance];
      moving += distance * SECS_PER_MM + SECS_PER_START;
      send('forward', distance);
    }
    var moveTo = function(target){
      var from = pos, distance = dist(from, target), turn = turnTo(target);
      var drift = distance * Math.sin(Math.abs(turn - round(turn)) * Math.PI / 180);
      // Correct the direction along the way if a single move would end up too far off
      var pieces = drift > MAX_DRIFT ? Math.ceil(distance / SPLIT_LENGTH) : 1;
      for(var i = 1; i <= pieces; i++){
        step([
          from[0] + (target[0] - from[0]) * i / pieces,
          from[1] + (target[1] - from[1]) * i / pieces
        ]);
      }
    }

    var turnBy = function(turn){
      turn = round(normalise(turn));
      if(turn === 0) return;
      wound += turn;
      angle = normalise(angle + turn);
      moving += Math.abs(turn) * SECS_PER_DEGREE + SECS_PER_START;
      send(turn > 0 ? 'right' : 'left', Math.abs(turn));
    }
    var drawArc = function(arc){
      if(arc.length === 0) return;
      var from = {pos: pos, angle: angle}, to = follow(from, arc, 1);
      pos = to.pos;
      angle = to.angle;
      wound += arc.angle;
      if(arc.length !== undefined){
        moving += arc.length * SECS_PER_MM + SECS_PER_START;
        return send('forward', arc.length);
      }
      // The outside wheel has the furthest to go
      moving += (Math.abs(arc.radius) + WHEEL_OFFSET) * Math.abs(arc.angle) * Math.PI / 180 * SECS_PER_MM + SECS_PER_START;
      send('arc', Math.abs(arc.angle), arc.radius);
      var via = last(positions).via = [], count = Math.ceil(Math.abs(arc.angle) / 5);
      for(var i = 1; i < count; i++) via.push(follow(from, arc, i / count).pos);
    }
    var drawCurves = function(line){
      var i = 0, end = line.length - 1;
      while(i < end){
        var corner = i + 1;
        while(corner < end && Math.abs(normalise(line[corner][3] - line[corner][2])) < 3) corner++;
        // This is mostly for straight lines
        var best = null, turn = normalise(line[i][3] - angle);
        if(corner > i + 1 || Math.abs(normalise(line[corner][2] - line[i][3])) > 1){
          var here = Math.abs(turn) < 10 ? fitArcs({pos: pos, angle: angle}, line, i, corner, arcTolerance) : null;
          best = here;
          // Is it worth stopping to turn?
          if(Math.abs(turn) >= 0.01 && !(here && here.to === corner)){
            var turned = fitArcs({pos: pos, angle: normalise(angle + round(turn))}, line, i, corner, arcTolerance);
            if(turned && (!here || turned.length > 2 * here.length)){
              best = turned;
              turnBy(turn);
            }
          }
        }
        if(best){
          best.arcs.forEach(drawArc);
          i = best.to;
        }else{
          i++;
          if(dist(pos, line[i]) >= (i === end ? rounding.minLast : rounding.minStep)) moveTo(line[i]);
        }
      }
    }

    // The direction that a line starts in, or undefined if it's too small to draw
    var startAngle = function(line){
      if(arcTolerance && line[0].length > 2) return line[0][3];
      for(var i = 1; i < line.length; i++){
        if(dist(pos, line[i]) >= (i === line.length - 1 ? rounding.minLast : rounding.minStep)) return heading(pos, line[i]);
      }
    }
    // Turns are never perfect. If shapes were all drawn clockwise then the errors would add up, so go around in
    // whichever direction undoes the turns that there have been so far
    var unwind = function(line){
      if(line.length < 4 || dist(line[0], last(line)) >= 1e-3) return line;
      var options = [line, reverse(line)].map(function(l){
        var start = startAngle(l);
        return {line: l, wound: start === undefined ? 0 : Math.abs(wound + normalise(start - angle) + turning(l))};
      });
      return options[options[1].wound < options[0].wound - 1 ? 1 : 0].line;
    }

    // We don't know where the pen was left so make sure it's up
    setPen(false);
    // The gears may be loose from Mirobot being picked up, so do a small move to tighten them
    [-1, 1].forEach(function(direction){
      pos = [0, pos[1] - direction * SETTLE_DISTANCE];
      moving += SETTLE_DISTANCE * SECS_PER_MM + SECS_PER_START;
      send(direction < 0 ? 'back' : 'forward', SETTLE_DISTANCE);
    });
    lines.forEach(function(line){
      if(dist(pos, line[0]) >= rounding.minGap){
        if(penDown) setPen(false);
        moveTo(line[0]);
      }
      line = unwind(line);
      if(!penDown){
        // Face the right way first, because turning with the pen down makes a mark
        var start = startAngle(line);
        if(start !== undefined) turnBy(start - angle);
        setPen(true);
      }
      var before = commands.length;
      if(arcTolerance && line[0].length > 2) drawCurves(line);
      else for(var i = 1; i < line.length; i++){
        if(dist(pos, line[i]) >= (i === line.length - 1 ? rounding.minLast : rounding.minStep)) moveTo(line[i]);
      }
      if(commands.length === before) dots++;
    });
    if(penDown) setPen(false);

    return {commands: commands, positions: positions, time: time + moving, moving: moving, dots: dots};
  }

  // Do the whole conversion. size is in mm and tolerance is how far lines can be from the original.
  // wholeNumbers is for older firmware, and arcs is for firmware that can draw them accurately.
  // Returns null if it would take far too long to draw. tooSmall is the number of lines which are left
  // out or are only a dot, because Mirobot can't draw anything that small.
  var convert = function(lines, size, tolerance, wholeNumbers, arcs){
    arcs = arcs && !wholeNumbers;
    var fitted = fit(lines, size);
    var leftOut = 0, length = 0;
    var drawable = fitted.filter(function(line){
      var b = bounds([line]), size = Math.max(b.width, b.height);
      if(size > 0 && size < 1) leftOut++;
      return size >= 1;
    }).map(function(line){ return simplify(line, arcs ? Math.min(0.02, tolerance / 5) : tolerance); });
    drawable.forEach(function(line){
      for(var i = 1; i < line.length; i++) length += dist(line[i - 1], line[i]);
    });
    if(length * SECS_PER_MM > MAX_HOURS * 3600) return null;
    var result = plan(order(drawable), wholeNumbers, arcs ? tolerance : 0);
    if(result.time > MAX_HOURS * 3600) return null;
    var b = bounds(fitted);
    result.tooSmall = leftOut + result.dots;
    result.width = b.width;
    result.height = b.height;
    result.lineCount = drawable.length;
    return result;
  }

  // How many commands there are of each kind
  var countCommands = function(commands){
    var counts = {total: commands.length, moves: 0, turns: 0, pen: 0};
    var kinds = {forward: 'moves', back: 'moves', arc: 'moves', left: 'turns', right: 'turns', penup: 'pen', pendown: 'pen'};
    commands.forEach(function(cmd){ counts[kinds[cmd[0]]]++; });
    return counts;
  }

  return {
    parsePath: parsePath,
    transform: transform,
    flattenAll: flattenAll,
    bounds: bounds,
    fit: fit,
    simplify: simplify,
    order: order,
    plan: plan,
    convert: convert,
    countCommands: countCommands
  };
})();

if(typeof module !== 'undefined' && module.exports) module.exports = SvgConverter;
