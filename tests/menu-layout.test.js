const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '../assets/css/style.css'), 'utf8');

test('the menu scrolls instead of shrinking buttons below their wrapped labels', () => {
    const panel = css.match(/#menuModal \.content\s*\{([^}]*)\}/)[1];
    const buttons = css.match(/#menuModal \.content > button\s*\{([^}]*)\}/)[1];
    assert.match(panel, /overflow-y:\s*auto;/);
    assert.match(buttons, /flex-shrink:\s*0;/);
});
