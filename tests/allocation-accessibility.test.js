const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const markup = readFileSync(path.join(root, 'assets/js/main.js'), 'utf8');

test('both character choices have associated, translatable visible labels', () => {
    for (const [id, key] of [['select-class', 'class'], ['select-skill', 'allocation-passive-skill']]) {
        assert.ok(markup.includes(`<label for="${id}" data-i18n="${key}">`), `Missing label for ${id}`);
        assert.ok(markup.includes(`<select id="${id}"`));
    }
});

test('switching to Rogue keeps the selected passive, including on the next run', () => {
    const nodes = new Map();
    const element = key => {
        if (!nodes.has(key)) nodes.set(key, {
            style: {}, dataset: {}, addEventListener() {},
            setAttribute(attr, value) { this[attr] = value; },
            removeAttribute(attr) { delete this[attr]; },
        });
        return nodes.get(key);
    };
    const player = { selectedClass: 'Rogue', selectedPassive: 'Eagle Eye', stats: {} };
    const context = vm.createContext({
        player, dungeon: { settings: {} }, defaultModalElement: element('#defaultModal'),
        document: { querySelector: element, getElementById: id => element('#' + id), addEventListener() {} },
        t: key => key, applyTranslations() {}, clampCurseLevel: () => 1, getCurseUnlockHint: () => ({}),
        MIN_CURSE_LEVEL: 1, MAX_CURSE_LEVEL: 15, getCurseLevelRange: () => [1],
        getCurseLevelFromEnemyScaling: () => 1, getEnemyScalingFromCurseLevel: () => 1,
        PASSIVE_LIMIT_BREAKER: 'Limit Breaker', PASSIVE_EAGLE_EYE: 'Eagle Eye',
        PASSIVE_COMPANION_INSIGHT: "Companion's Insight", PASSIVE_OPEN_WOUNDS: 'Open Wounds',
        enterDungeon() {}, objectValidation() {}, playerLoadStats() {}, saveData() {},
    });
    vm.runInContext(readFileSync(path.join(root, 'assets/js/combat.js'), 'utf8'), context);
    const start = markup.indexOf('const allocationPopup =');
    vm.runInContext(markup.slice(start, markup.indexOf('const objectValidation =', start)) + '\nallocationPopup()', context);
    const role = element('#select-class');
    const skill = element('#select-skill');
    const cap = () => JSON.parse(element('#class-desc')['data-i18n-params'] || '{}').max;
    assert.equal(skill.value, 'Eagle Eye');
    assert.equal(cap(), 5);
    skill.value = 'Open Wounds';
    skill.onchange();
    assert.equal(cap(), 13);
    for (const passive of ['Open Wounds', 'Remnant Razor']) {
        role.value = 'Knight';
        role.onchange();
        assert.equal(cap(), undefined);
        skill.value = passive;
        skill.onchange();
        role.value = 'Rogue';
        role.onchange();
        assert.equal(skill.value, passive);
        assert.equal(cap(), passive === 'Open Wounds' ? 13 : 5);
    }
    element('#allocate-confirm').onclick();
    assert.equal(player.selectedClass, 'Rogue');
    assert.equal(player.selectedPassive, 'Remnant Razor');
    assert.deepEqual([...player.skills], ['Remnant Razor']);
});

test('allocation labels and the Rogue stack limit are translated in each game language', () => {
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
        assert.match(locale['rogue-class-description'], /\{max\}/, file);
    }
});
