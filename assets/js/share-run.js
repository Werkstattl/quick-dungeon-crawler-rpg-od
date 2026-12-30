// Only share game stats and translated labels, never a player name or save data.
const runShareCard = summary => {
    const title = 'Quick Dungeon Crawler';
    const url = 'https://quickdungeoncrawler.com/';
    const number = (value, fallback) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;
    const hero = ['Knight', 'Paladin', 'Beastmaster', 'Scout', 'Rogue'].includes(summary.playerClass)
        ? t(summary.playerClass.toLowerCase()) : t('unknown');
    const companion = summary.companionKey && t(summary.companionKey);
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

const renderRunImage = async card => {
    const loadImage = path => new Promise(resolve => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null); // Offline: keep the card readable without art.
        image.src = path;
    });
    const [crypt, logo] = await Promise.all([
        loadImage('./assets/scenes/torchlit-crypt.webp'), loadImage('./assets/icon/logo.webp'),
        document.fonts && document.fonts.ready,
    ]);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    const rtl = document.documentElement.dir === 'rtl';
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textBaseline = 'middle';
    const gold = '#ffda8b';
    const ivory = '#fff6e2';
    const display = '"Germania One", Georgia, serif';
    const print = (text, x, y, size, width, color, align = 'center', font = 'sans-serif') => {
        ctx.font = `${size}px ${font}`;
        ctx.textAlign = align;
        ctx.fillStyle = color;
        ctx.fillText(String(text), x, y, width);
    };
    ctx.fillStyle = '#100f14';
    ctx.fillRect(0, 0, 1080, 1080);
    if (crypt) ctx.drawImage(crypt, 0, 66, 1080, 360);
    const shade = ctx.createLinearGradient(0, 65, 0, 430);
    shade.addColorStop(0, '#100f14');
    shade.addColorStop(0.5, 'rgba(16,15,20,0.12)');
    shade.addColorStop(0.98, '#100f14');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 65, 1080, 365);
    if (logo) ctx.drawImage(logo, 173, 49, 100, 100);
    print(card.title, logo ? 598 : 540, 102, 62, 610, ivory, 'center', display);
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 16;
    print(card.floor, 540, card.mode ? 249 : 277, 126, 780, gold, 'center', display);
    if (card.mode) print(card.mode, 540, 347, 42, 860, '#ffb19b');
    ctx.shadowBlur = 0;
    const rule = y => {
        ctx.fillStyle = '#947042';
        ctx.fillRect(93, y, 894, 2);
    };
    rule(401);
    card.rows.forEach(([label, value], i) => {
        const y = 450 + i * 87;
        if (i % 2 === 0) {
            ctx.fillStyle = '#1e1a1b';
            ctx.fillRect(93, y - 41, 894, 82);
        }
        print(label, rtl ? 956 : 124, y, 40, 390, '#d6c6b1', 'start');
        print(value, rtl ? 124 : 956, y, 51, 425, ivory, 'end', display);
    });
    rule(845);
    print(card.challenge, 540, 916, 54, 910, gold, 'center', display);
    ctx.direction = 'ltr';
    print('quickdungeoncrawler.com', 540, 988, 37, 900, '#a3dedc');
    ctx.strokeStyle = '#c79e5d';
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 22, 1036, 1036);
    return canvas.toDataURL('image/png');
};

// Prepare the attachment before the second tap: browsers require a fresh
// user gesture for navigator.share(), including on slower phones.
const openRunShare = async (summary, trigger = document.getElementById('endgame-share-btn')) => {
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
        if (trigger) trigger.focus({ preventScroll: true });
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
        png = await renderRunImage(card);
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
