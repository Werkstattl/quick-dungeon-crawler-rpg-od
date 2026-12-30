const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const autoModeSource = fs.readFileSync(path.join(root, 'assets/js/automode.js'), 'utf8');
const dungeonSource = fs.readFileSync(path.join(root, 'assets/js/dungeon.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'assets/js/main.js'), 'utf8');
const playerSource = fs.readFileSync(path.join(root, 'assets/js/player.js'), 'utf8');
const combatSource = fs.readFileSync(path.join(root, 'assets/js/combat.js'), 'utf8');

const createElement = () => {
    const classes = new Set();
    return {
        style: {},
        attributes: {},
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
            contains: name => classes.has(name),
        },
        setAttribute(name, value) { this.attributes[name] = value; },
        removeAttribute(name) { delete this.attributes[name]; },
        addEventListener() {},
        appendChild() {},
        querySelectorAll: () => [],
    };
};

function setup({ stopFloor = '3', floor = 2, room = 5, enabled = true, stopVillage = null, skipVillage = null, engage = true } = {}) {
    const storage = new Map([
        ['autoModePermanentUnlocked', 'true'],
        ['autoModeBtnVisible', 'true'],
        ['autoMode', String(enabled)],
        ['autoStopFloor', stopFloor],
        ['autoStopVillage', stopVillage],
        ['autoSkipVillage', skipVillage],
        ['autoEngage', String(engage)],
    ]);
    const elements = new Map();
    const pending = [];
    let clicks = 0;
    let attacks = 0;
    const context = vm.createContext({
        document: {
            createElement,
            querySelector(selector) {
                if (!elements.has(selector)) elements.set(selector, createElement());
                return elements.get(selector);
            },
            querySelectorAll: () => [],
        },
        localStorage: {
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, String(value)),
        },
        window: { maybeAutoAttack: () => attacks++, getComputedStyle: element => element.style },
        player: { stats: { hp: 100, hpMax: 100 } },
        playerLoadStats() {},
        saveData() {},
        nFormatter: String,
        inventoryOpen: false,
        sfxPause: { play() {} },
        sfxUnpause: { play() {} },
        sfxConfirm: { play() {} },
        setVillageMusic() {},
        sfxOpen: { play() {} },
        t: key => key,
        checkInventoryLimit: () => true,
        setTimeout: callback => pending.push(callback),
    });
    vm.runInContext(autoModeSource, context);
    vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/progression.js'), 'utf8'), context);
    vm.runInContext(dungeonSource, context);
    vm.runInContext(playerSource.slice(
        playerSource.indexOf('const continueExploring ='),
        playerSource.indexOf('const clickLevelUpStatOption ='),
    ), context);
    vm.runInContext(`
        dungeon.progress.floor = ${floor};
        dungeon.progress.room = ${room};
        dungeon.floorBuffs.currentFloor = ${floor};
        dungeon.status.paused = false;
        dungeon.status.exploring = true;
    `, context);
    for (const selector of ['#choice1', '#choice2', '#battleButton']) {
        context.document.querySelector(selector).click = () => clicks++;
    }
    return {
        context, storage, elements, pending,
        run: code => vm.runInContext(code, context),
        flush: () => pending.splice(0).forEach(callback => callback()),
        clicks: () => clicks,
        attacks: () => attacks,
    };
}

test('reaching the selected floor disables Auto Mode and pauses exploration', () => {
    const game = setup();
    game.run('autoConfirm(); autoDecline(); autoClaim(); incrementRoom()');

    assert.equal(game.run('dungeon.progress.floor'), 3);
    assert.equal(game.run('dungeon.progress.room'), 1);
    assert.equal(game.run('dungeon.status.paused'), true);
    assert.equal(game.run('dungeon.status.exploring'), false);
    assert.equal(game.storage.get('autoMode'), 'false');
    for (const selector of ['#auto-mode-btn', '#combat-auto-mode-btn']) {
        assert.equal(game.elements.get(selector).classList.contains('active'), false);
        assert.equal(game.elements.get(selector).attributes['aria-pressed'], 'false');
    }
    game.flush();
    assert.equal(game.clicks(), 0, 'queued automatic choices and loot claims must be cancelled');
});

test('earlier floors and room changes continue normally', () => {
    const game = setup({ stopFloor: '4', room: 4 });
    game.run('incrementRoom()');
    assert.equal(game.run('dungeon.progress.floor'), 2);
    assert.equal(game.run('autoMode'), true);
    game.run('incrementRoom()');
    assert.equal(game.run('dungeon.progress.floor'), 3);
    assert.equal(game.run('autoMode'), true);
    assert.equal(game.run('dungeon.status.exploring'), true);
});

test('a new run clears active Auto Mode and allows it to be enabled again', () => {
    for (const fromDeath of [false, true]) {
        const game = setup({ stopFloor: '9', floor: 4 });
        Object.assign(game.context, {
            combatBacklog: [],
            clampCurseLevel: value => value,
            getEnemyScalingFromCurseLevel: () => 1,
            saveCompanions() {},
            saveData() {},
        });
        vm.runInContext(mainSource.slice(
            mainSource.indexOf('const progressReset ='),
            mainSource.indexOf('const hideEndgameScreen ='),
        ), game.context);
        game.run(`autoConfirm(); autoClaim(); progressReset(${fromDeath})`);

        assert.equal(game.run('autoMode'), false);
        assert.equal(game.storage.get('autoMode'), 'false');
        assert.equal(game.run('dungeon.status.paused'), true);
        assert.equal(game.run('dungeon.status.exploring'), false);
        assert.equal(game.run('autoStopFloor'), 9);
        assert.equal(game.storage.get('autoModeBtnVisible'), 'true');
        for (const selector of ['#auto-mode-btn', '#combat-auto-mode-btn']) {
            assert.equal(game.elements.get(selector).classList.contains('active'), false);
            assert.equal(game.elements.get(selector).attributes['aria-pressed'], 'false');
        }
        game.flush();
        assert.equal(game.clicks(), 0);

        game.run('toggleAutoMode()');
        assert.equal(game.run('autoMode'), true);
        assert.equal(game.storage.get('autoMode'), 'true');
        assert.equal(game.run('dungeon.status.exploring'), true);
        assert.equal(game.elements.get('#auto-mode-btn').classList.contains('active'), true);
    }
});

function guardianVictory({ drop, enabled }) {
    const game = setup({ enabled });
    const saves = [];
    const native = [];
    let companions = 0;
    Object.assign(game.context, {
        enemy: { condition: 'guardian', lvl: 7, stats: { hp: 0 }, rewards: { gold: 75, exp: 1, drop } },
        combatPanel: createElement(), bgmDungeon: { play() {} }, combatBacklog: [], combatSeconds: 1,
        activeCompanion: null, enemyDead: false, latestCombatLoot: null,
        applyVolatileDeath() {}, addCombatLog() {}, getDisplayEnemyName: String,
        applyForgeMembershipGoldBonus: Number, playerExpGain() {},
        createEquipmentPrint() { game.run('saveData()'); }, // An equipment drop requests a mid-payout save.
        endCombat() { game.context.player.inCombat = false; }, bindClaimButton() {},
        findCompanionAfterCombat() { companions++; },
        STORAGE_KEYS: { dungeon: 'dungeon', player: 'player', enemy: 'enemy' },
        safeSave(key, value) {
            if (key === 'dungeon') saves.push([value.progress.floor, value.progress.room, value.floorBuffs.atk]);
            if (key === 'player') saves.at(-1).push(value.gold, value.inCombat);
            return true;
        },
        saveNativeBackup(options) { native.push(options.force); },
    });
    game.run(mainSource.slice(mainSource.indexOf('let isSaving ='), mainSource.indexOf('const maybeUnlockNextCurseLevel')));
    game.run(combatSource.slice(combatSource.indexOf('const resolvePlayerDeath ='), combatSource.indexOf('// ========== Attack Functions')));
    game.run(combatSource.slice(combatSource.indexOf('const handleClaimButtonClick ='), combatSource.indexOf('const bindClaimButton =')));
    game.elements.get('#battleButton').click = () => game.run('handleClaimButtonClick()');
    game.run(`Object.assign(player, { gold: 0, kills: 0, inCombat: true });
        dungeon.floorBuffs.atk = 5; dungeon.status.event = true; hpValidation()`);
    assert.deepEqual(saves, [[3, 1, 0, 75, false]]);
    assert.deepEqual(native, [true]);
    assert.equal(game.run('dungeon.status.event'), true);
    return { game, companions: () => companions };
}

test('a no-drop Guardian victory saves the next floor before manual Claim', () => {
    const { game } = guardianVictory({ drop: false, enabled: false });
    game.run('handleClaimButtonClick()');
    assert.equal(game.run('dungeon.progress.room'), 1);
    assert.equal(game.run('dungeon.status.paused'), false);
});

test('Guardian loot is saved with the new floor before Auto Claim stops at the limit', () => {
    const { game, companions } = guardianVictory({ drop: true, enabled: true });
    game.flush();
    game.run('handleClaimButtonClick()'); // A late tap must not advance or roll again.
    assert.equal(companions(), 1);
    assert.equal(game.run('dungeon.progress.floor'), 3);
    assert.equal(game.run('dungeon.progress.room'), 1);
    assert.equal(game.run('autoMode'), false);
    assert.equal(game.run('dungeon.status.paused'), true);
    assert.equal(game.run('dungeon.status.event'), false);
    assert.equal(game.context.combatPanel.style.display, 'none');
});

test('a disabled floor limit leaves Auto Mode running', () => {
    const game = setup({ stopFloor: '0' });
    game.run('incrementRoom()');
    assert.equal(game.run('autoMode'), true);
    assert.equal(game.run('dungeon.status.paused'), false);
});

test('manual exploration is unaffected by the floor limit', () => {
    const game = setup({ enabled: false });
    game.run('incrementRoom()');
    assert.equal(game.run('dungeon.progress.floor'), 3);
    assert.equal(game.run('dungeon.status.exploring'), true);
    assert.equal(game.run('dungeon.status.paused'), false);
});

test('loading progress at or beyond the target stops saved Auto Mode', () => {
    for (const floor of [3, 4]) {
        const game = setup({ floor, room: 1 });
        game.run('dungeon.status.paused = true; dungeon.status.exploring = false; loadDungeonProgress()');
        assert.equal(game.run('autoMode'), false);
        assert.equal(game.run('dungeon.status.paused'), true);
    }
});

test('Auto Mode cannot resume at the target until the limit is changed', () => {
    const game = setup({ floor: 3, room: 1, enabled: false });
    game.run('dungeon.status.paused = true; dungeon.status.exploring = false');
    game.context.window.setAutoModeEnabled(true);
    assert.equal(game.run('autoMode'), false);
    assert.equal(game.run('dungeon.status.paused'), true);
    assert.equal(game.attacks(), 0);

    game.run('setAutoStopFloor(4)');
    game.context.window.setAutoModeEnabled(true);
    assert.equal(game.run('autoMode'), true);
    assert.equal(game.run('dungeon.status.exploring'), true);
    assert.equal(game.attacks(), 1);
});

test('floor preferences survive reloads and malformed values default to off', () => {
    const game = setup();
    assert.equal(setup({ stopFloor: null }).run('autoStopFloor'), 20);
    game.run('setAutoStopFloor("123")');
    assert.equal(game.storage.get('autoStopFloor'), '123');
    assert.equal(setup({ stopFloor: game.storage.get('autoStopFloor') }).run('autoStopFloor'), 123);
    for (const value of ['', '0', '-1', '3.5', '3abc', 'Infinity', 'NaN', '9007199254740992']) {
        assert.equal(setup({ stopFloor: value }).run('autoStopFloor'), 0);
    }
});

test('applying a reached floor pauses without discarding the pending event', () => {
    const game = setup({ stopFloor: '0', floor: 3, room: 1 });
    const eventButton = game.elements.get('#choice1');
    game.run('dungeon.status.event = true; currentEvent = "treasure"; dungeon.status.exploring = false');
    game.run('setAutoStopFloor(3); stopAutoModeAtFloor()');
    assert.equal(game.run('autoMode'), false);
    assert.equal(game.run('dungeon.status.paused'), true);
    assert.equal(game.run('dungeon.status.event'), true);
    assert.equal(game.run('currentEvent'), 'treasure');
    assert.equal(game.elements.get('#choice1'), eventButton);
});

test('Auto Mode stops by default at both villages, including with a legacy off setting', () => {
    for (const [floor, village, engage] of [[5, 'emberbrook', true], [10, 'ironhaven', false]]) {
        for (const stopVillage of [null, 'false', 'true']) {
            const game = setup({ floor, room: 1, stopFloor: '0', stopVillage, engage });
            game.run('dungeon.specialEvents.emberbrookBought = true; dungeonEvent()');
            assert.equal(game.run('autoMode'), false);
            assert.equal(game.storage.get('autoMode'), 'false');
            assert.equal(game.run('dungeon.status.paused'), true);
            assert.equal(game.run('currentEvent'), village);
            game.elements.get('#emberbrook-leave').onclick();
            game.run('setAutoModeEnabled(true); dungeonEvent()');
            assert.equal(game.run('autoMode'), true);
            assert.equal(game.run('currentEvent'), 'routeChoice');
        }
    }
});

test('Auto Engage skips villages only after the player opts out of village stops', () => {
    for (const [floor, village] of [[5, 'emberbrook'], [10, 'ironhaven']]) {
        const game = setup({ floor, room: 1, stopFloor: '0', skipVillage: 'true' });
        game.run('dungeon.specialEvents.emberbrookBought = true; dungeonEvent()');
        assert.equal(game.run('autoMode'), true);
        assert.equal(game.run('currentEvent'), null);
        assert.equal(game.run(`dungeon.specialEvents.${village}Visited`), true);
    }
});

test('Auto Mode settings restore and apply the floor and village preferences', () => {
    const game = setup({ stopFloor: '9', stopVillage: 'true', floor: 4, room: 1 });
    game.context.menuModalElement = createElement();
    game.context.defaultModalElement = createElement();
    game.context.MAX_EQUIPMENT_LEVEL = 100;
    game.context.applyTranslations = () => {};
    // Run the modal itself without opening the rest of the menu.
    const modalSource = mainSource.slice(
        mainSource.indexOf('window.renderAutoModeSettingsModal = function'),
        mainSource.indexOf('// Opens auto mode settings'),
    );
    vm.runInContext(modalSource, game.context);
    game.context.window.renderAutoModeSettingsModal(false);
    assert.match(game.context.defaultModalElement.innerHTML, /id="auto-stop-floor-input"[^>]*value="9"/);
    assert.match(game.context.defaultModalElement.innerHTML, /id="auto-stop-village-toggle"\s+checked/);
    const input = game.elements.get('#auto-stop-floor-input');
    const apply = game.elements.get('#apply-auto');
    input.value = '4';
    input.checkValidity = () => true;
    game.elements.get('#auto-mode-toggle').checked = true;
    game.elements.get('#auto-stop-village-toggle').checked = false;
    apply.onclick();
    assert.equal(game.storage.get('autoStopFloor'), '4');
    assert.equal(game.storage.get('autoSkipVillage'), 'true');
    assert.equal(game.run('autoMode'), false);
    assert.equal(game.run('dungeon.status.paused'), true);

    let validationShown = false;
    input.value = '-1';
    input.checkValidity = () => false;
    input.reportValidity = () => { validationShown = true; };
    apply.onclick();
    assert.equal(validationShown, true);
    assert.equal(game.storage.get('autoStopFloor'), '4');
});

test('every supported locale includes the stop-floor setting', () => {
    for (const file of fs.readdirSync(path.join(root, 'assets/locales'))) {
        const locale = JSON.parse(fs.readFileSync(path.join(root, 'assets/locales', file), 'utf8'));
        const key = 'auto-mode-stop-floor';
        assert.equal(typeof locale[key], 'string', `${file}: ${key}`);
        assert.ok(locale[key].trim());
    }
});
