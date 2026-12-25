const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const source = fs.readFileSync(
    path.resolve(__dirname, '../assets/js/native.js'),
    'utf8'
);
const autoModeSource = fs.readFileSync(
    path.resolve(__dirname, '../assets/js/automode.js'), 'utf8'
);
const mainSource = fs.readFileSync(
    path.resolve(__dirname, '../assets/js/main.js'), 'utf8'
);
const utilitySource = fs.readFileSync(
    path.resolve(__dirname, '../assets/js/utility.js'), 'utf8'
);

function createPurchaseContext(platform = 'ios-appstore') {
    const callbacks = {};
    const registered = [];
    const initialized = [];
    const owned = new Set();
    const activeMembershipStates = [];
    const lifetimeMembershipStates = [];
    const unlocked = [];
    let restoreCount = 0;
    let finishCount = 0;

    const when = {};
    for (const event of [
        'productUpdated', 'receiptUpdated', 'receiptsReady', 'approved',
        'verified', 'unverified',
    ]) {
        when[event] = callback => {
            callbacks[event] = callback;
            return when;
        };
    }

    const products = new Map();
    const store = {
        validator: null,
        defaultPlatform: () => platform,
        register: entries => registered.push(...entries),
        error: callback => { callbacks.error = callback; },
        when: () => when,
        initialize: async options => {
            initialized.push(...options);
            return [];
        },
        owned: ({ id }) => owned.has(id),
        get: id => products.get(id),
        restorePurchases: async () => {
            restoreCount += 1;
            return undefined;
        },
        manageSubscriptions: async () => undefined,
    };

    const context = vm.createContext({
        console,
        window: {
            Capacitor: {
                isNativePlatform: () => platform !== 'web',
                getPlatform: () => platform === 'ios-appstore' ? 'ios'
                    : platform === 'android-playstore' ? 'android' : 'web',
            },
        },
        document: { querySelectorAll: () => [] },
        setTimeout: callback => callback(),
        mockPurchaseApi: {
            store,
            Platform: {
                APPLE_APPSTORE: 'ios-appstore',
                GOOGLE_PLAY: 'android-playstore',
            },
            ProductType: {
                NON_CONSUMABLE: 'non consumable',
                PAID_SUBSCRIPTION: 'paid subscription',
            },
            TransactionState: { CANCELLED: 'cancelled' },
            ErrorCode: { PAYMENT_CANCELLED: 6777006 },
        },
        FORGE_PRODUCT_ID: 'forge_unlock_premium',
        AUTO_MODE_PRODUCT_ID: 'automode_unlock_premium',
        ENEMY_CUSTOMIZATION_PRODUCT_ID: 'unlock_enemy_customization',
        FORGE_MEMBERSHIP_PRODUCT_ID: 'the_forge_membership',
        FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID: 'the_forge_membership_lifetime',
        unlockForge: source => unlocked.push(['forge', source]),
        unlockAutoMode: (open, source) => unlocked.push(['auto', source, open]),
        unlockEnemyCustomization: persist => unlocked.push(['enemy', persist]),
        setForgeMembershipActive: active => activeMembershipStates.push(active),
        setForgeLifetimeMembershipActive: active => lifetimeMembershipStates.push(active),
        isForgeSubscriptionActive: () => activeMembershipStates.at(-1) === true,
        isForgeLifetimeMembershipActive: () => lifetimeMembershipStates.at(-1) === true,
        isForgeMembershipActive: () => activeMembershipStates.at(-1) === true || lifetimeMembershipStates.at(-1) === true,
        t: (key, params) => params && params.price ? `${key}:${params.price}` : key,
    });
    vm.runInContext(source, context);
    vm.runInContext('purchaseApi = mockPurchaseApi', context);

    return {
        context,
        callbacks,
        registered,
        initialized,
        owned,
        products,
        activeMembershipStates,
        lifetimeMembershipStates,
        unlocked,
        get restoreCount() { return restoreCount; },
        get finishCount() { return finishCount; },
        transaction(products) {
            return {
                products: products.map(id => ({ id })),
                finish: () => { finishCount += 1; },
                verify() {},
            };
        },
    };
}

function createAutoModePurchaseContext(platform, storage = new Map()) {
    const state = createPurchaseContext(platform);
    const context = state.context;
    context.localStorage = {
        getItem: key => storage.has(key) ? storage.get(key) : null,
        setItem: (key, value) => storage.set(key, String(value)),
        removeItem: key => storage.delete(key),
    };
    context.document.querySelector = selector => selector === '#auto-mode-btn' ? {
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute() {},
        addEventListener() {},
    } : null;
    vm.runInContext(utilitySource.slice(
        utilitySource.indexOf('const FORGE_MEMBERSHIP_PRODUCT_ID'),
        utilitySource.indexOf('const safeSave =')
    ), context);
    context.player = null;
    vm.runInContext(autoModeSource, context);
    // Exercise the application's membership propagation, including its writes
    // to Auto Mode settings, rather than replacing it with an entitlement stub.
    vm.runInContext(mainSource.slice(
        mainSource.indexOf('function setForgeMembershipActive('),
        mainSource.indexOf('function unlockForgeMembership(')
    ), context);
    return state;
}

for (const platform of ['ios-appstore', 'android-playstore']) {
    test(`${platform}: restore without purchases stays locked across repeated app starts`, async () => {
        const storage = new Map();
        for (let start = 0; start < 3; start++) {
            const state = createAutoModePurchaseContext(platform, storage);
            assert.equal(vm.runInContext('autoModeUnlocked', state.context), false);
            assert.equal(storage.get('autoModeEntitlementsMigrated'), 'true');
            assert.equal(storage.has('autoModeLegacyUnlocked'), false);
            await vm.runInContext('initializePurchases()', state.context);
            state.callbacks.receiptsReady();
            await vm.runInContext('restoreNativePurchases()', state.context);
            assert.equal(state.restoreCount, 1);
            assert.equal(vm.runInContext('autoModeUnlocked', state.context), false);
            assert.equal(storage.get('autoMode'), 'false');
        }
    });

    test(`${platform}: restored permanent Auto Mode purchase survives a restart`, async () => {
        const storage = new Map();
        const state = createAutoModePurchaseContext(platform, storage);
        await vm.runInContext('initializePurchases()', state.context);
        state.callbacks.receiptsReady();
        state.owned.add('automode_unlock_premium');
        await vm.runInContext('restoreNativePurchases()', state.context);
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);

        const restarted = createAutoModePurchaseContext(platform, storage);
        assert.equal(vm.runInContext('autoModeUnlocked', restarted.context), true);
        assert.equal(storage.has('autoModeLegacyUnlocked'), false);
        await vm.runInContext('initializePurchases()', restarted.context);
        restarted.owned.add('automode_unlock_premium');
        restarted.callbacks.receiptsReady();
        assert.equal(vm.runInContext('autoModeUnlocked', restarted.context), true);
    });

    test(`${platform}: expired membership does not become a permanent Auto Mode unlock`, async () => {
        const storage = new Map();
        const state = createAutoModePurchaseContext(platform, storage);
        await vm.runInContext('initializePurchases()', state.context);
        state.owned.add('the_forge_membership');
        state.callbacks.receiptsReady();
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);
        state.owned.clear();
        state.callbacks.receiptUpdated({});
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), false);
        assert.equal(vm.runInContext('autoModeUnlocked',
            createAutoModePurchaseContext(platform, storage).context), false);
    });

    test(`${platform}: approved Auto Mode purchase remains unlocked after membership expires`, async () => {
        const storage = new Map();
        const state = createAutoModePurchaseContext(platform, storage);
        await vm.runInContext('initializePurchases()', state.context);
        state.callbacks.receiptsReady();
        state.callbacks.approved(state.transaction(['automode_unlock_premium']));
        state.owned.add('the_forge_membership');
        state.callbacks.receiptUpdated({});
        state.owned.clear();
        state.callbacks.receiptUpdated({});
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);
        assert.equal(vm.runInContext('autoModeUnlocked',
            createAutoModePurchaseContext(platform, storage).context), true);
    });
}

test('Auto Mode settings written after migration never grant an entitlement', () => {
    for (const autoMode of ['false', 'true']) {
        for (const visible of ['false', 'true']) {
            const storage = new Map([
                ['autoModeEntitlementsMigrated', 'true'],
                ['autoMode', autoMode], ['autoModeBtnVisible', visible],
            ]);
            const state = createAutoModePurchaseContext('ios-appstore', storage);
            assert.equal(vm.runInContext('autoModeUnlocked', state.context), false);
            assert.equal(vm.runInContext('autoMode', state.context), false);
        }
    }
});

for (const platform of ['ios-appstore', 'android-playstore']) {
    test(`${platform}: a previously visible Auto button preserves access across restores and restarts`, async () => {
        for (const settings of [
            [['autoMode', 'false'], ['autoModeBtnVisible', 'true']],
            [['autoMode', 'true'], ['autoModeBtnVisible', 'true']],
            [['autoModeBtnVisible', 'true']],
        ]) {
            const storage = new Map(settings);
            for (let start = 0; start < 3; start++) {
                const state = createAutoModePurchaseContext(platform, storage);
                assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);
                await vm.runInContext('initializePurchases()', state.context);
                state.callbacks.receiptsReady();
                await vm.runInContext('restoreNativePurchases()', state.context);
                assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);
                if (start === 0) {
                    for (const [key, value] of settings) {
                        assert.equal(storage.get(key), value);
                    }
                }
                // Legacy access is separate from an actual store purchase.
                assert.equal(storage.has('autoModePermanentUnlocked'), false);
                storage.delete('autoMode');
                storage.delete('autoModeBtnVisible');
            }
        }
    });

    test(`${platform}: old settings without a visible Auto button do not grant legacy access`, async () => {
        for (const autoMode of ['false', 'true']) {
            for (const visible of [null, 'false']) {
                const storage = new Map([['autoMode', autoMode]]);
                if (visible !== null) storage.set('autoModeBtnVisible', visible);
                for (let start = 0; start < 2; start++) {
                    const state = createAutoModePurchaseContext(platform, storage);
                    assert.equal(vm.runInContext('autoModeUnlocked', state.context), false);
                    assert.equal(storage.has('autoModeLegacyUnlocked'), false);
                    await vm.runInContext('initializePurchases()', state.context);
                    state.callbacks.receiptsReady();
                    await vm.runInContext('restoreNativePurchases()', state.context);
                    assert.equal(vm.runInContext('autoModeUnlocked', state.context), false);
                }
            }
        }
    });

    test(`${platform}: an existing membership stays temporary after migration`, async () => {
        const storage = new Map([
            ['forgeMembershipActive', 'true'],
            ['autoMode', 'true'], ['autoModeBtnVisible', 'true'],
        ]);
        const state = createAutoModePurchaseContext(platform, storage);
        await vm.runInContext('initializePurchases()', state.context);
        state.owned.add('the_forge_membership');
        state.callbacks.receiptsReady();
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);
        state.owned.clear();
        state.callbacks.receiptUpdated({});
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), false);
        assert.equal(vm.runInContext('autoModeUnlocked',
            createAutoModePurchaseContext(platform, storage).context), false);
    });
}

test('iOS registers every product with App Store using the StoreKit 2 adapter', async () => {
    const state = createPurchaseContext();

    await vm.runInContext('initializePurchases()', state.context);

    assert.equal(state.registered.length, 5);
    assert.ok(state.registered.every(product => product.platform === 'ios-appstore'));
    assert.deepEqual(
        JSON.parse(JSON.stringify(state.initialized)),
        ['ios-appstore']
    );
});

test('native startup works with Capacitor and no Cordova purchase global', async () => {
    const state = createPurchaseContext('android-playstore');
    assert.equal(state.context.CdvPurchase, undefined);
    assert.equal(state.context.window.cordova, undefined);

    await vm.runInContext('nativeInit()', state.context);
    assert.equal(state.registered.length, 5);
    assert.deepEqual(Array.from(state.initialized), ['android-playstore']);
});

test('the shipped bundle registers the Capacitor bridge and loads through nativeInit', () => {
    // Use an isolated process for Node's experimental VM module loader so this
    // test exercises the browser module without changing the other test globals.
    const result = spawnSync(process.execPath, ['--experimental-vm-modules', '-e', `
        const assert = require('node:assert/strict');
        const fs = require('node:fs');
        const vm = require('node:vm');
        const nativeSource = fs.readFileSync('assets/js/native.js', 'utf8');
        const bundle = fs.readFileSync('assets/js/purchase-plugin.js', 'utf8');
        (async () => {
            for (const platform of ['ios', 'android']) {
                for (const cordovaBridge of [false, true]) {
                    const context = vm.createContext({
                        console, setTimeout, clearTimeout, setInterval, clearInterval,
                        navigator: { userAgent: platform },
                        document: { querySelectorAll: () => [] },
                        Capacitor: {
                            getPlatform: () => platform,
                            isNativePlatform: () => true,
                            PluginHeaders: [{ name: 'PurchasePlugin', methods: [] }],
                        },
                        FORGE_PRODUCT_ID: 'forge', AUTO_MODE_PRODUCT_ID: 'auto',
                        ENEMY_CUSTOMIZATION_PRODUCT_ID: 'enemy',
                        FORGE_MEMBERSHIP_PRODUCT_ID: 'membership',
                        FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID: 'membership_lifetime',
                        isForgeLifetimeMembershipActive: () => false,
                        isForgeMembershipActive: () => false,
                    });
                    context.window = context;
                    if (platform === 'android') context.androidBridge = {};
                    if (cordovaBridge) context.cordova = { platformId: platform };
                    let module;
                    let initialized;
                    const script = new vm.Script(nativeSource, {
                        importModuleDynamically: async specifier => {
                            assert.equal(specifier, './purchase-plugin.js');
                            module = new vm.SourceTextModule(bundle, { context });
                            await module.link(() => { throw new Error('Unbundled import'); });
                            await module.evaluate();
                            module.namespace.CdvPurchase.Store.prototype.initialize = async options => {
                                initialized = Array.from(options);
                                return [];
                            };
                            return module;
                        },
                    });
                    script.runInContext(context);
                    await vm.runInContext('nativeInit()', context);
                    assert.ok(module.namespace.CdvPurchase.store);
                    assert.equal(context.CdvPurchaseCapacitor.installed, true);
                    assert.ok(context.Capacitor.Plugins.PurchasePlugin);
                    assert.deepEqual(initialized, [platform === 'ios'
                        ? 'ios-appstore' : 'android-playstore']);
                    if (platform !== 'android') continue;

                    // Exercise the shipped decoder and Play order path, stopping at the native bridge.
                    const api = module.namespace.CdvPurchase;
                    const id = context.FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID;
                    const sent = [];
                    const adapter = {
                        id: api.Platform.GOOGLE_PLAY, ready: true, products: [], receipts: [],
                        checkSupport: api.GooglePlay.Adapter.prototype.checkSupport,
                        log: { info() {}, debug() {} }, context: { getApplicationUsername: () => null },
                        bridge: { buy(ok, fail, sku) { sent.push(sku); ok(); } },
                    };
                    api.store.adapters.list.push(adapter);
                    adapter.products.push({ id, platform: adapter.id }, { id: 'membership', platform: adapter.id });
                    api.store.order = offer => api.GooglePlay.Adapter.prototype.order.call(adapter, offer, {});
                    const base = { formatted_price: '¥1000', price_amount_micros: 1000000000, price_currency_code: 'JPY' };
                    const sale = { ...base, formatted_price: '¥750', price_amount_micros: 750000000,
                        offer_id: 'special', offer_token: 'fixture' };
                    const raw = { productId: id, product_type: 'inapp', product_format: 'v12.0', offers: [base, sale] };
                    context.Capacitor.Plugins.PurchasePlugin = { getAvailableProducts: async () => ({ products: [raw] }) };
                    const button = { setAttribute() {} };
                    const price = { dataset: { iapProduct: id } };
                    context.document.querySelectorAll = s => s === '[data-iap-lifetime]' ? [button]
                        : s === '[data-iap-product]' ? [price] : [];
                    const open = () => vm.runInContext('purchasesReady = true; preparePurchaseUI()', context);
                    await open();
                    assert.equal(price.textContent, '¥750');
                    sale.offer_token = 'renewed';
                    await button.onclick();
                    assert.deepEqual(sent, [id + '@renewed']);
                    // A second option with the same ID would mix the first token with the last price.
                    raw.offers.push({ ...sale, offer_token: 'different', price_amount_micros: 500000000, formatted_price: '¥500' });
                    await open();
                    assert.equal(button.disabled, true);
                    delete raw.offers;
                    Object.assign(raw, base, { product_format: 'v11.0' });
                    await open();
                    assert.equal(price.textContent, '¥1000');
                    await button.onclick();
                    assert.deepEqual(sent, [id + '@renewed', id]);
                    delete raw.price_amount_micros;
                    await open();
                    assert.equal(button.disabled, true, 'missing amount is not a free offer');

                    // Android refreshes every registered SKU even for a Lifetime-only request.
                    const forge = { productId: 'forge', product_type: 'inapp', product_format: 'v12.0',
                        offers: [{ ...base, offer_token: 'old' }] };
                    const initial = new api.GooglePlay.Products(api.store).addProduct({
                        id: 'forge', platform: 'android-playstore', type: api.ProductType.NON_CONSUMABLE,
                    }, forge);
                    adapter.products.push(initial);
                    const forgePrice = { dataset: { iapProduct: 'forge' } };
                    const monthlyPrice = { dataset: { iapProduct: 'membership' } };
                    const select = context.document.querySelectorAll;
                    context.document.querySelectorAll = s => s === '[data-iap-product]'
                        ? [price, forgePrice, monthlyPrice] : select(s);
                    const monthly = { productId: 'membership', product_type: 'subs', product_format: 'v12.0',
                        offers: [{ base_plan_id: 'month', token: 'monthly', pricing_phases: [base] }] };
                    adapter.findOldPurchaseToken = () => null;
                    adapter.bridge.subscribe = (ok, fail, sku) => { sent.push('sub:' + sku); ok(); };
                    Object.assign(raw, base);
                    await open();
                    assert.equal(forgePrice.textContent, '¥1000');
                    forge.offers = [{ ...base, formatted_price: '¥900', price_amount_micros: 900000000,
                        offer_token: 'new' }, sale];
                    context.Capacitor.Plugins.PurchasePlugin.getAvailableProducts = async () => ({ products: [raw, forge, monthly] });
                    sent.length = 0;
                    await Promise.all([button.onclick(), vm.runInContext('buyForgeUnlock()', context)]);
                    assert.deepEqual(sent, [], 'changing the unlock price requires another tap');
                    assert.equal(forgePrice.textContent, '¥900', 'permanent unlock keeps its default offer');
                    assert.equal(monthlyPrice.textContent, '¥1000');
                    await vm.runInContext('buyForgeUnlock()', context);
                    await vm.runInContext('buyForgeMembership()', context);
                    assert.deepEqual(sent, ['forge@new', 'sub:membership@monthly']);

                    // The native bridge sends autoRenewing even for one-time products.
                    for (const plan of [id, 'membership']) {
                        const receipt = new api.GooglePlay.Receipt({
                            productIds: [plan], purchaseToken: 'pending-' + plan, autoRenewing: plan !== id,
                            getPurchaseState: api.GooglePlay.Bridge.PurchaseState.PENDING,
                        }, api.store);
                        adapter.receipts.push(receipt);
                        sent.length = 0;
                        await open();
                        await vm.runInContext('buyForgeMembership()', context);
                        await button.onclick();
                        assert.deepEqual(sent, [], 'an outstanding payment prevents a second plan');
                        api.GooglePlay.Adapter.prototype.onPurchasesUpdated.call(adapter, []);
                        assert.equal(receipt.transactions[0].state, api.TransactionState.CANCELLED);
                        assert.equal(receipt.transactions[0].isPending, true);
                        await open();
                        await vm.runInContext('buyForgeMembership()', context);
                        await button.onclick();
                        assert.deepEqual(sent, ['sub:membership@monthly', id], 'cancelled ' + plan + ' allows retries');
                    }
                }
            }
        })().then(() => process.exit(0)).catch(error => {
            console.error(error);
            process.exit(1);
        });
    `], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 10000 });

    assert.equal(result.status, 0, result.stderr + result.stdout);
});

test('web and desktop builds skip the native purchase store', async () => {
    const web = createPurchaseContext('web');
    await vm.runInContext('nativeInit()', web.context);
    assert.equal(web.registered.length, 0);

    const desktop = createPurchaseContext();
    desktop.context.window.electronAPI = {};
    await vm.runInContext('nativeInit()', desktop.context);
    assert.equal(desktop.registered.length, 0);
    assert.ok(desktop.unlocked.some(entry => entry[0] === 'forge' && entry[1] === 'desktop'));
});

test('StoreKit 2 launch and restore approvals reapply unlocks without purchase UI', async () => {
    const state = createPurchaseContext();
    const statuses = [];
    state.context.showPurchaseStatus = key => statuses.push(key);
    await vm.runInContext('initializePurchases()', state.context);
    state.callbacks.receiptsReady();

    const transaction = state.transaction(['automode_unlock_premium']);
    state.callbacks.approved(transaction);
    state.callbacks.approved(transaction);

    assert.ok(state.unlocked.filter(entry => entry[0] === 'auto').every(entry => entry[2] === false));
    assert.equal(statuses.includes('iap-status-purchased'), false);
    assert.equal(state.finishCount, 2);
});

test('an explicit purchase opens its UI once even when approved is redelivered', async () => {
    const state = createPurchaseContext();
    const statuses = [];
    state.context.showPurchaseStatus = key => statuses.push(key);
    await vm.runInContext('initializePurchases()', state.context);
    state.callbacks.receiptsReady();
    state.products.set('automode_unlock_premium', {
        getOffer: () => ({ order: async () => undefined }),
    });

    await vm.runInContext('buyAutoModeUnlock()', state.context);
    const transaction = state.transaction(['automode_unlock_premium']);
    state.callbacks.approved(transaction);
    state.callbacks.approved(transaction);

    assert.equal(state.unlocked.filter(entry => entry[0] === 'auto' && entry[2] === true).length, 1);
    assert.equal(statuses.filter(key => key === 'iap-status-purchased').length, 1);
});

test('loaded receipts activate and revoke the subscription entitlement', async () => {
    const state = createPurchaseContext();
    await vm.runInContext('initializePurchases()', state.context);

    state.owned.add('the_forge_membership');
    state.callbacks.receiptsReady();
    assert.equal(state.activeMembershipStates.at(-1), true);

    state.owned.delete('the_forge_membership');
    state.callbacks.receiptUpdated({});
    assert.equal(state.activeMembershipStates.at(-1), false);
});

test('approved local purchases are granted and restore uses the store adapter', async () => {
    const state = createPurchaseContext('android-playstore');
    await vm.runInContext('initializePurchases()', state.context);
    state.callbacks.receiptsReady();

    state.callbacks.approved(state.transaction([
        'forge_unlock_premium',
        'the_forge_membership',
    ]));
    assert.ok(state.unlocked.some(entry => entry[0] === 'forge' && entry[1] === 'purchase'));
    assert.equal(state.activeMembershipStates.at(-1), true);
    assert.equal(state.finishCount, 1);

    await vm.runInContext('restoreNativePurchases()', state.context);
    assert.equal(state.restoreCount, 1);
});

test('Apple legal terms are shown only for App Store purchases', () => {
    for (const [platform, expectedHidden] of [
        ['ios-appstore', false],
        ['android-playstore', true],
        ['web', true],
    ]) {
        const state = createPurchaseContext(platform);
        const appleLegal = { hidden: true };
        state.context.testRoot = {
            querySelectorAll: selector => selector === '[data-iap-apple-only]'
                ? [appleLegal]
                : [],
        };

        vm.runInContext('refreshPurchaseUI(testRoot)', state.context);

        assert.equal(appleLegal.hidden, expectedHidden, platform);
    }
});

test('every purchase dialog marks the Apple EULA as iOS-only', () => {
    for (const file of ['automode.js', 'main.js', 'forge.js']) {
        const dialogSource = fs.readFileSync(
            path.resolve(__dirname, '../assets/js', file),
            'utf8'
        );
        assert.match(
            dialogSource,
            /<span data-iap-apple-only hidden>.*stdeula\/.*<\/span>/,
            file
        );
    }
});

for (const platform of ['ios-appstore', 'android-playstore']) {
    test(`${platform}: lifetime is a separate non-consumable and can be purchased while subscribed`, async () => {
        const state = createPurchaseContext(platform);
        await vm.runInContext('initializePurchases()', state.context);
        const lifetime = state.registered.find(product => product.id === 'the_forge_membership_lifetime');
        assert.equal(lifetime.type, 'non consumable');
        state.owned.add('the_forge_membership');
        state.callbacks.receiptsReady();
        let orders = 0;
        state.products.set(lifetime.id, { getOffer: () => ({ order: async () => { orders += 1; } }) });
        await vm.runInContext('buyForgeLifetimeMembership()', state.context);
        state.callbacks.approved(state.transaction([lifetime.id]));
        assert.equal(orders, 1);
        assert.equal(state.lifetimeMembershipStates.at(-1), true);
        assert.equal(state.finishCount, 1);
        await vm.runInContext('buyForgeLifetimeMembership()', state.context);
        assert.equal(orders, 1, 'a lifetime owner cannot buy it again');
    });

    test(`${platform}: restored lifetime retains all benefits through subscription expiry and restart`, async () => {
        const storage = new Map();
        const state = createAutoModePurchaseContext(platform, storage);
        const forgeStates = [];
        const enemyStates = [];
        state.context.setForgeEntitlement = (source, active) => forgeStates.push(active);
        state.context.setEnemyCustomizationMembershipActive = active => enemyStates.push(active);
        const playerSource = fs.readFileSync(path.resolve(__dirname, '../assets/js/player.js'), 'utf8');
        vm.runInContext(playerSource.slice(
            playerSource.indexOf('const BASE_MAX_INVENTORY_ITEMS'),
            playerSource.indexOf('function getFallbackCompanionBonuses')
        ), state.context);
        await vm.runInContext('initializePurchases()', state.context);
        state.callbacks.receiptsReady();
        state.owned.add('the_forge_membership_lifetime');
        state.owned.add('the_forge_membership');
        await vm.runInContext('restoreNativePurchases()', state.context);
        state.owned.delete('the_forge_membership');
        state.callbacks.receiptUpdated({});
        assert.equal(storage.get('forgeLifetimeMembershipActive'), 'true');
        assert.equal(storage.has('forgeMembershipActive'), false);
        assert.equal(vm.runInContext('isForgeMembershipActive()', state.context), true);
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);
        assert.equal(vm.runInContext('getMaxInventoryItems()', state.context), 150);
        assert.equal(vm.runInContext('applyForgeMembershipGoldBonus(100)', state.context), 110);
        assert.equal(vm.runInContext('applyForgeMembershipRestingRecoveryBonus(10)', state.context), 20);
        assert.match(vm.runInContext('getPlayerDisplayName("Hero")', state.context), /Forge Member/);
        assert.equal(forgeStates.at(-1), true);
        assert.equal(enemyStates.at(-1), true);
        // Cached ownership provides offline access before store receipts arrive.
        const restarted = createAutoModePurchaseContext(platform, storage);
        await vm.runInContext('nativeInit()', restarted.context);
        assert.equal(vm.runInContext('isForgeMembershipActive()', restarted.context), true);
        assert.equal(vm.runInContext('autoModeUnlocked', restarted.context), true);
        assert.equal(storage.has('autoModePermanentUnlocked'), false);
        await vm.runInContext('initializePurchases()', restarted.context);
        restarted.owned.add('the_forge_membership_lifetime');
        restarted.callbacks.receiptsReady();
        assert.equal(vm.runInContext('isForgeMembershipActive()', restarted.context), true);
    });

    test(`${platform}: a revoked lifetime receipt removes benefits unless the subscription remains active`, async () => {
        const state = createAutoModePurchaseContext(platform);
        await vm.runInContext('initializePurchases()', state.context);
        state.owned.add('the_forge_membership_lifetime');
        state.callbacks.receiptsReady();
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);
        state.owned.clear();
        state.callbacks.receiptUpdated({});
        assert.equal(vm.runInContext('isForgeLifetimeMembershipActive()', state.context), false);
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), false);
        state.owned.add('the_forge_membership');
        state.callbacks.receiptUpdated({});
        assert.equal(vm.runInContext('isForgeMembershipActive()', state.context), true);
        assert.equal(vm.runInContext('autoModeUnlocked', state.context), true);
    });
}

test('a configured validator must verify lifetime before benefits are granted', async () => {
    const state = createPurchaseContext();
    state.context.window.IAP_VALIDATOR_URL = 'https://validator.example.test';
    await vm.runInContext('initializePurchases()', state.context);
    state.callbacks.receiptsReady();
    const transaction = state.transaction(['the_forge_membership_lifetime']);
    let verifications = 0;
    transaction.verify = () => { verifications += 1; };
    state.callbacks.approved(transaction);
    assert.equal(verifications, 1);
    assert.equal(state.lifetimeMembershipStates.at(-1), false);
    state.callbacks.unverified({});
    assert.equal(state.lifetimeMembershipStates.at(-1), false);
    state.owned.add('the_forge_membership_lifetime');
    state.callbacks.verified({ finish() {} });
    assert.equal(state.lifetimeMembershipStates.at(-1), true);
});

test('membership overview shows standalone unlocks without Auto Attack or extra buy buttons', () => {
    const start = mainSource.indexOf('defaultModalElement.innerHTML = `', mainSource.indexOf('forgeMembership.onclick'));
    const template = mainSource.slice(mainSource.indexOf('`', start), mainSource.indexOf('`;', start) + 1);
    for (const platform of ['android-playstore', 'ios-appstore', 'web', 'desktop']) {
        const { context } = createPurchaseContext(platform);
        if (platform === 'desktop') context.window.electronAPI = {};
        const markup = vm.runInContext(template, context);
        const overview = markup.split('<div class="forge-unlock-options">')[0];
        if (platform === 'web' || platform === 'desktop') {
            assert.ok(overview.includes('forge-membership-description'));
            assert.ok(!overview.includes('data-iap-product'));
            continue;
        }
        assert.doesNotMatch(markup, /data-i18n="auto-attack"|Auto Attack/, platform);
        assert.ok(overview.includes('data-i18n="iap-separate-unlocks"'));
        assert.match(overview, /data-i18n="menu".*?data-i18n="auto-mode".*?data-iap-product="automode_unlock_premium"/s);
        assert.match(overview, /data-i18n="inventory".*?data-i18n="the-forge".*?data-iap-product="forge_unlock_premium"/s);
        assert.equal(overview.match(/<button/g).length, 1, 'only the close button');
    }
});

test('membership overview uses current individual prices unless access is unlocked or included', async () => {
    const { context, products, callbacks, owned } = createPurchaseContext('android-playstore');
    const auto = { dataset: { iapStandalone: '', iapProduct: context.AUTO_MODE_PRODUCT_ID } };
    const forge = { dataset: { iapStandalone: '', iapProduct: context.FORGE_PRODUCT_ID } };
    context.autoModeEntitlements = { legacy: true, purchase: false };
    context.forgeEntitlements = { purchase: false };
    context.document.querySelectorAll = selector => selector === '[data-iap-product]' ? [auto, forge] : [];
    vm.runInContext('refreshPurchaseUI()', context);
    assert.equal(auto.textContent, 'title-unlocked-label', 'legacy access also works offline');
    await vm.runInContext('initializePurchases()', context);
    context.autoModeEntitlements.legacy = false;
    products.set(context.AUTO_MODE_PRODUCT_ID, { pricing: { price: '2,49 €' } });
    callbacks.receiptsReady();
    assert.equal(auto.textContent, 'iap-price-one-time:2,49 €');
    assert.equal(forge.textContent, 'iap-status-unavailable');
    products.set(context.FORGE_PRODUCT_ID, { pricing: { price: '3,79 €' } });
    callbacks.productUpdated();
    assert.equal(forge.textContent, 'iap-price-one-time:3,79 €');
    context.forgeEntitlements.purchase = true;
    owned.add(context.FORGE_MEMBERSHIP_PRODUCT_ID);
    callbacks.receiptUpdated();
    vm.runInContext('refreshPurchaseUI()', context);
    assert.equal(auto.textContent, 'iap-included');
    assert.equal(forge.textContent, 'title-unlocked-label');
    owned.clear();
    callbacks.receiptUpdated();
    vm.runInContext('refreshPurchaseUI()', context);
    assert.equal(auto.textContent, 'iap-price-one-time:2,49 €');
    assert.equal(forge.textContent, 'title-unlocked-label');
});

test('membership overview explains separate unlocks in every locale', () => {
    const dir = path.resolve(__dirname, '../assets/locales');
    for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.json'))) {
        const locale = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        for (const key of ['iap-separate-unlocks', 'iap-forge-token-access', 'iap-included']) {
            assert.ok(typeof locale[key] === 'string' && locale[key].trim(), `${file}: ${key}`);
        }
        assert.match(locale['iap-price-one-time'], /\{price\}/);
        if (file === 'en.json') {
            assert.match(locale['forge-membership-benefit-premium'], /Forge and Auto Mode/);
        }
    }
});

test('membership UI shows store prices, permits subscription upgrades, and keeps subscription management separate', async () => {
    const state = createPurchaseContext();
    const lifetimePrice = { dataset: { iapProduct: 'the_forge_membership_lifetime' } };
    const monthlyPrice = { dataset: { iapProduct: 'the_forge_membership' } };
    const button = () => ({ setAttribute(key, value) { this[key] = value; } });
    const lifetime = button();
    const monthly = button();
    const manage = button();
    const note = {};
    state.context.testRoot = {
        querySelectorAll: selector => ({
            '[data-iap-product]': [lifetimePrice, monthlyPrice],
            '[data-iap-lifetime]': [lifetime],
            '[data-iap-subscribe]': [monthly],
            '[data-iap-manage-subscriptions]': [manage],
            '[data-iap-lifetime-subscription-note]': [note],
        })[selector] || [],
    };
    vm.runInContext('refreshPurchaseUI(testRoot)', state.context);
    assert.equal(lifetime.disabled, true);
    await vm.runInContext('initializePurchases()', state.context);
    state.products.set('the_forge_membership_lifetime', {
        pricing: { price: '$11.99' }, getOffer: () => ({ order: async () => undefined }),
    });
    state.products.set('the_forge_membership', { pricing: { price: '$1.29' } });
    state.callbacks.receiptsReady();
    vm.runInContext('refreshPurchaseUI(testRoot)', state.context);
    assert.equal(lifetimePrice.textContent, 'iap-price-one-time:$11.99');
    assert.equal(monthlyPrice.textContent, 'iap-price-per-month:$1.29');
    assert.equal(lifetime.disabled, false);
    assert.equal(monthly.disabled, false);
    assert.equal(manage.hidden, true);
    state.owned.add('the_forge_membership');
    state.callbacks.receiptUpdated({});
    vm.runInContext('refreshPurchaseUI(testRoot)', state.context);
    assert.equal(lifetime.disabled, false);
    assert.equal(monthly.disabled, true);
    assert.equal(note.hidden, false);
    state.owned.add('the_forge_membership_lifetime');
    state.callbacks.receiptUpdated({});
    vm.runInContext('refreshPurchaseUI(testRoot)', state.context);
    assert.equal(lifetime.disabled, true);
    assert.equal(monthly.textContent, 'forge-membership-lifetime-owned');
    assert.equal(manage.hidden, false, 'both owned: existing subscription can still be cancelled');
    state.owned.delete('the_forge_membership');
    state.callbacks.receiptUpdated({});
    vm.runInContext('refreshPurchaseUI(testRoot)', state.context);
    assert.equal(manage.hidden, true, 'lifetime alone is not a subscription');
    state.products.delete('the_forge_membership_lifetime');
    state.owned.clear();
    state.callbacks.receiptUpdated({});
    vm.runInContext('refreshPurchaseUI(testRoot)', state.context);
    assert.equal(lifetime.disabled, true, 'unconfigured products cannot be purchased');
    assert.equal(lifetimePrice.textContent, 'iap-status-unavailable');
});

const lifetimeId = 'the_forge_membership_lifetime';

async function playLifetime() {
    const state = createPurchaseContext('android-playstore');
    const orders = [];
    state.context.document.addEventListener = (name, handler) => { state.callbacks[name] = handler; };
    const button = { setAttribute() {} };
    const price = { dataset: { iapProduct: lifetimeId } };
    const oldPrice = {}, badge = {}, summaryPercent = {};
    const summaryBadge = { hidden: true, querySelector: () => summaryPercent };
    const discount = { hidden: true, querySelector: tag => tag === 's' ? oldPrice : badge };
    const product = {
        offers: [],
        get pricing() { return this.offers[0]?.pricingPhases[0]; },
        getOffer() { return this.offers[0]; },
    };
    const offer = (name, price, priceMicros, currency = 'EUR') => ({
        id: name ? `${lifetimeId}@${name}` : lifetimeId,
        token: name || undefined,
        pricingPhases: [{ price, priceMicros, currency }],
        async order() { orders.push(this); },
    });
    state.context.document.querySelectorAll = selector => ({
        '[data-iap-product]': [price], '[data-iap-lifetime]': [button],
        '[data-iap-lifetime-discount]': [discount], '[data-iap-lifetime-badge]': [summaryBadge],
    })[selector] || [];
    state.products.set(lifetimeId, product);
    await vm.runInContext('initializePurchases()', state.context);
    state.callbacks.receiptsReady();
    return { ...state, price, button, product, orders, offer, oldPrice, badge, discount, summaryBadge, summaryPercent };
}

test('collapsed direct dialogs advertise only the current eligible Lifetime discount', async () => {
    const { offer, product, callbacks, owned, summaryBadge, summaryPercent, badge, orders } = await playLifetime();
    const base = offer('', '€10', 10000000);
    const sale = offer('special', '€7', 7000000);
    for (const [offers, expected] of [
        [[base], null], [[base, sale], '−30%'], [[base, offer('other', '€8', 8000000)], '−20%'],
        [[base, offer('small', '€9.99', 9990000)], null], [[sale], null], [[base, sale], '−30%'],
    ]) {
        product.offers = offers;
        callbacks.productUpdated(product);
        assert.equal(summaryBadge.hidden, !expected);
        if (expected) {
            assert.equal(summaryPercent.textContent, expected);
            assert.equal(summaryPercent.textContent, badge.textContent);
        }
    }
    owned.add(lifetimeId);
    callbacks.receiptUpdated({});
    callbacks.productUpdated(product);
    assert.equal(summaryBadge.hidden, true);
    assert.deepEqual(orders, []);
});

test('Play Lifetime displays and orders the lowest localized offer in either order', async () => {
    const { offer, product, button, price, orders, callbacks } = await playLifetime();
    const base = offer('', '12,99 €', 12990000);
    const best = offer('promo', '9,09 €', 9090000);
    const other = offer('other', '10,99 €', 10990000);
    for (const offers of [[base, other, best], [best, base, other]]) {
        product.offers = offers;
        callbacks.productUpdated(product);
        assert.equal(price.textContent, 'iap-price-one-time:9,09 €');
        assert.equal(button.disabled, false);
        await button.onclick();
        assert.equal(orders.pop(), best);
    }
});

test('Play Lifetime does not compare currencies, unusable prices or unorderable discounts', async () => {
    const { offer, product, button, price, orders, callbacks } = await playLifetime();
    const base = offer('', '₩12,000', 12000000000, 'KRW');
    const invalid = [
        offer('bad', 'NaN', NaN), offer('negative', 'bad', -1), offer('empty', '', 1),
        { ...offer('missing', '₩1', 1000000, 'KRW'), token: undefined },
        { ...offer('locked', '₩1', 1000000, 'KRW'), canPurchase: false },
        { ...offer('other', '₩1', 1000000, 'KRW'), id: 'another_product' },
        { ...offer('phases', '₩1', 1000000, 'KRW'), pricingPhases: [] },
    ];
    product.offers = [...invalid, offer('foreign', '$2', 2000000, 'USD'), base];
    callbacks.productUpdated(product);
    assert.equal(price.textContent, 'iap-price-one-time:₩12,000');
    await button.onclick();
    assert.equal(orders.pop(), base);
    product.offers = invalid;
    callbacks.productUpdated(product);
    assert.equal(price.textContent, 'iap-status-unavailable');
    assert.equal(button.disabled, true);
    await button.onclick();
    assert.equal(orders.length, 0);
});

test('Play compares with the regular option only and removes the discount when it ends', async () => {
    const { offer, product, callbacks, price, discount, oldPrice, badge } = await playLifetime();
    const base = offer('', '12,99 €', 12990000);
    const sale = offer('promo', '9,09 €', 9090000);
    product.offers = [sale, offer('other', '15 €', 15000000), base];
    callbacks.productUpdated(product);
    assert.equal(discount.hidden, false);
    assert.equal(oldPrice.textContent, '12,99 €');
    assert.equal(badge.textContent, '−30%');
    product.offers = [base];
    callbacks.productUpdated(product);
    assert.equal(price.textContent, 'iap-price-one-time:12,99 €');
    assert.equal(discount.hidden, true);
    for (const offers of [[sale], [base, offer('equal', '12,99 €', 12990000)]]) {
        product.offers = offers;
        callbacks.productUpdated(product);
        assert.equal(discount.hidden, true);
    }
});

test('a stale Lifetime button cannot silently switch to a different price or offer', async () => {
    const { offer, product, button, price, orders, callbacks } = await playLifetime();
    const sale = offer('promo', '£7', 7000000, 'GBP');
    const base = offer('', '£10', 10000000, 'GBP');
    product.offers = [sale, base];
    callbacks.productUpdated(product);
    product.offers = [base];
    await button.onclick();
    assert.equal(orders.length, 0);
    assert.equal(price.textContent, 'iap-price-one-time:£10');
    Object.assign(base.pricingPhases[0], { price: '£12', priceMicros: 12000000 });
    await button.onclick();
    assert.equal(orders.length, 0);
    assert.equal(price.textContent, 'iap-price-one-time:£12');
    await button.onclick();
    assert.deepEqual(orders, [base]);
});

test('Play rechecks the visible quote before checkout and never orders after expiry or a failed lookup', async () => {
    const { context, price, button, product, products, orders, offer, discount, callbacks } = await playLifetime();
    const base = offer('', '€10', 10000000);
    const sale = offer('sale', '€7', 7000000);
    product.offers = [base]; // The initial store catalog can be stale.
    let offers = [base, sale];
    context.mockPurchaseApi.GooglePlay = { Products: class {
        addProduct(registration, raw) {
            assert.equal(registration.id, lifetimeId);
            return { offers: raw.offers };
        }
    } };
    context.setTimeout = setTimeout;
    context.clearTimeout = clearTimeout;
    context.window.Capacitor.Plugins = { PurchasePlugin: {
        async getAvailableProducts({ inAppSkus }) {
            assert.deepEqual(Array.from(inAppSkus), [lifetimeId]);
            if (!offers) throw new Error('offline');
            return { products: [{ productId: lifetimeId, product_type: 'inapp', offers }] };
        },
    } };
    const open = () => vm.runInContext('preparePurchaseUI()', context);
    const loading = open();
    assert.equal(button.disabled, true);
    assert.equal(price.textContent, 'iap-price-loading', 'do not flash a stale price while loading');
    await loading;
    assert.equal(price.textContent, 'iap-price-one-time:€7');
    offers = [base];
    await button.onclick();
    assert.equal(orders.length, 0);
    assert.equal(discount.hidden, true);
    assert.equal(price.textContent, 'iap-price-one-time:€10');
    offers = [sale, base];
    await callbacks.productUpdated({ id: lifetimeId });
    assert.equal(price.textContent, 'iap-price-one-time:€7', 'store updates refresh the visible quote');
    const refreshed = offer('sale', '€7', 7000000);
    offers = [base, refreshed];
    await Promise.all([button.onclick(), button.onclick()]);
    assert.deepEqual(orders, [refreshed]);
    offers = null;
    await button.onclick();
    assert.equal(orders.length, 1);
    assert.equal(button.disabled, true);
    assert.equal(discount.hidden, true);
    offers = [base];
    await open();
    assert.equal(button.disabled, false);
    const monthly = { order: async () => { orders.push(monthly); } };
    products.set('the_forge_membership', { getOffer: () => monthly });
    const first = button.onclick();
    await vm.runInContext('buyForgeMembership()', context);
    await first;
    assert.deepEqual(orders, [refreshed, monthly], 'switching plans cancels the Lifetime tap');
    const pending = button.onclick();
    button.isConnected = false;
    await pending;
    assert.deepEqual(orders, [refreshed, monthly], 'closing the dialog cancels the pending tap');
    button.isConnected = true;
    const reopening = open();
    const subscription = vm.runInContext('buyForgeMembership()', context);
    button.isConnected = false;
    await Promise.all([reopening, subscription]);
    assert.deepEqual(orders, [refreshed, monthly], 'a competing tap cannot outlive the dialog either');
});

async function deferredPlayCatalog() {
    const state = await playLifetime();
    const { context, products, orders } = state;
    const monthly = context.FORGE_MEMBERSHIP_PRODUCT_ID;
    const forge = context.FORGE_PRODUCT_ID;
    const raw = (id, token) => ({
        productId: id, product_type: id === monthly ? 'subs' : 'inapp', pricing: { price: '€5' },
        offers: [{ async order() { orders.push(token); } }], getOffer() { return this.offers[0]; },
    });
    products.set(monthly, raw(monthly, 'old monthly'));
    products.set(forge, raw(forge, 'old forge'));
    const requests = [];
    context.window.Capacitor.Plugins = { PurchasePlugin: {
        getAvailableProducts: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    } };
    context.mockPurchaseApi.GooglePlay = { Products: class { addProduct(registration, raw) { return raw; } } };
    context.setTimeout = callback => { requests.at(-1).timeout = callback; };
    context.clearTimeout = () => {};
    return { ...state, monthly, forge, raw, requests };
}

test('a failed Play refresh invalidates cached and initial quotes until each product is reconciled', async () => {
    const { context, orders, requests, monthly, forge, raw } = await deferredPlayCatalog();
    const open = () => context.preparePurchaseUI();
    const initial = open();
    requests[0].resolve({ products: [raw(forge, 'cached forge')] });
    await initial;
    const refresh = open();
    const tap = context.buyForgeMembership();
    requests[1].reject(new Error('offline'));
    await Promise.all([refresh, tap]);
    await context.buyForgeMembership();
    await context.buyForgeUnlock();
    assert.deepEqual(orders, []);
    const retry = open();
    requests[2].resolve({ products: [raw(monthly, 'fresh monthly')] });
    await retry;
    await context.buyForgeMembership();
    await context.buyForgeUnlock();
    assert.deepEqual(orders, ['fresh monthly']);
});

test('a Play timeout drops taps and prevents another native query until the first settles', async () => {
    const { context, orders, requests, forge, raw } = await deferredPlayCatalog();
    const opening = context.preparePurchaseUI();
    const tap = context.buyForgeUnlock();
    requests[0].timeout();
    await Promise.all([opening, tap]);
    await context.buyForgeUnlock();
    assert.deepEqual(orders, []);
    const reopening = context.preparePurchaseUI();
    const anotherTap = context.buyForgeUnlock();
    assert.equal(requests.length, 1);
    requests[0].resolve({ products: [raw(forge, 'late')] });
    await Promise.all([reopening, anotherTap]);
    assert.deepEqual(orders, [], 'late results must not replay a tap');
    const retry = context.preparePurchaseUI();
    requests[1].resolve({ products: [raw(forge, 'fresh')] });
    await retry;
    await context.buyForgeUnlock();
    assert.deepEqual(orders, ['fresh']);
});

test('Play rechecks ownership, pending payments and offer eligibility after waiting for prices', async () => {
    for (const change of ['lifetime', 'monthly', 'forge', 'pending', 'ineligible']) {
        const { context, orders, requests, owned, callbacks, transaction, monthly, forge, raw } = await deferredPlayCatalog();
        const unlock = change === 'forge' || change === 'ineligible';
        const opening = context.preparePurchaseUI();
        const tap = unlock ? context.buyForgeUnlock() : context.buyForgeMembership();
        const fresh = raw(unlock ? forge : monthly, change);
        if (change === 'pending') {
            context.mockPurchaseApi.store.localTransactions = [{ ...transaction([lifetimeId]), isPending: true }];
        } else if (change === 'ineligible') {
            fresh.offers[0].canPurchase = false;
        } else {
            owned.add(change === 'lifetime' ? lifetimeId : fresh.productId);
            callbacks.receiptUpdated({});
        }
        requests[0].resolve({ products: [fresh] });
        await Promise.all([opening, tap]);
        assert.deepEqual(orders, [], change);
    }
});

test('Lifetime has a hidden comparison row and the global CSS reset cannot erase the strike-through', () => {
    const { context } = createPurchaseContext();
    const markup = vm.runInContext(`getForgeMembershipMarkup('subscribe')`, context);
    assert.match(markup, /data-iap-lifetime-discount hidden><s><\/s> <bdi/);
    const css = fs.readFileSync(path.resolve(__dirname, '../assets/css/style.css'), 'utf8');
    assert.match(css.match(/\[data-iap-lifetime-discount\] s\s*\{[^}]*\}/)?.[0] || '', /text-decoration:\s*line-through/);
});

test('Play blocks other plans until the native order settles, even across a visibility change', async () => {
    const { context, callbacks, offer, product, products, button, orders } = await playLifetime();
    const lifetime = offer('', '€10', 10000000);
    let rejectOrder;
    lifetime.order = () => new Promise((resolve, reject) => {
        orders.push('lifetime');
        rejectOrder = reject;
    });
    product.offers = [lifetime];
    callbacks.productUpdated(product);
    products.set('the_forge_membership', { getOffer: () => ({ async order() { orders.push('monthly'); } }) });
    const monthly = () => vm.runInContext('buyForgeMembership()', context);
    const pending = button.onclick();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(orders, ['lifetime']);
    context.document.hidden = true;
    callbacks.visibilitychange();
    context.document.hidden = false;
    callbacks.visibilitychange();
    await monthly();
    assert.deepEqual(orders, ['lifetime']);
    context.console = { error() {} };
    rejectOrder(new Error('order failed'));
    await pending;
    await monthly();
    assert.deepEqual(orders, ['lifetime', 'monthly'], 'rejection releases the order guard');
});

test('a pending Play payment blocks both membership plans after the order resolves, not other unlocks', async () => {
    for (const id of [lifetimeId, 'the_forge_membership']) {
        const { context, callbacks, offer, product, products, button, orders, transaction, owned } = await playLifetime();
        const lifetime = offer('', '€10', 10000000);
        product.offers = [lifetime];
        callbacks.productUpdated(product);
        const monthly = () => vm.runInContext('buyForgeMembership()', context);
        products.set('the_forge_membership', { getOffer: () => ({ async order() { orders.push('monthly'); } }) });
        products.set('forge_unlock_premium', { getOffer: () => ({ async order() { orders.push('forge'); } }) });
        await (id === lifetimeId ? button.onclick() : monthly());
        const pending = { ...transaction([id]), isPending: true };
        context.mockPurchaseApi.store.localTransactions = [pending];
        callbacks.receiptUpdated({});
        await monthly();
        await button.onclick();
        await vm.runInContext('buyForgeUnlock()', context);
        assert.deepEqual(orders, [id === lifetimeId ? lifetime : 'monthly', 'forge']);
        assert.equal(context.isForgeMembershipActive(), false);

        pending.isPending = false;
        context.mockPurchaseApi.store.localTransactions.push({ ...transaction(['forge_unlock_premium']), isPending: true });
        owned.add('the_forge_membership');
        callbacks.receiptUpdated({});
        await button.onclick();
        assert.equal(orders[2], lifetime, 'paid members can upgrade even with an unrelated pending unlock');
    }
});

test('leaving Play checkout or requesting restore cancels a pending Lifetime price check', async () => {
    const { context, callbacks, offer, orders, product, button } = await playLifetime();
    product.offers = [offer('', '€10', 10000000)];
    callbacks.productUpdated(product);
    const leaving = button.onclick();
    context.document.hidden = true;
    callbacks.visibilitychange();
    context.document.hidden = false;
    await leaving;
    assert.equal(orders.length, 0);
    const restoring = button.onclick();
    await vm.runInContext('restoreNativePurchases()', context);
    await restoring;
    assert.equal(orders.length, 0);
});

test('Play hides sale pricing from Lifetime owners and restores it when ownership ends', async () => {
    const { button, discount, product, offer, callbacks, price, owned, orders } = await playLifetime();
    product.offers = [offer('', '€10', 10000000), offer('deal', '€7', 7000000)];
    owned.add(lifetimeId);
    callbacks.receiptUpdated({});
    callbacks.productUpdated(product);
    assert.equal(button.disabled, true);
    assert.equal(discount.hidden, true);
    assert.equal(price.hidden, true);
    await button.onclick();
    assert.equal(orders.length, 0);
    owned.clear();
    callbacks.receiptUpdated({});
    callbacks.productUpdated(product);
    assert.equal(price.hidden, false);
    assert.equal(discount.hidden, false);
    assert.equal(button.disabled, false);
});

test('web lifetime button opens the same stores as the other purchase buttons', () => {
    for (const userAgent of ['Mozilla/5.0 (Linux; Android 15)', 'Mozilla/5.0 (iPhone)', 'Mozilla/5.0 (Macintosh)']) {
        const state = createPurchaseContext('web');
        const opened = [];
        state.context.navigator = { userAgent };
        state.context.ratingSystem = { openGooglePlayForRating: () => opened.push('google-play') };
        state.context.FORGE_PURCHASE_URL = 'https://werkstattl.itch.io/quick-dungeon-crawler-on-demand/purchase';
        state.context.window.open = url => opened.push(url);
        const lifetime = { setAttribute() {} };
        const lifetimePrice = { dataset: { iapProduct: 'the_forge_membership_lifetime' } };
        state.context.testRoot = {
            querySelectorAll: selector => ({
                '[data-iap-lifetime]': [lifetime],
                '[data-iap-product]': [lifetimePrice],
            })[selector] || [],
        };

        vm.runInContext('preparePurchaseUI(testRoot)', state.context);
        assert.equal(lifetime.disabled, false);
        assert.equal(lifetimePrice.textContent, 'forge-membership-lifetime-price');
        lifetime.onclick();
        assert.deepEqual(opened, [/Android/i.test(userAgent)
            ? 'google-play' : state.context.FORGE_PURCHASE_URL]);

        state.lifetimeMembershipStates.push(true);
        vm.runInContext('refreshPurchaseUI(testRoot)', state.context);
        assert.equal(lifetime.disabled, true);
        lifetime.onclick();
        assert.equal(opened.length, 1, 'existing lifetime owners cannot buy again');
    }
});

test('all purchase screens share membership benefits and offer lifetime before monthly with translated terms', () => {
    const state = createPurchaseContext('web');
    for (const [file, buttonId] of [
        ['main.js', 'forge-membership-subscribe'],
        ['forge.js', 'forge-buy-membership'],
        ['automode.js', 'auto-mode-buy-membership'],
    ]) {
        const dialog = fs.readFileSync(path.resolve(__dirname, '../assets/js', file), 'utf8');
        const direct = file !== 'main.js';
        const render = direct ? 'getMembershipComparisonMarkup' : 'getForgeMembershipMarkup';
        assert.ok(dialog.includes(`\${${render}("${buttonId}")}`), file);
        const markup = vm.runInContext(`${render}('${buttonId}')`, state.context);
        if (direct) {
            assert.match(markup, /<details class="iap-comparison">\s*<summary>/);
            assert.match(markup, /data-i18n="iap-compare-memberships"[\s\S]*data-iap-lifetime-badge hidden[\s\S]*<\/summary>/);
            assert.ok(markup.indexOf('data-iap-subscribe') < markup.indexOf('</details>'));
            const id = file === 'forge.js' ? 'forge' : 'auto-mode';
            const comparison = dialog.indexOf(`getMembershipComparisonMarkup("${buttonId}")`);
            const primary = dialog.indexOf(`id="${id}-buy-permanent"`);
            assert.ok(primary >= 0 && primary < comparison, file);
            assert.ok(dialog.indexOf('data-iap-restore', comparison) > comparison, file);
            assert.match(dialog, new RegExp(`data-i18n="iap-${id}-only"`));
        } else {
            assert.doesNotMatch(markup, /<details|data-iap-lifetime-badge/);
        }
        for (const benefit of ['premium', 'inventory', 'resting', 'gold', 'title', 'supports-development']) {
            assert.equal(markup.split(`data-i18n="forge-membership-benefit-${benefit}"`).length - 1, 1, `${file}: ${benefit}`);
        }
        assert.ok(markup.indexOf('data-i18n="forge-membership-lifetime"') < markup.indexOf('data-i18n="forge-membership-monthly"'), file);
        assert.ok(markup.includes(`id="${buttonId}" type="button" data-iap-subscribe`), file);
        assert.ok(markup.includes('data-iap-lifetime'), file);
        assert.ok(markup.includes('data-iap-product="the_forge_membership_lifetime"'), file);
        assert.ok(markup.includes('data-iap-product="the_forge_membership"'), file);
    }
    for (const file of fs.readdirSync(path.resolve(__dirname, '../assets/locales'))) {
        if (!file.endsWith('.json')) continue;
        const locale = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/locales', file), 'utf8'));
        for (const key of [
            'forge-membership-lifetime', 'forge-membership-lifetime-price', 'forge-membership-monthly', 'forge-membership-lifetime-terms',
            'forge-membership-buy-lifetime', 'forge-membership-lifetime-owned', 'forge-membership-lifetime-subscription-note',
            'iap-forge-only', 'iap-auto-mode-only', 'iap-buy-forge', 'iap-buy-auto-mode',
            'iap-compare-memberships', 'iap-membership-summary',
        ]) assert.ok(typeof locale[key] === 'string' && locale[key].trim(), `${file}: ${key}`);
    }
});
