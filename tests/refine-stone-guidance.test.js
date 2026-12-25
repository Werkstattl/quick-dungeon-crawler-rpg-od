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

test('inventory puts the labeled Forge beside Menu and leaves the token hint in Refine', () => {
    const inventory = indexSource.slice(indexSource.indexOf('id="inventory"'), indexSource.indexOf('id="equipmentInfo"'));
    const footer = inventory.match(/<div class="inventory-actions">([\s\S]*?)<\/div>/)?.[1];
    assert.ok(footer, 'missing inventory action row');
    assert.ok(inventory.indexOf(footer) > inventory.indexOf('id="inventory-equipment-panel"'));
    assert.equal(inventory.split('openForgeModal()').length, 2);
    assert.match(footer, /onclick="openForgeModal\(\)"[\s\S]*ra-anvil[\s\S]*data-i18n="the-forge"[\s\S]*id="menu-btn"/);
    assert.doesNotMatch(inventory, /forge-refine-access|inventory-refine-hint/);
    assert.match(indexSource, /id="forge-refine-access" data-i18n="forge-refine-access"/);
});
