// Only share game stats and translated labels, never a player name or save data.
const runShareClass = summary => ['Knight', 'Paladin', 'Beastmaster', 'Scout', 'Rogue'].includes(summary.playerClass)
    ? t(summary.playerClass.toLowerCase()) : t('unknown');

const runShareCard = summary => {
    const title = 'Quick Dungeon Crawler';
    const url = 'https://quickdungeoncrawler.com/';
    const number = (value, fallback) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;
    const hero = runShareClass(summary);
    const companion = companionTypes.some(type => type.nameKey === summary.companionKey)
        ? t(summary.companionKey) : null;
    const floor = t('floor-count', { floor: number(summary.floor, 1) });
    const rows = [
        [t('class'), hero],
        [t('level'), number(summary.level, 1)],
        [t('curse-level'), number(summary.curseLevel, 1)],
        [t('companion'), companion && companion !== summary.companionKey ? companion : t('none')],
        [t('kills'), number(summary.kills, 0)],
    ];
    const mode = summary.hardcore ? t('hardcore') : '';
    const challenge = t('share-run-challenge');
    const text = [title, floor, mode, ...rows.map(([label, value]) => `${label}: ${value}`), challenge, url]
        .filter(Boolean).join('\n');
    return { title, floor, mode, rows, challenge, url, text };
};

const runShareFilename = 'quick-dungeon-crawler.png';

// Keep one replaceable image in the OS cache. The receiving app can read it
// after the share sheet closes, so do not unlink it on return.
const sendNativeRun = async (plugins, card, png) => {
    const options = { title: card.title, text: card.text };
    if (png && plugins.Filesystem) {
        const { uri } = await plugins.Filesystem.writeFile({
            directory: 'CACHE', path: runShareFilename, data: png.split(',')[1],
        });
        options.files = [uri];
    }
    await plugins.Share.share(options);
};

// Only the label keys and their order come from the live lists. Never copy
// their markup or free-form values (including unrecognized legacy save data).
const runImageData = summary => {
    const count = (value, fallback = 0) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;
    const amount = value => nFormatter(Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);
    const loot = summary.lootDrops || {};
    const rarity = loot.highestRarity;
    let best = t('none');
    if (RUN_LOOT_RARITIES.includes(rarity)) {
        const drops = count(loot.rarityCounts && loot.rarityCounts[rarity]);
        best = t(rarity.toLowerCase()) + (drops > 1 ? ` x${drops}` : '');
    }
    const unlocked = count(summary.curseLevelUnlocked);
    return {
        title: getPlayerTitleDefinition(summary.titleId),
        mode: summary.hardcore ? t('hardcore') : '',
        unlock: unlocked ? t('curse-level-unlocked', { level: clampCurseLevel(unlocked) }) : '',
        hint: t(summary.result === 'victory' ? 'run-summary-victory-hint' : 'run-summary-hint'),
        values: {
            class: runShareClass(summary),
            passive: translatePassiveValue(summary.playerPassive) || t('unknown'),
            'curse-level': count(summary.curseLevel, t('unknown')),
            level: count(summary.level, 1), runtime: formatRunDuration(count(summary.runtime)),
            floor: count(summary.floor, 1), room: count(summary.room, 1), kills: count(summary.kills),
            'bosses-defeated': count(summary.bossesDefeated),
            'damage-dealt': amount(summary.damageDealt), 'damage-taken': amount(summary.damageTaken),
            'gold-earned': amount(summary.goldEarned), 'refine-stones': amount(summary.refineStonesCollected),
            'guardian-cores': amount(summary.guardianCoresCollected),
            'loot-drops': amount(loot.total), 'best-loot': best,
        },
    };
};

// The standalone game has no build manifest. This development snapshot is
// based on tag 4.5.4; release packaging can supply the exact game revision.
const runGameVersion = () => {
    const meta = document.querySelector('meta[name="game-version"]');
    const version = meta && meta.content;
    return typeof version === 'string' && /^\d+\.\d+\.\d+([-+][a-zA-Z0-9.-]+)?$/.test(version)
        ? version : '4.5.4+dev';
};

// Lay out the public parts with the game's own flex lists, fonts and theme.
// This separate, unconstrained panel never changes the player's scroll position.
const layoutRunImage = data => {
    const modal = document.getElementById('endgameModal');
    const panel = document.createElement('div');
    panel.className = 'content endgame-content';
    panel.setAttribute('aria-hidden', 'true');
    panel.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;width:22rem;max-height:none;overflow:visible;animation:none';
    const add = (parent, tag, className, value) => {
        const el = document.createElement(tag);
        el.className = className;
        if (value !== undefined) el.textContent = value;
        parent.appendChild(el);
        return el;
    };
    const list = name => {
        const ul = add(panel, 'ul', name);
        modal.querySelectorAll(`#${name} > li > .label[data-i18n]`).forEach(label => {
            const key = label.dataset.i18n;
            if (!Object.prototype.hasOwnProperty.call(data.values, key)) return;
            const li = add(ul, 'li', '');
            add(li, 'span', 'label', t(key));
            add(li, 'span', 'value', data.values[key]);
        });
    };
    add(panel, 'h3', '', t('run-summary'));
    if (data.title || data.mode) {
        const badges = add(panel, 'p', 'endgame-player');
        if (data.title) add(badges, 'span', `player-title ${getPlayerTitleClass(data.title)}`, getPlayerTitleName(data.title));
        if (data.mode) add(badges, 'span', 'endgame-mode-badge hardcore', data.mode);
    }
    list('endgame-meta');
    if (data.unlock) add(panel, 'div', 'endgame-unlocks visible', data.unlock);
    list('endgame-stats');
    add(panel, 'p', 'endgame-hint', data.hint);
    modal.appendChild(panel);
    return panel;
};

// Paint measured text directly: SVG foreignObject snapshots can lose web
// fonts or taint the canvas on mobile WebViews. Group wrapped text by line.
const paintRunField = (ctx, el, origin) => {
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const x = box.left - origin.left;
    const y = box.top - origin.top;
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(x, y, box.width, box.height);
    if (parseFloat(style.borderTopWidth)) {
        ctx.strokeStyle = style.borderTopColor;
        ctx.strokeRect(x, y, box.width, box.height);
    }
    ctx.fillStyle = style.color;
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.direction = style.direction;
    if ('letterSpacing' in ctx) ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const range = document.createRange();
    range.selectNodeContents(el);
    const upper = style.textTransform === 'uppercase';
    if (range.getClientRects().length === 1) {
        const rect = range.getBoundingClientRect();
        ctx.fillText(upper ? el.textContent.toUpperCase() : el.textContent,
            rect.left + rect.width / 2 - origin.left, rect.top + rect.height / 2 - origin.top, rect.width);
        return;
    }
    const lines = [];
    let offset = 0;
    for (const char of el.textContent) {
        range.setStart(el.firstChild, offset);
        offset += char.length;
        range.setEnd(el.firstChild, offset);
        const rect = range.getBoundingClientRect();
        let line = lines[lines.length - 1];
        if (!line || line.top !== rect.top) {
            line = { top: rect.top, left: rect.left, right: rect.right, height: rect.height, text: '' };
            lines.push(line);
        }
        line.left = Math.min(line.left, rect.left);
        line.right = Math.max(line.right, rect.right);
        line.text += char;
    }
    for (const line of lines) {
        const text = upper ? line.text.toUpperCase() : line.text;
        ctx.fillText(text.trim(), (line.left + line.right) / 2 - origin.left,
            line.top + line.height / 2 - origin.top, line.right - line.left);
    }
};

const renderRunImage = async summary => {
    const logo = new Image();
    const loaded = new Promise(resolve => {
        logo.onload = () => resolve(true);
        logo.onerror = () => resolve(false);
        logo.src = './assets/icon/logo.webp';
    });
    const panel = layoutRunImage(runImageData(summary));
    try {
        const [hasLogo] = await Promise.all([loaded, document.fonts && document.fonts.ready]);
        const box = panel.getBoundingClientRect();
        const header = box.width * 0.18;
        const height = box.height + header;
        const scale = Math.min(1080 / box.width, 4096 / height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(box.width * scale);
        canvas.height = Math.ceil(height * scale);
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        const surface = ctx.createLinearGradient(0, 0, box.width, height);
        surface.addColorStop(0, '#19283a');
        surface.addColorStop(0.7, '#0b1521');
        ctx.fillStyle = surface;
        ctx.fillRect(0, 0, box.width, height);
        ctx.strokeStyle = getComputedStyle(panel).borderTopColor;
        ctx.strokeRect(2, 2, box.width - 4, height - 4);
        if (hasLogo) ctx.drawImage(logo, header * 0.2, header * 0.2, header * 0.75, header * 0.75);
        ctx.fillStyle = '#ffda8b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${header * 0.36}px "Germania One", serif`;
        const center = hasLogo ? box.width * 0.57 : box.width / 2;
        ctx.fillText('Quick Dungeon Crawler', center, header * 0.45, box.width * 0.74);
        ctx.font = `${header * 0.21}px sans-serif`;
        ctx.fillText(`v${runGameVersion()}`, center, header * 0.83, box.width * 0.74);
        ctx.translate(0, header);
        panel.querySelectorAll('h3, span, .endgame-unlocks, .endgame-hint').forEach(el => paintRunField(ctx, el, box));
        return canvas.toDataURL('image/png');
    } finally {
        panel.remove();
    }
};

// Prepare the attachment before the second tap: browsers require a fresh
// user gesture for navigator.share(), including on slower phones.
const openRunShare = async summary => {
    const dialog = document.getElementById('run-share');
    if (dialog.hasAttribute('open')) return;
    const card = runShareCard(summary);
    const preview = document.getElementById('run-share-preview');
    const text = document.getElementById('run-share-text');
    const status = document.getElementById('run-share-status');
    const send = document.getElementById('run-share-send');
    const save = document.getElementById('run-share-save');
    const copy = document.getElementById('run-share-copy');
    const close = document.getElementById('run-share-close');
    const cap = window.Capacitor;
    const native = cap && typeof cap.getPlatform === 'function' && ['ios', 'android'].includes(cap.getPlatform());
    const plugins = native && cap.Plugins;
    const current = () => dialog.hasAttribute('open') && dialog.onclose === cleanup;
    const cleanup = () => {
        preview.removeAttribute('src');
        send.onclick = save.onclick = copy.onclick = close.onclick = dialog.onclose = null;
        document.getElementById('endgame-share-btn').focus();
    };
    dialog.onclose = cleanup;
    close.onclick = () => {
        if (dialog.close) dialog.close();
        else {
            dialog.removeAttribute('open');
            cleanup();
        }
    };
    status.textContent = '';
    preview.hidden = send.hidden = save.hidden = true;
    text.value = card.text;
    text.hidden = false;
    copy.onclick = async () => {
        try {
            await navigator.clipboard.writeText(card.text);
            if (current()) status.textContent = t('copied');
        } catch (_) {
            if (!current()) return;
            text.hidden = false;
            text.focus();
            text.select();
            try {
                if (document.execCommand('copy')) status.textContent = t('copied');
            } catch (_) { /* Selected text remains available for manual copy. */ }
        }
    };
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    let png;
    try {
        png = await renderRunImage(summary);
    } catch (_) { /* Text-only sharing still works when canvas is unavailable. */ }
    if (!current()) return;
    if (png) {
        preview.src = png;
        preview.alt = card.text;
        preview.hidden = false;
        text.hidden = true;
        if (!native) {
            save.hidden = false;
            save.onclick = () => {
                const link = document.createElement('a');
                link.href = png;
                link.download = runShareFilename;
                link.click();
            };
        }
    }
    if (!(plugins && plugins.Share) && typeof navigator.share !== 'function') return;
    const payload = { title: card.title, text: card.text };
    if (!native && png && navigator.canShare) {
        try {
            const bytes = Uint8Array.from(atob(png.split(',')[1]), c => c.charCodeAt(0));
            const file = new File([bytes], runShareFilename, { type: 'image/png' });
            if (navigator.canShare({ files: [file] })) payload.files = [file];
        } catch (_) { /* Some browsers only accept text. */ }
    }
    send.hidden = false;
    send.disabled = false;
    send.onclick = async () => {
        send.disabled = true;
        status.textContent = '';
        try {
            if (plugins && plugins.Share) await sendNativeRun(plugins, card, png);
            else await navigator.share(payload);
        } catch (error) {
            if (current() && error.name !== 'AbortError' && error.message !== 'Share canceled') {
                status.textContent = t('share-run-error');
            }
        } finally {
            if (current()) send.disabled = false;
        }
    };
};
