const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const indexSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('Refine tab visually connects Refine Stones with their use', () => {
    assert.match(
        indexSource,
        /id="forge-mode-refine"[^>]*>[\s\S]*?<i class="ra ra-crystal-ball"[^>]*><\/i>[\s\S]*?<span data-i18n="refine">Refine<\/span>[\s\S]*?<\/button>/,
    );
});

test('inventory names the Forge below the header and before the filters', () => {
    const inventory = indexSource.slice(indexSource.indexOf('id="inventory"'), indexSource.indexOf('id="sell-rarity"'));
    assert.equal(inventory.split('openForgeModal()').length, 2);
    const button = inventory.match(/<button[^>]*onclick="openForgeModal\(\)"[^>]*>[\s\S]*?<\/button>/)[0];
    assert.ok(inventory.indexOf(button) > inventory.indexOf('closeInventory()'));
    assert.match(button, /ra-anvil[\s\S]*data-i18n="the-forge"/);
    assert.match(button, /ra-crystal-ball[\s\S]*data-i18n="forge-refine-access"/);
});
