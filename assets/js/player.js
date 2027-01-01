let savedPlayer = safeLoad(STORAGE_KEYS.player, STORAGE_KEYS.playerBackup,
    typeof nativeSaveBackup !== 'undefined' ? nativeSaveBackup.validPlayer : undefined);
let player = savedPlayer ? savedPlayer : null;
let luckAsLevelUpOption = localStorage.getItem("luckAsLevelUpOption") === "true";

// Ensure newly added stats exist on old saves
function normalizeLoadedPlayer() {
    if (!player) return;
    if (typeof player.preferences !== 'object' || player.preferences === null) {
        player.preferences = {};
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
    if (!Number.isFinite(Number(player.inventory.forgeTokens))) {
        player.inventory.forgeTokens = 0;
    }
    player.inventory.forgeTokens = Math.max(0, Math.floor(Number(player.inventory.forgeTokens)));
    if (typeof player.preferences.equipBestUseCustom !== 'boolean') {
        player.preferences.equipBestUseCustom = false;
    }
    if (!Array.isArray(player.preferences.equipBestPriorities)) {
        player.preferences.equipBestPriorities = [];
    }
    if (typeof player.preferences.equipBestMinRarity !== 'string') {
        player.preferences.equipBestMinRarity = 'Common';
    }
    if (!Number.isFinite(Number(player.preferences.equipBestMinTier))) {
        player.preferences.equipBestMinTier = 1;
    }
    const ensureStat = (collection, key) => {
        if (collection && collection[key] === undefined) {
            collection[key] = 0;
        }
    };
    ensureStat(player.baseStats, 'dodge');
    ensureStat(player.baseStats, 'fasterRun');
    ensureStat(player.stats, 'dodge');
    ensureStat(player.stats, 'luck');
    ensureStat(player.stats, 'fasterRun');
    ensureStat(player.equippedStats, 'dodge');
    ensureStat(player.equippedStats, 'luck');
    ensureStat(player.equippedStats, 'fasterRun');
    ensureStat(player.bonusStats, 'dodge');
    ensureStat(player.bonusStats, 'luck');
    ensureStat(player.bonusStats, 'fasterRun');
    if (player.companionCharm === undefined) {
        player.companionCharm = null;
    }
    if (player.selectedCurseLevel === undefined) {
        const savedDungeon = safeLoad(STORAGE_KEYS.dungeon, STORAGE_KEYS.dungeonBackup);
        if (savedDungeon) {
            try {
                const parsedDungeon = typeof savedDungeon === 'string'
                    ? JSON.parse(savedDungeon)
                    : savedDungeon;
                if (parsedDungeon.settings && Number.isFinite(parsedDungeon.settings.enemyScaling)) {
                    player.selectedCurseLevel = getCurseLevelFromEnemyScaling(parsedDungeon.settings.enemyScaling);
                }
            } catch (err) {
                player.selectedCurseLevel = MIN_CURSE_LEVEL;
            }
        }
    }
    normalizePlayerCurseProgress(player);
    if (typeof normalizePlayerTitles === 'function') normalizePlayerTitles(player);
}
normalizeLoadedPlayer();

let inventoryOpen = false;

const PASSIVE_LIMIT_BREAKER = "Limit Breaker";
const PASSIVE_EAGLE_EYE = "Eagle Eye";
const PASSIVE_COMPANION_INSIGHT = "Companion's Insight";
const PASSIVE_OPEN_WOUNDS = "Open Wounds";
const PLAYER_VAMP_CAP = 80;

// Effective caps from calculateStats(), including equipment and companions.
const levelUpPercentStats = {
    critRate: { label: 'stat-display.crit-rate', cap: 100 },
    critDmg: { label: 'stat-display.crit-dmg', cap: Infinity },
    vamp: { label: 'stat-display.vampirism', cap: PLAYER_VAMP_CAP },
    dodge: { label: 'stat-display.dodge', cap: 75 },
    luck: { label: 'stat-display.luck', cap: 140 },
};

const getPlayerAtkSpdCap = () => {
    if (player && Array.isArray(player.skills) && player.skills.includes(PASSIVE_LIMIT_BREAKER)) {
        return 3.25;
    }
    if (player && player.selectedPassive === PASSIVE_LIMIT_BREAKER) {
        return 3.25;
    }
    return 2.75;
};

const BASE_MAX_INVENTORY_ITEMS = 100;
const FORGE_MEMBERSHIP_INVENTORY_BONUS = 50;

const getMaxInventoryItems = () => BASE_MAX_INVENTORY_ITEMS
    + (typeof isForgeMembershipActive === 'function' && isForgeMembershipActive() ? FORGE_MEMBERSHIP_INVENTORY_BONUS : 0);

function getFallbackCompanionBonuses() {
    return {
        hp: 0,
        atk: 0,
        def: 0,
        atkSpd: 0,
        vamp: 0,
        critRate: 0,
        critDmg: 0,
        dodge: 0,
        luck: 0,
    };
}

function getCurrentCompanionBonuses() {
    if (typeof getActiveCompanionBonuses === 'function') {
        return getActiveCompanionBonuses();
    }
    return getFallbackCompanionBonuses();
}

const inventoryItemCount = () => {
    const consumables = player.inventory && player.inventory.consumables ? player.inventory.consumables.length : 0;
    const equipment = player.inventory && player.inventory.equipment ? player.inventory.equipment.length : 0;
    return consumables + equipment;
};

const checkInventoryLimit = (logMessage = false) => {
    if (inventoryItemCount() > getMaxInventoryItems()) {
        dungeon.status.exploring = false;
        if (logMessage && typeof addDungeonLog === 'function') {
            addDungeonLog(`<span class='Common'><i class="fas fa-box-open"></i> ${t('inventory-full')}</span>`);
        }
        return false;
    }
    return true;
};

const lvlupSelect = document.querySelector("#lvlupSelect");
const lvlupPanel = document.querySelector("#lvlupPanel");
let levelUpDimTarget = null;
let levelUpPausedForChoice = false;

const playerExpGain = () => {
    player.exp.expCurr += enemy.rewards.exp;
    player.exp.expCurrLvl += enemy.rewards.exp;

    while (player.exp.expCurr >= player.exp.expMax) {
        playerLvlUp();
    }
    playerLoadStats();
}

// Levels up the player
const playerLvlUp = () => {
    // Calculates the excess exp and the new exp required to level up
    let expMaxIncrease = Math.floor(((player.exp.expMax * 1.1) + 100) - player.exp.expMax);
    if (player.lvl > 100) {
        expMaxIncrease = 1000000;
    }
    let excessExp = player.exp.expCurr - player.exp.expMax;
    player.exp.expCurrLvl = excessExp;
    player.exp.expMaxLvl = expMaxIncrease;

    // Increase player level and maximum exp
    const previousLvl = player.lvl;
    player.lvl++;
    player.exp.lvlGained++;
    player.exp.expMax += expMaxIncrease;

    // Increase player bonus stats per level
    player.bonusStats.hp += 5;
    player.bonusStats.atk += 2;
    player.bonusStats.def += 3;
    player.bonusStats.atkSpd += 0.15;
    player.bonusStats.critRate += 0.1;
    player.bonusStats.critDmg += 0.1;

    // Play level up effects
    sfxLvlUp.play();
    addCombatLog(t('you-leveled-up', { previousLvl, newLvl: player.lvl }));

    // Recover 20% extra hp on level up
    player.stats.hp += Math.round((player.stats.hpMax * 20) / 100);

    // Both the queue and the price of a paid reroll follow the hero's level.
    if (lvlupPanel.style.display === "flex") {
        const remainingHeader = document.querySelector("#lvlupSelect h4");
        if (remainingHeader) {
            remainingHeader.textContent = t('remaining', { count: player.exp.lvlGained });
        }
        if (player.exp.pendingStatChoice && player.exp.pendingStatChoice.rerolls === 0) {
            const reroll = document.querySelector('#lvlReroll');
            if (reroll) reroll.innerHTML = paidLevelUpRerollLabel();
        }
    }
}

const showLevelUpModalIfPending = () => {
    if (!lvlupPanel || !player || player.inCombat || !player.exp || !Number.isSafeInteger(player.lvl)
        || !Number.isSafeInteger(player.exp.lvlGained) || player.exp.lvlGained < 1
        || player.exp.lvlGained >= player.lvl) {
        return;
    }
    if (lvlupPanel.style.display === "flex") {
        return;
    }
    lvlupPopup();
};

if (typeof window !== 'undefined') {
    window.showLevelUpModalIfPending = showLevelUpModalIfPending;
}

// Refresh the player stats
const playerLoadStats = () => {
    // Combat refreshes stats on every hit. Rebuild the item lists only when visible.
    if (inventoryOpen) {
        showEquipment();
        showInventory();
    }
    applyEquipmentStats();
    refreshLevelUpPreviews();

    let rx = /\.0+$|(\.[0-9]*[1-9])0+$/;
    if (player.stats.hp > player.stats.hpMax) {
        player.stats.hp = player.stats.hpMax;
    }
    if (typeof refreshEmberbrookRestButton === 'function') refreshEmberbrookRestButton();
    player.stats.hpPercent = Number((player.stats.hp / player.stats.hpMax) * 100).toFixed(2).replace(rx, "$1");
    player.exp.expPercent = Number((player.exp.expCurrLvl / player.exp.expMaxLvl) * 100).toFixed(2).replace(rx, "$1");

    const playerNameText = String(player.name || '').trim();
    const titleHTML = getPlayerTitleHTML();

    // Generate battle info for player if in combat
    if (player.inCombat || (typeof playerDead !== 'undefined' && playerDead)) {
        const playerCombatHpElement = document.querySelector('#player-hp-battle');
        const playerHpDamageElement = document.querySelector('#player-hp-dmg');
        const playerExpElement = document.querySelector('#player-exp-bar');
        const playerInfoElement = document.querySelector('#player-combat-info');
        if (playerCombatHpElement && playerHpDamageElement && playerExpElement && playerInfoElement) {
            playerCombatHpElement.innerHTML = `&nbsp${nFormatter(player.stats.hp)}/${nFormatter(player.stats.hpMax)}(${player.stats.hpPercent}%)`;
            playerCombatHpElement.style.width = `${player.stats.hpPercent}%`;
            playerHpDamageElement.style.width = `${player.stats.hpPercent}%`;
            playerExpElement.style.width = `${player.exp.expPercent}%`;
            playerInfoElement.innerHTML = `${playerNameText} ${t('level-value', { level: player.lvl })} (${player.exp.expPercent}%)${titleHTML}`;
        }
    }

    // Header
    const portrait = document.querySelector('#player-portrait');
    if (portrait) portrait.setAttribute('data-class', player.selectedClass || 'Knight');
    playerNameElement.innerHTML = `${playerNameText} <span class="player-level">${t('level-value', { level: player.lvl })}</span>${titleHTML}`;
    const expElement = document.querySelector("#player-exp");
    expElement.innerHTML = `<span class="sr-only">${t('experience-short')} ${nFormatter(player.exp.expCurr)}/${nFormatter(player.exp.expMax)} (${player.exp.expPercent}%)</span>`;
    expElement.style.setProperty('--exp-progress', player.exp.expPercent / 100);
    const goldElement = document.querySelector("#player-gold");
    const goldText = nFormatter(player.gold);
    goldElement.innerHTML = `<i class="fas fa-coins" style="color: #FFD700;"></i>${goldText}`;
    // data-pop alternates between two identical keyframes, so the pop replays on every change
    if (goldElement.dataset.gold !== undefined && goldElement.dataset.gold !== goldText) {
        goldElement.dataset.pop = goldElement.dataset.pop === 'a' ? 'b' : 'a';
    }
    goldElement.dataset.gold = goldText;

    // Player Stats
    const hpPercentInt = Math.round(parseFloat(player.stats.hpPercent));
    const hpPercentText = hpPercentInt >= 100 ? "" : ` (${hpPercentInt}%)`;
    playerHpElement.innerHTML = `${nFormatter(player.stats.hp)}${hpPercentText}`;
    playerHpElement.style.setProperty('--health', `${player.stats.hpPercent}%`);
    const heartIcon = document.getElementById('player-hp-icon');
    if (heartIcon) {
        if (player.stats.hp <= 0 || (typeof playerDead !== 'undefined' && playerDead)) {
            heartIcon.classList.add('dead');
            heartIcon.classList.remove('low-hp', 'medium-hp', 'high-hp', 'critical-hp');
        } else if (player.stats.hpPercent <= 10) {
            heartIcon.classList.add('critical-hp');
            heartIcon.classList.remove('low-hp', 'medium-hp', 'high-hp', 'dead');
        } else if (player.stats.hpPercent <= 30) {
            heartIcon.classList.add('low-hp');
            heartIcon.classList.remove('critical-hp', 'medium-hp', 'high-hp', 'dead');
        } else if (player.stats.hpPercent <= 60) {
            heartIcon.classList.add('medium-hp');
            heartIcon.classList.remove('low-hp', 'critical-hp', 'high-hp', 'dead');
        } else if (player.stats.hpPercent >= 90) {
            heartIcon.classList.add('high-hp');
            heartIcon.classList.remove('low-hp', 'medium-hp', 'critical-hp', 'dead');
        } else {
            heartIcon.classList.remove('low-hp', 'medium-hp', 'high-hp', 'critical-hp', 'dead');
        }
    }
    playerAtkElement.innerHTML = nFormatter(player.stats.atk);
    playerDefElement.innerHTML = nFormatter(player.stats.def);
    const atkSpdCap = getPlayerAtkSpdCap();
    const atkSpdRaw = Number.isFinite(player.stats.atkSpdUncapped) ? player.stats.atkSpdUncapped : player.stats.atkSpd;
    const atkSpdDisplay = player.stats.atkSpd.toFixed(2).replace(rx, "$1");
    const atkSpdRawDisplay = atkSpdRaw.toFixed(2).replace(rx, "$1");
    playerAtkSpdElement.innerHTML = atkSpdRaw > atkSpdCap ? `${atkSpdDisplay} (${atkSpdRawDisplay})` : atkSpdDisplay;
    if (player.stats.atkSpd >= atkSpdCap) {
        playerAtkSpdElement.style.color = '#e30b5c';
    } else {
        playerAtkSpdElement.style.color = 'white';
    }
    const vampRaw = Number.isFinite(player.stats.vampUncapped) ? player.stats.vampUncapped : player.stats.vamp;
    const vampDisplay = (player.stats.vamp).toFixed(2).replace(rx, "$1") + "%";
    const vampRawDisplay = `${Math.round(vampRaw)}%`;
    playerVampElement.innerHTML = vampRaw > PLAYER_VAMP_CAP ? `${vampDisplay} (${vampRawDisplay})` : vampDisplay;
    if (player.stats.vamp >= PLAYER_VAMP_CAP) {
        playerVampElement.style.color = '#e30b5c';
    } else {
        playerVampElement.style.color = 'white';
    }
    const critRateRaw = Number.isFinite(player.stats.critRateUncapped) ? player.stats.critRateUncapped : player.stats.critRate;
    const critRateDisplay = (player.stats.critRate).toFixed(2).replace(rx, "$1") + "%";
    const critRateRawDisplay = `${Math.round(critRateRaw)}%`;
    playerCrateElement.innerHTML = critRateRaw > 100 ? `${critRateDisplay} (${critRateRawDisplay})` : critRateDisplay;
    if (player.stats.critRate >= 100) {
        playerCrateElement.style.color = '#e30b5c';
    } else {
        playerCrateElement.style.color = 'white';
    }
    playerCdmgElement.innerHTML = (player.stats.critDmg).toFixed(2).replace(rx, "$1") + "%";
    playerDodgeElement.innerHTML = (player.stats.dodge).toFixed(2).replace(rx, "$1") + "%";
    if (player.stats.dodge >= 75) {
        playerDodgeElement.style.color = '#e30b5c';
    } else {
        playerDodgeElement.style.color = 'white';
    }
    if (typeof playerLuckElement !== 'undefined' && playerLuckElement) {
        const luckVal = (player.stats && Number.isFinite(player.stats.luck)) ? player.stats.luck : 0;
        playerLuckElement.innerHTML = (luckVal).toFixed(2).replace(rx, "$1") + "%";
        // Highlight when reaching max effective luck (~140% for 80% cap from 33% base)
        if (luckVal >= 140) {
            playerLuckElement.style.color = '#e30b5c';
        } else {
            playerLuckElement.style.color = 'white';
        }
    }

    // Player Bonus Stats (hide 0% entries)
    let bonusStatsHTML = '';
    Object.keys(playerStatIcons).forEach(stat => {
        const val = Number(player.bonusStats[stat]);
        if (val > 0) {
            const label = t('companion-stat-' + (stat === 'atkSpd' ? 'atkspd' : stat));
            bonusStatsHTML += `<p>${playerStatIcon(stat)}<span class="sr-only">${label}</span><span>+${val.toFixed(2).replace(rx, '$1')}%</span></p>`;
        }
    });
    if (bonusStatsHTML) bonusStatsHTML = `<h4>${t('bonus')}</h4>` + bonusStatsHTML;

    // Add floor buffs display if any are active
    if (dungeon.floorBuffs && (dungeon.floorBuffs.atk > 0 || dungeon.floorBuffs.def > 0 || dungeon.floorBuffs.atkSpd > 0)) {
        const normalColor = '#FFD700';
        const maxColor = '#e30b5c';
        bonusStatsHTML += `<h4 style="color: ${normalColor};">${t('floor-buffs')}</h4>`;
        if (dungeon.floorBuffs.altarCost) {
            bonusStatsHTML += `<p style="color: #ff9999;">${t('blood-altar')} −${dungeon.floorBuffs.altarCost}% Max HP</p>`;
        }
        if (dungeon.floorBuffs.atk > 0) {
            let color = dungeon.floorBuffs.atk >= 50 ? maxColor : normalColor;
            bonusStatsHTML += `<p style="color: ${color};"><i class="ra ra-sword"></i>+${dungeon.floorBuffs.atk}%</p>`;
        }
        if (dungeon.floorBuffs.def > 0) {
            let color = dungeon.floorBuffs.def >= 50 ? maxColor : normalColor;
            bonusStatsHTML += `<p style="color: ${color};"><i class="ra ra-round-shield"></i>+${dungeon.floorBuffs.def}%</p>`;
        }
        if (dungeon.floorBuffs.atkSpd > 0) {
            let color = dungeon.floorBuffs.atkSpd >= 50 ? maxColor : normalColor;
            bonusStatsHTML += `<p style="color: ${color};"><i class="ra ra-plain-dagger"></i>+${dungeon.floorBuffs.atkSpd.toFixed(2).replace(rx, "$1")}%</p>`;
        }
    }

    document.querySelector("#bonus-stats").innerHTML = bonusStatsHTML;
    if (typeof updateExploreButtonAttention === 'function') {
        updateExploreButtonAttention();
    }
}

// Choose a sale threshold, then confirm the matching inventory items.
const openBulkSaleModal = (type) => {
    const inventory = document.querySelector('#inventory');
    const maximum = type === 'tier' ? MAX_EQUIPMENT_TIER : MAX_EQUIPMENT_LEVEL;
    const step = type === 'level' ? 10 : 1;
    const minimum = type === 'tier' ? 2 : 10;
    const labelKey = type === 'tier' ? 'sell-by-tier' : 'sell-by-level';
    sfxOpen.play();
    inventory.style.filter = 'brightness(50%)';
    defaultModalElement.style.display = 'flex';
    defaultModalElement.innerHTML = `
        <div class="content">
            <label for="bulk-sell-threshold">${t(labelKey)}</label>
            <select id="bulk-sell-threshold">
                ${Array.from({ length: Math.floor((maximum - minimum) / step) + 1 }, (_, i) => `<option value="${minimum + i * step}">${minimum + i * step}</option>`).join('')}
            </select>
            <p id="bulk-sell-preview" aria-live="polite"></p>
            <div class="button-container">
                <button id="sell-confirm">${t('sell')}</button>
                <button id="sell-cancel">${t('cancel')}</button>
            </div>
        </div>`;
    const threshold = document.querySelector('#bulk-sell-threshold');
    const confirm = document.querySelector('#sell-confirm');
    const filter = () => ({ type, value: Number(threshold.value) });
    const updatePreview = () => {
        const summary = previewBulkSale(filter());
        document.querySelector('#bulk-sell-preview').textContent = t('bulk-sell-preview', {
            count: summary.count,
            gold: nFormatter(summary.gold),
        });
    };
    const close = () => {
        defaultModalElement.style.display = 'none';
        defaultModalElement.innerHTML = '';
        inventory.style.filter = 'brightness(100%)';
        sellRarityElement.value = 'none';
        sellRarityElement.className = '';
    };
    threshold.onchange = updatePreview;
    confirm.onclick = () => {
        sellInventoryItems(filter());
        close();
    };
    document.querySelector('#sell-cancel').onclick = () => {
        sfxDecline.play();
        close();
    };
    updatePreview();
};

// Opens inventory
const openInventory = () => {
    sfxOpen.play();

    dungeon.status.exploring = false;
    inventoryOpen = true;
    let openInv = document.querySelector('#inventory');
    let dimDungeon = document.querySelector('#dungeon-main');
    openInv.style.display = "flex";
    dimDungeon.style.filter = "brightness(50%)";
    showEquipment();
    showInventory();

    sortInventoryElement.value = 'none';
    sortInventoryElement.onchange = function () {
        sortInventory(this.value);
    };

    sellRarityElement.value = 'none';
    sellRarityElement.className = '';
    sellRarityElement.onchange = function () {
        let rarity = sellRarityElement.value;
        if (rarity === 'tier' || rarity === 'level') {
            openBulkSaleModal(rarity);
            return;
        }
        sellRarityElement.className = rarity === 'none' ? '' : rarity;
        if (rarity === 'none') { return; }

        sfxOpen.play();
        openInv.style.filter = "brightness(50%)";

        defaultModalElement.style.display = "flex";
        if (rarity == "All") {
            defaultModalElement.innerHTML = `
            <div class="content">
                <p data-i18n="sell-all-question">${t('sell-all-question')}</p>
                <div class="button-container">
                    <button id="sell-confirm" data-i18n="sell-all">${t('sell-all')}</button>
                    <button id="sell-cancel" data-i18n="cancel">${t('cancel')}</button>
                </div>
            </div>`;
        } else {
            defaultModalElement.innerHTML = `
            <div class="content">
                <p>${t('sell-all-rarity-question', { rarity: `<span class="${rarity}">${rarityName(rarity)}</span>` })}</p>
                <div class="button-container">
                    <button id="sell-confirm" data-i18n="sell-all">${t('sell-all')}</button>
                    <button id="sell-cancel" data-i18n="cancel">${t('cancel')}</button>
                </div>
            </div>`;
        }

        let confirm = document.querySelector('#sell-confirm');
        let cancel = document.querySelector('#sell-cancel');
        confirm.onclick = function () {
            sellAll(rarity);
            defaultModalElement.style.display = "none";
            defaultModalElement.innerHTML = "";
            openInv.style.filter = "brightness(100%)";
            sellRarityElement.value = 'none';
            sellRarityElement.className = '';
        };
        cancel.onclick = function () {
            sfxDecline.play();
            defaultModalElement.style.display = "none";
            defaultModalElement.innerHTML = "";
            openInv.style.filter = "brightness(100%)";
            sellRarityElement.value = 'none';
            sellRarityElement.className = '';
        };
    };
}

// Closes inventory
const closeInventory = (silent = false) => {
    if (!silent) sfxDecline.play();

    let openInv = document.querySelector('#inventory');
    let dimDungeon = document.querySelector('#dungeon-main');
    openInv.style.display = "none";
    dimDungeon.style.filter = "brightness(100%)";
    inventoryOpen = false;
    if (!dungeon.status.paused && checkInventoryLimit()) {
        dungeon.status.exploring = true;
    }
}

// Continue exploring if inventory is not open and the game is not paused
const continueExploring = () => {
    if (!inventoryOpen && !dungeon.status.paused && checkInventoryLimit()) {
        dungeon.status.exploring = true;
    }
}

const clickLevelUpStatOption = (stat) => {
    if (!lvlupSelect || !stat) {
        return false;
    }
    const buttons = Array.from(lvlupSelect.querySelectorAll('button[data-level-up-control="option"]'));
    const target = buttons.find(button => button.dataset.levelUpStat === stat);
    if (!target) {
        return false;
    }
    target.click();
    return true;
};

const maybeAutoPickLevelUpStat = (selectedStats, rerolls) => {
    if (!(typeof autoMode !== 'undefined'
        && autoMode
        && typeof autoStopLevelUp !== 'undefined'
        && !autoStopLevelUp
        && typeof getAutoLevelUpPriorities === 'function'
        && Array.isArray(selectedStats))) {
        return;
    }

    const priorities = getAutoLevelUpPriorities();
    if (!priorities.length) {
        return;
    }

    const preferredStat = priorities.find(stat => selectedStats.includes(stat));
    setTimeout(() => {
        if (!lvlupPanel || lvlupPanel.style.display !== "flex"
            || !player.exp.pendingStatChoice || player.exp.pendingStatChoice.stats !== selectedStats) {
            return;
        }
        if (preferredStat && clickLevelUpStatOption(preferredStat)) {
            return;
        }
        if (rerolls > 0) {
            const lvlReroll = document.querySelector("#lvlReroll");
            if (lvlReroll) {
                lvlReroll.click();
                return;
            }
        }
        clickLevelUpStatOption(selectedStats[0]);
    }, 150);
};

const levelUpPercentages = {
    "hp": 11,
    "atk": 9,
    "def": 9,
    "atkSpd": 3.5,
    "vamp": 0.5,
    "critRate": 1,
    "critDmg": 3,
    "dodge": 0.3,
    "luck": 1
};

const lvlupPopup = () => {
    if (!lvlupPanel) {
        return;
    }

    lvlupPanel.style.display = "flex";

    if (typeof combatPanel !== 'undefined' && combatPanel && combatPanel.style.display === "flex") {
        levelUpDimTarget = combatPanel;
    } else {
        levelUpDimTarget = document.querySelector('#dungeon-main');
    }
    if (levelUpDimTarget) {
        levelUpDimTarget.style.filter = "brightness(50%)";
    }

    if (typeof dungeon !== 'undefined' && dungeon.status) {
        const shouldPauseForLevelUp = !(typeof autoMode !== 'undefined'
            && autoMode
            && typeof autoStopLevelUp !== 'undefined'
            && !autoStopLevelUp);
        if (shouldPauseForLevelUp) {
            dungeon.status.exploring = false;
            dungeon.status.event = true;
            levelUpPausedForChoice = true;
        } else {
            levelUpPausedForChoice = false;
        }
    }

    generateLvlStats(2, levelUpPercentages);
}

const getLevelUpRerollGoldCost = (lvl = player.lvl) => {
    const level = Math.max(1, Math.floor(Number(lvl) || 1));
    const normalizedCurseLevel = clampCurseLevel(player.selectedCurseLevel);
    const curseMultiplier = 1 + ((normalizedCurseLevel - MIN_CURSE_LEVEL) * BLESSING_CURSE_COST_STEP * 500);
    return Math.round(((800 * level) + (6 * level * level)) * curseMultiplier);
};

const paidLevelUpRerollLabel = () => t('reroll-gold-button', {
    cost: `<i class="fas fa-coins" style="color: #FFD700;"></i> ${nFormatter(getLevelUpRerollGoldCost())}`,
});

// The bonus panel and the level-up choices use the same stat icons.
const playerStatIcons = {
    hp: 'fas fa-heart',
    atk: 'ra ra-sword',
    def: 'ra ra-round-shield',
    atkSpd: 'ra ra-plain-dagger',
    vamp: 'ra ra-dripping-blade',
    critRate: 'ra ra-lightning-bolt',
    critDmg: 'ra ra-focused-lightning',
    dodge: 'ra ra-player-dodge',
    luck: 'ra ra-perspective-dice-one'
};
const playerStatIcon = stat => `<i class="${playerStatIcons[stat]}" aria-hidden="true"></i>`;

const getAutoClassMastery = () => localStorage.getItem('autoClassMastery') === 'haste' ? 'haste' : 'power';

// Process the oldest queued level first, even when one kill grants multiple levels.
// A mastery is a bonus choice: the ordinary stat pick and free rerolls are still due.
const offerClassMastery = percentages => {
    if (typeof getClassMastery !== 'function' || !(player.exp.lvlGained > 0)) return false;
    const mastery = getClassMastery();
    if (!mastery) return false;
    const level = CLASS_MASTERY_LEVELS[mastery.choices.length];
    const pendingLevel = player.lvl - player.exp.lvlGained + 1;
    if (!level || !Number.isSafeInteger(pendingLevel) || pendingLevel < level) return false;

    const exp = player.exp;
    const hero = player.selectedClass;
    const choose = choice => {
        if (player.exp !== exp || player.selectedClass !== hero || lvlupPanel.style.display !== 'flex'
            || getClassMastery().choices.length !== mastery.choices.length) return;
        exp.classMastery = mastery.choices.concat(choice);
        sfxItem.play();
        generateLvlStats(2, percentages, true);
    };

    if (typeof autoMode !== 'undefined' && autoMode
        && typeof autoStopLevelUp !== 'undefined' && !autoStopLevelUp) {
        choose(getAutoClassMastery());
        return true;
    }

    // A manual mastery pauses the queue before the next stat offer can be saved.
    saveData();
    const key = hero.toLowerCase();
    lvlupSelect.innerHTML = `
        <h1>${t('class-mastery')}</h1>
        <div class="mastery-hero">
            <span class="portrait" data-class="${hero}" aria-hidden="true"></span>
            <div>${t(key)} · ${t('level-value', { level })}<h3>${t(getSpecialAbilityTranslationKey())}</h3></div>
        </div>
        <p class="mastery-hint">${t('mastery-hint')}</p>`;
    const option = (choice, icon, label, from, to) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.mastery = choice;
        button.dataset.levelUpControl = 'option';
        button.innerHTML = `<h3><i class="${icon}" aria-hidden="true"></i>${label}</h3>
            <bdi dir="ltr">${from} → <strong>${to}</strong></bdi>`;
        button.onclick = () => choose(choice);
        lvlupSelect.appendChild(button);
    };
    option('power', 'fas fa-bolt', t('mastery-' + key), `${mastery.value}%`, `${mastery.nextValue}%`);
    option('haste', 'fas fa-hourglass-half', t('mastery-cooldown'), `${mastery.cooldown}s`, `${mastery.cooldown - 1}s`);
    lvlupSelect.scrollTop = 0;
    return true;
};

// Flat percentage-point upgrades change the displayed stat directly. In
// particular, crit chance affects hit frequency, not the crit damage bonus.
const levelUpPercentPreview = (stat, increase) => {
    const current = player.stats[stat];
    if (!Number.isFinite(current) || !Number.isFinite(increase)) return '';
    const { label, cap } = levelUpPercentStats[stat];
    const format = value => `${Number(value.toFixed(2))}%`;
    const before = format(current);
    const after = format(Math.min(cap, current + increase));
    const next = after === before ? after : `<strong>${after}</strong>`;
    return `${t(label)}: <bdi dir="ltr">${before} → ${next}</bdi>`;
};

const levelUpStatDescription = (stat, increase) => {
    const description = t(`level-up-option.${stat}.desc`, { value: increase });
    try {
        if (levelUpPercentStats[stat]) return levelUpPercentPreview(stat, increase) || description;
        let marginalValue;
        if (stat === "hp") {
            const companionBonuses = getCurrentCompanionBonuses();
            const hpBonusPct = (player.bonusStats.hp || 0) + increase + (companionBonuses.hp || 0);
            let statFinal = Math.round(player.baseStats.hp + player.baseStats.hp * (hpBonusPct / 100) + player.equippedStats.hp);
            const altarCost = dungeon.floorBuffs.altarCost;
            if ([20, 35].includes(altarCost)) {
                statFinal = Math.max(1, Math.round(statFinal * (100 - altarCost) / 100));
            }
            const statInitial = player.stats.hpMax;
            marginalValue = (statFinal - statInitial) / statInitial;
        } else if (stat === "atk") {
            const companionBonuses = getCurrentCompanionBonuses();
            const statFinal = Math.round(((player.baseStats.atk + player.baseStats.atk * ((player.bonusStats.atk + increase) / 100)) + player.equippedStats.atk) * (1 + (dungeon.floorBuffs.atk / 100)) * (1 + ((companionBonuses.atk || 0) / 100)));
            const statInitial = player.stats.atk;
            marginalValue = (statFinal - statInitial) / statInitial;
        } else if (stat === "def") {
            const companionBonuses = getCurrentCompanionBonuses();
            const statFinal = Math.round(((player.baseStats.def + player.baseStats.def * ((player.bonusStats.def + (companionBonuses.def || 0) + increase) / 100)) + player.equippedStats.def) * (1 + (dungeon.floorBuffs.def / 100)));
            const statInitial = player.stats.def;
            marginalValue = (statFinal - statInitial) / statInitial;
        } else if (stat === "atkSpd") {
            const companionBonuses = getCurrentCompanionBonuses();
            const equipmentAtkSpd = player.baseStats.atkSpd * (player.equippedStats.atkSpd / 100);
            const statFinal = Math.min(getPlayerAtkSpdCap(), player.baseStats.atkSpd + player.baseStats.atkSpd * ((player.bonusStats.atkSpd + (companionBonuses.atkSpd || 0) + increase) / 100) + player.baseStats.atkSpd * (dungeon.floorBuffs.atkSpd / 100) + equipmentAtkSpd + equipmentAtkSpd * player.equippedStats.atkSpd / 100);
            const statInitial = player.stats.atkSpd;
            marginalValue = (statFinal - statInitial) / statInitial;
        }
        if (!Number.isFinite(marginalValue)) return description;
        const gain = Math.round(1000 * marginalValue) / 10;
        return marginalValue > 0 && gain === 0
            ? `${description} <bdi dir="ltr">(&lt;0.1%)</bdi>`
            : `${description} (+${gain}%)`;
    } catch (err) {
        return description;
    }
};

// Auto Mode may keep exploring while a choice is open. Refresh only the
// descriptions: replacing the offer would invalidate its handlers and timers.
const refreshLevelUpPreviews = () => {
    if (!lvlupPanel || lvlupPanel.style.display !== 'flex' || !player.exp.pendingStatChoice) return;
    for (const button of lvlupSelect.querySelectorAll('button[data-level-up-stat]')) {
        const stat = button.dataset.levelUpStat;
        const p = button.querySelector('p');
        const html = levelUpStatDescription(stat, levelUpPercentages[stat]);
        if (p && p.innerHTML !== html) p.innerHTML = html;
    }
};

const generateLvlStats = (rerolls, percentages, choiceMade = false) => {
    if (rerolls === 2 && offerClassMastery(percentages)) return;
    const level = player.lvl - player.exp.lvlGained + 1;
    const saved = player.exp.pendingStatChoice;
    const resume = rerolls === 2 && saved && saved.level === level && Number.isSafeInteger(level);
    const stats = ["hp", "atk", "def", "atkSpd", "vamp", "critRate", "critDmg", "dodge"];
    if (luckAsLevelUpOption) {
        stats.push("luck");
    }
    // A changed Luck setting can invalidate an option, never refund a reroll.
    if (resume && Number.isInteger(saved.rerolls) && saved.rerolls >= 0 && saved.rerolls <= 2) {
        rerolls = saved.rerolls;
    }
    const selectedStats = resume && Array.isArray(saved.stats) && saved.stats.length === 3
        && new Set(saved.stats).size === 3 ? saved.stats.filter(stat => stats.includes(stat)) : [];
    const needsSave = choiceMade || !resume || selectedStats.length !== 3 || saved.rerolls !== rerolls;
    while (selectedStats.length < 3) {
        let randomIndex = Math.floor(Math.random() * stats.length);
        if (!selectedStats.includes(stats[randomIndex])) {
            selectedStats.push(stats[randomIndex]);
        }
    }

    const choice = { level, stats: selectedStats, rerolls };
    player.exp.pendingStatChoice = choice;
    if (needsSave && typeof saveData === 'function') saveData();

    const rerollLabel = rerolls > 0
        ? t('reroll-button', { remaining: rerolls, total: 2 })
        : paidLevelUpRerollLabel();
    const loadLvlHeader = () => {
        lvlupSelect.innerHTML = `
            <h1>${t('level-up')}</h1>
            <div class="content-head">
                <h4>${t('remaining', { count: player.exp.lvlGained })}</h4>
                <button data-level-up-control="reroll" id="lvlReroll">${rerollLabel}</button>
            </div>
        `;
    }
    loadLvlHeader();

    const lvlReroll = document.querySelector("#lvlReroll");

    if (lvlReroll) {
        lvlReroll.addEventListener("click", function () {
            if (player.exp.pendingStatChoice !== choice) return;
            if (rerolls > 0) {
                sfxSell.play();
                rerolls--;
                generateLvlStats(rerolls, percentages);
                return;
            }
            const goldCost = getLevelUpRerollGoldCost();
            if (player.gold >= goldCost) {
                sfxSell.play();
                player.gold -= goldCost;
                playerLoadStats();
                generateLvlStats(0, percentages);
            } else if (typeof sfxDeny !== "undefined") {
                sfxDeny.play();
            }
        });
    }

    try {
        for (let i = 0; i < selectedStats.length; i++) {
            let button = document.createElement("button");
            button.id = "lvlSlot" + i;
            button.dataset.levelUpControl = "option";

            let stat = selectedStats[i];
            button.dataset.levelUpStat = stat;
            let h3 = document.createElement("h3");
            h3.innerHTML = playerStatIcon(stat) + t(`level-up-option.${stat}.title`);
            button.appendChild(h3);

            const p = document.createElement('p');
            p.innerHTML = levelUpStatDescription(stat, percentages[stat]);
            button.appendChild(p);

            button.addEventListener("click", function () {
                if (player.exp.pendingStatChoice !== choice) return;
                delete player.exp.pendingStatChoice;
                sfxItem.play();
                player.bonusStats[stat] += percentages[stat];

                if (player.exp.lvlGained > 1) {
                    player.exp.lvlGained--;
                } else {
                    player.exp.lvlGained = 0;
                    lvlupPanel.style.display = "none";
                    if (levelUpDimTarget) {
                        levelUpDimTarget.style.filter = "brightness(100%)";
                        levelUpDimTarget = null;
                    }
                    if (typeof dungeon !== 'undefined' && dungeon.status) {
                        if (levelUpPausedForChoice) {
                            dungeon.status.event = false;
                        }
                    }
                    if (levelUpPausedForChoice) {
                        continueExploring();
                        levelUpPausedForChoice = false;
                    }
                }

                // Refresh the totals before rendering the next queued choice.
                playerLoadStats();
                if (player.exp.lvlGained > 0) {
                    generateLvlStats(2, percentages, true);
                } else {
                    if (typeof saveData === 'function') saveData();
                    ratingSystem.checkAndPrompt();
                }
            });

            lvlupSelect.appendChild(button);
        }
    } catch (err) { }
    maybeAutoPickLevelUpStat(selectedStats, rerolls);
}
