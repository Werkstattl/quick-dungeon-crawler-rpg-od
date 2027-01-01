const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const combatSource = fs.readFileSync(path.join(root, 'assets/js/combat.js'), 'utf8');
const styleSource = fs.readFileSync(path.join(root, 'assets/css/style.css'), 'utf8');

const createButton = () => {
    const classes = new Set();
    return {
        attributes: {},
        disabled: false,
        textContent: '',
        title: '',
        classList: {
            toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
            contains: (name) => classes.has(name),
        },
        addEventListener(name, callback) {
            this[name] = callback;
        },
        setAttribute(name, value) {
            this.attributes[name] = value;
        },
        removeAttribute(name) {
            delete this.attributes[name];
        },
    };
};

test('a turn-based special still queues and runs before Auto Attack', () => {
    const attackButton = createButton();
    const specialButton = createButton();
    const scheduledDelays = [];
    let specialSoundCount = 0;
    const context = vm.createContext({
        autoAttack: true,
        autoMode: false,
        document: {
            addEventListener() {},
            getElementById: () => null,
            querySelector: (selector) => {
                if (selector === '#combatPanel') return {};
                if (selector === '#player-attack-btn') return attackButton;
                if (selector === '#special-ability-btn') return specialButton;
                return null;
            },
        },
        performance: { now: () => 0 },
        player: {
            inCombat: true,
            name: 'Paladin',
            selectedClass: 'Paladin',
            stats: { hp: 10, hpMax: 100, atkSpd: 1 },
        },
        enemy: { stats: { hp: 100 } },
        playerLoadStats() {}, nFormatter: String,
        sfxBuff: { play: () => specialSoundCount++ },
        t: (key) => ({
            attack: 'Attack',
            cooling: 'Cooling',
            'special-ability-paladin': 'Divine Blessing',
            'special-ability-queued': 'Queued',
            'special-ability-heal': 'Healed',
        }[key] || key),
        setTimeout: (_callback, delay) => {
            scheduledDelays.push(delay);
            return scheduledDelays.length;
        },
        clearTimeout() {},
        setInterval: () => 1,
        clearInterval() {},
        window: {},
    });

    vm.runInContext(combatSource, context);
    vm.runInContext('useSpecialAbility()', context);

    assert.equal(vm.runInContext('specialAbilityQueued', context), true);
    assert.equal(specialButton.disabled, false);
    assert.equal(specialButton.classList.contains('is-queued'), true);
    assert.equal(specialButton.textContent, 'Divine Blessing (Queued)');
    assert.equal(specialButton.attributes['aria-label'], 'Divine Blessing: Queued');

    vm.runInContext('setPlayerAttackReady(true)', context);

    assert.equal(vm.runInContext('specialAbilityQueued', context), false);
    assert.equal(vm.runInContext('specialAbilityCooldown', context), true);
    assert.equal(context.player.stats.hp, 90);
    assert.equal(vm.runInContext('playerAttackReady', context), false);
    assert.equal(specialSoundCount, 1);
    assert.equal(specialButton.disabled, true);
    assert.equal(specialButton.classList.contains('is-cooldown'), true);
    assert.equal(scheduledDelays.includes(200), false);
});

test('special ability control provides stable touch and keyboard affordances', () => {
    assert.match(combatSource, /id="special-ability-btn" type="button"/);
    assert.match(styleSource, /#special-ability-btn\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-height:\s*3\.25rem;/);
    assert.match(styleSource, /#special-ability-btn\.is-ready/);
    assert.match(styleSource, /#special-ability-btn\.is-queued/);
    assert.match(styleSource, /#special-ability-btn\.is-cooldown/);
    assert.match(styleSource, /#special-ability-btn:focus-visible/);
});

test('queued special ability state is translated in every locale', () => {
    const localeDirectory = path.join(root, 'assets/locales');
    const localeFiles = fs.readdirSync(localeDirectory).filter((file) => file.endsWith('.json'));

    for (const localeFile of localeFiles) {
        const locale = JSON.parse(fs.readFileSync(path.join(localeDirectory, localeFile), 'utf8'));
        assert.equal(typeof locale['special-ability-queued'], 'string', localeFile);
        assert.notEqual(locale['special-ability-queued'].trim(), '', localeFile);
    }
});

const renderAttack = () => {
    const button = createButton();
    const special = createButton();
    const controls = {
        '#combatPanel': {},
        '#player-attack-btn': button,
        '#special-ability-btn': special,
    };
    const context = vm.createContext({
        document: {
            addEventListener() {},
            querySelector: selector => controls[selector] || null,
        },
        player: { inCombat: true, stats: {} },
        enemy: { type: 'Normal', stats: {}, image: {} },
        dungeon: {},
        getBaseEnemyName: () => 'Enemy',
        nFormatter: String,
        t: key => key,
        window: {},
    });
    const run = script => vm.runInContext(script, context);
    run(combatSource);
    run('showCombatInfo(); setPlayerAttackReady(true)');
    return { button, run };
};

test('attack stays focusable during cooldown without allowing an early hit', () => {
    const { button, run } = renderAttack();
    run('setPlayerAttackReady(false)');
    assert.equal(button.disabled, false, 'native disabled drops keyboard focus');
    assert.equal(button.attributes['aria-disabled'], 'true');
    assert.equal(button.textContent, 'cooling');
    button.click(); // Must return before playing sound or touching the enemy.
    assert.equal(run('playerAttackReady'), false);
    run('setPlayerAttackReady(true)');
    assert.equal(button.disabled, false);
    assert.equal(button.attributes['aria-disabled'], undefined);
    assert.equal(button.textContent, 'attack');
    run('player.inCombat = false; updateAttackButtonState()');
    assert.equal(button.disabled, true);
});

test('attack only accepts fresh activation keys pressed while ready', () => {
    const { button, run } = renderAttack();
    const prevented = (key, repeat = false) => {
        let blocked = false;
        button.keydown({ key, repeat, preventDefault() { blocked = true; } });
        return blocked;
    };
    for (const key of ['Enter', ' ']) {
        assert.equal(prevented(key), false);
        assert.equal(prevented(key, true), true);
    }
    run('setPlayerAttackReady(false)');
    assert.equal(prevented(' '), true, 'Space can trigger a click on keyup after cooldown');
    assert.equal(prevented('Enter'), true);
    assert.equal(prevented('Tab'), false);
});
