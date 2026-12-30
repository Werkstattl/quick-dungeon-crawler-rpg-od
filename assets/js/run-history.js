// Device-local only. Keep stats and canonical IDs, never custom names or save data.
const RUN_HISTORY_LIMIT = 10;
const runHistoryEntry = run => {
    if (!run || !['victory', 'defeat', 'abandoned'].includes(run.result)
        || !Number.isSafeInteger(run.floor) || run.floor < 1
        || !Number.isSafeInteger(run.endedAt) || run.endedAt < 1 || run.endedAt > 8640000000000000) return null;
    const count = (value, min = 0) => Number.isSafeInteger(value) && value >= min ? value : min;
    return {
        result: run.result,
        endedAt: run.endedAt,
        floor: run.floor,
        room: count(run.room, 1),
        level: count(run.level, 1),
        curseLevel: count(run.curseLevel, 1),
        runtime: count(run.runtime),
        kills: count(run.kills),
        goldEarned: Number.isFinite(run.goldEarned) && run.goldEarned > 0 ? Math.round(run.goldEarned) : 0,
        hardcore: run.hardcore === true,
        playerClass: ['Knight', 'Paladin', 'Beastmaster', 'Scout', 'Rogue'].includes(run.playerClass)
            ? run.playerClass : null,
        companionKey: companionTypes.some(type => type.nameKey === run.companionKey) ? run.companionKey : null,
        enemyId: run.result === 'defeat' ? count(run.enemyId) : null,
        cause: run.result === 'defeat' && ['thorned', 'volatile'].includes(run.cause) ? run.cause : null,
    };
};

const readRunHistory = (unavailable = []) => {
    try {
        const entries = JSON.parse(localStorage.getItem('runHistory') || '[]');
        return Array.isArray(entries) ? entries.slice(0, RUN_HISTORY_LIMIT).map(runHistoryEntry).filter(Boolean) : [];
    } catch (error) {
        // Malformed JSON can be replaced; an inaccessible list may still be intact.
        return error instanceof SyntaxError ? [] : unavailable;
    }
};

const recordRunHistory = (summary, enemyId = null, cause = null) => {
    try {
        const entries = readRunHistory(null);
        if (!entries) return;
        const entry = runHistoryEntry(Object.assign({}, summary, { endedAt: Date.now(), enemyId, cause }));
        if (!entry) return;
        entries.unshift(entry);
        localStorage.setItem('runHistory', JSON.stringify(entries.slice(0, RUN_HISTORY_LIMIT)));
    } catch (_) { /* Optional history must never interrupt the run or its save. */ }
};

// Keep the recorder synchronous even when a run ends before the menu is ever opened.
let historyViewLoad = null;
const openRunHistory = async () => {
    const button = document.getElementById('run-history-menu');
    if (button.disabled) return;
    if (typeof showRunHistory === 'function') return showRunHistory();

    button.disabled = true;
    const icon = button.querySelector('i');
    icon.className = 'fas fa-spinner fa-spin';
    // Another menu action takes precedence, even if the player returns before load.
    let cancelled = false;
    const cancel = () => { cancelled = true; };
    menuModalElement.addEventListener('click', cancel, true);
    if (!historyViewLoad) {
        historyViewLoad = new Promise(resolve => {
            const script = document.createElement('script');
            script.src = './assets/js/run-history-view.js';
            script.onload = script.onerror = () => {
                script.remove();
                resolve();
            };
            document.head.appendChild(script);
        });
    }
    await historyViewLoad;
    historyViewLoad = null;
    menuModalElement.removeEventListener('click', cancel, true);
    button.disabled = false;
    const loaded = typeof showRunHistory === 'function';
    icon.className = loaded ? 'fas fa-clock-rotate-left' : 'fas fa-rotate-right';
    if (cancelled || menuModalElement.style.display === 'none'
        || document.getElementById('run-history-menu') !== button) return;
    if (loaded) showRunHistory();
    else sfxDeny.play();
};
