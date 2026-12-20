const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const combat = read('assets/js/combat.js');
const de = require('../assets/locales/de.json');
const context = vm.createContext({
    player: { name: 'PrivateName', selectedClass: 'Knight', lvl: 19, selectedCurseLevel: 3 },
    activeCompanion: { nameKey: 'companion-wolf-pup', isActive: true },
    companionTypes: [{ nameKey: 'companion-wolf-pup' }],
    dungeon: { progress: { floor: 12 }, statistics: { kills: 123 } },
    t: (key, p) => (de[key] || key).replace('{floor}', p?.floor),
});
vm.runInContext(combat.slice(combat.indexOf('const createRunSummary ='), combat.indexOf('const SPECIAL_ABILITY_TRANSLATIONS')), context);
const evaluate = code => vm.runInContext(code, context);
evaluate(read('assets/js/share-run.js'));
context.summary = evaluate('createRunSummary()');

test('share uses the finished run, localized companion and stats but never the player name', () => {
    assert.equal(context.summary.companionKey, 'companion-wolf-pup');
    context.activeCompanion = null;
    assert.equal(evaluate('createRunSummary()').companionKey, null);
    const { text } = evaluate('runShareCard(summary)');
    for (const value of [de.knight, de['companion-wolf-pup'], '19', '12', '123', de['curse-level'], 'https://quickdungeoncrawler.com/']) {
        assert.ok(text.includes(value), value);
    }
    assert.doesNotMatch(text, /PrivateName|undefined|\bnull\b/);
});

test('text accepts only companion names, not arbitrary translation keys', () => {
    assert.equal(evaluate(`runShareCard({companionKey:'knight'}).text`), evaluate('runShareCard({}).text'));
});

test('export reads a supplied game version, never arbitrary strings', () => {
    context.document = { querySelector: () => ({content: '9.10.11'}) };
    assert.equal(evaluate('runGameVersion()'), '9.10.11');
    context.document.querySelector = () => ({content: 'PrivateName'});
    assert.doesNotMatch(evaluate('runGameVersion()'), /PrivateName/);
});

test('both end states offer a localized share preview and a text fallback', () => {
    const html = read('index.html');
    assert.ok(html.includes('id="endgame-share-btn"'));
    assert.ok(html.includes('assets/js/share-run.js'));
    assert.ok(read('assets/js/main.js').includes('openRunShare(safeSummary)'));
    assert.equal(de['share-run'], 'Lauf teilen');
    assert.match(evaluate('runShareCard({hardcore:true}).text'), /Hardcore/);
    assert.ok(evaluate('runShareCard({}).text').includes(de['share-run-challenge']));
});

test('Android/iOS share a PNG from the cache, not the save directory', async () => {
    const calls = [];
    const plugins = {
        Filesystem: { writeFile: async options => { calls.push(options); return { uri: 'file:///cache/run.png' }; } },
        Share: { share: async options => calls.push(options) },
    };
    context.plugins = plugins;
    assert.equal(evaluate('typeof sendNativeRun'), 'function');
    await evaluate(`sendNativeRun(plugins, runShareCard(summary), 'data:image/png;base64,AAAA')`);
    assert.equal(calls[0].directory, 'CACHE');
    assert.equal(calls[0].data, 'AAAA');
    assert.match(calls[0].path, /\.png$/);
    assert.equal(calls[1].files[0], 'file:///cache/run.png');
    assert.ok(calls[1].text.includes('https://quickdungeoncrawler.com/'));
    assert.ok(!JSON.stringify(calls).includes('PrivateName'));
});
const utility = read('assets/js/utility.js');
const main = read('assets/js/main.js');
evaluate(utility.slice(0, utility.indexOf('// Format large numbers')));
evaluate(utility.slice(utility.indexOf('const nFormatter ='), utility.indexOf('// Get a randomized number')));
evaluate(main.slice(main.indexOf('const PASSIVE_TRANSLATION_MAP'), main.indexOf('const showEndgameScreen')));
evaluate(read('assets/js/titles.js').split('function normalizePlayerTitles')[0]);
context.RUN_LOOT_RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Heirloom'];
context.clampCurseLevel = n => n;

test('export covers every run summary row, including the last loot row and unlock', () => {
    const data = evaluate(`runImageData({...summary, runtime: 90061, playerPassive: 'Eagle Eye',
        damageDealt: 12500, guardianCoresCollected: 8, curseLevelUnlocked: 4, titleId: 'depthwalker',
        lootDrops: {total: 15, highestRarity: 'Epic', rarityCounts: {Epic: 2}}})`);
    const ui = main.slice(main.indexOf('const showEndgameScreen'), main.indexOf('const startNewRunAfterEndgame'));
    for (const [, key] of ui.matchAll(/\{ key: "([\w-]+)", value:/g)) {
        assert.ok(Object.hasOwn(data.values, key), key);
    }
    assert.equal(data.values.runtime, '25:01:01');
    assert.equal(data.values.passive, de['eagle-eye']);
    assert.equal(data.values['damage-dealt'], '12.5k');
    assert.equal(data.values['guardian-cores'], '8');
    assert.equal(data.values['best-loot'], `${de.epic} x2`);
    assert.ok(data.unlock);
    assert.equal(data.title.id, 'depthwalker');
});

test('image fields cannot carry free-form names, save fields, or unknown loot', () => {
    const data = evaluate(`runImageData({playerName:'PrivateName', playerClass:'PrivateName',
        titleId:'PrivateName', playerPassive:'PrivateName', level:'PrivateName', room:'PrivateName',
        lootDrops:{highestRarity:'PrivateName'}, save:'PrivateName'})`);
    assert.doesNotMatch(JSON.stringify(data), /privatename/i);
    assert.equal(data.values['best-loot'], de.none);
});
