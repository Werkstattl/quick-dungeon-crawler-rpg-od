const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const main = fs.readFileSync(path.join(__dirname, '../assets/js/main.js'), 'utf8');
const helpers = main.split('// Use DOMContentLoaded')[0];

function setup() {
    const nodes = new Map();
    const get = selector => {
        if (!nodes.has(selector)) nodes.set(selector, {
            attributes: {}, value: '', options: [], icon: {},
            add(option) { this.options.push(option); },
            addEventListener(type, handler) { this[type] = handler; },
            setAttribute(key, value) { this.attributes[key] = value; },
            removeAttribute(key) { delete this.attributes[key]; },
            querySelector(key) { return key === 'i' ? this.icon : get(key); }
        });
        return nodes.get(selector);
    };
    const buttons = [get('creation-sound'), get('title-sound')];
    const storage = new Map();
    const context = vm.createContext({
        document: {
            documentElement: { lang: 'de' },
            querySelector: get,
            querySelectorAll: selector => selector === '.sound-toggle' ? buttons : []
        },
        window: { languageOptions: [{ code: 'en', label: 'English' }, { code: 'de', label: 'Deutsch' }] },
        Option: function (label, value) { return { label, value }; },
        volume: { master: .35, bgm: .7, sfx: .5 },
        localStorage: { setItem: (key, value) => storage.set(key, value) },
        setVolume() {}, sfxConfirm: { play() {} }, sfxEquip: { play() {} },
        Math: Object.assign(Object.create(Math), { random: () => 0 }),
        setLanguage: code => { context.language = code; },
        t: key => key
    });
    const run = script => vm.runInContext(script, context);
    run(helpers + '\ninitEntranceControls();');
    return { context, buttons, get, run, storage };
}

test('opening sound controls share state and restore the previous volume without activating play', () => {
    const { buttons, storage } = setup();
    let stopped = 0;
    const event = { stopPropagation: () => stopped++ };
    for (const [index, master] of [[0, 0], [1, .35]]) {
        buttons[index].click(event);
        const saved = JSON.parse(storage.get('volumeData'));
        assert.deepEqual([saved.master, saved.bgm, saved.sfx], [master, .7, .5]);
        for (const button of buttons) assert.equal(button.attributes['aria-pressed'], String(master > 0));
    }
    assert.equal(stopped, 2);
});

test('the name dice always change the name and clear the translated validation message', () => {
    const { run, get } = setup();
    const input = get('#name-input');
    run("setNameError('name-length')");
    assert.equal(input.attributes['aria-invalid'], 'true');
    assert.equal(get('#alert').attributes['data-i18n'], 'name-length');
    get('#roll-name').onclick();
    const first = input.value;
    assert.match(first, /^[A-Za-z]{3,15}$/);
    assert.equal(input.attributes['aria-invalid'], undefined);
    assert.equal(get('#alert').textContent, '');
    assert.equal(get('#alert').attributes['data-i18n'], undefined);
    get('#roll-name').onclick();
    assert.notEqual(input.value, first);
});

test('hero names are trimmed before validation and saving, preserving internal spaces', () => {
    const { context, get, run } = setup();
    const saved = [];
    Object.assign(context, {
        player: null, EQUIPMENT_SLOT_VERSION: 1,
        calculateStats() {}, runLoad() {},
        saveData() { saved.push(context.player.name); }
    });
    get('#character-creation').style = {};
    run(main.slice(main.indexOf('// Submit Name'), main.indexOf('// Warn about hardcore mode')));
    const submit = name => {
        get('#name-input').value = name;
        get('#name-submit').submit({ preventDefault() {} });
    };
    submit('   ');
    assert.equal(get('#alert').attributes['data-i18n'], 'name-length');
    assert.equal(context.player, null);
    submit('  Red Fox  ');
    submit(' Jo ');
    assert.equal(context.player.name, 'Red Fox');
    assert.deepEqual(saved, ['Red Fox']);
});

test('the opening language picker uses the active language and existing locale options', () => {
    const { get, context } = setup();
    const picker = get('#creation-language');
    assert.equal(picker.value, 'de');
    assert.deepEqual(picker.options.map(option => option.value), ['en', 'de']);
    picker.value = 'en';
    picker.onchange();
    assert.equal(context.language, 'en');
});

test('the Hardcore warning accounts for equipped items even with empty bags', () => {
    const { run } = setup();
    const hasItems = run('hasHardcoreItems');
    assert.equal(hasItems({ gold: 0, equipped: [], inventory: { equipment: [], consumables: [] } }), false);
    for (const hero of [{ equipped: [{}] }, { companionCharm: {} }, { gold: 1 },
        { inventory: { consumables: [{}] } }, { inventory: { equipment: [{}] } }]) {
        assert.equal(hasItems(hero), true);
    }
});
