'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = name => fs.readFileSync(path.join(__dirname, '../assets/js', name + '.js'), 'utf8');
const combat = source('combat');
const main = source('main');
const slice = (text, start, end) => text.slice(text.indexOf(start), text.indexOf(end, text.indexOf(start)));

function game(condition, drop, checkpoint) {
    const saves = [];
    const noop = () => {};
    const audio = { play: noop };
    const state = checkpoint || {
        dungeon: { initialized: true, status: { event: true }, progress: { floor: 3, room: 5, roomLimit: 5 }, statistics: { kills: 0 } },
        player: { inCombat: true, stats: { hp: 40, hpMax: 100 }, kills: 0, gold: 0, xp: 0, equipped: [] },
        enemy: { condition, lvl: 12, stats: { hp: 0 }, rewards: { gold: 7, exp: 10, drop } },
    };
    const ctx = vm.createContext({
        ...structuredClone(state), saves, console, enemyDead: false, latestCombatLoot: null,
        STORAGE_KEYS: { player: 'player', dungeon: 'dungeon', enemy: 'enemy' },
        localStorage: { getItem: () => null }, document: { querySelector: () => ({ style: {} }) },
        combatPanel: { style: {} }, combatBacklog: [], combatSeconds: 0, activeCompanion: null,
        sfxConfirm: audio, bgmDungeon: audio, sfxSell: audio, t: String, nFormatter: String,
        applyForgeMembershipGoldBonus: Number, getDisplayEnemyName: noop, addCombatLog: noop,
        applyVolatileDeath: noop, playerLoadStats: noop, autoClaim: noop, updateCombatLog: noop,
        clearFloorBuffs: noop, addDungeonLog: noop, runLoad: noop, initCompanions: noop,
        initialDungeonLoad: noop, hasSavedDefeat: () => false, restoreSavedCombatState: () => false,
        grantEquipmentSlotMigrationAccessory: noop, equipmentSlotMigrationNoticePending: false,
        addNewRunIntroLog: noop, showEquipmentSlotMigrationNotice: noop,
    });
    const run = script => vm.runInContext(script, ctx);
    run(`
        let snapshot = {}, companions = 0;
        function safeSave(key, value) {
            snapshot[key] = JSON.parse(JSON.stringify(value));
            if (key === 'player') saves.push({ ...snapshot });
            return true;
        }
        function endCombat() { player.inCombat = false; }
        function playerExpGain() { player.xp += enemy.rewards.exp; }
        function findCompanionAfterCombat() { companions++; }
        function incrementRoom() { dungeon.progress.floor++; dungeon.progress.room = 1; saveData(); }
        function createEquipmentPrint() {
            const item = { value: 5 };
            player.equipped.push(item);
            saveData(); // receiveEquipment saves before healing and endCombat
            return { item, placement: 'equipped', index: 0 };
        }
    `);
    run(slice(main, 'const enterDungeon =', 'const maybeUnlockNextCurseLevel ='));
    run(slice(combat, 'const hpValidation =', '// ========== Attack Functions'));
    run(slice(combat, 'const handleClaimButtonClick =', 'const handleRunSummaryButtonClick ='));
    run(slice(combat, 'const hasSellableCombatLoot =', 'const bindSellLootButton ='));
    return { run, saves };
}

for (const drop of [false, true]) {
    test(`victory persists complete rewards before and after claim (drop: ${drop})`, () => {
        const { run, saves } = game(null, drop);
        run('hpValidation()');
        assert.equal(saves.length, 1);
        const { player, dungeon } = saves[0];
        assert.equal(player.inCombat, false);
        assert.deepEqual([player.kills, dungeon.statistics.kills, player.gold, player.xp, player.stats.hp, player.equipped.length],
            [1, 1, 7, 10, 60, Number(drop)]);
        run('handleClaimButtonClick(); handleClaimButtonClick()');
        assert.equal(saves.at(-1).dungeon.status.event, false);
        assert.equal(run('companions'), 1);
    });
}

test('Continue finishes an unclaimed guardian once, without replaying rewards', () => {
    const battle = game('guardian', true);
    battle.run('hpValidation(); saveData()');
    const won = battle.saves.at(-1);
    const resumed = game(null, false, won);
    resumed.run('enterDungeon()');
    assert.equal(resumed.run('dungeon.progress.floor'), 4);
    assert.equal(resumed.run('companions'), 1);
    const claimed = resumed.saves.at(-1);
    assert.equal(claimed.dungeon.progress.room, 1);
    const again = game(null, false, claimed);
    again.run('enterDungeon()');
    assert.equal(again.run('dungeon.progress.floor'), 4);
    assert.equal(again.run('companions'), 0);
    assert.deepEqual(JSON.parse(again.run('JSON.stringify(player)')), structuredClone(won.player));
});

test('a stale guardian claim cannot move a different floor or room', () => {
    const battle = game('guardian', false);
    battle.run('hpValidation()');
    const won = battle.saves.at(-1);
    for (const [floor, room] of [[4, 5], [3, 1]]) {
        Object.assign(won.dungeon.progress, { floor, room });
        const resumed = game(null, false, won);
        resumed.run('enterDungeon()');
        assert.equal(resumed.run('dungeon.progress.floor'), floor);
        assert.equal(resumed.run('companions'), 0);
        assert.equal(resumed.run('dungeon.pendingGuardianClaim'), undefined);
    }
});

test('guardian sale and a late auto-claim save one advancement and one payout', () => {
    const { run, saves } = game('guardian', true);
    run('hpValidation(); sellLatestCombatLoot(); handleClaimButtonClick()');
    const sold = saves.at(-1);
    assert.equal(sold.player.gold, 12);
    assert.equal(sold.player.equipped.length, 0);
    assert.equal(sold.dungeon.progress.floor, 4);
    assert.equal(run('companions'), 1);
    assert.equal(saves.length, 2);
});
