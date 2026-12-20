// Two alternating, validated snapshots keep the last good file intact during writes.
const createNativeSaveBackup = ({ loadFiles, readLocal, hasLocalSave, restoreLocal, now = () => Date.now() }) => {
    const paths = ['save-backups/slot-0.json', 'save-backups/slot-1.json'];
    const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    // Legacy saves store equipped items by key; slot migration converts them after loading.
    const validEquipped = value => Array.isArray(value) || (isObject(value)
        && Object.values(value).every(item => item === null || isObject(item)));
    const validPlayer = value => isObject(value) && typeof value.name === 'string'
        // HP starts as null before allocation; zero is a saved defeat.
        && isObject(value.stats) && (!value.allocated || Number.isFinite(value.stats.hp))
        && isObject(value.baseStats) && isObject(value.exp)
        && isObject(value.inventory) && Array.isArray(value.inventory.equipment)
        // Bag items are nested JSON strings, parsed separately by the inventory UI.
        && value.inventory.equipment.every(item => {
            try { return typeof item === 'string' && isObject(JSON.parse(item)); }
            catch (error) { return false; }
        })
        && Array.isArray(value.inventory.consumables) && validEquipped(value.equipped);
    const validDungeon = value => isObject(value) && isObject(value.progress)
        && Number.isFinite(value.progress.floor) && value.progress.floor >= 1
        && Number.isFinite(value.progress.room) && value.progress.room >= 1
        && isObject(value.settings) && isObject(value.statistics) && Array.isArray(value.backlog);
    const validCompanions = value => Array.isArray(value) && value.every(companion =>
        isObject(companion) && Number.isInteger(companion.id) && companion.id > 0
        && Number.isInteger(companion.level) && companion.level >= 1
        && (companion.experience === undefined
            || (Number.isFinite(companion.experience) && companion.experience >= 0)));
    const validData = value => isObject(value) && validPlayer(value.player)
        && validDungeon(value.dungeon) && isObject(value.enemy)
        && validCompanions(value.companions);
    // Shared by local player writes and native captures; never compare level or wall time.
    const getRevision = player => player && Number.isSafeInteger(player._saveRevision)
        && player._saveRevision > 0 ? player._saveRevision : 0;
    let revision = 0;
    const nextRevision = () => ++revision;
    const checksum = text => {
        let hash = 2166136261;
        for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
        return (hash >>> 0).toString(16);
    };
    const decode = raw => {
        const snapshot = JSON.parse(raw);
        if (isObject(snapshot) && Number.isInteger(snapshot.version) && snapshot.version > 1) {
            const error = new Error('Save backup requires a newer game version');
            error.code = 'UNSUPPORTED_SAVE_VERSION';
            throw error;
        }
        if (!isObject(snapshot) || snapshot.version !== 1
            || !Number.isSafeInteger(snapshot.sequence) || snapshot.sequence < 1
            || !Number.isFinite(snapshot.savedAt)
            || !validData(snapshot.data)
            || snapshot.checksum !== checksum(JSON.stringify(snapshot.data))) {
            throw new Error('Invalid save backup');
        }
        return snapshot;
    };
    let files = null;
    let ready = false;
    let initialization = null;
    let latest = null;
    let latestSlot = -1;
    let lastWrite = -Infinity;
    let pending = null;
    let lastCapture = null;
    let writing = null;

    const validCheckpoint = data => validData(data) && !data.player._saveIncomplete;
    const restoreData = data => restoreLocal({
        playerData: data.player,
        dungeonData: data.dungeon,
        enemyData: data.enemy,
        playerCompanions: data.companions,
    });
    const restoreLocalCheckpoint = localPlayer => {
        if (!localPlayer || !localPlayer._saveIncomplete || !validCheckpoint(localPlayer._saveCheckpoint)) {
            return localPlayer;
        }
        restoreData(localPlayer._saveCheckpoint);
        return localPlayer._saveCheckpoint.player;
    };

    const createLocalSaveMarker = player => {
        const marker = { ...player, _saveIncomplete: true };
        delete marker._saveCheckpoint;
        if (latest) return marker;
        // Without a native snapshot (including web builds), atomically retain
        // the entire previous local checkpoint before replacing its components.
        const previous = readLocal('playerData', validPlayer);
        const checkpoint = previous && previous._saveIncomplete ? previous._saveCheckpoint : {
            player: previous,
            dungeon: readLocal('dungeonData', validDungeon),
            enemy: readLocal('enemyData', isObject) || {},
            companions: readLocal('playerCompanions', validCompanions),
        };
        if (validCheckpoint(checkpoint)) marker._saveCheckpoint = checkpoint;
        return marker;
    };

    const localSaveUsable = () => {
        const savedPlayer = readLocal('playerData', validPlayer);
        return savedPlayer && !savedPlayer._saveIncomplete && (!savedPlayer.allocated || (readLocal('dungeonData', validDungeon)
            && readLocal('playerCompanions', validCompanions)));
    };

    // Without a native snapshot (including the first launch after an update),
    // only a genuinely new installation may proceed without a readable player.
    const assertLocalSaveOrFreshInstall = localPlayer => {
        if (!localPlayer) {
            if (hasLocalSave()) throw new Error('Saved player could not be recovered');
            return;
        }
        if (localPlayer._saveIncomplete) throw new Error('Incomplete local save could not be recovered');
        if (localPlayer.allocated) {
            if (!readLocal('dungeonData', validDungeon)) throw new Error('Saved dungeon could not be recovered');
            if (!readLocal('playerCompanions', validCompanions)) throw new Error('Saved companions could not be recovered');
        }
    };

    const initialize = () => {
        if (initialization) return initialization;
        initialization = (async () => {
            try {
                let localPlayer = readLocal('playerData', validPlayer);
                revision = Math.max(revision, getRevision(localPlayer));
                files = await loadFiles();
                if (!files) {
                    localPlayer = restoreLocalCheckpoint(localPlayer);
                    assertLocalSaveOrFreshInstall(localPlayer);
                    return; // Browser and desktop do not write native snapshots.
                }
                let readError = null;
                let storageUnavailable = false;
                for (let slot = 0; slot < paths.length; slot++) {
                    let raw;
                    try {
                        raw = await files.read(paths[slot]);
                    } catch (error) {
                        readError = error;
                        storageUnavailable = true;
                        console.warn('Native save backups disabled: could not read file:', paths[slot], error);
                        continue;
                    }
                    try {
                        if (raw === null) continue;
                        const snapshot = decode(raw);
                        revision = Math.max(revision, getRevision(snapshot.data.player));
                        if (!latest || snapshot.sequence > latest.sequence) {
                            latest = snapshot;
                            latestSlot = slot;
                        }
                    } catch (error) {
                        if (error.code === 'UNSUPPORTED_SAVE_VERSION') throw error;
                        readError = error;
                        console.warn('Native save backup could not be read:', error);
                    }
                }
                if (!latest) localPlayer = restoreLocalCheckpoint(localPlayer);
                if (!localSaveUsable() || (latest && getRevision(latest.data.player) > getRevision(localPlayer))) {
                    if (latest) {
                        restoreData(latest.data);
                    } else if (readError) {
                        throw readError; // Do not replace an inaccessible save with a new character.
                    } else {
                        assertLocalSaveOrFreshInstall(localPlayer);
                    }
                }
                // Preserve files we could not inspect; retry on the next app launch.
                ready = !storageUnavailable;
            } catch (error) {
                files = null;
                if (!localSaveUsable()) restoreLocalCheckpoint(readLocal('playerData', validPlayer));
                if (!localSaveUsable()) throw error;
                // A usable local save can still be played if the native plugin is unavailable.
                console.warn('Native save backups unavailable:', error);
            }
        })().catch(error => {
            initialization = null;
            throw error;
        });
        return initialization;
    };

    const drain = async () => {
        while (pending) {
            const data = pending;
            pending = null;
            try {
                const sequence = latest ? latest.sequence + 1 : 1;
                const snapshot = { version: 1, sequence, savedAt: now(), data,
                    checksum: checksum(JSON.stringify(data)) };
                const raw = JSON.stringify(snapshot);
                const slot = latestSlot === 0 ? 1 : 0;
                const temp = `${paths[slot]}.tmp`;
                await files.write(temp, raw);
                const written = await files.read(temp);
                if (written !== raw) throw new Error('Save backup verification failed');
                decode(written);
                await files.rename(temp, paths[slot]);
                latest = snapshot;
                latestSlot = slot;
                lastWrite = now();
            } catch (error) {
                if (!pending) lastCapture = null; // Allow an identical retry.
                console.error('Native save backup failed:', error);
            }
        }
    };

    const save = (data, { force = false } = {}) => {
        if (!ready || !files) return Promise.resolve(false);
        if (!force && (writing || now() - lastWrite < 30000)) return writing || Promise.resolve(false);
        if (!validData(data)) return Promise.resolve(false);
        try {
            // Detach before the first await: subsequent gameplay must not change this snapshot.
            // Hidden, pause and pagehide can all fire for one suspension. Compare
            // before assigning a new revision, including queued/in-flight saves.
            const captured = JSON.stringify(data);
            if (captured === lastCapture) return writing || Promise.resolve(false);
            pending = JSON.parse(captured);
            lastCapture = captured;
            pending.player._saveRevision = nextRevision();
        } catch (error) {
            console.error('Native save backup serialization failed:', error);
            return Promise.resolve(false);
        }
        if (!writing) writing = drain().finally(() => { writing = null; });
        return writing;
    };

    // Include unfinished writes and invalid JSON verbatim for support diagnostics.
    const recoveryPaths = [];
    for (const path of paths) {
        recoveryPaths.push(path, `${path}.tmp`);
    }
    const exportRaw = async () => {
        const result = { files: {}, errors: {} };
        try {
            const storage = await loadFiles();
            if (!storage) return result;
            for (const path of recoveryPaths) {
                try { result.files[path] = await storage.read(path); }
                catch (error) { result.errors[path] = String(error.message || error); }
            }
        } catch (error) {
            result.errors.storage = String(error.message || error);
        }
        return result;
    };

    const clear = async () => {
        // Stop lifecycle checkpoints and finish any in-flight write before deleting.
        ready = false;
        pending = null;
        if (writing) await writing;
        const storage = await loadFiles();
        if (storage) {
            for (const path of recoveryPaths) await storage.remove(path);
        }
        latest = null;
        latestSlot = -1;
    };

    return { initialize, save, validPlayer, validDungeon, validCompanions, createLocalSaveMarker, nextRevision, exportRaw, clear,
        get hasNativeStorage() { return files !== null; } };
};

const nativeSaveBackup = createNativeSaveBackup({
    loadFiles: async () => {
        const cap = window.Capacitor;
        if (!cap || typeof cap.isNativePlatform !== 'function' || typeof cap.getPlatform !== 'function'
            || !cap.isNativePlatform() || !['android', 'ios'].includes(cap.getPlatform())) return null;
        return import('./filesystem-plugin.js');
    },
    readLocal: (key, validate) => safeLoad(key, `${key}_backup`, validate),
    // Inspect presence, not parsed validity: even empty, corrupt or temporary
    // entries are evidence of a save. Read failures must also block a new game.
    hasLocalSave: () => ['playerData', 'dungeonData', 'enemyData', 'playerCompanions'].some(key =>
        ['', '_backup', '_temp'].some(suffix => readSaveStorage(key + suffix) !== null)),
    restoreLocal: entries => {
        // Keep an in-memory copy too, so recovery works even when localStorage is full.
        for (const [key, value] of Object.entries(entries)) {
            recoveredSaveData.set(key, JSON.stringify(value));
        }
        try {
            // A partial repair must never look like a complete, current local save.
            localStorage.setItem('playerData', JSON.stringify({ ...entries.playerData, _saveIncomplete: true,
                _saveCheckpoint: {
                    player: entries.playerData,
                    dungeon: entries.dungeonData,
                    enemy: entries.enemyData,
                    companions: entries.playerCompanions,
                },
            }));
            for (const [key, value] of Object.entries(entries)) {
                if (key !== 'playerData') localStorage.setItem(key, JSON.stringify(value));
            }
            localStorage.setItem('playerData', JSON.stringify(entries.playerData));
        } catch (error) {
            console.warn('Could not restore complete save to localStorage:', error);
        }
    },
});

const saveNativeBackup = ({ force = false, forceDungeon = false } = {}) => {
    try {
        if (!player) return;
        const useLiveDungeon = dungeon.initialized || forceDungeon;
        const savedDungeon = useLiveDungeon ? dungeon : safeLoad(STORAGE_KEYS.dungeon, STORAGE_KEYS.dungeonBackup);
        const savedEnemy = useLiveDungeon ? enemy : safeLoad(STORAGE_KEYS.enemy, STORAGE_KEYS.enemyBackup);
        const companions = companionsInitialized ? playerCompanions : JSON.parse(readSaveStorage('playerCompanions') || '[]');
        return nativeSaveBackup.save({ player, dungeon: savedDungeon, enemy: savedEnemy || {}, companions }, { force });
    } catch (error) {
        console.warn('Could not capture native save backup:', error);
    }
};

// Best effort before suspension; regular checkpoints also cover force-closing the app.
const flushGameSave = () => {
    // saveData publishes the local checkpoint synchronously before requesting native I/O.
    if (typeof saveData === 'function' && dungeon.initialized) saveData({ forceNative: true });
    else saveNativeBackup({ force: true });
};
document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushGameSave();
});
document.addEventListener('pause', flushGameSave);
window.addEventListener('pagehide', flushGameSave);
