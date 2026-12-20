let autoMode = localStorage.getItem("autoMode") === "true";
let autoModeBtnVisible = localStorage.getItem("autoModeBtnVisible") === "true";
const AUTO_ROUTE_KEYS = ["balanced", "spoils", "sanctuary", "descent"];
const normalizeAutoRoute = (route) => AUTO_ROUTE_KEYS.includes(route) ? route : "balanced";
let autoRoute = normalizeAutoRoute(localStorage.getItem("autoRoute"));
const setAutoRoute = (route) => {
    autoRoute = normalizeAutoRoute(route);
    localStorage.setItem("autoRoute", autoRoute);
};
const getAutoBloodAltarOffer = () => {
    const savedCost = localStorage.getItem('autoBloodAltar');
    // Only an exact match to a live offer authorizes spending HP.
    return altarOffers.find(offer => String(offer.cost) === savedCost);
};
let autoEngage = true;
if (localStorage.getItem("autoEngage") === "false") {
    autoEngage = false;
}
let autoBlessings = true;
if (localStorage.getItem("autoBlessings") === "false") {
    autoBlessings = false;
}
let autoHeal = true;
if (localStorage.getItem("autoHeal") === "false") {
    autoHeal = false;
}
let autoSpecialAbility = true;
if (localStorage.getItem("autoSpecialAbility") === "false") {
    autoSpecialAbility = false;
}
let autoEquipBest = localStorage.getItem("autoEquipBest") === "true";
let autoStopLevelUp = localStorage.getItem("autoStopLevelUp") === "true";
let autoStopNewPet = localStorage.getItem("autoStopNewPet") === "true";
// The old setting could save false without an explicit decision to skip villages.
let autoStopVillage = localStorage.getItem("autoSkipVillage") !== "true";
const normalizeAutoStopFloor = (value) => {
    const floor = Number(value);
    return Number.isSafeInteger(floor) && floor > 0 ? floor : 0;
};
const savedAutoStopFloor = localStorage.getItem("autoStopFloor");
let autoStopFloor = normalizeAutoStopFloor(savedAutoStopFloor === null ? 20 : savedAutoStopFloor);
const setAutoStopFloor = (value) => {
    autoStopFloor = normalizeAutoStopFloor(value);
    localStorage.setItem("autoStopFloor", autoStopFloor);
};
const AUTO_LEVEL_UP_STATS = ["hp", "atk", "def", "atkSpd", "vamp", "critRate", "critDmg", "dodge", "luck"];
const AUTO_LEVEL_UP_PRIORITY_LIMIT = 3;
const AUTO_LEVEL_UP_STAT_LABEL_KEYS = {
    hp: "stat-display.health",
    atk: "stat-display.attack",
    def: "stat-display.defense",
    atkSpd: "stat-display.attack-speed",
    vamp: "stat-display.vampirism",
    critRate: "stat-display.crit-rate",
    critDmg: "stat-display.crit-dmg",
    dodge: "stat-display.dodge",
    luck: "stat-display.luck"
};
const normalizeAutoLevelUpPriorities = (priorities) => {
    let parsed = priorities;
    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed);
        } catch (err) {
            parsed = parsed.split(",");
        }
    }
    if (!Array.isArray(parsed)) {
        parsed = [];
    }

    const seen = new Set();
    const normalized = [];
    for (const stat of parsed) {
        if (AUTO_LEVEL_UP_STATS.includes(stat) && !seen.has(stat)) {
            normalized.push(stat);
            seen.add(stat);
        }
        if (normalized.length >= AUTO_LEVEL_UP_PRIORITY_LIMIT) {
            break;
        }
    }
    return normalized;
};
let autoLevelUpPriorities = normalizeAutoLevelUpPriorities(localStorage.getItem("autoLevelUpPriorities"));
const getAutoLevelUpPriorities = () => normalizeAutoLevelUpPriorities(autoLevelUpPriorities);
const setAutoLevelUpPriorities = (priorities) => {
    autoLevelUpPriorities = normalizeAutoLevelUpPriorities(priorities);
    localStorage.setItem("autoLevelUpPriorities", JSON.stringify(autoLevelUpPriorities));
    return autoLevelUpPriorities;
};
const getAutoLevelUpStatLabel = (stat) => {
    const key = AUTO_LEVEL_UP_STAT_LABEL_KEYS[stat];
    if (key && typeof t === 'function') {
        return t(key);
    }
    return stat;
};
const autoAttackSetting = localStorage.getItem("autoAttack");
let hideAutoAttackToggle = localStorage.getItem("hideAutoAttackToggle") === "true";
let combatCornerHudToggle = localStorage.getItem("combatCornerHudToggle") === "true";
let autoAttack = autoAttackSetting === "true";
let autoBossDoors = true
if (localStorage.getItem("autoBossDoors") === "false") {
    autoBossDoors = false;
}
let autoMonarch = localStorage.getItem("autoMonarch") !== "false";
let autoIgnoreDoors = parseInt(localStorage.getItem("autoIgnoreDoors"), 10);
if (Number.isNaN(autoIgnoreDoors)) autoIgnoreDoors = 0;
let autoSellRarity = localStorage.getItem("autoSellRarity") || "none";
let autoSellBelowLevel = parseInt(localStorage.getItem("autoSellBelowLevel"), 10);
if (Number.isNaN(autoSellBelowLevel)) autoSellBelowLevel = 0;
// Preserve existing visible Auto Mode access once, before this version writes
// settings. Mark fresh installs too so restore writes cannot grant legacy access.
const AUTO_MODE_ENTITLEMENT_MIGRATION_STORAGE_KEY = 'autoModeEntitlementsMigrated';
const AUTO_MODE_LEGACY_UNLOCK_STORAGE_KEY = 'autoModeLegacyUnlocked';
const AUTO_MODE_PERMANENT_UNLOCK_STORAGE_KEY = 'autoModePermanentUnlocked';
if (localStorage.getItem(AUTO_MODE_ENTITLEMENT_MIGRATION_STORAGE_KEY) !== 'true') {
    const hasCachedMembership = typeof isForgeMembershipActive === 'function' && isForgeMembershipActive();
    const hadLegacyUnlock = !hasCachedMembership && autoModeBtnVisible;
    if (hadLegacyUnlock) {
        localStorage.setItem(AUTO_MODE_LEGACY_UNLOCK_STORAGE_KEY, 'true');
    }
    localStorage.setItem(AUTO_MODE_ENTITLEMENT_MIGRATION_STORAGE_KEY, 'true');
}
const cachedLegacyAutoModeUnlock = localStorage.getItem(AUTO_MODE_LEGACY_UNLOCK_STORAGE_KEY) === 'true';
const cachedPermanentAutoModeUnlock = localStorage.getItem(AUTO_MODE_PERMANENT_UNLOCK_STORAGE_KEY) === 'true';
let autoModeUnlocked = cachedLegacyAutoModeUnlock || cachedPermanentAutoModeUnlock;
const autoModeEntitlements = {
    desktop: false,
    legacy: cachedLegacyAutoModeUnlock,
    membership: false,
    purchase: cachedPermanentAutoModeUnlock,
};

const AUTO_MODE_PRODUCT_ID = 'automode_unlock_premium';
const AUTO_MODE_PURCHASE_URL = 'https://werkstattl.itch.io/quick-dungeon-crawler-on-demand/purchase';

const closeAutoModeUnlockModal = (returnToMenu = true) => {
    closeDefaultModal();
    if (!returnToMenu) return closeAutoModeSettingsModal(false);
    if (typeof menuModalElement !== 'undefined' && menuModalElement) {
        menuModalElement.style.display = "flex";
    }
};

const buyPermanentAutoModeUnlock = () => {
    if (isNativePurchasePlatform() && typeof buyAutoModeUnlock === 'function') {
        buyAutoModeUnlock();
        return;
    }

    closeAutoModeUnlockModal();
    if (/Android/i.test(navigator.userAgent)) {
        ratingSystem.openGooglePlayForRating();
    } else {
        openExternal(AUTO_MODE_PURCHASE_URL);
    }
};

const buyAutoModeMembershipUnlock = () => {
    if (isNativePurchasePlatform() && typeof buyForgeMembership === 'function') {
        buyForgeMembership();
        return;
    }

    closeAutoModeUnlockModal();
    if (/Android/i.test(navigator.userAgent)) {
        ratingSystem.openGooglePlayForRating();
    } else {
        openExternal(AUTO_MODE_PURCHASE_URL);
    }
};

const openAutoModeUnlockModal = (returnToMenu = true) => {
    if (typeof defaultModalElement === 'undefined' || !defaultModalElement) {
        return;
    }

    sfxOpen.play();
    if (typeof menuModalElement !== 'undefined' && menuModalElement) {
        menuModalElement.style.display = "none";
    }
    defaultModalElement.style.zIndex = "2";
    defaultModalElement.style.display = "flex";
    defaultModalElement.innerHTML = `
        <div class="content forge-unlock-modal auto-mode-unlock-modal">
            <div class="content-head">
                <h3><i class="fas fa-play"></i> <span data-i18n="auto-mode-unlock">Purchase: Auto Mode</span></h3>
                <button type="button" class="title-close" id="auto-mode-unlock-close" data-i18n-attr="aria-label:close" aria-label="Close"><i class="fa fa-xmark" aria-hidden="true"></i></button>
            </div>
            <p data-i18n="auto-mode-description">Automatically engage enemies, claim loot and open doors.</p>
            <div class="forge-unlock-options">
                <section class="forge-unlock-option">
                    <h4 data-i18n="forge-permanent-unlock">Permanent Unlock</h4>
                    <p class="forge-unlock-price" data-iap-product="${AUTO_MODE_PRODUCT_ID}" data-i18n="iap-price-loading">Price shown at checkout</p>
                    <ul class="forge-membership-benefits">
                        <li data-i18n="forge-permanent-unlock-keep-forever">Keep forever</li>
                    </ul>
                    <button id="auto-mode-buy-permanent" type="button" data-i18n="buy-permanently">Buy Permanently</button>
                </section>
                ${getForgeMembershipMarkup("auto-mode-buy-membership")}
            </div>
            <div class="iap-secondary-actions">
                <button type="button" data-iap-restore data-i18n="iap-restore-purchases">Restore purchases</button>
                <button type="button" data-iap-manage-subscriptions data-i18n="iap-manage-subscription">Manage subscription</button>
            </div>
            <p class="iap-legal-links">
                <a href="https://dungeon.werkstattl.com/privacy.html" data-iap-legal-url="https://dungeon.werkstattl.com/privacy.html"><span data-i18n="iap-privacy-policy">Privacy Policy</span> <i class="fas fa-arrow-up-right-from-square external-link-icon" aria-hidden="true"></i> <span class="sr-only" data-i18n="opens-in-browser">(opens in browser)</span></a>
                <span data-iap-apple-only hidden><span aria-hidden="true"> · </span><a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/" data-iap-legal-url="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"><span data-i18n="iap-terms-of-use">Terms of Use</span> <i class="fas fa-arrow-up-right-from-square external-link-icon" aria-hidden="true"></i> <span class="sr-only" data-i18n="opens-in-browser">(opens in browser)</span></a></span>
            </p>
            <p class="iap-status" data-iap-status role="status" aria-live="polite"></p>
        </div>`;
    applyTranslations(defaultModalElement);
    if (typeof preparePurchaseUI === 'function') preparePurchaseUI(defaultModalElement);

    const buyPermanentButton = document.querySelector('#auto-mode-buy-permanent');
    const buyMembershipButton = document.querySelector('#auto-mode-buy-membership');
    const closeButton = document.querySelector('#auto-mode-unlock-close');

    if (buyPermanentButton) {
        buyPermanentButton.onclick = () => {
            sfxConfirm.play();
            buyPermanentAutoModeUnlock();
        };
    }
    if (buyMembershipButton) {
        buyMembershipButton.onclick = () => {
            sfxConfirm.play();
            buyAutoModeMembershipUnlock();
        };
    }
    if (closeButton) {
        closeButton.onclick = () => {
            sfxDecline.play();
            closeAutoModeUnlockModal(returnToMenu);
        };
    }
};

function setAutoModeEntitlement(source, active, openSettings = false) {
    let old = autoModeUnlocked;
    if (Object.prototype.hasOwnProperty.call(autoModeEntitlements, source)) {
        autoModeEntitlements[source] = Boolean(active);
        if (source === 'purchase') {
            if (active) {
                localStorage.setItem(AUTO_MODE_PERMANENT_UNLOCK_STORAGE_KEY, 'true');
            } else {
                localStorage.removeItem(AUTO_MODE_PERMANENT_UNLOCK_STORAGE_KEY);
            }
        }
    }
    autoModeUnlocked = Object.values(autoModeEntitlements).some(Boolean);
    if (!autoModeUnlocked) {
        autoMode = false;
        localStorage.setItem('autoMode', 'false');
    }
    updateAutoModeBtnVisibility();
    if (openSettings && typeof window.renderAutoModeSettingsModal === 'function') {
        if (!old && autoModeUnlocked) {
            window.renderAutoModeSettingsModal();
        }
    }
}

function unlockAutoMode(openSettings = true, source = 'purchase') {
    setAutoModeEntitlement(source, true, openSettings);
}

const autoConfirm = () => {
    if (autoMode && autoEngage) {
        // Slight delay to ensure button exists
        setTimeout(() => {
            if (!autoMode || !autoEngage) return;
            const selector = typeof currentEvent !== 'undefined' && currentEvent === 'routeChoice'
                ? `.route-choice-panel [data-route="${autoRoute}"]`
                : '#choice1';
            const btn = document.querySelector(selector);
            if (btn) btn.click();
        }, 100);
    }
};

const autoDecline = () => {
    if (autoMode && autoEngage) {
        setTimeout(() => {
            if (!autoMode || !autoEngage) return;
            const btn = document.querySelector('#choice2');
            if (btn) btn.click();
        }, 100);
    }
};

const autoClaim = () => {
    if (autoMode && autoEngage) {
        setTimeout(() => {
            if (!autoMode || !autoEngage) return;
            const btn = document.querySelector('#battleButton');
            if (btn) btn.click();
        }, 100);
    }
};

const autoModeBtn = document.querySelector("#auto-mode-btn");
const autoModeSettingsBtn = document.querySelector("#auto-mode-settings-btn");

const closeAutoModeSettingsModal = (returnToMenu = true) => {
    defaultModalElement.style.display = "none";
    defaultModalElement.innerHTML = "";
    if (returnToMenu) {
        menuModalElement.style.display = "flex";
        return;
    }

    continueExploring();
    menuModalElement.style.display = "none";
    menuModalElement.innerHTML = "";
    const dimDungeon = document.querySelector('#dungeon-main');
    const dimTitle = document.querySelector('#title-screen');
    if (dimDungeon && window.getComputedStyle(dimDungeon).display !== 'none') {
        dimDungeon.style.filter = "brightness(100%)";
    }
    if (dimTitle && window.getComputedStyle(dimTitle).display !== 'none') {
        dimTitle.style.filter = "brightness(100%)";
    }
};

window.closeAutoModeSettingsModal = closeAutoModeSettingsModal;

const updateAutoModeBtn = () => {
    const buttons = [
        autoModeBtn,
        document.querySelector("#combat-auto-mode-btn"),
    ].filter(Boolean);

    for (const button of buttons) {
        button.classList.toggle("active", autoMode);
        if (button === autoModeBtn && !autoModeUnlocked && button.removeAttribute) {
            button.removeAttribute('aria-pressed');
        } else {
            button.setAttribute("aria-pressed", autoMode ? "true" : "false");
        }
    }
};

// Never use the legacy entitlement migration's visibility key for discovery.
const canDiscoverAutoMode = () => !autoModeUnlocked
    && typeof getPurchasePlatform === 'function' && getPurchasePlatform() === 'android-playstore'
    && typeof player !== 'undefined' && player && player.titles && player.titles.highestFloor >= 5;
const showLockedAutoModeButton = () => canDiscoverAutoMode()
    && localStorage.getItem('autoModeDiscoveryVisible') !== 'false';

const updateAutoModeBtnVisibility = () => {
    const isVisible = autoModeBtnVisible && autoModeUnlocked;
    const locked = Boolean(showLockedAutoModeButton());
    autoModeBtn.classList.toggle('locked', locked);
    const label = locked ? 'auto-mode-unlock' : 'toggle-auto-mode';
    autoModeBtn.setAttribute('data-i18n-attr', `aria-label:${label}`);
    if (typeof t === 'function') autoModeBtn.setAttribute('aria-label', t(label));
    if (autoModeSettingsBtn) {
        autoModeSettingsBtn.classList.toggle("hidden", !isVisible);
    }
    autoModeBtn.classList.toggle('hidden', !isVisible && !locked);
    if (!isVisible && autoMode) {
        autoMode = false;
        localStorage.setItem("autoMode", autoMode);
    }
    updateAutoModeBtn();
};

const stopAutoModeAtFloor = () => {
    if (!autoMode || autoStopFloor === 0 || dungeon.progress.floor < autoStopFloor) {
        return false;
    }

    setAutoModeEnabled(false);
    if (!dungeon.status.paused) {
        dungeonStartPause();
    }
    return true;
};

const setAutoModeEnabled = (enabled) => {
    const nextAutoMode = autoModeUnlocked && !!enabled;
    if (nextAutoMode === autoMode) {
        if (autoMode) stopAutoModeAtFloor();
        updateAutoModeBtn();
        return;
    }

    if (nextAutoMode) {
        sfxPause.play();
    } else {
        sfxUnpause.play();
    }

    autoMode = nextAutoMode;
    updateAutoModeBtn();
    localStorage.setItem("autoMode", autoMode);
    if (autoMode && stopAutoModeAtFloor()) return;
    if (autoMode && typeof currentEvent !== 'undefined' && currentEvent === 'bloodAltar') {
        resolveBloodAltar();
    }
    if (autoMode && typeof window !== 'undefined' && typeof window.maybeAutoAttack === 'function') {
        window.maybeAutoAttack();
    }
    if (autoMode && dungeon.status.paused) {
        dungeonStartPause();
    }
};

const toggleAutoMode = () => {
    setAutoModeEnabled(!autoMode);
};

if (typeof window !== 'undefined') {
    window.setAutoModeEnabled = setAutoModeEnabled;
    window.toggleAutoMode = toggleAutoMode;
}

autoModeBtn.addEventListener('click', function () {
    if (!autoModeUnlocked) {
        if (showLockedAutoModeButton() && typeof openMenu === 'function') {
            openMenu(false, true);
            openAutoModeUnlockModal(false);
        }
        return;
    }
    toggleAutoMode();
});

if (autoModeSettingsBtn) {
    autoModeSettingsBtn.addEventListener('click', function () {
        if (typeof openMenu !== 'function') return;
        openMenu(false, true);
        if (typeof window.renderAutoModeSettingsModal === 'function') {
            window.renderAutoModeSettingsModal(false);
        }
    });
}

updateAutoModeBtnVisibility();
