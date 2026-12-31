const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/combat.js'), 'utf8');
const renderer = source.slice(source.indexOf('const hasSellableCombatLoot ='), source.indexOf('// Combat Timer'));

function combatView() {
    const classes = new Set();
    const content = { classList: { toggle: (key, active) => active ? classes.add(key) : classes.delete(key) } };
    const log = {
        children: [],
        closest: key => key === '.content' ? content : null,
        set innerHTML(value) { this.children = []; },
        querySelector(key) { return key === '.equipment-drop' ? this.drop : null; },
        get firstChild() { return this.children[0]; },
        appendChild(el) { this.children.push(el); },
        insertBefore(el, next) { this.children.splice(this.children.indexOf(next), 0, el); },
    };
    const buttons = { battleButton: {}, sellLootButton: {} };
    const view = vm.createContext({
        document: {
            getElementById: id => id === 'combatLogBox' ? log : buttons[id],
            createElement: () => ({
                before(el) { this.previous = el; },
                scrollIntoView(options) { this.scroll = options; },
            }),
        },
        localStorage: { getItem: () => view.flow },
        t: key => key, nFormatter: String,
        combatBacklog: ['fight', 'drop'], enemyDead: true, playerDead: false, runSummaryReadyInCombat: false,
        bindClaimButton() { buttons.battleButton.onclick = view.claim; },
        claim() {}, bindRunSummaryButton() {},
    });
    vm.runInContext(renderer, view);
    function draw(loot) {
        view.latestCombatLoot = loot;
        vm.runInContext('updateCombatLog()', view);
        return log.children.find(el => el.className === 'decision-panel').innerHTML;
    }
    return { view, buttons, draw, log, classes };
}

test('compact combat layout is active only during the loot decision, without CSS :has()', () => {
    const { draw, classes, view } = combatView();
    draw({ placement: 'equipped', item: { value: 170 } });
    assert.ok(classes.has('choosing-loot'));
    draw(null);
    assert.ok(!classes.has('choosing-loot'));
    view.enemyDead = false;
    view.playerDead = true;
    draw({ placement: 'inventory', item: { value: 30 } });
    assert.ok(!classes.has('choosing-loot'));
});

test('a sellable drop shows its placement and offers Keep or Sell without moving the item', () => {
    const { draw, view, buttons, log } = combatView();
    for (const [placement, label] of [['equipped', 'loot-auto-equipped'], ['inventory', 'loot-in-inventory'], ['companionCharm', 'loot-auto-equipped']]) {
        const loot = Object.freeze({ placement, item: Object.freeze({ value: 170 }) });
        for (const flow of ['top', 'bottom']) {
            view.flow = flow;
            const html = draw(loot);
            assert.ok(html.includes(`data-i18n="${label}"`), html);
            assert.match(html, /id="battleButton"[^>]*data-i18n="keep-loot"/);
            assert.match(html, /id="sellLootButton"[\s\S]*>170<\/bdi>/);
            assert.equal(buttons.battleButton.onclick, view.claim);
            assert.equal(typeof buttons.sellLootButton.onclick, 'function');
            assert.equal(view.latestCombatLoot, loot);
            const panel = log.children[flow === 'top' ? 1 : 2];
            assert.equal(panel.innerHTML, html);
            assert.equal(panel.scroll && panel.scroll.block, 'nearest');
        }
    }
});

test('no drop or an auto-sold drop keeps Claim and removes the previous choice', () => {
    const { draw, view } = combatView();
    draw({ placement: 'equipped', item: { value: 170 } });
    for (const loot of [null, { placement: 'equipped', item: {} }]) {
        const html = draw(loot);
        assert.match(html, /data-i18n="claim"/);
        assert.doesNotMatch(html, /keep-loot|combat-loot-status|sellLootButton/);
    }
    view.enemyDead = false;
    view.playerDead = true;
    assert.match(draw(null), /data-i18n="run-summary"/);
});

test('loot status and Keep are localized in every game language', () => {
    const folder = path.join(__dirname, '../assets/locales');
    for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.json'))) {
        const dictionary = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
        for (const key of ['loot-auto-equipped', 'loot-in-inventory', 'keep-loot']) {
            assert.ok(dictionary[key] && dictionary[key].trim(), `${file}: ${key}`);
            assert.doesNotMatch(dictionary[key], /[<>{}]/);
        }
    }
});

test('the sale price has an isolated number and an accessible gold label', () => {
    const { draw } = combatView();
    const html = draw({ placement: 'inventory', item: { value: 170 } });
    const sell = html.slice(html.indexOf('id="sellLootButton"'));
    assert.match(sell, /<bdi dir="ltr">170<\/bdi>/);
    assert.match(sell, /data-i18n="gold"/);
    assert.doesNotMatch(sell, /aria-label="sell"/);
});

test('an extra stone reward does not separate the item card from its sale decision', () => {
    const { draw, view, log } = combatView();
    log.drop = {};
    view.combatBacklog.push('refine stone');
    for (const flow of ['top', 'bottom']) {
        view.flow = flow;
        draw({ placement: 'inventory', item: { value: 45 } });
        const panel = log.children.find(el => el.className === 'decision-panel');
        assert.equal(panel.previous, log.drop);
        assert.deepEqual(view.combatBacklog, ['fight', 'drop', 'refine stone']);
    }
});
