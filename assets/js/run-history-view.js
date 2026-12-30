const deepestRun = entries => entries.reduce((best, entry) => {
    if (entry.result === 'abandoned') return best;
    if (!best || entry.floor > best.floor || (entry.floor === best.floor && entry.room > best.room)) return entry;
    return best;
}, null);

const runHistoryOutcome = run => {
    if (run.result !== 'defeat') return t('run-history-' + run.result);
    const name = enemyData[run.enemyId] ? getEnemyTranslatedName(run.enemyId) : t('unknown');
    const cause = run.cause ? ` (${t('affix-names.' + run.cause)})` : '';
    return t('run-history-defeat', { enemy: name }) + cause;
};

const showRunHistory = () => {
    sfxOpen.play();
    const entries = readRunHistory();
    const best = deepestRun(entries);
    menuModalElement.style.display = 'none';
    defaultModalElement.style.display = 'flex';
    defaultModalElement.innerHTML = `
        <div class="content" id="run-history">
            <div class="content-head">
                <h3 data-i18n="run-history">Run History</h3>
                <span class="history-count">${entries.length} / ${RUN_HISTORY_LIMIT}</span>
                <button type="button" class="title-close" id="history-close" data-i18n-attr="aria-label:close" aria-label="Close"><i class="fa fa-xmark" aria-hidden="true"></i></button>
            </div>
            ${entries.length ? '<ol class="history-list"></ol>' : '<p data-i18n="run-history-empty"></p>'}
        </div>`;
    const list = defaultModalElement.querySelector('.history-list');
    const date = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
    for (const run of entries) {
        const item = document.createElement('li');
        item.className = 'history-entry history-' + run.result;
        if (run === best) item.classList.add('history-best');
        item.innerHTML = `
            <div class="history-heading">
                <div>
                    <strong></strong>
                    ${run === best ? '<span class="history-badge"><i class="fas fa-trophy" aria-hidden="true"></i> <span data-i18n="run-history-deepest"></span></span>' : ''}
                    <div class="history-build"></div>
                </div>
                <button type="button" class="history-share" aria-haspopup="dialog"><i class="fas fa-share-nodes" aria-hidden="true"></i></button>
            </div>
            <div class="history-outcome"></div>
            <div class="history-stats">
                <span><i class="fas fa-coins" aria-hidden="true"></i> <span class="sr-only" data-i18n="gold-earned"></span> ${nFormatter(run.goldEarned)}</span>
                <span><span data-i18n="kills"></span>: ${nFormatter(run.kills)}</span>
                <span><i class="fas fa-clock" aria-hidden="true"></i> <span class="sr-only" data-i18n="runtime"></span> ${formatRunDuration(run.runtime)}</span>
            </div>
            <time></time>`;
        const depth = t('floor-count', { floor: run.floor }) + ' · ' + t('room-count', { room: run.room });
        item.querySelector('strong').textContent = depth;
        item.querySelector('.history-build').textContent = [
            run.playerClass ? t(run.playerClass.toLowerCase()) : t('unknown'),
            t('level-value', { level: run.level }), `${t('curse-level')} ${run.curseLevel}`,
            run.hardcore ? t('hardcore') : '',
        ].filter(Boolean).join(' · ');
        item.querySelector('.history-outcome').textContent = runHistoryOutcome(run);
        item.querySelector('time').textContent = date.format(run.endedAt);
        const share = item.querySelector('.history-share');
        share.setAttribute('aria-label', `${t('share-run')}: ${depth}`);
        share.onclick = () => openRunShare(run, share);
        list.appendChild(item);
    }
    applyTranslations(defaultModalElement);
    const close = document.getElementById('history-close');
    close.onclick = () => {
        sfxDecline.play();
        closeDefaultModal();
        menuModalElement.style.display = 'flex';
        document.getElementById('run-history-menu').focus();
    };
    close.focus();
};
