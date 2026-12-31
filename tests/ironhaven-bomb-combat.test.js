const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/combat.js'), 'utf8');

const setup = ({ state = 1, hpMax = 101, hp = hpMax, condition = 'normal', affixes = [], ready = false } = {}) => {
    const nodes = new Map();
    const makeNode = (id) => {
        const classes = new Set();
        return {
            style: {}, children: [],
            classList: { toggle() {}, add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name) },
            setAttribute() {}, removeAttribute() {},
            addEventListener(event, callback) { this[event] = callback; },
            appendChild(child) { this.children.push(child); child.parent = this; },
            get lastElementChild() { return this.children.at(-1) || null; },
            removeChild(child) {
                assert.ok(this.children.includes(child), 'the node must belong to this parent');
                child.remove();
            },
            remove() {
                if (id) nodes.delete(id);
                if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
                this.parent = null;
            },
        };
    };
    const combatPanel = {
        ...makeNode('combatPanel'),
        set innerHTML(html) {
            for (const id of nodes.keys()) {
                if (id !== 'combatPanel') nodes.delete(id);
            }
            for (const [, id] of html.matchAll(/id="([^"]+)"/g)) nodes.set(id, makeNode(id));
        },
    };
    nodes.set('combatPanel', combatPanel);
    const sound = { play() {}, pause() {}, stop() {} };
    const dealt = [], saves = [], timers = [], claims = [], bombSounds = [];
    const context = vm.createContext({
        document: {
            addEventListener() {}, getElementById: () => null,
            createElement: () => makeNode(),
            querySelector: (selector) => nodes.get(selector.slice(1)) || null,
        },
        player: { inCombat: false, selectedClass: 'Scout', kills: 0, deaths: 0, gold: 0, stats: { hp: 100, hpMax: 100 } },
        enemy: {
            id: 1, condition, affixes, type: 'Normal', image: { name: 'enemy' },
            stats: { hp, hpMax, atk: 100, atkSpd: 1 }, rewards: { gold: 5, exp: 10 },
        },
        dungeon: { specialEvents: { ironhavenBombState: state }, statistics: { kills: 0 }, status: {}, progress: {} },
        autoMode: true, autoSpecialAbility: true, autoAttack: false,
        activeCompanion: null, bgmDungeon: sound, sfxEncounter: sound, sfxCombatEnd: sound, sfxUnpause: sound,
        sfxAttack: sound, sfxBuff: sound,
        sfxIronhavenBomb: { play: () => bombSounds.push('play') },
        getBaseEnemyName: () => 'Enemy', getDisplayEnemyName: () => 'Enemy',
        normalizeAffixList: (list) => list, enemyHasAffix: (list, id) => list.includes(id),
        getAffixName: String, getAffixDescription: String,
        AFFIX_VOLATILE_PLAYER_HP_PCT: 0.1,
        t: (key, params) => key === 'ironhaven-bomb-hit' ? `${key}:${params.damage}` : key,
        nFormatter: String, applyForgeMembershipGoldBonus: (gold) => gold,
        playerLoadStats() {}, enemyLoadStats() {}, playerExpGain() {},
        autoClaim: () => claims.push(true),
        recordRunDamageDealt: (damage) => dealt.push(damage),
        saveData() {
            saves.push({
                state: context.dungeon.specialEvents.ironhavenBombState,
                hp: context.enemy.stats.hp,
                phase: context.enemy.phase.index,
                inCombat: context.player.inCombat,
            });
        },
        setTimeout: (callback, delay) => timers.push({ callback, delay }), clearTimeout() {},
        setInterval: () => 1, clearInterval() {},
    });
    context.window = { setTimeout: context.setTimeout };
    const run = (code) => vm.runInContext(code, context);
    run(fs.readFileSync(path.join(__dirname, '../assets/js/progression.js'), 'utf8'));
    run(source);
    run('showCombatInfo(); startCombat(bgmDungeon)');
    const readyAttack = () => timers.find(({ delay }) => delay === 200).callback();
    if (ready) readyAttack();
    return { run, ...context, dealt, saves, timers, claims, bombSounds, readyAttack, bombButton: () => nodes.get('ironhaven-bomb-btn') };
};

test('a queued bomb shows the actual damage and shakes the enemy only on impact', () => {
    const fight = setup({ hp: 10 });
    const sprite = fight.document.querySelector('#enemy-sprite');
    const numbers = fight.document.querySelector('#dmg-container');
    const shaking = () => sprite.classList.contains('animation-shake');
    fight.bombButton().click();
    assert.equal(shaking(), false);
    assert.deepEqual(numbers.children, []);
    fight.readyAttack();
    assert.equal(shaking(), true);
    assert.equal(numbers.children.length, 1);
    assert.equal(numbers.children[0].textContent, '10');
    assert.equal(numbers.children[0].classList.contains('dmg-numbers'), true);
    fight.timers.filter(({ delay }) => delay === 200).at(-1).callback();
    fight.timers.find(({ delay }) => delay === 370).callback();
    assert.equal(shaking(), false);
    assert.deepEqual(numbers.children, []);
});

test('a lethal bomb does not leave a preceding companion damage number behind', () => {
    const fight = setup({ hpMax: 100, hp: 50, ready: true });
    const numbers = fight.document.querySelector('#dmg-container');
    fight.run("Math.random = () => 0.5; activeCompanion = { name: 'Wolf', atk: 10, atkSpd: 1, critRate: 0 }; enemy.stats.def = 0;");
    fight.run('companionAttack()');
    fight.bombButton().click();
    assert.deepEqual(fight.dealt, [10, 40]);
    assert.equal(fight.saves.length, 1, 'a lethal bomb shares the victory checkpoint');
    assert.equal(fight.enemy.stats.hp, 0);
    assert.equal(fight.player.inCombat, false);
    assert.equal(numbers.children.length, 2);

    const [wolfNumber, bombNumber] = numbers.children;
    const [expireWolf, expireBomb] = fight.timers.filter(({ delay }) => delay === 370);
    expireWolf.callback();
    assert.deepEqual(numbers.children, [bombNumber]);
    assert.equal(wolfNumber.parent, null);
    expireBomb.callback();
    assert.deepEqual(numbers.children, []);
});

test('a bomb queues for the next attack and consumes the shared attack turn', () => {
    const fight = setup();
    const button = fight.bombButton();
    button.click();
    button.click();
    assert.equal(button.title, 'special-ability-queued');
    assert.equal(fight.enemy.stats.hp, 101);
    assert.deepEqual(fight.bombSounds, []);
    fight.readyAttack();
    assert.equal(fight.enemy.stats.hp, 61);
    assert.equal(fight.run('playerAttackReady'), false);
    assert.equal(fight.run('scoutDodgeReady'), false);
    assert.deepEqual(fight.bombSounds, ['play']);
    fight.timers.find(({ delay }) => delay === fight.run('getPlayerAttackCooldown()')).callback();
    assert.equal(fight.run('playerAttackReady'), true);
});

test('the last manual choice gets the turn when both abilities are queued', () => {
    for (const bombLast of [true, false]) {
        const fight = setup();
        fight.player.selectedClass = 'Paladin';
        fight.player.stats.hp = 10;
        const bomb = () => fight.bombButton().click();
        const special = () => fight.run('useSpecialAbility()');
        (bombLast ? [special, bomb] : [bomb, special]).forEach(click => click());
        fight.readyAttack();
        assert.equal(fight.player.stats.hp, bombLast ? 10 : 90);
        assert.equal(fight.dungeon.specialEvents.ironhavenBombState, bombLast ? 2 : 1);
        assert.equal(fight.run('playerAttackReady'), false);
    }
});

test('Tumble leaves a queued bomb in place in either input order', () => {
    for (const bombLast of [true, false]) {
        const fight = setup();
        const bomb = () => fight.bombButton().click();
        const tumble = () => fight.document.querySelector('#special-ability-btn').click();
        (bombLast ? [tumble, bomb] : [bomb, tumble]).forEach(click => click());
        assert.equal(fight.run('scoutDodgeReady'), true);
        assert.equal(fight.bombButton().title, 'special-ability-queued');
        assert.equal(fight.dungeon.specialEvents.ironhavenBombState, 1);
        fight.readyAttack();
        assert.equal(fight.run('scoutDodgeReady'), true);
        assert.equal(fight.run('playerAttackReady'), false);
        assert.deepEqual(fight.dealt, [40]);
        assert.equal(fight.dungeon.specialEvents.ironhavenBombState, 2);
    }
});

test('Tumble cannot be armed while paused or after combat ends', () => {
    const fight = setup();
    const special = fight.document.querySelector('#special-ability-btn');
    fight.run('pauseCombatTimers()');
    special.click();
    assert.equal(fight.run('scoutDodgeReady'), false);
    fight.run('resumeCombatTimers()');
    special.click();
    assert.equal(fight.run('scoutDodgeReady'), true);
    fight.run('endCombat()');
    special.click();
    assert.equal(fight.run('scoutDodgeReady'), false);
    assert.equal(fight.run('specialAbilityCooldown'), false);
});

test('only a successful bomb use plays the explosion cue, once', () => {
    const fight = setup();
    const button = fight.bombButton();
    fight.run('pauseCombatTimers()');
    button.click();
    assert.deepEqual(fight.bombSounds, []);
    const active = setup({ ready: true });
    const available = active.bombButton();
    available.click();
    available.click();
    assert.deepEqual(active.bombSounds, ['play']);
});

test('only an available bomb renders; combat start and Auto Mode do not spend it', () => {
    for (const state of [0, 2, null, '1']) assert.equal(setup({ state }).bombButton(), undefined);
    const fight = setup();
    assert.ok(fight.bombButton(), 'fresh combat should render the available bomb');
    fight.readyAttack();
    assert.ok(fight.run('scoutDodgeReady'));
    assert.ok(fight.run('playerAttackReady'));
    assert.equal(fight.dungeon.specialEvents.ironhavenBombState, 1);
    assert.equal(fight.enemy.stats.hp, 101);
    assert.deepEqual(fight.saves, []);
});

test('manual bomb spends once, rounds down max-HP damage, and persists the resulting combat', () => {
    const fight = setup({ hp: 80, ready: true });
    const button = fight.bombButton();
    assert.ok(button);
    button.click();
    assert.equal(fight.enemy.stats.hp, 40);
    assert.deepEqual(fight.dealt, [40]);
    assert.equal(fight.run('combatBacklog.at(-1)'), 'ironhaven-bomb-hit:40');
    assert.deepEqual(fight.saves, [{ state: 2, hp: 40, phase: 0, inCombat: true }]);
    assert.equal(fight.bombButton(), undefined);
    button.click(); // Even dispatch through a retained reference cannot spend again.
    assert.deepEqual(fight.dealt, [40]);
    assert.equal(fight.saves.length, 1);
    fight.run('showCombatInfo()');
    assert.equal(fight.bombButton(), undefined);
});

test('a nonlethal bomb triggers Guardian and Monarch phases before saving', () => {
    for (const [condition, phase] of [['guardian', 1], ['sboss', 2]]) {
        const fight = setup({ condition, hpMax: 100, hp: 65, ready: true });
        fight.bombButton().click();
        assert.deepEqual(fight.saves, [{ state: 2, hp: 25, phase, inCombat: true }]);
        assert.match(fight.run('combatBacklog.at(-1)'), /enemy-boss-enrage/);
    }
});

test('a lethal Guardian bomb awards normal victory without triggering a phase', () => {
    const fight = setup({ condition: 'guardian', hp: 10, ready: true });
    fight.run('let advances = 0; const incrementRoom = () => advances++; const addDungeonLog = () => {};');
    fight.bombButton().click();
    assert.equal(fight.run('advances'), 1);
    assert.deepEqual(fight.dealt, [10], 'only actual HP lost counts as damage');
    assert.equal(fight.player.kills, 1);
    assert.equal(fight.player.gold, 5);
    assert.equal(fight.dungeon.statistics.bossesDefeated, 1);
    assert.deepEqual(fight.claims, [true]);
    assert.deepEqual(fight.saves, [{ state: 2, hp: 0, phase: 0, inCombat: false }]);
});

test('minimum one damage can kill a one-HP enemy, preserving Volatile death ordering', () => {
    const fight = setup({ hpMax: 1, affixes: ['volatile'], ready: true });
    fight.player.stats.hp = 5;
    fight.bombButton().click();
    assert.deepEqual(fight.dealt, [1]);
    assert.equal(fight.player.deaths, 1);
    assert.equal(fight.player.kills, 0);
    assert.deepEqual(fight.claims, []);
    assert.deepEqual(fight.saves, [{ state: 2, hp: 0, phase: 0, inCombat: false }]);
});

test('paused and ended combat cannot spend a bomb', () => {
    const fight = setup();
    const button = fight.bombButton();
    fight.run('pauseCombatTimers()');
    button.click();
    fight.run('endCombat()');
    assert.equal(fight.bombButton(), undefined);
    button.click();
    assert.equal(fight.dungeon.specialEvents.ironhavenBombState, 1);
    assert.deepEqual(fight.saves, []);
});

test('ending combat discards a pending throw without consuming the bomb', () => {
    const fight = setup();
    fight.bombButton().click();
    fight.run('endCombat(); showCombatInfo(); startCombat(bgmDungeon)');
    assert.equal(fight.bombButton().title, '');
    fight.timers.filter(({ delay }) => delay === 200).at(-1).callback();
    assert.equal(fight.dungeon.specialEvents.ironhavenBombState, 1);
    assert.deepEqual(fight.bombSounds, []);
});
