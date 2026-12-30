const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/equipment.js'), 'utf8');

function drop({
    autoMode = true, autoEquipBest = true, locked = false, autoSellRarity = 'none',
    autoSellBelowLevel = 0, keepImprintUpgrades, condition = 'combat', rarity = 'Rare',
    dropLocked = false, equipped = {}, loot = {},
} = {}) {
    const weapon = value => ({
        category: 'Sword', type: 'Weapon', attribute: 'Damage', slot: 'weapon',
        rarity: 'Rare', lvl: 10, tier: 1, stats: [], value, icon: '', locked: false,
    });
    const old = { ...weapon(10), locked, ...equipped };
    const context = vm.createContext({
        player: { inventory: { equipment: [] }, equipped: [old], gold: 0 },
        autoMode, autoEquipBest, autoSellRarity, autoSellBelowLevel, keepImprintUpgrades,
        MAX_EQUIPMENT_LEVEL: 100,
        enemy: { id: 'test', name: 'Test' },
        getDisplayEnemyName: () => 'Test',
        saveData() {}, playerLoadStats() {}, checkInventoryLimit() {},
        addCombatLog(html) { context.log = html; },
        addDungeonLog(html) { context.log = html; },
        t: key => key, nFormatter: String,
        dropped: { ...weapon(100), rarity, locked: dropLocked, ...loot },
    });
    vm.runInContext(source.replace('const createEquipment =', 'let createEquipment ='), context);
    vm.runInContext('createEquipment = () => dropped;', context);
    context.result = vm.runInContext('createEquipmentPrint(' + JSON.stringify(condition) + ')', context);
    return context;
}

for (const condition of ['combat', 'dungeon']) {
    test('auto-equip upgrades a ' + condition + ' drop and updates its sale location', () => {
        const { player, result } = drop({ condition });
        assert.equal(player.equipped[0].value, 100);
        assert.equal(JSON.parse(player.inventory.equipment[0]).value, 10);
        assert.equal(result.placement, 'equipped');
        assert.equal(result.index, 0);
        assert.equal(result.item, player.equipped[0]);
        assert.equal(result.serialized, JSON.stringify(result.item));
    });
}

for (const options of [{ autoMode: false }, { autoEquipBest: false }, { locked: true }]) {
    test('auto-equip respects ' + JSON.stringify(options), () => {
        const { player, result } = drop(options);
        assert.equal(player.equipped[0].value, 10);
        assert.equal(result.placement, 'inventory');
        assert.equal(JSON.parse(player.inventory.equipment[result.index]).value, 100);
    });
}

const leather = { category: 'Leather', slot: 'body', type: 'Armor', attribute: 'Defense' };
const imprintDrop = {
    equipped: { ...leather, specialBonus: 1, locked: true },
    loot: { ...leather, specialBonus: 3 },
    autoSellRarity: 'all',
};

test('keeping Imprint upgrades overrides all, rarity and level sales without locking or spending', () => {
    for (const condition of ['combat', 'dungeon']) {
        for (const rule of [{}, { autoSellRarity: 'Epic' }, { autoSellRarity: 'none', autoSellBelowLevel: 20 }]) {
            const { result, player } = drop({ ...imprintDrop, ...rule, condition, keepImprintUpgrades: true });
            assert.notEqual(result.autoSold, true);
            assert.equal(player.gold, 0);
            assert.equal(player.equipped[0].specialBonus, 1);
            const donor = JSON.parse(player.inventory.equipment[0]);
            assert.equal(donor.specialBonus, 3);
            assert.equal(donor.locked, false);
        }
    }
});

test('auto-sell keeps its normal rules unless an enabled Imprint match improves the bonus', () => {
    for (const keepImprintUpgrades of [undefined, false]) {
        assert.equal(drop({ ...imprintDrop, keepImprintUpgrades }).result.autoSold, true);
    }
    for (const change of [{ tier: 2 }, { rarity: 'Epic' }, { category: 'Plate', specialBonus: 8 },
        { specialBonus: 1 }, { specialBonus: 0 }, { specialBonus: undefined }]) {
        const loot = { ...imprintDrop.loot, ...change };
        assert.equal(drop({ ...imprintDrop, loot, keepImprintUpgrades: true }).result.autoSold, true);
    }
});

test('only usable donors show the Imprint stamp in the loot log, even outside Auto Mode', () => {
    for (const condition of ['combat', 'dungeon']) {
        const options = { ...imprintDrop, condition };
        assert.match(drop({ ...options, autoMode: false }).log, /fa-stamp/);
        assert.match(drop({ ...options, keepImprintUpgrades: true }).log, /fa-stamp/);
        assert.doesNotMatch(drop(options).log, /fa-stamp/);
        assert.doesNotMatch(drop({ ...options, dropLocked: true }).log, /fa-stamp/);
        const equipped = { ...options.equipped, locked: false };
        const upgraded = drop({ ...options, equipped, keepImprintUpgrades: true });
        assert.equal(upgraded.result.placement, 'equipped');
        assert.doesNotMatch(upgraded.log, /fa-stamp/);
    }
});

test('auto-sell processes excluded equipment before auto-equip', () => {
    const { player, result } = drop({ autoSellRarity: 'Epic' });
    assert.equal(result.autoSold, true);
    assert.equal(player.equipped[0].value, 10);
    assert.equal(player.inventory.equipment.length, 0);
    assert.ok(player.gold > 0);
});

for (const condition of ['combat', 'dungeon']) {
    for (const rarity of ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Heirloom']) {
        test(`auto-sell All sells ${rarity} ${condition} drops`, () => {
            const { player, result } = drop({ autoSellRarity: 'all', rarity, condition });
            assert.equal(result.autoSold, true);
            assert.equal(player.equipped[0].value, 10);
            assert.equal(player.inventory.equipment.length, 0);
            assert.ok(player.gold > 0);
        });
    }
}

for (const options of [{ autoMode: false }, { dropLocked: true }]) {
    test('auto-sell All respects ' + JSON.stringify(options), () => {
        const { player, result } = drop({ autoSellRarity: 'all', rarity: 'Heirloom', ...options });
        assert.notEqual(result.autoSold, true);
        assert.equal(player.gold, 0);
    });
}

test('auto-sell Heirloom threshold still keeps Heirloom drops', () => {
    const { player, result } = drop({ autoSellRarity: 'Heirloom', rarity: 'Heirloom' });
    assert.notEqual(result.autoSold, true);
    assert.equal(player.gold, 0);
});
