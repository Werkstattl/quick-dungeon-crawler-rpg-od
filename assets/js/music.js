// Volume settings
let volume;
if (JSON.parse(localStorage.getItem("volumeData")) == undefined) {
    volume = {
        master: 1,
        bgm: 0.4,
        sfx: 1
    }
} else {
    volume = JSON.parse(localStorage.getItem("volumeData"));
}

// Font size & family settings
const DEFAULT_FONT_KEY = 'germania';
const FONT_FAMILY_OPTIONS = [
    { key: 'germania', label: 'Germania One', stack: '"Germania One", Georgia, "Times New Roman", serif' },
    { key: 'futura', label: 'Futura', stack: 'Futura, Trebuchet MS, Arial, sans-serif' },
];

const FONT_FAMILY_MAP = FONT_FAMILY_OPTIONS.reduce((map, option) => {
    map[option.key] = option.stack;
    return map;
}, {});

// expose options for other scripts (settings modal)
window.fontFamilyOptions = FONT_FAMILY_OPTIONS;
window.defaultFontFamilyKey = DEFAULT_FONT_KEY;

let fontSize = JSON.parse(localStorage.getItem("fontSizeData"));
if (!fontSize || typeof fontSize !== 'object') {
    fontSize = {
        scale: 1.0,
        family: DEFAULT_FONT_KEY
    };
} else {
    if (typeof fontSize.scale !== 'number') {
        fontSize.scale = 1.0;
    }
    if (!fontSize.family || !FONT_FAMILY_MAP[fontSize.family]) {
        fontSize.family = DEFAULT_FONT_KEY;
    }
}

// Apply font size settings on load
const applyFontSize = () => {
    const selectedStack = FONT_FAMILY_MAP[fontSize.family] || FONT_FAMILY_MAP[DEFAULT_FONT_KEY];
    document.documentElement.style.setProperty('--font-scale', fontSize.scale);
    document.documentElement.style.setProperty('--font-family-base', selectedStack);
    if (fontSize.family && fontSize.family !== DEFAULT_FONT_KEY) {
        document.body.style.fontFamily = selectedStack;
    } else {
        document.body.style.removeProperty('font-family');
    }
}


// BGM
let bgmDungeon;
let bgmBattleMain;
let bgmBattleBoss;
let bgmVillage;
let villageMusicActive = false;
let selectedMusic;
let musicMuted = false;

// SFX
let sfxEncounter;
let sfxCombatEnd;
let sfxAttack;
let sfxLvlUp;
let sfxConfirm;
let sfxDecline;
let sfxDeny;
let sfxEquip;
let sfxUnequip;
let sfxOpen;
let sfxPause;
let sfxUnpause;
let sfxSell;
let sfxItem;
let sfxBuff;
let sfxIronhavenBomb;

// Keep long tracks out of Web Audio's fully decoded PCM cache. Load each
// HTML5 stream only when it is first played, including on mobile WebViews.
const createBackgroundMusic = (file) => {
    const music = new Howl({
        src: [`./assets/bgm/${file}.webm`],
        // These files contain Opus. Howler's generic WebM check tests Vorbis,
        // which can reject playable Opus streams in Safari/WKWebView.
        format: ['opus'],
        volume: volume.bgm * volume.master,
        loop: true,
        html5: true,
        preload: false,
        pool: 1,
        // HTML5 play() is asynchronous. Reapply changes made while its promise
        // was pending, when Howler can update the playing element immediately.
        onplay: id => {
            music.volume(volume.bgm * volume.master);
            if (musicMuted) music.pause(id);
        }
    });
    const play = music.play;
    let soundId;

    music.pauseForMute = () => {
        // A pause queued behind a pending play could outlive a quick unmute.
        // Let onplay reconcile the final setting in that case.
        if (music.state() === 'loaded' && !music._playLock) music.pause(soundId);
    };
    // Only scene changes clear the selection. Mute and Howler's internal
    // loop/queue operations address a single voice by ID instead.
    for (const action of ['pause', 'stop']) {
        const original = music[action];
        music[action] = function (...args) {
            if (!args.length && selectedMusic === music) selectedMusic = undefined;
            if (music.state() === 'unloaded') return music;
            if (!args.length && music._playLock) {
                // Howler ignores play(id) for a pending voice. Don't queue a
                // scene change that could silence it after it is reselected.
                return music.once('play', id => {
                    if (selectedMusic !== music) music[action](id);
                }, soundId);
            }
            return original.apply(music, args);
        };
    }
    music.play = function (...args) {
        if (!args.length) selectedMusic = music;
        // Even a silent HTML5 stream can take audio focus from another app.
        if (musicMuted || selectedMusic !== music) {
            // Howler re-enters play(id) after loading. Retire a cancelled play
            // so that subsequent commands don't wait for a nonexistent event.
            if (args.length) music._loadQueue('play');
            return;
        }
        // Howler 2.2.4 queues play() on an unloaded Howl but does not load it.
        if (music.state() === 'unloaded') {
            soundId = undefined;
            music.load();
            music.volume(volume.bgm * volume.master);
        }
        // A background track has one voice. Howler's no-argument play() starts
        // another voice if one is already playing or several were paused.
        // Keep its ID so combat always resumes the same stream and position.
        const id = play.apply(music, args.length || soundId === undefined ? args : [soundId]);
        if (typeof id === 'number') soundId = id;
        return id;
    };
    return music;
};

const setVolume = () => {
    // Startup, title clicks and settings all use the same audio objects.
    // Howler retains every Howl until unload(), so recreating them leaks them.
    if (!bgmDungeon) {
        bgmDungeon = createBackgroundMusic('dungeon');
        bgmBattleMain = createBackgroundMusic('battle_main');
        bgmBattleBoss = createBackgroundMusic('battle_boss');
        bgmVillage = createBackgroundMusic('village');

        const effect = file => new Howl({
            src: [`./assets/sfx/${file}.webm`],
            format: ['opus'],
            volume: volume.sfx * volume.master
        });
        sfxEncounter = effect('encounter');
        sfxCombatEnd = effect('combat_end');
        sfxAttack = effect('attack');
        sfxLvlUp = effect('level_up');
        sfxConfirm = effect('confirm');
        sfxDecline = effect('decline');
        sfxDeny = effect('denied');
        sfxEquip = effect('equip');
        sfxUnequip = effect('unequip');
        sfxOpen = effect('hover');
        sfxPause = effect('pause');
        sfxUnpause = effect('unpause');
        sfxSell = effect('sell');
        sfxItem = effect('item_use');
        sfxBuff = effect('buff');
        sfxIronhavenBomb = effect('ironhaven_bomb');
    }

    const gain = volume.bgm * volume.master;
    [bgmDungeon, bgmBattleMain, bgmBattleBoss, bgmVillage].forEach(sound => {
        // Unused tracks pick up the latest volume on first play. Avoid queuing
        // a volume command for every settings change before they are loaded.
        if (sound.state() !== 'unloaded') sound.volume(gain);
    });
    const wasMuted = musicMuted;
    musicMuted = gain === 0;
    if (selectedMusic && wasMuted !== musicMuted) {
        if (musicMuted) selectedMusic.pauseForMute();
        else selectedMusic.play();
    }
    [sfxEncounter, sfxCombatEnd, sfxAttack, sfxLvlUp, sfxConfirm,
        sfxDecline, sfxDeny, sfxEquip, sfxUnequip, sfxOpen,
        sfxPause, sfxUnpause, sfxSell, sfxItem, sfxBuff, sfxIronhavenBomb].forEach(sound => {
        sound.volume(volume.sfx * volume.master);
    });
};

const setVillageMusic = (active, resumeDungeon = true) => {
    if (villageMusicActive === active) return;
    villageMusicActive = active;
    if (active) {
        bgmDungeon.pause();
        bgmVillage.play();
    } else {
        bgmVillage.stop();
        if (resumeDungeon) bgmDungeon.play();
    }
};

document.querySelector("#title-screen").addEventListener("click", function () {
    setVolume();
    sfxOpen.play();
});

document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
        Howler.mute(true);
    } else {
        Howler.mute(false);
    }
});
