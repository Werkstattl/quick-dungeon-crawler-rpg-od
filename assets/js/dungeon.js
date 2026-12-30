const dungeonActivity = document.querySelector("#dungeonActivity");
const dungeonAction = document.querySelector("#dungeonAction");
const dungeonTime = document.querySelector("#dungeonTime");
const floorCount = document.querySelector("#floorCount");
const roomCount = document.querySelector("#roomCount");

const RUN_LOOT_RARITIES = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Heirloom"];

const createDefaultLootStatistics = () => ({
    total: 0,
    highestRarity: null,
    rarityCounts: RUN_LOOT_RARITIES.reduce((acc, rarity) => {
        acc[rarity] = 0;
        return acc;
    }, {}),
});

const createDefaultRunStatistics = () => ({
    kills: 0,
    bossesDefeated: 0,
    runtime: 0,
    damageDealt: 0,
    damageTaken: 0,
    goldEarned: 0,
    refineStonesCollected: 0,
    guardianCoresCollected: 0,
    lootDrops: createDefaultLootStatistics(),
    latestCurseUnlock: null,
});

const createDefaultDungeonStory = () => ({
    phase: 0,
    lastFloorBeat: 0,
    monarchUnlocked: false,
});

const createDefaultSpecialEvents = () => ({
    encounterRollFloor: 0,
    lastAltarFloor: 0,
    lastTreasureFloor: 0,
    altarMisses: 0,
    pendingEncounter: '',
    // Keep the old merchant flag so existing runs can't meet the traveler twice.
    floor6WanderingShopVisited: false,
    floor8WanderingShopVisited: false,
    emberbrookVisited: false,
    emberbrookRested: false,
    emberbrookBought: false,
    emberbrookOffer: null,
    ironhavenVisited: false,
    ironhavenRested: false,
    ironhavenBombState: 0, // 0: for sale, 1: held, 2: used
    floor13ForgeTokenMerchantVisited: false,
    // Floor on which the monarch chamber was declined (0 = never)
    monarchIgnoredFloor: 0,
});

const DUNGEON_ROUTE_KEYS = ["balanced", "spoils", "sanctuary", "descent"];

const createDefaultRouteChoice = () => ({
    floor: null,
    selected: null,
});

// Track dungeon loop timers even before the dungeon has started
let dungeonTimer = null;
let playTimer = null;

// Maximum number of entries to keep in the dungeon log backlog
const DUNGEON_BACKLOG_LIMIT = 40;

// Holds the type of the currently active event
let currentEvent = null;

const BASE_DUNGEON_EVENT_INTERVAL_MS = 1000;
const MIN_DUNGEON_EVENT_INTERVAL_MS = 100;
const DUNGEON_TIMER_TICK_MS = 100;
const EMBERBROOK_FLOOR = 5;
const IRONHAVEN_FLOOR = 10;
const IRONHAVEN_BOMB_BASE_COST = 50000;
const FIRST_STORY_BEAT_FLOOR = 6;
const LEGACY_FIRST_STORY_BEAT_FLOOR = 5;
const SECOND_STORY_BEAT_FLOOR = 11;
const LEGACY_SECOND_STORY_BEAT_FLOOR = 10;
const EMBERBROOK_REST_COST = 1000;
const EMBERBROOK_REST_ATK_BONUS = 5;
const MAX_FLOOR_BUFF = 25;
const FIRST_ALTAR_LAST_FLOOR = 4;
const ALTAR_CHANCE_PERCENT = 20;
const ALTAR_COOLDOWN_FLOORS = 3;
const ALTAR_MAX_MISSES = 4;
const TREASURE_FIRST_FLOOR = 7;
const TREASURE_CHANCE_PERCENT = 15;
const TREASURE_COOLDOWN_FLOORS = 4;
const TREASURE_BONUS_HP = 50;
const WANDERING_SHOP_FLOOR = 8;
const WANDERING_SHOP_MIN_RARITY = 'Rare';
const WANDERING_SHOP_COST_PER_LEVEL = 300;
const WANDERING_SHOP_COST_MULTIPLIER = 1.5;
const WANDERING_SHOP_TIER_GAP_LEVEL_PENALTY = 10;
const FORGE_TOKEN_MERCHANT_FLOOR = 13;
const FORGE_TOKEN_MERCHANT_COST = 10000;
const FORGE_TOKEN_MERCHANT_BONUS_CURSE_LEVEL = 6;
const BLESSING_CURSE_COST_STEP = 0.05;
let lastDungeonEventTimestamp = Date.now();

let dungeon = {
    rating: 500,
    grade: "E",
    initialized: false,
    progress: {
        floor: 1,
        room: 1,
        floorLimit: 100,
        roomLimit: 5,
        stairsFloor: null,
    },
    settings: {
        enemyBaseLvl: 1,
        enemyLvlGap: 5,
        enemyBaseStats: 1,
        enemyScaling: 1.1,
    },
    status: {
        exploring: false,
        paused: true,
        event: false,
    },
    statistics: createDefaultRunStatistics(),
    floorBuffs: {
        atk: 0,
        def: 0,
        atkSpd: 0,
        currentFloor: 1,
    },
    // Add resting system properties
    resting: {
        duration: 0,
        // Percent of max HP regenerated each second while resting
        healthRegenRate: 1.0,
        restingBonusActive: false,
        restingBonusType: null,
        restingBonusValue: 0,
        restingBonusDuration: 0,
    },
    backlog: [],
    action: 0,
    // Tracks how often the player ignored door events
    nothingBias: 0,
    roomEvents: {
        blessingOccurred: false,
        stairsIgnored: false,
    },
    story: createDefaultDungeonStory(),
    specialEvents: createDefaultSpecialEvents(),
    routeChoice: createDefaultRouteChoice(),
};

const ensureRoomEventsState = () => {
    if (!dungeon.roomEvents || typeof dungeon.roomEvents !== 'object') {
        dungeon.roomEvents = { blessingOccurred: false };
    } else if (typeof dungeon.roomEvents.blessingOccurred !== 'boolean') {
        dungeon.roomEvents.blessingOccurred = false;
    }
};

// Reset per-room event flags
const resetRoomEvents = () => {
    ensureRoomEventsState();
    dungeon.roomEvents.blessingOccurred = false;
    dungeon.roomEvents.stairsIgnored = false;
};

const resetDungeonStory = () => {
    dungeon.story = createDefaultDungeonStory();
};

const ensureSpecialEventsState = () => {
    const defaults = createDefaultSpecialEvents();
    if (!dungeon.specialEvents || typeof dungeon.specialEvents !== 'object') {
        dungeon.specialEvents = defaults;
        return;
    }
    Object.keys(defaults).forEach((key) => {
        if (typeof dungeon.specialEvents[key] !== typeof defaults[key]) {
            dungeon.specialEvents[key] = defaults[key];
        }
    });
};

const resetSpecialEvents = () => {
    dungeon.specialEvents = createDefaultSpecialEvents();
};

const ensureRouteChoiceState = () => {
    if (!dungeon.routeChoice || typeof dungeon.routeChoice !== 'object') {
        dungeon.routeChoice = createDefaultRouteChoice();
        return;
    }
    if (!Number.isFinite(dungeon.routeChoice.floor)) {
        dungeon.routeChoice.floor = null;
    }
    if (!DUNGEON_ROUTE_KEYS.includes(dungeon.routeChoice.selected)) {
        dungeon.routeChoice.selected = null;
    }
};

const resetRouteChoice = () => {
    dungeon.routeChoice = createDefaultRouteChoice();
};

const isRouteChoiceNeeded = () => {
    ensureRouteChoiceState();
    return dungeon.progress.floor > 1
        && dungeon.progress.room === 1
        && (dungeon.routeChoice.floor !== dungeon.progress.floor || !dungeon.routeChoice.selected);
};

const applyRouteBias = (eventTypes) => {
    ensureRouteChoiceState();
    if (dungeon.routeChoice.floor !== dungeon.progress.floor) {
        return eventTypes;
    }

    switch (dungeon.routeChoice.selected) {
        case "spoils":
            eventTypes.push("treasure", "treasure", "treasure", "enemy");
            break;
        case "sanctuary":
            eventTypes.push("shrine", "shrine", "nothing");
            if (!dungeon.roomEvents.blessingOccurred) {
                eventTypes.push("blessing");
            }
            break;
        case "descent":
            eventTypes.push("nextroom", "nextroom", "enemy", "enemy");
            break;
        default:
            break;
    }

    return eventTypes;
};

const shouldTriggerEmberbrook = () => {
    ensureSpecialEventsState();
    return dungeon.progress.floor === EMBERBROOK_FLOOR
        && dungeon.progress.room === 1
        && dungeon.action === 0
        && !dungeon.specialEvents.emberbrookVisited
        && isRouteChoiceNeeded();
};

const shouldTriggerIronhaven = () => {
    ensureSpecialEventsState();
    return dungeon.progress.floor === IRONHAVEN_FLOOR
        && dungeon.progress.room === 1
        && dungeon.action === 0
        && !dungeon.specialEvents.ironhavenVisited
        && isRouteChoiceNeeded();
};

const shouldTriggerWanderingShop = () => {
    ensureSpecialEventsState();
    return dungeon.progress.floor === WANDERING_SHOP_FLOOR
        && !dungeon.specialEvents.floor6WanderingShopVisited
        && !dungeon.specialEvents.floor8WanderingShopVisited;
};

const shouldTriggerForgeTokenMerchant = () => {
    ensureSpecialEventsState();
    return !forgeUnlocked
        && dungeon.progress.floor === FORGE_TOKEN_MERCHANT_FLOOR
        && !dungeon.specialEvents.floor13ForgeTokenMerchantVisited;
};

const getForgeTokenMerchantTokenCount = () => {
    const curseLevel = Number(player && player.selectedCurseLevel);
    return curseLevel >= FORGE_TOKEN_MERCHANT_BONUS_CURSE_LEVEL ? 2 : 1;
};

// Median instead of max so a single leftover high level item cannot inflate the offer
const getEquippedMedian = (field) => {
    if (!player || !Array.isArray(player.equipped)) {
        return 0;
    }
    const values = player.equipped
        .map((item) => Number(item && item[field]))
        .filter((value) => Number.isFinite(value) && value > 0)
        .sort((a, b) => a - b);
    if (values.length === 0) {
        return 0;
    }
    const middle = Math.floor(values.length / 2);
    return values.length % 2 === 0
        ? Math.round((values[middle - 1] + values[middle]) / 2)
        : values[middle];
};

const getWanderingShopItemTier = () => {
    if (typeof getEquipmentTierFromEnemyScaling === 'function') {
        return getEquipmentTierFromEnemyScaling(dungeon.settings.enemyScaling);
    }
    return player.selectedCurseLevel;
};

// Keeps the offer relevant for players whose gear outscales the current floor
const getWanderingShopItemLevel = () => {
    const floorLevel = (dungeon.progress.floor * dungeon.settings.enemyLvlGap) + (dungeon.settings.enemyBaseLvl - 1);
    if (typeof hasCompleteEquipmentLoadout !== 'function' || !hasCompleteEquipmentLoadout()) {
        return typeof clampEquipmentLevel === 'function' ? clampEquipmentLevel(floorLevel) : floorLevel;
    }
    // A higher tier is already an upgrade on its own, so trade tier gaps for levels
    const tierGap = Math.max(0, getWanderingShopItemTier() - getEquippedMedian('tier'));
    const gearLevel = getEquippedMedian('lvl') - (tierGap * WANDERING_SHOP_TIER_GAP_LEVEL_PENALTY);
    const level = Math.max(floorLevel, gearLevel);
    return typeof clampEquipmentLevel === 'function' ? clampEquipmentLevel(level) : level;
};

const getWanderingShopCost = (itemLevel = getWanderingShopItemLevel()) => {
    return Math.round(((itemLevel * WANDERING_SHOP_COST_PER_LEVEL) + (player.lvl * 150)) * player.selectedCurseLevel * WANDERING_SHOP_COST_MULTIPLIER);
};

const getBlessingCost = (blessingLevel, curseLevel) => {
    const baseCost = blessingLevel * (500 * (blessingLevel * 0.5)) + 750;
    const normalizedCurseLevel = clampCurseLevel(curseLevel);
    const curseMultiplier = 1 + ((normalizedCurseLevel - MIN_CURSE_LEVEL) * BLESSING_CURSE_COST_STEP);
    return Math.round(baseCost * curseMultiplier);
};

const getDungeonStoryBeatKey = (floor) => {
    switch (floor) {
        case FIRST_STORY_BEAT_FLOOR:
            return 'story-beat-floor-5';
        case SECOND_STORY_BEAT_FLOOR:
            return 'story-beat-floor-10';
        case 15:
            return 'story-beat-floor-15';
        case 20:
            return 'story-beat-floor-20';
        default:
            return null;
    }
};

const maybeAdvanceDungeonStory = () => {
    const currentFloor = dungeon.progress.floor;
    const beatKey = getDungeonStoryBeatKey(currentFloor);
    const lastFloorBeat = dungeon.story.lastFloorBeat;
    // Older runs may have seen these beats on their original floors.
    const sawLegacyFirstBeat = currentFloor === FIRST_STORY_BEAT_FLOOR && lastFloorBeat === LEGACY_FIRST_STORY_BEAT_FLOOR;
    const sawLegacySecondBeat = currentFloor === SECOND_STORY_BEAT_FLOOR && lastFloorBeat === LEGACY_SECOND_STORY_BEAT_FLOOR;
    if (!beatKey || lastFloorBeat >= currentFloor || sawLegacyFirstBeat || sawLegacySecondBeat) {
        return;
    }

    dungeon.story.phase = Math.min(4, dungeon.story.phase + 1);
    dungeon.story.lastFloorBeat = currentFloor;
    if (dungeon.story.phase >= 4) {
        dungeon.story.monarchUnlocked = true;
    }

    addDungeonLog(`<span class="storyBeatLog">${t(beatKey)}</span>`);
};

const ensureRunStatisticsShape = () => {
    if (!dungeon.statistics || typeof dungeon.statistics !== 'object') {
        dungeon.statistics = createDefaultRunStatistics();
        return;
    }
    const stats = dungeon.statistics;
    const numericFields = ['kills', 'bossesDefeated', 'runtime', 'damageDealt', 'damageTaken', 'goldEarned', 'refineStonesCollected', 'guardianCoresCollected'];
    numericFields.forEach((field) => {
        if (!Number.isFinite(stats[field])) {
            stats[field] = 0;
        }
    });
    if (!stats.lootDrops || typeof stats.lootDrops !== 'object') {
        stats.lootDrops = createDefaultLootStatistics();
    }
    if (!stats.lootDrops.rarityCounts || typeof stats.lootDrops.rarityCounts !== 'object') {
        stats.lootDrops.rarityCounts = createDefaultLootStatistics().rarityCounts;
    }
    RUN_LOOT_RARITIES.forEach((rarity) => {
        if (!Number.isFinite(stats.lootDrops.rarityCounts[rarity])) {
            stats.lootDrops.rarityCounts[rarity] = 0;
        }
    });
    if (typeof stats.lootDrops.total !== 'number') {
        stats.lootDrops.total = 0;
    }
    if (typeof stats.lootDrops.highestRarity !== 'string' || !stats.lootDrops.highestRarity) {
        stats.lootDrops.highestRarity = null;
    }

    if (!Number.isFinite(stats.latestCurseUnlock)) {
        stats.latestCurseUnlock = null;
    } else {
        const normalized = Math.round(stats.latestCurseUnlock);
        stats.latestCurseUnlock = Math.min(MAX_CURSE_LEVEL, Math.max(MIN_CURSE_LEVEL, normalized));
    }
};

const resetRunStatistics = () => {
    dungeon.statistics = createDefaultRunStatistics();
};

const recordRunBossDefeat = () => {
    ensureRunStatisticsShape();
    dungeon.statistics.bossesDefeated += 1;
};

const recordRunDamageDealt = (amount) => {
    ensureRunStatisticsShape();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
        return;
    }
    dungeon.statistics.damageDealt += Math.round(value);
};

const recordRunDamageTaken = (amount) => {
    ensureRunStatisticsShape();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
        return;
    }
    dungeon.statistics.damageTaken += Math.round(value);
};

const recordRunGoldEarned = (amount) => {
    ensureRunStatisticsShape();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
        return;
    }
    dungeon.statistics.goldEarned += Math.round(value);
};

const recordRunRefineStonesCollected = (amount) => {
    ensureRunStatisticsShape();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
        return;
    }
    dungeon.statistics.refineStonesCollected += Math.round(value);
};

const recordRunGuardianCoresCollected = (amount) => {
    ensureRunStatisticsShape();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
        return;
    }
    dungeon.statistics.guardianCoresCollected += Math.round(value);
};

const getRarityRank = (rarity) => RUN_LOOT_RARITIES.indexOf(rarity);

const recordRunLootDrop = (rarity) => {
    ensureRunStatisticsShape();
    const lootStats = dungeon.statistics.lootDrops;
    lootStats.total += 1;
    const normalizedRarity = RUN_LOOT_RARITIES.includes(rarity) ? rarity : 'Common';
    lootStats.rarityCounts[normalizedRarity] += 1;
    if (!lootStats.highestRarity || getRarityRank(normalizedRarity) > getRarityRank(lootStats.highestRarity)) {
        lootStats.highestRarity = normalizedRarity;
    }
};


if (typeof window !== 'undefined') {
    window.recordRunDamageDealt = recordRunDamageDealt;
    window.recordRunDamageTaken = recordRunDamageTaken;
    window.recordRunGoldEarned = recordRunGoldEarned;
    window.recordRunRefineStonesCollected = recordRunRefineStonesCollected;
    window.recordRunGuardianCoresCollected = recordRunGuardianCoresCollected;
    window.recordRunLootDrop = recordRunLootDrop;
    window.recordRunBossDefeat = recordRunBossDefeat;
    window.resetRunStatistics = resetRunStatistics;
    window.ensureRunStatisticsShape = ensureRunStatisticsShape;
}

const getFasterRunBonus = () => {
    if (player && player.stats && Number.isFinite(player.stats.fasterRun)) {
        return player.stats.fasterRun;
    }
    return 0;
};

const getDungeonEventInterval = () => {
    const fasterRun = Math.max(0, getFasterRunBonus());
    const reduction = Math.min(fasterRun / 100, 0.9);
    const adjusted = BASE_DUNGEON_EVENT_INTERVAL_MS * (1 - reduction);
    return Math.max(MIN_DUNGEON_EVENT_INTERVAL_MS, adjusted);
};

const dungeonEventTick = () => {
    const now = Date.now();

    if (dungeon.status.exploring && isVillageOpen()) {
        autoVisitVillage();
        return;
    }
    if (dungeon.status.exploring && !dungeon.status.event) {
        if (now - lastDungeonEventTimestamp >= getDungeonEventInterval()) {
            lastDungeonEventTimestamp = now;
            dungeonEvent();
        }
        return;
    }

    if (dungeon.status.paused && !dungeon.status.event) {
        if (now - lastDungeonEventTimestamp >= 1000) {
            lastDungeonEventTimestamp = now;
            processRestingActivities();
        }
    }
};

// ===== Dungeon Setup =====
// Enables start and pause on button click
dungeonActivity.addEventListener('click', function () {
    dungeonStartPause();
});

const updateExploreButtonAttention = () => {
    if (player && typeof activeCompanion !== 'undefined' && activeCompanion
        && player.stats.hp >= player.stats.hpMax && !dungeon.status.exploring) {
        dungeonActivity.classList.add('attention');
    } else {
        dungeonActivity.classList.remove('attention');
    }
};

// Sets up the initial dungeon
const initialDungeonLoad = () => {
    if (typeof setScreenWakeLockActive === 'function') setScreenWakeLockActive(false);
    const savedDungeon = safeLoad(STORAGE_KEYS.dungeon, STORAGE_KEYS.dungeonBackup);
    if (savedDungeon !== null) dungeon = savedDungeon;
    const savedStatus = dungeon.status;
    dungeon.status = { exploring: false, paused: true, event: false };
    ensureRunStatisticsShape();
    // A summary needs the saved statistics, not events, progression checks or timers.
    if (getSavedRunResult()) {
        dungeon.initialized = true;
        return;
    }
    if (savedDungeon !== null) {
        if (dungeon.progress.stairsFloor === undefined) {
            dungeon.progress.stairsFloor = null;
        }

        // Initialize resting system if it doesn't exist
        if (!dungeon.resting) {
            dungeon.resting = {
                duration: 0,
                // Percent of max HP regenerated each second while resting
                healthRegenRate: 1.0,
                restingBonusActive: false,
                restingBonusType: null,
                restingBonusValue: 0,
                restingBonusDuration: 0,
            };
        }

        // Ensure new properties exist on older saves
        if (dungeon.nothingBias === undefined) {
            dungeon.nothingBias = 0;
        }

        if (!dungeon.story || typeof dungeon.story !== 'object') {
            resetDungeonStory();
        }
        ensureSpecialEventsState();
        ensureRouteChoiceState();
        // A visited merchant may already be resolved. Never infer an offer from old log entries.
        if (savedStatus && savedStatus.event === true
            && savedStatus.forgeTokenOffer === getForgeTokenMerchantTokenCount()
            && dungeon.specialEvents.floor13ForgeTokenMerchantVisited && !forgeUnlocked
            && dungeon.progress.floor === FORGE_TOKEN_MERCHANT_FLOOR
            && dungeon.progress.room >= 1 && dungeon.progress.room <= dungeon.progress.roomLimit
            && !player.inCombat) {
            openForgeTokenOffer(savedStatus.forgeTokenOffer);
        }
        updateDungeonLog();
    }

    ensureSpecialEventsState();
    ensureRouteChoiceState();
    
    // Initialize floor buffs system
    initializeFloorBuffs();
    
    // Check if we need to clear floor buffs due to floor advancement
    if (dungeon.floorBuffs.currentFloor < dungeon.progress.floor) {
        clearFloorBuffs();
    }
    
    loadDungeonProgress();
    dungeonTime.textContent = formatRunDuration(dungeon.statistics.runtime);
    updateRestingDisplay();
    dungeonActivity.setAttribute('data-i18n', 'explore');
    dungeonActivity.textContent = t('explore');
    updateExploreButtonAttention();
    dungeon.initialized = true;
    lastDungeonEventTimestamp = Date.now();
    dungeonTimer = setInterval(dungeonEventTick, DUNGEON_TIMER_TICK_MS);
    playTimer = setInterval(dungeonCounter, 1000);
}

// Start and Pause Functionality
const dungeonStartPause = () => {
    if (!dungeon.status.paused) {
        sfxPause.play();

        updateRestingDisplay();
        dungeonActivity.setAttribute('data-i18n', 'explore');
        dungeonActivity.textContent = t('explore');
        dungeon.status.exploring = false;
        dungeon.status.paused = true;
    } else {
         if (!checkInventoryLimit(true)) {
            sfxDeny.play();
            return;
        }
        sfxUnpause.play();

        dungeonAction.innerHTML = t("exploring");
        dungeonActivity.setAttribute('data-i18n', 'pause');
        dungeonActivity.textContent = t('pause');
        dungeon.status.exploring = true;
        dungeon.status.paused = false;
        
        // Reset resting duration when starting exploration
        dungeon.resting.duration = 0;
    }
    if (typeof setScreenWakeLockActive === 'function') setScreenWakeLockActive(!dungeon.status.paused);
    updateExploreButtonAttention();
}

// Counts the total time for the current run and total playtime
const dungeonCounter = () => {
    player.playtime++;
    dungeon.statistics.runtime++;
    dungeonTime.textContent = formatRunDuration(dungeon.statistics.runtime);
    if (Date.now() - lastSaveTime >= 3000) {
        saveData();
    }
}

// Loads the floor and room count
const loadDungeonProgress = ({ deferAutoStop = false } = {}) => {
    ensureRoomEventsState();
    if (dungeon.progress.room > dungeon.progress.roomLimit) {
        dungeon.progress.room = 1;
        dungeon.progress.floor++;
        dungeon.progress.stairsFloor = null;

        // Clear floor buffs when advancing to next floor
        clearFloorBuffs();

        resetRouteChoice();
        resetRoomEvents();
    }
    floorCount.setAttribute('data-i18n', 'floor-count');
    floorCount.setAttribute('data-i18n-params', JSON.stringify({ floor: dungeon.progress.floor }));
    floorCount.textContent = t('floor-count', { floor: dungeon.progress.floor });
    roomCount.setAttribute('data-i18n', 'room-count');
    roomCount.setAttribute('data-i18n-params', JSON.stringify({ room: dungeon.progress.room }));
    roomCount.textContent = t('room-count', { room: dungeon.progress.room });
    // data-pop alternates between two identical keyframes, so the pop replays only when the value changes
    floorCount.setAttribute('data-pop', dungeon.progress.floor % 2 ? 'a' : 'b');
    roomCount.setAttribute('data-pop', dungeon.progress.room % 2 ? 'a' : 'b');
    if (typeof maybeUnlockNextCurseLevel === 'function') {
        maybeUnlockNextCurseLevel();
    }
    if (typeof syncPlayerTitleUnlocks === 'function') syncPlayerTitleUnlocks({ announce: true });
    if (dungeon.progress.floor > 4 && dungeon.progress.room === 1) {
        maybeAdvanceDungeonStory();
    }
    if (!deferAutoStop && typeof stopAutoModeAtFloor === 'function') stopAutoModeAtFloor();
}

// ========== Events in the Dungeon ==========
const pickFloorEncounter = (floor, state) => {
    if (!state.lastAltarFloor && floor <= FIRST_ALTAR_LAST_FLOOR) {
        // Pick uniformly among the remaining introductory floors (1/3, 1/2, then certain).
        const found = floor === FIRST_ALTAR_LAST_FLOOR || randomizeNum(1, FIRST_ALTAR_LAST_FLOOR - floor + 1) === 1;
        return found ? 'bloodAltar' : '';
    }
    if (state.altarMisses >= ALTAR_MAX_MISSES) return 'bloodAltar';
    const roll = randomizeNum(1, 100);
    if (roll <= ALTAR_CHANCE_PERCENT) return 'bloodAltar';
    if (floor >= TREASURE_FIRST_FLOOR && floor - state.lastTreasureFloor > TREASURE_COOLDOWN_FLOORS
        && roll <= ALTAR_CHANCE_PERCENT + TREASURE_CHANCE_PERCENT) return 'cursedTreasure';
    return '';
};

const rollFloorEncounter = () => {
    const { floor, room } = dungeon.progress;
    if (floor < 2 || room !== 1 || dungeon.action !== 0 || getDungeonStoryBeatKey(floor)
        || [EMBERBROOK_FLOOR, IRONHAVEN_FLOOR, WANDERING_SHOP_FLOOR, FORGE_TOKEN_MERCHANT_FLOOR].includes(floor)) return '';

    ensureSpecialEventsState();
    const state = dungeon.specialEvents;
    if (state.encounterRollFloor === floor) return state.pendingEncounter;
    state.encounterRollFloor = floor;
    state.pendingEncounter = '';
    if (!state.lastAltarFloor || floor - state.lastAltarFloor > ALTAR_COOLDOWN_FLOORS) {
        state.pendingEncounter = pickFloorEncounter(floor, state);
        if (state.pendingEncounter === 'bloodAltar') {
            state.lastAltarFloor = floor;
            state.altarMisses = 0;
            // Save the discovery with the roll so resuming a pending altar never repeats it.
            appendDungeonLog(`<span class="blood-altar-log"><i class="fas fa-tint" aria-hidden="true"></i> ${t('blood-altar-found')}</span>`);
        } else {
            state.altarMisses++;
            if (state.pendingEncounter === 'cursedTreasure') state.lastTreasureFloor = floor;
        }
    }
    saveData();
    return state.pendingEncounter;
};

const altarOffers = [{ cost: 20, attack: 15 }, { cost: 35, attack: 25 }];
const formatAltarOffer = ({ cost, attack }) => `−${cost}% Max HP / +${attack}% ATK`;

const setAltarCost = cost => {
    const ratio = player.stats.hp / player.stats.hpMax;
    dungeon.floorBuffs.altarCost = cost;
    calculateStats();
    player.stats.hp = ratio > 0 ? Math.max(1, Math.round(player.stats.hpMax * ratio)) : 0;
};

const resolveBloodAltar = cost => {
    const state = dungeon.specialEvents;
    if (currentEvent !== 'bloodAltar' || state.pendingEncounter !== 'bloodAltar'
        || state.encounterRollFloor !== dungeon.progress.floor) return;
    const offer = autoMode ? getAutoBloodAltarOffer() : altarOffers.find(item => item.cost === cost);
    state.pendingEncounter = '';
    currentEvent = null;
    dungeon.status.event = false;
    if (offer && dungeon.floorBuffs.atk + offer.attack <= MAX_FLOOR_BUFF) {
        applyFloorBuff('atk', offer.attack);
        setAltarCost(offer.cost);
        playerLoadStats();
        sfxBuff.play();
        addDungeonLog(`${t('blood-altar')} · <bdi dir="ltr">${formatAltarOffer(offer)}</bdi>`);
    } else if (offer) {
        sfxDeny.play();
        addDungeonLog(t('blood-altar-limit', { limit: MAX_FLOOR_BUFF }));
    } else {
        sfxConfirm.play();
        addDungeonLog(t('blood-altar-ignored'));
    }
    saveData();
};

const renderBloodAltar = () => `<div class="blood-altar">
    <strong><i class="fas fa-tint"></i> ${t('blood-altar')}</strong>
    <small>${t('altar-duration')}</small>
    ${altarOffers.map(({ cost, attack }) => `<button data-altar="${cost}" ${dungeon.floorBuffs.atk + attack > MAX_FLOOR_BUFF ? 'disabled' : ''}>
        <span>−${cost}% Max HP</span><b>+${attack}% ATK</b></button>`).join('')}
    <button data-altar="0">${t('ignore')}</button></div>`;

const openBloodAltar = () => {
    dungeon.status.event = true;
    currentEvent = 'bloodAltar';
    if (autoMode) resolveBloodAltar();
    else updateDungeonLog();
};

const getTreasureGold = () => applyForgeMembershipGoldBonus(
    500 * dungeon.progress.floor * clampCurseLevel(player.selectedCurseLevel)
);

const renderCursedTreasure = () => `<section class="cursed-treasure">
    <div class="treasure-heading">
        <img src="assets/sprites/mimic.webp" width="227" height="174" alt="">
        <div><strong>${t('cursed-treasure')}</strong>
            <small>${t('enemy-names.mimic')} · <bdi dir="ltr">+${TREASURE_BONUS_HP}% HP</bdi></small>
        </div>
    </div>
    <div class="decision-panel route-choice-panel">
        <button id="treasure-gold" class="route-choice route-choice--spoils">
            <strong>${t('treasure-take-gold')}</strong><span>${renderEmberbrookGold(getTreasureGold())}</span>
        </button>
        <button id="treasure-fight" class="route-choice route-choice--descent">
            <strong>${t('treasure-fight')}</strong><small>${t('treasure-win', { rarity: t('epic') })}</small>
        </button>
    </div>
</section>`;

const resolveCursedTreasure = fight => {
    const state = dungeon.specialEvents;
    if (!dungeon.status.event || currentEvent !== 'cursedTreasure' || state.pendingEncounter !== currentEvent
        || state.encounterRollFloor !== dungeon.progress.floor || player.inCombat) return;
    state.pendingEncounter = '';
    currentEvent = null;
    if (fight && !autoMode) {
        sfxConfirm.play();
        mimicBattle('cursedTreasure');
    } else {
        dungeon.status.event = false;
        goldDrop(getTreasureGold());
    }
    saveData({ forceNative: true });
};

const selectDungeonRoute = (routeKey) => {
    const selectedRoute = DUNGEON_ROUTE_KEYS.includes(routeKey) ? routeKey : "balanced";
    sfxConfirm.play();
    ensureRouteChoiceState();
    dungeon.routeChoice.floor = dungeon.progress.floor;
    dungeon.routeChoice.selected = selectedRoute;
    dungeon.status.event = false;
    currentEvent = null;
    addDungeonLog(t(`route-choice-selected-${selectedRoute}`));
};

const showRouteChoiceEvent = () => {
    dungeon.status.event = true;
    currentEvent = "routeChoice";
    const icons = {
        balanced: 'fa-scale-balanced',
        spoils: 'fa-sack-dollar',
        sanctuary: 'fa-place-of-worship',
        descent: 'fa-stairs',
    };
    const buttons = DUNGEON_ROUTE_KEYS.map((route, index) => {
        const name = `route-${route}`;
        const hint = `route-hint-${route}`;
        return `
            <button id="choice${index + 1}" data-route="${route}" class="route-choice route-choice--${route}">
                <strong><i class="fas ${icons[route]}" aria-hidden="true"></i> <span data-i18n="${name}">${t(name)}</span></strong>
                <small data-i18n="${hint}">${t(hint)}</small>
            </button>`;
    });
    addDungeonLog(t('route-choice-found'), `<div class="decision-panel route-choice-panel">${buttons.join('')}</div>`);

    DUNGEON_ROUTE_KEYS.forEach((route, index) => {
        document.querySelector(`#choice${index + 1}`).onclick = () => selectDungeonRoute(route);
    });
    autoConfirm();
};

const dungeonEvent = () => {
    if (dungeon.status.exploring && !dungeon.status.event) {
        if (shouldTriggerEmberbrook()) {
            emberbrookEvent();
            return;
        }
        if (shouldTriggerIronhaven()) {
            openVillage('ironhaven');
            return;
        }
        ensureRouteChoiceState();
        if (isRouteChoiceNeeded()) {
            showRouteChoiceEvent();
            return;
        }

        const encounter = rollFloorEncounter();
        if (encounter === 'bloodAltar') {
            openBloodAltar();
            return;
        }
        if (encounter === 'cursedTreasure') {
            dungeon.status.event = true;
            currentEvent = encounter;
            if (autoMode) resolveCursedTreasure(false);
            else updateDungeonLog();
            return;
        }
        dungeon.action++;
        let choices;
        let eventRoll;
        let event;
        ensureRoomEventsState();
        ensureSpecialEventsState();
        let eventTypes = ["treasure", "enemy", "enemy", "enemy", "enemy", "nothing", "shrine"];
        if (!dungeon.roomEvents.blessingOccurred) {
            eventTypes.unshift("blessing");
        }
        if (dungeon.story.monarchUnlocked && dungeon.specialEvents.monarchIgnoredFloor !== dungeon.progress.floor) {
            eventTypes.push("monarch", "monarch");
        }
        if ( dungeon.progress.floor < 5 && dungeon.progress.room === 1 && hasCompleteEquipmentLoadout() && player.lvl > 2 && player.lvl > dungeon.progress.floor && !dungeon.roomEvents.stairsIgnored) {
        	eventTypes.push("stairs");
        	eventTypes.push("stairs");
        }
        eventTypes = applyRouteBias(eventTypes);
        for (let i = 0; i < dungeon.nothingBias; i++) {
            eventTypes.push("nothing");
        }
        if (dungeon.action > 2 && dungeon.action < 6) {
            eventTypes.push("nextroom");
        } else if (dungeon.action > 5) {
            eventTypes = ["nextroom"];
        }
        event = shouldTriggerForgeTokenMerchant()
            ? "forgeTokenMerchant"
            : (shouldTriggerWanderingShop()
                ? "wanderingShop"
                : eventTypes[Math.floor(Math.random() * eventTypes.length)]);
        if ( dungeon.progress.floor === 1 && dungeon.progress.room === 1 && dungeon.action === 1 && dungeon.nothingBias === 0) {
            if (!localStorage.getItem('introHintShown')) {
                localStorage.setItem('introHintShown', true);
                event = "enemy";
            } else {
                event = "stairs";
            }
        }
        currentEvent = event;

        switch (event) {
            case "nextroom":
                dungeon.status.event = true;
                choices = `
                    <div class="decision-panel">
                        <button id="choice1" data-i18n="enter">${t('enter')}</button>
                        <button id="choice2" data-i18n="ignore">${t('ignore')}</button>
                    </div>`;
                if (dungeon.progress.room == dungeon.progress.roomLimit) {
                    addDungeonLog(t('boss-room-door-discovered'), choices);
                } else {
                    addDungeonLog(t('door-found'), choices);
                }
                document.querySelector("#choice1").onclick = function () {
                    sfxConfirm.play();
                    dungeon.nothingBias = 0;
                    currentEvent = null;
                    if (dungeon.progress.room == dungeon.progress.roomLimit) {
                        guardianBattle();
                    } else {
                        eventRoll = randomizeNum(1, 3);
                        if (eventRoll == 1) {
                            incrementRoom();
                            mimicBattle("door");
                        } else if (eventRoll == 2) {
                            incrementRoom();
                            currentEvent = "treasure";
                            choices = `
                                <div class="decision-panel">
                                    <button id="choice1" data-i18n="open-the-chest">${t('open-the-chest')}</button>
                                    <button id="choice2" data-i18n="ignore">${t('ignore')}</button>
                                </div>`;
                            addDungeonLog(t('treasure-chamber-entered'), choices);
                            document.querySelector("#choice1").onclick = function () {
                                chestEvent();
                            }
                            document.querySelector("#choice2").onclick = function () {
                                dungeon.action = 0;
                                ignoreEvent();
                            };
                            autoConfirm();
                        } else {
                            dungeon.status.event = false;
                            incrementRoom();
                            addDungeonLog(t('moved-to-next-room'));
                        }
                    }
                };
                document.querySelector("#choice2").onclick = function () {
                    dungeon.action = 0;
                    ignoreEvent();
                };
                if (dungeon.progress.room == dungeon.progress.roomLimit) {
                    if ( (dungeon.nothingBias < autoIgnoreDoors) || !autoBossDoors) {
                        autoDecline();
                    } else {
                        autoConfirm();
                    }
                } else {
                    if (dungeon.nothingBias < autoIgnoreDoors) {
                        autoDecline();
                    } else {
                        autoConfirm();
                    }
                }
                break;
            case "treasure":
                dungeon.status.event = true;
                choices = `
                    <div class="decision-panel">
                        <button id="choice1">${t('open-the-chest')}</button>
                        <button id="choice2">${t('ignore')}</button>
                    </div>`;
                addDungeonLog(t('treasure-chamber-found'), choices);
                document.querySelector("#choice1").onclick = function () {
                    chestEvent();
                }
                document.querySelector("#choice2").onclick = function () {
                    ignoreEvent();
                };
                autoConfirm();
                break;
            case "nothing":
                nothingEvent();
                break;
            case "stairs":
                dungeon.status.event = true;
                choices = `
                    <div class="decision-panel">
                        <button id="choice1" data-i18n="descend">${t('descend')}</button>
                        <button id="choice2" data-i18n="ignore">${t('ignore')}</button>
                    </div>`;
                addDungeonLog(t('found-stairs'), choices);
                document.querySelector("#choice1").onclick = function () {
                    sfxConfirm.play();
                    dungeon.progress.floor += 1;
                    clearFloorBuffs();
                    dungeon.progress.room = 1;
                    dungeon.action = 0;
                    dungeon.progress.stairsFloor = dungeon.progress.floor;
                    resetRouteChoice();
                    resetRoomEvents();
                    loadDungeonProgress();
                    addDungeonLog(t('descended-to-floor', { floor: dungeon.progress.floor }));
                    dungeon.status.event = false;
                    currentEvent = null;
                }
                document.querySelector("#choice2").onclick = function () {
                    dungeon.roomEvents.stairsIgnored = true;
                    ignoreEvent();
                };
                autoDecline();
                break;
            case "wanderingShop":
                wanderingShopEvent();
                break;
            case "forgeTokenMerchant":
                forgeTokenMerchantEvent();
                break;
            case "enemy":
                dungeon.status.event = true;
                choices = `
                    <div class="decision-panel">
                        <button id="choice1" data-i18n="engage">${t('engage')}</button>
                        <button id="choice2" data-i18n="flee">${t('flee')}</button>
                    </div>`;
                generateRandomEnemy();
                // Ensure name reflects current language and bestiary custom name
                enemy.name = getBaseEnemyName(enemy.id);
                addDungeonLog(t('encountered-enemy', { enemy: getDisplayEnemyName(enemy.id, enemy.name) }), choices);
                // player.inCombat = true;
                document.querySelector("#choice1").onclick = function () {
                    engageBattle();
                }
                document.querySelector("#choice2").onclick = function () {
                    fleeBattle();
                }
                autoConfirm();
                break;
            case "blessing":
                eventRoll = randomizeNum(1, 2);
                if (eventRoll == 1) {
                    dungeon.status.event = true;
                    dungeon.roomEvents.blessingOccurred = true;
                    blessingValidation();
                    let cost = getBlessingCost(player.blessing, player.selectedCurseLevel);
                    choices = `
                        <div class="decision-panel">
                            <button id="choice1">${t('offer')}</button>
                            <button id="choice2">${t('ignore')}</button>
                        </div>`;
                    addDungeonLog(t('statue-of-blessing-offer', { cost: nFormatter(cost), level: player.blessing }), choices);
                    document.querySelector("#choice1").onclick = function () {
                        if (player.gold < cost) {
                            sfxDeny.play();
                            addDungeonLog(t('not-enough-gold'));
                        } else {
                            player.gold -= cost;
                            sfxConfirm.play();
                            statBlessing();
                        }
                        dungeon.status.event = false;
                    }
                    document.querySelector("#choice2").onclick = function () {
                        ignoreEvent();
                    };
                    if (autoBlessings) {
                        autoConfirm();
                    } else {
                        autoDecline();
                    }
                } else {
                    nothingEvent();
                }
                break;
            case "monarch":
                if (dungeon.story.monarchUnlocked) {
                    dungeon.status.event = true;
                    choices = `
                            <div class="decision-panel">
                                <button id="choice1" data-i18n="enter">${t('enter')}</button>
                                <button id="choice2" data-i18n="ignore">${t('ignore')}</button>
                            </div>`;
                    let chamberMessage = t('mysterious-chamber');
                    const depthRewards = typeof getMonarchDepthRewards === 'function'
                        ? getMonarchDepthRewards(dungeon.progress.floor)
                        : null;
                    if (depthRewards && depthRewards.tier > 0) {
                        chamberMessage += `<br>${t('monarch-depth-bonus', {
                            floor: dungeon.progress.floor,
                            heirlooms: depthRewards.extraHeirlooms,
                            stones: depthRewards.refineStones,
                        })}`;
                    }
                    if (depthRewards && depthRewards.nextTierFloor) {
                        chamberMessage += `<br>${t('monarch-depth-next', { floor: depthRewards.nextTierFloor })}`;
                    }
                    addDungeonLog(chamberMessage, choices);
                    document.querySelector("#choice1").onclick = function () {
                        specialBossBattle();
                    }
                    document.querySelector("#choice2").onclick = function () {
                        ignoreEvent();
                    };
                    if (autoMonarch) {
                        autoConfirm();
                    } else {
                        autoDecline();
                    }
                } else {
                    nothingEvent();
                }
                break;
            case "shrine":
                eventRoll = randomizeNum(1, 3);
                if (eventRoll == 1) {
                    dungeon.status.event = true;
                    let healCost = Math.round(player.stats.hpMax * 0.4) + (dungeon.progress.floor * 70);
                    choices = `
                            <div class="decision-panel">
                                <button id="choice1" data-i18n="pray">${t('pray')}</button>
                                <button id="choice2" data-i18n="ignore">${t('ignore')}</button>
                            </div>`;
                    addDungeonLog(t('healing-shrine-offer', { cost: nFormatter(healCost) }), choices);
                    document.querySelector("#choice1").onclick = function () {
                        if (player.gold < healCost) {
                            sfxDeny.play();
                            addDungeonLog(t('not-enough-gold'));
                        } else {
                            player.gold -= healCost;
                            sfxBuff.play();
                            shrineHealing();
                        }
                        dungeon.status.event = false;
                    }
                    document.querySelector("#choice2").onclick = function () {
                        ignoreEvent();
                    };
                    if (autoHeal) {
                        autoConfirm();
                    } else {
                        autoDecline();
                    }
                } else {
                    nothingEvent();
                }
        }
    } else if (dungeon.status.paused && !dungeon.status.event) {
        // Handle resting activities
        processRestingActivities();
    }
}

// ========= Dungeon Choice Events ==========
// Starts the battle
const engageBattle = () => {
    showCombatInfo();
    addCombatLog(t('encountered-enemy', { enemy: getDisplayEnemyName(enemy.id, enemy.name) }));
    startCombat(bgmBattleMain);
    updateDungeonLog();
}

// Mimic encounter
const mimicBattle = (type) => {
    const cursed = type === 'cursedTreasure';
    generateRandomEnemy(cursed ? 'chest' : type);
    if (cursed) {
        // Keep the normal Mimic's attack and affix rules. Persist the guaranteed drop with the fight.
        enemy.condition = type;
        enemy.stats.hpMax = Math.round(enemy.stats.hpMax * (1 + TREASURE_BONUS_HP / 100));
        enemy.stats.hp = enemy.stats.hpMax;
        enemy.rewards.drop = true;
    }
    showCombatInfo();
    addCombatLog(t('encountered-enemy', { enemy: getDisplayEnemyName(enemy.id, enemy.name) }));
    startCombat(bgmBattleMain);
    addDungeonLog(t('encountered-enemy', { enemy: getDisplayEnemyName(enemy.id, enemy.name) }));
}

// boss fight
const guardianBattle = () => {
    generateRandomEnemy("guardian");
    showCombatInfo();
    addCombatLog(t('guardian-blocking-way', { enemy: getDisplayEnemyName(enemy.id, enemy.name) }));
    startCombat(bgmBattleBoss);
    updateDungeonLog();
}

// mysterious chamber fight
const specialBossBattle = () => {
    generateRandomEnemy("sboss");
    showCombatInfo();
    addCombatLog(t('enemy-awoken', { enemy: getDisplayEnemyName(enemy.id, enemy.name) }));
    startCombat(bgmBattleBoss);
    addDungeonLog(t('enemy-awoken', { enemy: getDisplayEnemyName(enemy.id, enemy.name) }));
}

// Flee from the monster
const fleeBattle = () => {
    let eventRoll = randomizeNum(1, 10);
    if (eventRoll <= 9) {
        sfxConfirm.play();
    addDungeonLog(t('flee-success'));
        player.inCombat = false;
        dungeon.status.event = false;
    } else {
    addDungeonLog(t('flee-failure'));
        showCombatInfo();
    addCombatLog(t('encountered-enemy', { enemy: getDisplayEnemyName(enemy.id, enemy.name) }));
        startCombat(bgmBattleMain);
    addCombatLog(t('flee-failure'));
    }
}

// Chest event randomizer
const isGoldOnlyFloor = () => {
    return dungeon.progress.floor === 1 || dungeon.progress.stairsFloor === dungeon.progress.floor;
}

const chestEvent = () => {
    sfxConfirm.play();
    let eventRoll = randomizeNum(1, 4);
    if (eventRoll == 1) {
        mimicBattle("chest");
    } else if (eventRoll == 2) {
        let loot;
        if (isGoldOnlyFloor()) {
            goldDrop();
        } else {
            loot = createEquipmentPrint("dungeon");
            if (typeof rollRefineStoneDrop === 'function') {
                rollRefineStoneDrop('chest');
            }
        }
        dungeon.status.event = false;
        if (loot && loot.item && !loot.autoSold && loot.item.rarity === 'Heirloom') {
            saveData({ forceNative: true });
        }
    } else if (eventRoll == 3) {
        goldDrop();
        dungeon.status.event = false;
    } else {
    addDungeonLog(t('chest-empty'));
        dungeon.status.event = false;
    }
}

// Calculates Gold Drop
const goldDrop = (goldValue = applyForgeMembershipGoldBonus(randomizeNum(45, 425) * dungeon.progress.floor)) => {
    sfxSell.play();
    addDungeonLog(t('gold-found', { gold: nFormatter(goldValue) }));
    player.gold += goldValue;
    if (typeof recordRunGoldEarned === 'function') {
        recordRunGoldEarned(goldValue);
    }
    playerLoadStats();
}

const isEmberbrookOpen = () => dungeon.status.event && currentEvent === 'emberbrook';
const isIronhavenOpen = () => dungeon.status.event && currentEvent === 'ironhaven';
const isVillageOpen = () => isEmberbrookOpen() || isIronhavenOpen();
const getVillageRestKey = () => isIronhavenOpen() ? 'ironhavenRested' : 'emberbrookRested';

const getEmberbrookOffer = () => {
    const offer = dungeon.specialEvents.emberbrookOffer;
    const item = offer && offer.item;
    if (!item || !Number.isSafeInteger(offer.cost) || offer.cost <= 0
        || !['Rare', 'Epic', 'Legendary', 'Heirloom'].includes(item.rarity)
        || !equipmentIcon(item.category) || !Number.isFinite(item.lvl) || !Number.isFinite(item.tier)
        || !Array.isArray(item.stats) || !item.stats.every(stat => stat && typeof stat === 'object'
            && Object.entries(stat).every(([key, value]) => EQUIPMENT_STAT_DISPLAY_ORDER.includes(key) && Number.isFinite(value)))) {
        return null;
    }
    return offer;
};

const renderEmberbrookGold = amount => `<i class="fas fa-coins" style="color: #FFD700;" aria-hidden="true"></i>${nFormatter(amount)}<span class="sr-only"> ${t('gold')}</span>`;

const getEmberbrookRestBuff = () => {
    initializeFloorBuffs();
    return Math.max(0, Math.min(EMBERBROOK_REST_ATK_BONUS, MAX_FLOOR_BUFF - dungeon.floorBuffs.atk));
};

const renderEmberbrookRestBuff = value => `${t('floor-buffs')} · <i class="ra ra-sword" aria-hidden="true"></i> ${t('attack')} +${value}%`;

const getEmberbrookRestState = () => {
    const rested = dungeon.specialEvents[getVillageRestKey()];
    const buff = rested ? 0 : getEmberbrookRestBuff();
    const canHeal = !rested && player.stats.hp < player.stats.hpMax;
    const noBenefit = !canHeal && buff === 0;
    return {
        disabled: rested || noBenefit,
        label: rested ? t('emberbrook-rest-used') : noBenefit ? t('emberbrook-full-health')
            : t('emberbrook-rest', { gold: renderEmberbrookGold(EMBERBROOK_REST_COST) }),
        benefits: [
            canHeal ? `<span class="emberbrook-benefit"><i class="fas fa-heart" aria-hidden="true"></i> ${t('emberbrook-rest-heal')}</span>` : '',
            buff > 0 ? `<span class="emberbrook-benefit"><i class="ra ra-sword" aria-hidden="true"></i> ${t('emberbrook-rest-floor-atk', { value: buff })}</span>` : '',
        ].join(''),
    };
};

const refreshEmberbrookRestButton = () => {
    if (!isVillageOpen()) return;
    const button = document.querySelector('#emberbrook-rest');
    if (!button) return;
    const { disabled, label, benefits } = getEmberbrookRestState();
    button.disabled = disabled;
    button.innerHTML = label;
    const preview = document.querySelector('#emberbrook-rest-benefits');
    if (preview) {
        preview.innerHTML = benefits;
        preview.hidden = !benefits;
    }
};

const renderVillage = () => {
    const ironhaven = isIronhavenOpen();
    const rest = getEmberbrookRestState();
    const offer = ironhaven ? null : getEmberbrookOffer();
    const item = offer && offer.item;
    const preview = item ? renderEquipmentDropPanel(item, equipmentIcon(item.category)) : '';
    return `<section class="emberbrook-panel" aria-labelledby="emberbrook-title">
        <header class="emberbrook-banner${ironhaven ? ' ironhaven-banner' : ''}"><h2 id="emberbrook-title">${ironhaven ? 'Ironhaven' : 'Emberbrook'}</h2></header>
        <div class="emberbrook-services">
            <p>${t(ironhaven ? 'ironhaven-arrival' : 'emberbrook-arrival')}</p>
            <div class="emberbrook-service">
                <h3><i class="fas fa-bed" aria-hidden="true"></i> ${t('emberbrook-inn')}</h3>
                <div id="emberbrook-rest-benefits" ${rest.benefits ? '' : 'hidden'}>${rest.benefits}</div>
                <button id="emberbrook-rest" type="button" aria-describedby="emberbrook-rest-benefits" ${rest.disabled ? 'disabled' : ''}>${rest.label}</button>
            </div>
            ${ironhaven ? renderIronhavenAlchemist() : `<div class="emberbrook-service">
                <h3><i class="fas fa-store" aria-hidden="true"></i> ${t('emberbrook-market')}</h3>
                ${preview}
                <button id="emberbrook-buy" type="button" ${offer ? `title="${offer.cost}"` : 'disabled'}>${offer
                    ? t('emberbrook-buy', { gold: renderEmberbrookGold(offer.cost) })
                    : t('emberbrook-market-empty')}</button>
            </div>`}
            <button id="emberbrook-leave" type="button">${t('emberbrook-leave')} <span aria-hidden="true">&rarr;</span></button>
        </div>
    </section>`;
};

const restAtVillage = () => {
    if (!isVillageOpen()) return;
    const restKey = getVillageRestKey();
    if (dungeon.specialEvents[restKey]) return;
    const healed = player.stats.hpMax - player.stats.hp;
    const buff = getEmberbrookRestBuff();
    if (healed <= 0 && buff === 0) return;
    if (player.gold < EMBERBROOK_REST_COST) {
        sfxDeny.play();
        addDungeonLog(t('not-enough-gold'));
        return;
    }
    player.gold -= EMBERBROOK_REST_COST;
    player.stats.hp = player.stats.hpMax;
    dungeon.specialEvents[restKey] = true;
    if (buff > 0) applyFloorBuff('atk', buff);
    sfxBuff.play();
    playerLoadStats();
    const messages = [];
    if (healed > 0) messages.push(t('emberbrook-rested', { hp: nFormatter(healed) }));
    if (buff > 0) messages.push(renderEmberbrookRestBuff(buff));
    addDungeonLog(messages.join('<br>'));
    saveData({ forceNative: true });
};

const buyAtEmberbrook = () => {
    if (!isEmberbrookOpen()) return;
    const offer = getEmberbrookOffer();
    if (!offer) return;
    const { item, cost } = offer;
    if (player.gold < cost || (!hasEmptyEquipmentSlotFor(item) && inventoryItemCount() >= getMaxInventoryItems())) {
        sfxDeny.play();
        addDungeonLog(t(player.gold < cost ? 'not-enough-gold' : 'inventory-full'));
        return;
    }
    player.gold -= cost;
    dungeon.specialEvents.emberbrookOffer = null;
    dungeon.specialEvents.emberbrookBought = true;
    sfxSell.play();
    item.icon = equipmentIcon(item.category);
    receiveEquipment(item, { forceNative: true });
    const itemLabel = `<span class="${item.rarity}">${equipmentDisplayLabel(item)}</span>`;
    addDungeonLog(t('emberbrook-bought', { item: itemLabel, gold: renderEmberbrookGold(cost) }));
};

const getIronhavenBombCost = curseLevel => IRONHAVEN_BOMB_BASE_COST * Math.pow(2, clampCurseLevel(curseLevel) - MIN_CURSE_LEVEL);

const renderIronhavenAlchemist = () => {
    const sold = dungeon.specialEvents.ironhavenBombState !== 0;
    const price = renderEmberbrookGold(getIronhavenBombCost(player.selectedCurseLevel));
    return `<div class="emberbrook-service">
        <h3><i class="fas fa-flask" aria-hidden="true"></i> ${t('ironhaven-alchemist')}</h3>
        <div class="primary-panel ironhaven-stock">
            <strong><i class="fas fa-bomb" aria-hidden="true"></i> ${t('ironhaven-bomb')}</strong>
            <p>${t('ironhaven-bomb-effect', { percent: IRONHAVEN_BOMB_DAMAGE_PERCENT })}</p>
        </div>
        <button id="ironhaven-buy" type="button" ${sold ? 'disabled' : ''}>${sold ? t('ironhaven-bomb-sold') : t('ironhaven-bomb-buy', { gold: price })}</button>
    </div>`;
};

const buyIronhavenBomb = () => {
    if (!isIronhavenOpen() || dungeon.specialEvents.ironhavenBombState !== 0) return;
    const cost = getIronhavenBombCost(player.selectedCurseLevel);
    if (player.gold < cost) {
        sfxDeny.play();
        addDungeonLog(t('not-enough-gold'));
        return;
    }
    player.gold -= cost;
    dungeon.specialEvents.ironhavenBombState = 1;
    sfxSell.play();
    playerLoadStats();
    addDungeonLog(t('ironhaven-bomb-bought', { gold: renderEmberbrookGold(cost) }));
    saveData({ forceNative: true });
};

const leaveVillage = () => {
    if (!isVillageOpen()) return;
    if (isIronhavenOpen()) {
        dungeon.specialEvents.ironhavenVisited = true;
    } else {
        dungeon.specialEvents.emberbrookVisited = true;
        dungeon.specialEvents.emberbrookOffer = null;
    }
    dungeon.status.event = false;
    currentEvent = null;
    lastDungeonEventTimestamp = Date.now();
    setVillageMusic(false);
    sfxConfirm.play();
    if (dungeon.status.paused) {
        updateRestingDisplay();
    } else {
        dungeonAction.textContent = t('exploring');
    }
    saveData();
    updateDungeonLog();
};

const autoVisitVillage = () => {
    if (!autoMode || !autoEngage || autoStopVillage) return false;
    leaveVillage();
    return true;
};

const openVillage = event => {
    dungeon.status.event = true;
    currentEvent = event;
    if (autoMode && autoStopVillage) {
        setAutoModeEnabled(false);
        if (!dungeon.status.paused) dungeonStartPause();
    } else if (autoVisitVillage()) return;
    setVillageMusic(true);
    saveData();
    updateDungeonLog();
};

const emberbrookEvent = () => {
    const state = dungeon.specialEvents;
    if (!state.emberbrookBought && !getEmberbrookOffer()) {
        const itemLevel = getWanderingShopItemLevel();
        state.emberbrookOffer = {
            cost: getWanderingShopCost(itemLevel),
            item: createEquipment(false, {
                allowCompanionCharm: false,
                minRarity: WANDERING_SHOP_MIN_RARITY,
                forcedLevel: itemLevel,
            }),
        };
    }
    openVillage('emberbrook');
};

const wanderingShopEvent = () => {
    dungeon.status.event = true;
    ensureSpecialEventsState();
    dungeon.specialEvents.floor8WanderingShopVisited = true;
    const itemLevel = getWanderingShopItemLevel();
    const cost = getWanderingShopCost(itemLevel);
    const choices = `
        <div class="decision-panel">
            <button id="choice1" data-i18n="buy">${t('buy')}</button>
            <button id="choice2" data-i18n="ignore">${t('ignore')}</button>
        </div>`;
    addDungeonLog(t('wandering-shop-offer', { cost: nFormatter(cost), rarity: t(WANDERING_SHOP_MIN_RARITY.toLowerCase()) }), choices);
    document.querySelector("#choice1").onclick = function () {
        if (player.gold < cost) {
            sfxDeny.play();
            addDungeonLog(t('not-enough-gold'));
            dungeon.status.event = false;
            currentEvent = null;
            return;
        }
        player.gold -= cost;
        sfxSell.play();
        addDungeonLog(t('wandering-shop-purchase', { gold: nFormatter(cost) }));
        createEquipmentPrint("dungeon", {
            allowCompanionCharm: false,
            minRarity: WANDERING_SHOP_MIN_RARITY,
            forcedLevel: itemLevel,
            messageKey: 'wandering-shop-item-received',
        });
        playerLoadStats();
        dungeon.status.event = false;
        currentEvent = null;
        saveData({ forceNative: true });
    };
    document.querySelector("#choice2").onclick = function () {
        ignoreEvent();
    };
    autoConfirm();
};

const isForgeTokenMerchantOpen = () => dungeon.status.event && currentEvent === 'forgeTokenMerchant';

const openForgeTokenOffer = tokenCount => {
    currentEvent = 'forgeTokenMerchant';
    dungeon.status.event = true;
    dungeon.status.forgeTokenOffer = tokenCount;
};

const forgeTokenMerchantMessage = (action, tokenCount) => {
    const keySuffix = tokenCount > 1 ? '-multiple' : '';
    const cost = FORGE_TOKEN_MERCHANT_COST * tokenCount;
    const costMarkup = `<i class='fas fa-coins' style='color: #FFD700;'></i><span class='Common'>${nFormatter(cost)}</span>`;
    return t(`forge-token-merchant-${action}${keySuffix}`, { cost: costMarkup, count: tokenCount });
};

const forgeTokenOfferLog = () =>
    `<span class='Legendary'>${forgeTokenMerchantMessage('offer', dungeon.status.forgeTokenOffer)}</span>`;

const forgeTokenMerchantEvent = () => {
    ensureSpecialEventsState();
    dungeon.specialEvents.floor13ForgeTokenMerchantVisited = true;
    openForgeTokenOffer(getForgeTokenMerchantTokenCount());
    addDungeonLog(forgeTokenOfferLog());
    saveData({ forceNative: true });
    autoConfirm();
};

const resolveForgeTokenMerchant = buy => {
    if (!isForgeTokenMerchantOpen()) return;
    const tokenCount = dungeon.status.forgeTokenOffer;
    delete dungeon.status.forgeTokenOffer;
    if (!buy || forgeUnlocked) {
        ignoreEvent();
    } else {
        dungeon.status.event = false;
        currentEvent = null;
        const cost = FORGE_TOKEN_MERCHANT_COST * tokenCount;
        if (player.gold < cost) {
            sfxDeny.play();
            addDungeonLog(t('not-enough-gold'));
        } else {
            if (typeof ensureForgeTokenInventory === 'function') {
                ensureForgeTokenInventory();
            } else if (!Number.isFinite(Number(player.inventory.forgeTokens))) {
                player.inventory.forgeTokens = 0;
            }
            player.gold -= cost;
            player.inventory.forgeTokens += tokenCount;
            sfxSell.play();
            addDungeonLog(forgeTokenMerchantMessage('purchase', tokenCount));
            playerLoadStats();
        }
    }
    saveData({ forceNative: true });
};

// Non choices dungeon event messages
const nothingEvent = () => {
    let eventRoll = randomizeNum(1, 5);
    if (eventRoll == 1) {
    addDungeonLog(t('explored-found-nothing'));
    } else if (eventRoll == 2) {
    addDungeonLog(t('found-empty-chest'));
    } else if (eventRoll == 3) {
    addDungeonLog(t('found-monster-corpse'));
    } else if (eventRoll == 4) {
    addDungeonLog(t('found-corpse'));
    } else if (eventRoll == 5) {
    addDungeonLog(t('nothing-here'));
    }
}

// Random stat buff
const statBlessing = () => {
    sfxBuff.play();
    let stats = ["hp", "atk", "def", "atkSpd", "vamp", "critRate", "critDmg", "dodge", "luck"];
    let buff = stats[Math.floor(Math.random() * stats.length)];
    let value;
    switch (buff) {
        case "hp":
            value = 10;
            player.bonusStats.hp += value;
            break;
        case "atk":
            value = 8;
            player.bonusStats.atk += value;
            break;
        case "def":
            value = 8;
            player.bonusStats.def += value;
            break;
        case "atkSpd":
            value = 3;
            player.bonusStats.atkSpd += value;
            break;
        case "vamp":
            value = 0.5;
            player.bonusStats.vamp += value;
            break;
        case "critRate":
            value = 1;
            player.bonusStats.critRate += value;
            break;
        case "critDmg":
            value = 6;
            player.bonusStats.critDmg += value;
            break;
        case "dodge":
            value = 0.3;
            player.bonusStats.dodge += value;
            break;
        case "luck":
            value = 1;
            player.bonusStats.luck += value;
            break;
    }
    addDungeonLog(t('blessing-gain', {
        value,
        stat: formatEquipmentStatLabel(buff),
        old: player.blessing,
        new: player.blessing + 1,
    }));
    blessingUp();
    playerLoadStats();
}

// Shrine healing offering
const shrineHealing = () => {
    let healAmount = Math.round(player.stats.hpMax * (0.25 + Math.random() * 0.5)); // 25-75% healing
    let actualHeal = Math.min(healAmount, player.stats.hpMax - player.stats.hp);
    
    if (actualHeal > 0) {
        player.stats.hp += actualHeal;
    addDungeonLog(t('divine-light-heals', { hp: actualHeal }));
    }
    let buffRoll = randomizeNum(1, 3);
    if (buffRoll == 1) {
        applyFloorBuff("atkSpd", 2);
    addDungeonLog(t('reflexes-sharpen'));
    } else if (buffRoll == 2) {
        applyFloorBuff("atk", 5);
    addDungeonLog(t('weapons-glow'));
    } else {
        applyFloorBuff("def", 3);
    addDungeonLog(t('armor-fortifies'));
    }
    
    playerLoadStats();
}

// Ignore event and proceed exploring
const ignoreEvent = () => {
    sfxConfirm.play();
    if (currentEvent === "nextroom") {
        if (dungeon.nothingBias < 40) {
            dungeon.nothingBias++;
        }
    }
    if (currentEvent === "monarch") {
        ensureSpecialEventsState();
        dungeon.specialEvents.monarchIgnoredFloor = dungeon.progress.floor;
    }
    dungeon.status.event = false;
    currentEvent = null;
    addDungeonLog(t('ignored-move-on'));
}

// Increase room or floor accordingly
const incrementRoom = (options) => {
    dungeon.progress.room++;
    dungeon.action = 0;
    resetRoomEvents();
    loadDungeonProgress(options);
}

// Increases player total blessing
const blessingUp = () => {
    blessingValidation();
    player.blessing++;
}

// Validates whether blessing exists or not
const blessingValidation = () => {
    if (player.blessing == undefined) {
        player.blessing = 1;
    }
}

// ========= Floor Buff System ==========
// Initialize floor buffs if they don't exist
const initializeFloorBuffs = () => {
    if (dungeon.floorBuffs == undefined) {
        dungeon.floorBuffs = {
            atk: 0,
            def: 0,
            atkSpd: 0,
            currentFloor: dungeon.progress.floor,
        };
    }
}

// Apply a temporary floor buff
const applyFloorBuff = (statType, value) => {
    initializeFloorBuffs();
    dungeon.floorBuffs[statType] += value;
    if (dungeon.floorBuffs[statType] > MAX_FLOOR_BUFF) {
        dungeon.floorBuffs[statType] = MAX_FLOOR_BUFF;
    }
    dungeon.floorBuffs.currentFloor = dungeon.progress.floor;
}

// Clear floor buffs when advancing to next floor
const clearFloorBuffs = () => {
    initializeFloorBuffs();
    if (dungeon.floorBuffs.currentFloor < dungeon.progress.floor) {
        let hadBuffs = dungeon.floorBuffs.atk > 0 || dungeon.floorBuffs.def > 0 || dungeon.floorBuffs.atkSpd > 0;
        
        if (hadBuffs) {
            addDungeonLog(t('shrine-blessings-fade'));
        }
        
        if (dungeon.floorBuffs.altarCost) setAltarCost(0);
        dungeon.floorBuffs.atk = 0;
        dungeon.floorBuffs.def = 0;
        dungeon.floorBuffs.atkSpd = 0;
        dungeon.floorBuffs.currentFloor = dungeon.progress.floor;
        playerLoadStats();
    }
}

// ========= Dungeon Backlog ==========
// Displays every dungeon activity
const updateDungeonLog = (choices, isNewEntry) => {
    let dungeonLog = document.querySelector("#dungeonLog");
    const showVillage = isVillageOpen();
    if (showVillage) choices = renderVillage();
    const showAltar = dungeon.status.event && currentEvent === 'bloodAltar';
    if (showAltar) choices = renderBloodAltar();
    const showTreasure = dungeon.status.event && currentEvent === 'cursedTreasure';
    if (showTreasure) choices = renderCursedTreasure();
    const showMerchant = isForgeTokenMerchantOpen();
    if (showMerchant) choices = `
        <div class="decision-panel">
            <button id="choice1" data-i18n="buy">${t('buy')}</button>
            <button id="choice2" data-i18n="ignore">${t('ignore')}</button>
        </div>`;
    dungeonLog.innerHTML = "";

    // Determine log flow direction (default: bottom)
    const logFlow = (localStorage.getItem('logFlow') || 'bottom');
    const recent = dungeon.backlog.slice(-DUNGEON_BACKLOG_LIMIT);
    const messages = (logFlow === 'top') ? [...recent].reverse() : recent;
    const newestIndex = (logFlow === 'top') ? 0 : messages.length - 1;

    // Display the recent dungeon logs in the chosen order
    messages.forEach((message, index) => {
        let logElement = document.createElement("p");
        logElement.innerHTML = message;
        if (isNewEntry && index === newestIndex) {
            logElement.className = 'log-entry-new';
        }
        dungeonLog.appendChild(logElement);
    });

    // If the event has choices, display it
    if (typeof choices !== 'undefined') {
        let eventChoices = document.createElement("div");
        eventChoices.innerHTML = choices;
        if (isNewEntry) {
            eventChoices.className = 'log-entry-new';
        }
        if (logFlow === 'top') {
            // Insert choices right after the newest log (which is the first child)
            if (dungeonLog.firstChild) {
                dungeonLog.insertBefore(eventChoices, dungeonLog.children[1] || null);
            } else {
                dungeonLog.appendChild(eventChoices);
            }
        } else {
            dungeonLog.appendChild(eventChoices);
        }
    }

    // Adjust scroll position based on flow
    if (logFlow === 'top') {
        dungeonLog.scrollTop = 0;
    } else {
        dungeonLog.scrollTop = dungeonLog.scrollHeight;
    }

    bindDungeonSellButtons();
    if (showMerchant) {
        document.querySelector('#choice1').onclick = () => resolveForgeTokenMerchant(true);
        document.querySelector('#choice2').onclick = () => resolveForgeTokenMerchant(false);
    }
    if (showTreasure) {
        const card = document.querySelector('.cursed-treasure');
        card.scrollIntoView({ block: 'nearest' });
        document.querySelector('#treasure-gold').onclick = () => resolveCursedTreasure(false);
        document.querySelector('#treasure-fight').onclick = () => resolveCursedTreasure(true);
    }
    if (showAltar) {
        dungeonLog.querySelectorAll('[data-altar]').forEach(button => {
            button.onclick = () => resolveBloodAltar(Number(button.dataset.altar));
        });
    }
    if (showVillage) {
        const ironhaven = isIronhavenOpen();
        dungeonAction.textContent = ironhaven ? 'Ironhaven' : 'Emberbrook';
        document.querySelector('#emberbrook-rest').onclick = restAtVillage;
        document.querySelector(ironhaven ? '#ironhaven-buy' : '#emberbrook-buy').onclick = ironhaven ? buyIronhavenBomb : buyAtEmberbrook;
        document.querySelector('#emberbrook-leave').onclick = leaveVillage;
    }
}

const appendDungeonLog = message => {
    dungeon.backlog.push(message);
    if (dungeon.backlog.length > DUNGEON_BACKLOG_LIMIT) {
        dungeon.backlog.shift();
    }
};

const addDungeonLog = (message, choices) => {
    appendDungeonLog(message);
    updateDungeonLog(choices, true);
}

const bindDungeonSellButtons = () => {
    const dungeonLog = document.querySelector('#dungeonLog');
    if (!dungeonLog) {
        return;
    }
    const buttons = dungeonLog.querySelectorAll('.dungeon-sell-button');
    buttons.forEach((button) => {
        if (button.dataset.bound === 'true') {
            return;
        }
        button.dataset.bound = 'true';
        button.onclick = () => sellDungeonLoot(button);
    });
};

const markDungeonLootSold = (lootId) => {
    if (!lootId || !Array.isArray(dungeon.backlog)) {
        return;
    }
    const marker = `data-loot-id="${lootId}"`;
    const soldClass = 'dungeon-sell-button--used';
    for (let i = dungeon.backlog.length - 1; i >= 0; i--) {
        const entry = dungeon.backlog[i];
        if (typeof entry === 'string' && entry.includes(marker) && !entry.includes(`${marker} disabled`)) {
            let updated = entry.replace(marker, `${marker} disabled`);
            if (updated.includes('class="dungeon-sell-button"') && !updated.includes(soldClass)) {
                updated = updated.replace('class="dungeon-sell-button"', `class="dungeon-sell-button ${soldClass}"`);
            }
            dungeon.backlog[i] = updated;
            return;
        }
    }
};

const sellDungeonLoot = (button) => {
    if (!button || button.disabled) {
        return;
    }
    const { placement, index, serialized, value, lootId } = button.dataset;
    const serializedItem = serialized ? decodeURIComponent(serialized) : '';
    const goldValue = Number(value);
    let removed = false;

    if (placement === 'inventory' && player && player.inventory && Array.isArray(player.inventory.equipment)) {
        const targetIndex = Number(index);
        if (Number.isInteger(targetIndex) && player.inventory.equipment[targetIndex] === serializedItem) {
            player.inventory.equipment.splice(targetIndex, 1);
            removed = true;
        } else {
            const fallbackIndex = player.inventory.equipment.lastIndexOf(serializedItem);
            if (fallbackIndex >= 0) {
                player.inventory.equipment.splice(fallbackIndex, 1);
                removed = true;
            }
        }
    } else if (placement === 'equipped' && player && Array.isArray(player.equipped)) {
        const targetIndex = Number(index);
        if (Number.isInteger(targetIndex)) {
            const equippedItem = player.equipped[targetIndex];
            if (equippedItem && JSON.stringify(equippedItem) === serializedItem) {
                player.equipped.splice(targetIndex, 1);
                removed = true;
            }
        }
        if (!removed) {
            const fallbackIndex = player.equipped.findIndex((item) => JSON.stringify(item) === serializedItem);
            if (fallbackIndex >= 0) {
                player.equipped.splice(fallbackIndex, 1);
                removed = true;
            }
        }
    } else if (placement === 'companionCharm' && player && player.companionCharm) {
        if (JSON.stringify(player.companionCharm) === serializedItem) {
            player.companionCharm = null;
            removed = true;
        }
    }

    if (!removed) {
        console.warn('Unable to locate dungeon loot for sale.');
        return;
    }

    const payout = Number.isFinite(goldValue) ? goldValue : 0;
    player.gold += payout;
    if (typeof recordRunGoldEarned === 'function') {
        recordRunGoldEarned(payout);
    }
    sfxSell.play();
    markDungeonLootSold(lootId);
    button.disabled = true;
    button.classList.add('dungeon-sell-button--used');

    playerLoadStats();
    if (typeof updateCompanionUI === 'function') {
        updateCompanionUI();
    }
    saveData();
};

// Clear the dungeon log without disrupting active choices
const clearDungeonLog = () => {
    let storedChoiceContainer = null;
    let preservedLogEntry = null;
    const dungeonLogElement = document.querySelector('#dungeonLog');
    if (isForgeTokenMerchantOpen()) {
        preservedLogEntry = forgeTokenOfferLog();
    } else if (dungeonLogElement) {
        const activeChoiceButton = dungeonLogElement.querySelector('#choice1, #choice2, #choice3, #choice4');
        if (activeChoiceButton) {
            storedChoiceContainer = activeChoiceButton.parentElement;
            if (storedChoiceContainer && storedChoiceContainer.parentElement) {
                storedChoiceContainer.parentElement.removeChild(storedChoiceContainer);
            }

            if (dungeon.backlog.length > 0) {
                preservedLogEntry = dungeon.backlog[dungeon.backlog.length - 1];
            }
        }
    }

    dungeon.backlog.length = 0;
    if (preservedLogEntry !== null) {
        dungeon.backlog.push(preservedLogEntry);
    }
    updateDungeonLog();

    if (storedChoiceContainer && dungeonLogElement) {
        const logFlow = (localStorage.getItem('logFlow') || 'bottom');
        if (logFlow === 'top') {
            dungeonLogElement.insertBefore(storedChoiceContainer, dungeonLogElement.firstChild);
            dungeonLogElement.scrollTop = 0;
        } else {
            dungeonLogElement.appendChild(storedChoiceContainer);
            dungeonLogElement.scrollTop = dungeonLogElement.scrollHeight;
        }
    }

    saveData();
}

// ========= Resting System ==========
// Process all resting activities while paused
const processRestingActivities = () => {
    if (player.inCombat) return;
    
    dungeon.resting.duration++;

    // Passive health regeneration (percentage based)
    if (player.stats.hp < player.stats.hpMax) {
        const regenAmount = applyForgeMembershipRestingRecoveryBonus(player.stats.hpMax * (dungeon.resting.healthRegenRate / 100));
        player.stats.hp = Math.min(player.stats.hpMax, player.stats.hp + regenAmount);
    }

    // Temporary resting bonus generation
    if (dungeon.resting.duration % 120 === 0) { // Every 2 minutes
        generateRestingBonus();
    }

    // Update resting bonus duration
    if (dungeon.resting.restingBonusActive) {
        dungeon.resting.restingBonusDuration--;
        if (dungeon.resting.restingBonusDuration <= 0) {
            expireRestingBonus();
        }
    }

    updateRestingDisplay();
    playerLoadStats();
}

// Update the resting display
const updateRestingDisplay = () => {
    let restingMessage = t('resting');
    
    if (dungeon.resting.duration > 0) {
        const minutes = Math.floor(dungeon.resting.duration / 60);
        const seconds = dungeon.resting.duration % 60;
        restingMessage += ` (${minutes}:${seconds.toString().padStart(2, '0')})`;
    }
    
    // Add active bonus indicator
    if (dungeon.resting.restingBonusActive) {
        restingMessage += ` <span style="color: #FFD700;">✨</span>`;
    }
    
    // Add health regen indicator
    if (player.stats.hp < player.stats.hpMax) {
        restingMessage += ` <span style="color: #4CAF50;">❤️</span>`;
    }

    dungeonAction.innerHTML = restingMessage + "...";
}

// Generate temporary resting bonuses
const generateRestingBonus = () => {
    if (dungeon.resting.restingBonusActive) return; // Already have an active bonus
    
    const bonusTypes = ["focus", "vitality", "serenity"];
    const selectedType = bonusTypes[Math.floor(Math.random() * bonusTypes.length)];
    
    dungeon.resting.restingBonusActive = true;
    dungeon.resting.restingBonusType = selectedType;
    dungeon.resting.restingBonusDuration = 300; // 5 minutes
    
    switch (selectedType) {
        case "focus":
            dungeon.resting.restingBonusValue = 10;
            applyFloorBuff("atkSpd", 10);
            addDungeonLog(t('resting-bonus-focus'));
            break;
        case "vitality":
            dungeon.resting.restingBonusValue = 15;
            applyFloorBuff("atk", 15);
            addDungeonLog(t('resting-bonus-vitality'));
            break;
        case "serenity":
            dungeon.resting.restingBonusValue = 12;
            applyFloorBuff("def", 12);
            addDungeonLog(t('resting-bonus-serenity'));
            break;
    }
}

// Expire resting bonus
const expireRestingBonus = () => {    
    dungeon.resting.restingBonusActive = false;
    dungeon.resting.restingBonusType = null;
    dungeon.resting.restingBonusValue = 0;
    dungeon.resting.restingBonusDuration = 0;
}
