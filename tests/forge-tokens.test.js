const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const dungeonSource = fs.readFileSync(path.join(root, 'assets/js/dungeon.js'), 'utf8');
const forgeSource = fs.readFileSync(path.join(root, 'assets/js/forge.js'), 'utf8');
const playerSource = fs.readFileSync(path.join(root, 'assets/js/player.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'assets/js/main.js'), 'utf8');
const indexSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const evaluate = (context, expression) => vm.runInContext(expression, context);

const createDungeonContext = () => {
    const buttons = {
        '#choice1': {},
        '#choice2': {},
    };
    const dungeonLog = {
        innerHTML: '',
        children: [],
        appendChild() {},
        insertBefore() {},
        querySelectorAll() { return []; },
    };
    const context = vm.createContext({
        console,
        Date,
        localStorage: { getItem() { return null; } },
        document: {
            querySelector(selector) {
                if (selector === '#dungeonLog') return dungeonLog;
                return buttons[selector] || { addEventListener() {}, setAttribute() {}, classList: { remove() {} } };
            },
            createElement() { return { innerHTML: '' }; },
        },
        t(key, params = {}) {
            return `${key}:${JSON.stringify(params)}`;
        },
        nFormatter(value) {
            return String(value);
        },
        addDungeonLog() {},
        autoConfirm() {},
        autoDecline() {},
        sfxSell: { play() {} },
        sfxDeny: { play() {} },
        playerLoadStats() {},
        saveData() {},
        forgeUnlocked: false,
        hasCompleteEquipmentLoadout() { return false; },
    });
    vm.runInContext(dungeonSource, context);
    context.addDungeonLog = () => {};
    context.autoDecline = () => {};
    context.ignoreEvent = () => {};
    context.buttons = buttons;
    return context;
};

const setDungeonState = (context, { floor = 13, gold = 10000, tokens = 0, visited = false, curseLevel = 1 } = {}) => {
    context.player = {
        gold,
        selectedCurseLevel: curseLevel,
        inventory: { consumables: [], equipment: [], refineStones: 0, forgeTokens: tokens },
    };
    evaluate(context, `
        dungeon.progress.floor = ${floor};
        dungeon.status.event = false;
        dungeon.specialEvents.floor13ForgeTokenMerchantVisited = ${visited};
    `);
};

test('the Wandering Merchant scales from gear only with all six equipment slots filled', () => {
    const context = createDungeonContext();
    setDungeonState(context, { floor: 6 });
    context.player.lvl = 25;
    context.player.selectedCurseLevel = 1;
    context.player.equipped = Array.from({ length: 6 }, () => ({ lvl: 100, tier: 1 }));

    context.hasCompleteEquipmentLoadout = () => false;
    assert.equal(evaluate(context, 'getWanderingShopItemLevel()'), 30);
    assert.equal(evaluate(context, 'getWanderingShopCost()'), 19125);

    context.hasCompleteEquipmentLoadout = () => true;
    assert.equal(evaluate(context, 'getWanderingShopItemLevel()'), 100);
    assert.equal(evaluate(context, 'getWanderingShopCost()'), 50625);

    context.player.selectedCurseLevel = 10;
    assert.equal(evaluate(context, 'getWanderingShopCost(80)'), 416250);
});

test('Auto Mode still buys from both wandering merchants', () => {
    const wanderingShopBody = dungeonSource.slice(
        dungeonSource.indexOf('const wanderingShopEvent ='),
        dungeonSource.indexOf('const forgeTokenMerchantEvent =')
    );
    const forgeTokenMerchantBody = dungeonSource.slice(
        dungeonSource.indexOf('const forgeTokenMerchantEvent ='),
        dungeonSource.indexOf('const nothingEvent =')
    );

    for (const body of [wanderingShopBody, forgeTokenMerchantBody]) {
        assert.match(body, /autoConfirm\(\)/);
        assert.doesNotMatch(body, /autoDecline\(\)/);
    }
});

test('only kept Heirloom chest drops force a checkpoint after the event finishes', () => {
    const context = createDungeonContext();
    setDungeonState(context);
    context.sfxConfirm = { play() {} };
    context.randomizeNum = () => 2;
    const saves = [];
    context.saveData = options => saves.push([options.forceNative, evaluate(context, 'dungeon.status.event')]);
    for (const [rarity, autoSold] of [['Common', false], ['Heirloom', true], ['Heirloom', false]]) {
        context.createEquipmentPrint = () => ({ item: { rarity }, autoSold });
        evaluate(context, 'dungeon.status.event = true; chestEvent()');
    }
    assert.deepEqual(saves, [[true, false]]);
});

test('the Forge Token merchant is forced once on Floor 13 each run', () => {
    const context = createDungeonContext();
    setDungeonState(context);

    assert.equal(evaluate(context, 'shouldTriggerForgeTokenMerchant()'), true);
    evaluate(context, 'forgeTokenMerchantEvent()');
    assert.equal(evaluate(context, 'dungeon.specialEvents.floor13ForgeTokenMerchantVisited'), true);
    assert.equal(evaluate(context, 'shouldTriggerForgeTokenMerchant()'), false);

    evaluate(context, 'resetSpecialEvents()');
    assert.equal(evaluate(context, 'shouldTriggerForgeTokenMerchant()'), true);
    setDungeonState(context, { floor: 12 });
    assert.equal(evaluate(context, 'shouldTriggerForgeTokenMerchant()'), false);
});

test('the Forge Token merchant is hidden from players with an unlocked Forge', () => {
    const context = createDungeonContext();
    setDungeonState(context);
    context.forgeUnlocked = true;

    assert.equal(evaluate(context, 'shouldTriggerForgeTokenMerchant()'), false);
});

test('the Floor 13 Forge Token offer uses the Wandering Merchant styling', () => {
    const context = createDungeonContext();
    setDungeonState(context);

    evaluate(context, 'forgeTokenMerchantEvent()');
    const message = evaluate(context, 'dungeon.backlog[dungeon.backlog.length - 1]');

    assert.match(message, /^<span class='Legendary'>/);
    assert.match(message, /<i class='fas fa-coins' style='color: #FFD700;'><\/i>/);
    assert.match(message, /<span class='Common'>10000<\/span>/);
});

test('buying the Floor 13 offer exchanges exactly 10000 gold for one persistent Forge Token', () => {
    const context = createDungeonContext();
    setDungeonState(context, { gold: 25000, tokens: 2 });
    const saves = [];
    context.saveData = options => saves.push([options?.forceNative, evaluate(context, 'dungeon.status.event')]);

    evaluate(context, 'forgeTokenMerchantEvent()');
    const buy = context.buttons['#choice1'].onclick;
    buy();

    assert.equal(context.player.gold, 15000);
    assert.equal(context.player.inventory.forgeTokens, 3);
    assert.equal(evaluate(context, 'dungeon.status.event'), false);

    buy();
    assert.deepEqual(saves, [[true, true], [true, false]]);
    assert.equal(context.player.gold, 15000);
    assert.equal(context.player.inventory.forgeTokens, 3);
});

const merchantRun = (saved, forgeUnlocked = false) => {
    const context = createDungeonContext();
    setDungeonState(context, { curseLevel: 6, gold: 30000 });
    context.player.stats = { hp: 100, hpMax: 100 };
    context.forgeUnlocked = forgeUnlocked;
    context.sfxConfirm = { play() {} };
    context.STORAGE_KEYS = {};
    context.setInterval = () => {};
    context.formatRunDuration = String;
    context.getSavedRunResult = () => context.player.stats.hp === 0 ? 'defeat' : null;
    context.saveData = options => {
        assert.equal(options.forceNative, true);
        context.saved = JSON.parse(evaluate(context, 'JSON.stringify({ player, dungeon })'));
    };
    if (saved) {
        context.player = structuredClone(saved.player);
        context.safeLoad = () => structuredClone(saved.dungeon);
        context.autoConfirm = () => assert.fail('Continue must not auto-buy');
        evaluate(context, 'initialDungeonLoad()');
    }
    return context;
};

test('Continue restores one paused blacksmith decision and charges once across restarts', () => {
    for (const [curse, count] of [[5, 1], [6, 2]]) {
        const run = merchantRun();
        run.player.selectedCurseLevel = curse;
        evaluate(run, 'forgeTokenMerchantEvent()');
        assert.ok(run.saved, 'checkpoint immediately on opening');
        const resumed = merchantRun(run.saved);
        assert.equal(evaluate(resumed, 'dungeon.status.paused && dungeon.status.event'), true);
        assert.equal(evaluate(resumed, 'dungeon.backlog.length'), run.saved.dungeon.backlog.length);
        evaluate(resumed, 'saveData({forceNative: true})');
        const again = merchantRun(resumed.saved);
        assert.equal(again.player.gold, 30000);
        const buy = again.buttons['#choice1'].onclick;
        const ignore = again.buttons['#choice2'].onclick;
        buy();
        buy();
        ignore();
        const done = merchantRun(again.saved);
        assert.equal(done.player.gold, 30000 - 10000 * count);
        assert.equal(done.player.inventory.forgeTokens, count);
        assert.equal(evaluate(done, 'dungeon.status.event || shouldTriggerForgeTokenMerchant()'), false);
        assert.equal(done.buttons['#choice1'].onclick, undefined);
        assert.match(again.saved.dungeon.backlog.at(-1), /^forge-token-merchant-purchase/);
    }
});

test('clearing a later hint keeps the resumed offer and its price', () => {
    const run = merchantRun();
    evaluate(run, 'forgeTokenMerchantEvent()');
    const resumed = merchantRun(run.saved);
    resumed.document.querySelector('#dungeonLog').querySelector = () => ({ parentElement: {} });
    resumed.saveData = () => {};
    evaluate(resumed, `addDungeonLog('hint'); clearDungeonLog()`);
    assert.deepEqual(JSON.parse(evaluate(resumed, 'JSON.stringify(dungeon.backlog)')), run.saved.dungeon.backlog);
});

test('ignoring the resumed offer or lacking gold ends the visit immediately', () => {
    for (const [choice, gold] of [['#choice2', 30000], ['#choice1', 19999]]) {
        const run = merchantRun();
        run.player.gold = gold;
        evaluate(run, 'forgeTokenMerchantEvent()');
        const resumed = merchantRun(run.saved);
        resumed.buttons[choice].onclick();
        const done = merchantRun(resumed.saved);
        assert.equal(done.player.gold, gold);
        assert.equal(done.player.inventory.forgeTokens, 0);
        assert.equal(evaluate(done, 'dungeon.status.event || shouldTriggerForgeTokenMerchant()'), false);
        assert.equal(done.buttons['#choice2'].onclick, undefined);
    }
});

test('a visited flag and log alone never reopen an old or invalid blacksmith offer', () => {
    const run = merchantRun();
    evaluate(run, 'forgeTokenMerchantEvent()');
    for (const invalidate of [
        save => delete save.dungeon.status.forgeTokenOffer,
        save => save.dungeon.status.forgeTokenOffer = 99,
        save => save.dungeon.status.event = false,
        save => save.dungeon.progress.floor = 14,
        save => save.dungeon.specialEvents.floor13ForgeTokenMerchantVisited = false,
        save => save.player.stats.hp = 0,
        save => save.player.inCombat = true,
    ]) {
        const save = structuredClone(run.saved);
        invalidate(save);
        const resumed = merchantRun(save);
        assert.equal(evaluate(resumed, 'dungeon.status.event'), false);
        assert.equal(resumed.buttons['#choice1'].onclick, undefined);
    }
    assert.equal(evaluate(merchantRun(run.saved, true), 'dungeon.status.event'), false);
});

test('the Floor 13 merchant sells one token up to Curse 5 and two at double price from Curse 6', () => {
    for (const [curseLevel, expectedTokens, expectedKey] of [
        [1, 1, 'forge-token-merchant-purchase:'],
        [5, 1, 'forge-token-merchant-purchase:'],
        [6, 2, 'forge-token-merchant-purchase-multiple:'],
        [20, 2, 'forge-token-merchant-purchase-multiple:'],
    ]) {
        const context = createDungeonContext();
        setDungeonState(context, { gold: 25000, curseLevel });

        evaluate(context, 'forgeTokenMerchantEvent()');
        context.buttons['#choice1'].onclick();

        assert.equal(context.player.gold, 25000 - (10000 * expectedTokens));
        assert.equal(context.player.inventory.forgeTokens, expectedTokens);
        const message = evaluate(context, 'dungeon.backlog[dungeon.backlog.length - 1]');
        assert.ok(message.startsWith(expectedKey), `unexpected message for curse ${curseLevel}: ${message}`);
    }
});

test('the Curse 6 offer requires gold for both tokens', () => {
    const context = createDungeonContext();
    setDungeonState(context, { gold: 19999, tokens: 1, curseLevel: 6 });

    evaluate(context, 'forgeTokenMerchantEvent()');
    assert.match(evaluate(context, 'dungeon.backlog[dungeon.backlog.length - 1]'), /<span class='Common'>20000<\/span>/);
    context.buttons['#choice1'].onclick();

    assert.equal(context.player.gold, 19999);
    assert.equal(context.player.inventory.forgeTokens, 1);
});

test('the Floor 13 merchant never grants a token without enough gold', () => {
    const context = createDungeonContext();
    setDungeonState(context, { gold: 9999, tokens: 1 });

    evaluate(context, 'forgeTokenMerchantEvent()');
    context.buttons['#choice1'].onclick();

    assert.equal(context.player.gold, 9999);
    assert.equal(context.player.inventory.forgeTokens, 1);
});

const createForgeContext = ({ unlocked = false, gold = 5000, tokens = 0 } = {}) => {
    const context = vm.createContext({ console });
    vm.runInContext(forgeSource, context);
    context.player = {
        gold,
        inventory: { consumables: [], equipment: [], refineStones: 0, forgeTokens: tokens },
        equipped: [],
    };
    evaluate(context, `forgeUnlocked = ${unlocked};`);
    return context;
};

test('comparison quote counts only remaining steps and never mutates the item', () => {
    for (const unlocked of [true, false]) {
        const ctx = createForgeContext({unlocked});
        ctx.REFINE_MAX_LEVEL = 10;
        ctx.getEquipmentRefineLevel = item => item.refineLevel;
        ctx.getEquipmentRefineMaxLevel = item => item.cap;
        ctx.item = Object.freeze({value: 1000, refineLevel: 0, cap: 10});
        const quote = target => evaluate(ctx, `quoteRefinement(item, ${target})`);
        assert.deepEqual({...quote(5)}, {gold: 56250, stones: 13, tokens: 0, cores: 0});
        assert.equal(quote(6).tokens, unlocked ? 0 : 1);
        assert.equal(quote(11), null);
        ctx.item = Object.freeze({value: 1000, refineLevel: 10, cap: Infinity});
        assert.equal(quote(10), null);
        assert.equal(quote(11).cores, 1);
        assert.equal(quote(11).stones, 9);
    }
});

const createPersistentForgeContext = (storage) => {
    const localStorage = {
        getItem(key) {
            return storage.has(key) ? storage.get(key) : null;
        },
        setItem(key, value) {
            storage.set(key, String(value));
        },
        removeItem(key) {
            storage.delete(key);
        },
    };
    const context = vm.createContext({ console, localStorage });
    vm.runInContext(forgeSource, context);
    return context;
};

test('a permanent Forge purchase stays unlocked after an app relaunch', () => {
    const storage = new Map();
    const purchaseSession = createPersistentForgeContext(storage);

    assert.equal(evaluate(purchaseSession, 'forgeUnlocked'), false);
    evaluate(purchaseSession, "unlockForge('purchase')");
    assert.equal(storage.get('forgePermanentUnlocked'), 'true');

    const relaunchedSession = createPersistentForgeContext(storage);
    assert.equal(evaluate(relaunchedSession, 'forgeEntitlements.purchase'), true);
    assert.equal(evaluate(relaunchedSession, 'forgeUnlocked'), true);
});

test('temporary Forge entitlements are not cached as permanent purchases', () => {
    const storage = new Map();
    const context = createPersistentForgeContext(storage);

    evaluate(context, "setForgeEntitlement('membership', true)");
    assert.equal(storage.has('forgePermanentUnlocked'), false);
});

test('old saves normalize Forge Tokens to a non-negative integer', () => {
    const context = createForgeContext({ tokens: 0 });
    context.player.inventory.forgeTokens = '2.9';
    assert.equal(evaluate(context, 'ensureForgeTokenInventory()'), 2);
    context.player.inventory.forgeTokens = -5;
    assert.equal(evaluate(context, 'ensureForgeTokenInventory()'), 0);
});

test('a free player spends one token for access and still pays the normal gold cost', () => {
    const context = createForgeContext({ unlocked: false, gold: 5000, tokens: 2 });
    assert.equal(evaluate(context, 'hasForgeActionAccess()'), true);
    assert.equal(evaluate(context, 'getForgeActionGoldCost(1200)'), 1200);
    assert.equal(evaluate(context, 'canPayForgeAction(1200)'), true);
    assert.equal(evaluate(context, 'payForForgeAction(1200)'), true);
    assert.equal(context.player.gold, 3800);
    assert.equal(context.player.inventory.forgeTokens, 1);
});

test('only Refine through +5 skips tokens and still requires full gold', () => {
    for (const tokens of [0, 2]) {
        const context = createForgeContext({ tokens });
        for (let level = 0; level < 5; level++) {
            assert.equal(evaluate(context, `payForForgeAction(1000, ${level})`), true);
        }
        assert.equal(context.player.gold, 0);
        assert.equal(context.player.inventory.forgeTokens, tokens);
        assert.equal(evaluate(context, 'payForForgeAction(1, 4)'), false);
        context.player.gold = 5000;
        assert.equal(evaluate(context, 'hasForgeActionAccess()'), tokens > 0);
        assert.equal(evaluate(context, 'payForForgeAction(1000, 5)'), tokens > 0);
        assert.equal(context.player.inventory.forgeTokens, tokens ? tokens - 1 : 0);
        assert.equal(context.player.gold, tokens ? 4000 : 5000);
    }
});

test('a Forge Token does not bypass insufficient gold', () => {
    const context = createForgeContext({ unlocked: false, gold: 1199, tokens: 2 });

    assert.equal(evaluate(context, 'canPayForgeAction(1200)'), false);
    assert.equal(evaluate(context, 'payForForgeAction(1200)'), false);
    assert.equal(context.player.gold, 1199);
    assert.equal(context.player.inventory.forgeTokens, 2);
});

test('Merge, Reroll, and Refine all use the shared token-aware payment path', () => {
    const rerollBody = forgeSource.slice(
        forgeSource.indexOf('const executeReroll ='),
        forgeSource.indexOf('const applyRefinedEquipment =')
    );
    const refineBody = forgeSource.slice(
        forgeSource.indexOf('const executeRefine ='),
        forgeSource.indexOf('// Execute forging')
    );
    const mergeBody = forgeSource.slice(forgeSource.indexOf('const executeForging ='));

    for (const body of [rerollBody, refineBody, mergeBody]) {
        assert.match(body, /canPayForgeAction\(/);
        assert.match(body, /payForForgeAction\(/);
    }
    assert.match(refineBody, /player\.inventory\.refineStones -= refineStoneCost/);
});

test('a Forge owner pays gold without spending tokens', () => {
    const context = createForgeContext({ unlocked: true, gold: 5000, tokens: 2 });

    assert.equal(evaluate(context, 'getForgeActionGoldCost(1200)'), 1200);
    assert.equal(evaluate(context, 'payForForgeAction(1200)'), true);
    assert.equal(context.player.gold, 3800);
    assert.equal(context.player.inventory.forgeTokens, 2);
});

test('Refine explains the upgrade to everyone and shows token rules only without Forge access', () => {
    const context = createForgeContext();
    const description = { setAttribute(name, value) { this[name] = value; } };
    const access = { hidden: true };
    const elements = {
        '#forgeModal .forge-description p:first-child': description,
        '#forge-refine-access': access,
    };
    context.document = {
        querySelector: selector => elements[selector],
        querySelectorAll: () => [],
    };
    context.t = key => key;
    assert.match(indexSource, /id="forge-refine-access" data-i18n="forge-refine-access"/);

    evaluate(context, 'updateForgeModeVisibility()');
    assert.equal(description.textContent, 'refine-description');
    assert.equal(description['data-i18n'], 'refine-description');
    assert.equal(access.hidden, false);

    for (const mode of ['merge', 'reroll']) {
        evaluate(context, `forgeMode = '${mode}'; updateForgeModeVisibility()`);
        assert.equal(access.hidden, true);
    }

    evaluate(context, "forgeMode = 'refine'; unlockForge(); updateForgeModeVisibility()");
    assert.equal(description.textContent, 'refine-description');
    assert.equal(access.hidden, true);
});

test('Merge and Reroll show token costs only with a quote and hide the hint once covered', () => {
    for (const [mode, selection] of [['merge', 'forgeResult'], ['reroll', 'selectedRerollItem']]) {
        const context = createForgeContext({ tokens: 0 });
        const elements = {
            '#forge-quote': {}, '#forge-token-cost': {}, '#forge-merchant-hint': {},
            '#forge-token-label': { parentElement: { classList: { toggle() {} } } },
        };
        context.document = { querySelector: id => elements[id] || null };
        context.t = key => key;
        evaluate(context, `forgeMode = '${mode}'; updateForgeQuote()`);
        assert.equal(elements['#forge-quote'].hidden, true);
        assert.equal(elements['#forge-merchant-hint'].hidden, true);
        evaluate(context, `${selection} = {}; updateForgeQuote()`);
        assert.equal(elements['#forge-merchant-hint'].hidden, false);
        assert.equal(elements['#forge-token-label'].textContent, 'forge-token-missing');
        context.player.inventory.forgeTokens = 1;
        evaluate(context, 'updateForgeQuote()');
        assert.equal(elements['#forge-merchant-hint'].hidden, true);
        assert.equal(elements['#forge-token-label'].textContent, 'forge-token-price');
        evaluate(context, 'forgeUnlocked = true; updateForgeQuote()');
        assert.equal(elements['#forge-token-cost'].hidden, true);
    }
});

test('the Forge hides the token count from players with unlocked access', () => {
    const context = createForgeContext({ unlocked: true, gold: 5000, tokens: 2 });
    context.forgeGold = { innerHTML: '' };
    context.nFormatter = (value) => String(value);
    context.t = (key) => key;
    context.getRefineStoneCount = () => 3;
    evaluate(context, 'forgeGoldElement = forgeGold; updateForgeGold();');

    assert.match(context.forgeGold.innerHTML, />5000/);
    assert.match(context.forgeGold.innerHTML, />3<\/span>/);
    assert.doesNotMatch(context.forgeGold.innerHTML, /forge-tokens/);
    assert.doesNotMatch(context.forgeGold.innerHTML, /ra-anvil/);
});

test('Forge Token count and save defaults are wired without a payment checkbox', () => {
    assert.doesNotMatch(indexSource, /id="forge-use-token"/);
    assert.doesNotMatch(forgeSource, /useForgeToken/);
    assert.match(mainSource, /forgeTokens:\s*0/);
    assert.match(playerSource, /player\.inventory\.forgeTokens/);
});

test('the Forge unlock modal keeps both free paths outside the membership comparison', () => {
    const modalBody = forgeSource.slice(
        forgeSource.indexOf('const openForgeUnlockModal ='),
        forgeSource.indexOf('const setForgeUnlockButton =')
    );
    const hintPosition = modalBody.indexOf('data-i18n="forge-free-access-hint"');
    const refinePosition = modalBody.indexOf('data-i18n="forge-refine-access"');
    const comparison = modalBody.indexOf('getMembershipComparisonMarkup(');
    assert.ok(refinePosition >= 0 && refinePosition < comparison);
    assert.ok(hintPosition >= 0 && hintPosition < comparison);
    assert.match(modalBody, /data-i18n="iap-forge-token-access"/);

    const englishHint = JSON.parse(
        fs.readFileSync(path.join(root, 'assets/locales/en.json'), 'utf8')
    )['forge-free-access-hint'];
    assert.equal(
        englishHint,
        'Tip: A wandering blacksmith sells a Forge Token for Gold on Floor 13.'
    );
});

test('every locale includes the Forge Token event and Forge UI text', () => {
    const requiredKeys = [
        'forge-refine-access',
        'forge-refine-to',
        'forge-merchant-hint',
        'forge-token-price',
        'forge-token-missing',
        'forge-balance',
        'forge-token',
        'forge-tokens',
        'forge-token-merchant-offer',
        'forge-token-merchant-purchase',
        'forge-token-merchant-offer-multiple',
        'forge-token-merchant-purchase-multiple',
        'forge-free-access-hint',
    ];
    const localesDirectory = path.join(root, 'assets/locales');
    const localeFiles = fs.readdirSync(localesDirectory).filter((file) => file.endsWith('.json'));

    for (const file of localeFiles) {
        const locale = JSON.parse(fs.readFileSync(path.join(localesDirectory, file), 'utf8'));
        for (const key of requiredKeys) {
            assert.ok(locale[key], `${file} is missing ${key}`);
        }
        assert.equal(locale['use-forge-token'], undefined, `${file} still contains use-forge-token`);
    }
});

test('Forge access follows cached unlocks and membership changes, not token balance', () => {
    for (const cached of [false, true]) {
        const context = vm.createContext({
            console,
            localStorage: { getItem: key => key === 'forgePermanentUnlocked' && cached ? 'true' : null },
            document: { querySelector: () => null },
            player: { inventory: { forgeTokens: 1 } },
        });
        vm.runInContext(forgeSource, context);
        assert.equal(evaluate(context, 'forgeUnlocked'), cached);
        evaluate(context, "setForgeEntitlement('membership', true)");
        assert.equal(evaluate(context, 'forgeUnlocked'), true);
        evaluate(context, "setForgeEntitlement('membership', false)");
        assert.equal(evaluate(context, 'forgeUnlocked'), cached);
    }
});

test('reroll and merge quotes prioritize missing resources over unlocking', () => {
    const context = createForgeContext({ gold: 999 });
    const button = { setAttribute() {} };
    const elements = { '#forge-confirm': button, '#forge-clear': {}, '#forge-slot-1': {}, '#forge-slot-2': {} };
    context.document = { querySelector: id => elements[id] || null, querySelectorAll: () => [] };
    context.t = key => key;
    context.getRefineStoneCount = () => context.player.inventory.refineStones;
    context.equipmentIcon = context.equipmentName = context.formatEquipmentLevelTier = () => '';
    evaluate(context, `
        forgeMode = 'reroll';
        selectedRerollItem = { equipment: {} };
        rerollCost = 1000;
        rerollStoneCost = 1;
        updateForgeDisplay();
    `);
    assert.equal(button.textContent, 'not-enough-refine-stones');
    assert.equal(button.disabled, true);
    context.player.inventory.refineStones = 1;
    for (const mode of ['reroll', 'merge']) {
        if (mode === 'merge') {
            evaluate(context, `
                forgeMode = 'merge';
                selectedForgeItems = [1, 2, 3].map(() => ({ equipment: { tier: 1, rarity: 'Common' } }));
                selectedForgeCategory = 'Sword';
                forgeResult = {};
                forgeCost = 1000;
            `);
        }
        evaluate(context, 'player.gold = 999; updateForgeDisplay()');
        assert.equal(button.textContent, 'not-enough-gold', mode);
        assert.equal(button.disabled, true);
        evaluate(context, 'player.gold = 1000; updateForgeDisplay()');
        assert.equal(button.textContent, 'unlock-the-forge', mode);
        assert.equal(button.disabled, false);
        evaluate(context, 'player.inventory.forgeTokens = 1; updateForgeDisplay()');
        assert.equal(button.textContent, mode === 'merge' ? 'forge-equipment' : 'reroll-equipment');
        assert.equal(button.disabled, false);
        context.player.inventory.forgeTokens = 0;
    }
});
