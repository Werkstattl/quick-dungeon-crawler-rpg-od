const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const equipmentSource = fs.readFileSync(path.join(root, 'assets/js/equipment.js'), 'utf8');
const styleSource = fs.readFileSync(path.join(root, 'assets/css/style.css'), 'utf8');
const dungeonSource = fs.readFileSync(path.join(root, 'assets/js/dungeon.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'assets/js/main.js'), 'utf8');

const createContext = () => {
    const context = vm.createContext({
        console,
        saveCalls: 0,
        MAX_EQUIPMENT_LEVEL: 100,
        playerLoadStats() {},
        sfxEquip: { play() {} },
        sfxDeny: { play() {} },
    });
    context.saveData = () => { context.saveCalls += 1; };
    vm.runInContext(equipmentSource, context);
    return context;
};

const evaluate = (context, expression) => vm.runInContext(expression, context);
const plain = (value) => JSON.parse(JSON.stringify(value));

const item = ({ category, type, attribute, value = 10, locked = false, slot = null }) => ({
    category,
    type,
    attribute,
    value,
    locked,
    slot,
    rarity: 'Rare',
    lvl: 10,
    tier: 1,
    stats: [{ atk: 5 }],
});

test('legacy item categories map to the six fixed equipment slots', () => {
    const context = createContext();
    const slots = evaluate(context, `([
        getEquipmentSlot({ category: 'Sword', type: 'Weapon', attribute: 'Damage' }),
        getEquipmentSlot({ category: 'Buckler', type: 'Shield', attribute: 'Defense' }),
        getEquipmentSlot({ category: 'Mask', type: 'Mask', attribute: 'Defense' }),
        getEquipmentSlot({ category: 'Plate', type: 'Armor', attribute: 'Defense' }),
        getEquipmentSlot({ category: 'Boots', type: 'Boots', attribute: 'Defense' }),
        getEquipmentSlot({ category: 'Ring', type: 'Accessory', attribute: 'Utility' }),
    ])`);
    assert.deepEqual(plain(slots), ['weapon', 'offHand', 'head', 'body', 'feet', 'accessory']);
    assert.equal(evaluate(context, 'EQUIPMENT_SLOT_DEFINITIONS.length'), 6);
});

test('inventory scroll state restores both nested scroll containers', () => {
    const context = createContext();
    const playerInventoryList = { scrollTop: 137 };
    const inventoryContent = { scrollTop: 42 };
    context.document = {
        getElementById: (id) => id === 'playerInventory' ? playerInventoryList : null,
        querySelector: (selector) => selector === '#inventory .content' ? inventoryContent : null,
    };

    context.scrollState = evaluate(context, 'captureInventoryScrollState()');
    playerInventoryList.scrollTop = 0;
    inventoryContent.scrollTop = 0;
    evaluate(context, 'restoreInventoryScrollState(scrollState)');

    assert.equal(playerInventoryList.scrollTop, 137);
    assert.equal(inventoryContent.scrollTop, 42);
});

test('opening companion charm details does not focus or filter the inventory scroll tree', () => {
    const showItemInfoSource = equipmentSource.slice(
        equipmentSource.indexOf('const showItemInfo ='),
        equipmentSource.indexOf('// Sort inventory'),
    );

    assert.doesNotMatch(showItemInfoSource, /dimContainer\.style\.filter/);
    assert.match(styleSource, /#companionCharmSlot \.items button\s*{[^}]*pointer-events:\s*none;/s);
    assert.match(styleSource, /#equipmentInfo,[^{]*{[^}]*background-color:/s);
});

test('fixed-slot item comparison has no unreachable multi-item navigation', () => {
    const showItemInfoSource = equipmentSource.slice(
        equipmentSource.indexOf('const showItemInfo ='),
        equipmentSource.indexOf('// Sort inventory'),
    );

    assert.doesNotMatch(showItemInfoSource, /\bcomparisonIndex\b|previous-equipped-item|next-equipped-item|equipment-compare-nav/);
    assert.doesNotMatch(equipmentSource, /headerActions|equipment-card-header/);
    assert.doesNotMatch(styleSource, /equipment-compare-nav|equipment-compare-slot--with-nav|equipment-card-header/);
});

test('accessories are obtainable through normal equipment generation', () => {
    const context = createContext();
    context.player = {
        equipped: [],
        inventory: { consumables: [], equipment: [], refineStones: 0 },
        companionCharm: null,
    };
    context.dungeon = {
        progress: { floor: 1 },
        settings: { enemyLvlGap: 1, enemyBaseLvl: 1, enemyScaling: 1.1 },
    };
    context.randomizeNum = (min) => Math.round(min);
    context.randomizeDecimal = (min) => min;
    context.clampEquipmentLevel = (level) => level;
    context.clampEquipmentTier = (tier) => tier;
    context.getEquipmentTierFromEnemyScaling = () => 1;
    context.getEnemyScalingFromEquipmentTier = () => 1.1;

    const generated = evaluate(context, `createEquipment(false, {
        allowCompanionCharm: false,
        forcedSlot: 'accessory',
        minRarity: 'Rare'
    })`);
    assert.equal(generated.slot, 'accessory');
    assert.equal(generated.type, 'Accessory');
    assert.equal(generated.attribute, 'Utility');
    assert.ok(['Ring', 'Amulet', 'Talisman'].includes(generated.category));
    assert.ok(generated.stats.length > 0);
});

test('new armor rolls a separate permanent bonus and retains it through storage, rerolls and refinement', () => {
    const context = createContext();
    Object.assign(context, {
        player: { equipped: [] },
        dungeon: { progress: { floor: 1 }, settings: { enemyLvlGap: 1, enemyBaseLvl: 1 } },
        randomizeNum: (min, max) => Math.floor(max),
        randomizeDecimal: (min) => min,
        clampEquipmentLevel: (level) => level,
        clampEquipmentTier: (tier) => tier,
        getEquipmentTierFromEnemyScaling: () => 1,
        getEnemyScalingFromEquipmentTier: () => 1.1,
    });
    vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/forge.js'), 'utf8'), context);
    evaluate(context, `const makeArmor = () => createEquipment(false, { forcedSlot: 'body', allowCompanionCharm: false });
        Math.random = () => 0.2499;
        const withBonus = makeArmor();
        Math.random = () => 0.25;
        const withoutBonus = makeArmor();
        const restored = JSON.parse(JSON.stringify(withBonus));`);
    assert.equal(evaluate(context, 'withBonus.category'), 'Plate');
    assert.equal(evaluate(context, 'withoutBonus.category'), 'Plate');
    assert.deepEqual(plain(evaluate(context, 'restored.stats')), plain(evaluate(context, 'withoutBonus.stats')));
    const expected = { key: 'hitRecoil', value: 12 };
    assert.deepEqual(plain(evaluate(context, 'getEquipmentSpecialBonus(restored)')), expected);
    evaluate(context, `Math.random = () => 0;
        for (const item of [restored, withoutBonus]) {
            const rerolled = cloneEquipment(item);
            rerollEquipmentStats(rerolled);
            applyRerolledEquipment(item, rerolled);
            applyRefinedEquipment(item);
        }`);
    assert.equal(evaluate(context, 'restored.refineLevel'), 1);
    assert.deepEqual(plain(evaluate(context, 'getEquipmentSpecialBonus(restored)')), expected);
    assert.equal(evaluate(context, 'getEquipmentSpecialBonus(withoutBonus)'), null);
});

test('Leather rolls up to 3% healing and caps valid legacy rolls at 3%', () => {
    const context = createContext();
    context.randomizeNum = (min, max) => max;
    evaluate(context, `Math.random = () => 0;
        const leather = { category: 'Leather' };
        rollEquipmentSpecialBonus(leather);`);
    assert.equal(evaluate(context, 'leather.specialBonus'), 3);
    const values = evaluate(context, `[1, 2, 3, 4, 5, 6, 7].map(specialBonus => {
        const bonus = getEquipmentSpecialBonus({ category: 'Leather', specialBonus });
        return bonus && bonus.value;
    })`);
    assert.deepEqual(plain(values), [1, 2, 3, 3, 3, 3, null]);
});

const createImprintContext = () => {
    const context = createContext();
    vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/forge.js'), 'utf8'), context);
    return context;
};

test('Imprint is the fourth Forge tab, not a second action in the inventory', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const tabs = [...html.matchAll(/data-forge-mode="(\w+)"/g)].map(match => match[1]);
    assert.deepEqual(tabs, ['refine', 'merge', 'reroll', 'imprint']);
    assert.ok(html.includes('id="forge-imprint-panel"'));
    assert.ok(!equipmentSource.includes('imprint-item'));
});

test('Imprint rejects stale actions and requires fresh confirmation after cancel or a tab change', () => {
    const context = createImprintContext();
    const prompt = { hidden: true };
    const cancel = { focus() {} };
    const confirm = {};
    const nodes = { '#imprint-confirmation': prompt, '#imprint-cancel': cancel, '#imprint-confirm': confirm };
    context.document = { querySelector: selector => nodes[selector] };
    context.sfxOpen = context.sfxDecline = { play() {} };
    context.action = { focus() {} };
    evaluate(context, `forgeMode = 'imprint';
        const first = {};
        selectedImprint = {};
        showImprintConfirmation(first, action)`);
    assert.equal(prompt.hidden, true);
    evaluate(context, 'showImprintConfirmation(selectedImprint, action)');
    assert.equal(prompt.hidden, false);
    cancel.onclick();
    assert.equal(prompt.hidden, true);
    confirm.onclick();
    evaluate(context, `showImprintConfirmation(selectedImprint, action); forgeMode = 'merge'`);
    confirm.onclick();
    assert.equal(context.saveCalls, 0);
});

test('Forge Imprint lists only compatible upgrades and keeps the selected bag index', () => {
    const context = createImprintContext();
    const armor = { ...item({ category: 'Plate', value: 300 }), specialBonus: 7 };
    const shield = { ...item({ category: 'Tower', value: 500 }), specialBonus: 12 };
    const better = { ...armor, specialBonus: 11 };
    const bag = [armor, better, { ...better, locked: true }, { ...better, tier: 2 },
        { ...better, rarity: 'Epic' }, { ...shield, specialBonus: 15 }, better].map(gear => JSON.stringify(gear));
    context.player = { gold: 5000, equipped: [armor, shield], inventory: { equipment: bag, forgeTokens: 1 } };
    const before = plain(context.player);
    const offers = evaluate(context, 'getForgeImprints()');
    assert.deepEqual(plain(offers.map(o => [o.index, o.previous, o.bonus.value, o.gold])),
        [[1, 7, 11, 3000], [5, 12, 15, 5000], [6, 7, 11, 3000]]);
    assert.deepEqual(plain(context.player), before);
    context.selected = offers[1];
    assert.equal(evaluate(context, 'applyEquipmentImprint(selected)'), true);
    assert.deepEqual(bag, before.inventory.equipment.filter((_, i) => i !== 5));
    assert.deepEqual(plain(evaluate(context, 'getForgeImprints().map(o => o.index)')), [1, 5]);
    context.selected = evaluate(context, 'getForgeImprints()[1]');
    context.player.gold = 3000;
    context.player.inventory.forgeTokens = 1;
    assert.equal(evaluate(context, 'applyEquipmentImprint(selected)'), true);
    assert.equal(evaluate(context, 'getForgeImprints().length'), 0);
});

test('Imprint quotes 1% of the last completed refine step, floored at the target reroll price', () => {
    const context = createImprintContext();
    const target = { ...item({ category: 'Leather', value: 123000 }), lvl: 100, specialBonus: 1 };
    const donor = JSON.stringify({ ...target, value: 500000, refineLevel: 35, specialBonus: 3 });
    context.player = { equipped: [target], inventory: { equipment: [donor] } };
    for (const [level, gold] of [
        [0, 1230000], [16, 1230000], [17, 1339751], [20, 5319600],
        [25, 50494639], [30, 460132400], [31, 713205220], [35, 4076485481],
    ]) {
        target.refineLevel = level;
        assert.equal(evaluate(context, 'getEquipmentImprint(0).gold'), gold, `+${level}`);
        assert.equal(target.refineLevel, level);
    }
    target.refineLevel = 10000;
    assert.equal(evaluate(context, 'getEquipmentImprint(0)'), null);
});

test('Unrefined Imprint charges the equipped item’s base reroll price plus access, never a partial payment', () => {
    for (const [unlocked, gold, tokens, success] of [
        [false, 2500, 1, true], [false, 2499, 1, false], [false, 2500, 0, false],
        [true, 2500, 1, true], [true, 2500, 0, true], [true, 2499, 1, false],
    ]) {
        const context = createImprintContext();
        evaluate(context, `forgeUnlocked = ${unlocked}`);
        const target = item({ category: 'Plate', value: 250 });
        const donor = JSON.stringify({ ...target, value: 50, specialBonus: 10 });
        context.player = { equipped: [target], inventory: { equipment: [donor], forgeTokens: tokens }, gold };
        const before = plain(context.player);
        evaluate(context, 'const offer = getEquipmentImprint(0)');
        assert.equal(evaluate(context, 'applyEquipmentImprint(offer)'), success);
        assert.equal(evaluate(context, 'offer.gold'), 2500);
        assert.equal(evaluate(context, 'offer.needsToken'), !unlocked);
        if (success) {
            assert.equal(context.player.gold, 0);
            assert.equal(context.player.inventory.forgeTokens, unlocked ? tokens : 0);
            assert.equal(context.player.inventory.equipment.length, 0);
            assert.equal(target.specialBonus, 10);
        } else {
            assert.deepEqual(plain(context.player), before);
        }
        assert.equal(context.saveCalls, Number(success));
    }
});

test('Imprint cannot spend an unquoted token if Forge access expires before confirmation', () => {
    const context = createImprintContext();
    const target = item({ category: 'Plate' });
    const donor = JSON.stringify({ ...target, specialBonus: 10 });
    context.player = { equipped: [target], gold: 1000, inventory: { equipment: [donor], forgeTokens: 1 } };
    const before = plain(context.player);
    evaluate(context, 'forgeUnlocked = true; const offer = getEquipmentImprint(0); forgeUnlocked = false');
    assert.equal(evaluate(context, 'applyEquipmentImprint(offer)'), false);
    assert.deepEqual(plain(context.player), before);
    assert.equal(context.saveCalls, 0);
});

test('Imprint consumes only the selected drop and upgrades the equipped item in place', () => {
    const context = createImprintContext();
    const target = { ...item({ category: 'Plate', type: 'Armor', attribute: 'Defense', locked: true, value: 123000 }),
        lvl: 100, tier: 15, refineLevel: 31, statRolls: { def: 2 }, stats: [{ def: 3250 }] };
    const donor = JSON.stringify({ ...item({ category: 'Plate' }), tier: 15, specialBonus: 10 });
    const bag = [JSON.stringify(item({ category: 'Ring' })), donor, donor];
    context.player = { equipped: [target], inventory: { equipment: [...bag], guardianCores: 45, forgeTokens: 2 }, gold: 713205219 };
    context.calculateStats = () => {};
    context.playerLoadStats = () => evaluate(context, 'applyEquipmentStats()');
    const before = plain(context.player);
    evaluate(context, 'const offer = getEquipmentImprint(1)');
    assert.equal(evaluate(context, 'applyEquipmentImprint(offer)'), false);
    assert.deepEqual(plain(context.player), before);
    assert.equal(context.saveCalls, 0);
    context.player.gold = 713205300;
    assert.equal(evaluate(context, 'applyEquipmentImprint(offer)'), true);
    assert.equal(context.player.equipped[0], target);
    assert.deepEqual(target, { ...before.equipped[0], specialBonus: 10 });
    assert.equal(evaluate(context, 'getEquippedSpecialBonus("hitRecoil")'), 10);
    assert.equal(evaluate(context, 'applyEquipmentImprint(offer)'), false);
    assert.deepEqual(context.player.inventory, { equipment: [bag[0], donor], guardianCores: 45, forgeTokens: 1 });
    assert.equal(context.player.gold, 80);
    assert.equal(context.saveCalls, 1);
});

test('Imprint requires matching tiers but allows different item levels', () => {
    const context = createImprintContext();
    for (const [sourceTier, targetTier, allowed] of [
        [1, 15, false], [14, 15, false], [15, 14, false], [15, 15, true],
        [undefined, 1, true], [1, undefined, true], [undefined, 2, false],
    ]) {
        const donor = { category: 'Leather', tier: sourceTier, rarity: 'Heirloom', lvl: 85, specialBonus: 3 };
        const target = { category: 'Leather', tier: targetTier, rarity: 'Heirloom', lvl: 100, specialBonus: 1 };
        context.player = { equipped: [target], inventory: { equipment: [JSON.stringify(donor)] } };
        assert.equal(evaluate(context, 'getEquipmentImprint(0) !== null'), allowed, `${sourceTier} → ${targetTier}`);
    }
});

test('Imprint requires the same valid rarity, including for non-Heirloom gear', () => {
    const context = createImprintContext();
    const rarities = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Heirloom'];
    const gear = { category: 'Leather', tier: 15 };
    for (const source of [...rarities, undefined, 'Unknown']) {
        for (const target of [...rarities, undefined, 'Unknown']) {
            const donor = { ...gear, rarity: source, specialBonus: 3 };
            context.player = {
                equipped: [{ ...gear, rarity: target }],
                inventory: { equipment: [JSON.stringify(donor)] },
            };
            const allowed = rarities.includes(source) && source === target;
            assert.equal(evaluate(context, 'getEquipmentImprint(0) !== null'), allowed, `${source} → ${target}`);
        }
    }
});

test('Imprint only accepts an unlocked donor of the same kind with a stronger valid bonus', () => {
    const context = createImprintContext();
    const plate = { category: 'Plate', specialBonus: 7 };
    for (const [donor, target] of [
        [{ ...plate, locked: true }, { category: 'Plate' }],
        [plate, { category: 'Chain' }],
        [plate, { category: 'Plate', specialBonus: 8 }],
        [plate, plate], [plate, null],
        [{ ...plate, specialBonus: 13 }, plate],
        [{ ...plate, specialBonus: '9' }, plate],
        [{ ...plate, slot: 'companionCharm' }, plate],
        [{ category: 'Sword', specialBonus: 7 }, { category: 'Sword' }],
        [{ category: 'Leather', specialBonus: 6 }, { category: 'Leather', specialBonus: 3 }],
    ]) {
        context.player = {
            equipped: target ? [{ rarity: 'Rare', ...target }] : [],
            inventory: { equipment: [JSON.stringify({ rarity: 'Rare', ...donor })] },
        };
        assert.equal(evaluate(context, 'getEquipmentImprint(0)'), null, JSON.stringify([donor, target]));
    }
    const leather = { category: 'Leather', rarity: 'Rare', specialBonus: 1 };
    context.player = { equipped: [leather], gold: 1000, inventory: { forgeTokens: 1, equipment: [JSON.stringify({ ...leather, specialBonus: 6 })] } };
    assert.equal(evaluate(context, 'applyEquipmentImprint(getEquipmentImprint(0))'), true);
    assert.equal(leather.specialBonus, 3);
});

test('Imprint rejects stale confirmations without consuming a different item or saving', () => {
    const context = createImprintContext();
    const tower = { category: 'Tower', rarity: 'Epic' };
    const donor = JSON.stringify({ ...tower, specialBonus: 20 });
    for (const change of [
        p => { p.gold -= 1; },
        p => { p.inventory.forgeTokens = 0; },
        p => p.inventory.equipment.pop(),
        p => { p.inventory.equipment[0] = JSON.stringify({ ...tower, specialBonus: 19 }); },
        p => { p.inventory.equipment[0] = 'invalid'; },
        p => { p.equipped[0] = { ...tower, refineLevel: 8 }; },
        p => { p.equipped[0].specialBonus = 12; },
        p => { p.equipped[0].rarity = 'Legendary'; },
    ]) {
        context.player = { equipped: [{ ...tower }], gold: 1000, inventory: { forgeTokens: 1, equipment: [donor] } };
        context.pending = evaluate(context, 'getEquipmentImprint(0)');
        assert.ok(context.pending);
        change(context.player);
        const before = plain(context.player);
        assert.equal(evaluate(context, 'applyEquipmentImprint(pending)'), false);
        assert.deepEqual(plain(context.player), before);
        assert.equal(context.saveCalls, 0);
    }
});

test('Imprint rejects invalid inventory entries and handles all eight defensive categories', () => {
    const context = createImprintContext();
    const bag = ['broken', null, 'null', '{}'];
    context.player = { equipped: [], inventory: { equipment: bag } };
    for (const index of [-1, 0, 1, 2, 3, 4, '0']) {
        context.index = index;
        assert.equal(evaluate(context, 'getEquipmentImprint(index)'), null);
    }
    for (const [category, specialBonus] of Object.entries({
        Plate: 12, Chain: 50, Leather: 3, Tower: 20, Kite: 15, Buckler: 30, 'Great Helm': 25, 'Horned Helm': 40,
    })) {
        const target = { category, rarity: 'Rare', specialBonus: specialBonus - 1 };
        context.player = { equipped: [target], gold: 1000, inventory: { forgeTokens: 1, equipment: [JSON.stringify({ ...target, specialBonus })] } };
        assert.equal(evaluate(context, 'applyEquipmentImprint(getEquipmentImprint(0))'), true, category);
        assert.equal(target.specialBonus, specialBonus);
        assert.equal(context.player.inventory.equipment.length, 0);
    }
});

test('only worn gear contributes special bonuses and swapping armor removes its old effect', () => {
    const context = createContext();
    context.calculateStats = () => {};
    const plate = { category: 'Plate', specialBonus: 12 };
    const chain = { category: 'Chain', specialBonus: 40 };
    const kite = { category: 'Kite', specialBonus: 10 };
    context.player = { equipped: [plate, kite], inventory: { equipment: [JSON.stringify(chain)] } };
    const bonuses = () => plain(evaluate(context, `applyEquipmentStats();
        ['hitRecoil', 'criticalDefense', 'deflection'].map(getEquippedSpecialBonus)`));

    assert.deepEqual(bonuses(), [12, 0, 10]);
    context.player.equipped[0] = chain;
    assert.deepEqual(bonuses(), [0, 40, 10]);
    context.player.equipped[0] = { category: 'Chain' };
    assert.deepEqual(bonuses(), [0, 0, 10]);
});

test('slot migration grants a Level 100 Heirloom Accessory at the highest unlocked Curse tier', () => {
    const context = createContext();
    context.player = {
        equipped: [],
        inventory: { consumables: [], equipment: [], refineStones: 0 },
        companionCharm: null,
        equipmentSlotVersion: 0,
        maxUnlockedCurseLevel: 9,
    };
    context.dungeon = {
        progress: { floor: 12 },
        settings: { enemyLvlGap: 5, enemyBaseLvl: 1, enemyScaling: 1.3 },
    };
    context.randomizeNum = (min) => Math.round(min);
    context.randomizeDecimal = (min) => min;
    context.clampEquipmentLevel = (level) => level;
    context.clampEquipmentTier = (tier) => tier;
    context.getEquipmentTierFromEnemyScaling = () => 3;
    context.getEnemyScalingFromEquipmentTier = () => 1.3;
    evaluate(context, 'Math.random = () => 0');

    const firstGrant = evaluate(context, 'grantEquipmentSlotMigrationAccessory(true)');
    const secondGrant = evaluate(context, 'grantEquipmentSlotMigrationAccessory(true)');

    assert.equal(firstGrant.slot, 'accessory');
    assert.equal(firstGrant.type, 'Accessory');
    assert.equal(firstGrant.attribute, 'Utility');
    assert.equal(firstGrant.rarity, 'Heirloom');
    assert.equal(firstGrant.lvl, 100);
    assert.equal(firstGrant.tier, 9);
    assert.ok(firstGrant.stats.some((stat) => Object.hasOwn(stat, 'dodge')));
    assert.equal(context.player.equipped.length, 1);
    assert.equal(context.player.inventory.equipment.length, 0);
    assert.equal(context.player.equipmentSlotVersion, 1);
    assert.equal(Object.hasOwn(context.player, 'equipmentSlotNoticeVersion'), false);
    assert.equal(Object.hasOwn(context.player, 'freeAccessoryGrantVersion'), false);
    assert.equal(secondGrant, null);
    assert.equal(context.saveCalls, 1);
});

test('accessory rerolls weight Dodge twice in the stat pool', () => {
    const context = createContext();
    const dodgeEntries = evaluate(
        context,
        "EQUIPMENT_REROLL_STAT_POOLS.utility.filter((stat) => stat === 'dodge').length",
    );

    assert.equal(dodgeEntries, 2);
});

test('accessory rerolls never include Faster Run', () => {
    const context = createContext();
    context.player = {
        equipped: [],
        inventory: { consumables: [], equipment: [], refineStones: 0 },
        companionCharm: null,
    };
    context.dungeon = {
        progress: { floor: 1 },
        settings: { enemyLvlGap: 1, enemyBaseLvl: 1, enemyScaling: 1.1 },
    };
    context.randomizeNum = (min) => Math.round(min);
    context.randomizeDecimal = (min) => min;
    context.clampEquipmentLevel = (level) => level;
    context.clampEquipmentTier = (tier) => tier;
    context.getEquipmentTierFromEnemyScaling = () => 1;
    context.getEnemyScalingFromEquipmentTier = () => 1.1;
    evaluate(context, 'Math.random = () => 0.999');

    const generated = evaluate(context, `createEquipment(false, {
        allowCompanionCharm: false,
        forcedSlot: 'accessory',
        minRarity: 'Rare'
    })`);
    const statKeys = generated.stats.map((stat) => Object.keys(stat)[0]);
    assert.equal(statKeys.includes('fasterRun'), false);
});

test('legacy migration is lossless and keeps a locked duplicate equipped', () => {
    const context = createContext();
    const highValueSword = item({ category: 'Sword', type: 'Weapon', attribute: 'Damage', value: 500 });
    const lockedDagger = item({ category: 'Dagger', type: 'Weapon', attribute: 'Damage', value: 20, locked: true });
    const armor = item({ category: 'Plate', type: 'Armor', attribute: 'Defense', value: 90 });
    const boots = item({ category: 'Boots', type: 'Boots', attribute: 'Defense', value: 70 });
    const shield = item({ category: 'Buckler', type: 'Shield', attribute: 'Defense', value: 80 });

    context.player = {
        equipped: [highValueSword, lockedDagger, armor, boots],
        inventory: { consumables: [], equipment: [JSON.stringify(shield)], refineStones: 0 },
        companionCharm: null,
    };

    const result = evaluate(context, 'normalizePlayerEquipmentSlots()');
    assert.deepEqual(plain(result), { movedToInventory: 1, changed: true, migrated: true });
    assert.equal(Object.hasOwn(context.player, 'equipmentSlotVersion'), false);
    assert.equal(context.player.equipped.length, 3);
    assert.equal(context.player.equipped.find((entry) => entry.slot === 'weapon').category, 'Dagger');
    assert.equal(context.player.equipped.find((entry) => entry.slot === 'body').category, 'Plate');
    assert.equal(context.player.equipped.find((entry) => entry.slot === 'feet').category, 'Boots');

    const inventory = context.player.inventory.equipment.map((entry) => JSON.parse(entry));
    assert.equal(inventory.length, 2);
    assert.ok(inventory.some((entry) => entry.category === 'Sword'));
    assert.ok(inventory.some((entry) => entry.category === 'Buckler' && entry.slot === 'offHand'));
    assert.equal(context.player.equipped.length + inventory.length, 5);
    assert.equal(context.saveCalls, 1);

    const normalizedState = JSON.stringify(context.player);
    const secondResult = evaluate(context, 'normalizePlayerEquipmentSlots()');
    assert.deepEqual(plain(secondResult), { movedToInventory: 0, changed: false, migrated: true });
    assert.equal(JSON.stringify(context.player), normalizedState);
    assert.equal(context.saveCalls, 1);
});

test('an empty legacy equipped object is persisted as an array even without other slot changes', () => {
    const context = createContext();
    context.player = { equipped: {}, inventory: { equipment: [] } };

    assert.deepEqual(plain(evaluate(context, 'normalizePlayerEquipmentSlots()')),
        { movedToInventory: 0, changed: true, migrated: true });
    assert.deepEqual(plain(context.player.equipped), []);
    assert.equal(context.saveCalls, 1);
    assert.deepEqual(plain(evaluate(context, 'normalizePlayerEquipmentSlots()')),
        { movedToInventory: 0, changed: false, migrated: true });
    assert.equal(context.saveCalls, 1);
});

test('Equip Best chooses one best item per slot and preserves locked equipped items', () => {
    const context = createContext();
    const lockedSword = item({ category: 'Sword', type: 'Weapon', attribute: 'Damage', value: 10, locked: true, slot: 'weapon' });
    const strongerAxe = item({ category: 'Axe', type: 'Weapon', attribute: 'Damage', value: 500, slot: 'weapon' });
    const weakArmor = item({ category: 'Leather', type: 'Armor', attribute: 'Defense', value: 20, slot: 'body' });
    const strongArmor = item({ category: 'Plate', type: 'Armor', attribute: 'Defense', value: 200, slot: 'body' });
    const ring = item({ category: 'Ring', type: 'Accessory', attribute: 'Utility', value: 75, slot: 'accessory' });

    context.player = {
        equipped: [lockedSword, weakArmor],
        inventory: {
            consumables: [],
            equipment: [strongerAxe, strongArmor, ring].map((entry) => JSON.stringify(entry)),
            refineStones: 0,
        },
        companionCharm: null,
        preferences: { equipBestUseCustom: false, equipBestPriorities: [] },
    };

    evaluate(context, 'equipBest()');
    assert.deepEqual(
        plain(context.player.equipped.map((entry) => [entry.slot, entry.category])),
        [['weapon', 'Sword'], ['body', 'Plate'], ['accessory', 'Ring']],
    );
    const inventory = context.player.inventory.equipment.map((entry) => JSON.parse(entry));
    assert.ok(inventory.some((entry) => entry.category === 'Axe'));
    assert.ok(inventory.some((entry) => entry.category === 'Leather'));
    assert.equal(context.player.equipped.length + inventory.length, 5);
});

test('custom Equip Best uses normalized weighted stats instead of only the first priority', () => {
    const context = createContext();
    const highHp = item({ category: 'Sword', type: 'Weapon', attribute: 'Damage', value: 100, slot: 'weapon' });
    highHp.stats = [{ hp: 100 }, { vamp: 0 }];
    const balanced = item({ category: 'Axe', type: 'Weapon', attribute: 'Damage', value: 90, slot: 'weapon' });
    balanced.stats = [{ hp: 60 }, { vamp: 10 }];
    const baseline = item({ category: 'Dagger', type: 'Weapon', attribute: 'Damage', value: 80, slot: 'weapon' });
    baseline.stats = [{ hp: 0 }, { vamp: 0 }];

    context.player = {
        equipped: [],
        inventory: {
            consumables: [],
            equipment: [highHp, balanced, baseline].map((entry) => JSON.stringify(entry)),
            refineStones: 0,
        },
        companionCharm: null,
        preferences: {
            equipBestUseCustom: true,
            equipBestPriorities: ['hp', 'vamp'],
            equipBestMinRarity: 'Common',
            equipBestMinTier: 1,
        },
    };

    evaluate(context, 'equipBest()');
    assert.equal(context.player.equipped[0].category, 'Axe');
});

test('Equip Best applies rarity and tier thresholds before scoring candidates', () => {
    const context = createContext();
    const equipped = item({ category: 'Sword', type: 'Weapon', attribute: 'Damage', value: 10, slot: 'weapon' });
    const belowRarity = item({ category: 'Axe', type: 'Weapon', attribute: 'Damage', value: 1000, slot: 'weapon' });
    belowRarity.rarity = 'Rare';
    belowRarity.tier = 10;
    const belowTier = item({ category: 'Dagger', type: 'Weapon', attribute: 'Damage', value: 900, slot: 'weapon' });
    belowTier.rarity = 'Heirloom';
    belowTier.tier = 4;
    const eligible = item({ category: 'Mace', type: 'Weapon', attribute: 'Damage', value: 20, slot: 'weapon' });
    eligible.rarity = 'Epic';
    eligible.tier = 5;

    context.player = {
        equipped: [equipped],
        inventory: {
            consumables: [],
            equipment: [belowRarity, belowTier, eligible].map((entry) => JSON.stringify(entry)),
            refineStones: 0,
        },
        companionCharm: null,
        preferences: {
            equipBestUseCustom: false,
            equipBestPriorities: [],
            equipBestMinRarity: 'Epic',
            equipBestMinTier: 5,
        },
    };

    evaluate(context, 'equipBest()');
    assert.equal(context.player.equipped[0].category, 'Mace');
});

test('Equip Best keeps currently equipped gear when every candidate is below the thresholds', () => {
    const context = createContext();
    const equipped = item({ category: 'Sword', type: 'Weapon', attribute: 'Damage', value: 10, slot: 'weapon' });
    const inventoryItem = item({ category: 'Axe', type: 'Weapon', attribute: 'Damage', value: 1000, slot: 'weapon' });

    context.player = {
        equipped: [equipped],
        inventory: {
            consumables: [],
            equipment: [JSON.stringify(inventoryItem)],
            refineStones: 0,
        },
        companionCharm: null,
        preferences: {
            equipBestUseCustom: true,
            equipBestPriorities: ['hp', 'vamp'],
            equipBestMinRarity: 'Legendary',
            equipBestMinTier: 10,
        },
    };

    evaluate(context, 'equipBest()');
    assert.equal(context.player.equipped[0].category, 'Sword');
    assert.equal(context.player.inventory.equipment.length, 1);
});

test('drop and equip paths use slot availability instead of a generic six-item cap', () => {
    assert.match(equipmentSource, /hasEmptyEquipmentSlotFor\(equipment\)/);
    assert.match(equipmentSource, /hasEmptyEquipmentSlotFor\(item\)/);
    assert.doesNotMatch(equipmentSource, /player\.equipped\.length < 6/);
    assert.doesNotMatch(equipmentSource, /const maxEquippedSlots = 6/);
    assert.match(dungeonSource, /hasCompleteEquipmentLoadout\(\)/);
    assert.doesNotMatch(dungeonSource, /player\.equipped\.length === 6/);
});

test('legacy slot migration runs during application initialization when saveData is available', () => {
    const migrationCall = 'migratePlayerEquipmentSlots();';
    const migrationIndex = mainSource.indexOf(migrationCall);
    const initialPlayerRoutingIndex = mainSource.indexOf('if (player === null)');

    assert.ok(migrationIndex >= 0, 'main.js is missing the startup equipment migration');
    assert.ok(migrationIndex < initialPlayerRoutingIndex, 'equipment migration must run before initial player routing');
    assert.doesNotMatch(
        equipmentSource,
        /if \(typeof player !== 'undefined' && player\) \{\s*normalizePlayerEquipmentSlots\(\);/,
    );
});

test('slot migration gift runs after dungeon load and completes the slot version', () => {
    const dungeonLoadIndex = mainSource.indexOf('initialDungeonLoad();');
    const grantIndex = mainSource.indexOf('grantEquipmentSlotMigrationAccessory(equipmentSlotMigrationNoticePending);');
    const playerStatsIndex = mainSource.indexOf('playerLoadStats();', dungeonLoadIndex);

    assert.ok(dungeonLoadIndex >= 0, 'main.js is missing the initial dungeon load');
    assert.ok(grantIndex > dungeonLoadIndex, 'free Accessory must use the loaded floor and Curse');
    assert.ok(playerStatsIndex > grantIndex, 'player stats must load after equipping the free Accessory');
    assert.doesNotMatch(equipmentSource, /FREE_ACCESSORY_GRANT_VERSION|freeAccessoryGrantVersion/);
    assert.doesNotMatch(mainSource, /FREE_ACCESSORY_GRANT_VERSION|freeAccessoryGrantVersion/);
});

test('migrated players see the inventory notice once while new players skip it', () => {
    assert.match(mainSource, /migration && migration\.migrated/);
    assert.match(mainSource, /openInventory\(\);/);
    assert.match(mainSource, /showEquipmentSlotMigrationNotice\(\);/);
    assert.match(equipmentSource, /player\.equipmentSlotVersion = EQUIPMENT_SLOT_VERSION/);
    assert.doesNotMatch(mainSource, /equipmentSlotNoticeVersion|EQUIPMENT_SLOT_NOTICE_VERSION/);
    assert.doesNotMatch(equipmentSource, /equipmentSlotNoticeVersion|EQUIPMENT_SLOT_NOTICE_VERSION/);
});

test('stat allocation modal closes before entering the dungeon so it cannot erase the migration notice', () => {
    const allocationStart = mainSource.indexOf('const allocationPopup = () => {');
    const confirmStart = mainSource.indexOf('confirm.onclick = function () {', allocationStart);
    const confirmEnd = mainSource.indexOf('reset.onclick = function () {', confirmStart);
    const confirmSource = mainSource.slice(confirmStart, confirmEnd);
    const clearModalIndex = confirmSource.indexOf('defaultModalElement.innerHTML = "";');
    const enterDungeonIndex = confirmSource.indexOf('enterDungeon();');

    assert.ok(confirmStart >= 0 && confirmEnd > confirmStart, 'allocation confirm handler is missing');
    assert.ok(clearModalIndex >= 0, 'allocation modal is not cleared');
    assert.ok(enterDungeonIndex > clearModalIndex, 'allocation modal must be cleared before the migration notice is shown');
    assert.equal(
        confirmSource.indexOf('defaultModalElement.innerHTML = "";', enterDungeonIndex),
        -1,
        'allocation handler must not erase the migration notice after entering the dungeon',
    );
});

test('equipment slot notice is pending only when the slot version requires migration', () => {
    const migrationStateSource = mainSource.split('// Use DOMContentLoaded')[0];
    const context = vm.createContext({
        EQUIPMENT_SLOT_VERSION: 1,
        player: { equipmentSlotVersion: 1 },
        normalizePlayerEquipmentSlots: () => ({ movedToInventory: 0, changed: false, migrated: false }),
    });
    vm.runInContext(migrationStateSource, context);

    evaluate(context, 'migratePlayerEquipmentSlots()');
    assert.equal(evaluate(context, 'equipmentSlotMigrationNoticePending'), false);

    context.player = { equipmentSlotVersion: 0 };
    context.normalizePlayerEquipmentSlots = () => ({ movedToInventory: 0, changed: true, migrated: true });
    evaluate(context, 'migratePlayerEquipmentSlots()');
    assert.equal(evaluate(context, 'equipmentSlotMigrationNoticePending'), true);
});

test('every locale translates the equipment bonuses and preserves their placeholders', () => {
    const locales = path.join(root, 'assets/locales');
    const english = JSON.parse(fs.readFileSync(path.join(locales, 'en.json'), 'utf8'));
    const check = (translation, original, label) => {
        if (typeof original === 'string') {
            assert.equal(typeof translation, 'string', label);
            assert.ok(translation.trim(), label);
            const placeholders = (str) => (str.match(/\{\w+\}/g) || []).sort();
            assert.deepEqual(placeholders(translation), placeholders(original), label);
            return;
        }
        assert.ok(translation, label);
        assert.deepEqual(Object.keys(translation).sort(), Object.keys(original).sort(), label);
        for (const key of Object.keys(original)) {
            check(translation[key], original[key], `${label}.${key}`);
        }
    };
    for (const file of fs.readdirSync(locales).filter((name) => name.endsWith('.json'))) {
        const locale = JSON.parse(fs.readFileSync(path.join(locales, file), 'utf8'));
        for (const key of ['equipment-special', 'equipment-proc', 'imprint', 'imprint-warning',
            'imprint-matches', 'imprint-count', 'imprint-preview', 'imprint-consume',
            'imprint-keep', 'imprint-loss', 'imprint-empty']) {
            check(locale[key], english[key], `${file} ${key}`);
        }
    }
});

test('every locale includes slot labels and accessory item names', () => {
    const localeDirectory = path.join(root, 'assets/locales');
    const localeFiles = fs.readdirSync(localeDirectory).filter((file) => file.endsWith('.json'));
    const slotKeys = ['weapon', 'offHand', 'head', 'body', 'feet', 'accessory'];
    const accessoryNames = ['ring', 'amulet', 'talisman'];

    for (const file of localeFiles) {
        const locale = JSON.parse(fs.readFileSync(path.join(localeDirectory, file), 'utf8'));
        assert.ok(locale['equipment-slot'], `${file} is missing equipment-slot`);
        assert.ok(locale['empty-slot'], `${file} is missing empty-slot`);
        assert.ok(locale['equipment-slots-update-title'], `${file} is missing equipment-slots-update-title`);
        assert.ok(locale['equipment-slots-update-message'], `${file} is missing equipment-slots-update-message`);
        assert.ok(locale['equipment-slots-update-gift'], `${file} is missing equipment-slots-update-gift`);
        for (const slotKey of slotKeys) {
            assert.ok(locale['equipment-slot'][slotKey], `${file} is missing equipment-slot.${slotKey}`);
        }
        for (const itemName of accessoryNames) {
            assert.ok(locale['equipment-names'][itemName], `${file} is missing equipment-names.${itemName}`);
            if (locale['equipment-genders']) {
                assert.ok(locale['equipment-genders'][itemName], `${file} is missing equipment-genders.${itemName}`);
            }
        }
    }
});
