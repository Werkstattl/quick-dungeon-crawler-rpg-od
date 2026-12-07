const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const css = fs.readFileSync(path.join(__dirname, '../assets/css/style.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');

function declarationsFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const standaloneRule = new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, 'gm');
    return [...css.matchAll(standaloneRule)].map(([, declarations]) => declarations).join('\n');
}

test('only the entries scroll inside the dungeon log card', () => {
    const card = declarationsFor('#dungeon-main > .logBox');
    const entries = declarationsFor('#dungeonLog');

    assert.match(card, /(?:^|;)\s*overflow:\s*hidden\s*;/, 'the dungeon card must not expose a scrollbar');
    assert.match(entries, /(?:^|;)\s*overflow:\s*auto\s*;/, 'the log history must remain scrollable');
    assert.match(entries, /(?:^|;)\s*min-height:\s*0\s*;/, 'the entries must fit below the header in the flex column');
});
