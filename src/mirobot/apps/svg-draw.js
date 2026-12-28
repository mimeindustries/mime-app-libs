// Mirobot start-up code for the Draw app (/a/svg-draw.js), which draws SVG files.
// The app itself is src/svg-draw/SvgDraw.js. index.html calls init() once this file has loaded.
var init = function(){
  loadFile('/a/svg-draw.css', 'css', function(res){
    new SvgDraw(qs('#app'), window.mirobot);
  });
};
