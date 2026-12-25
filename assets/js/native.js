let purchaseApi = null;
let purchaseApiLoading = null;
let purchasePlatform = null;
let pendingPurchaseProductId = null;
let purchasesReady = false;
let purchasesInitializing = false;
let reviewApiLoading = null;
// Missing entries use the initial store; null means no usable fresh quote.
const playProducts = new Map();
let playLifetimeLookup = null;
let playQueryInFlight = false;
let pendingPlayCheck = null;
let playOrderInFlight = false;

async function loadNativeReviewApi() {
  if (!reviewApiLoading) {
    reviewApiLoading = import('./review-plugin.js').then(({ InAppReview }) => ({
      // Capacitor proxies expose a callable `then`. Returning the proxy itself
      // makes Promise resolution call InAppReview.then() and hang forever.
      requestReview: () => InAppReview.requestReview(),
    })).catch(error => {
      reviewApiLoading = null;
      throw error;
    });
  }
  return reviewApiLoading;
}

function isPremium() {
  let premium = Boolean(window.__TAURI__ || window.electronAPI);
  if (!premium && isForgeMembershipActive()) {
    premium = true;
  }
  return premium;
}

function isCordova() {
  return typeof window.cordova !== 'undefined';
}

function isDesktopPremiumBuild() {
  return Boolean(window.__TAURI__ || window.electronAPI);
}

function isNativePurchasePlatform() {
  const capacitor = window.Capacitor;
  return Boolean(capacitor && typeof capacitor.isNativePlatform === 'function' &&
    typeof capacitor.getPlatform === 'function' && capacitor.isNativePlatform() &&
    ['ios', 'android'].includes(capacitor.getPlatform()));
}

async function loadPurchaseApi() {
  if (purchaseApi && purchaseApi.store) return purchaseApi;
  if (!purchaseApiLoading) {
    purchaseApiLoading = import('./purchase-plugin.js').then(async ({ CdvPurchase }) => {
      // The plugin defers store creation when a Cordova compatibility bridge exists.
      if (!CdvPurchase.store) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      purchaseApi = CdvPurchase;
      return purchaseApi;
    }).catch(error => {
      purchaseApiLoading = null;
      throw error;
    });
  }
  return purchaseApiLoading;
}

function getPurchasePlatform() {
  if (purchasePlatform) return purchasePlatform;
  if (!isNativePurchasePlatform()) return null;

  purchasePlatform = window.Capacitor.getPlatform() === 'ios'
    ? 'ios-appstore'
    : 'android-playstore';
  return purchasePlatform;
}

function isApplePurchasePlatform() {
  return getPurchasePlatform() === 'ios-appstore';
}

async function nativeInit() {
  // Apply cached lifetime access before contacting the store, including offline.
  if (isForgeLifetimeMembershipActive()) {
    setForgeLifetimeMembershipActive(true);
  }
  if (isDesktopPremiumBuild()) {
    unlockForge('desktop');
    unlockAutoMode(false, 'desktop');
    if (typeof unlockEnemyCustomization === 'function') {
      unlockEnemyCustomization(false);
    }
    return;
  }

  if (!isNativePurchasePlatform()) return;
  try {
    await initializePurchases();
  } catch (error) {
    console.error('Error initializing purchases:', error);
    showPurchaseStatus('iap-status-unavailable', true);
  }
}

async function initializePurchases() {
  if (purchasesInitializing || purchasesReady) return;

  const platform = getPurchasePlatform();
  if (!platform) {
    console.warn('Purchases are not supported on this platform.');
    return;
  }
  purchasesInitializing = true;
  try {
    await loadPurchaseApi();
    await configurePurchaseStore(platform);
  } finally {
    purchasesInitializing = false;
  }
}

function purchaseRegistrations(platform) {
  return [
    {
      type: purchaseApi.ProductType.NON_CONSUMABLE,
      id: FORGE_PRODUCT_ID,
      platform,
    },
    {
      type: purchaseApi.ProductType.NON_CONSUMABLE,
      id: AUTO_MODE_PRODUCT_ID,
      platform,
    },
    {
      type: purchaseApi.ProductType.NON_CONSUMABLE,
      id: ENEMY_CUSTOMIZATION_PRODUCT_ID,
      platform,
    },
    {
      type: purchaseApi.ProductType.PAID_SUBSCRIPTION,
      id: FORGE_MEMBERSHIP_PRODUCT_ID,
      platform,
    },
    {
      type: purchaseApi.ProductType.NON_CONSUMABLE,
      id: FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID,
      platform,
    },
  ];
}

async function configurePurchaseStore(platform) {
  const store = purchaseApi.store;
  const validatorUrl = typeof window.IAP_VALIDATOR_URL === 'string'
    ? window.IAP_VALIDATOR_URL.trim()
    : '';
  if (validatorUrl) {
    store.validator = validatorUrl;
  }

  store.register(purchaseRegistrations(platform));

  store.error(error => {
    if (error && error.code === purchaseApi.ErrorCode.PAYMENT_CANCELLED) return;
    console.error('Purchase error:', error);
    showPurchaseStatus('iap-status-error', true);
  });

  store.when()
    .productUpdated(product => {
      if (platform === 'android-playstore' && product && product.id === FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID &&
          !document.hidden && document.querySelectorAll('[data-iap-lifetime]').length) {
        return preparePurchaseUI();
      }
      refreshPurchaseUI();
    })
    .receiptUpdated(() => syncPurchaseEntitlements())
    .receiptsReady(() => {
      purchasesReady = true;
      syncPurchaseEntitlements();
      refreshPurchaseUI();
    })
    .approved(transaction => {
      // A configured validator is authoritative for subscriptions and refunds.
      // Without one, the plugin's local StoreKit/Play receipt is used.
      if (store.validator) {
        transaction.verify();
      } else {
        grantApprovedProducts(transaction);
        transaction.finish();
      }
    })
    .verified(receipt => {
      receipt.finish();
      syncPurchaseEntitlements();
    })
    .unverified(receipt => {
      console.error('Purchase receipt validation failed:', receipt);
      showPurchaseStatus('iap-status-verification-failed', true);
    });

  if (platform === 'android-playstore' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pendingPlayCheck = null;
      else if (document.querySelectorAll('[data-iap-lifetime]').length) preparePurchaseUI();
    });
  }
  const errors = await store.initialize([platform]);
  if (Array.isArray(errors) && errors.length) {
    console.error('Purchase initialization errors:', errors);
    showPurchaseStatus('iap-status-unavailable', true);
  }
}

function grantApprovedProducts(transaction) {
  // StoreKit 2 also approves existing entitlements at launch and on restore.
  // Reapply the boolean unlocks, but only show purchase UI for a user order.
  const requestedPurchase = transaction.products.some(
    product => product.id === pendingPurchaseProductId
  );
  if (requestedPurchase) pendingPurchaseProductId = null;
  transaction.products.forEach(product => {
    if (product.id === FORGE_PRODUCT_ID) {
      unlockForge('purchase');
    } else if (product.id === AUTO_MODE_PRODUCT_ID) {
      unlockAutoMode(requestedPurchase, 'purchase');
    } else if (product.id === ENEMY_CUSTOMIZATION_PRODUCT_ID) {
      if (typeof unlockEnemyCustomization === 'function') {
        unlockEnemyCustomization(true);
      }
    } else if (product.id === FORGE_MEMBERSHIP_PRODUCT_ID) {
      setForgeMembershipActive(true);
    } else if (product.id === FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID) {
      setForgeLifetimeMembershipActive(true);
    }
  });
  if (requestedPurchase) showPurchaseStatus('iap-status-purchased');
  refreshPurchaseUI();
}

function syncPurchaseEntitlements() {
  if (!purchasesReady || !purchaseApi) return;
  const store = purchaseApi.store;
  const platform = getPurchasePlatform();
  if (!platform) return;

  if (store.owned({ id: FORGE_PRODUCT_ID, platform })) {
    unlockForge('purchase');
  }
  if (store.owned({ id: AUTO_MODE_PRODUCT_ID, platform })) {
    unlockAutoMode(false, 'purchase');
  }
  if (store.owned({ id: ENEMY_CUSTOMIZATION_PRODUCT_ID, platform })) {
    unlockEnemyCustomization(true);
  }

  // Keep the sources separate so subscription expiry cannot remove lifetime
  // benefits. Current receipts also revoke a refunded lifetime purchase.
  setForgeLifetimeMembershipActive(
    store.owned({ id: FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID, platform })
  );
  setForgeMembershipActive(
    store.owned({ id: FORGE_MEMBERSHIP_PRODUCT_ID, platform })
  );
}

// The bundled Play adapter merges offers by ID on store.update(). That can
// retain expired offers and old tokens. Decode a fresh response in isolation,
// still using the same store for ordering, receipts and entitlement checks.
async function loadPlayProducts(plugin) {
  const id = FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID;
  playProducts.set(id, null);
  let timer;
  try {
    // A JS timeout cannot cancel Play's shared native SKU query.
    const query = plugin.getAvailableProducts({ inAppSkus: [id], subsSkus: [] });
    playQueryInFlight = true;
    const result = await Promise.race([
      Promise.resolve(query).finally(() => { playQueryInFlight = false; }),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 10000); }),
    ]);
    if (!result) throw new Error('Play catalog unavailable');
    // Android updates its ProductDetails for every registered SKU it returns.
    const catalog = new purchaseApi.GooglePlay.Products(purchaseApi.store);
    for (const registration of purchaseRegistrations('android-playstore')) {
      const raw = result.products.find(p => p.productId === registration.id);
      if (!raw) continue;
      playProducts.set(registration.id, null);
      const subscription = registration.type === purchaseApi.ProductType.PAID_SUBSCRIPTION;
      if (raw.product_type !== (subscription ? 'subs' : 'inapp')) continue;
      // The v11 decoder substitutes zero and formats its own price for missing fields.
      if (!raw.offers && (!raw.formatted_price || !Number.isSafeInteger(raw.price_amount_micros))) continue;
      const product = catalog.addProduct(registration, raw);
      // Duplicate IDs collapse to one offer with the first token but the last price.
      if (!subscription && raw.offers && product.offers.length !== raw.offers.length) continue;
      playProducts.set(registration.id, product);
    }
  } catch (error) {
    // Even on failure, native ProductDetails may have changed for any SKU.
    // Keep each old quote unavailable until Play returns that product again.
    for (const { id } of purchaseRegistrations('android-playstore')) {
      if (purchaseProduct(id)) playProducts.set(id, null);
    }
  } finally {
    clearTimeout(timer);
  }
}

function refreshPlayLifetime() {
  if (!purchasesReady || getPurchasePlatform() !== 'android-playstore' || isForgeLifetimeMembershipActive()) return;
  const plugins = window.Capacitor.Plugins;
  const plugin = plugins && plugins.PurchasePlugin;
  if (!plugin || !purchaseApi.GooglePlay || !purchaseApi.GooglePlay.Products) return;
  if (!playLifetimeLookup && !playQueryInFlight) {
    playLifetimeLookup = loadPlayProducts(plugin).then(() => {
      playLifetimeLookup = null;
    });
  }
  return playLifetimeLookup;
}

function purchaseProduct(id) {
  const platform = getPurchasePlatform();
  if (platform === 'android-playstore' && playProducts.has(id)) return playProducts.get(id);
  return purchaseApi.store.get(id, platform);
}

// The bundled Play adapter retains isPending when it marks a removed
// payment CANCELLED. Re-run the same eligibility check without those
// receipts, leaving the store's actual receipts and ownership untouched.
function playOfferAvailable(offer) {
  if (offer.canPurchase !== false) return true;
  const store = purchaseApi.store;
  const receipts = store.localReceipts;
  if (!offer.productId || !receipts || !receipts.length) return false;
  const current = receipts.filter(receipt => !receipt.transactions.every(transaction =>
    transaction.isPending && transaction.state === purchaseApi.TransactionState.CANCELLED &&
    transaction.products.some(product => product.id === offer.productId)
  ));
  if (current.length === receipts.length) return false;
  const view = Object.create(store, { localReceipts: { value: current } });
  return view.canPurchase(offer);
}

// Only the Lifetime SKU has interchangeable one-time Play offers. Subscription
// phases (including trials) and permanent unlocks keep their store defaults.
function lifetimeQuote() {
  const platform = getPurchasePlatform();
  const product = purchaseProduct(FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID);
  if (!product) return null;
  if (platform !== 'android-playstore' || !Array.isArray(product.offers)) {
    return { offer: product.getOffer(), pricing: product.pricing };
  }
  // CdvPurchase names the regular option after the SKU and appends @offerId
  // for discounts. Without the token a named offer would order the default.
  const id = FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID;
  const offers = product.offers.filter(offer => {
    if (!offer || typeof offer.order !== 'function' || !playOfferAvailable(offer)) return false;
    if (offer.id !== id) {
      if (typeof offer.id !== 'string' || !offer.id.startsWith(id + '@') || !offer.token) return false;
    }
    const phase = offer.pricingPhases && offer.pricingPhases.length === 1 && offer.pricingPhases[0];
    return phase && typeof phase.price === 'string' && phase.price.trim() && phase.currency &&
      Number.isSafeInteger(phase.priceMicros) && phase.priceMicros >= 0;
  });
  if (!offers.length) return null;
  const base = offers.find(offer => offer.id === id);
  let best = base || offers[0];
  for (const offer of offers) {
    const phase = offer.pricingPhases[0];
    const current = best.pricingPhases[0];
    if (phase.currency === current.currency && phase.priceMicros < current.priceMicros) best = offer;
  }
  const pricing = best.pricingPhases[0];
  return {
    offer: best,
    pricing,
    // Snapshot primitives: the plugin can mutate an existing offer on refresh.
    key: JSON.stringify([best.id, pricing.priceMicros, pricing.currency, pricing.price]),
    regular: base && base !== best ? base.pricingPhases[0] : null,
  };
}

function playOrderBlocked(productId, offer) {
  const store = purchaseApi.store;
  const owned = id => store.owned({ id, platform: 'android-playstore' });
  if (playQueryInFlight || !playOfferAvailable(offer) || owned(productId)) return true;
  if (productId === FORGE_MEMBERSHIP_PRODUCT_ID &&
      (isForgeMembershipActive() || owned(FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID))) return true;

  // Play can resolve order() while the payment is still pending, not owned.
  const plans = [FORGE_MEMBERSHIP_PRODUCT_ID, FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID];
  return plans.includes(productId) && (store.localTransactions || []).some(transaction =>
    // Removed transactions retain isPending in the Play adapter.
    transaction.isPending && transaction.state !== purchaseApi.TransactionState.CANCELLED &&
    transaction.products.some(product => plans.includes(product.id))
  );
}

async function orderProduct(productId, displayed) {
  if (playOrderInFlight) return;
  if (!purchasesReady) {
    showPurchaseStatus('iap-status-loading', true);
    return;
  }

  let offer;
  if (productId === FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID) {
    const current = lifetimeQuote();
    // A changed quote needs another tap. The caller redraws it in finally.
    if (displayed && (!current || current.key !== displayed.key)) return;
    offer = current && current.offer;
  } else {
    pendingPlayCheck = null; // Another selection supersedes a pending price check.
    let product = purchaseProduct(productId);
    if (playLifetimeLookup) {
      const dialog = document.querySelectorAll('[data-iap-lifetime]')[0];
      const price = JSON.stringify(product && product.pricing);
      const request = {};
      pendingPlayCheck = request;
      await playLifetimeLookup;
      if (pendingPlayCheck !== request) return;
      pendingPlayCheck = null;
      refreshPurchaseUI();
      if (document.hidden || (dialog && dialog.isConnected === false)) return;
      product = purchaseProduct(productId);
      if (playOrderInFlight || price !== JSON.stringify(product && product.pricing)) return;
    }
    offer = product && product.getOffer();
  }
  if (!offer) {
    showPurchaseStatus('iap-status-unavailable', true);
    return;
  }

  // Receipts and eligibility can change while waiting for the catalog.
  const play = getPurchasePlatform() === 'android-playstore';
  if (play && playOrderBlocked(productId, offer)) return;
  pendingPurchaseProductId = productId;
  showPurchaseStatus('iap-status-processing');
  // The Play sheet can outlive both the price check and the approval callback.
  playOrderInFlight = play;
  try {
    const error = await offer.order();
    if (error) pendingPurchaseProductId = null;
    if (error && error.code !== purchaseApi.ErrorCode.PAYMENT_CANCELLED) {
      console.error('Purchase failed:', error);
      showPurchaseStatus('iap-status-error', true);
    } else if (error) {
      showPurchaseStatus('iap-status-cancelled');
    }
  } catch (error) {
    pendingPurchaseProductId = null;
    console.error('Purchase failed:', error);
    showPurchaseStatus('iap-status-error', true);
  } finally {
    playOrderInFlight = false;
  }
}

function buyForgeUnlock() {
  return orderProduct(FORGE_PRODUCT_ID);
}

function buyAutoModeUnlock() {
  return orderProduct(AUTO_MODE_PRODUCT_ID);
}

function buyEnemyCustomizationUnlock() {
  return orderProduct(ENEMY_CUSTOMIZATION_PRODUCT_ID);
}

function buyForgeMembership() {
  return orderProduct(FORGE_MEMBERSHIP_PRODUCT_ID);
}

async function buyForgeLifetimeMembership(displayed, button) {
  if (isForgeLifetimeMembershipActive()) return;
  if (!isNativePurchasePlatform()) {
    if (/Android/i.test(navigator.userAgent)) {
      ratingSystem.openGooglePlayForRating();
    } else {
      openExternal(FORGE_PURCHASE_URL);
    }
    return;
  }
  if (isApplePurchasePlatform()) return orderProduct(FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID);
  if (playOrderInFlight || pendingPlayCheck || (button && button.disabled)) return;
  const request = {};
  pendingPlayCheck = request;
  try {
    if (button) button.disabled = true;
    await refreshPlayLifetime();
    if (pendingPlayCheck !== request || isForgeLifetimeMembershipActive() || document.hidden ||
        (button && button.isConnected === false)) return;
    return await orderProduct(FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID, displayed);
  } finally {
    if (pendingPlayCheck === request) pendingPlayCheck = null;
    refreshPurchaseUI();
  }
}

async function restoreNativePurchases() {
  if (!purchasesReady) {
    showPurchaseStatus('iap-status-loading', true);
    return;
  }
  pendingPlayCheck = null;
  showPurchaseStatus('iap-status-restoring');
  try {
    const error = await purchaseApi.store.restorePurchases();
    if (error) {
      console.error('Restore purchases failed:', error);
      showPurchaseStatus('iap-status-restore-error', true);
      return;
    }
    syncPurchaseEntitlements();
    refreshPurchaseUI();
    showPurchaseStatus('iap-status-restored');
  } catch (error) {
    console.error('Restore purchases failed:', error);
    showPurchaseStatus('iap-status-restore-error', true);
  }
}

async function manageNativeSubscriptions() {
  if (!purchasesReady) {
    showPurchaseStatus('iap-status-loading', true);
    return;
  }
  const error = await purchaseApi.store.manageSubscriptions(getPurchasePlatform());
  if (error) {
    console.error('Manage subscriptions failed:', error);
    showPurchaseStatus('iap-status-error', true);
  }
}

function showPurchaseStatus(key, isError = false) {
  document.querySelectorAll('[data-iap-status]').forEach(element => {
    element.textContent = typeof t === 'function' ? t(key) : key;
    element.classList.toggle('iap-status-error', isError);
  });
}

function refreshPurchaseUI(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const platform = getPurchasePlatform();
  const lifetime = platform && purchasesReady && !playLifetimeLookup && lifetimeQuote();

  root.querySelectorAll('[data-iap-product]').forEach(element => {
    const productId = element.dataset.iapProduct;
    if (!platform) {
      const fallbackKey = productId === FORGE_MEMBERSHIP_PRODUCT_ID
        ? 'forge-membership-price'
        : productId === FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID
        ? 'forge-membership-lifetime-price'
        : 'forge-permanent-unlock-price';
      element.textContent = typeof t === 'function' ? t(fallbackKey) : fallbackKey;
      return;
    }
    if (element.dataset.iapStandalone !== undefined) {
      const unlocked = productId === AUTO_MODE_PRODUCT_ID
        ? autoModeEntitlements.purchase || autoModeEntitlements.legacy
        : forgeEntitlements.purchase;
      if (unlocked || isForgeMembershipActive()) {
        element.textContent = t(unlocked ? 'title-unlocked-label' : 'iap-included');
        return;
      }
      if (!purchasesReady) element.textContent = '—';
    }
    if (!purchasesReady) return;
    const isLifetime = productId === FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID;
    if (isLifetime && platform === 'android-playstore') element.hidden = isForgeLifetimeMembershipActive();
    const product = isLifetime ? lifetime : purchaseProduct(productId);
    const price = product && product.pricing && product.pricing.price;
    if (!price) {
      const key = isLifetime && playLifetimeLookup ? 'iap-price-loading' : 'iap-status-unavailable';
      element.textContent = typeof t === 'function' ? t(key) : key;
      return;
    }
    const key = productId === FORGE_MEMBERSHIP_PRODUCT_ID
      ? 'iap-price-per-month'
      : 'iap-price-one-time';
    element.textContent = typeof t === 'function' ? t(key, { price }) : price;
  });

  const regular = lifetime && !isForgeLifetimeMembershipActive() && lifetime.regular;
  const fraction = regular ? lifetime.pricing.priceMicros / regular.priceMicros : 1;
  const percent = Math.round((1 - fraction) * 100);
  const showPercent = percent > 0 && (percent < 100 || fraction === 0);
  root.querySelectorAll('[data-iap-lifetime-discount]').forEach(element => {
    element.hidden = !regular;
    if (!regular) return;
    element.querySelector('s').textContent = regular.price;
    const badge = element.querySelector('bdi');
    badge.hidden = !showPercent;
    badge.textContent = `−${percent}%`;
  });
  root.querySelectorAll('[data-iap-lifetime-badge]').forEach(element => {
    element.hidden = !showPercent;
    if (showPercent) element.querySelector('bdi').textContent = `−${percent}%`;
  });

  root.querySelectorAll('[data-iap-store-terms]').forEach(element => {
    const key = isApplePurchasePlatform()
      ? 'forge-membership-cancel-app-store'
      : 'forge-membership-cancel-google-play';
    element.setAttribute('data-i18n', key);
    element.textContent = typeof t === 'function' ? t(key) : key;
  });

  root.querySelectorAll('[data-iap-restore]').forEach(button => {
    button.onclick = restoreNativePurchases;
    button.hidden = !platform;
    button.disabled = Boolean(platform) && !purchasesReady;
  });
  root.querySelectorAll('[data-iap-manage-subscriptions]').forEach(button => {
    button.onclick = manageNativeSubscriptions;
    button.hidden = !platform || !isForgeSubscriptionActive();
    button.disabled = Boolean(platform) && !purchasesReady;
  });
  root.querySelectorAll('[data-iap-apple-only]').forEach(element => {
    element.hidden = !isApplePurchasePlatform();
  });
  root.querySelectorAll('[data-iap-subscribe]').forEach(button => {
    const active = isForgeMembershipActive();
    const key = isForgeLifetimeMembershipActive() ? 'forge-membership-lifetime-owned'
      : active ? 'forge-membership-subscribed' : 'forge-membership-subscribe';
    button.disabled = active || (Boolean(platform) && !purchasesReady);
    button.setAttribute('data-i18n', key);
    button.textContent = typeof t === 'function' ? t(key) : key;
  });
  root.querySelectorAll('[data-iap-lifetime]').forEach(button => {
    const owned = isForgeLifetimeMembershipActive();
    const key = owned ? 'forge-membership-lifetime-owned' : 'forge-membership-buy-lifetime';
    button.disabled = owned || Boolean(pendingPlayCheck || playLifetimeLookup) ||
      (Boolean(platform) && (!lifetime || !lifetime.offer));
    button.setAttribute('data-i18n', key);
    button.textContent = typeof t === 'function' ? t(key) : key;
    button.onclick = () => buyForgeLifetimeMembership(lifetime, button);
  });
  root.querySelectorAll('[data-iap-lifetime-subscription-note]').forEach(element => {
    element.hidden = !isForgeSubscriptionActive() || isForgeLifetimeMembershipActive();
  });
  root.querySelectorAll('[data-iap-legal-url]').forEach(link => {
    link.onclick = event => {
      event.preventDefault();
      openExternal(link.dataset.iapLegalUrl);
    };
  });
}

function getMembershipOverviewMarkup() {
  if (!getPurchasePlatform() || isDesktopPremiumBuild()) {
    return `<p data-i18n="forge-membership-description">Support ongoing development of Quick Dungeon Crawler and receive Forge Member benefits.</p>`;
  }
  return `<section class="forge-unlock-option iap-standalone">
    <h4 data-i18n="iap-separate-unlocks">Available separately</h4>
    <div class="iap-option-row">
      <div><small data-i18n="menu">Menu</small> › <strong data-i18n="auto-mode">Auto Mode</strong></div>
      <span data-iap-standalone data-iap-product="${AUTO_MODE_PRODUCT_ID}">—</span>
    </div>
    <small data-i18n="auto-mode-description">Automatically engage enemies, claim loot and open doors.</small>
    <div class="iap-option-row">
      <div><small data-i18n="inventory">Inventory</small> › <strong data-i18n="the-forge">The Forge</strong></div>
      <span data-iap-standalone data-iap-product="${FORGE_PRODUCT_ID}">—</span>
    </div>
    <small data-i18n="iap-forge-token-access">No tokens needed. Gold and material costs still apply.</small>
  </section>`;
}

function getMembershipComparisonMarkup(subscribeButtonId) {
  return `<details class="iap-comparison">
    <summary>
      <span data-i18n="iap-compare-memberships">Compare memberships</span>
      <small data-i18n="iap-membership-summary">Lifetime or monthly · Forge and Auto Mode included</small>
      <span data-iap-lifetime-badge hidden><span data-i18n="forge-membership-lifetime">Lifetime Membership</span> <bdi dir="ltr"></bdi></span>
    </summary>
    ${getForgeMembershipMarkup(subscribeButtonId)}
  </details>`;
}

function getForgeMembershipMarkup(subscribeButtonId) {
  return `<section class="forge-unlock-option">
    <h4 data-i18n="forge-membership">The Forge Membership</h4>
    <ul class="forge-membership-benefits">
      <li data-i18n="forge-membership-benefit-premium">All premium features, including the Forge and Auto Mode.</li>
      <li data-i18n="forge-membership-benefit-inventory">Expanded inventory (+50 slots)</li>
      <li data-i18n="forge-membership-benefit-resting">Enhanced resting recovery</li>
      <li data-i18n="forge-membership-benefit-gold">10% gold found</li>
      <li data-i18n="forge-membership-benefit-title">Exclusive Forge Member title</li>
      <li data-i18n="forge-membership-benefit-supports-development">Supports ongoing development</li>
    </ul>
    <div class="forge-membership-plans">
      <div class="forge-membership-plan">
        <h5 data-i18n="forge-membership-lifetime">Lifetime Membership</h5>
        <p data-iap-lifetime-discount hidden><s></s> <bdi dir="ltr"></bdi></p>
        <p class="forge-unlock-price" data-iap-product="${FORGE_LIFETIME_MEMBERSHIP_PRODUCT_ID}" data-i18n="iap-price-loading">Price shown at checkout</p>
        <p class="forge-membership-terms" data-i18n="forge-membership-lifetime-terms">All membership benefits forever. Pay once, no renewal.</p>
        <p class="forge-membership-terms" data-iap-lifetime-subscription-note hidden data-i18n="forge-membership-lifetime-subscription-note">Buying lifetime does not cancel your monthly subscription. Manage it through your store.</p>
        <button type="button" data-iap-lifetime data-i18n="forge-membership-buy-lifetime">Buy Lifetime</button>
      </div>
      <div class="forge-membership-plan">
        <h5 data-i18n="forge-membership-monthly">Monthly Membership</h5>
        <p class="forge-unlock-price" data-iap-product="${FORGE_MEMBERSHIP_PRODUCT_ID}" data-i18n="iap-price-loading">Price shown at checkout</p>
        <p class="forge-membership-terms" data-i18n="forge-membership-auto-renewing">Auto-renewing subscription</p>
        <p class="forge-membership-terms" data-iap-store-terms data-i18n="forge-membership-cancel-google-play">Cancel anytime through Google Play.</p>
        <button id="${subscribeButtonId}" type="button" data-iap-subscribe data-i18n="forge-membership-subscribe">Subscribe</button>
      </div>
    </div>
  </section>`;
}

function preparePurchaseUI(root = document) {
  const lookup = refreshPlayLifetime();
  refreshPurchaseUI(root);
  if (lookup) return lookup.then(() => refreshPurchaseUI(root));
}

function openExternal(url) {
  if (window.__TAURI__ && window.__TAURI__.opener && window.__TAURI__.opener.openUrl) {
    window.__TAURI__.opener.openUrl(url);
  } else if (window.electronAPI && typeof window.electronAPI.openExternal === 'function') {
    window.electronAPI.openExternal(url);
  } else {
    window.open(url, '_system');
  }
}
