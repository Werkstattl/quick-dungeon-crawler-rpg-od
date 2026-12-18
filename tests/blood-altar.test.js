const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../assets/js/dungeon.js'), 'utf8');

function setup() {
    const ctx = vm.createContext({document: { querySelector: () => ({addEventListener() {}}) }, autoMode: false,
        saveData() {}, randomizeNum: () => 1, t: key => key, sfxConfirm: {play() {}}});
    const run = script => vm.runInContext(script, ctx);
    run(source.replace('const addDungeonLog =', 'const originalLog ='));
    run(`const addDungeonLog = () => {};
        const player = { stats: {hp: 600, hpMax: 1000} };
        const calculateStats = () => { player.stats.hpMax = 1000 - 10 * (dungeon.floorBuffs.altarCost || 0); };
        const playerLoadStats = calculateStats;`);
    return run;
}

test('one roll per eligible first room, three full floors between altars', () => {
    const run = setup();
    const roll = floor => run(`dungeon.progress.floor = ${floor}; rollFloorEncounter()`);
    for (const floor of [1,5,6,8,10,11,13,15,20]) assert.equal(roll(floor), '');
    assert.equal(roll(2), 'bloodAltar');
    run('dungeon.specialEvents.pendingEncounter = ""');
    for (const floor of [2,3,4]) assert.equal(roll(floor), '');
    run('dungeon.progress.room = 2');
    assert.equal(roll(7), '');
    run('dungeon.progress.room = 1; randomizeNum = () => 11');
    assert.equal(roll(7), '');
    run('randomizeNum = (_, max) => Math.min(10, max)');
    assert.equal(roll(7), '');
    assert.equal(roll(9), 'bloodAltar');
});
for (const [cost, atk] of [[20,15], [35,25], [0,0]]) {
    test(`altar ${cost}: preserve HP ratio, consume once and expire`, () => {
        const run = setup();
        run(`dungeon.progress.floor = 2; rollFloorEncounter();
            dungeon = JSON.parse(JSON.stringify(dungeon));
            dungeon.status.event = true; currentEvent = 'bloodAltar';
            resolveBloodAltar(${cost}); resolveBloodAltar(35)`);
        assert.equal(run('player.stats.hp'), 600 - 6 * cost);
        assert.equal(run('dungeon.floorBuffs.atk'), atk);
        assert.equal(run('rollFloorEncounter()'), '');
        run('dungeon.progress.floor++; clearFloorBuffs()');
        assert.equal(run('player.stats.hp'), 600);
        assert.equal(run('dungeon.floorBuffs.atk'), 0);
    });
}

test('auto mode never sacrifices HP', () => {
    const run = setup();
    run('autoMode = true; dungeon.progress.floor = 2; rollFloorEncounter(); openBloodAltar()');
    assert.equal(run('player.stats.hpMax'), 1000);
    assert.equal(run('dungeon.status.event'), false);
    assert.equal(run('rollFloorEncounter()'), '');
});
