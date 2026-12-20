const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const css = fs.readFileSync(require.resolve('../assets/css/style.css'), 'utf8');

// The dungeon log scrolls to the bottom on render. Keep both offers
// together above Ignore even when the scaled HUD needs more than one line.
test('short screens reserve log space and keep altar trades on one row', () => {
    assert.ok(/#dungeon-main > \.logBox\s*\{[^}]*flex: 1 0 13rem/.test(css));
    assert.ok(/#dungeon-stat-row \.box\s*\{[^}]*overflow-y: auto/.test(css));
    assert.ok(/\.blood-altar button\s*\{[^}]*font-size: min\(1em,/.test(css));
    assert.ok(/#dungeon-main #dungeonAction\s*\{[^}]*overflow-wrap: anywhere/.test(css));
});

test('route and rarity dropdowns can use the full settings width', () => {
    assert.ok(/#auto-tab > label select\s*\{[^}]*flex-basis: 100%/.test(css));
    assert.ok(/#auto-tab > label\s*\{[^}]*flex-wrap: wrap/.test(css));
});

test('comparison cards fit the space left by the modal scrollbar', () => {
    assert.ok(/\.equipment-compare-grid\s*\{[^}]*minmax\(min\(15rem, 100%\), 1fr\)/.test(css));
    assert.ok(/\.equipment-stat-row\s*\{[^}]*flex-wrap: wrap/.test(css));
});
