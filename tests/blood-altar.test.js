const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = name => fs.readFileSync(require.resolve('../assets/js/' + name + '.js'), 'utf8');
const dungeonSource = source('dungeon');
const autoSource = source('automode');
const mainSource = source('main');

function setup({ auto = false, preference = null } = {}) {
    const storage = new Map([
        ['autoModePermanentUnlocked', 'true'], ['autoModeBtnVisible', 'true'],
        ['autoMode', String(auto)], ['autoBloodAltar', preference], ['autoStopFloor', '0'],
    ]);
    const elements = new Map();
    const createElement = () => ({
        style: {}, classList: { add() {}, remove() {}, toggle() {} },
        addEventListener() {}, setAttribute() {}, appendChild() {},
        querySelectorAll: () => [], checkValidity: () => true, scrollIntoView() {},
    });
    const element = selector => {
        if (!elements.has(selector)) elements.set(selector, createElement());
        return elements.get(selector);
    };
    const sounds = [];
    const record = name => ({ play: () => sounds.push(name) });
    const sound = { play() {} };
    const ctx = vm.createContext({
        document: { querySelector: element, createElement, querySelectorAll: () => [] },
        localStorage: {
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, String(value)),
        },
        window: {}, defaultModalElement: createElement(), menuModalElement: createElement(),
        player: { stats: { hp: 600, hpMax: 1000 } },
        sfxConfirm: record('confirm'), sfxBuff: record('buff'), sfxDeny: record('deny'),
        sfxOpen: sound, sfxPause: sound, sfxUnpause: sound, sfxDecline: sound,
        randomizeNum: () => 1, t: key => key, applyTranslations() {}, MAX_EQUIPMENT_LEVEL: 100,
        STORAGE_KEYS: {}, setInterval() {}, formatRunDuration: String, getSavedRunResult: () => null,
    });
    const run = script => vm.runInContext(script, ctx);
    run(autoSource);
    run(dungeonSource);
    run(`let checkpoint;
        const saveData = () => { checkpoint = JSON.stringify({ player, dungeon }); };
        const safeLoad = () => JSON.parse(checkpoint).dungeon;
        const calculateStats = () => { player.stats.hpMax = 1000 - 10 * (dungeon.floorBuffs.altarCost || 0); };
        const playerLoadStats = calculateStats;
        dungeon.status.exploring = true;
        dungeon.status.paused = false;`);
    const roll = floor => run(`dungeon.progress.floor = ${floor}; rollFloorEncounter()`);
    return { run, ctx, roll, storage, element, sounds };
}

test('the first altar is uniform over floors 2–4 in every run without changing player data', () => {
    for (const target of [2, 3, 4]) {
        const { run, roll, ctx } = setup();
        const initialPlayer = JSON.stringify(ctx.player);
        const ranges = [];
        ctx.randomizeNum = (min, max) => {
            ranges.push([min, max]);
            return run('dungeon.progress.floor') === target ? min : max;
        };
        for (let floor = 2; floor < target; floor++) {
            assert.equal(roll(floor), '');
            assert.equal(roll(floor), '', 'no reroll on the same floor');
        }
        assert.equal(roll(target), 'bloodAltar');
        assert.deepEqual(ranges, [[1, 3], [1, 2]].slice(0, target - 1));
        assert.equal(run('JSON.parse(checkpoint).dungeon.specialEvents.lastAltarFloor'), target);
        assert.equal(JSON.stringify(ctx.player), initialPlayer);
        run('openBloodAltar(); resolveBloodAltar(0); resetSpecialEvents()');
        ctx.randomizeNum = (_, max) => max;
        for (const floor of [2, 3]) assert.equal(roll(floor), '');
        assert.equal(roll(4), 'bloodAltar');
    }
});

test('one 20% roll per eligible first room, three full floors between altars', () => {
    const { run, roll, ctx } = setup();
    const rolls = [];
    ctx.randomizeNum = (min, max) => { rolls.push([min, max]); return 36; };
    for (const floor of [1, 5, 6, 8, 10, 11, 13, 15, 20]) assert.equal(roll(floor), '');
    run('dungeon.progress.room = 2');
    assert.equal(roll(21), '');
    run('dungeon.progress.room = 1; dungeon.action = 1');
    assert.equal(roll(21), '');
    assert.equal(run('dungeon.specialEvents.altarMisses'), 0);
    run('dungeon.action = 0');
    assert.equal(roll(21), '');
    assert.deepEqual(rolls, [[1, 100]]);
    ctx.randomizeNum = () => 20;
    assert.equal(roll(21), '');
    assert.equal(roll(22), 'bloodAltar');
    run('openBloodAltar(); resolveBloodAltar(0)');
    for (const floor of [22, 23, 24, 25]) assert.equal(roll(floor), '');
    assert.equal(run('dungeon.specialEvents.altarMisses'), 0);
    assert.equal(roll(26), 'bloodAltar');
});

test('Cursed Treasure shares the floor roll and counts as an altar miss, never displacing a guaranteed altar', () => {
    const { run, roll, ctx } = setup();
    const rolls = [];
    ctx.randomizeNum = (min, max) => { rolls.push([min, max]); return 21; };
    assert.equal(roll(7), 'cursedTreasure');
    assert.equal(roll(7), 'cursedTreasure');
    assert.deepEqual(rolls, [[1, 100]]);
    assert.equal(run('dungeon.specialEvents.altarMisses'), 1);
    run('initialDungeonLoad()');
    assert.equal(roll(7), 'cursedTreasure');
    assert.equal(roll(8), '');
    assert.equal(roll(9), '');
    assert.equal(roll(10), '');
    assert.equal(roll(11), '');
    ctx.randomizeNum = () => 35;
    assert.equal(roll(12), 'cursedTreasure');
    assert.equal(roll(14), '');
    assert.equal(roll(16), 'bloodAltar');
    run('resetSpecialEvents()');
    assert.equal(roll(7), 'cursedTreasure');
    assert.equal(roll(11), '');
    run('resetSpecialEvents()');
    assert.equal(roll(12), 'cursedTreasure');
    assert.equal(roll(16), '', 'four complete floors between treasures');
    assert.equal(roll(17), 'cursedTreasure');
});

function treasureSetup(auto = false) {
    const game = setup({ auto });
    const { ctx, run } = game;
    ctx.randomizeNum = () => 21;
    ctx.nFormatter = String;
    ctx.forgeUnlocked = false;
    run('Math.random = () => 0.99');
    ctx.sfxSell = { play: () => game.sounds.push('sell') };
    ctx.applyForgeMembershipGoldBonus = gold => Math.round(gold * 1.1);
    run(source('progression'));
    run(`player.gold = 10; player.selectedCurseLevel = 2;
        dungeon.progress.floor = 9; selectDungeonRoute('balanced'); dungeonEvent()`);
    return game;
}

test('safe gold matches the preview, survives reload and can only be collected once', () => {
    const { run, element, sounds } = treasureSetup();
    assert.equal(run('currentEvent'), 'cursedTreasure');
    assert.equal(run('dungeon.action'), 0);
    assert.match(run('renderCursedTreasure()'), /9900/);
    assert.match(run('renderCursedTreasure()'), /enemy-names.mimic.*\+50% HP/);
    run('currentEvent = null; initialDungeonLoad(); dungeon.status.exploring = true; dungeonEvent()');
    const gold = element('#treasure-gold').onclick;
    const fight = element('#treasure-fight').onclick;
    gold(); gold(); fight();
    assert.equal(run('player.gold'), 9910);
    assert.equal(run('dungeon.statistics.goldEarned'), 9900);
    assert.equal(run('dungeon.status.event'), false);
    assert.equal(run('initialDungeonLoad(); rollFloorEncounter()'), '');
    assert.equal(run('dungeon.statistics.goldEarned'), 9900);
    assert.deepEqual(sounds, ['confirm', 'sell']);
});

test('Auto Mode takes the safe gold including when enabled at an open treasure', () => {
    for (const auto of [true, false]) {
        const { run } = treasureSetup(auto);
        if (!auto) run('setAutoModeEnabled(true)');
        assert.equal(run('player.gold'), 9910);
        assert.equal(run('currentEvent'), null);
        assert.equal(run('dungeon.status.event'), false);
        assert.equal(run('rollFloorEncounter()'), '');
    }
});

test('the treasure fight is a resumable Mimic with more HP but no damage spike or up-front payout', () => {
    const { run, ctx, element } = treasureSetup();
    Object.assign(ctx, {
        randomizeNum: min => min, randomizeDecimal: min => min,
        showCombatInfo() {}, addCombatLog() {}, getDisplayEnemyName: String, bgmBattleMain: {},
        startCombat() { ctx.player.inCombat = true; },
    });
    run(source('affixes'));
    run(source('enemy'));
    run(`player.lvl = 40; generateRandomEnemy('chest'); const normal = JSON.parse(JSON.stringify(enemy))`);
    const fight = element('#treasure-fight').onclick;
    fight(); fight(); element('#treasure-gold').onclick();
    assert.equal(run('player.gold'), 10);
    assert.equal(run('JSON.parse(checkpoint).player.inCombat'), true);
    assert.equal(run('JSON.parse(checkpoint).dungeon.specialEvents.pendingEncounter'), '');
    assert.equal(run('enemy.id'), 26);
    assert.equal(run('enemy.condition'), 'cursedTreasure');
    assert.equal(run('enemy.stats.hp'), run('Math.round(normal.stats.hpMax * 1.5)'));
    assert.equal(run('enemy.stats.hpMax'), run('enemy.stats.hp'));
    assert.equal(run('enemy.stats.atk'), run('normal.stats.atk'));
    assert.equal(run('enemy.affixes.length'), 0);
    assert.equal(run('normal.rewards.drop'), false);
    assert.equal(run('enemy.rewards.drop'), true);
    assert.equal(run('isSavedEnemyValidForDungeon(JSON.parse(JSON.stringify(enemy)), dungeon, player)'), true);
});

test('only a victory over the cursed Mimic guarantees Epic or better equipment', () => {
    const combat = source('combat');
    const validation = combat.slice(combat.indexOf('const resolvePlayerDeath'), combat.indexOf('// ========== Attack Functions'));
    for (const [condition, hp, expected] of [['cursedTreasure', 1, 'Epic'], ['cursedTreasure', 0, null], ['chest', 1, undefined]]) {
        const drops = [];
        const noop = () => {};
        const context = {
            enemy: { condition, stats: { hp: 0 }, rewards: { gold: 50, exp: 10, drop: true } },
            player: { stats: { hp, hpMax: 10 }, gold: 0, kills: 0, deaths: 0 },
            dungeon: { statistics: { kills: 0 } }, activeCompanion: null, combatSeconds: 1,
            getDisplayEnemyName: String, nFormatter: String, t: String, applyForgeMembershipGoldBonus: Number,
            applyVolatileDeath: noop, addCombatLog: noop, playerExpGain: noop, playerLoadStats: noop,
            createRunSummary: noop, endCombat: noop, bindClaimButton: noop, autoClaim: noop,
            createEquipmentPrint: (source, options) => { drops.push([source, options.minRarity]); },
        };
        vm.runInNewContext(validation + '\nhpValidation()', context);
        assert.deepEqual(drops, expected === null ? [] : [['combat', expected]]);
    }
});

test('all locales name both treasure choices and describe the victory reward', () => {
    const directory = require('node:path').resolve(__dirname, '../assets/locales');
    for (const file of fs.readdirSync(directory).filter(name => name.endsWith('.json'))) {
        const locale = JSON.parse(fs.readFileSync(`${directory}/${file}`, 'utf8'));
        for (const key of ['cursed-treasure', 'treasure-take-gold', 'treasure-fight', 'treasure-win']) {
            assert.ok(locale[key]?.trim(), `${file}: ${key}`);
        }
        assert.match(locale['treasure-win'], /\{rarity\}/, file);
    }
});

test('four misses guarantee the next eligible floor, across saves and special floors', () => {
    const { run, roll, ctx } = setup();
    assert.equal(roll(2), 'bloodAltar');
    run('openBloodAltar(); resolveBloodAltar(0)');
    ctx.randomizeNum = () => 100;
    for (const floor of [3, 4, 5, 6, 7, 7, 8, 9, 10, 11, 12, 13, 14]) assert.equal(roll(floor), '');
    assert.equal(run('JSON.parse(checkpoint).dungeon.specialEvents.altarMisses'), 4);
    run('initialDungeonLoad()');
    assert.equal(roll(15), '');
    assert.equal(roll(16), 'bloodAltar');
    assert.equal(run('dungeon.specialEvents.altarMisses'), 0);
    run('openBloodAltar(); resolveBloodAltar(0)');
    assert.equal(roll(21), '');
    assert.equal(run('dungeon.specialEvents.altarMisses'), 1);
    run('resetSpecialEvents()');
    assert.equal(run('dungeon.specialEvents.altarMisses'), 0);
});

test('older runs keep their altar cooldown and start with no misses', () => {
    const { run, roll } = setup();
    run(`dungeon.specialEvents = { lastAltarFloor: 2, encounterRollFloor: 2 };
        dungeon.progress.floor = 3; saveData(); initialDungeonLoad()`);
    assert.equal(run('dungeon.specialEvents.lastAltarFloor'), 2);
    assert.equal(run('dungeon.specialEvents.altarMisses'), 0);
    assert.equal(roll(3), '');
    assert.equal(roll(4), '');
    assert.equal(roll(7), 'bloodAltar');
});

test('a saved pending altar resumes after the route without duplicating its log or choice', () => {
    const { run } = setup();
    run('dungeon.progress.floor = 2; selectDungeonRoute("balanced"); dungeonEvent()');
    assert.equal(run('currentEvent'), 'bloodAltar');
    assert.match(run('JSON.parse(checkpoint).dungeon.backlog.at(-1)'), /blood-altar-found/);
    run('currentEvent = null; initialDungeonLoad(); dungeon.status.exploring = true; dungeonEvent()');
    assert.equal(run('currentEvent'), 'bloodAltar');
    assert.equal(run('dungeon.backlog.filter(line => line.includes("blood-altar-found")).length'), 1);
    assert.equal(run('dungeon.action'), 0);
    run('resolveBloodAltar(20); resolveBloodAltar(35)');
    assert.equal(run('dungeon.floorBuffs.atk'), 15);
    assert.equal(run('rollFloorEncounter()'), '');
});

for (const [cost, atk] of [[20, 15], [35, 25], [0, 0]]) {
    for (const auto of [false, true]) {
        test(`${auto ? 'auto' : 'manual'} altar ${cost}: preserve HP ratio, consume once and expire`, () => {
            const { run, roll, sounds } = setup({ auto, preference: auto ? String(cost) : '35' });
            assert.equal(roll(2), 'bloodAltar');
            run('openBloodAltar()');
            if (!auto) run(`resolveBloodAltar(${cost})`);
            run('resolveBloodAltar(35)');
            assert.deepEqual(sounds, [cost ? 'buff' : 'confirm']);
            assert.equal(run('player.stats.hp'), 600 - 6 * cost);
            assert.equal(run('player.stats.hpMax'), 1000 - 10 * cost);
            assert.equal(run('dungeon.floorBuffs.atk'), atk);
            assert.equal(run('dungeon.status.event'), false);
            assert.equal(run('dungeon.status.paused'), false);
            assert.equal(run('dungeon.status.exploring'), true);
            assert.equal(run('autoMode'), auto);
            assert.equal(roll(2), '');
            assert.equal(run('dungeon.backlog.length'), 2);
            assert.ok(run('dungeon.backlog.at(-1)').includes(cost ? `−${cost}% Max HP / +${atk}% ATK` : 'blood-altar-ignored'));
            run('dungeon.progress.floor++; clearFloorBuffs()');
            assert.equal(run('player.stats.hp'), 600);
            assert.equal(run('player.stats.hpMax'), 1000);
            assert.equal(run('dungeon.floorBuffs.atk'), 0);
        });
    }
}

test('missing or corrupt auto choices never sacrifice HP', () => {
    for (const preference of [null, '0', '35x', '020', '10']) {
        const { run, roll } = setup({ auto: true, preference });
        roll(2);
        run('openBloodAltar()');
        assert.equal(run('player.stats.hpMax'), 1000);
        assert.equal(run('dungeon.floorBuffs.atk'), 0);
        assert.equal(run('dungeon.status.event'), false);
        assert.equal(run('dungeon.backlog.at(-1)'), 'blood-altar-ignored');
        assert.equal(roll(2), '');
    }
});

test('an unavailable sacrifice is skipped with a reason, never replaced by a smaller one', () => {
    const { run, roll, sounds } = setup({ auto: true, preference: '35' });
    roll(2);
    run('applyFloorBuff("atk", 5); openBloodAltar()');
    assert.equal(run('player.stats.hpMax'), 1000);
    assert.equal(run('player.stats.hp'), 600);
    assert.deepEqual(sounds, ['deny']);
    assert.equal(run('dungeon.floorBuffs.atk'), 5);
    assert.equal(run('dungeon.backlog.at(-1)'), 'blood-altar-limit');
    assert.equal(run('dungeon.status.event'), false);
    assert.equal(run('autoMode'), true);
    assert.equal(roll(2), '');
});

test('turning on Auto Mode at an open altar takes the selected offer exactly once', () => {
    const { run, roll } = setup({ preference: '20' });
    roll(2);
    run('openBloodAltar(); setAutoModeEnabled(true); setAutoModeEnabled(true)');
    assert.equal(run('player.stats.hpMax'), 800);
    assert.equal(run('dungeon.floorBuffs.atk'), 15);
    assert.equal(run('currentEvent'), null);
    assert.equal(run('dungeon.status.event'), false);
    assert.equal(run('dungeon.backlog.length'), 2);
});

test('Auto Mode settings default to ignore and persist only the applied offer', () => {
    const { run, ctx, storage, element } = setup();
    run(mainSource.slice(mainSource.indexOf('window.renderAutoModeSettingsModal = function'),
        mainSource.indexOf('// Opens auto mode settings')));
    const open = () => {
        ctx.window.renderAutoModeSettingsModal();
        return ctx.defaultModalElement.innerHTML.match(/<select id="auto-blood-altar-select"[\s\S]*?<\/select>/)[0];
    };
    const initial = open();
    assert.match(initial, /value="0" selected/);
    assert.match(initial, /−20% Max HP \/ \+15% ATK/);
    assert.match(initial, /−35% Max HP \/ \+25% ATK/);
    element('#auto-blood-altar-select').value = '20';
    element('#auto-close').onclick();
    assert.match(open(), /value="0" selected/);
    for (const value of ['35', '20', '0']) {
        element('#auto-blood-altar-select').value = value;
        element('#apply-auto').onclick();
        assert.equal(storage.get('autoBloodAltar'), value);
        assert.ok(open().includes(`value="${value}" selected`));
        const reloaded = setup({ preference: storage.get('autoBloodAltar') });
        assert.equal(reloaded.run('getAutoBloodAltarOffer()?.cost ?? 0'), Number(value));
    }
});
