const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const main = read('assets/js/main.js');
const utility = read('assets/js/utility.js');

function summaryView(player) {
    const title = {}, gear = {}, gold = {}, amount = {}, pup = {}, companions = {};
    const card = { hidden: true, querySelector: key => ({
        h4: title, '.carry-gear': gear, '.carry-gold': gold, bdi: amount,
        '.carry-pup': pup, '.carry-companions': companions,
    })[key] };
    const hint = { hidden: false };
    const modal = { dataset: {}, style: {}, querySelector: key => ({
        '#endgame-carryover': card, '.endgame-hint': hint,
    })[key] || null };
    const context = vm.createContext({ player, t: key => key,
        document: { querySelector: key => key === '#endgameModal' ? modal : null } });
    vm.runInContext(utility.slice(utility.indexOf('const nFormatter ='), utility.indexOf('const randomizeNum =')), context);
    vm.runInContext(main.slice(main.indexOf('const showEndgameScreen ='), main.indexOf('const startNewRunAfterEndgame =')), context);
    return { show: vm.runInContext('showEndgameScreen', context), card, hint, title, gear, gold, amount, pup, companions };
}

test('normal defeat shows the remaining gold, not run earnings, without changing the hero or summary', () => {
    const hero = { gold: 29182, equipped: [{}], inventory: { equipment: [] }, lvl: 35 };
    const summary = { result: 'defeat', hardcore: false, goldEarned: 32067 };
    const before = structuredClone({ hero, summary });
    const view = summaryView(hero);
    view.show(summary);
    assert.equal(view.card.hidden, false);
    assert.equal(view.hint.hidden, true);
    assert.equal(view.gear.hidden, false);
    assert.equal(view.gold.hidden, false);
    assert.equal(view.amount.textContent, '29.18k');
    assert.deepEqual({ hero, summary }, before);
});

test('a later defeat, Hardcore or victory never reuses a previous carryover hint', () => {
    const hero = { gold: 80, inventory: { equipment: ['sword'] } };
    const view = summaryView(hero);
    view.show({ result: 'defeat', companionKey: 'companion-wolf-pup' });
    assert.equal(view.pup.hidden, false);
    assert.equal(view.companions.hidden, true);
    assert.equal(view.gear.hidden, false);
    view.show({ result: 'defeat', companionKey: 'companion-fairy-helper' });
    assert.equal(view.pup.hidden, true);
    assert.equal(view.companions.hidden, false);
    view.show({ result: 'defeat', hardcore: true });
    assert.equal(view.card.hidden, true);
    assert.equal(view.hint.hidden, false);
    assert.equal(view.hint.textContent, 'run-summary-hint');
    view.show({ result: 'victory' });
    assert.equal(view.card.hidden, true);
    assert.equal(view.hint.hidden, false);
    assert.equal(view.hint.textContent, 'run-summary-victory-hint');
    hero.inventory.equipment = [];
    view.show({ result: 'defeat' });
    assert.equal(view.title.hidden, false);
    assert.equal(view.gear.hidden, true);
    assert.equal(view.pup.hidden, true);
    assert.equal(view.companions.hidden, true);
    hero.gold = 0;
    view.show({ result: 'defeat' });
    assert.equal(view.title.hidden, true);
    assert.equal(view.gold.hidden, true);
    assert.equal(view.amount.textContent, '');
    hero.hardcore = true;
    view.show({ result: 'defeat' });
    assert.equal(view.card.hidden, true);
});

test('the localized carryover card sits above the stats, inside the scrolling details', () => {
    const html = read('index.html');
    const details = html.slice(html.indexOf('class="endgame-details"'), html.indexOf('id="endgame-stats"'));
    assert.match(details, /id="endgame-carryover" hidden/);
    const en = JSON.parse(read('assets/locales/en.json'));
    for (const key of ['run-keep', 'run-restart-level', 'run-restart-pup', 'run-restart-companions']) {
        assert.ok(en[key], key);
        assert.ok(details.includes(`data-i18n="${key}"`), key);
    }
});
