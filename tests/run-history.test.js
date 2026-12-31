const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const source = name => fs.readFileSync(path.join(root, 'assets/js', name + '.js'), 'utf8');
const combat = source('combat');
const slice = (from, to) => combat.slice(combat.indexOf(from), combat.indexOf(to, combat.indexOf(from)));

function setup(storage = new Map()) {
    const context = vm.createContext({
        localStorage: {
            getItem: key => storage.get(key),
            setItem: (key, value) => storage.set(key, value),
        },
        player: { name: 'PrivateHero', selectedClass: 'Scout', lvl: 23, selectedCurseLevel: 3,
            stats: { hp: 0 }, deaths: 0, hardcore: true },
        enemy: { id: 26, name: 'CustomEnemy', stats: { hp: 5 } },
        dungeon: { progress: { floor: 9, room: 3 }, statistics: { runtime: 804, kills: 18, goldEarned: 9500 }, status: {} },
        activeCompanion: { name: 'PrivatePet', nameKey: 'companion-wolf-pup', isActive: true },
        companionTypes: [{ nameKey: 'companion-wolf-pup' }],
        endCombat() {}, addCombatLog() {}, updateCombatLog() {}, t: key => key,
    });
    const run = text => vm.runInContext(text, context);
    run(source('run-history'));
    run(slice('let pendingRunSummary =', 'const SPECIAL_ABILITY_TRANSLATIONS'));
    run(slice('const resolvePlayerDeath =', 'const hpValidation ='));
    run(slice('const handleSpecialBossVictory =', 'const hasSellableCombatLoot ='));
    return { run, context, storage };
}

function menuHarness() {
    const { run, context, storage } = setup();
    const requests = [];
    const icon = {};
    const button = { disabled: false, querySelector: () => icon };
    const menu = {
        style: { display: 'flex' },
        addEventListener(type, handler) { this[type] = handler; },
        removeEventListener(type, handler) { if (this[type] === handler) delete this[type]; },
    };
    context.sfxDeny = { play() {} };
    context.menuModalElement = menu;
    context.document = {
        getElementById: () => button,
        createElement: tag => { assert.equal(tag, 'script'); return { remove() {} }; },
        head: { appendChild: script => requests.push(script) },
    };
    return { run, context, storage, requests, button, menu };
}

test('runs are recorded synchronously but only the first history click requests the view', async () => {
    const { run, context, storage, requests } = menuHarness();
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /run-history-view\.js/);
    assert.equal(run('typeof deepestRun'), 'undefined');
    run('resolvePlayerDeath()');
    assert.equal(JSON.parse(storage.get('runHistory'))[0].result, 'defeat');
    assert.equal(requests.length, 0);
    const first = run('openRunHistory()');
    const second = run('openRunHistory()');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].src, './assets/js/run-history-view.js');
    let opened = 0;
    context.showRunHistory = () => opened++;
    requests[0].onload();
    await Promise.all([first, second]);
    assert.equal(opened, 1);
    await run('openRunHistory()');
    assert.equal(opened, 2);
    assert.equal(requests.length, 1);
});

test('a late history load cannot replace a different menu or a reopened one', async () => {
    for (const action of ['hide', 'replace', 'navigate']) {
        const { run, context, requests, menu } = menuHarness();
        const pending = run('openRunHistory()');
        if (action === 'hide') menu.style.display = 'none';
        if (action === 'replace') context.document.getElementById = () => ({});
        if (action === 'navigate') menu.click();
        let opened = 0;
        context.showRunHistory = () => opened++;
        requests[0].onload();
        await pending;
        assert.equal(opened, 0, action);
    }
});

test('a failed view request keeps the menu usable and retries without losing runs', async () => {
    const { run, context, requests, button } = menuHarness();
    const pending = run('openRunHistory()');
    run('resolvePlayerDeath()');
    requests[0].onerror();
    await pending;
    assert.equal(button.disabled, false);
    assert.match(button.querySelector('i').className, /rotate-right/);
    const retry = run('openRunHistory()');
    assert.equal(requests.length, 2);
    let result;
    context.showRunHistory = () => { result = run('readRunHistory()[0].result'); };
    requests[1].onload();
    await retry;
    assert.equal(result, 'defeat');
});

test('death records a private snapshot at resolution, not on subsequent summary views', () => {
    const { run, storage } = setup();
    run('resolvePlayerDeath(); createRunSummary(); createRunSummary()');
    assert.equal(storage.size, 1);
    const raw = storage.get('runHistory');
    assert.doesNotMatch(raw, /Private|CustomEnemy|playerName/);
    const [entry] = JSON.parse(raw);
    assert.equal(JSON.parse(raw).length, 1);
    assert.equal(entry.result, 'defeat');
    assert.equal(entry.enemyId, 26);
    assert.equal(entry.goldEarned, 9500);
    assert.equal(entry.floor, 9);
    assert.equal(entry.room, 3);
    assert.equal(entry.companionKey, 'companion-wolf-pup');
    assert.equal(entry.hardcore, true);
});

test('defeat stops the run before saving so a later summary still matches history', () => {
    const { run, context } = setup();
    const active = new Set([1, 2]);
    let timersAtSave;
    Object.assign(context, {
        dungeonTimer: 1, playTimer: 2,
        clearInterval: id => active.delete(id),
        saveData() { timersAtSave = active.size; },
    });

    run('resolvePlayerDeath()');
    if (active.has(2)) context.dungeon.statistics.runtime++;
    assert.equal(run('createRunSummary().runtime'), run('readRunHistory()[0].runtime'));
    assert.equal(timersAtSave, 0);
    assert.equal(context.playTimer, null);
    assert.equal(context.dungeonTimer, null);
});

test('Monarch victories survive reload, newest first, capped at ten independent runs', () => {
    const { run, storage } = setup();
    for (let floor = 1; floor <= 12; floor++) {
        run(`dungeon.progress.floor = ${floor}; handleSpecialBossVictory()`);
    }
    const entries = setup(storage).run('readRunHistory()');
    assert.deepEqual(Array.from(entries, e => e.floor), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    assert.ok(entries.every(e => e.result === 'victory' && e.enemyId === null));
});

test('records the lethal affix only when it inflicted the finishing damage', () => {
    for (const cause of ['volatile', 'thorned', null]) {
        const { run, context } = setup();
        context.applyVolatileDeath = () => { context.player.stats.hp = 0; };
        run(slice('const hpValidation =', '// ========== Attack Functions'));
        if (cause === 'volatile') run('player.stats.hp = 1; enemy.stats.hp = 0; hpValidation()');
        else if (cause === 'thorned') run("hpValidation('thorned')");
        else run('hpValidation()');
        assert.equal(run('readRunHistory()[0].cause'), cause);
    }
});

test('only confirmed abandonment records a run before reset, never a save import', () => {
    const main = source('main');
    const confirm = main.slice(main.indexOf('quit.onclick = function'), main.indexOf('cancel.onclick = function', main.indexOf('quit.onclick = function')));
    const { run, context } = setup();
    const stub = { style: {} };
    Object.assign(context, {
        quit: {}, sfxConfirm: { play() {} }, setVillageMusic() {}, bgmDungeon: { stop() {} },
        document: { querySelector: () => stub }, menuModalElement: stub, defaultModalElement: stub,
        runLoad() {}, clearInterval() {}, dungeonTimer: 1, playTimer: 2,
        progressReset() { context.dungeon.progress.floor = 1; },
    });
    run(confirm);
    assert.equal(run('readRunHistory().length'), 0);
    run('quit.onclick()');
    const [entry] = run('readRunHistory()');
    assert.equal(entry.result, 'abandoned');
    assert.equal(entry.floor, 9);
    assert.doesNotMatch(main.slice(main.indexOf('const progressReset ='), main.indexOf('const hideEndgameScreen =')), /recordRunHistory/);
});

test('deepest completed run wins by floor then room, with the newest first on ties', () => {
    const { run } = setup();
    run(source('run-history-view'));
    assert.equal(run('typeof deepestRun'), 'function');
    run(`const runs = [
        { result: 'abandoned', floor: 40, room: 1 },
        { result: 'defeat', floor: 28, room: 4 },
        { result: 'victory', floor: 29, room: 3 },
        { result: 'defeat', floor: 29, room: 3 },
        { result: 'defeat', floor: 29, room: 2 },
    ]`);
    assert.ok(run('deepestRun(runs) === runs[2]'));
    assert.equal(run('deepestRun([runs[0]])'), null);
});

test('the menu opens history and sharing uses only the selected, validated snapshot', () => {
    const { run, context, storage } = setup();
    const main = source('main');
    assert.ok(main.includes('id="run-history-menu"'));
    assert.ok(main.includes('historyMenu.onclick = openRunHistory'));
    assert.ok(fs.readFileSync(path.join(root, 'index.html'), 'utf8').includes('assets/js/run-history.js'));
    run('resolvePlayerDeath()');
    const raw = JSON.parse(storage.get('runHistory'));
    Object.assign(raw[0], { playerName: 'SecretHero', companionKey: 'custom-field', enemyName: 'SecretEnemy' });
    storage.set('runHistory', JSON.stringify([null, { result: 'defeat', floor: -1 }, ...raw]));
    context.player.lvl = 1;
    context.dungeon.progress.floor = 1;
    const entries = run('readRunHistory()');
    assert.equal(entries.length, 1);
    assert.equal(entries[0].companionKey, null);
    assert.doesNotMatch(JSON.stringify(entries), /Secret|custom-field/);
    context.t = (key, vars) => vars ? `${key} ${vars.floor}` : key;
    run(source('share-run'));
    const { text } = run('runShareCard(readRunHistory()[0])');
    assert.match(text, /floor-count 9/);
    assert.match(text, /level: 23/);
    assert.doesNotMatch(text, /Private|Secret|custom-field/);
});

test('localized results use canonical enemy IDs and never custom names', () => {
    const { run, context } = setup();
    run(source('run-history-view'));
    const dir = path.join(root, 'assets/locales');
    context.enemyData = { 26: {} };
    context.getEnemyTranslatedName = () => 'Mimic';
    for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.json'))) {
        const labels = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        for (const suffix of ['', '-empty', '-deepest', '-victory', '-defeat', '-abandoned']) {
            assert.ok(labels['run-history' + suffix], `${file}: run-history${suffix}`);
        }
        context.t = (key, vars) => key.startsWith('affix-names.') ? labels['affix-names'].volatile
            : labels[key].replace('{enemy}', vars.enemy);
        const value = run("runHistoryOutcome({ result: 'defeat', cause: 'volatile', enemyId: 26 })");
        assert.ok(value.includes('Mimic') && value.includes(labels['affix-names'].volatile), file);
    }
});

test('broken or unavailable history storage never blocks combat or rewrites player saves', () => {
    const { run, context, storage } = setup(new Map([['runHistory', '{'], ['playerData', 'original']]));
    assert.equal(run('readRunHistory().length'), 0);
    run('resolvePlayerDeath()');
    assert.equal(run('readRunHistory().length'), 1);
    assert.equal(storage.get('playerData'), 'original');
    context.localStorage = {
        getItem() { return '[]'; },
        setItem() { throw new Error('quota'); },
    };
    run('handleSpecialBossVictory()');
    assert.ok(run('runSummaryReadyInCombat'));
    assert.equal(run('readRunHistory().length'), 0);
});

test('an immediate reload cannot replay the last combat after history recorded a defeat', () => {
    const { run, context } = setup();
    const checkpoints = [];
    context.player.inCombat = true;
    context.endCombat = () => { context.player.inCombat = false; };
    context.saveData = () => checkpoints.push([context.player.stats.hp, context.player.inCombat, context.player.deaths]);
    run('resolvePlayerDeath()');
    assert.deepEqual(checkpoints, [[0, false, 1]]);
});

test('a failed history read cannot replace the existing list with one entry', () => {
    const { run, context, storage } = setup();
    run('resolvePlayerDeath()');
    const original = storage.get('runHistory');
    context.localStorage.getItem = () => { throw new Error('unavailable'); };
    run('handleSpecialBossVictory()');
    assert.ok(storage.get('runHistory') === original);
});
