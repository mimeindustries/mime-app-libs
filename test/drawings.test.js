// The example drawings and the names of saved ones. Run with: npm test
var test = require('node:test');
var assert = require('node:assert');
var store = require('../src/svg-draw/drawings.js').SvgStore;

test('names are changed to ones that Mirobot can use', function(){
  var names = {
    'House': 'House', '  spaces ': 'spaces', 'a/b\\c\nd': 'a b c d', '/': '', 'version 1.2': 'version 1.2',
    '123456789012345678901234567890': '123456789012345678901234567',
    '\u6771\u4eac\u6771\u4eac\u6771\u4eac\u6771\u4eac\u6771\u4eac': '\u6771\u4eac\u6771\u4eac\u6771\u4eac\u6771\u4eac\u6771',
    '\ud83d\ude00 smile': 'smile'
  };
  for(var name in names) assert.strictEqual(store.cleanName(name), names[name]);
});
