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

test('run summary actions stay outside the scrolling details on short screens', () => {
    const html = read('index.html');
    const modal = html.slice(html.indexOf('id="endgameModal"'), html.indexOf('id="run-share"'));
    const [details, actions] = modal.split(/<\/div>\s*<div class="button-container">/);
    assert.match(details, /class="endgame-details"[^>]*tabindex="0"[\s\S]*id="endgame-stats"/);
    assert.match(actions, /id="endgame-share-btn"/);
    assert.match(actions, /id="endgame-start-btn"/);
    const css = read('assets/css/style.css');
    assert.match(css, /\.endgame-details\s*\{[^}]*overflow-y:\s*auto/);
    assert.match(css, /#endgameModal \.button-container\s*\{[^}]*flex-shrink:\s*0/);
});

test('a new run summary starts at the top after scrolling the previous one', () => {
    const main = read('assets/js/main.js');
    const details = { scrollTop: 0 };
    const modal = { dataset: {}, style: {}, querySelector: key => key === '.endgame-details' ? details : null };
    const view = vm.createContext({ document: { querySelector: key => key === '#endgameModal' ? modal : null } });
    vm.runInContext(main.slice(main.indexOf('const showEndgameScreen ='),
        main.indexOf('const startNewRunAfterEndgame =')), view);
    vm.runInContext('showEndgameScreen({ result: "victory" })', view);
    details.scrollTop = 198;
    vm.runInContext('showEndgameScreen({ result: "defeat" })', view);
    assert.equal(modal.dataset.result, 'defeat');
    assert.equal(details.scrollTop, 0);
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
