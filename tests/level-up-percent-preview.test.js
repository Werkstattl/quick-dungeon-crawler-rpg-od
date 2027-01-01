const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../assets/js', name), 'utf8');
const playerSource = read('player.js');
const main = read('main.js');
const stats = main.slice(main.indexOf('const calculateStats ='), main.indexOf('// Resets the progress back to start.'));

function offer({
    bonus = {}, gear = {}, companion = {}, passive, choices = ['critDmg', 'critRate', 'hp'],
    remaining = 1, auto = false, saved, rerolls = 2,
} = {}) {
    const element = () => ({
        dataset: {}, style: { setProperty() {} }, children: [], setAttribute() {},
        querySelectorAll() { return this.children; },
        querySelector(key) { return key === 'p' ? this.children[1] : null; },
        set innerHTML(html) { this.html = html; this.children = []; },
        get innerHTML() { return this.html; },
        appendChild(el) { this.children.push(el); },
        addEventListener(name, fn) { this['on' + name] = fn; },
    });
    const panel = element();
    const reroll = element();
    const context = vm.createContext({
        document: {
            createElement: element, getElementById: () => null,
            querySelector: key => key === '#lvlupSelect' ? panel : key === '#lvlReroll' ? reroll : element(),
        },
        STORAGE_KEYS: {}, safeLoad: () => null,
        localStorage: { getItem: key => key === 'luckAsLevelUpOption' && choices.includes('luck') ? 'true' : null },
        t: (key, vars) => key === 'reroll-gold-button' ? vars.cost : key,
        sfxItem: { play() {} }, ratingSystem: { checkAndPrompt() {} },
        clampCurseLevel: () => 1, MIN_CURSE_LEVEL: 1, BLESSING_CURSE_COST_STEP: 0.05,
        getActiveCompanionBonuses: () => companion, gear, bonus, passive, choices, remaining, saved, rerolls,
        showEquipment() {}, showInventory() {}, getPlayerTitleHTML: () => '', nFormatter: String,
        autoMode: auto, autoStopLevelUp: false, getAutoLevelUpPriorities: () => [],
        sfxLvlUp: { play() {} }, addCombatLog() {}, enemy: { rewards: { exp: 1 } },
    });
    for (const key of ['Name', 'Hp', 'Atk', 'Def', 'AtkSpd', 'Vamp', 'Crate', 'Cdmg', 'Dodge', 'Luck']) {
        context[`player${key}Element`] = element();
    }
    const run = script => vm.runInContext(script, context);
    run(playerSource + '\n' + stats);
    run(`
        const zero = { hp: 0, atk: 0, def: 0, atkSpd: 0, critRate: 0, critDmg: 0, vamp: 0, dodge: 0, luck: 0 };
        player = saved || {
            lvl: 7, stats: { hp: 500 }, selectedPassive: passive, skills: [], gold: 500,
            baseStats: { ...zero, hp: 500, atk: 120, def: 100, atkSpd: 0.6, critDmg: 50 },
            bonusStats: { ...zero, ...bonus }, equippedStats: { ...zero, ...gear },
            exp: { expCurr: 947, expMax: 948, expCurrLvl: 176, expMaxLvl: 177,
                lvlGained: remaining, pendingStatChoice: { level: 8 - remaining, stats: choices, rerolls } },
        };
        dungeon = { floorBuffs: { atk: 0, def: 0, atkSpd: 0 }, status: { exploring: true, paused: !autoMode } };
        const applyEquipmentStats = calculateStats;
        playerLoadStats();
        lvlupPopup();
    `);
    const button = key => panel.children.find(el => el.dataset.levelUpStat === key);
    return { run, button, panel, reroll, preview: key => button(key).children[1].innerHTML };
}

test('stat refresh leaves closed inventory alone, but opening and visible updates show current gear', () => {
    const { run } = offer();
    run(`
        const draws = [];
        const sortInventoryElement = {}, sellRarityElement = {}, sfxOpen = { play() {} };
        player.inventory = { equipment: [] };
        player.equipped = [];
        showInventory = () => draws.push('bag:' + player.inventory.equipment.length);
        showEquipment = () => draws.push('gear:' + player.equipped.length);
        player.inCombat = true;
        player.stats.hp = 250;
        playerLoadStats();
    `);
    assert.equal(run('player.stats.hpPercent'), '50');
    assert.equal(run('draws.length'), 0);
    run(`
        player.inCombat = false;
        player.inventory.equipment.push('drop');
        player.equipped.push({});
        openInventory();
    `);
    assert.equal(run('draws.join()'), 'gear:1,bag:1');
    run('player.inventory.equipment.pop(); playerLoadStats(); closeInventory(true); playerLoadStats()');
    assert.equal(run('draws.join()'), 'gear:1,bag:1,gear:1,bag:0');
    run('player.inventory.equipment.push("new"); openInventory()');
    assert.equal(run('draws.slice(-2).join()'), 'gear:1,bag:1');
});

test('critical damage previews the hero stat, not a rounded estimate weighted by critical chance', () => {
    const { run, button, preview } = offer({ bonus: { critRate: 0.6, critDmg: 0.6 } });
    const html = preview('critDmg');
    assert.doesNotMatch(html, /\(\+0%\)/);
    assert.match(html, /stat-display\.crit-dmg/);
    assert.match(html, /<bdi dir="ltr">50\.6% → <strong>53\.6%<\/strong><\/bdi>/);
    assert.equal(run('player.stats.critDmg'), 50.6);
    button('critDmg').onclick();
    assert.equal(run('player.stats.critDmg'), 53.6);
    assert.equal(run('player.stats.critRate'), 0.6);
});

test('a second queued choice starts at the updated stat and matches what a reload offers', () => {
    const { run, button, preview } = offer({ bonus: { critDmg: 0.6 }, remaining: 2 });
    run('let roll = 0; Math.random = () => [0.76, 0.66, 0.13][roll++ % 3]');
    button('critDmg').onclick();
    assert.equal(run('player.stats.critDmg'), 53.6);
    const next = preview('critDmg');
    assert.match(next, /53\.6% → <strong>56\.6%/);
    const restored = offer({ saved: JSON.parse(run('JSON.stringify(player)')) });
    assert.equal(restored.preview('critDmg'), next);
    restored.button('critDmg').onclick();
    assert.equal(restored.run('player.stats.critDmg'), 56.6);
    assert.equal(restored.run('player.exp.lvlGained'), 0);
});

test('Auto Mode refreshes an open offer after another level without replacing choices or rerolls', () => {
    const game = offer({ auto: true, bonus: { critDmg: 0.6, critRate: 0.6 } });
    const { run, button, preview } = game;
    const original = button('critDmg');
    const choice = run('player.exp.pendingStatChoice');
    const snapshot = JSON.stringify(choice);
    const hp = preview('hp');
    assert.equal(run('dungeon.status.exploring'), true);
    run('playerExpGain(); showLevelUpModalIfPending()');
    assert.equal(run('player.exp.lvlGained'), 2);
    assert.equal(run('player.stats.critDmg'), 50.7);
    assert.match(preview('critDmg'), /50\.7% → <strong>53\.7%/);
    assert.match(preview('critRate'), /0\.7% → <strong>1\.7%/);
    assert.notEqual(preview('hp'), hp);
    assert.equal(button('critDmg'), original);
    assert.equal(run('player.exp.pendingStatChoice'), choice);
    assert.equal(JSON.stringify(choice), snapshot);
    assert.equal(run('player.gold'), 500);
    original.onclick();
    assert.equal(run('player.stats.critDmg'), 53.7);
    assert.equal(run('player.exp.lvlGained'), 1);
});

test('a paid reroll shows the new level cost without charging or refunding a roll', () => {
    const { run, panel, reroll } = offer({ auto: true, rerolls: 0 });
    const initial = run('getLevelUpRerollGoldCost()');
    assert.ok(panel.innerHTML.includes(initial));
    run('playerExpGain()');
    const current = run('getLevelUpRerollGoldCost()');
    assert.ok(current > initial);
    assert.ok(String(reroll.innerHTML).includes(current));
    assert.equal(run('player.gold'), 500);
    assert.equal(run('player.exp.pendingStatChoice.rerolls'), 0);
});

test('critical chance includes Eagle Eye, gear and companion bonuses and stops at 100%', () => {
    const { run, button, preview } = offer({
        passive: 'Eagle Eye', gear: { critRate: 60, critDmg: 85.75 },
        companion: { critRate: 4.25, critDmg: 2.5 }, bonus: { critRate: 20.5 },
    });
    assert.match(preview('critDmg'), /138\.25% → <strong>141\.25%/);
    assert.match(preview('critRate'), /99\.75% → <strong>100%/);
    button('critRate').onclick();
    assert.equal(run('player.stats.critRate'), 100);
    assert.equal(run('player.stats.critRateUncapped'), 100.75);
    const capped = offer({ bonus: { critRate: 102 } });
    assert.match(capped.preview('critRate'), /100% → 100%/);
});

test('flat percentage upgrades preview the actual number, including the first point and partial caps', () => {
    const choices = ['dodge', 'vamp', 'luck'];
    const start = offer({ choices });
    assert.match(start.preview('vamp'), /0% → <strong>0\.5%/);
    for (const [stat, now, cap] of [['vamp', 79.9, 80], ['dodge', 74.8, 75], ['luck', 139.75, 140]]) {
        const { run, button, preview } = offer({ choices, bonus: { [stat]: now } });
        assert.ok(preview(stat).includes(`${now}% → <strong>${cap}%`), preview(stat));
        button(stat).onclick();
        assert.equal(run(`player.stats.${stat}`), cap);
    }
});

test('a small but real gain on top of high-tier gear is not rounded down to +0%', () => {
    const { run, button, preview } = offer({ gear: { atk: 50000 }, choices: ['atk', 'hp', 'critDmg'] });
    const initial = run('player.stats.atk');
    const text = preview('atk');
    button('atk').onclick();
    const gain = (run('player.stats.atk') - initial) / initial;
    assert.ok(gain > 0 && gain < 0.0005);
    assert.doesNotMatch(text, /\(\+0%\)/);
    assert.match(text, /&lt;0\.1%/);
});
