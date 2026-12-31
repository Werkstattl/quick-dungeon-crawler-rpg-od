const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = name => fs.readFileSync(path.join(__dirname, '../assets/js', name + '.js'), 'utf8');
const combat = source('combat');
const playerSource = source('player');

function setup(selectedClass = 'Knight', lvl = 30, classMastery = []) {
    const sound = { play() {} };
    const timers = [];
    const stats = { hp: 100, hpMax: 1000, atk: 100, def: 100, atkSpd: 1, critRate: 0, vamp: 0, dodge: 0 };
    const context = vm.createContext({
        player: { selectedClass, lvl, exp: { classMastery, lvlGained: 1 }, inCombat: true, stats, skills: [] },
        enemy: { id: 1, stats: { ...stats, hpMax: 10000, hp: 10000 }, affixes: [] },
        activeCompanion: { isActive: true, atkSpd: 1 },
        document: { addEventListener() {}, getElementById: () => null,
            querySelector: key => key === '#playerPanel' ? { classList: { add() {} } } : null },
        t: (key, params) => key + JSON.stringify(params || {}), nFormatter: String,
        getEquippedSpecialBonus: () => 0, getDisplayEnemyName: () => 'Enemy',
        sfxAttack: sound, sfxBuff: sound, sfxUnpause: sound, sfxItem: sound,
        objectValidation() {}, playerLoadStats() {}, enemyLoadStats() {},
        setTimeout: (callback, delay) => timers.push({ callback, delay }), clearTimeout() {},
        setInterval: () => 1, clearInterval() {}, performance: { now: () => 0 },
    });
    const run = script => vm.runInContext(script, context);
    run(combat);
    run('Math.random = () => 0.5');
    const cast = () => run('playerAttackReady = true; useSpecialAbility()');
    return { run, context, timers, cast };
}

test('Power Strike applies up to two earned ranks before defense, leaving the base attack intact', () => {
    for (const [lvl, choices, atk] of [
        [9, ['power'], 150], [10, ['power'], 165], [29, ['power', 'power'], 165],
        [30, ['power', 'power', 'power'], 180], [30, null, 150], [30, ['bad'], 150],
    ]) {
        const { cast, context } = setup('Knight', lvl, choices);
        cast();
        assert.equal(10000 - context.enemy.stats.hp, Math.round(atk * atk / (atk + 100)), `level ${lvl}`);
        assert.equal(context.player.stats.atk, 100);
    }
});

test('cooldown ranks shorten only the special; mixed upgrades and old saves keep their values', () => {
    for (const [choices, delay] of [[[], 10000], [['haste', 'power'], 9000], [['haste', 'haste'], 8000]]) {
        const { run, cast, timers } = setup('Knight', 30, choices);
        cast();
        assert.equal(run('specialAbilityDueAt'), delay);
        assert.ok(timers.some(timer => timer.delay === delay));
        assert.equal(run('getPlayerAttackCooldown()'), 1000);
        assert.equal(run('getClassMastery().value'), choices.includes('power') ? 165 : 150);
    }
});

test('Divine Blessing raises its max-HP heal without overhealing', () => {
    for (const [choices, hp, expected] of [[[], 10, 810], [['power'], 10, 910], [['power', 'power'], 20, 1000]]) {
        const { cast, context } = setup('Paladin', 30, choices);
        context.player.stats.hp = hp;
        cast();
        assert.equal(context.player.stats.hp, expected);
    }
});

test('Blood Surge penetrates defense without changing the target or losing bleed scaling', () => {
    for (const [choices, defense] of [[[], 100], [['power'], 85], [['power', 'power'], 70]]) {
        const { cast, context } = setup('Rogue', 30, choices);
        context.enemy.bleed = { stacks: 4, remainingSeconds: 4 };
        cast();
        const atk = 110 * 1.2;
        assert.equal(10000 - context.enemy.stats.hp, Math.round(atk * atk / (atk + defense)));
        assert.equal(context.enemy.stats.def, 100);
    }
});

test('Tumble dodges the first fast hit without delaying the next basic attack', () => {
    const { run, context, timers } = setup('Scout', 30, ['haste', 'haste']);
    const { stats } = context.player;
    stats.hp = stats.hpMax;
    context.enemy.stats.atkSpd = 2.75;
    run('playerAttackReady = true; playerAttack()');
    const ready = timers[run('playerAttackTimeout') - 1];
    assert.equal(ready.delay, 1000);
    assert.ok(2 * run('getEnemyAttackDelay()') < ready.delay);
    run('useSpecialAbility()');
    assert.equal(run('scoutDodgeReady'), true);
    assert.equal(run('specialAbilityQueued'), false);
    assert.equal(run('specialAbilityDueAt'), 8000);
    assert.equal(run('playerAttackReady'), false);
    assert.equal(run('playerAttackDueAt'), ready.delay);
    run('enemyAttack()');
    assert.equal(stats.hp, stats.hpMax);
    run('useSpecialAbility(); enemyAttack()');
    assert.equal(stats.hp, stats.hpMax - 50, 'no second dodge during cooldown');
    ready.callback();
    assert.equal(run('playerAttackReady'), true);
});

test('Auto Mode uses Tumble alongside Auto Attack, not instead of it', () => {
    const { run, context, timers } = setup('Scout', 30, ['power', 'haste']);
    Object.assign(context, { autoMode: true, autoSpecialAbility: true, autoAttack: true });
    run('setPlayerAttackReady(true)');
    const attacks = timers.filter(timer => timer.delay === 200);
    assert.equal(attacks.length, 1);
    attacks[0].callback();
    assert.equal(run('scoutDodgeReady'), true);
    assert.equal(run('specialAbilityDueAt'), 9000);
    assert.equal(context.enemy.stats.hp, 9950, 'basic attack lands at its normal time');
    assert.equal(run('playerAttackReady'), false);
    assert.equal(run('playerAttackDueAt'), 1000);
});

test('Auto Mode can rearm Tumble between attacks, but never refreshes an unused dodge', () => {
    const { run, context, timers } = setup('Scout');
    Object.assign(context, { autoMode: true, autoSpecialAbility: true, autoAttack: false });
    run('setPlayerAttackReady(true)');
    assert.equal(run('playerAttackReady'), true);
    assert.equal(run('scoutDodgeReady'), true);
    const reset = timers.find(timer => timer.delay === 10000);
    run('enemyAttack(); playerAttack()');
    const attack = run('playerAttackTimeout');
    assert.equal(run('scoutDodgeReady'), false);
    reset.callback();
    assert.equal(run('scoutDodgeReady'), true);
    assert.equal(run('playerAttackTimeout'), attack);
    assert.equal(run('playerAttackReady'), false);
    timers.at(-1).callback();
    assert.equal(run('specialAbilityCooldown'), false, 'no redundant cast while still armed');
});

test('Auto Mode rearms Tumble when a dodge held past cooldown is consumed without Auto Attack', () => {
    const { run, context, timers } = setup('Scout');
    Object.assign(context, { autoMode: true, autoSpecialAbility: true, autoAttack: false });
    const { stats } = context.player;
    stats.dodge = 100;
    run('setPlayerAttackReady(true); enemyAttack()');
    timers[run('specialAbilityTimeout') - 1].callback();
    assert.equal(run('scoutDodgeReady'), true);
    assert.equal(run('specialAbilityCooldown'), false, 'natural dodge preserves the first Tumble');

    stats.dodge = 0;
    run('enemyAttack()');
    assert.equal(stats.hp, 100);
    assert.equal(run('scoutDodgeReady'), true, 'the next Tumble arms without a player action');
    assert.equal(run('specialAbilityCooldown'), true);
    assert.equal(run('playerAttackReady'), true);
});

test('manual Tumble keeps an already scheduled Auto Attack even with automatic specials off', () => {
    const { run, context, timers } = setup('Scout');
    Object.assign(context, { autoMode: true, autoSpecialAbility: false, autoAttack: true });
    run('setPlayerAttackReady(true)');
    const pending = run('autoAttackDelayTimeout');
    assert.equal(run('scoutDodgeReady'), false);
    run('useSpecialAbility()');
    assert.equal(run('scoutDodgeReady'), true);
    assert.equal(run('playerAttackReady'), true);
    assert.equal(run('autoAttackDelayTimeout'), pending);
    timers[pending - 1].callback();
    assert.equal(context.enemy.stats.hp, 9950);
    assert.equal(run('playerAttackReady'), false);
});

test('enabling Auto Mode mid-swing arms Tumble without restarting the attack', () => {
    const { run, context } = setup('Scout');
    Object.assign(context, { autoMode: false, autoSpecialAbility: true, autoAttack: false });
    run('setPlayerAttackReady(true); playerAttack()');
    const pending = run('playerAttackTimeout');
    assert.equal(run('scoutDodgeReady'), false);
    run('autoMode = true; maybeAutoAttack()');
    assert.equal(run('scoutDodgeReady'), true);
    assert.equal(run('playerAttackTimeout'), pending);
    assert.equal(run('playerAttackReady'), false);
});

test('Tumble heals only when consuming the guaranteed dodge, never on a natural dodge or cast', () => {
    const { run, cast, context } = setup('Scout', 30, ['power', 'power']);
    const { stats } = context.player;
    cast();
    assert.equal(stats.hp, 100);
    stats.dodge = 100;
    run('enemyAttack()');
    assert.equal(stats.hp, 100);
    assert.equal(run('scoutDodgeReady'), true);
    stats.dodge = 0;
    run('enemyAttack()');
    assert.equal(stats.hp, 200);
    assert.equal(run('scoutDodgeReady'), false);
    run('enemyAttack()');
    assert.ok(stats.hp < 200);
});

test('Wild Command upgrades both companion modifiers for five seconds and logs the actual bonus', () => {
    const { run, cast, context, timers } = setup('Beastmaster', 30, ['power', 'haste']);
    let active;
    context.setActiveCompanionCombatModifiers = value => { active = value; };
    context.resetActiveCompanionCombatModifiers = () => { active = null; };
    context.updateCompanionUI = () => {};
    cast();
    assert.equal(active.atkMultiplier, 1.6);
    assert.equal(active.atkSpdMultiplier, 1.6);
    assert.match(run('combatBacklog.join()'), /"bonus":60/);
    timers.find(timer => timer.delay === 5000).callback();
    assert.equal(active, null);
});

function panelFor(lvl, pending, choices, autoMode = false, autoStopLevelUp = false, preference = null, savedPlayer = null) {
    const { run, context, timers } = setup('Knight', lvl, choices);
    const panel = { style: {} };
    const element = () => ({
        dataset: {}, children: [], style: {},
        set innerHTML(html) { this.html = html; this.children = []; },
        appendChild(el) { this.children.push(el); },
        addEventListener(name, fn) { this['on' + name] = fn; },
        click() { this.onclick(); },
    });
    const select = element();
    select.querySelectorAll = () => select.children;
    const reroll = element();
    const saves = [];
    Object.assign(context, {
        lvlupPanel: panel, lvlupSelect: select, autoMode, autoStopLevelUp,
        localStorage: { getItem: key => key === 'autoClassMastery' ? preference : null },
        luckAsLevelUpOption: false, levelUpDimTarget: null, levelUpPausedForChoice: false,
        dungeon: { status: { exploring: true }, floorBuffs: {} }, continueExploring() {},
        sfxSell: { play() {} }, clampCurseLevel: () => 1, MIN_CURSE_LEVEL: 1, BLESSING_CURSE_COST_STEP: 0.05,
        ratingSystem: { checkAndPrompt() {} }, saveData() { saves.push(JSON.parse(JSON.stringify(context.player))); },
    });
    context.document.createElement = element;
    context.document.querySelector = selector => selector === '#lvlReroll' ? reroll : null;
    context.player.inCombat = false;
    context.player.exp.lvlGained = pending;
    context.player.bonusStats = { hp: 0, atk: 0, def: 0, atkSpd: 0, vamp: 0, critRate: 0, critDmg: 0, dodge: 0, luck: 0 };
    if (savedPlayer) context.player = structuredClone(savedPlayer);
    run(playerSource.slice(playerSource.indexOf('const clickLevelUpStatOption =')));
    run('let roll = 0; Math.random = () => (roll++ % 8) / 8; lvlupPopup()');
    const stats = () => select.children.map(button => button.dataset.levelUpStat);
    return { select, panel, context, run, saves, reroll, stats, timers };
}

const resume = player => panelFor(player.lvl, player.exp.lvlGained, player.exp.classMastery, false, false, null, player);

test('reloading the first manual mastery before either pick keeps level 10 and both options', () => {
    const game = panelFor(9, 1, []);
    const { player, enemy } = game.context;
    Object.assign(player.exp, { expCurr: 999, expCurrLvl: 99, expMax: 1000 });
    game.select.children[0].click(); // last checkpoint at level 9
    game.context.sfxLvlUp = { play() {} };
    enemy.rewards = { exp: 1 };
    game.run(playerSource.slice(playerSource.indexOf('const playerExpGain ='), playerSource.indexOf('// Refresh the player stats')));
    game.run('playerExpGain(); showLevelUpModalIfPending()');
    assert.match(game.select.html, /class-mastery/);

    const loaded = resume(game.saves.at(-1));
    assert.equal(loaded.context.player.lvl, 10);
    assert.equal(loaded.context.player.exp.lvlGained, 1);
    assert.deepEqual(loaded.context.player.exp.classMastery, []);
    assert.deepEqual(loaded.select.children.map(button => button.dataset.mastery), ['power', 'haste']);
    assert.deepEqual(loaded.saves, [game.saves.at(-1)], 'reopening checkpoints the same pending mastery');
});

test('reloading after mastery and two free rerolls keeps the offer and requires Gold immediately', () => {
    const game = panelFor(10, 1, []);
    game.context.player.gold = 8600;
    game.select.children[0].click();
    game.reroll.click();
    game.reroll.click();
    assert.match(game.select.html, /reroll-gold-button/);
    const loaded = resume(game.saves.at(-1));
    assert.match(loaded.select.html, /reroll-gold-button/);
    assert.equal(game.saves.length, 4, 'opening mastery, choosing it and rerolling twice');
    assert.deepEqual(loaded.stats(), game.stats());
    assert.equal(loaded.saves.length, 0, 'restoring an unchanged offer needs no write');
    loaded.reroll.click();
    const paid = resume(loaded.saves.at(-1));
    assert.equal(paid.context.player.gold, 0);
    assert.deepEqual(paid.stats(), loaded.stats());
    assert.match(paid.select.html, /reroll-gold-button/);
    assert.equal(paid.run('clickLevelUpStatOption("hp")'), true);
    const saved = paid.saves.at(-1);
    assert.equal(saved.exp.lvlGained, 0);
    assert.equal(saved.exp.pendingStatChoice, undefined);
    assert.equal(saved.bonusStats.hp, 11);
});

test('disabling Luck replaces only that option and does not restore spent rerolls', () => {
    const game = panelFor(10, 1, ['power']);
    game.run('luckAsLevelUpOption = true; roll = 6; Math.random = () => (roll++ % 9) / 9');
    game.reroll.click();
    assert.deepEqual(game.stats(), ['critDmg', 'dodge', 'luck']);
    const loaded = resume(game.saves.at(-1));
    assert.match(loaded.select.html, /"remaining":1/);
    assert.deepEqual(loaded.stats(), ['critDmg', 'dodge', 'hp']);
    const again = resume(loaded.saves.at(-1));
    assert.deepEqual(again.stats(), loaded.stats());
    again.reroll.click();
    assert.match(again.select.html, /reroll-gold-button/);
});

test('stale or malformed offers cannot supply extra rerolls or invalid stats', () => {
    const player = panelFor(11, 1, ['power']).saves[0];
    for (const choice of [
        { level: 10, stats: ['critRate', 'vamp', 'def'], rerolls: 0 },
        { level: 11, stats: ['vamp', 'vamp', 'def'], rerolls: 3 },
        { level: 11, stats: ['constructor', 'hp', 'atk'], rerolls: 1.5 },
        { level: 11, stats: 'dodge', rerolls: '1' },
    ]) {
        player.exp.pendingStatChoice = choice;
        const loaded = resume(player);
        assert.deepEqual(loaded.stats(), ['hp', 'atk', 'def']);
        assert.match(loaded.select.html, /"remaining":2/);
    }
});

test('Auto Mode uses restored stat priorities without spending Gold on an exhausted offer', () => {
    const game = panelFor(10, 1, ['power']);
    game.context.player.gold = 8600;
    game.reroll.click();
    game.reroll.click();
    for (const [priority, expected] of [['dodge', 'dodge'], ['atk', 'critDmg']]) {
        const loaded = resume(game.saves.at(-1));
        loaded.context.autoMode = true;
        loaded.context.getAutoLevelUpPriorities = () => [priority];
        loaded.run('lvlupPopup()');
        loaded.timers.find(timer => timer.delay === 150).callback();
        const saved = loaded.saves.at(-1);
        assert.equal(saved.gold, 8600);
        assert.ok(saved.bonusStats[expected] > 0);
        assert.equal(saved.exp.lvlGained, 0);
    }
});

test('multi-level claim offers mastery before the matching stat pick without spending it or either reroll', () => {
    const { select, context, saves, panel } = panelFor(11, 3, []);
    assert.equal(select.children.length, 3); // level 9
    select.children[0].click();
    assert.equal(select.children.length, 2);
    const [power, haste] = select.children;
    assert.equal(power.dataset.mastery, 'power');
    assert.equal(haste.dataset.mastery, 'haste');
    assert.doesNotMatch(select.html, /lvlReroll/);
    power.click();
    haste.click(); // detached control from the previous choice
    assert.equal(saves.length, 3); // opening offer, level 9 pick, mastery + level 10 offer
    assert.deepEqual(saves.at(-1).exp, { classMastery: ['power'], lvlGained: 2,
        pendingStatChoice: { level: 10, stats: ['atkSpd', 'vamp', 'critRate'], rerolls: 2 } });
    assert.equal(select.children.length, 3);
    assert.match(select.html, /reroll-button.*"remaining":2/);
    select.children[0].click();
    assert.equal(select.children.length, 3); // level 11
    select.children[0].click();
    assert.equal(context.player.exp.lvlGained, 0);
    assert.equal(panel.style.display, 'none');
});

test('level 30 can mix paths; a legacy run catches up once and a reset clears both ranks', () => {
    const { select, run, context, saves } = panelFor(30, 1, ['power']);
    assert.equal(select.children.length, 2);
    assert.match(select.children[0].html, /165%.*180%/);
    select.children[1].click();
    assert.equal(run('getClassMastery().cooldown'), 9);
    assert.equal(run('getClassMastery().value'), 165);
    assert.equal(panelFor(31, 1, saves.at(-1).exp.classMastery).select.children.length, 3);
    const legacy = panelFor(46, 1, null);
    const stale = legacy.select.children[0];
    stale.click();
    stale.click();
    assert.equal(legacy.select.children.length, 2);
    legacy.select.children[1].click();
    assert.equal(legacy.select.children.length, 3);
    assert.equal(legacy.saves.length, 3);
    const main = source('main');
    const reset = main.slice(main.indexOf('const progressReset ='));
    run(reset.slice(reset.indexOf('player.exp ='), reset.indexOf('player.bonusStats =')));
    assert.equal(context.player.exp.classMastery, undefined);
    assert.equal(run('getClassMastery().value'), 150);
});

test('Auto Mode chooses power unless Stop at level-up is active, without consuming a stat pick', () => {
    const auto = panelFor(30, 1, ['haste'], true);
    assert.equal(auto.select.children.length, 3);
    assert.equal(auto.run('getClassMastery().value'), 165);
    assert.equal(auto.context.player.exp.lvlGained, 1);
    const stopped = panelFor(10, 1, [], true, true);
    assert.equal(stopped.select.children.length, 2);
    assert.equal(stopped.saves.length, 1);
    assert.equal(stopped.context.dungeon.status.exploring, false);
});

test('automatic mastery honors the cooldown preference and rejects unknown values', () => {
    const haste = panelFor(10, 1, [], true, false, 'haste');
    assert.equal(haste.run('getClassMastery().cooldown'), 9);
    const invalid = panelFor(10, 1, [], true, false, 'other');
    assert.equal(invalid.run('getClassMastery().value'), 165);
});

test('a saved pending choice reopens without a new level, but not during combat or after reset', () => {
    const { run, panel, context, select } = panelFor(10, 1, []);
    run(playerSource.slice(playerSource.indexOf('const showLevelUpModalIfPending ='), playerSource.indexOf('// Refresh the player stats')));
    panel.style.display = 'none';
    context.player.inCombat = true;
    run('showLevelUpModalIfPending()');
    assert.equal(panel.style.display, 'none');
    context.player.inCombat = false;
    run('showLevelUpModalIfPending()');
    assert.equal(panel.style.display, 'flex');
    select.children[1].click();
    panel.style.display = 'none';
    run('showLevelUpModalIfPending()');
    assert.equal(select.children.length, 3);
    select.children[0].click();
    run('showLevelUpModalIfPending()');
    assert.equal(panel.style.display, 'none');
});

test('every locale describes both choices, the five power effects and the actual companion bonus', () => {
    const dir = path.join(__dirname, '../assets/locales');
    const keys = ['class-mastery', 'mastery-hint', 'mastery-power', 'mastery-haste', 'mastery-cooldown',
        'mastery-knight', 'mastery-paladin', 'mastery-beastmaster', 'mastery-scout', 'mastery-rogue'];
    for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.json'))) {
        const locale = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        for (const key of keys) assert.ok(locale[key]?.trim(), `${file}: ${key}`);
        assert.match(locale['special-ability-companion-boost'], /\{bonus\}/, file);
    }
});
