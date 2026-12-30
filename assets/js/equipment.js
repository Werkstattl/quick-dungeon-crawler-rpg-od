const COMPANION_CHARM_SLOT_KEY = 'companionCharm';
const COMPANION_CHARM_DROP_CHANCE = 0.05;
const COMPANION_CHARM_STAT_KEYS = ['atk', 'atkSpd', 'critRate', 'critDmg'];
// Charm stats that buff the player instead of the companion.
const COMPANION_CHARM_PLAYER_STAT_KEYS = ['vamp', 'luck', 'fasterRun'];
const COMPANION_CHARM_STAT_POOL = ['atk', 'atk', 'atkSpd', 'critRate', 'critDmg', 'vamp', 'luck', 'fasterRun'];
const EQUIPMENT_RARITY_ORDER = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Heirloom"];
const EQUIPMENT_SPECIAL_BONUS_CHANCE = 0.25;
const EQUIPMENT_SPECIAL_BONUSES = Object.freeze({
    Plate: { key: 'hitRecoil', min: 4, max: 12 },
    Chain: { key: 'criticalDefense', min: 20, max: 50 },
    Leather: { key: 'evasionHeal', min: 1, max: 3 },
    Tower: { key: 'blockChance', min: 8, max: 20 },
    Kite: { key: 'deflection', min: 5, max: 15 },
    Buckler: { key: 'riposte', min: 10, max: 30 },
    'Great Helm': { key: 'lastStand', min: 10, max: 25 },
    'Horned Helm': { key: 'openingStrike', min: 15, max: 40 },
});

const getEquipmentSpecialBonus = (equipment) => {
    if (!equipment || !Number.isInteger(equipment.specialBonus)) {
        return null;
    }
    const bonus = EQUIPMENT_SPECIAL_BONUSES[equipment.baseCategory || equipment.category];
    const value = equipment.specialBonus;
    // Leather used to roll up to 6%. Older pieces use the new cap in combat and item details.
    if (bonus === EQUIPMENT_SPECIAL_BONUSES.Leather && value > bonus.max && value <= 6) {
        return { key: bonus.key, value: bonus.max };
    }
    return bonus && value >= bonus.min && value <= bonus.max ? { key: bonus.key, value } : null;
};

// Only new drops and newly forged pieces roll this permanent bonus.
const rollEquipmentSpecialBonus = (equipment) => {
    const bonus = EQUIPMENT_SPECIAL_BONUSES[equipment.category];
    if (bonus && Math.random() < EQUIPMENT_SPECIAL_BONUS_CHANCE) {
        equipment.specialBonus = randomizeNum(bonus.min, bonus.max);
    }
};

const REFINE_MAX_LEVEL = 10;
const REFINE_STAT_BONUS_PER_LEVEL = 0.08;
const REFINE_STONE_COMBAT_DROP_CHANCE = 0.16;
const REFINE_STONE_CHEST_DROP_CHANCE = 0.35;
// Refine levels past REFINE_MAX_LEVEL are only available on max-level items and also cost Guardian Cores.
const ASCENDED_REFINE_STAT_BONUS_PER_LEVEL = 0.02;
const GUARDIAN_CORE_MIN_FLOOR = 20;
const GUARDIAN_CORE_FULL_FLOOR = 45;
const GUARDIAN_CORE_LOW_CURSE_PEAK_CHANCE = 0.05;
const GUARDIAN_CORE_CURSE_10_PEAK_CHANCE = 0.1;
const GUARDIAN_CORE_MAX_PEAK_CHANCE = 0.5;
const GUARDIAN_CORE_MIN_FLOOR_SHARE = 0.4;
// Luck 140 (the stat cap) adds at most +10% relative chance.
const GUARDIAN_CORE_LUCK_DIVISOR = 1400;
const GUARDIAN_CORE_MAX_LUCK = 140;
const BASE_EQUIPMENT_ROLL_FLOOR = 0.5;
const ENDGAME_EQUIPMENT_ROLL_FLOOR_START_TIER = 10;
const ENDGAME_EQUIPMENT_ROLL_FLOOR_STEP = 0.05;
const MAX_EQUIPMENT_ROLL_FLOOR = 0.75;
const ENDGAME_EQUIPMENT_ROLL_CAP_STEP = 0.06;
const MAX_ENDGAME_EQUIPMENT_ROLL_CAP_STEPS = 5;
const BASE_EQUIPMENT_STAT_ROLL_CAPS = Object.freeze({
    atkSpd: 16,
    vamp: 8,
    critRate: 10,
    critDmg: 20,
    dodge: 4,
    fasterRun: 18,
    luck: 8,
});

// Tier 10 keeps the legacy floor. Each endgame tier after it trims another five
// percentage points from the weak end; percentage-stat ceilings scale separately.
const getEquipmentRollFloor = (tier) => {
    const normalizedTier = Number.isFinite(Number(tier)) ? Math.round(Number(tier)) : 1;
    const endgameTierSteps = Math.max(0, normalizedTier - ENDGAME_EQUIPMENT_ROLL_FLOOR_START_TIER);
    return Math.min(
        MAX_EQUIPMENT_ROLL_FLOOR,
        BASE_EQUIPMENT_ROLL_FLOOR + (endgameTierSteps * ENDGAME_EQUIPMENT_ROLL_FLOOR_STEP),
    );
};

const getEquipmentStatRollCap = (statType, tier) => {
    const baseCap = BASE_EQUIPMENT_STAT_ROLL_CAPS[statType];
    if (!baseCap) {
        return null;
    }
    const normalizedTier = Number.isFinite(Number(tier)) ? Math.round(Number(tier)) : 1;
    const endgameTierSteps = Math.min(
        MAX_ENDGAME_EQUIPMENT_ROLL_CAP_STEPS,
        Math.max(0, normalizedTier - ENDGAME_EQUIPMENT_ROLL_FLOOR_START_TIER),
    );
    return Math.round(baseCap * (1 + (endgameTierSteps * ENDGAME_EQUIPMENT_ROLL_CAP_STEP)) * 100) / 100;
};

const EQUIPMENT_SLOT_VERSION = 1;
const EQUIPMENT_SLOT_DEFINITIONS = Object.freeze([
    { key: 'weapon', label: 'Weapon', icon: '<i class="ra ra-crossed-swords"></i>' },
    { key: 'offHand', label: 'Off Hand', icon: '<i class="ra ra-shield"></i>' },
    { key: 'head', label: 'Head', icon: '<i class="ra ra-knight-helmet"></i>' },
    { key: 'body', label: 'Body', icon: '<i class="ra ra-vest"></i>' },
    { key: 'feet', label: 'Feet', icon: '<i class="ra ra-boot-stomp"></i>' },
    { key: 'accessory', label: 'Accessory', icon: '<i class="fas fa-ring"></i>' },
]);
const EQUIPMENT_SLOT_KEYS = EQUIPMENT_SLOT_DEFINITIONS.map((slot) => slot.key);

const getEquipmentSlot = (equipment) => {
    if (!equipment) {
        return null;
    }
    if (equipment.slot === COMPANION_CHARM_SLOT_KEY
        || (equipment.category === 'Charm' && equipment.attribute === 'Companion')) {
        return COMPANION_CHARM_SLOT_KEY;
    }
    if (EQUIPMENT_SLOT_KEYS.includes(equipment.slot)) {
        return equipment.slot;
    }

    const category = equipment.baseCategory || equipment.category;
    const type = equipment.type;
    if (type === 'Weapon' || ['Sword', 'Axe', 'Hammer', 'Dagger', 'Flail', 'Scythe'].includes(category)) {
        return 'weapon';
    }
    if (type === 'Shield' || ['Tower', 'Kite', 'Buckler'].includes(category)) {
        return 'offHand';
    }
    if (type === 'Helmet' || type === 'Mask' || ['Great Helm', 'Horned Helm', 'Mask'].includes(category)) {
        return 'head';
    }
    if (type === 'Armor' || ['Plate', 'Chain', 'Leather'].includes(category)) {
        return 'body';
    }
    if (type === 'Boots' || category === 'Boots') {
        return 'feet';
    }
    if (type === 'Accessory' || ['Ring', 'Amulet', 'Talisman'].includes(category)) {
        return 'accessory';
    }
    return null;
};

const getEquipmentSlotDefinition = (slotKey) => EQUIPMENT_SLOT_DEFINITIONS.find((slot) => slot.key === slotKey) || null;

const getEquippedItemForSlot = (slotKey) => {
    if (!player || !Array.isArray(player.equipped)) {
        return null;
    }
    return player.equipped.find((item) => item && getEquipmentSlot(item) === slotKey) || null;
};

const hasEmptyEquipmentSlotFor = (equipment) => {
    const slotKey = getEquipmentSlot(equipment);
    return Boolean(slotKey && slotKey !== COMPANION_CHARM_SLOT_KEY && !getEquippedItemForSlot(slotKey));
};

const hasCompleteEquipmentLoadout = () => EQUIPMENT_SLOT_KEYS.every((slotKey) => Boolean(getEquippedItemForSlot(slotKey)));

const ensureRefineInventory = () => {
    if (!player) {
        return 0;
    }
    if (typeof player.inventory !== 'object' || player.inventory === null) {
        player.inventory = {
            consumables: [],
            equipment: [],
            refineStones: 0
        };
    }
    if (!Array.isArray(player.inventory.consumables)) {
        player.inventory.consumables = [];
    }
    if (!Array.isArray(player.inventory.equipment)) {
        player.inventory.equipment = [];
    }
    if (!Number.isFinite(Number(player.inventory.refineStones))) {
        player.inventory.refineStones = 0;
    }
    player.inventory.refineStones = Math.max(0, Math.floor(Number(player.inventory.refineStones)));
    if (!Number.isFinite(Number(player.inventory.guardianCores))) {
        player.inventory.guardianCores = 0;
    }
    player.inventory.guardianCores = Math.max(0, Math.floor(Number(player.inventory.guardianCores)));
    return player.inventory.refineStones;
};

const getRefineStoneCount = () => ensureRefineInventory();

const getGuardianCoreCount = () => {
    ensureRefineInventory();
    return player ? player.inventory.guardianCores : 0;
};

const getGuardianCoreDropChance = (floor, curseLevel, luck = 0) => {
    const normalizedFloor = Math.floor(Number(floor));
    if (!Number.isFinite(normalizedFloor) || normalizedFloor < GUARDIAN_CORE_MIN_FLOOR) {
        return 0;
    }
    const curse = clampCurseLevel(curseLevel);
    const peakChance = curse < MAX_STANDARD_CURSE_LEVEL
        ? GUARDIAN_CORE_LOW_CURSE_PEAK_CHANCE
        : GUARDIAN_CORE_CURSE_10_PEAK_CHANCE + ((GUARDIAN_CORE_MAX_PEAK_CHANCE - GUARDIAN_CORE_CURSE_10_PEAK_CHANCE)
            * (curse - MAX_STANDARD_CURSE_LEVEL) / (MAX_CURSE_LEVEL - MAX_STANDARD_CURSE_LEVEL));
    const floorProgress = Math.min(1, (normalizedFloor - GUARDIAN_CORE_MIN_FLOOR)
        / (GUARDIAN_CORE_FULL_FLOOR - GUARDIAN_CORE_MIN_FLOOR));
    const floorShare = GUARDIAN_CORE_MIN_FLOOR_SHARE + ((1 - GUARDIAN_CORE_MIN_FLOOR_SHARE) * floorProgress);
    const normalizedLuck = Math.min(GUARDIAN_CORE_MAX_LUCK, Math.max(0, Number(luck) || 0));
    return peakChance * floorShare * (1 + (normalizedLuck / GUARDIAN_CORE_LUCK_DIVISOR));
};

const grantGuardianCoreDrop = (floor, curseLevel = null, luck = null) => {
    if (!player) {
        return 0;
    }
    const resolvedCurse = curseLevel !== null
        ? curseLevel
        : (typeof dungeon !== 'undefined' && dungeon && dungeon.settings
            ? getCurseLevelFromEnemyScaling(dungeon.settings.enemyScaling)
            : MIN_CURSE_LEVEL);
    const resolvedLuck = luck !== null
        ? luck
        : (player.stats && Number.isFinite(player.stats.luck) ? player.stats.luck : 0);
    if (Math.random() >= getGuardianCoreDropChance(floor, resolvedCurse, resolvedLuck)) {
        return 0;
    }
    const count = 1;
    ensureRefineInventory();
    player.inventory.guardianCores += count;
    if (typeof recordRunGuardianCoresCollected === 'function') {
        recordRunGuardianCoresCollected(count);
    }
    const coreName = typeof t === 'function' ? t('guardian-core') : 'Guardian Core';
    const coreMarkup = `<span class="Legendary"><i class="ra ra-crystal-cluster"></i>${coreName}</span>`;
    if (typeof addCombatLog === 'function') {
        const enemyLabel = typeof enemy !== 'undefined' && enemy ? getDisplayEnemyName(enemy.id, enemy.name) : '';
        addCombatLog(typeof t === 'function'
            ? t('enemy-dropped-refine-stone', { enemy: enemyLabel, item: coreMarkup })
            : `${enemyLabel} dropped ${coreMarkup}.`);
    }
    if (typeof saveData === 'function') {
        saveData();
    }
    return count;
};

const addRefineStones = (amount, source = 'dungeon') => {
    const count = Math.max(1, Math.floor(Number(amount) || 1));
    ensureRefineInventory();
    player.inventory.refineStones += count;
    if (typeof recordRunRefineStonesCollected === 'function') {
        recordRunRefineStonesCollected(count);
    }
    const stoneName = typeof t === 'function' ? t('refine-stone') : 'Refine Stone';
    const formattedCount = count > 1 ? `${count}x ` : '';
    const stoneMarkup = `<span class="Rare"><i class="ra ra-crystal-ball"></i>${formattedCount}${stoneName}</span>`;

    if (source === 'combat' && typeof addCombatLog === 'function') {
        const enemyLabel = typeof enemy !== 'undefined' && enemy ? getDisplayEnemyName(enemy.id, enemy.name) : '';
        const msg = typeof t === 'function'
            ? t('enemy-dropped-refine-stone', { enemy: enemyLabel, item: stoneMarkup })
            : `${enemyLabel} dropped ${stoneMarkup}.`;
        addCombatLog(msg);
    } else if (typeof addDungeonLog === 'function') {
        const msg = typeof t === 'function'
            ? t('you-found-refine-stone', { item: stoneMarkup })
            : `You found ${stoneMarkup}.`;
        addDungeonLog(msg);
    }

    if (typeof updateInventoryItemCount === 'function') {
        updateInventoryItemCount();
    }
    if (typeof saveData === 'function') {
        saveData();
    }
    return count;
};

const rollRefineStoneDrop = (source = 'combat') => {
    const chance = source === 'chest' ? REFINE_STONE_CHEST_DROP_CHANCE : REFINE_STONE_COMBAT_DROP_CHANCE;
    if (Math.random() >= chance) {
        return 0;
    }
    return addRefineStones(1, source);
};

const getEquipmentRefineMaxLevel = (equipment) => (
    Number(equipment && equipment.lvl) >= MAX_EQUIPMENT_LEVEL ? Infinity : REFINE_MAX_LEVEL
);

const getEquipmentRefineLevel = (equipment) => {
    const level = Number(equipment && equipment.refineLevel);
    if (!Number.isFinite(level) || level <= 0) {
        return 0;
    }
    const flooredLevel = Math.floor(level);
    return flooredLevel <= REFINE_MAX_LEVEL
        ? flooredLevel
        : Math.min(getEquipmentRefineMaxLevel(equipment), flooredLevel);
};

const canRefineEquipment = (equipment) => getEquipmentRefineLevel(equipment) < getEquipmentRefineMaxLevel(equipment);

const getEquipmentRefineStatMultiplier = (equipment) => {
    const level = getEquipmentRefineLevel(equipment);
    const standardLevels = Math.min(REFINE_MAX_LEVEL, level);
    return 1
        + (standardLevels * REFINE_STAT_BONUS_PER_LEVEL)
        + ((level - standardLevels) * ASCENDED_REFINE_STAT_BONUS_PER_LEVEL);
};

const equipmentRefinePrefix = (equipment) => {
    const level = getEquipmentRefineLevel(equipment);
    return level > 0 ? `+${level} ` : '';
};

const defaultCompanionCharmStats = () => ({
    atk: 0,
    atkSpd: 0,
    critRate: 0,
    critDmg: 0,
});

const defaultCompanionCharmPlayerStats = () => ({
    vamp: 0,
    luck: 0,
    fasterRun: 0,
});

const isCompanionCharm = (equipment) => Boolean(equipment)
    && (equipment.slot === COMPANION_CHARM_SLOT_KEY
        || (equipment.category === 'Charm' && equipment.attribute === 'Companion'));

const getEquippedCompanionCharm = () => {
    if (!player || !isCompanionCharm(player.companionCharm)) {
        return null;
    }
    return player.companionCharm;
};

const getCompanionCharmBonuses = (equipment = getEquippedCompanionCharm()) => {
    const totals = defaultCompanionCharmStats();
    if (!isCompanionCharm(equipment) || typeof getEquipmentStatTotals !== 'function') {
        return totals;
    }
    const stats = getEquipmentStatTotals(equipment);
    COMPANION_CHARM_STAT_KEYS.forEach((key) => {
        totals[key] = Number(stats[key] || 0);
    });
    return totals;
};

const getCompanionCharmPlayerBonuses = (equipment = getEquippedCompanionCharm()) => {
    const totals = defaultCompanionCharmPlayerStats();
    if (!isCompanionCharm(equipment) || typeof getEquipmentStatTotals !== 'function') {
        return totals;
    }
    const stats = getEquipmentStatTotals(equipment);
    COMPANION_CHARM_PLAYER_STAT_KEYS.forEach((key) => {
        totals[key] = Number(stats[key] || 0);
    });
    return totals;
};

const getCompanionCharmLoopCount = (rarity) => {
    switch (rarity) {
        case 'Common':
        case 'Uncommon':
            return 1;
        case 'Rare':
        case 'Epic':
            return 2;
        case 'Legendary':
        case 'Heirloom':
            return 3;
        default:
            return 1;
    }
};

const EQUIPMENT_RARITY_ROLL_COUNTS = Object.freeze({
    Common: 2,
    Uncommon: 3,
    Rare: 4,
    Epic: 5,
    Legendary: 6,
    Heirloom: 8,
});

const getEquipmentBaseRollCount = (equipment) => {
    if (isCompanionCharm(equipment)) {
        return getCompanionCharmLoopCount(equipment && equipment.rarity);
    }
    return EQUIPMENT_RARITY_ROLL_COUNTS[equipment && equipment.rarity] || 2;
};

const rollCompanionCharmStatValue = (statType, equipment, enemyScaling) => {
    const rarityScaleMap = {
        Common: 0.9,
        Uncommon: 1,
        Rare: 1.15,
        Epic: 1.3,
        Legendary: 1.5,
        Heirloom: 1.8,
    };
    const rarityScale = rarityScaleMap[equipment.rarity] || 1;
    const levelScale = 1 + Math.min(1.2, equipment.lvl / 90) + (Math.max(0, equipment.tier) * 0.08);
    const minimumRollMultiplier = getEquipmentRollFloor(equipment.tier) / BASE_EQUIPMENT_ROLL_FLOOR;
    if (statType === 'atk') {
        return randomizeNum(12 * rarityScale * minimumRollMultiplier, 20 * rarityScale * levelScale);
    }
    if (statType === 'atkSpd') {
        return Math.min(19, randomizeDecimal(1.7 * rarityScale * minimumRollMultiplier, 4.5 * rarityScale * levelScale));
    }
    if (statType === 'critRate') {
        return Math.min(18, randomizeDecimal(1.4 * rarityScale * minimumRollMultiplier, 4.25 * rarityScale * levelScale));
    }
    if (statType === 'critDmg') {
        return Math.min(35, randomizeDecimal(4 * rarityScale * minimumRollMultiplier, 9 * rarityScale * levelScale * enemyScaling));
    }
    if (statType === 'vamp') {
        return Math.min(5, randomizeDecimal(0.4 * rarityScale * minimumRollMultiplier, 1.6 * rarityScale * levelScale));
    }
    if (statType === 'luck') {
        return Math.min(8, randomizeDecimal(0.6 * rarityScale * minimumRollMultiplier, 2.4 * rarityScale * levelScale));
    }
    if (statType === 'fasterRun') {
        return Math.min(6, randomizeDecimal(0.5 * rarityScale * minimumRollMultiplier, 1.8 * rarityScale * levelScale));
    }
    return 0;
};

const getEquipmentStatValueWeight = (statType, companionCharm = false) => {
    if (companionCharm) {
        return {
            atk: 3,
            atkSpd: 20,
            critRate: 22,
            critDmg: 12,
            vamp: 21,
            luck: 21,
            fasterRun: 15,
        }[statType] || 0;
    }
    return {
        hp: 1,
        atk: 2.5,
        def: 2.5,
        atkSpd: 8.33,
        vamp: 20.83,
        critRate: 20.83,
        critDmg: 10.83,
        dodge: 33.33,
        fasterRun: 15,
        luck: 20.83,
    }[statType] || 0;
};

const isFiniteEquipmentStatValue = (value) => typeof value === 'number' && Number.isFinite(value);

const getEquipmentStatEntries = (equipment, statPool) => {
    const allowedKeys = new Set(statPool);
    const entriesByKey = new Map();
    const sourceStats = equipment && Array.isArray(equipment.stats) ? equipment.stats : [];
    sourceStats.forEach((entry) => {
        const statType = entry && Object.keys(entry)[0];
        if (statType && isFiniteEquipmentStatValue(entry[statType]) && allowedKeys.has(statType)) {
            entriesByKey.set(statType, entry);
        }
    });
    return Array.from(entriesByKey.entries());
};

// Older saves only contain aggregated stat values. Give every visible stat one
// roll, then assign the rarity's remaining rolls to the strongest normalized
// value. This cannot recover the original RNG exactly, but reliably recognizes
// obvious stacked stats without creating extra item power.
const inferLegacyEquipmentStatRolls = (equipment, statPool) => {
    const entries = getEquipmentStatEntries(equipment, statPool);
    const rollCounts = {};
    entries.forEach(([statType]) => {
        rollCounts[statType] = 1;
    });

    const targetRollCount = Math.max(entries.length, getEquipmentBaseRollCount(equipment));
    const companionCharm = isCompanionCharm(equipment);
    for (let assigned = entries.length; assigned < targetRollCount && entries.length; assigned += 1) {
        const [strongestStat] = entries.reduce((best, candidate) => {
            const score = Math.abs(Number(candidate[1][candidate[0]]))
                * getEquipmentStatValueWeight(candidate[0], companionCharm)
                / rollCounts[candidate[0]];
            const bestScore = Math.abs(Number(best[1][best[0]]))
                * getEquipmentStatValueWeight(best[0], companionCharm)
                / rollCounts[best[0]];
            return score > bestScore ? candidate : best;
        });
        rollCounts[strongestStat] += 1;
    }
    return rollCounts;
};

const getEquipmentStatRollCounts = (equipment, statPool = getEquipmentRerollStatPool(equipment)) => {
    if (!equipment || !Array.isArray(statPool) || !statPool.length) {
        return {};
    }
    const entries = getEquipmentStatEntries(equipment, statPool);
    const storedRolls = equipment.statRolls;
    const storedRollCount = storedRolls && typeof storedRolls === 'object' && !Array.isArray(storedRolls)
        ? entries.reduce((total, [statType]) => total + (Number(storedRolls[statType]) || 0), 0)
        : 0;
    const maximumPlausibleRollCount = Math.max(entries.length, getEquipmentBaseRollCount(equipment) + 1);
    const hasCompleteStoredRolls = storedRolls && typeof storedRolls === 'object' && !Array.isArray(storedRolls)
        && entries.every(([statType]) => Number.isInteger(storedRolls[statType]) && storedRolls[statType] > 0)
        && storedRollCount >= entries.length
        && storedRollCount <= maximumPlausibleRollCount;
    if (!hasCompleteStoredRolls) {
        return inferLegacyEquipmentStatRolls(equipment, statPool);
    }

    return entries.reduce((rollCounts, [statType]) => {
        rollCounts[statType] = storedRolls[statType];
        return rollCounts;
    }, {});
};

const getEquipmentTotalRollCount = (equipment, statPool = getEquipmentRerollStatPool(equipment)) => Object.values(
    getEquipmentStatRollCounts(equipment, statPool),
).reduce((total, count) => total + count, 0);

const getLockedEquipmentStats = (equipment, lockedStatKeys, statPool) => {
    const requestedKeys = new Set(Array.isArray(lockedStatKeys) ? lockedStatKeys : []);
    const allowedKeys = new Set(statPool);
    const sourceStats = equipment && Array.isArray(equipment.stats) ? equipment.stats : [];
    return sourceStats
        .filter((entry) => {
            const statType = entry && Object.keys(entry)[0];
            return statType
                && isFiniteEquipmentStatValue(entry[statType])
                && requestedKeys.has(statType)
                && allowedKeys.has(statType);
        })
        .map((entry) => ({ ...entry }));
};

const rerollCompanionCharmStats = (equipment, enemyScaling, lockedStatKeys = []) => {
    const baseLoopCount = getCompanionCharmLoopCount(equipment.rarity);
    const fullStatPool = COMPANION_CHARM_STAT_POOL;
    const sourceRollCounts = getEquipmentStatRollCounts(equipment, fullStatPool);
    const sourceStatCount = Object.keys(sourceRollCounts).length;
    const lockedStats = getLockedEquipmentStats(equipment, lockedStatKeys, fullStatPool)
        .slice(0, Math.max(0, sourceStatCount - 1));
    const hasLockedStats = lockedStats.length > 0;
    const lockedKeys = new Set(lockedStats.map((entry) => Object.keys(entry)[0]));
    const statPool = fullStatPool.filter((statType) => !lockedKeys.has(statType));
    equipment.stats = lockedStats;
    equipment.statRolls = lockedStats.reduce((rollCounts, entry) => {
        const statType = Object.keys(entry)[0];
        rollCounts[statType] = sourceRollCounts[statType] || 1;
        return rollCounts;
    }, {});
    let equipmentValue = lockedStats.reduce((total, entry) => {
        const statType = Object.keys(entry)[0];
        return total + (Number(entry[statType]) * getEquipmentStatValueWeight(statType, true));
    }, 0);
    const loopCount = hasLockedStats
        ? Math.max(1, Object.values(sourceRollCounts).reduce((total, count) => total + count, 0)
            - Object.values(equipment.statRolls).reduce((total, count) => total + count, 0))
        : baseLoopCount;

    for (let i = 0; i < loopCount; i++) {
        if (!statPool.length) {
            break;
        }
        const statType = statPool[Math.floor(Math.random() * statPool.length)];
        const statValue = rollCompanionCharmStatValue(statType, equipment, enemyScaling);
        const existingEntry = equipment.stats.find((entry) => Object.keys(entry)[0] === statType);
        if (existingEntry) {
            existingEntry[statType] += statValue;
        } else {
            equipment.stats.push({ [statType]: statValue });
        }
        equipment.statRolls[statType] = (equipment.statRolls[statType] || 0) + 1;

        equipmentValue += statValue * getEquipmentStatValueWeight(statType, true);
    }

    equipment.value = Math.max(10, Math.round(equipmentValue * 2.55));
    equipment.icon = equipmentIcon(equipment.category);
};

const createEquipment = (addToInventory = true, options = {}) => {
    const {
        allowCompanionCharm = true,
        minRarity = null,
        forcedSlot = null,
        forcedLevel = null,
        forcedTier = null,
        forcedStat = null,
    } = options;
    const equipment = {
        category: null,
        attribute: null,
        type: null,
        rarity: null,
        lvl: null,
        tier: null,
        value: null,
        stats: [],
        statRolls: {},
        slot: null,
    };
    const maxLvl = dungeon.progress.floor * dungeon.settings.enemyLvlGap + (dungeon.settings.enemyBaseLvl - 1);
    const minLvl = maxLvl - (dungeon.settings.enemyLvlGap - 1);
    equipment.lvl = forcedLevel === null
        ? clampEquipmentLevel(randomizeNum(minLvl, maxLvl))
        : clampEquipmentLevel(forcedLevel);
    const shouldCreateCompanionCharm = allowCompanionCharm && Math.random() < COMPANION_CHARM_DROP_CHANCE;
    if (shouldCreateCompanionCharm) {
        equipment.attribute = 'Companion';
        equipment.type = 'Companion';
        equipment.category = 'Charm';
        equipment.slot = COMPANION_CHARM_SLOT_KEY;
    } else {
        const emptySlots = player && Array.isArray(player.equipped)
            ? EQUIPMENT_SLOT_KEYS.filter((slotKey) => !getEquippedItemForSlot(slotKey))
            : [];
        const preferEmptySlot = emptySlots.length > 0 && Math.random() < 0.7;
        const slotPool = preferEmptySlot ? emptySlots : EQUIPMENT_SLOT_KEYS;
        const selectedSlot = EQUIPMENT_SLOT_KEYS.includes(forcedSlot)
            ? forcedSlot
            : slotPool[Math.floor(Math.random() * slotPool.length)];
        equipment.slot = selectedSlot;

        if (selectedSlot === 'weapon') {
            equipment.attribute = 'Damage';
            const equipmentCategories = ["Sword", "Axe", "Hammer", "Dagger", "Flail", "Scythe"];
            equipment.category = equipmentCategories[Math.floor(Math.random() * equipmentCategories.length)];
            equipment.type = "Weapon";
        } else if (selectedSlot === 'offHand') {
            equipment.attribute = 'Defense';
            equipment.type = 'Shield';
            const equipmentCategories = ["Tower", "Kite", "Buckler"];
            equipment.category = equipmentCategories[Math.floor(Math.random() * equipmentCategories.length)];
        } else if (selectedSlot === 'head') {
            equipment.attribute = 'Defense';
            equipment.type = Math.random() < 0.75 ? 'Helmet' : 'Mask';
            if (equipment.type === 'Helmet') {
                const equipmentCategories = ["Great Helm", "Horned Helm"];
                equipment.category = equipmentCategories[Math.floor(Math.random() * equipmentCategories.length)];
            } else {
                equipment.category = "Mask";
            }
        } else if (selectedSlot === 'body') {
            equipment.attribute = 'Defense';
            equipment.type = 'Armor';
            const equipmentCategories = ["Plate", "Chain", "Leather"];
            equipment.category = equipmentCategories[Math.floor(Math.random() * equipmentCategories.length)];
        } else if (selectedSlot === 'feet') {
            equipment.attribute = 'Defense';
            equipment.type = 'Boots';
            equipment.category = 'Boots';
        } else if (selectedSlot === 'accessory') {
            equipment.attribute = 'Utility';
            equipment.type = 'Accessory';
            const equipmentCategories = ['Ring', 'Amulet', 'Talisman'];
            equipment.category = equipmentCategories[Math.floor(Math.random() * equipmentCategories.length)];
        }
    }
    const rarityChances = {
        "Common": 0.698,
        "Uncommon": 0.2,
        "Rare": 0.04,
        "Epic": 0.03,
        "Legendary": 0.02,
        "Heirloom": 0.012
    };
    const randomNumber = Math.random();
    let cumulativeChance = 0;
    for (let rarity in rarityChances) {
        cumulativeChance += rarityChances[rarity];
        if (randomNumber <= cumulativeChance) {
            equipment.rarity = rarity;
            break;
        }
    }
    if (minRarity && EQUIPMENT_RARITY_ORDER.includes(minRarity)) {
        const minimumRarityIndex = EQUIPMENT_RARITY_ORDER.indexOf(minRarity);
        const currentRarityIndex = EQUIPMENT_RARITY_ORDER.indexOf(equipment.rarity);
        if (currentRarityIndex >= 0 && currentRarityIndex < minimumRarityIndex) {
            equipment.rarity = minRarity;
        }
    }
    equipment.tier = getEquipmentTierFromEnemyScaling(dungeon.settings.enemyScaling);
    if (forcedTier !== null) {
        equipment.tier = clampEquipmentTier(forcedTier);
    }
    rerollEquipmentStats(equipment, forcedStat);
    rollEquipmentSpecialBonus(equipment);
    if (addToInventory) {
        if (isCompanionCharm(equipment) && !player.companionCharm) {
            player.companionCharm = equipment;
        } else {
            player.inventory.equipment.push(JSON.stringify(equipment));
        }
        saveData();
        showInventory();
        showEquipment();
        if (typeof updateCompanionUI === 'function') {
            updateCompanionUI();
        }
    }
    return equipment;
}

const receiveEquipment = (equipment, { forceNative = false } = {}) => {
    if (isCompanionCharm(equipment)) {
        if (!player.companionCharm) {
            player.companionCharm = equipment;
        } else {
            player.inventory.equipment.push(JSON.stringify(equipment));
        }
        saveData({ forceNative });
        playerLoadStats();
        if (typeof updateCompanionUI === 'function') {
            updateCompanionUI();
        }
        return;
    }
    const slotKey = getEquipmentSlot(equipment);
    if (slotKey) {
        equipment.slot = slotKey;
    }
    if (hasEmptyEquipmentSlotFor(equipment)) {
        player.equipped.push(equipment);
    } else {
        player.inventory.equipment.push(JSON.stringify(equipment));
    }
    saveData({ forceNative });
    playerLoadStats();
    if (typeof updateCompanionUI === 'function') {
        updateCompanionUI();
    }
};

const grantEquipmentSlotMigrationAccessory = (migrationNoticePending) => {
    if (!migrationNoticePending
        || !player
        || player.equipmentSlotVersion === EQUIPMENT_SLOT_VERSION) {
        return null;
    }

    const accessory = createEquipment(false, {
        allowCompanionCharm: false,
        forcedSlot: 'accessory',
        forcedLevel: MAX_EQUIPMENT_LEVEL,
        forcedTier: player.maxUnlockedCurseLevel,
        minRarity: 'Heirloom',
        forcedStat: 'dodge',
    });
    player.equipmentSlotVersion = EQUIPMENT_SLOT_VERSION;
    receiveEquipment(accessory);
    return accessory;
};

const EQUIPMENT_REROLL_STAT_POOLS = {
    physical: ["atk", "atkSpd", "vamp", "critRate", "critDmg"],
    heavyDamage: ["atk", "atk", "vamp", "critRate", "critDmg", "critDmg"],
    speedyDamage: ["atkSpd", "atkSpd", "atk", "vamp", "critRate", "critRate", "critDmg"],
    defense: ["hp", "hp", "def", "def", "atk", "dodge"],
    evasive: ["dodge", "dodge", "luck", "luck", "atkSpd", "critRate"],
    boots: ["dodge", "fasterRun", "hp", "def", "hp", "def"],
    damageDefense: ["hp", "def", "atk", "atk", "critRate", "critDmg", "luck"],
    utility: ["atk", "hp", "def", "atkSpd", "critRate", "critDmg", "vamp", "dodge", "dodge", "luck"],
};

const getEquipmentRerollStatPool = (equipment) => {
    if (!equipment) {
        return [];
    }
    if (isCompanionCharm(equipment)) {
        return COMPANION_CHARM_STAT_POOL;
    }
    if (equipment.attribute == "Damage") {
        if (equipment.category == "Axe" || equipment.category == "Scythe") {
            return EQUIPMENT_REROLL_STAT_POOLS.heavyDamage;
        }
        if (equipment.category == "Dagger" || equipment.category == "Flail") {
            return EQUIPMENT_REROLL_STAT_POOLS.speedyDamage;
        }
        if (equipment.category == "Hammer") {
            return EQUIPMENT_REROLL_STAT_POOLS.damageDefense;
        }
        return EQUIPMENT_REROLL_STAT_POOLS.physical;
    }
    if (equipment.attribute == "Defense") {
        if (equipment.type == "Mask" || equipment.category == "Mask") {
            return EQUIPMENT_REROLL_STAT_POOLS.evasive;
        }
        if (equipment.type == "Boots" || equipment.category == "Boots") {
            return EQUIPMENT_REROLL_STAT_POOLS.boots;
        }
        return EQUIPMENT_REROLL_STAT_POOLS.defense;
    }
    if (equipment.attribute == "Utility" || equipment.type === "Accessory") {
        return EQUIPMENT_REROLL_STAT_POOLS.utility;
    }
    return [];
};

const rerollEquipmentStats = (equipment, forcedStat = null, options = {}) => {
    equipment.tier = clampEquipmentTier(equipment.tier);
    const enemyScaling = getEnemyScalingFromEquipmentTier(equipment.tier);
    const rollFloor = getEquipmentRollFloor(equipment.tier);
    const lockedStatKeys = Array.isArray(options.lockedStatKeys) ? options.lockedStatKeys : [];
    if (isCompanionCharm(equipment)) {
        rerollCompanionCharmStats(equipment, enemyScaling, lockedStatKeys);
        return;
    }
    const baseLoopCount = getEquipmentBaseRollCount(equipment);
    const fullStatPool = getEquipmentRerollStatPool(equipment);
    if (!fullStatPool.length) {
        return;
    }
    const sourceRollCounts = getEquipmentStatRollCounts(equipment, fullStatPool);
    const sourceStatCount = Object.keys(sourceRollCounts).length;
    const lockedStats = getLockedEquipmentStats(equipment, lockedStatKeys, fullStatPool)
        .slice(0, Math.max(0, sourceStatCount - 1));
    const hasLockedStats = lockedStats.length > 0;
    const lockedKeys = new Set(lockedStats.map((entry) => Object.keys(entry)[0]));
    const statTypes = fullStatPool.filter((statType) => !lockedKeys.has(statType));
    equipment.stats = lockedStats;
    equipment.statRolls = lockedStats.reduce((rollCounts, entry) => {
        const statType = Object.keys(entry)[0];
        rollCounts[statType] = sourceRollCounts[statType] || 1;
        return rollCounts;
    }, {});
    let equipmentValue = lockedStats.reduce((total, entry) => {
        const statType = Object.keys(entry)[0];
        return total + (Number(entry[statType]) * getEquipmentStatValueWeight(statType));
    }, 0);
    let statValue;
    let loopCount = hasLockedStats
        ? Math.max(1, Object.values(sourceRollCounts).reduce((total, count) => total + count, 0)
            - Object.values(equipment.statRolls).reduce((total, count) => total + count, 0))
        : baseLoopCount;
    const maxLoopCount = hasLockedStats ? loopCount : loopCount + 1;
    for (let i = 0; i < loopCount; i++) {
        if (!statTypes.length) {
            break;
        }
        let statType = i === 0 && statTypes.includes(forcedStat)
            ? forcedStat
            : statTypes[Math.floor(Math.random() * statTypes.length)];
        const statRollCap = getEquipmentStatRollCap(statType, equipment.tier);
        let statMultiplier = (enemyScaling - 1) * equipment.lvl;
        let hpScaling = (40 * randomizeDecimal(rollFloor, 1.5)) + ((40 * randomizeDecimal(rollFloor, 1.5)) * statMultiplier);
        let atkDefScaling = (16 * randomizeDecimal(rollFloor, 1.5)) + ((16 * randomizeDecimal(rollFloor, 1.5)) * statMultiplier);
        let cdAtkSpdScaling = (3 * randomizeDecimal(rollFloor, 1.5)) + ((3 * randomizeDecimal(rollFloor, 1.5)) * statMultiplier);
        let crVampScaling = (2 * randomizeDecimal(rollFloor, 1.5)) + ((2 * randomizeDecimal(rollFloor, 1.5)) * statMultiplier);
        if (statType === "hp") {
            statValue = randomizeNum(hpScaling * rollFloor, hpScaling);
            equipmentValue += statValue;
        } else if (statType === "atk") {
            statValue = randomizeNum(atkDefScaling * rollFloor, atkDefScaling);
            equipmentValue += statValue * 2.5;
        } else if (statType === "def") {
            statValue = randomizeNum(atkDefScaling * rollFloor, atkDefScaling);
            equipmentValue += statValue * 2.5;
        } else if (statType === "atkSpd") {
            statValue = randomizeDecimal(cdAtkSpdScaling * rollFloor, cdAtkSpdScaling);
            if (statValue > statRollCap) {
                statValue = statRollCap * randomizeDecimal(rollFloor, 1);
                loopCount++;
            }
            equipmentValue += statValue * 8.33;
        } else if (statType === "vamp") {
            statValue = randomizeDecimal(crVampScaling * rollFloor, crVampScaling);
            if (statValue > statRollCap) {
                statValue = statRollCap * randomizeDecimal(rollFloor, 1);
                loopCount++;
            }
            equipmentValue += statValue * 20.83;
        } else if (statType === "critRate") {
            statValue = randomizeDecimal(crVampScaling * rollFloor, crVampScaling);
            if (statValue > statRollCap) {
                statValue = statRollCap * randomizeDecimal(rollFloor, 1);
                loopCount++;
            }
            equipmentValue += statValue * 20.83;
        } else if (statType === "critDmg") {
            statValue = randomizeDecimal(cdAtkSpdScaling * (0.2 * rollFloor), cdAtkSpdScaling * 0.2);
            if (statValue > statRollCap) {
                statValue = statRollCap * randomizeDecimal(rollFloor, 1);
                loopCount++;
            }
            equipmentValue += statValue * 10.83;
        } else if (statType === "dodge") {
            statValue = randomizeDecimal(crVampScaling * (0.4 * rollFloor), crVampScaling * 0.4);
            if (statValue > statRollCap) {
                statValue = statRollCap * randomizeDecimal(rollFloor, 1);
                loopCount++;
            }
            equipmentValue += statValue * 33.33;
        } else if (statType === "fasterRun") {
            const fasterRunScaling = (1 * randomizeDecimal(rollFloor, 1.5)) + ((2.5 * randomizeDecimal(rollFloor, 1.5)) * statMultiplier);
            statValue = randomizeDecimal(fasterRunScaling * rollFloor, fasterRunScaling);
            if (statValue > statRollCap) {
                statValue = statRollCap * randomizeDecimal(rollFloor, 1);
                loopCount++;
            }
            equipmentValue += statValue * 15;
        } else if (statType === "luck") {
            statValue = randomizeDecimal(crVampScaling * (0.4 * rollFloor), crVampScaling * 0.4);
            if (statValue > statRollCap) {
                statValue = statRollCap * randomizeDecimal(rollFloor, 1);
                loopCount++;
            }
            equipmentValue += statValue * 20.83;
        }
        if (loopCount > maxLoopCount) {
            loopCount--;
        }
        let statExists = false;
        for (let j = 0; j < equipment.stats.length; j++) {
            if (Object.keys(equipment.stats[j])[0] == statType) {
                statExists = true;
                break;
            }
        }
        if (statExists) {
            for (let j = 0; j < equipment.stats.length; j++) {
                if (Object.keys(equipment.stats[j])[0] == statType) {
                    equipment.stats[j][statType] += statValue;
                    break;
                }
            }
        } else {
            equipment.stats.push({ [statType]: statValue });
        }
        equipment.statRolls[statType] = (equipment.statRolls[statType] || 0) + 1;
    }
    equipment.value = Math.round(equipmentValue * 2.55);
    equipment.icon = equipmentIcon(equipment.category);
};

const EQUIPMENT_INTEGER_ROLL_STATS = new Set(['hp', 'atk', 'def']);
const EQUIPMENT_SHOW_ROLL_QUALITY_STORAGE_KEY = 'equipmentShowRollQuality';
const EQUIPMENT_INCLUDE_REFINEMENT_STORAGE_KEY = 'equipmentIncludeRefinement';

const readEquipmentInfoPreference = (storageKey, fallback) => {
    try {
        const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(storageKey) : null;
        return stored === null ? fallback : stored === 'true';
    } catch (error) {
        return fallback;
    }
};

const writeEquipmentInfoPreference = (storageKey, value) => {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(storageKey, String(Boolean(value)));
        }
    } catch (error) {
        console.warn('Unable to save the equipment display preference:', error);
    }
};

// Mirrors the per-roll bounds of rerollEquipmentStats / rollCompanionCharmStatValue.
const getEquipmentStatRollRange = (equipment, statType) => {
    if (!equipment) {
        return null;
    }
    const tier = clampEquipmentTier(equipment.tier === undefined ? 1 : equipment.tier);
    const lvl = Number(equipment.lvl) || 1;
    const enemyScaling = getEnemyScalingFromEquipmentTier(tier);
    const rollFloor = getEquipmentRollFloor(tier);
    let min;
    let max;

    if (isCompanionCharm(equipment)) {
        const rarityScale = {
            Common: 0.9,
            Uncommon: 1,
            Rare: 1.15,
            Epic: 1.3,
            Legendary: 1.5,
            Heirloom: 1.8,
        }[equipment.rarity] || 1;
        const levelScale = 1 + Math.min(1.2, lvl / 90) + (Math.max(0, tier) * 0.08);
        const minimumRollMultiplier = rollFloor / BASE_EQUIPMENT_ROLL_FLOOR;
        const charmRanges = {
            atk: [12, 20, Infinity],
            atkSpd: [1.7, 4.5, 19],
            critRate: [1.4, 4.25, 18],
            critDmg: [4, 9 * enemyScaling, 35],
            vamp: [0.4, 1.6, 5],
            luck: [0.6, 2.4, 8],
            fasterRun: [0.5, 1.8, 6],
        }[statType];
        if (!charmRanges) {
            return null;
        }
        const [low, high, cap] = charmRanges;
        min = Math.min(cap, low * rarityScale * minimumRollMultiplier);
        max = Math.min(cap, high * rarityScale * levelScale);
        if (statType === 'atk') {
            min = Math.ceil(min);
            max = Math.floor(max);
        }
        return max >= min ? { min, max } : null;
    }

    const statMultiplier = (enemyScaling - 1) * lvl;
    const baseScale = {
        hp: 40,
        atk: 16,
        def: 16,
        atkSpd: 3,
        vamp: 2,
        critRate: 2,
        critDmg: 0.6,
        dodge: 0.8,
        luck: 0.8,
    }[statType];
    if (statType === 'fasterRun') {
        min = rollFloor * rollFloor * (1 + (2.5 * statMultiplier));
        max = 1.5 * (1 + (2.5 * statMultiplier));
    } else if (baseScale) {
        min = baseScale * rollFloor * rollFloor * (1 + statMultiplier);
        max = baseScale * 1.5 * (1 + statMultiplier);
    } else {
        return null;
    }

    if (EQUIPMENT_INTEGER_ROLL_STATS.has(statType)) {
        min = Math.ceil(min);
        max = Math.floor(max);
    }
    const cap = getEquipmentStatRollCap(statType, tier);
    if (cap && max > cap) {
        min = Math.min(min, cap * rollFloor);
        max = cap;
    }
    return max >= min ? { min, max } : null;
};

// Quality is where the average roll lands between the minimum and maximum possible roll.
const getEquipmentStatRollQuality = (equipment, statType) => {
    const range = getEquipmentStatRollRange(equipment, statType);
    const rolls = getEquipmentStatRollCounts(equipment)[statType];
    if (!range || !rolls) {
        return null;
    }
    const total = equipment.stats
        .filter((entry) => entry && Object.keys(entry)[0] === statType)
        .reduce((sum, entry) => sum + (Number(entry[statType]) || 0), 0);
    const average = total / rolls;
    const spread = range.max - range.min;
    const quality = spread > 0
        ? Math.max(0, Math.min(1, (average - range.min) / spread))
        : 1;
    return {
        min: range.min,
        max: range.max,
        rolls,
        total,
        average,
        quality,
    };
};

const equipmentName = (category) => {
    const key = category.toLowerCase().replace(/\s+/g, '-');
    if (typeof t === 'function') {
        const translated = t(`equipment-names.${key}`);
        return translated === `equipment-names.${key}` ? category : translated;
    }
    return category;
};

const equipmentGender = (category) => {
    const key = category.toLowerCase().replace(/\s+/g, '-');
    if (typeof t === 'function') {
        const gender = t(`equipment-genders.${key}`);
        return gender === `equipment-genders.${key}` ? null : gender;
    }
    return null;
};

const RARITY_GENDERED_TRANSLATIONS = {
    pt: {
        rare: { m: 'Raro', f: 'Rara' },
        epic: { m: 'Épico', f: 'Épica' },
        legendary: { m: 'Lendário', f: 'Lendária' },
    },
};

const rarityName = (rarity, category) => {
    if (typeof t === 'function') {
        const key = rarity.toLowerCase();
        let translated = t(key);
        if (translated !== key) {
            if (typeof currentLanguage !== 'undefined' && category) {
                if (currentLanguage === 'de') {
                    const adjectival = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
                    if (adjectival.includes(key)) {
                        const gender = equipmentGender(category);
                        if (gender === 'm') translated += 'er';
                        else if (gender === 'f') translated += 'e';
                        else if (gender === 'n') translated += 'es';
                    }
                } else if (currentLanguage === 'pt') {
                    const gender = equipmentGender(category);
                    if (gender) {
                        const genderedTranslations = RARITY_GENDERED_TRANSLATIONS.pt[key];
                        if (genderedTranslations && genderedTranslations[gender]) {
                            translated = genderedTranslations[gender];
                        }
                    }
                }
            }
            return translated;
        }
    }
    return rarity;
};

const equipmentLabel = (rarity, category) => {
    const name = equipmentName(category);
    const rarityText = rarityName(rarity, category);
    if (name && rarityText && typeof currentLanguage !== 'undefined' && ['el', 'bg', 'es-419'].includes(currentLanguage)) {
        return `${name} (${rarityText})`;
    }
    const requiresPostpositiveAdjective =
        typeof currentLanguage !== 'undefined' && ['pt'].includes(currentLanguage);
    const parts = requiresPostpositiveAdjective
        ? [name, rarityText]
        : [rarityText, name];
    return parts.filter(Boolean).join(' ');
};

const equipmentDisplayLabel = (equipment) => {
    if (!equipment) {
        return '';
    }
    return `${equipmentRefinePrefix(equipment)}${equipmentLabel(equipment.rarity, equipment.category)}`;
};

const equipmentDisplayName = (equipment) => {
    if (!equipment) {
        return '';
    }
    return `${equipmentRefinePrefix(equipment)}${equipmentName(equipment.category)}`;
};

const equipmentIcon = (equipment) => {
    if (equipment == "Sword") {
        return '<i class="ra ra-relic-blade"></i>';
    } else if (equipment == "Axe") {
        return '<i class="ra ra-axe"></i>';
    } else if (equipment == "Hammer") {
        return '<i class="ra ra-flat-hammer"></i>';
    } else if (equipment == "Dagger") {
        return '<i class="ra ra-bowie-knife"></i>';
    } else if (equipment == "Flail") {
        return '<i class="ra ra-chain"></i>';
    } else if (equipment == "Scythe") {
        return '<i class="ra ra-scythe"></i>';
    } else if (equipment == "Plate") {
        return '<i class="ra ra-vest"></i>';
    } else if (equipment == "Chain") {
        return '<i class="ra ra-vest"></i>';
    } else if (equipment == "Leather") {
        return '<i class="ra ra-vest"></i>';
    } else if (equipment == "Tower") {
        return '<i class="ra ra-shield"></i>';
    } else if (equipment == "Kite") {
        return '<i class="ra ra-heavy-shield"></i>';
    } else if (equipment == "Buckler") {
        return '<i class="ra ra-round-shield"></i>';
    } else if (equipment == "Great Helm") {
        return '<i class="ra ra-knight-helmet"></i>';
    } else if (equipment == "Horned Helm") {
        return '<i class="ra ra-helmet"></i>';
    } else if (equipment == "Mask") {
        return '<i class="ra ra-arcane-mask"></i>';
    } else if (equipment == "Boots") {
        return '<i class="ra ra-boot-stomp"></i>';
    } else if (equipment == "Ring") {
        return '<i class="fas fa-ring"></i>';
    } else if (equipment == "Amulet") {
        return '<i class="ra ra-gem-pendant"></i>';
    } else if (equipment == "Talisman") {
        return '<i class="ra ra-crystal-ball"></i>';
    } else if (equipment == "Charm") {
        return '<i class="fas fa-gem"></i>';
    }
}

// Close equipment info modal helper (used by click-away)
function closeEquipmentInfo() {
    const itemInfo = document.querySelector('#equipmentInfo');
    if (typeof sfxDecline !== 'undefined' && sfxDecline && typeof sfxDecline.play === 'function') sfxDecline.play();
    if (itemInfo) itemInfo.style.display = 'none';
    if (typeof continueExploring === 'function') continueExploring();
}

// Show full detail of the item
const showItemInfo = (item, icon, action, i) => {
    sfxOpen.play();

    dungeon.status.exploring = false;
    let itemInfo = document.querySelector("#equipmentInfo");
    if (item.tier == undefined) {
        item.tier = 1;
    }
    const isCompanionAction = action === 'equip-companion' || action === 'unequip-companion';
    const isEquipAction = action === 'equip' || action === 'equip-companion';
    const isLocked = Boolean(item.locked);
    const lockButtonLabel = translateEquipText(isLocked ? 'unlock-item' : 'lock-item', isLocked ? 'Unlock item' : 'Lock item');
    const lockButtonMarkup = `<button id="toggle-lock">${lockButtonLabel}</button>`;
    itemInfo.style.display = "flex";
    const itemSlot = getEquipmentSlot(item);
    const comparisonItem = action === 'equip'
        ? findComparableEquippedItem(item)
        : (action === 'equip-companion' ? getEquippedCompanionCharm() : null);
    const selectedLabelFallback = action === 'equip'
        ? 'Inventory Item'
        : action === 'equip-companion'
            ? 'Inventory Charm'
            : action === 'unequip-companion'
                ? 'Equipped Charm'
                : 'Equipped Item';
    const hasComparisonItem = isEquipAction && Boolean(comparisonItem);
    let compareHintMarkup = '';
    if (isEquipAction && !hasComparisonItem) {
        const hintKey = isCompanionAction
            ? 'no-companion-charm'
            : (player.equipped.length > 0 ? 'no-comparable-item' : 'no-equipped-items');
        const hintFallback = isCompanionAction
            ? 'No charm equipped yet.'
            : (player.equipped.length > 0 ? 'No comparable equipment currently equipped.' : 'You have no equipment equipped yet.');
        compareHintMarkup = `<p class="equipment-compare-hint">${translateEquipText(hintKey, hintFallback)}</p>`;
    }
    const showRollQualityChecked = readEquipmentInfoPreference(EQUIPMENT_SHOW_ROLL_QUALITY_STORAGE_KEY, false) ? ' checked' : '';
    const includeRefinementChecked = readEquipmentInfoPreference(EQUIPMENT_INCLUDE_REFINEMENT_STORAGE_KEY, true) ? ' checked' : '';
    const target = hasComparisonItem && !isCompanionAction ? getEquipmentRefineLevel(comparisonItem) : 0;
    const quote = target && typeof quoteRefinement === 'function' ? quoteRefinement(item, target) : null;
    const costLine = (amount, label, icon, style = 'refine-material-cost') => amount ?
        `<span class="${style}"><i class="${icon}" aria-hidden="true"></i> ${nFormatter(amount)} ${label}</span>` : '';
    const quoteMarkup = quote ? `<div class="match-quote">
        <div class="match-heading"><strong>${t('compare-refine-cost', { level: target })}</strong>
        <label><input id="match-preview" type="checkbox"> ${t('compare-preview-stats')}</label></div>
        <div class="match-materials">
        ${costLine(quote.gold, t('gold'), 'fas fa-coins', 'match-gold')}
        ${costLine(quote.stones, t(quote.stones === 1 ? 'refine-stone' : 'refine-stones'), 'ra ra-crystal-ball')}
        ${costLine(quote.tokens, t(quote.tokens === 1 ? 'forge-token' : 'forge-tokens'), 'ra ra-anvil')}
        ${costLine(quote.cores, t(quote.cores === 1 ? 'guardian-core' : 'guardian-cores'), 'ra ra-crystal-cluster', 'refine-material-cost guardian-core-cost')}
        </div></div>` : '';
    const comparisonSection = `
            <div class="equipment-info-options">
                <label class="forge-refinement-toggle">
                    <input id="equipment-show-roll-quality" type="checkbox"${showRollQualityChecked}>
                    <span>${translateEquipText('show-roll-quality', 'Show roll quality')}</span>
                </label>
                <label class="forge-refinement-toggle">
                    <input id="equipment-include-refinement" type="checkbox"${includeRefinementChecked}>
                    <span>${translateEquipText('forge-include-refinement', 'Include refinement')}</span>
                </label>
            </div>
            <div class="equipment-compare-grid" id="equipment-info-cards">
                <div id="equipment-selected-card" class="equipment-compare-slot"></div>
                ${hasComparisonItem ? '<div id="equipment-comparison-card" class="equipment-compare-slot"></div>' : ''}
            </div>
            ${compareHintMarkup}
            ${action === 'equip' && getEquipmentSpecialBonus(item) ? '<button id="imprint-item" type="button"></button>' : ''}
            ${quoteMarkup}
            <div id="equipment-roll-quality-info"></div>
            <p class="equipment-info-note" id="equipment-info-note"></p>`;
    const actionKey = isCompanionAction
        ? (action === 'equip-companion' ? 'equip' : 'unequip')
        : action;
    const actionFallback = actionKey === 'equip' ? 'Equip' : 'Unequip';
    const actionLabel = translateEquipText(actionKey, actionFallback);
    const closeLabel = typeof t === 'function' ? t('close') : 'Close';
    const lockedSellLabel = translateEquipText('item-locked', 'Item is locked');
    const sellButtonDisabled = isLocked ? ' disabled' : '';
    const sellButtonTitle = isLocked ? ` title="${lockedSellLabel}"` : '';
    itemInfo.innerHTML = `
            <div class="content equipment-info-content${hasComparisonItem ? ' equipment-info-content--with-compare' : ''}">
                ${comparisonSection}
                <div class="button-container">
                    <button id="un-equip">${actionLabel}</button>
                    ${lockButtonMarkup}
                    <button id="sell-equip"${sellButtonDisabled}${sellButtonTitle} aria-disabled="${isLocked ? 'true' : 'false'}"><i class="fas fa-coins" style="color: #FFD700;"></i>${nFormatter(getEquipmentEffectiveValue(item))}</button>
                    <button id="close-item-info">${closeLabel}</button>
                </div>
            </div>`;

    const previewToggle = itemInfo.querySelector('#match-preview');
    const rollFocus = { card: 'selected', stat: null };
    const renderItemInfoCards = () => {
        const showRollQuality = readEquipmentInfoPreference(EQUIPMENT_SHOW_ROLL_QUALITY_STORAGE_KEY, false);
        const preview = previewToggle && previewToggle.checked;
        const includeRefinement = preview || readEquipmentInfoPreference(EQUIPMENT_INCLUDE_REFINEMENT_STORAGE_KEY, true);
        const totalsFor = (equipment) => getEquipmentStatTotals(includeRefinement ? equipment : { ...equipment, refineLevel: 0 });
        const displayItem = preview ? { ...item, refineLevel: target } : item;
        const selectedTotals = totalsFor(displayItem);
        const comparisonTotals = hasComparisonItem ? totalsFor(comparisonItem) : null;
        if (showRollQuality && !rollFocus.stat) {
            rollFocus.stat = getOrderedEquipmentStats(selectedTotals)
                .find((stat) => getEquipmentStatRollQuality(item, stat)) || null;
        }
        const selectedCardContainer = itemInfo.querySelector('#equipment-selected-card');
        const comparisonCardContainer = itemInfo.querySelector('#equipment-comparison-card');
        if (selectedCardContainer) {
            selectedCardContainer.innerHTML = renderEquipmentCard({
                item: displayItem,
                icon,
                totals: selectedTotals,
                comparisonTotals,
                labelFallback: preview ? t('compare-preview-level', { level: target }) : selectedLabelFallback,
                highlightDiff: Boolean(comparisonTotals),
                showRollQuality,
                activeRollStat: rollFocus.card === 'selected' ? rollFocus.stat : null,
                cardKey: 'selected',
            });
        }
        if (comparisonCardContainer && comparisonTotals) {
            const comparisonIcon = equipmentIcon(comparisonItem.baseCategory || comparisonItem.category);
            const label = isCompanionAction
                ? 'Currently Equipped Charm'
                : translateEquipText('currently-equipped', 'Currently Equipped');
            comparisonCardContainer.innerHTML = renderEquipmentCard({
                item: comparisonItem,
                icon: comparisonIcon,
                totals: comparisonTotals,
                comparisonTotals: selectedTotals,
                labelFallback: label,
                highlightDiff: false,
                showRollQuality,
                activeRollStat: rollFocus.card === 'comparison' ? rollFocus.stat : null,
                cardKey: 'comparison',
            });
        }
        const rollInfo = itemInfo.querySelector('#equipment-roll-quality-info');
        if (rollInfo) {
            const focusItem = rollFocus.card === 'comparison' ? comparisonItem : item;
            rollInfo.innerHTML = showRollQuality ? renderEquipmentRollQualityInfo(focusItem, rollFocus.stat) : '';
        }
        const note = itemInfo.querySelector('#equipment-info-note');
        if (note) {
            note.textContent = includeRefinement
                ? (showRollQuality ? translateEquipText('roll-quality-refined-note', 'Refinement bonuses included · Roll quality uses base stats') : '')
                : translateEquipText('roll-quality-base-note', 'Base stats shown · Refinement bonuses excluded');
        }
    };
    renderItemInfoCards();

    const bindInfoPreference = (selector, storageKey) => {
        const toggle = itemInfo.querySelector(selector);
        if (toggle) {
            toggle.onchange = () => {
                writeEquipmentInfoPreference(storageKey, toggle.checked);
                renderItemInfoCards();
            };
        }
    };
    bindInfoPreference('#equipment-show-roll-quality', EQUIPMENT_SHOW_ROLL_QUALITY_STORAGE_KEY);
    bindInfoPreference('#equipment-include-refinement', EQUIPMENT_INCLUDE_REFINEMENT_STORAGE_KEY);
    if (previewToggle) previewToggle.onchange = () => {
        const include = itemInfo.querySelector('#equipment-include-refinement');
        include.disabled = previewToggle.checked;
        include.checked = previewToggle.checked || readEquipmentInfoPreference(EQUIPMENT_INCLUDE_REFINEMENT_STORAGE_KEY, true);
        renderItemInfoCards();
    };

    const cardsContainer = itemInfo.querySelector('#equipment-info-cards');
    if (cardsContainer) {
        const focusRollRow = (event) => {
            const row = event.target.closest('[data-roll-stat]');
            if (!row) {
                return;
            }
            rollFocus.card = row.getAttribute('data-roll-card');
            rollFocus.stat = row.getAttribute('data-roll-stat');
            renderItemInfoCards();
            const refocused = cardsContainer.querySelector(`[data-roll-card="${rollFocus.card}"][data-roll-stat="${rollFocus.stat}"]`);
            if (refocused && event.type === 'keydown') {
                refocused.focus();
            }
        };
        cardsContainer.onclick = focusRollRow;
        cardsContainer.onkeydown = (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                focusRollRow(event);
            }
        };
    }

    // Equip/Unequip button for the item
    let unEquip = document.querySelector("#un-equip");
    unEquip.onclick = function () {
        if (action === "equip") {
            const slotKey = itemSlot;
            if (!slotKey || slotKey === COMPANION_CHARM_SLOT_KEY) {
                sfxDeny.play();
                return;
            }

            const comparisonItem = getEquippedItemForSlot(slotKey);
            const comparisonIndexInEquipped = comparisonItem ? player.equipped.indexOf(comparisonItem) : -1;
            sfxEquip.play();
            player.inventory.equipment.splice(i, 1);
            item.slot = slotKey;

            if (comparisonIndexInEquipped >= 0) {
                player.inventory.equipment.push(JSON.stringify(comparisonItem));
                player.equipped[comparisonIndexInEquipped] = item;
            } else {
                player.equipped.push(item);
            }
        } else if (action === "unequip") {
            sfxUnequip.play();
            player.equipped.splice(i, 1);
            player.inventory.equipment.push(JSON.stringify(item));
        } else if (action === "equip-companion") {
            sfxEquip.play();
            player.inventory.equipment.splice(i, 1);
            if (player.companionCharm) {
                player.inventory.equipment.push(JSON.stringify(player.companionCharm));
            }
            player.companionCharm = item;
        } else if (action === "unequip-companion") {
            sfxUnequip.play();
            player.companionCharm = null;
            player.inventory.equipment.push(JSON.stringify(item));
        }

        itemInfo.style.display = "none";
        playerLoadStats();
        if (typeof updateCompanionUI === 'function') {
            updateCompanionUI();
        }
        continueExploring();
    };

    const imprint = itemInfo.querySelector('#imprint-item');
    const refreshImprint = () => {
        if (!imprint) return;
        const offer = getEquipmentImprint(i);
        imprint.style.display = 'none';
        imprint.onclick = null;
        if (!offer || offer.target !== comparisonItem) return;
        const name = t(`equipment-special.${offer.bonus.key}.name`);
        const change = `${name} ${offer.previous}% → ${offer.bonus.value}%`;
        imprint.textContent = `${t('imprint')} · ${change}`;
        imprint.style.display = '';
        imprint.onclick = () => showImprintConfirmation(itemInfo, offer, change);
    };
    refreshImprint();

    const toggleLock = document.querySelector("#toggle-lock");
    if (toggleLock) {
        toggleLock.setAttribute('aria-pressed', isLocked ? 'true' : 'false');
        toggleLock.onclick = function () {
            item.locked = !item.locked;
            const updatedLabel = translateEquipText(item.locked ? 'unlock-item' : 'lock-item', item.locked ? 'Unlock item' : 'Lock item');
            toggleLock.textContent = updatedLabel;
            toggleLock.setAttribute('aria-pressed', item.locked ? 'true' : 'false');
            const sellButton = document.querySelector('#sell-equip');
            if (sellButton) {
                const lockedLabel = translateEquipText('item-locked', 'Item is locked');
                sellButton.disabled = item.locked;
                sellButton.setAttribute('aria-disabled', item.locked ? 'true' : 'false');
                if (item.locked) {
                    sellButton.setAttribute('title', lockedLabel);
                } else {
                    sellButton.removeAttribute('title');
                }
            }
            if (action === 'equip' || action === 'equip-companion') {
                player.inventory.equipment[i] = JSON.stringify(item);
                refreshImprint();
                showInventory();
            } else {
                showEquipment();
            }
            saveData();
        };
    }

    // Sell equipment
    let sell = document.querySelector("#sell-equip");
    sell.onclick = function () {
        if (item.locked) {
            sfxDeny.play();
            return;
        }
        sfxOpen.play();
        itemInfo.style.display = "none";
        defaultModalElement.classList.add('equipment-confirmation-backdrop');
        defaultModalElement.style.display = "flex";
        defaultModalElement.innerHTML = `
        <div class="content">
            <p>${t('sell-item', { item: `<span class="${item.rarity}">${icon}${equipmentDisplayLabel(item)}</span>` })}</p>
            <div class="button-container">
                <button id="sell-confirm" data-i18n="sell">${t('sell')}</button>
                <button id="sell-cancel" data-i18n="cancel">${t('cancel')}</button>
            </div>
        </div>`;

        let confirm = document.querySelector("#sell-confirm");
        let cancel = document.querySelector("#sell-cancel");
        confirm.onclick = function () {
            sfxSell.play();
            const payout = getEquipmentEffectiveValue(item);

            if (action === "equip") {
                player.gold += payout;
                if (typeof recordRunGoldEarned === 'function') {
                    recordRunGoldEarned(payout);
                }
                player.inventory.equipment.splice(i, 1);
            } else if (action === "equip-companion") {
                player.gold += payout;
                if (typeof recordRunGoldEarned === 'function') {
                    recordRunGoldEarned(payout);
                }
                player.inventory.equipment.splice(i, 1);
            } else if (action === "unequip") {
                player.gold += payout;
                if (typeof recordRunGoldEarned === 'function') {
                    recordRunGoldEarned(payout);
                }
                player.equipped.splice(i, 1);
            } else if (action === "unequip-companion") {
                player.gold += payout;
                if (typeof recordRunGoldEarned === 'function') {
                    recordRunGoldEarned(payout);
                }
                player.companionCharm = null;
            }

            defaultModalElement.style.display = "none";
            defaultModalElement.innerHTML = "";
            defaultModalElement.classList.remove('equipment-confirmation-backdrop');
            playerLoadStats();
            if (typeof updateCompanionUI === 'function') {
                updateCompanionUI();
            }
            continueExploring();
        }
        cancel.onclick = function () {
            sfxDecline.play();
            defaultModalElement.style.display = "none";
            defaultModalElement.innerHTML = "";
            defaultModalElement.classList.remove('equipment-confirmation-backdrop');
            itemInfo.style.display = "flex";
            continueExploring();
        }
    };

    // Close item info
    let close = document.querySelector("#close-item-info");
    close.onclick = function () {
        sfxDecline.play();

        itemInfo.style.display = "none";
        continueExploring();
    };
}

// Sort inventory
const sortInventory = (type) => {
    if (type === 'rarity') {
        // Sort by rarity from highest to lowest
        const order = ['Heirloom', 'Legendary', 'Epic', 'Rare', 'Uncommon', 'Common'];
        player.inventory.equipment.sort((a, b) => {
            const itemA = JSON.parse(a);
            const itemB = JSON.parse(b);
            return order.indexOf(itemA.rarity) - order.indexOf(itemB.rarity);
        });
    } else if (type === 'category') {
        // Sort categories in reverse alphabetical order
        player.inventory.equipment.sort((a, b) => {
            const itemA = JSON.parse(a);
            const itemB = JSON.parse(b);
            const nameA = (itemA.baseCategory || itemA.category).toLowerCase();
            const nameB = (itemB.baseCategory || itemB.category).toLowerCase();
            return nameB.localeCompare(nameA);
        });
    } else if (type === 'tier') {
        // Sort tier from highest to lowest
        player.inventory.equipment.sort((a, b) => {
            const itemA = JSON.parse(a);
            const itemB = JSON.parse(b);
            return (itemB.tier || 0) - (itemA.tier || 0);
        });
    } else if (type === 'level') {
        // Sort level from highest to lowest
        player.inventory.equipment.sort((a, b) => {
            const itemA = JSON.parse(a);
            const itemB = JSON.parse(b);
            return (itemB.lvl || 0) - (itemA.lvl || 0);
        });
    }
    showInventory();
};

const updateInventoryItemCount = () => {
    const countSpan = document.getElementById('inventory-item-count');
    const limitSpan = document.getElementById('inventory-item-limit');
    const totalItems = (typeof inventoryItemCount === 'function') ? inventoryItemCount() : (player.inventory && player.inventory.equipment ? player.inventory.equipment.length : 0);
    if (countSpan) {
        countSpan.textContent = totalItems;
    }
    if (limitSpan) {
        limitSpan.textContent = typeof getMaxInventoryItems === 'function' ? getMaxInventoryItems() : 100;
    }
};

const showInventory = () => {
    let playerInventoryList = document.getElementById("playerInventory");
    playerInventoryList.innerHTML = "";

    updateInventoryItemCount();
    
    if (player.inventory.equipment.length == 0) {
        playerInventoryList.innerHTML = t('there-are-no-items-available');
    }

    for (let i = 0; i < player.inventory.equipment.length; i++) {
        const item = JSON.parse(player.inventory.equipment[i]);

        // Create an element to display the item's name
        let itemDiv = document.createElement('div');
        let icon = equipmentIcon(item.baseCategory || item.category);
        const isLocked = Boolean(item.locked);
        itemDiv.className = isLocked ? "items locked-item" : "items";
        const itemLabel = document.createElement('p');
        itemLabel.className = item.rarity;
        itemLabel.innerHTML = `${icon}${equipmentDisplayLabel(item)}`;
        itemDiv.appendChild(itemLabel);
        const slotDefinition = getEquipmentSlotDefinition(getEquipmentSlot(item));
        if (slotDefinition) {
            const slotBadge = document.createElement('span');
            slotBadge.className = 'inventory-slot-badge';
            slotBadge.textContent = translateEquipText(`equipment-slot.${slotDefinition.key}`, slotDefinition.label);
            slotBadge.title = slotBadge.textContent;
            itemDiv.appendChild(slotBadge);
        }
        if (isLocked) {
            const lockLabel = translateEquipText('locked', 'Locked');
            const lockIndicator = document.createElement('span');
            lockIndicator.className = 'lock-indicator';
            lockIndicator.innerHTML = '<i class="fas fa-lock"></i>';
            lockIndicator.setAttribute('aria-hidden', 'true');
            lockIndicator.setAttribute('title', lockLabel);
            itemDiv.setAttribute('title', lockLabel);
            itemDiv.appendChild(lockIndicator);
        }
        itemDiv.addEventListener('click', function () {
            showItemInfo(item, icon, isCompanionCharm(item) ? 'equip-companion' : 'equip', i);
        });

        // Add the itemDiv to the inventory container
        playerInventoryList.appendChild(itemDiv);
    }
}

const captureInventoryScrollState = () => {
    const playerInventoryList = document.getElementById('playerInventory');
    const inventoryContent = document.querySelector('#inventory .content');

    return {
        playerInventoryList,
        playerInventoryScrollTop: playerInventoryList ? playerInventoryList.scrollTop : 0,
        inventoryContent,
        inventoryContentScrollTop: inventoryContent ? inventoryContent.scrollTop : 0,
    };
};

const restoreInventoryScrollState = (scrollState) => {
    if (!scrollState) {
        return;
    }
    if (scrollState.playerInventoryList) {
        scrollState.playerInventoryList.scrollTop = scrollState.playerInventoryScrollTop;
    }
    if (scrollState.inventoryContent) {
        scrollState.inventoryContent.scrollTop = scrollState.inventoryContentScrollTop;
    }
};

const showCompanionCharmSlot = () => {
    const charmSlot = document.getElementById('companionCharmSlot');
    if (!charmSlot) {
        return;
    }
    charmSlot.innerHTML = '';
    const equippedCharm = getEquippedCompanionCharm();
    if (!equippedCharm) {
        charmSlot.innerHTML = `<p class="companion-slot-empty">${translateEquipText('no-companion-charm', 'No charm equipped')}</p>`;
        return;
    }

    const icon = equipmentIcon(equippedCharm.baseCategory || equippedCharm.category);
    const charmDiv = document.createElement('div');
    charmDiv.className = equippedCharm.locked ? 'items locked-item' : 'items';
    charmDiv.innerHTML = `<button class="${equippedCharm.rarity}">${icon}</button>`;
    if (equippedCharm.locked) {
        const lockLabel = translateEquipText('locked', 'Locked');
        const lockIndicator = document.createElement('span');
        lockIndicator.className = 'lock-indicator';
        lockIndicator.innerHTML = '<i class="fas fa-lock"></i>';
        lockIndicator.setAttribute('aria-hidden', 'true');
        lockIndicator.setAttribute('title', lockLabel);
        charmDiv.setAttribute('title', lockLabel);
        charmDiv.appendChild(lockIndicator);
    }
    let inventoryScrollState = null;
    charmDiv.addEventListener('pointerdown', function () {
        // Capture before the button receives focus, which can scroll a nested
        // inventory container while bringing the charm into view.
        inventoryScrollState = captureInventoryScrollState();
    });
    charmDiv.addEventListener('click', function (event) {
        const scrollState = inventoryScrollState || captureInventoryScrollState();
        inventoryScrollState = null;
        event.preventDefault();
        showItemInfo(equippedCharm, icon, 'unequip-companion');
        restoreInventoryScrollState(scrollState);
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(function () {
                restoreInventoryScrollState(scrollState);
            });
        }
    });
    charmSlot.appendChild(charmDiv);
};

// Show equipment in fixed category slots
const showEquipment = () => {
    const playerEquipmentList = document.getElementById("playerEquipment");
    if (!playerEquipmentList) {
        return;
    }
    playerEquipmentList.innerHTML = "";
    showCompanionCharmSlot();

    EQUIPMENT_SLOT_DEFINITIONS.forEach((slotDefinition) => {
        const item = getEquippedItemForSlot(slotDefinition.key);
        const slotCard = document.createElement('div');
        slotCard.className = item ? 'equipment-slot-card equipment-slot-card--filled' : 'equipment-slot-card equipment-slot-card--empty';
        slotCard.dataset.slot = slotDefinition.key;

        const label = translateEquipText(`equipment-slot.${slotDefinition.key}`, slotDefinition.label);
        const labelElement = document.createElement('span');
        labelElement.className = 'equipment-slot-card__label';
        labelElement.textContent = label;
        slotCard.appendChild(labelElement);

        if (!item) {
            const emptySlot = document.createElement('div');
            emptySlot.className = 'equipment-slot-card__item equipment-slot-card__item--empty';
            emptySlot.innerHTML = `${slotDefinition.icon}<span>${translateEquipText('empty-slot', 'Empty')}</span>`;
            emptySlot.setAttribute('aria-label', `${label}: ${translateEquipText('empty-slot', 'Empty')}`);
            slotCard.appendChild(emptySlot);
            playerEquipmentList.appendChild(slotCard);
            return;
        }

        const icon = equipmentIcon(item.baseCategory || item.category);
        const isLocked = Boolean(item.locked);
        const itemDiv = document.createElement('div');
        itemDiv.className = isLocked ? 'items locked-item equipment-slot-card__item' : 'items equipment-slot-card__item';
        const itemButton = document.createElement('button');
        itemButton.className = item.rarity;
        itemButton.title = equipmentDisplayLabel(item);
        itemButton.innerHTML = icon;
        itemDiv.appendChild(itemButton);
        if (isLocked) {
            const lockLabel = translateEquipText('locked', 'Locked');
            const lockIndicator = document.createElement('span');
            lockIndicator.className = 'lock-indicator';
            lockIndicator.innerHTML = '<i class="fas fa-lock"></i>';
            lockIndicator.setAttribute('aria-hidden', 'true');
            lockIndicator.setAttribute('title', lockLabel);
            itemDiv.appendChild(lockIndicator);
        }
        itemDiv.addEventListener('click', function () {
            const currentIndex = player.equipped.indexOf(item);
            if (currentIndex >= 0) {
                showItemInfo(item, icon, 'unequip', currentIndex);
            }
        });
        slotCard.appendChild(itemDiv);
        playerEquipmentList.appendChild(slotCard);
    });
};

const getEquippedSpecialBonus = (key) => (player.equippedStats && player.equippedStats[key]) || 0;

// Apply the equipment stats to the player
const applyEquipmentStats = () => {
    // Reset the equipment stats
    player.equippedStats = {
        hp: 0,
        atk: 0,
        def: 0,
        atkSpd: 0,
        vamp: 0,
        critRate: 0,
        critDmg: 0,
        dodge: 0,
        luck: 0,
        fasterRun: 0
    };

    for (let i = 0; i < player.equipped.length; i++) {
        const item = player.equipped[i];
        const bonus = getEquipmentSpecialBonus(item);
        if (bonus) {
            player.equippedStats[bonus.key] = bonus.value;
        }

        // Iterate through the stats array and update the player stats
        const totals = getEquipmentStatTotals(item);
        Object.keys(totals).forEach(key => {
            player.equippedStats[key] += totals[key];
        });
    }

    const charmPlayerBonuses = getCompanionCharmPlayerBonuses();
    Object.keys(charmPlayerBonuses).forEach(key => {
        player.equippedStats[key] += charmPlayerBonuses[key];
    });

    calculateStats();
}

const unequipAll = () => {
    for (let i = player.equipped.length - 1; i >= 0; i--) {
        const item = player.equipped[i];
        player.equipped.splice(i, 1);
        player.inventory.equipment.push(JSON.stringify(item));
    }
    playerLoadStats();
};

const EQUIP_BEST_STATS = ['atk', 'critRate', 'critDmg', 'atkSpd', 'hp', 'def', 'vamp', 'dodge', 'luck', 'fasterRun'];
const EQUIP_BEST_DEFAULT_MIN_RARITY = 'Common';
const EQUIP_BEST_DEFAULT_MIN_TIER = 1;
const EQUIP_BEST_MAX_TIER = 15;
const EQUIP_BEST_LABEL_KEYS = {
    atk: 'stat-display.attack',
    critRate: 'stat-display.crit-rate',
    critDmg: 'stat-display.crit-dmg',
    atkSpd: 'stat-display.attack-speed',
    hp: 'stat-display.health',
    def: 'stat-display.defense',
    vamp: 'stat-display.vampirism',
    dodge: 'stat-display.dodge',
    luck: 'stat-display.luck',
    fasterRun: 'stat-display.faster-run'
};
const EQUIP_BEST_LABEL_FALLBACKS = {
    atk: 'Attack',
    critRate: 'Crit Rate',
    critDmg: 'Crit Damage',
    atkSpd: 'Attack Speed',
    hp: 'HP',
    def: 'Defense',
    vamp: 'Vampirism',
    dodge: 'Dodge',
    luck: 'Luck',
    fasterRun: 'Faster Run'
};

const translateEquipText = (key, fallback, params) => {
    if (typeof t === 'function') {
        const translated = t(key, params);
        if (translated !== key) {
            return translated;
        }
    }
    return fallback;
};

const formatEquipmentLevelTier = (level, tier) => {
    const levelLabel = translateEquipText('level-value', `Lv.${level}`, { level });
    return `${levelLabel} ${translateEquipText('tier', 'Tier')} ${tier}`;
};

const EQUIPMENT_PERCENT_STATS = new Set(['critRate', 'critDmg', 'atkSpd', 'vamp', 'dodge', 'luck', 'fasterRun']);
const EQUIPMENT_STAT_DISPLAY_ORDER = ['atk', 'def', 'hp', 'atkSpd', 'fasterRun', 'critRate', 'critDmg', 'vamp', 'dodge', 'luck'];
const EQUIPMENT_TRAILING_ZERO_RX = /\.0+$|(\.[0-9]*[1-9])0+$/;

const getEquipmentStatTotals = (item) => {
    const totals = {};
    if (!item || !Array.isArray(item.stats)) {
        return totals;
    }
    for (const entry of item.stats) {
        if (!entry || typeof entry !== 'object') {
            continue;
        }
        const statKey = Object.keys(entry)[0];
        if (!statKey) {
            continue;
        }
        const value = (Number(entry[statKey]) || 0) * getEquipmentRefineStatMultiplier(item);
        totals[statKey] = (totals[statKey] || 0) + value;
    }
    return totals;
};

const getEquipmentEffectiveValue = (item) => {
    const value = Number(item && item.value) || 0;
    return Math.max(0, Math.round(value * getEquipmentRefineStatMultiplier(item)));
};

const normalizePlayerEquipmentSlots = () => {
    if (!player) {
        return { movedToInventory: 0, changed: false, migrated: false };
    }
    let changed = false;
    if (!Array.isArray(player.equipped)) {
        // Keep every legacy keyed item so duplicate/unknown slots can move to inventory below.
        player.equipped = player.equipped && typeof player.equipped === 'object'
            ? Object.values(player.equipped) : [];
        changed = true;
    }
    if (!player.inventory || !Array.isArray(player.inventory.equipment)) {
        ensureRefineInventory();
    }

    const migrated = player.equipmentSlotVersion !== EQUIPMENT_SLOT_VERSION;
    let movedToInventory = 0;
    const equippedBySlot = new Map();
    const movedItems = [];

    const shouldReplaceEquipped = (current, candidate) => {
        if (Boolean(current.locked) !== Boolean(candidate.locked)) {
            return Boolean(candidate.locked);
        }
        return getEquipmentEffectiveValue(candidate) > getEquipmentEffectiveValue(current);
    };

    player.equipped.filter(Boolean).forEach((item) => {
        const slotKey = getEquipmentSlot(item);
        if (slotKey === COMPANION_CHARM_SLOT_KEY) {
            if (!player.companionCharm) {
                player.companionCharm = item;
            } else {
                movedItems.push(item);
                movedToInventory++;
            }
            changed = true;
            return;
        }
        if (!slotKey) {
            movedItems.push(item);
            movedToInventory++;
            changed = true;
            return;
        }
        if (item.slot !== slotKey) {
            item.slot = slotKey;
            changed = true;
        }
        const current = equippedBySlot.get(slotKey);
        if (!current) {
            equippedBySlot.set(slotKey, item);
            return;
        }
        if (shouldReplaceEquipped(current, item)) {
            equippedBySlot.set(slotKey, item);
            movedItems.push(current);
        } else {
            movedItems.push(item);
        }
        movedToInventory++;
        changed = true;
    });

    const normalizedEquipped = EQUIPMENT_SLOT_KEYS
        .map((slotKey) => equippedBySlot.get(slotKey))
        .filter(Boolean);
    if (normalizedEquipped.length !== player.equipped.length
        || normalizedEquipped.some((item, index) => item !== player.equipped[index])) {
        changed = true;
    }
    player.equipped = normalizedEquipped;

    const normalizedInventory = player.inventory.equipment.map((serializedItem) => {
        try {
            const item = typeof serializedItem === 'string' ? JSON.parse(serializedItem) : serializedItem;
            const slotKey = getEquipmentSlot(item);
            if (slotKey && item.slot !== slotKey) {
                item.slot = slotKey;
                changed = true;
            }
            return JSON.stringify(item);
        } catch (error) {
            return serializedItem;
        }
    });
    player.inventory.equipment = normalizedInventory.concat(movedItems.map((item) => JSON.stringify(item)));
    if (changed && typeof saveData === 'function') {
        saveData();
    }
    return { movedToInventory, changed, migrated };
};

const legacyEquipmentStatLabel = (stat) => {
    if (stat === 'fasterRun') {
        return 'Faster Run';
    }
    return stat.replace(/([A-Z])/g, '.$1').replace(/crit/gi, 'c').toUpperCase();
};

const formatEquipmentStatLabel = (stat) => {
    const key = EQUIP_BEST_LABEL_KEYS[stat];
    const fallback = EQUIP_BEST_LABEL_FALLBACKS[stat] || legacyEquipmentStatLabel(stat);
    if (key) {
        return translateEquipText(key, fallback);
    }
    return fallback;
};

const formatEquipmentValue = (stat, rawValue, { includeSign = false } = {}) => {
    let value = Number(rawValue) || 0;
    const isPercent = EQUIPMENT_PERCENT_STATS.has(stat);
    const precision = isPercent ? 2 : (Number.isInteger(value) ? 0 : 2);
    const absValue = Math.abs(value);
    let formatted = absValue.toFixed(precision).replace(EQUIPMENT_TRAILING_ZERO_RX, "$1");
    if (isPercent) {
        formatted += "%";
    }
    if (includeSign) {
        if (value < 0) {
            return `-${formatted}`;
        }
        return `+${formatted}`;
    }
    if (value < 0) {
        return `-${formatted}`;
    }
    return formatted;
};

const normalizeEquipmentDiff = (value) => Math.abs(value) < 0.005 ? 0 : value;

const getOrderedEquipmentStats = (primaryTotals, comparisonTotals) => {
    const keys = new Set();
    if (primaryTotals) {
        Object.keys(primaryTotals).forEach(key => keys.add(key));
    }
    if (comparisonTotals) {
        Object.keys(comparisonTotals).forEach(key => keys.add(key));
    }
    const ordered = [];
    EQUIPMENT_STAT_DISPLAY_ORDER.forEach(stat => {
        if (keys.has(stat)) {
            ordered.push(stat);
            keys.delete(stat);
        }
    });
    const remaining = Array.from(keys).sort();
    return ordered.concat(remaining);
};

const renderEquipmentRollQualityMeter = (item, stat) => {
    const qualityInfo = getEquipmentStatRollQuality(item, stat);
    if (!qualityInfo) {
        return '';
    }
    const percent = Math.round(qualityInfo.quality * 100);
    const grade = percent >= 70 ? 'high' : (percent >= 35 ? 'mid' : 'low');
    const title = translateEquipText('roll-quality', 'Roll quality');
    return `<span class="roll-quality-meter" title="${title}"><span class="roll-quality-bar" aria-hidden="true"><span class="roll-quality-fill roll-quality-${grade}" style="width: ${percent}%"></span></span><span class="roll-quality-percent roll-quality-text-${grade}">${percent}%</span></span>`;
};

const renderEquipmentSpecialBonus = (item) => {
    const bonus = getEquipmentSpecialBonus(item);
    if (!bonus) {
        return '';
    }
    const key = `equipment-special.${bonus.key}`;
    return `<p class="equipment-special-bonus"><strong>${t(`${key}.name`)}</strong> ${t(`${key}.description`, { value: bonus.value })}</p>`;
};

const renderEquipmentCard = ({
    item,
    icon,
    totals,
    comparisonTotals = null,
    labelKey = '',
    labelFallback = '',
    highlightDiff = false,
    showRollCounts = false,
    showRollQualityMeter = false,
    showRollQuality = false,
    activeRollStat = null,
    cardKey = '',
}) => {
    const label = labelKey ? translateEquipText(labelKey, labelFallback || labelKey) : (labelFallback || '');
    const tier = item.tier === undefined ? 1 : item.tier;
    const statKeys = getOrderedEquipmentStats(totals, comparisonTotals);
    const statRollCounts = showRollCounts || showRollQuality ? getEquipmentStatRollCounts(item) : {};
    const getDiffMarkup = (stat, value) => {
        const comparisonValue = comparisonTotals && comparisonTotals[stat] ? comparisonTotals[stat] : 0;
        const diffValue = highlightDiff && comparisonTotals ? normalizeEquipmentDiff(value - comparisonValue) : 0;
        return diffValue !== 0 ? `<span class="stat-diff ${diffValue > 0 ? 'positive' : 'negative'}">(${formatEquipmentValue(stat, diffValue, { includeSign: true })})</span>` : '';
    };
    const headerMarkup = label ? `<p class="equipment-card-label">${label}</p>` : '';
    const titleMarkup = `
            <h3 class="${item.rarity}">${icon}${equipmentDisplayLabel(item)}</h3>
            <h5 class="lvltier ${item.rarity}"><b>${formatEquipmentLevelTier(item.lvl, tier)}</b></h5>
            ${renderEquipmentSpecialBonus(item)}`;

    if (showRollQuality) {
        const rowsMarkup = statKeys.map(stat => {
            const value = totals[stat] || 0;
            const meterMarkup = renderEquipmentRollQualityMeter(item, stat);
            const qualityInfo = Boolean(meterMarkup);
            const rolls = statRollCounts[stat];
            const isActive = stat === activeRollStat;
            const qualityMarkup = meterMarkup || '<span class="roll-quality-empty">—</span>';
            const interactiveAttrs = qualityInfo
                ? ` tabindex="0" role="button" aria-pressed="${isActive ? 'true' : 'false'}" data-roll-card="${cardKey}" data-roll-stat="${stat}"`
                : '';
            return `<tr class="equipment-roll-row${isActive ? ' is-active' : ''}${qualityInfo ? ' is-interactive' : ''}"${interactiveAttrs}>
                        <th scope="row" class="roll-stat-name">${formatEquipmentStatLabel(stat)}</th>
                        <td class="roll-stat-value">${formatEquipmentValue(stat, value, { includeSign: true })}${getDiffMarkup(stat, value)}</td>
                        <td class="roll-stat-rolls">${rolls ? `×${rolls}` : '—'}</td>
                        <td class="roll-stat-quality">${qualityMarkup}</td>
                    </tr>`;
        }).join('');
        const emptyRow = `<tr><td colspan="4">${translateEquipText('no-stats-available', 'No stats available')}</td></tr>`;
        return `
        <div class="equipment-card equipment-card--roll-quality">
            ${headerMarkup}
            ${titleMarkup}
            <table class="equipment-roll-table">
                <thead>
                    <tr>
                        <th scope="col">${translateEquipText('roll-quality-stat', 'Stat')}</th>
                        <th scope="col">${translateEquipText('roll-quality-value', 'Value')}</th>
                        <th scope="col">${translateEquipText('roll-quality-rolls', 'Rolls')}</th>
                        <th scope="col">${translateEquipText('roll-quality', 'Roll quality')}</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsMarkup || emptyRow}
                </tbody>
            </table>
        </div>`;
    }

    const statsMarkup = statKeys.map(stat => {
        const value = totals[stat] || 0;
        const diffMarkup = getDiffMarkup(stat, value);
        const rollCountMarkup = showRollCounts && statRollCounts[stat]
            ? `<span class="stat-roll-count" aria-label="${statRollCounts[stat]}">🎲 ×${statRollCounts[stat]}</span>`
            : '';
        const meterMarkup = showRollQualityMeter ? renderEquipmentRollQualityMeter(item, stat) : '';
        return `<li class="equipment-stat-row${meterMarkup ? ' has-roll-quality' : ''}">
                    <span class="stat-name">${formatEquipmentStatLabel(stat)} ${rollCountMarkup}</span>
                    <span class="stat-numbers">
                        <span class="stat-value">${formatEquipmentValue(stat, value, { includeSign: true })}</span>
                        ${diffMarkup}
                    </span>
                    ${meterMarkup}
                </li>`;
    }).join('');
    const statsList = statsMarkup || `<li class="equipment-stat-row"><span class="stat-name">${translateEquipText('no-stats-available', 'No stats available')}</span></li>`;
    return `
        <div class="equipment-card">
            ${headerMarkup}
            ${titleMarkup}
            <ul class="equipment-stat-list">
                ${statsList}
            </ul>
        </div>`;
};

const renderEquipmentRollQualityInfo = (item, stat) => {
    const info = item && stat ? getEquipmentStatRollQuality(item, stat) : null;
    if (!info) {
        return '';
    }
    const statLabel = formatEquipmentStatLabel(stat);
    const format = (value) => formatEquipmentValue(stat, value);
    const percent = `${Math.round(info.quality * 100)}%`;
    const fill = (key, fallback, params) => {
        const template = translateEquipText(key, fallback);
        return Object.keys(params).reduce((text, name) => text.split(`{${name}}`).join(params[name]), template);
    };
    return `
        <div class="equipment-roll-info">
            <i class="fas fa-circle-info" aria-hidden="true"></i>
            <div>
                <h4>${translateEquipText('roll-quality-how', 'How roll quality works')}</h4>
                <p>${fill('roll-quality-per-roll', '{stat} per roll: {min}–{max}', { stat: statLabel, min: format(info.min), max: format(info.max) })}</p>
                <p>${fill('roll-quality-this-item', 'This item: {average} × {rolls} = {total} {stat}', { stat: statLabel, average: format(info.average), rolls: info.rolls, total: format(info.total) })}</p>
                <p>${fill('roll-quality-position', '{average} lands at {percent} of that range → {percent} roll quality', { average: format(info.average), percent })}</p>
                <p class="equipment-roll-legend">${translateEquipText('roll-quality-legend', '0% = minimum roll · 100% = maximum roll')}</p>
            </div>
        </div>`;
};

const findComparableEquippedItem = (item) => {
    const slotKey = getEquipmentSlot(item);
    if (!slotKey || slotKey === COMPANION_CHARM_SLOT_KEY) {
        return null;
    }
    return getEquippedItemForSlot(slotKey);
};

const getEquipmentImprint = (index) => {
    if (!Number.isInteger(index) || index < 0) return null;
    const source = player.inventory.equipment[index];
    if (typeof source !== 'string') return null;
    let donor;
    try {
        donor = JSON.parse(source);
    } catch (error) {
        return null;
    }
    const bonus = getEquipmentSpecialBonus(donor);
    const target = findComparableEquippedItem(donor);
    if (!bonus || !target || donor.locked
        || (donor.baseCategory || donor.category) !== (target.baseCategory || target.category)) return null;
    const donorTier = donor.tier === undefined ? 1 : donor.tier;
    const targetTier = target.tier === undefined ? 1 : target.tier;
    if (donorTier !== targetTier) return null;
    if (donor.rarity !== target.rarity || !EQUIPMENT_RARITY_ORDER.includes(donor.rarity)) return null;
    const current = getEquipmentSpecialBonus(target);
    const previous = current ? current.value : 0;
    if (previous >= bonus.value) return null;
    return {
        index, source, donor, target, targetSnapshot: JSON.stringify(target), bonus, previous,
        gold: getRerollCost(target), needsToken: needsForgeToken(),
    };
};

const applyEquipmentImprint = (offer) => {
    // Never consume a different drop or apply a preview to gear that has changed.
    if (!offer || player.inventory.equipment[offer.index] !== offer.source) return false;
    const live = getEquipmentImprint(offer.index);
    if (!live || live.target !== offer.target || live.targetSnapshot !== offer.targetSnapshot) return false;
    // A changed entitlement must never add a token to a confirmed price.
    if (live.gold !== offer.gold || live.needsToken !== offer.needsToken || !payForForgeAction(live.gold)) return false;
    live.target.specialBonus = live.bonus.value;
    player.inventory.equipment.splice(live.index, 1);
    playerLoadStats();
    saveData({ forceNative: true });
    return true;
};

const showImprintConfirmation = (itemInfo, offer, change) => {
    sfxOpen.play();
    const details = itemInfo.querySelector('.equipment-info-content');
    const scrollTop = details.scrollTop;
    const panel = document.createElement('div');
    const missingToken = offer.needsToken && !hasForgeToken();
    panel.className = 'content equipment-info-content imprint-confirmation';
    panel.innerHTML = `
        <h3>${t('imprint')}</h3>
        <p class="equipment-card-label">${t('inventory-item')}</p>
        <strong class="imprint-source"></strong>
        <p class="equipment-card-label">${t('currently-equipped')}</p>
        <strong class="imprint-target"></strong>
        <p class="imprint-change"></p>
        <p>${t('imprint-warning')}</p>
        <p class="imprint-price">
            ${t('cost')}
            <span class="forge-price-gold"><i class="fas fa-coins" aria-hidden="true"></i> ${nFormatter(offer.gold)} ${t('gold')}</span>
            ${offer.needsToken ? `<span class="imprint-token"><i class="ra ra-anvil" aria-hidden="true"></i> ${t(missingToken ? 'forge-token-missing' : 'forge-token-price')}</span>` : ''}
        </p>
        ${player.gold < offer.gold ? `<p class="imprint-missing">${t('not-enough-gold')}</p>` : ''}
        ${missingToken ? `<p class="imprint-missing">${t('forge-merchant-hint')}</p>` : ''}
        <div class="button-container">
            <button id="imprint-cancel">${t('cancel')}</button>
            <button id="imprint-confirm">${t('imprint')}</button>
        </div>`;
    const describe = (selector, gear) => {
        const label = panel.querySelector(selector);
        label.textContent = `${equipmentDisplayLabel(gear)} · ${formatEquipmentLevelTier(gear.lvl, gear.tier || 1)}`;
        if (EQUIPMENT_RARITY_ORDER.includes(gear.rarity)) label.classList.add(gear.rarity);
    };
    describe('.imprint-source', offer.donor);
    describe('.imprint-target', offer.target);
    panel.querySelector('.imprint-change').textContent = change;
    itemInfo.replaceChild(panel, details);
    const cancel = panel.querySelector('#imprint-cancel');
    cancel.focus();
    cancel.onclick = () => {
        sfxDecline.play();
        itemInfo.replaceChild(details, panel);
        details.querySelector('#imprint-item').focus();
        details.scrollTop = scrollTop;
    };
    const confirm = panel.querySelector('#imprint-confirm');
    confirm.disabled = !canPayForgeAction(offer.gold);
    confirm.onclick = () => {
        if (!itemInfo.contains(panel) || itemInfo.style.display === 'none') return;
        const applied = applyEquipmentImprint(offer);
        itemInfo.style.display = 'none';
        if (applied) sfxConfirm.play();
        else sfxDeny.play();
        continueExploring();
    };
};

const ensureEquipBestPriorities = () => {
    if (!player.preferences) {
        player.preferences = {
            equipBestUseCustom: false,
            equipBestPriorities: [...EQUIP_BEST_STATS],
            equipBestMinRarity: EQUIP_BEST_DEFAULT_MIN_RARITY,
            equipBestMinTier: EQUIP_BEST_DEFAULT_MIN_TIER,
        };
    }
    if (typeof player.preferences.equipBestUseCustom !== 'boolean') {
        player.preferences.equipBestUseCustom = false;
    }
    if (!Array.isArray(player.preferences.equipBestPriorities)) {
        player.preferences.equipBestPriorities = [];
    }
    if (!EQUIPMENT_RARITY_ORDER.includes(player.preferences.equipBestMinRarity)) {
        player.preferences.equipBestMinRarity = EQUIP_BEST_DEFAULT_MIN_RARITY;
    }
    const minimumTier = Math.floor(Number(player.preferences.equipBestMinTier));
    player.preferences.equipBestMinTier = Number.isFinite(minimumTier)
        ? Math.max(EQUIP_BEST_DEFAULT_MIN_TIER, Math.min(EQUIP_BEST_MAX_TIER, minimumTier))
        : EQUIP_BEST_DEFAULT_MIN_TIER;

    const unique = [];
    const seen = new Set();
    for (const stat of player.preferences.equipBestPriorities) {
        if (EQUIP_BEST_STATS.includes(stat) && !seen.has(stat)) {
            unique.push(stat);
            seen.add(stat);
        }
    }
    for (const stat of EQUIP_BEST_STATS) {
        if (!seen.has(stat)) {
            unique.push(stat);
            seen.add(stat);
        }
    }
    player.preferences.equipBestPriorities = unique;
    return unique;
};

const getEquipPriorityLabel = (stat) => {
    const key = EQUIP_BEST_LABEL_KEYS[stat];
    const fallback = EQUIP_BEST_LABEL_FALLBACKS[stat] || stat.toUpperCase();
    if (key) {
        return translateEquipText(key, fallback);
    }
    return fallback;
};

const getEquipBestThresholds = () => {
    ensureEquipBestPriorities();
    return {
        minimumRarity: player.preferences.equipBestMinRarity,
        minimumTier: player.preferences.equipBestMinTier,
    };
};

const isEquipBestCandidateEligible = (item) => {
    if (!item) {
        return false;
    }
    const thresholds = getEquipBestThresholds();
    const rarityRank = EQUIPMENT_RARITY_ORDER.indexOf(item.rarity);
    const minimumRarityRank = EQUIPMENT_RARITY_ORDER.indexOf(thresholds.minimumRarity);
    const tier = Math.max(EQUIP_BEST_DEFAULT_MIN_TIER, Math.floor(Number(item.tier) || EQUIP_BEST_DEFAULT_MIN_TIER));
    return rarityRank >= minimumRarityRank && tier >= thresholds.minimumTier;
};

const getEquipBestWeightedScores = (items, priorities) => {
    const scores = new Map();
    const totalsByItem = new Map();
    const ranges = {};

    items.forEach((item) => {
        const totals = getEquipmentStatTotals(item);
        totalsByItem.set(item, totals);
        priorities.forEach((stat) => {
            const value = Number(totals[stat]) || 0;
            if (!ranges[stat]) {
                ranges[stat] = { min: value, max: value };
            } else {
                ranges[stat].min = Math.min(ranges[stat].min, value);
                ranges[stat].max = Math.max(ranges[stat].max, value);
            }
        });
    });

    items.forEach((item) => {
        const totals = totalsByItem.get(item);
        const score = priorities.reduce((sum, stat, index) => {
            const range = ranges[stat];
            const spread = range.max - range.min;
            if (spread <= 0) {
                return sum;
            }
            const normalizedValue = ((Number(totals[stat]) || 0) - range.min) / spread;
            const rankWeight = priorities.length - index;
            return sum + (normalizedValue * rankWeight);
        }, 0);
        scores.set(item, score);
    });

    return scores;
};

const sortEquipBestCandidates = (items) => {
    if (!Array.isArray(items) || items.length < 2) {
        return items;
    }
    if (player.preferences && player.preferences.equipBestUseCustom) {
        const priorities = [...ensureEquipBestPriorities()];
        const scores = getEquipBestWeightedScores(items, priorities);
        items.sort((a, b) => {
            const scoreDifference = scores.get(b) - scores.get(a);
            if (Math.abs(scoreDifference) > Number.EPSILON) {
                return scoreDifference;
            }
            return getEquipmentEffectiveValue(b) - getEquipmentEffectiveValue(a);
        });
        return items;
    }
    items.sort((a, b) => getEquipmentEffectiveValue(b) - getEquipmentEffectiveValue(a));
    return items;
};

function openEquipBestSettings() {
    const modal = typeof defaultModalElement !== 'undefined' ? defaultModalElement : null;
    if (!modal) {
        return;
    }
    if (typeof sfxOpen !== 'undefined') {
        sfxOpen.play();
    }
    if (typeof dungeon !== 'undefined' && dungeon.status) {
        dungeon.status.exploring = false;
    }
    const dimTarget = document.querySelector('#inventory');
    if (dimTarget) {
        dimTarget.style.filter = 'brightness(50%)';
    }

    const priorities = [...ensureEquipBestPriorities()];
    let useCustom = Boolean(player.preferences && player.preferences.equipBestUseCustom);
    const minimumRarity = player.preferences.equipBestMinRarity;
    const minimumTier = player.preferences.equipBestMinTier;

    const title = translateEquipText('auto-equip-priorities', 'Auto Equip Priorities');
    const help = translateEquipText('auto-equip-priorities-help', 'Eligible items are normalized per stat, then scored with weights based on this order.');
    const toggleLabel = translateEquipText('use-custom-priorities', 'Use custom priorities');
    const toggleHint = translateEquipText('use-custom-priorities-detail', 'When disabled, eligible gear is ranked by overall item value.');
    const thresholdHelp = translateEquipText('auto-equip-threshold-help', 'Items below either minimum are excluded. Equipped gear is kept when no eligible replacement exists.');
    const rarityLabel = translateEquipText('auto-equip-min-rarity', 'Minimum rarity');
    const tierLabel = translateEquipText('auto-equip-min-tier', 'Minimum tier');
    const saveLabel = translateEquipText('apply', 'Apply');
    const closeLabel = translateEquipText('close', 'Close');
    const moveUpLabel = translateEquipText('move-up', 'Move up');
    const moveDownLabel = translateEquipText('move-down', 'Move down');

    modal.style.display = 'flex';
    modal.innerHTML = `
        <div class="content equip-priority-modal">
            <h3>${title}</h3>
            <p class="equip-priority-description">${help}</p>
            <div class="equip-priority-thresholds">
                <label>${rarityLabel}
                    <select id="equip-priority-min-rarity">
                        ${EQUIPMENT_RARITY_ORDER.map(rarity => `<option value="${rarity}"${rarity === minimumRarity ? ' selected' : ''}>${translateEquipText(rarity.toLowerCase(), rarity)}+</option>`).join('')}
                    </select>
                </label>
                <label>${tierLabel}
                    <select id="equip-priority-min-tier">
                        ${Array.from({ length: EQUIP_BEST_MAX_TIER }, (_, index) => index + 1).map(tier => `<option value="${tier}"${tier === minimumTier ? ' selected' : ''}>${translateEquipText('tier', 'Tier')} ${tier}+</option>`).join('')}
                    </select>
                </label>
            </div>
            <p class="equip-priority-hint">${thresholdHelp}</p>
            <label class="equip-priority-toggle">
                <input type="checkbox" id="equip-priority-toggle"${useCustom ? ' checked' : ''}>
                <span>${toggleLabel}</span>
            </label>
            <p class="equip-priority-hint">${toggleHint}</p>
            <ul id="equip-priority-list" class="${useCustom ? '' : 'equip-priority-disabled'}"></ul>
            <div class="button-container">
                <button id="equip-priority-save">${saveLabel}</button>
                <button id="equip-priority-cancel">${closeLabel}</button>
            </div>
        </div>`;

    const listEl = modal.querySelector('#equip-priority-list');
    const toggleEl = modal.querySelector('#equip-priority-toggle');
    const minimumRarityEl = modal.querySelector('#equip-priority-min-rarity');
    const minimumTierEl = modal.querySelector('#equip-priority-min-tier');
    const saveBtn = modal.querySelector('#equip-priority-save');
    const cancelBtn = modal.querySelector('#equip-priority-cancel');

    const renderList = () => {
        if (!listEl) {
            return;
        }
        listEl.innerHTML = '';
        if (!useCustom) {
            listEl.classList.add('equip-priority-disabled');
        } else {
            listEl.classList.remove('equip-priority-disabled');
        }

        priorities.forEach((stat, index) => {
            const li = document.createElement('li');
            li.dataset.stat = stat;

            const labelWrap = document.createElement('span');
            labelWrap.className = 'equip-priority-label';

            const rankSpan = document.createElement('span');
            rankSpan.className = 'equip-priority-rank';
            rankSpan.textContent = `${index + 1}.`;

            const nameSpan = document.createElement('span');
            nameSpan.className = 'equip-priority-name';
            nameSpan.textContent = getEquipPriorityLabel(stat);

            labelWrap.appendChild(rankSpan);
            labelWrap.appendChild(nameSpan);

            const controls = document.createElement('div');
            controls.className = 'equip-priority-buttons';

            const upBtn = document.createElement('button');
            upBtn.type = 'button';
            upBtn.className = 'priority-btn';
            upBtn.dataset.direction = 'up';
            upBtn.setAttribute('aria-label', moveUpLabel);
            upBtn.innerHTML = '<i class="fa fa-angle-up"></i>';
            if (!useCustom || index === 0) {
                upBtn.disabled = true;
            }

            const downBtn = document.createElement('button');
            downBtn.type = 'button';
            downBtn.className = 'priority-btn';
            downBtn.dataset.direction = 'down';
            downBtn.setAttribute('aria-label', moveDownLabel);
            downBtn.innerHTML = '<i class="fa fa-angle-down"></i>';
            if (!useCustom || index === priorities.length - 1) {
                downBtn.disabled = true;
            }

            controls.appendChild(upBtn);
            controls.appendChild(downBtn);

            li.appendChild(labelWrap);
            li.appendChild(controls);

            listEl.appendChild(li);
        });
    };

    const closeModal = (sound) => {
        if (sound === 'decline' && typeof sfxDecline !== 'undefined') {
            sfxDecline.play();
        }
        if (dimTarget) {
            dimTarget.style.filter = 'brightness(100%)';
        }
        modal.style.display = 'none';
        modal.innerHTML = '';
        if (typeof continueExploring === 'function') {
            continueExploring();
        }
    };

    if (toggleEl) {
        toggleEl.addEventListener('change', () => {
            useCustom = toggleEl.checked;
            renderList();
        });
    }

    if (listEl) {
        listEl.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-direction]');
            if (!button || !useCustom || button.disabled) {
                return;
            }
            const direction = button.dataset.direction;
            const parentLi = button.closest('li');
            if (!parentLi) {
                return;
            }
            const stat = parentLi.dataset.stat;
            const currentIndex = priorities.indexOf(stat);
            if (currentIndex === -1) {
                return;
            }
            if (direction === 'up' && currentIndex > 0) {
                const temp = priorities[currentIndex - 1];
                priorities[currentIndex - 1] = priorities[currentIndex];
                priorities[currentIndex] = temp;
            } else if (direction === 'down' && currentIndex < priorities.length - 1) {
                const temp = priorities[currentIndex + 1];
                priorities[currentIndex + 1] = priorities[currentIndex];
                priorities[currentIndex] = temp;
            }
            renderList();
        });
    }

    if (saveBtn) {
        saveBtn.addEventListener('click', () => {
            if (!player.preferences) {
                player.preferences = {};
            }
            player.preferences.equipBestUseCustom = useCustom;
            player.preferences.equipBestPriorities = [...priorities];
            player.preferences.equipBestMinRarity = minimumRarityEl ? minimumRarityEl.value : minimumRarity;
            player.preferences.equipBestMinTier = minimumTierEl ? Number(minimumTierEl.value) : minimumTier;
            ensureEquipBestPriorities();
            saveData();
            if (typeof sfxConfirm !== 'undefined') {
                sfxConfirm.play();
            }
            closeModal();
        });
    }

    if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
            closeModal('decline');
        });
    }

    renderList();
}

const equipBest = () => {
    const inventoryItems = player.inventory && Array.isArray(player.inventory.equipment)
        ? player.inventory.equipment.map(item => JSON.parse(item))
        : [];
    const inventoryEquipment = inventoryItems.filter(item => !isCompanionCharm(item));
    const inventoryCompanionCharms = inventoryItems.filter(item => isCompanionCharm(item));
    const equippedItems = Array.isArray(player.equipped)
        ? player.equipped.filter(item => item && !isCompanionCharm(item))
        : [];
    const equippedCompanionCharm = getEquippedCompanionCharm();
    if (inventoryEquipment.length === 0
        && equippedItems.length === 0
        && inventoryCompanionCharms.length === 0
        && !equippedCompanionCharm) {
        if (typeof sfxDeny !== 'undefined') sfxDeny.play();
        return;
    }
    if (typeof sfxEquip !== 'undefined') sfxEquip.play();
    const allEquipment = equippedItems.concat(inventoryEquipment);
    const selected = [];
    const remaining = [];

    EQUIPMENT_SLOT_KEYS.forEach((slotKey) => {
        const slotCandidates = allEquipment.filter((item) => getEquipmentSlot(item) === slotKey);
        if (slotCandidates.length === 0) {
            return;
        }
        const lockedEquipped = equippedItems.find((item) => item.locked && getEquipmentSlot(item) === slotKey);
        if (lockedEquipped) {
            lockedEquipped.slot = slotKey;
            selected.push(lockedEquipped);
            slotCandidates.forEach((item) => {
                if (item !== lockedEquipped) {
                    remaining.push(item);
                }
            });
            return;
        }
        const eligibleCandidates = slotCandidates.filter(isEquipBestCandidateEligible);
        const currentlyEquipped = equippedItems.find((item) => getEquipmentSlot(item) === slotKey);
        if (eligibleCandidates.length === 0) {
            if (currentlyEquipped) {
                currentlyEquipped.slot = slotKey;
                selected.push(currentlyEquipped);
            }
            slotCandidates.forEach((item) => {
                if (item !== currentlyEquipped) {
                    remaining.push(item);
                }
            });
            return;
        }
        sortEquipBestCandidates(eligibleCandidates);
        const bestItem = eligibleCandidates[0];
        bestItem.slot = slotKey;
        selected.push(bestItem);
        slotCandidates.forEach((item) => {
            if (item !== bestItem) {
                remaining.push(item);
            }
        });
    });

    allEquipment.forEach((item) => {
        if (!getEquipmentSlot(item) && !remaining.includes(item)) {
            remaining.push(item);
        }
    });

    let selectedCompanionCharm = equippedCompanionCharm && equippedCompanionCharm.locked
        ? equippedCompanionCharm
        : null;
    let remainingCompanionCharms = [...inventoryCompanionCharms];
    if (!equippedCompanionCharm || !equippedCompanionCharm.locked) {
        const companionCharmCandidates = equippedCompanionCharm
            ? [equippedCompanionCharm].concat(inventoryCompanionCharms)
            : [...inventoryCompanionCharms];
        const eligibleCompanionCharms = companionCharmCandidates.filter(isEquipBestCandidateEligible);
        sortEquipBestCandidates(eligibleCompanionCharms);
        selectedCompanionCharm = eligibleCompanionCharms[0] || equippedCompanionCharm || null;
        remainingCompanionCharms = companionCharmCandidates.filter(item => item !== selectedCompanionCharm);
    }
    player.equipped = selected;
    player.companionCharm = selectedCompanionCharm;
    player.inventory.equipment = remaining
        .concat(remainingCompanionCharms)
        .filter(Boolean)
        .map(item => JSON.stringify(item));
    playerLoadStats();
    if (typeof updateCompanionUI === 'function') {
        updateCompanionUI();
    }
};

// Use the same eligibility check for the preview and the actual sale.
const matchesBulkSale = (item, filter) => {
    if (item.locked) return false;
    if (filter.type === 'rarity') {
        return filter.value === 'All' || item.rarity === filter.value;
    }
    if (filter.type !== 'tier' && filter.type !== 'level') return false;
    const maximum = filter.type === 'tier' ? MAX_EQUIPMENT_TIER : MAX_EQUIPMENT_LEVEL;
    const threshold = Number(filter.value);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > maximum) return false;
    const value = Number(filter.type === 'tier' ? (item.tier === undefined ? 1 : item.tier) : item.lvl);
    return Number.isFinite(value) && value >= 1
        && value < threshold;
};

const previewBulkSale = (filter) => {
    return player.inventory.equipment.reduce((summary, serialized) => {
        const item = JSON.parse(serialized);
        if (matchesBulkSale(item, filter)) {
            summary.count++;
            summary.gold += getEquipmentEffectiveValue(item);
        }
        return summary;
    }, { count: 0, gold: 0 });
};

const sellInventoryItems = (filter) => {
    let soldAny = false;
    player.inventory.equipment = player.inventory.equipment.filter((serialized) => {
        const item = JSON.parse(serialized);
        if (!matchesBulkSale(item, filter)) return true;
        const payout = getEquipmentEffectiveValue(item);
        player.gold += payout;
        if (typeof recordRunGoldEarned === 'function') recordRunGoldEarned(payout);
        soldAny = true;
        return false;
    });
    if (soldAny) {
        sfxSell.play();
        playerLoadStats();
    } else {
        sfxDeny.play();
    }
};

const sellAll = (rarity) => sellInventoryItems({ type: 'rarity', value: rarity });

const EQUIPMENT_STAT_ABBREVIATION_KEYS = {
    atk: 'atk',
    def: 'def',
    hp: 'hp',
    atkSpd: 'aps',
    critRate: 'c-rate',
    critDmg: 'c-dmg',
    vamp: 'vamp',
    dodge: 'dodge',
    luck: 'luck',
    fasterRun: 'stat-display.faster-run'
};

const getEquipmentStatAbbreviation = (statKey) => {
    const translationKey = EQUIPMENT_STAT_ABBREVIATION_KEYS[statKey];
    if (translationKey && typeof t === 'function') {
        const translated = t(translationKey);
        if (translated && translated !== translationKey) {
            return translated;
        }
    }
    return legacyEquipmentStatLabel(statKey);
};

const AUTO_SELL_RARITY_ORDER = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Heirloom"];

const shouldAutoSellEquipment = (equipment) => {
    if (typeof autoMode === 'undefined' || typeof autoSellRarity === 'undefined') {
        return false;
    }
    if (equipment && equipment.locked) {
        return false;
    }
    if (!autoMode) {
        return false;
    }
    const thresholdIndex = AUTO_SELL_RARITY_ORDER.indexOf(autoSellRarity);
    const itemIndex = AUTO_SELL_RARITY_ORDER.indexOf(equipment.rarity);
    const meetsRarityRule = autoSellRarity === 'all'
        || (thresholdIndex > 0 && itemIndex >= 0 && itemIndex < thresholdIndex);
    const levelThreshold = typeof autoSellBelowLevel === 'number' ? autoSellBelowLevel : 0;
    const itemLevel = Number.isFinite(equipment.lvl) ? equipment.lvl : 0;
    const meetsLevelRule = levelThreshold > 0 && itemLevel > 0 && itemLevel < levelThreshold;
    return meetsRarityRule || meetsLevelRule;
};

const autoSellEquipmentDrop = (equipment, placement, placementIndex, serializedItem) => {
    let removed = false;
    if (placement === 'inventory' && player && player.inventory && Array.isArray(player.inventory.equipment)) {
        const targetIndex = Number.isInteger(placementIndex) ? placementIndex : -1;
        if (targetIndex >= 0 && player.inventory.equipment[targetIndex] === serializedItem) {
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
        const targetIndex = Number.isInteger(placementIndex) ? placementIndex : -1;
        if (targetIndex >= 0 && player.equipped[targetIndex] === equipment) {
            player.equipped.splice(targetIndex, 1);
            removed = true;
        } else {
            const fallbackIndex = player.equipped.indexOf(equipment);
            if (fallbackIndex >= 0) {
                player.equipped.splice(fallbackIndex, 1);
                removed = true;
            } else {
                const serializedFallback = player.equipped.findIndex((item) => JSON.stringify(item) === serializedItem);
                if (serializedFallback >= 0) {
                    player.equipped.splice(serializedFallback, 1);
                    removed = true;
                }
            }
        }
    } else if (placement === COMPANION_CHARM_SLOT_KEY && player && player.companionCharm) {
        if (player.companionCharm === equipment || JSON.stringify(player.companionCharm) === serializedItem) {
            player.companionCharm = null;
            removed = true;
        }
    }

    if (!removed) {
        return { sold: false, payout: 0 };
    }

    const payout = getEquipmentEffectiveValue(equipment);
    player.gold += payout;
    if (typeof recordRunGoldEarned === 'function') {
        recordRunGoldEarned(payout);
    }
    saveData();
    playerLoadStats();
    if (typeof updateCompanionUI === 'function') {
        updateCompanionUI();
    }
    return { sold: true, payout };
};

const renderEquipmentDropPanel = (item, icon = item.icon) => `
        <div class="primary-panel" style="padding: 0.5rem; margin-top: 0.5rem;">
                <h4 class="${item.rarity}"><b>${icon}${equipmentDisplayLabel(item)}</b></h4>
                <h5 class="${item.rarity}"><b>${formatEquipmentLevelTier(item.lvl, item.tier)}</b></h5>
                <ul>
                ${item.stats.map(stat => {
        const statKey = Object.keys(stat)[0];
        const label = getEquipmentStatAbbreviation(statKey);
        const value = stat[statKey];
        return `<li>${label}${formatEquipmentValue(statKey, value, { includeSign: true })}</li>`;
    }).join('')}
            </ul>
            ${renderEquipmentSpecialBonus(item)}
        </div>`;

const createEquipmentPrint = (condition, options = {}) => {
    const { messageKey = null, ...equipmentOptions } = options;
    let item = createEquipment(false, equipmentOptions);
    const willAutoEquipCompanionCharm = isCompanionCharm(item) && !player.companionCharm;
    const willAutoEquip = !isCompanionCharm(item) && hasEmptyEquipmentSlotFor(item);
    let placementIndex = willAutoEquipCompanionCharm
        ? -1
        : (willAutoEquip
            ? (Array.isArray(player.equipped) ? player.equipped.length : -1)
            : (player.inventory && Array.isArray(player.inventory.equipment)
                ? player.inventory.equipment.length
                : -1));
    let placement = willAutoEquipCompanionCharm
        ? COMPANION_CHARM_SLOT_KEY
        : (willAutoEquip ? 'equipped' : 'inventory');
    const serializedItem = JSON.stringify(item);
    receiveEquipment(item);
    if (typeof recordRunLootDrop === 'function') {
        recordRunLootDrop(item.rarity);
    }
    const itemLabel = `<span class="${item.rarity}">${equipmentDisplayLabel(item)}</span>`;
    const panel = renderEquipmentDropPanel(item);
    const autoSellResult = shouldAutoSellEquipment(item)
        ? autoSellEquipmentDrop(item, placement, placementIndex, serializedItem)
        : { sold: false, payout: 0 };
    if (autoSellResult.sold) {
        const goldValue = nFormatter(Math.max(0, autoSellResult.payout));
        const autoSellMessage = typeof t === 'function'
            ? t('auto-sold-item', { item: itemLabel, gold: goldValue })
            : `Auto-sold ${itemLabel} for ${goldValue} gold.`;
        if (condition == "combat") {
            addCombatLog(`${autoSellMessage}<br>${panel}`);
        } else if (condition == "dungeon") {
            addDungeonLog(`${autoSellMessage}<br>${panel}`);
        }
        return {
            item,
            placement,
            index: placementIndex,
            serialized: serializedItem,
            autoSold: true
        };
    }
    if (typeof autoMode !== 'undefined' && autoMode
        && typeof autoEquipBest !== 'undefined' && autoEquipBest) {
        equipBest();
        // Equip-best can move the drop; keep its sale controls pointing at its new location.
        placementIndex = player.inventory.equipment.lastIndexOf(serializedItem);
        if (placementIndex >= 0) {
            placement = 'inventory';
        } else if (isCompanionCharm(item)) {
            placement = COMPANION_CHARM_SLOT_KEY;
            placementIndex = -1;
            item = player.companionCharm;
        } else {
            placement = 'equipped';
            placementIndex = player.equipped.findIndex(equipped => JSON.stringify(equipped) === serializedItem);
            item = player.equipped[placementIndex];
        }
        saveData();
    }
    if (condition == "combat") {
        const enemyLabel = getDisplayEnemyName(enemy.id, enemy.name);
        const msg = typeof t === 'function' ? t('enemy-dropped-item', { enemy: enemyLabel, item: itemLabel }) : `${enemyLabel} dropped ${itemLabel}.`;
        addCombatLog(`${msg}<br>${panel}`);
        checkInventoryLimit(true);
    } else if (condition == "dungeon") {
        const dungeonMessageKey = messageKey || 'you-got-item';
        const msg = typeof t === 'function' ? t(dungeonMessageKey, { item: itemLabel }) : `You got ${itemLabel}.`;
        const sellLabel = typeof t === 'function' ? t('sell') : 'Sell';
        const goldValue = nFormatter(Math.max(0, item.value));
        const lootId = `dungeon-loot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const sellButton = `<button type="button" class="dungeon-sell-button" data-loot-id="${lootId}" data-placement="${placement}" data-index="${placementIndex}" data-serialized="${encodeURIComponent(serializedItem)}" data-value="${item.value}" aria-label="${sellLabel}"><span data-i18n="sell">${sellLabel}</span><i class="fas fa-coins" style="color: #FFD700;"></i>${goldValue}</button>`;
        const headerRow = `<span class="dungeon-loot-row"><span>${msg}</span>${sellButton}</span>`;
        addDungeonLog(`${headerRow}<br>${panel}`);
        checkInventoryLimit(true);
    }
    return {
        item,
        placement,
        index: placementIndex,
        serialized: serializedItem
    };
}
