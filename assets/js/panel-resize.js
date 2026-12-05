// Drag handles cap a panel's height; the freed space goes to its flexible neighbour (log, item list).
const PANEL_SIZES_STORAGE_KEY = 'panelSizes';
const PANEL_MIN_HEIGHT = 56;
const PANEL_KEY_STEP = 16;

// null means "no cap": the panel shows all of its content again.
const clampPanelHeight = (height, natural) => {
    const clamped = Math.max(PANEL_MIN_HEIGHT, Math.round(height));
    return clamped < natural ? clamped : null;
};

const readPanelSizes = () => {
    try {
        const sizes = JSON.parse(localStorage.getItem(PANEL_SIZES_STORAGE_KEY));
        return sizes && typeof sizes === 'object' ? sizes : {};
    } catch (error) {
        return {};
    }
};

const savePanelSize = (id, height) => {
    const sizes = readPanelSizes();
    if (height === null) {
        delete sizes[id];
    } else {
        sizes[id] = height;
    }
    try {
        localStorage.setItem(PANEL_SIZES_STORAGE_KEY, JSON.stringify(sizes));
    } catch (error) {
        // Storage can be full or blocked; the size still applies for this session.
    }
};

const bindPanelResizer = (handle) => {
    const panel = document.getElementById(handle.getAttribute('aria-controls'));
    if (!panel) return;
    // A handle sitting above its panel grows it when dragged up.
    const direction = handle.nextElementSibling === panel ? -1 : 1;
    let height = null;
    let drag = null;

    const naturalHeight = () => {
        const cap = panel.style.maxHeight;
        panel.style.maxHeight = '';
        const natural = panel.getBoundingClientRect().height;
        panel.style.maxHeight = cap;
        return natural;
    };

    const setHeight = (value) => {
        height = value;
        panel.style.maxHeight = value === null ? '' : value + 'px';
        panel.classList.toggle('panel-resized', value !== null);
    };

    const announce = (natural) => {
        if (!(natural > 0)) return;
        const shown = height === null ? natural : Math.min(height, natural);
        handle.setAttribute('aria-valuenow', Math.round(shown / natural * 100));
    };

    const resize = (wanted, natural) => {
        setHeight(clampPanelHeight(wanted, natural));
        announce(natural);
    };

    const resizeAndSave = (wanted) => {
        resize(wanted, naturalHeight());
        savePanelSize(panel.id, height);
    };

    const endDrag = () => {
        if (!drag) return;
        drag = null;
        handle.classList.remove('dragging');
        savePanelSize(panel.id, height);
    };

    handle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        handle.setPointerCapture(event.pointerId);
        handle.classList.add('dragging');
        drag = { y: event.clientY, height: panel.getBoundingClientRect().height, natural: naturalHeight() };
    });
    handle.addEventListener('pointermove', (event) => {
        if (drag) resize(drag.height + (event.clientY - drag.y) * direction, drag.natural);
    });
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
    handle.addEventListener('dblclick', () => resizeAndSave(Infinity));
    handle.addEventListener('keydown', (event) => {
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        resizeAndSave(panel.getBoundingClientRect().height + step * direction * PANEL_KEY_STEP);
    });
    // The panel may have been hidden or changed content since the last resize.
    handle.addEventListener('focus', () => announce(naturalHeight()));

    const stored = readPanelSizes()[panel.id];
    if (typeof stored === 'number' && stored >= PANEL_MIN_HEIGHT) {
        setHeight(stored);
    }
};

document.querySelectorAll('.panel-resizer').forEach(bindPanelResizer);
