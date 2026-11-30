const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const markup = readFileSync(path.join(root, 'assets/js/main.js'), 'utf8');

test('both character choices have associated, translatable visible labels', () => {
    for (const [id, key] of [['select-class', 'class'], ['select-skill', 'allocation-passive-skill']]) {
        assert.ok(markup.includes(`<label for="${id}" data-i18n="${key}">`), `Missing label for ${id}`);
        assert.ok(markup.includes(`<select id="${id}"`));
    }
});

test('every stat button names its action and stat in each game language', () => {
    const dir = path.join(root, 'assets/locales');
    for (const file of readdirSync(dir).filter(f => f.endsWith('.json'))) {
        const locale = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
        const names = new Set();
        for (const [id, stat] of Object.entries({hp: 'health', atk: 'attack', def: 'defense', atkSpd: 'attack-speed'})) {
            for (const [suffix, action] of [['Min', 'decrease'], ['Add', 'increase']]) {
                const key = `allocation-${action}-${stat}`;
                const button = markup.match(new RegExp(`<button\\b[^>]*\\bid="${id}${suffix}"[^>]*>`));
                assert.ok(button?.[0].includes(`data-i18n-attr="aria-label:${key}"`), `Missing ${id}${suffix} label`);
                assert.match(locale[key] || '', /\p{L}/u, `${file}: ${key}`);
                names.add(locale[key]);
            }
        }
        assert.equal(names.size, 8, `${file}: ambiguous stat labels`);
        assert.ok(locale['allocation-passive-skill']?.trim(), file);
    }
});
