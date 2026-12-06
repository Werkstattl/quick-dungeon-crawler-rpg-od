const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/dungeon.js'), 'utf8');
const utility = fs.readFileSync(path.join(__dirname, '../assets/js/utility.js'), 'utf8');
const formatter = utility.match(/const nFormatter = \(num\) => \{[\s\S]+?\n\}/)[0];

function game({ floor = 5, room = 1, specialEvents = {}, auto = false } = {}) {
    const sound = { play() {} };
    const buttons = Object.fromEntries(['rest', 'buy', 'leave', 'bomb'].map(action => [action, {}]));
    const log = { entries: [], querySelectorAll: () => [], appendChild(node) { this.entries.push(node); } };
    Object.defineProperty(log, 'innerHTML', { set() { this.entries = []; } });
    const offer = { category: 'Sword', lvl: 25, tier: 1, rarity: 'Rare', stats: [{ atk: 123 }], icon: '<i></i>' };
    const calls = { rolls: 0, items: [], music: [], sounds: [] };
    const context = vm.createContext({
        document: {
            querySelector: selector => selector === '#dungeonLog' ? log : selector === '#ironhaven-buy' ? buttons.bomb : buttons[selector.slice('#emberbrook-'.length)] || { addEventListener() {} },
            createElement: () => ({}),
        },
        localStorage: { getItem: () => null },
        player: { selectedCurseLevel: 1, lvl: 15, gold: 30000, stats: { hp: 200, hpMax: 1000 } },
        t: (key, vars = {}) => `${key} ${Object.values(vars).join(' ')}`,
        autoMode: auto, autoEngage: auto,
        autoStopVillage: !auto,
        setVillageMusic: active => calls.music.push(active),
        forgeUnlocked: false,
        autoConfirm() {},
        playerLoadStats() {},
        receiveEquipment: item => {
            calls.items.push(item);
            if (calls.maxHpAfterEquip) context.player.stats.hpMax = calls.maxHpAfterEquip;
        },
        saveData() {},
        equipmentIcon: () => '<i></i>',
        equipmentDisplayLabel: item => item.category,
        EQUIPMENT_STAT_DISPLAY_ORDER: ['atk'],
        renderEquipmentDropPanel: item => `<div class="primary-panel">ATK ${item.stats[0].atk}</div>`,
        createEquipment: (add, options) => {
            assert.equal(add, false);
            assert.equal(options.minRarity, 'Rare');
            assert.equal(options.allowCompanionCharm, false);
            calls.rolls++;
            return offer;
        },
        hasEmptyEquipmentSlotFor: () => false,
        inventoryItemCount: () => calls.full ? 100 : 0,
        getMaxInventoryItems: () => 100,
        sfxSell: sound, sfxConfirm: sound,
        sfxDeny: { play: () => calls.sounds.push('deny') },
        sfxBuff: { play: () => calls.sounds.push('buff') },
    });
    const run = code => vm.runInContext(code, context);
    run(fs.readFileSync(path.join(__dirname, '../assets/js/progression.js'), 'utf8'));
    run(formatter);
    run(source);
    Object.assign(run('dungeon.progress'), { floor, room });
    Object.assign(run('dungeon.status'), { exploring: true, paused: false });
    run('dungeon.specialEvents = ' + JSON.stringify(specialEvents));
    return { run, buttons, player: context.player, offer, calls, markup: () => log.entries.map(node => node.innerHTML).join('\n') };
}

test('both villages switch music for the visit, without switching when auto-skipped', () => {
    for (const floor of [5, 10]) {
        const visit = game({ floor });
        visit.run('dungeonEvent(); updateDungeonLog()');
        assert.deepEqual(visit.calls.music, [true]);
        visit.buttons.leave.onclick();
        assert.deepEqual(visit.calls.music, [true, false]);

        const skip = game({ floor, auto: true });
        skip.run('dungeonEvent()');
        assert.deepEqual(skip.calls.music, [false]);
    }
});

test('Emberbrook opens before route selection on Floor 5 Room 1 and can be skipped', () => {
    const g = game();
    g.run('dungeonEvent()');
    assert.equal(g.run('currentEvent'), 'emberbrook');
    assert.equal(g.run('dungeon.action'), 0);
    assert.match(g.markup(), /emberbrook-rest/);
    assert.match(g.markup(), /emberbrook-buy/);
    assert.doesNotMatch(g.markup(), /healer|medicine/);
    g.buttons.leave.onclick();
    assert.equal(g.run('dungeon.status.event'), false);
    assert.equal(g.run('shouldTriggerEmberbrook()'), false);
    g.run('resetSpecialEvents()');
    assert.equal(g.run('shouldTriggerEmberbrook()'), true);
    assert.equal(game({ floor: 6 }).run('shouldTriggerEmberbrook()'), false);
    assert.equal(game({ room: 2 }).run('shouldTriggerEmberbrook()'), false);
});

test('Ironhaven opens once before route selection on Floor 10 with its own inn and alchemist', () => {
    const g = game({ floor: 10, specialEvents: { emberbrookRested: true } });
    g.run('dungeonEvent()');
    assert.equal(g.run('currentEvent'), 'ironhaven');
    assert.match(g.markup(), /ironhaven-alchemist/);
    assert.match(g.markup(), /ironhaven-bomb-effect 40/);
    assert.doesNotMatch(g.markup(), /emberbrook-market/);
    g.buttons.rest.onclick();
    assert.equal(g.player.stats.hp, 1000);
    assert.equal(g.run('dungeon.floorBuffs.atk'), 5);
    assert.equal(g.run('dungeon.specialEvents.ironhavenRested'), true);
    g.buttons.leave.onclick();
    g.run('dungeonEvent()');
    assert.equal(g.run('currentEvent'), 'routeChoice');
});

test('the Ironhaven bomb is sold once, survives reopening, and resets with the run', () => {
    const g = game({ floor: 10 });
    g.player.gold = 49999;
    g.run('dungeonEvent()');
    g.buttons.bomb.onclick();
    assert.equal(g.player.gold, 49999);
    assert.equal(g.run('dungeon.specialEvents.ironhavenBombState'), 0);
    g.player.gold = 50000;
    g.buttons.bomb.onclick();
    g.buttons.bomb.onclick();
    assert.equal(g.player.gold, 0);
    assert.match(g.markup(), /ironhaven-bomb-sold/);
    const reload = game({ floor: 10, specialEvents: JSON.parse(g.run('JSON.stringify(dungeon.specialEvents)')) });
    reload.run('dungeonEvent()');
    reload.buttons.bomb.onclick();
    assert.equal(reload.player.gold, 30000);
    assert.equal(reload.run('dungeon.specialEvents.ironhavenBombState'), 1);
    reload.run('resetSpecialEvents()');
    assert.equal(reload.run('dungeon.specialEvents.ironhavenBombState'), 0);
});

test('Ironhaven displays and charges double the bomb price for each Curse level', () => {
    for (const [curse, price, label] of [[1, 50000, '50k'], [2, 100000, '100k'], [3, 200000, '200k'], [4, 400000, '400k'], [15, 819200000, '819.2M']]) {
        const g = game({ floor: 10 });
        g.player.selectedCurseLevel = curse;
        g.player.gold = price;
        g.run('dungeonEvent()');
        assert.ok(g.markup().includes(`</i>${label}<span`));
        g.buttons.bomb.onclick();
        assert.equal(g.player.gold, 0);
        assert.ok(g.markup().includes(`ironhaven-bomb-bought <i`));
        assert.ok(g.markup().includes(`</i>${label}<span`));
    }
});

test('Auto Engage skips Ironhaven and an established Floor 10 route is not interrupted', () => {
    const auto = game({ floor: 10, auto: true });
    auto.run('dungeonEvent()');
    assert.equal(auto.player.gold, 30000);
    assert.equal(auto.run('dungeon.specialEvents.ironhavenBombState'), 0);
    assert.equal(auto.run('dungeon.specialEvents.ironhavenVisited'), true);
    const legacy = game({ floor: 10 });
    legacy.run('dungeon.routeChoice = { floor: 10, selected: "balanced" }');
    assert.equal(legacy.run('shouldTriggerIronhaven()'), false);
    assert.equal(game({ floor: 9 }).run('shouldTriggerIronhaven()'), false);
    assert.equal(game({ floor: 10, room: 2 }).run('shouldTriggerIronhaven()'), false);
});

test('the first story beat appears on Floor 6, not Floor 5', () => {
    const g = game();
    g.run('maybeAdvanceDungeonStory()');
    assert.doesNotMatch(g.markup(), /storyBeatLog/);
    g.run('dungeon.progress.floor = 6; maybeAdvanceDungeonStory(); maybeAdvanceDungeonStory()');
    assert.equal((g.markup().match(/storyBeatLog/g) || []).length, 1);
    assert.match(g.markup(), /story-beat-floor-5/);
    assert.equal(g.run('dungeon.story.phase'), 1);
});

test('a save that saw the old Floor 5 story beat does not advance it again on Floor 6', () => {
    const g = game({ floor: 6 });
    g.run('dungeon.story.phase = 1; dungeon.story.lastFloorBeat = 5; maybeAdvanceDungeonStory()');
    assert.doesNotMatch(g.markup(), /storyBeatLog/);
    assert.equal(g.run('dungeon.story.phase'), 1);
    g.run('dungeon.progress.floor = 10; maybeAdvanceDungeonStory()');
    assert.doesNotMatch(g.markup(), /story-beat-floor-10/);
    assert.equal(g.run('dungeon.story.phase'), 1);
    g.run('dungeon.progress.floor = 11; maybeAdvanceDungeonStory(); maybeAdvanceDungeonStory()');
    assert.match(g.markup(), /story-beat-floor-10/);
    assert.equal((g.markup().match(/story-beat-floor-10/g) || []).length, 1);
    assert.equal(g.run('dungeon.story.phase'), 2);
});

test('a save that saw the slow pulse on Floor 10 does not see it again on Floor 11', () => {
    const g = game({ floor: 11 });
    g.run('dungeon.story.phase = 2; dungeon.story.lastFloorBeat = 10; maybeAdvanceDungeonStory()');
    assert.doesNotMatch(g.markup(), /storyBeatLog/);
    assert.equal(g.run('dungeon.story.phase'), 2);
    g.run('dungeon.progress.floor = 15; maybeAdvanceDungeonStory()');
    assert.match(g.markup(), /story-beat-floor-15/);
    assert.equal(g.run('dungeon.story.phase'), 3);
    assert.equal(g.run('dungeon.story.monarchUnlocked'), false);
});

test('the inn charges exactly 1k gold to fully heal and grant the floor buff once', () => {
    const g = game();
    g.run('dungeonEvent()');
    g.buttons.rest.onclick();
    assert.equal(g.player.stats.hp, 1000);
    assert.equal(g.player.gold, 29000);
    assert.equal(g.run('dungeon.floorBuffs.currentFloor'), 5);
    g.player.stats.hp = 100;
    g.buttons.rest.onclick();
    assert.equal(g.player.stats.hp, 100);
    assert.equal(g.player.gold, 29000);
    assert.equal(g.run('dungeon.floorBuffs.atk'), 5);
    assert.equal(g.run('currentEvent'), 'emberbrook');
});

test('both inns play the restoration cue only when the rest succeeds', () => {
    for (const floor of [5, 10]) {
        const g = game({ floor });
        g.player.stats.hp = g.player.stats.hpMax;
        g.player.gold = 999;
        g.run('dungeonEvent()');
        assert.deepEqual(g.calls.sounds, []);
        g.buttons.rest.onclick();
        assert.deepEqual(g.calls.sounds, ['deny']);
        g.player.gold = 1000;
        g.buttons.rest.onclick();
        g.buttons.rest.onclick();
        assert.deepEqual(g.calls.sounds, ['deny', 'buff']);
    }
});

test('the inn offers the buff at full HP, respects the cap, and it expires on the next floor', () => {
    const g = game();
    g.player.stats.hp = g.player.stats.hpMax;
    g.run('applyFloorBuff("atk", 23); dungeonEvent()');
    assert.match(g.markup(), /emberbrook-rest-floor-atk 2/);
    assert.doesNotMatch(g.markup(), /emberbrook-rest-heal/);
    g.buttons.rest.onclick();
    assert.equal(g.player.gold, 29000);
    assert.equal(g.run('dungeon.floorBuffs.atk'), 25);
    assert.doesNotMatch(g.markup(), /emberbrook-rested/);
    g.run('dungeon.progress.floor = 6; clearFloorBuffs()');
    assert.equal(g.run('dungeon.floorBuffs.atk'), 0);
});

test('the inn shows its price and rejects insufficient gold without using the visit', () => {
    const g = game();
    g.player.gold = 999;
    g.run('dungeonEvent()');
    assert.match(g.markup(), /emberbrook-rest-heal/);
    assert.match(g.markup(), /emberbrook-rest-floor-atk 5/);
    assert.match(g.markup(), /emberbrook-rest <i[^>]*fa-coins[^>]*><\/i>1k/);
    g.buttons.rest.onclick();
    assert.equal(g.player.stats.hp, 200);
    assert.equal(g.player.gold, 999);
    assert.match(g.markup(), /not-enough-gold/);
    g.player.gold = 1000;
    g.buttons.rest.onclick();
    assert.equal(g.player.stats.hp, 1000);
    assert.equal(g.player.gold, 0);
});

test('the advertised item and price survive reopening; a successful purchase delivers that item once', () => {
    const g = game();
    g.run('dungeonEvent()');
    assert.match(g.markup(), /class="primary-panel">ATK 123/);
    const saved = JSON.parse(g.run('JSON.stringify(dungeon.specialEvents)'));
    const reload = game({ specialEvents: saved });
    reload.player.lvl = 17;
    reload.run('dungeonEvent()');
    assert.match(reload.markup(), /ATK 123/);
    assert.match(reload.markup(), /emberbrook-buy <i[^>]*fa-coins[^>]*><\/i>14\.63k/);
    assert.equal(reload.calls.rolls, 0);
    reload.buttons.buy.onclick();
    reload.buttons.buy.onclick();
    assert.deepEqual(JSON.parse(JSON.stringify(reload.calls.items)), [g.offer]);
    assert.equal(reload.player.gold, 15375);
    assert.match(reload.markup(), /emberbrook-bought[^\n]*fa-coins[^\n]*14\.63k/);
    assert.equal(reload.run('currentEvent'), 'emberbrook');
    const bought = game({ specialEvents: JSON.parse(reload.run('JSON.stringify(dungeon.specialEvents)')) });
    bought.run('dungeonEvent()');
    assert.equal(bought.calls.rolls, 0);
    assert.match(bought.markup(), /emberbrook-market-empty/);
    reload.run('dungeon.progress.floor = 8');
    assert.equal(reload.run('shouldTriggerWanderingShop()'), true);
});

test('an unaffordable offer or a full inventory does not consume the stock or the player’s gold', () => {
    const g = game();
    g.run('dungeonEvent()');
    g.player.gold = 10;
    g.buttons.buy.onclick();
    assert.equal(g.player.gold, 10);
    g.player.gold = 30000;
    g.calls.full = true;
    g.buttons.buy.onclick();
    assert.equal(g.player.gold, 30000);
    assert.equal(g.calls.items.length, 0);
    assert.match(g.markup(), /ATK 123/);
});

test('Auto Engage leaves without spending gold on either service', () => {
    const g = game({ auto: true });
    g.run('dungeonEvent()');
    assert.equal(g.player.stats.hp, 200);
    assert.equal(g.player.gold, 30000);
    assert.equal(g.calls.items.length, 0);
    assert.equal(g.run('dungeon.status.event'), false);
    assert.equal(g.run('shouldTriggerEmberbrook()'), false);
});

test('a legacy Floor 6 merchant visit does not affect the village stand', () => {
    const g = game({ specialEvents: { floor6WanderingShopVisited: true } });
    g.run('dungeonEvent()');
    assert.match(g.markup(), /emberbrook-rest/);
    assert.equal(g.calls.rolls, 1);
    g.buttons.buy.onclick();
    assert.equal(g.calls.items.length, 1);
});

test('the traveling merchant is on Floor 8 only, once per run, without a second visit for legacy saves', () => {
    for (const floor of [5, 6, 7, 9]) {
        assert.equal(game({ floor }).run('shouldTriggerWanderingShop()'), false);
    }
    const g = game({ floor: 8 });
    assert.equal(g.run('shouldTriggerWanderingShop()'), true);
    g.run('dungeon.routeChoice = { floor: 8, selected: "balanced" }; dungeonEvent()');
    assert.equal(g.run('currentEvent'), 'wanderingShop');
    assert.match(g.markup(), /wandering-shop-offer/);
    assert.equal(g.run('shouldTriggerWanderingShop()'), false);
    g.run('resetSpecialEvents()');
    assert.equal(g.run('shouldTriggerWanderingShop()'), true);
    assert.equal(game({ floor: 8, specialEvents: { floor6WanderingShopVisited: true } }).run('shouldTriggerWanderingShop()'), false);
});

test('an existing Floor 5 route selection is not interrupted by the new stop', () => {
    const g = game();
    g.run('dungeon.routeChoice = { floor: 5, selected: "balanced" }');
    assert.equal(g.run('shouldTriggerEmberbrook()'), false);
});

test('the inn reflects new maximum HP immediately after an item purchase', () => {
    const g = game();
    g.player.stats.hp = 1000;
    g.calls.maxHpAfterEquip = 1300;
    g.run('applyFloorBuff("atk", 25); dungeonEvent()');
    assert.match(g.markup(), /emberbrook-full-health/);
    g.buttons.buy.onclick();
    assert.match(g.markup(), /emberbrook-rest-heal/);
    assert.match(g.markup(), /emberbrook-rest <i[^>]*fa-coins[^>]*><\/i>1k/);
    g.run('refreshEmberbrookRestButton()');
    assert.match(g.buttons.rest.innerHTML, /fa-coins/);
    g.buttons.rest.onclick();
    assert.equal(g.player.stats.hp, 1300);
});
