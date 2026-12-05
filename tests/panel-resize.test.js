const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/js/panel-resize.js'), 'utf8');
const indexSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const NATURAL_HEIGHT = 300;

function classList() {
    const names = new Set();
    return {
        add: name => names.add(name),
        remove: name => names.delete(name),
        toggle: (name, enabled) => (enabled ? names.add(name) : names.delete(name)),
        contains: name => names.has(name),
    };
}

function setup({ stored, handleAbovePanel = false } = {}) {
    const storage = new Map(stored === undefined ? [] : [['panelSizes', stored]]);
    const panel = {
        id: 'panel',
        style: { maxHeight: '' },
        classList: classList(),
        getBoundingClientRect() {
            const cap = parseFloat(this.style.maxHeight);
            return { height: Number.isNaN(cap) ? NATURAL_HEIGHT : Math.min(cap, NATURAL_HEIGHT) };
        },
    };
    const listeners = {};
    const attributes = { 'aria-controls': 'panel' };
    const handle = {
        classList: classList(),
        nextElementSibling: handleAbovePanel ? panel : null,
        getAttribute: name => attributes[name],
        setAttribute: (name, value) => { attributes[name] = String(value); },
        setPointerCapture() {},
        addEventListener: (type, listener) => { listeners[type] = listener; },
    };
    const context = vm.createContext({
        localStorage: {
            getItem: key => (storage.has(key) ? storage.get(key) : null),
            setItem: (key, value) => storage.set(key, value),
        },
        document: {
            getElementById: id => (id === 'panel' ? panel : null),
            querySelectorAll: () => [handle],
        },
    });
    vm.runInContext(source + '\nglobalThis._clamp = clampPanelHeight;', context);
    return {
        panel,
        attributes,
        clamp: context._clamp,
        fire: (type, event = {}) => listeners[type]({ button: 0, pointerId: 1, preventDefault() {}, ...event }),
        saved: () => JSON.parse(storage.get('panelSizes') || '{}'),
    };
}

test('heights are clamped to a usable minimum and uncapped at full size', () => {
    const { clamp } = setup();
    assert.equal(clamp(120.4, 300), 120);
    assert.equal(clamp(-50, 300), 56);
    assert.equal(clamp(300, 300), null);
    assert.equal(clamp(999, 300), null);
    assert.equal(clamp(NaN, 300), null);
});

test('dragging the handle below a panel shrinks it and remembers the size', () => {
    const ui = setup();
    ui.fire('pointerdown', { clientY: 400 });
    ui.fire('pointermove', { clientY: 300 });
    assert.equal(ui.panel.style.maxHeight, '200px');
    assert.equal(ui.panel.classList.contains('panel-resized'), true);
    assert.equal(ui.attributes['aria-valuenow'], '67');
    assert.deepEqual(ui.saved(), {}, 'nothing is stored until the drag ends');
    ui.fire('pointerup');
    assert.deepEqual(ui.saved(), { panel: 200 });
});

test('a handle above its panel shrinks it when dragged down', () => {
    const ui = setup({ handleAbovePanel: true });
    ui.fire('pointerdown', { clientY: 100 });
    ui.fire('pointermove', { clientY: 180 });
    ui.fire('pointerup');
    assert.equal(ui.panel.style.maxHeight, '220px');
});

test('a saved size is restored; dragging back to full size or double-clicking clears it', () => {
    const ui = setup({ stored: '{"panel":150}' });
    assert.equal(ui.panel.style.maxHeight, '150px');

    ui.fire('pointerdown', { clientY: 200 });
    ui.fire('pointermove', { clientY: 500 });
    ui.fire('pointerup');
    assert.equal(ui.panel.style.maxHeight, '');
    assert.equal(ui.panel.classList.contains('panel-resized'), false);
    assert.deepEqual(ui.saved(), {});

    const again = setup({ stored: '{"panel":150}' });
    again.fire('dblclick');
    assert.equal(again.panel.style.maxHeight, '');
    assert.deepEqual(again.saved(), {});
});

test('corrupt or implausible saved sizes are ignored', () => {
    for (const stored of ['not json', '{"panel":"big"}', '{"panel":3}', 'null']) {
        assert.equal(setup({ stored }).panel.style.maxHeight, '', stored);
    }
});

test('arrow keys resize the panel for keyboard users', () => {
    const ui = setup();
    ui.fire('keydown', { key: 'ArrowUp' });
    assert.equal(ui.panel.style.maxHeight, '284px');
    assert.deepEqual(ui.saved(), { panel: 284 });
    ui.fire('keydown', { key: 'ArrowDown' });
    assert.equal(ui.panel.style.maxHeight, '');
});

test('index.html wires a labelled handle to the stats row and the equipment panel', () => {
    assert.match(indexSource, /<script src="\.\/assets\/js\/panel-resize\.js"><\/script>/);
    const handles = indexSource.match(/<div class="panel-resizer"[^>]*>/g) || [];
    const controlled = handles.map(tag => tag.match(/aria-controls="([\w-]+)"/)[1]);
    assert.deepEqual(controlled, ['dungeon-stat-row', 'inventory-equipment-panel']);
    for (const [index, tag] of handles.entries()) {
        assert.ok(indexSource.includes(`id="${controlled[index]}"`), `${controlled[index]} must exist`);
        assert.match(tag, /role="separator"/);
        assert.match(tag, /tabindex="0"/);
        assert.match(tag, /data-i18n-attr="aria-label:resize-panel,title:resize-panel"/);
    }
});
