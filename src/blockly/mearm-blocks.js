'use strict';

var tokenise = function(str){
  var re = /(\[\[[^\]]+\]\])/g;
  var m;
  var prevIndex = 0;
  var output = [];
  
  while ((m = re.exec(str)) !== null) {
    if (m.index === re.lastIndex) {
        re.lastIndex++;
    }
    output.push(str.substr(prevIndex, m.index - prevIndex).trim());
    output.push(m[0]);
    prevIndex = m.index + m[0].length;
    
  }
  if(prevIndex < str.length){
    output.push(str.substr(prevIndex, str.length - prevIndex).trim());
  }
  return output
}

// The programs are run by MearmRunner, which needs to know which block each command came from
Blockly.JavaScript.addReservedWords('self');

['Base', 'Right', 'Left', 'Grip'].map(function(servo){
  Blockly.Blocks['mearm_move' + servo + 'To'] = {
    init: function() {
      var str = l(':move' + servo + 'To-cmd');
      var tokens = tokenise(str);
      for(var i = 0; i< tokens.length; i++){
        if(tokens[i] === '[[angle]]'){
          this.appendValueInput("ANGLE").setCheck("Number");
        }else{
          this.appendDummyInput().appendField(tokens[i]);
        }
      }
      this.setInputsInline(true);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle('robot_blocks');
      this.setTooltip('');
    }
  };

  Blockly.JavaScript.forBlock['mearm_move' + servo + 'To'] = function(block) {
    // Generate JavaScript for moving
    var angle = Blockly.JavaScript.valueToCode(block, 'ANGLE', Blockly.JavaScript.ORDER_NONE) || '0';
    return 'self.move' + servo + 'To(' + angle + ', ' + JSON.stringify(block.id) + ');\n';
  };
});


['open', 'close'].map(function(dir){
  Blockly.Blocks['mearm_' + dir + 'Grip'] = {
    init: function() {
      this.appendDummyInput().appendField(l(':' + dir + 'Grip-cmd'));
      this.setInputsInline(true);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle('robot_blocks');
      this.setTooltip('');
    }
  };

  Blockly.JavaScript.forBlock['mearm_' + dir + 'Grip'] = function(block) {
    // Generate JavaScript for opening or closing the grip.
    return 'self.' + dir + 'Grip(' + JSON.stringify(block.id) + ');\n';
  };
});
