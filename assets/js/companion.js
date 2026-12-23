const defaultCompanionStats = () => ({
    hp: 0,
    atk: 0,
    def: 0,
    atkSpd: 0,
    vamp: 0,
    critRate: 0,
    critDmg: 0,
    dodge: 0,
    luck: 0,
});

let activeCompanionBonuses = defaultCompanionStats();
let activeCompanionCombatModifiers = {
    atkMultiplier: 1,
    atkSpdMultiplier: 1,
};

function getActiveCompanionBonuses() {
    return { ...activeCompanionBonuses };
}

const getCompanionExperienceMultiplier = () => {
    if (typeof player === 'undefined' || !player) {
        return 1;
    }
    const hasInsightPassive = (Array.isArray(player.skills) && player.skills.includes(PASSIVE_COMPANION_INSIGHT))
        || player.selectedPassive === PASSIVE_COMPANION_INSIGHT;
    return hasInsightPassive ? 2 : 1;
};

function resetActiveCompanionBonuses() {
    activeCompanionBonuses = defaultCompanionStats();
}

function getActiveCompanionCombatModifiers() {
    return { ...activeCompanionCombatModifiers };
}

function resetActiveCompanionCombatModifiers() {
    activeCompanionCombatModifiers = {
        atkMultiplier: 1,
        atkSpdMultiplier: 1,
    };
}

function setActiveCompanionCombatModifiers(modifiers = {}) {
    activeCompanionCombatModifiers = {
        atkMultiplier: Number.isFinite(modifiers.atkMultiplier) ? modifiers.atkMultiplier : 1,
        atkSpdMultiplier: Number.isFinite(modifiers.atkSpdMultiplier) ? modifiers.atkSpdMultiplier : 1,
    };
    updateCompanionUI();
}

function getActiveCompanionCharmBonuses(companion = activeCompanion) {
    if (!companion || !companion.isActive || typeof getCompanionCharmBonuses !== 'function') {
        return {
            atk: 0,
            atkSpd: 0,
            critRate: 0,
            critDmg: 0,
        };
    }
    return getCompanionCharmBonuses();
}

function getCompanionCombatStats(companion = activeCompanion) {
    if (!companion) {
        return {
            atk: 0,
            atkSpd: 0,
            critRate: 0,
            critDmg: 0,
        };
    }
    const charmBonuses = getActiveCompanionCharmBonuses(companion);
    const modifiers = companion.isActive ? getActiveCompanionCombatModifiers() : { atkMultiplier: 1, atkSpdMultiplier: 1 };
    const atk = Math.max(1, Math.round((companion.atk + (charmBonuses.atk || 0)) * (modifiers.atkMultiplier || 1)));
    const atkSpd = Math.min(2.75, (companion.atkSpd * (1 + ((charmBonuses.atkSpd || 0) / 100))) * (modifiers.atkSpdMultiplier || 1));
    return {
        atk,
        atkSpd,
        critRate: companion.critRate + (charmBonuses.critRate || 0),
        critDmg: companion.critDmg + (charmBonuses.critDmg || 0),
    };
}

const getCompanionOptionsFromTemplate = (template = {}) => ({
    passives: template.passives || [],
    passiveDescriptionKey: template.passiveDescriptionKey || null,
    baseCritRate: template.baseCritRate,
    baseCritDmg: template.baseCritDmg,
    atkSpdBase: template.atkSpdBase,
    atkSpdGrowth: template.atkSpdGrowth,
});

const COMPANION_STAT_ORDER = ['atk', 'hp', 'def', 'atkSpd', 'critRate', 'critDmg', 'dodge', 'vamp', 'luck'];
const COMPANION_STAT_CONFIG = {
    atk: { labelKey: 'companion-stat-atk', suffix: '%', precision: 1, iconClass: 'ra ra-sword' },
    hp: { labelKey: 'companion-stat-hp', suffix: '%', precision: 1, iconClass: 'fas fa-heart' },
    def: { labelKey: 'companion-stat-def', suffix: '%', precision: 1, iconClass: 'ra ra-round-shield' },
    atkSpd: { labelKey: 'companion-stat-atkspd', suffix: '%', precision: 1, iconClass: 'ra ra-plain-dagger' },
    critRate: { labelKey: 'companion-stat-critRate', suffix: '%', precision: 1, iconClass: 'ra ra-lightning-bolt' },
    critDmg: { labelKey: 'companion-stat-critDmg', suffix: '%', precision: 1, iconClass: 'ra ra-focused-lightning' },
    dodge: { labelKey: 'companion-stat-dodge', suffix: '%', precision: 1, iconClass: 'ra ra-player-dodge' },
    vamp: { labelKey: 'companion-stat-vamp', suffix: '%', precision: 1, iconClass: 'ra ra-dripping-blade' },
    luck: { labelKey: 'companion-stat-luck', suffix: '%', precision: 1, iconClass: 'ra ra-perspective-dice-one' },
};

const formatBonusValue = (value, precision = 1) => {
    const fixed = value.toFixed(precision);
    return fixed.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
};

const buildCompanionBonusList = (companion) => {
    if (!companion) {
        return { html: '', hasBonuses: false };
    }
    const bonuses = companion.calculateBonuses();
    const lines = [];

    COMPANION_STAT_ORDER.forEach(stat => {
        const config = COMPANION_STAT_CONFIG[stat];
        if (!config) return;
        const rawValue = Number(bonuses[stat] || 0);
        if (Math.abs(rawValue) < 0.001) return;
        const precision = config.precision !== undefined ? config.precision : (Math.abs(rawValue) >= 10 ? 0 : 1);
        const valueStr = formatBonusValue(rawValue, precision);
        const suffix = config.suffix || '';
        const label = typeof t === 'function' ? t(config.labelKey) : config.labelKey;
        const iconClass = config.iconClass || '';
        const icon = iconClass ? `<i class="bonus-icon ${iconClass}" aria-hidden="true"></i>` : '';
        const srLabel = label ? `<span class="sr-only">${label}</span>` : '';
        lines.push(`<li>${icon}${srLabel}<span class="bonus-value">+${valueStr}${suffix}</span></li>`);
    });

    if (!lines.length) {
        return { html: '', hasBonuses: false };
    }

    return {
        html: `<ul class="companion-bonus-list">${lines.join('')}</ul>`,
        hasBonuses: true,
    };
};

function applyActiveCompanionBonuses(companion) {
    if (!player) {
        return;
    }

    const emptyStats = defaultCompanionStats();
    let bonuses = emptyStats;

    if (companion) {
        bonuses = { ...emptyStats, ...companion.calculateBonuses() };
    }

    activeCompanionBonuses = { ...emptyStats, ...bonuses };

    if (typeof calculateStats === 'function') {
        calculateStats();
    }
    if (typeof playerLoadStats === 'function') playerLoadStats();
}

const valueOr = (value, fallback) => (value === undefined || value === null ? fallback : value);

const COMPANION_NAME_LIMIT = 20;

// Combat and dungeon logs interpolate the name into HTML, including after import.
function normalizeCompanionName(value) {
    if (typeof value !== 'string' || /[<>]/.test(value)) return '';
    return Array.from(value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
        .replace(/\s+/g, ' ').trim()).slice(0, COMPANION_NAME_LIMIT).join('').trim();
}

class Companion {
    constructor(id, nameKey, rarity, baseHp, baseAtk, options = {}) {
        this.id = id;
        this.nameKey = nameKey;
        this.rarity = rarity;
        this.level = 1;
        this.experience = 0;
        this.baseHp = baseHp;
        this.baseAtk = baseAtk;
        this.passives = options.passives || [];
        this.passiveDescriptionKey = options.passiveDescriptionKey || null;
        this.baseCritRate = valueOr(options.baseCritRate, 50);
        this.baseCritDmg = valueOr(options.baseCritDmg, 50);
        this.atkSpdBase = valueOr(options.atkSpdBase, 0.4);
        this.atkSpdGrowth = valueOr(options.atkSpdGrowth, 0.02);
        this.isActive = false;
        this.refreshBaseStats();
    }

    get name() {
        return this.customName || t(this.nameKey);
    }

    checkEvolution() {
        let current = companionTypes.find(c => c.id === this.id);
        while (current && current.evolvesTo && this.level >= current.evolveLevel) {
            const next = companionTypes.find(c => c.id === current.evolvesTo);
            if (!next) {
                break;
            }
            const oldName = this.name;
            this.id = next.id;
            this.applyTemplate(next);
            this.refreshBaseStats();
            if (this.isActive) {
                applyActiveCompanionBonuses(this);
            }
            if (typeof addCombatLog === 'function') {
                addCombatLog(t('companion-evolved', { oldName, name: t(this.nameKey) }));
            }
            current = next;
        }
    }

    applyTemplate(template) {
        if (!template) {
            return;
        }
        this.nameKey = template.nameKey;
        this.rarity = template.rarity;
        this.baseHp = template.baseHp;
        this.baseAtk = template.baseAtk;
        this.passives = template.passives || this.passives || [];
        this.passiveDescriptionKey = template.passiveDescriptionKey || this.passiveDescriptionKey || null;
        if (template.baseCritRate !== undefined) {
            this.baseCritRate = template.baseCritRate;
            this.critRate = this.baseCritRate;
        }
        if (template.baseCritDmg !== undefined) {
            this.baseCritDmg = template.baseCritDmg;
            this.critDmg = this.baseCritDmg;
        }
        if (template.atkSpdBase !== undefined) {
            this.atkSpdBase = template.atkSpdBase;
        }
        if (template.atkSpdGrowth !== undefined) {
            this.atkSpdGrowth = template.atkSpdGrowth;
        }
    }

    refreshBaseStats() {
        this.hp = this.calculateHp();
        this.atk = this.calculateAtk();
        this.atkSpd = this.calculateAtkSpd();
        this.critRate = this.baseCritRate;
        this.critDmg = this.baseCritDmg;
    }

    calculateHp() {
        return Math.floor(this.baseHp * (1 + (this.level - 1) * 0.1));
    }

    calculateAtk() {
        return Math.floor(this.baseAtk * (1 + (this.level - 1) * 0.1));
    }

    calculateAtkSpd() {
        // Increase attack speed slightly with each level
        return Math.min(2.75, this.atkSpdBase + (this.level - 1) * this.atkSpdGrowth);
    }

    gainExperience(amount) {
        this.experience += amount;
        let expRequired = this.getExperienceRequired();
        while (this.experience >= expRequired) {
            this.experience -= expRequired;
            this.levelUp();
            expRequired = this.getExperienceRequired();
        }
        saveCompanions();
        if (this === activeCompanion) {
            updateCompanionUI();
        }
    }

    getExperienceRequired() {
        const growthRate = 1.015;
        return Math.floor(100 * this.level * Math.pow(growthRate, Math.max(0, this.level - 1)));
    }

    levelUp() {
        this.level += 1;
        this.refreshBaseStats();
        addCombatLog(t('companion-level-up', { name: this.name, old: this.level - 1, level: this.level }));
        this.checkEvolution();
        if (this.isActive) {
            applyActiveCompanionBonuses(this);
        }
        updateCompanionUI();
    }

    attack(enemy) {
        if (!this.isActive) return 0;

        const combatStats = getCompanionCombatStats(this);
        const damage = Math.max(1, Math.floor(combatStats.atk - (enemy.stats.def / 2)));
        enemy.hp -= damage;
        addDungeonLog(t('companion-attack', { name: this.name, damage }));
        return damage;
    }

    activate() {
        this.isActive = true;
        resetActiveCompanionCombatModifiers();
        applyActiveCompanionBonuses(this);
        updateCompanionUI();
    }

    deactivate() {
        this.isActive = false;
        resetActiveCompanionCombatModifiers();
        applyActiveCompanionBonuses(null);
        updateCompanionUI();
    }

    calculateBonuses() {
        const totals = defaultCompanionStats();
        this.passives.forEach(passive => {
            if (!passive || !passive.stat) return;
            const perLevel = passive.perLevel || 0;
            const base = passive.base || 0;
            let value = base + perLevel * (this.level - 1);
            if (typeof passive.max === 'number') {
                value = Math.min(value, passive.max);
            }
            const stat = passive.stat;
            totals[stat] = (totals[stat] || 0) + value;
        });
        return totals;
    }
}

// Available companions list
const companionTypes = [
    {
        id: 1,
        nameKey: "companion-wolf-pup",
        rarity: "Common",
        baseHp: 20,
        baseAtk: 80,
        evolvesTo: 6,
        evolveLevel: 10,
        passives: [
            { stat: 'atk', base: 0.1, perLevel: 0.1 },
            { stat: 'critRate', base: 0.1, perLevel: 0.1 }
        ],
        passiveDescriptionKey: 'companion-passive-wolf-pup',
        baseCritRate: 35,
        baseCritDmg: 60,
        atkSpdBase: 0.55,
        atkSpdGrowth: 0.022,
    },
    {
        id: 2,
        nameKey: "companion-fairy-helper",
        rarity: "Uncommon",
        baseHp: 15,
        baseAtk: 150,
        evolvesTo: 7,
        evolveLevel: 20,
        passives: [
            { stat: 'hp', base: 0.1, perLevel: 0.1 },
            { stat: 'vamp', base: 0.1, perLevel: 0.1 },
        ],
        passiveDescriptionKey: 'companion-passive-fairy-helper',
        baseCritRate: 25,
        baseCritDmg: 50,
        atkSpdBase: 0.48,
        atkSpdGrowth: 0.018,
    },
    {
        id: 3,
        nameKey: "companion-mini-dragon",
        rarity: "Rare",
        baseHp: 30,
        baseAtk: 280,
        evolvesTo: 8,
        evolveLevel: 30,
        passives: [
            { stat: 'atk', base: 0.1, perLevel: 0.1 },
            { stat: 'critDmg', base: 0.1, perLevel: 0.1 },
        ],
        passiveDescriptionKey: 'companion-passive-mini-dragon',
        baseCritRate: 45,
        baseCritDmg: 65,
        atkSpdBase: 0.5,
        atkSpdGrowth: 0.02,
    },
    {
        id: 4,
        nameKey: "companion-shadow-cat",
        rarity: "Epic",
        baseHp: 40,
        baseAtk: 450,
        evolvesTo: 9,
        evolveLevel: 40,
        passives: [
            { stat: 'atkSpd', base: 0.1, perLevel: 0.1 },
            { stat: 'dodge', base: 0.1, perLevel: 0.1 },
        ],
        passiveDescriptionKey: 'companion-passive-shadow-cat',
        baseCritRate: 40,
        baseCritDmg: 60,
        atkSpdBase: 0.6,
        atkSpdGrowth: 0.024,
    },
    {
        id: 5,
        nameKey: "companion-phoenix-chick",
        rarity: "Legendary",
        baseHp: 60,
        baseAtk: 560,
        evolvesTo: 10,
        evolveLevel: 50,
        passives: [
            { stat: 'hp', base: 0.1, perLevel: 0.1 },
            { stat: 'luck', base: 0.1, perLevel: 0.1 },
        ],
        passiveDescriptionKey: 'companion-passive-phoenix-chick',
        baseCritRate: 30,
        baseCritDmg: 70,
        atkSpdBase: 0.46,
        atkSpdGrowth: 0.02,
    },
    {
        id: 6,
        nameKey: "companion-wolf",
        rarity: "Uncommon",
        baseHp: 40,
        baseAtk: 150,
        obtainable: false,
        evolvesTo: 11,
        evolveLevel: 30,
        passives: [
            { stat: 'atk', base: 1, perLevel: 0.1 },
            { stat: 'critRate', base: 1, perLevel: 0.1 },
        ],
        passiveDescriptionKey: 'companion-passive-wolf',
        baseCritRate: 40,
        baseCritDmg: 70,
        atkSpdBase: 0.65,
        atkSpdGrowth: 0.026,
    },
    {
        id: 7,
        nameKey: "companion-fairy-guardian",
        rarity: "Rare",
        baseHp: 55,
        baseAtk: 250,
        obtainable: false,
        evolvesTo: 14,
        evolveLevel: 45,
        passives: [
            { stat: 'hp', base: 1.5, perLevel: 0.11 },
            { stat: 'vamp', base: 1.5, perLevel: 0.11 },
        ],
        passiveDescriptionKey: 'companion-passive-fairy-guardian',
        baseCritRate: 30,
        baseCritDmg: 55,
        atkSpdBase: 0.52,
        atkSpdGrowth: 0.02,
    },
    {
        id: 8,
        nameKey: "companion-young-dragon",
        rarity: "Epic",
        baseHp: 70,
        baseAtk: 420,
        obtainable: false,
        evolvesTo: 16,
        evolveLevel: 60,
        passives: [
            { stat: 'atk', base: 2, perLevel: 0.12 },
            { stat: 'critDmg', base: 2, perLevel: 0.12 },
        ],
        passiveDescriptionKey: 'companion-passive-young-dragon',
        baseCritRate: 50,
        baseCritDmg: 80,
        atkSpdBase: 0.58,
        atkSpdGrowth: 0.024,
    },
    {
        id: 9,
        nameKey: "companion-night-panther",
        rarity: "Legendary",
        baseHp: 90,
        baseAtk: 700,
        obtainable: false,
        passives: [
            { stat: 'atkSpd', base: 2.5, perLevel: 0.13 },
            { stat: 'dodge', base: 2.5, perLevel: 0.13 },
        ],
        passiveDescriptionKey: 'companion-passive-night-panther',
        baseCritRate: 45,
        baseCritDmg: 75,
        atkSpdBase: 0.7,
        atkSpdGrowth: 0.028,
    },
    {
        id: 10,
        nameKey: "companion-phoenix",
        rarity: "Legendary",
        baseHp: 90,
        baseAtk: 700,
        obtainable: false,
        passives: [
            { stat: 'hp', base: 2.5, perLevel: 0.13 },
            { stat: 'atk', base: 1, perLevel: 0.08 },
            { stat: 'luck', base: 2.5, perLevel: 0.13 },
        ],
        passiveDescriptionKey: 'companion-passive-phoenix',
        baseCritRate: 35,
        baseCritDmg: 85,
        atkSpdBase: 0.52,
        atkSpdGrowth: 0.025,
    },
    {
        id: 11,
        nameKey: "companion-dire-wolf",
        rarity: "Rare",
        baseHp: 55,
        baseAtk: 250,
        obtainable: false,
        evolvesTo: 12,
        evolveLevel: 50,
        passives: [
            { stat: 'atk', base: 1.5, perLevel: 0.11 },
            { stat: 'critRate', base: 1.5, perLevel: 0.11 },
        ],
        passiveDescriptionKey: 'companion-passive-dire-wolf',
        baseCritRate: 45,
        baseCritDmg: 72,
        atkSpdBase: 0.67,
        atkSpdGrowth: 0.026,
    },
    {
        id: 12,
        nameKey: "companion-moonfang-alpha",
        rarity: "Epic",
        baseHp: 70,
        baseAtk: 420,
        obtainable: false,
        evolvesTo: 13,
        evolveLevel: 70,
        passives: [
            { stat: 'atk', base: 2, perLevel: 0.12 },
            { stat: 'critRate', base: 2, perLevel: 0.12 },
        ],
        passiveDescriptionKey: 'companion-passive-moonfang-alpha',
        baseCritRate: 50,
        baseCritDmg: 76,
        atkSpdBase: 0.69,
        atkSpdGrowth: 0.027,
    },
    {
        id: 13,
        nameKey: "companion-fenrir",
        rarity: "Legendary",
        baseHp: 90,
        baseAtk: 700,
        obtainable: false,
        passives: [
            { stat: 'atk', base: 2.5, perLevel: 0.13 },
            { stat: 'critRate', base: 2.5, perLevel: 0.13 },
        ],
        passiveDescriptionKey: 'companion-passive-fenrir',
        baseCritRate: 55,
        baseCritDmg: 80,
        atkSpdBase: 0.72,
        atkSpdGrowth: 0.028,
    },
    {
        id: 14,
        nameKey: "companion-fairy-sovereign",
        rarity: "Epic",
        baseHp: 70,
        baseAtk: 420,
        obtainable: false,
        evolvesTo: 15,
        evolveLevel: 70,
        passives: [
            { stat: 'hp', base: 2, perLevel: 0.12 },
            { stat: 'vamp', base: 2, perLevel: 0.12 },
        ],
        passiveDescriptionKey: 'companion-passive-fairy-sovereign',
        baseCritRate: 35,
        baseCritDmg: 58,
        atkSpdBase: 0.55,
        atkSpdGrowth: 0.022,
    },
    {
        id: 15,
        nameKey: "companion-lifebloom-seraph",
        rarity: "Legendary",
        baseHp: 90,
        baseAtk: 700,
        obtainable: false,
        passives: [
            { stat: 'hp', base: 2.5, perLevel: 0.13 },
            { stat: 'vamp', base: 2.5, perLevel: 0.13 },
        ],
        passiveDescriptionKey: 'companion-passive-lifebloom-seraph',
        baseCritRate: 40,
        baseCritDmg: 62,
        atkSpdBase: 0.58,
        atkSpdGrowth: 0.024,
    },
    {
        id: 16,
        nameKey: "companion-elder-dragon",
        rarity: "Legendary",
        baseHp: 90,
        baseAtk: 700,
        obtainable: false,
        passives: [
            { stat: 'atk', base: 2.5, perLevel: 0.13 },
            { stat: 'critDmg', base: 2.5, perLevel: 0.13 },
        ],
        passiveDescriptionKey: 'companion-passive-elder-dragon',
        baseCritRate: 55,
        baseCritDmg: 90,
        atkSpdBase: 0.6,
        atkSpdGrowth: 0.026,
    },
];

// Walks the evolvesTo links to list every later form of a companion line.
const getCompanionEvolutionChain = (companionId) => {
    const chain = [];
    const seen = new Set([companionId]);
    let current = companionTypes.find(c => c.id === companionId);
    while (current && current.evolvesTo && !seen.has(current.evolvesTo)) {
        const next = companionTypes.find(c => c.id === current.evolvesTo);
        if (!next) {
            break;
        }
        chain.push(next.id);
        seen.add(next.id);
        current = next;
    }
    return chain;
};

const getNextCompanionEvolution = (companion) => {
    if (!companion) {
        return null;
    }
    const template = companionTypes.find(c => c.id === companion.id);
    if (!template || !template.evolvesTo) {
        return null;
    }
    const next = companionTypes.find(c => c.id === template.evolvesTo);
    return next ? { template: next, evolveLevel: template.evolveLevel } : null;
};

// Player's companions
let playerCompanions = [];
let companionsInitialized = false;
let activeCompanion = null;

const PERMANENT_COMPANION_UNLOCK_PROGRESS_KEY = 'permanentCompanionUnlockProgress';
const PERMANENT_COMPANION_UNLOCKS = {
    2: { requiredFinds: 100 },
    3: { requiredFinds: 250 },
    4: { requiredFinds: 500 },
    5: { requiredFinds: 1000 },
};

const getDefaultPermanentCompanionUnlockProgress = () => Object.keys(PERMANENT_COMPANION_UNLOCKS).reduce((progress, companionId) => {
    progress[companionId] = 0;
    return progress;
}, {});

function normalizePermanentCompanionUnlockProgress(savedProgress) {
    const progress = getDefaultPermanentCompanionUnlockProgress();

    Object.keys(progress).forEach(companionId => {
        const savedValue = savedProgress && typeof savedProgress[companionId] === 'object'
            ? savedProgress[companionId].progress
            : savedProgress && savedProgress[companionId];
        const numericValue = Number(savedValue);
        if (Number.isFinite(numericValue) && numericValue > 0) {
            progress[companionId] = Math.floor(numericValue);
        }
    });

    return progress;
}

function loadPermanentCompanionUnlockProgress() {
    const savedProgress = typeof player !== 'undefined' && player
        ? player[PERMANENT_COMPANION_UNLOCK_PROGRESS_KEY]
        : null;
    const progress = normalizePermanentCompanionUnlockProgress(savedProgress);

    if (typeof player !== 'undefined' && player) {
        player[PERMANENT_COMPANION_UNLOCK_PROGRESS_KEY] = progress;
    }

    return progress;
}

function isPermanentCompanionUnlocked(companionId, progress = loadPermanentCompanionUnlockProgress()) {
    const unlock = PERMANENT_COMPANION_UNLOCKS[companionId];
    return !!unlock && (progress[companionId] || 0) >= unlock.requiredFinds;
}

function getPermanentStartingCompanionIds() {
    const progress = loadPermanentCompanionUnlockProgress();
    return Object.keys(PERMANENT_COMPANION_UNLOCKS)
        .map(Number)
        .filter(companionId => isPermanentCompanionUnlocked(companionId, progress));
}

function getPermanentCompanionFindCredit() {
    let curseLevel = 1;

    if (typeof player !== 'undefined' && player && Number.isFinite(Number(player.selectedCurseLevel))) {
        curseLevel = Number(player.selectedCurseLevel);
    } else if (typeof dungeon !== 'undefined' && dungeon && dungeon.settings && Number.isFinite(Number(dungeon.settings.enemyScaling))) {
        curseLevel = getCurseLevelFromEnemyScaling(dungeon.settings.enemyScaling);
    }

    return Math.max(MIN_CURSE_LEVEL, Math.min(MAX_STANDARD_CURSE_LEVEL, Math.round(curseLevel)));
}

function announcePermanentCompanionUnlock(companionId) {
    if (typeof addDungeonLog !== 'function') {
        return;
    }

    const template = companionTypes.find(c => c.id === companionId);
    if (!template) {
        return;
    }

    const name = typeof t === 'function' ? t(template.nameKey) : template.nameKey;
    const message = typeof t === 'function'
        ? t('companion-permanent-unlocked', { rarity: template.rarity, name })
        : `<span class="${template.rarity}">${name}</span> will join every new run.`;
    addDungeonLog(message);
}

function recordPermanentCompanionFind(companionId) {
    const unlock = PERMANENT_COMPANION_UNLOCKS[companionId];
    if (!unlock) {
        return;
    }

    const progress = loadPermanentCompanionUnlockProgress();
    const previousProgress = progress[companionId] || 0;
    if (previousProgress >= unlock.requiredFinds) {
        return;
    }

    progress[companionId] = Math.min(unlock.requiredFinds, previousProgress + getPermanentCompanionFindCredit());

    if (progress[companionId] >= unlock.requiredFinds) {
        announcePermanentCompanionUnlock(companionId);
    }
}

function getPermanentCompanionUnlockProgressHtml(companionId) {
    const unlock = PERMANENT_COMPANION_UNLOCKS[companionId];
    if (!unlock) {
        return '';
    }

    const progress = loadPermanentCompanionUnlockProgress();
    if (isPermanentCompanionUnlocked(companionId, progress)) {
        return '';
    }

    const currentProgress = Math.min(unlock.requiredFinds, progress[companionId] || 0);
    const progressPercent = Math.max(0, Math.min(100, (currentProgress / unlock.requiredFinds) * 100));

    return `
        <div class="companion-unlock-status">
            <p><span data-i18n="unlock-item">Unlock</span>: ${currentProgress}/${unlock.requiredFinds}</p>
            <div class="companion-unlock-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${unlock.requiredFinds}" aria-valuenow="${currentProgress}">
                <div class="companion-unlock-progress-fill" style="width: ${progressPercent.toFixed(2)}%"></div>
            </div>
        </div>
    `;
}

function grantStartingCompanions() {
    [1, ...getPermanentStartingCompanionIds()].forEach(companionId => {
        giveCompanion(companionId, { announce: false, save: false });
    });
    saveCompanions();
}

// Initialize companions from localStorage or create default ones
function initCompanions() {
    const savedCompanions = typeof readSaveStorage === 'function'
        ? readSaveStorage('playerCompanions') : localStorage.getItem('playerCompanions');
    if (savedCompanions && savedCompanions !== "[]") {
        const parsedCompanions = JSON.parse(savedCompanions);
        playerCompanions = parsedCompanions.map(data => {
            const type = companionTypes.find(c => c.id === data.id) || {};
            const comp = new Companion(
                data.id,
                data.nameKey || type.nameKey,
                data.rarity || type.rarity,
                valueOr(data.baseHp, type.baseHp),
                valueOr(data.baseAtk, type.baseAtk),
                getCompanionOptionsFromTemplate(type)
            );
            comp.customName = normalizeCompanionName(data.customName);
            comp.level = data.level;
            comp.experience = data.experience === undefined ? 0 : data.experience;
            comp.refreshBaseStats();
            comp.isActive = data.isActive;
            if (Array.isArray(data.passives) && data.passives.length && !type.passives) {
                comp.passives = data.passives;
            }
            // Saved companions may already exceed newly added evolution levels
            comp.checkEvolution();
            return comp;
        });

        // Find active companion
        activeCompanion = playerCompanions.find(comp => comp.isActive) || null;
        applyActiveCompanionBonuses(activeCompanion);
    } else {
        grantStartingCompanions();
    }

    companionsInitialized = true;
    updateCompanionUI();
}

// Give a new companion to the player
function giveCompanion(companionId, options = {}) {
    // Check if player already has this companion
    if (playerCompanions.some(c => c.id === companionId)) {
        return null;
    }

    const announce = options.announce !== false;
    const shouldSave = options.save !== false;

    const template = companionTypes.find(c => c.id === companionId);
    if (template) {
        const newCompanion = new Companion(
            template.id,
            template.nameKey,
            template.rarity,
            template.baseHp,
            template.baseAtk,
            getCompanionOptionsFromTemplate(template)
        );
        playerCompanions.push(newCompanion);
        if (shouldSave) {
            saveCompanions();
        }
        if (announce) {
            addDungeonLog(t('companion-found', {
                rarity: newCompanion.rarity,
                name: newCompanion.name,
            }));
        }
        return newCompanion;
    }
    return null;
}

function updateCompanionUI() {
    const companionName = document.getElementById('companion-name');
    const companionExp = document.getElementById('companion-exp');
    const companionAtk = document.getElementById('companion-atk');
    const companionBonus = document.getElementById('companion-bonus');
    const companionAtkSpd = document.getElementById('companion-atkspd');
    const summonBtn = document.getElementById('summon-companion');
    const portrait = document.getElementById('companion-portrait');
    const stats = document.getElementById('companion-stats');
    if (stats) stats.hidden = !activeCompanion;

    if (activeCompanion) {
        if (portrait) portrait.setAttribute('data-companion', activeCompanion.id);
        const combatStats = getCompanionCombatStats(activeCompanion);
        companionName.removeAttribute('data-i18n');
        companionName.removeAttribute('data-i18n-params');
        companionName.textContent = `${activeCompanion.name} ${t('level-value', { level: activeCompanion.level })}`;
        companionName.className = activeCompanion.rarity;
        companionExp.textContent = `${t('experience-short')} ${nFormatter(Math.floor(activeCompanion.experience))} / ${nFormatter(activeCompanion.getExperienceRequired())}`;
        companionExp.classList.remove('hidden');
        companionAtk.textContent = combatStats.atk;
        companionAtkSpd.textContent = combatStats.atkSpd.toFixed(2);
        const bonusSummary = buildCompanionBonusList(activeCompanion);
        const passiveKey = activeCompanion.passiveDescriptionKey;
        if (bonusSummary.hasBonuses || passiveKey) {
            const header = `<h4 data-i18n="companion-bond"></h4>`;
            companionBonus.innerHTML = `${header}${bonusSummary.html}`;
            applyTranslations(companionBonus);
        } else {
            companionBonus.innerHTML = '';
        }
        summonBtn.textContent = t('change');
        summonBtn.classList.remove('attention');
    } else {
        if (portrait) portrait.removeAttribute('data-companion');
        companionName.setAttribute('data-i18n', 'none');
        companionName.textContent = t('none');
        companionName.className = "";
        companionExp.textContent = '';
        companionExp.classList.add('hidden');
        companionAtk.textContent = "0";
        companionBonus.innerHTML = '';
        companionAtkSpd.textContent = "0";
        summonBtn.textContent = t('summon');
        summonBtn.classList.add('attention');
    }
    
    summonBtn.classList.remove('hidden');
    summonBtn.onclick = openCompanionModal;
    if (typeof updateExploreButtonAttention === 'function') {
        updateExploreButtonAttention();
    }
}

// Open companion selection modal
function openCompanionModal() {
    const modal = document.getElementById('companionModal');
    const companionList = document.getElementById('available-companions');
    sfxOpen.play();
    const dimDungeon = document.querySelector('#dungeon-main');
    dimDungeon.style.filter = 'brightness(50%)';
    
    renderCompanionList(companionList);
    modal.style.display = 'flex';
}

function editCompanionName(list, companion) {
    sfxOpen.play();
    const form = document.createElement('form');
    form.className = 'companion-editor';
    form.innerHTML = `
        <label><span></span><input type="text" dir="auto" autocomplete="off" pattern="[^<>]*"></label>
        <button type="submit" data-i18n="confirm"></button>
        <button type="button" data-i18n="cancel"></button>`;
    const input = form.querySelector('input');
    const species = t(companion.nameKey);
    form.querySelector('span').textContent = t('bestiary-rename-prompt', { name: species });
    input.placeholder = species;
    input.value = companion.customName || '';
    input.maxLength = COMPANION_NAME_LIMIT;
    const back = () => {
        renderCompanionList(list);
        list.querySelector(`[data-companion="${companion.id}"] + button`).focus();
    };
    const cancel = () => {
        sfxDecline.play();
        back();
    };
    form.querySelector('[type=button]').onclick = cancel;
    input.onkeydown = event => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            cancel();
        }
    };
    form.onsubmit = event => {
        event.preventDefault();
        companion.customName = normalizeCompanionName(input.value);
        saveCompanions();
        updateCompanionUI();
        sfxConfirm.play();
        back();
    };
    applyTranslations(form);
    list.innerHTML = '';
    list.appendChild(form);
    input.focus();
    input.select();
}

function renderCompanionList(companionList) {
    companionList.innerHTML = '';

    const makeOption = () => {
        const option = document.createElement('div');
        option.className = 'companion-option';
        option.setAttribute('role', 'button');
        option.tabIndex = 0;
        option.onkeydown = event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                option.click();
            }
        };
        return option;
    };

    // Add option to dismiss companion
    if (activeCompanion) {
        const dismissOption = makeOption();

        const dismissHeader = document.createElement('h4');
        dismissHeader.setAttribute('data-i18n', 'dismiss-companion');
        dismissHeader.textContent = 'Dismiss Companion';

        const dismissText = document.createElement('p');
        dismissText.setAttribute('data-i18n', 'send-away');
        dismissText.setAttribute('data-i18n-params', JSON.stringify({ name: activeCompanion.name }));
        dismissText.textContent = `Send ${activeCompanion.name} away`;

        dismissOption.appendChild(dismissHeader);
        dismissOption.appendChild(dismissText);
        dismissOption.onclick = dismissCompanion;
        companionList.appendChild(dismissOption);
    }

    // Add each companion as an option
    playerCompanions.forEach(companion => {
        const option = makeOption();
        option.classList.add(companion.rarity);
        option.setAttribute('data-companion', companion.id);
        const bonusSummary = buildCompanionBonusList(companion);
        const passiveKey = companion.passiveDescriptionKey;
        const combatStats = getCompanionCombatStats(companion);
        const unlockProgress = getPermanentCompanionUnlockProgressHtml(companion.id);
        const nextEvolution = getNextCompanionEvolution(companion);
        option.innerHTML = `
            <h4 dir="auto"></h4>
            <p><span data-i18n="level">Level</span>: ${companion.level}</p>
            <p><span data-i18n="atk">ATK:</span> ${combatStats.atk}</p>
            <p><span data-i18n="aps">APS:</span> ${combatStats.atkSpd.toFixed(2)}</p>
            ${bonusSummary.html}
            ${passiveKey ? `<p class="companion-passive" data-i18n="${passiveKey}"></p>` : ''}
            ${nextEvolution ? `<p class="companion-evolution ${nextEvolution.template.rarity}">${t('companion-evolves-at', { level: nextEvolution.evolveLevel, rarity: t(nextEvolution.template.rarity.toLowerCase()) })}</p>` : ''}
            ${unlockProgress}
        `;
        if (companion.isActive) {
            option.classList.add('active-companion');
        }
        option.onclick = () => selectCompanion(companion.id);
        option.querySelector('h4').textContent = companion.customName
            ? `${companion.name} (${t(companion.nameKey)})` : companion.name;
        // Keep editing separate from the keyboard-accessible summon action.
        const row = document.createElement('div');
        row.className = 'companion-row';
        const rename = document.createElement('button');
        rename.type = 'button';
        rename.className = 'icon-action companion-rename';
        rename.title = `${t('rename')}: ${companion.name}`;
        rename.setAttribute('aria-label', rename.title);
        rename.innerHTML = '<i class="fa fa-pen" aria-hidden="true"></i>';
        rename.onclick = () => editCompanionName(companionList, companion);
        row.append(option, rename);
        companionList.appendChild(row);
    });

    applyTranslations(companionList);
}

// Close companion modal
function closeCompanionModal() {
    sfxDecline.play();
    document.getElementById('companionModal').style.display = 'none';
    const dimDungeon = document.querySelector('#dungeon-main');
    dimDungeon.style.filter = 'brightness(100%)';
}

// Select a companion
function selectCompanion(companionId) {
    // Deactivate current companion
    if (activeCompanion) {
        activeCompanion.deactivate();
    }
    
    // Activate selected companion
    const selected = playerCompanions.find(c => c.id === companionId);
    if (selected) {
        activeCompanion = selected;
        activeCompanion.activate();

    }
    
    saveCompanions();
    closeCompanionModal();
}

// Dismiss active companion
function dismissCompanion() {
    if (activeCompanion) {

        activeCompanion.deactivate();
        activeCompanion = null;
        updateCompanionUI();
        saveCompanions();
    }
    closeCompanionModal();
}

// Save companions to localStorage
function saveCompanions() {
    companionsInitialized = true;
    // Companion-only actions must also advance the complete local save, so a
    // previous native snapshot cannot undo a newer roster on the next launch.
    if (typeof saveData === 'function') saveData();
    else persistCompanions();
}

function persistCompanions() {
    try {
        localStorage.setItem('playerCompanions', JSON.stringify(playerCompanions));
        if (typeof recoveredSaveData !== 'undefined') recoveredSaveData.delete('playerCompanions');
        return true;
    } catch (error) {
        console.warn('Could not save companions to localStorage:', error);
        return false;
    }
}

// Find companion after combat
function findCompanionAfterCombat(enemyLevel) {
    const baseChance = 0.08;
    const luckValue = player && player.stats ? (player.stats.luck || 0) : 0;
    const luckBonus = Math.min(0.12, luckValue / 400);
    const rosterBonus = Math.max(0, (3 - playerCompanions.length) * 0.02);
    const chance = Math.min(0.3, baseChance + luckBonus + rosterBonus);

    if (Math.random() < chance) {
        // Determine rarity based on enemy level
        let rarityPool;
        if (enemyLevel > 70) {
            rarityPool = [3, 4, 5];
        } else if (enemyLevel > 50) {
            rarityPool = [2, 3, 4];
        } else if (enemyLevel > 35) {
            rarityPool = [2, 3];
        } else if (enemyLevel > 25) {
            rarityPool = [1, 2];
        } else {
            rarityPool = [1];
        }
        
        // Create rarity map for lookups
        const rarityMap = {
            "Common": 1,
            "Uncommon": 2,
            "Rare": 3,
            "Epic": 4,
            "Legendary": 5
        };

        // Filter out companions player already has
        // Also exclude base forms if the player owns any later form of that line
        const ownedIds = new Set(playerCompanions.map(pc => pc.id));
        const availableCompanions = companionTypes.filter(c => {
            if (getCompanionEvolutionChain(c.id).some(id => ownedIds.has(id))) return false;
            return (c.obtainable !== false) &&
                   rarityPool.includes(rarityMap[c.rarity]) &&
                   !ownedIds.has(c.id);
        });
        
        if (availableCompanions.length > 0) {
            const selectedType = availableCompanions[Math.floor(Math.random() * availableCompanions.length)];
            const companion = giveCompanion(selectedType.id);
            if (companion) {
                recordPermanentCompanionFind(selectedType.id);
                if (typeof autoMode !== 'undefined' && autoMode
                    && typeof autoStopNewPet !== 'undefined' && autoStopNewPet) {
                    setAutoModeEnabled(false);
                    if (!dungeon.status.paused) {
                        dungeonStartPause();
                    }
                    updateCompanionUI();
                }
            }
        }
    }
}
