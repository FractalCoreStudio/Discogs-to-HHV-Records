/**
 * HHV Digger & Discogs Companion - Discogs Sync, Master Versions, Inline Prices, Cart Comparison & Secure Batch Sync
 * Connects HHV product pages, Wishlist (/profil/wunschliste), and Cart (/warenkorb) with Discogs API.
 */

window.HHVSync = (function() {
  'use strict';

  // Use only for text and quoted attributes, never to authorize a URL.
  function escapeHtml(value) {
    return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
  }

  let currentDiscogsRelease = null;
  let currentMasterVersions = null;
  let userWantlistIds = new Set();
  let isConnected = false;
  let authUsername = '';
  let showInlinePrices = true;
  let lastAddedReleaseIds = [];

  /**
   * Initialize Discogs integration on current page
   */
  async function init() {
    try {
      const settings = await chrome.runtime.sendMessage({ action: 'GET_DISPLAY_SETTINGS' });
      showInlinePrices = settings?.showInlinePrices !== false;

      await checkAuth();

      runPageEnhancements();
      setupNavigationObserver();
    } catch (err) {
      console.warn('HHV Sync init error:', err);
    }
  }

  function runPageEnhancements() {
    if (!window.HHVDetector) return;
    const pageType = window.HHVDetector.getPageType();

    if (pageType === 'RELEASE_DETAIL') {
      enhanceReleasePage();
    } else if (pageType === 'WISHLIST') {
      enhanceWishlistPage();
    } else if (pageType === 'CART') {
      enhanceCartPage();
    }
  }

  function setupNavigationObserver() {
    let lastUrl = window.location.href;
    const observer = new MutationObserver(() => {
      if (window.location.href !== lastUrl) {
        lastUrl = window.location.href;
        setTimeout(runPageEnhancements, 350);
      }
    });

    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  async function checkAuth() {
    try {
      const res = await chrome.runtime.sendMessage({ action: 'CHECK_AUTH' });
      if (res && res.success && res.auth?.connected) {
        isConnected = true;
        authUsername = res.auth.username;
        loadUserWantlist();
      } else {
        isConnected = false;
        authUsername = '';
      }
    } catch (e) {
      console.warn('HHV Companion: Could not check auth', e);
    }
  }

  async function loadUserWantlist() {
    if (!isConnected) return;
    try {
      const res = await chrome.runtime.sendMessage({ action: 'GET_USER_WANTLIST' });
      if (res && res.success && res.data?.releaseIds) {
        userWantlistIds = new Set(res.data.releaseIds);
        updateWantlistButtonUI();
      }
    } catch (e) {
      console.warn('Could not load wantlist', e);
    }
  }

  /**
   * 1. Release Detail Page Enhancement
   */
  async function enhanceReleasePage() {
    if (document.getElementById('hhv-discogs-card')) return;
    const releaseData = window.HHVDetector.parseReleaseDetails();
    if (!releaseData || (!releaseData.artist && !releaseData.title)) return;

    try {
      const searchRes = await chrome.runtime.sendMessage({
        action: 'SEARCH_DISCOGS_RELEASE',
        query: {
          artist: releaseData.artist,
          title: releaseData.title,
          catno: releaseData.catno,
          barcode: releaseData.barcode,
          format: releaseData.discogsFormat
        }
      });

      if (searchRes && searchRes.success && searchRes.data && searchRes.data.length > 0) {
        const topMatch = searchRes.data[0];
        currentDiscogsRelease = topMatch;

        const detailsRes = await chrome.runtime.sendMessage({
          action: 'GET_DISCOGS_RELEASE_DETAILS',
          releaseId: topMatch.id
        });

        const details = (detailsRes && detailsRes.success) ? detailsRes.data : null;
        
        if (showInlinePrices && details?.lowest_price && releaseData.priceElement) {
          injectInlinePrice(releaseData.priceElement, details.lowest_price, details.num_for_sale, topMatch.id);
        } else if (showInlinePrices && releaseData.priceElement) {
          injectNotFoundPriceBadge(releaseData.priceElement);
        }

        injectDiscogsReleaseCard(topMatch, details, releaseData);
      } else if (showInlinePrices && releaseData.priceElement) {
        if (!searchRes?.unauthenticated) {
          injectNotFoundPriceBadge(releaseData.priceElement);
        }
      }
    } catch (err) {
      console.warn('Error enhancing release page with Discogs:', err);
    }
  }

  function injectInlinePrice(priceTarget, lowestPrice, numForSale, releaseId) {
    if (!priceTarget || priceTarget.querySelector('.hhv-inline-discogs-price')) return;

    const priceBadge = document.createElement('span');
    priceBadge.className = 'hhv-inline-discogs-price';
    priceBadge.title = `Günstigster Preis auf Discogs Marketplace (${numForSale || 0} Angebote)`;
    priceBadge.innerHTML = `
      <a href="https://www.discogs.com/release/${escapeHtml(releaseId)}" target="_blank" rel="noopener noreferrer">
        Discogs: ab €${lowestPrice.toFixed(2)}
      </a>
    `;

    priceTarget.appendChild(priceBadge);
  }

  function injectNotFoundPriceBadge(priceTarget) {
    if (!priceTarget || priceTarget.querySelector('.hhv-inline-discogs-notfound') || priceTarget.querySelector('.hhv-inline-discogs-price')) return;

    const badge = document.createElement('span');
    badge.className = 'hhv-inline-discogs-notfound';
    badge.title = 'Kein Treffer auf Discogs gefunden - HHV-Preis bleibt unverändert.';
    badge.innerText = '⚠️ Nicht auf Discogs';
    priceTarget.appendChild(badge);
  }

  function injectDiscogsReleaseCard(match, details, hhvData) {
    if (document.getElementById('hhv-discogs-card')) return;

    const target = document.querySelector('.product-buy-box, .add-to-cart, .product-details, .price-box, h1');
    if (!target || !target.parentNode) return;

    const card = document.createElement('div');
    card.id = 'hhv-discogs-card';
    card.className = 'hhv-discogs-card';

    const isInWantlist = userWantlistIds.has(match.id);
    const rating = details?.community?.rating?.average ? details.community.rating.average.toFixed(2) : null;
    const ratingVotes = details?.community?.rating?.count || 0;
    const lowestPrice = details?.lowest_price ? `€${details.lowest_price.toFixed(2)}` : null;
    const numForSale = details?.num_for_sale || 0;
    const masterId = details?.master_id || match.master_id;
    const discogsUrl = `https://www.discogs.com/release/${match.id}`;
    const formatDisplay = match.format ? match.format.join(', ') : (hhvData.rawFormat || 'Vinyl');

    card.innerHTML = `
      <div class="hhv-discogs-card-header">
        <div class="hhv-discogs-logo">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2" fill="none"/>
            <circle cx="12" cy="12" r="3" fill="currentColor"/>
          </svg>
          <strong>Discogs Release Info</strong>
        </div>
        <div class="hhv-discogs-header-links">
          ${masterId ? `
            <a href="https://www.discogs.com/master/${escapeHtml(masterId)}" target="_blank" rel="noopener noreferrer" class="hhv-discogs-link" title="Open Master Release on Discogs">
              Master Page ↗
            </a>
            <span class="hhv-link-sep">•</span>
          ` : ''}
          <a href="${escapeHtml(discogsUrl)}" target="_blank" rel="noopener noreferrer" class="hhv-discogs-link" title="Open Specific Release on Discogs">
            Release ↗
          </a>
        </div>
      </div>

      <div class="hhv-discogs-stats">
        <div class="hhv-stat-item" title="Format of this release">
          <span class="hhv-stat-label">Medium:</span>
          <span class="hhv-stat-val hhv-badge-format">${escapeHtml(formatDisplay)}</span>
        </div>
        ${rating ? `
          <div class="hhv-stat-item" title="${escapeHtml(ratingVotes)} ratings on Discogs">
            <span class="hhv-stat-label">Rating:</span>
            <span class="hhv-stat-val">★ ${rating} <small>(${escapeHtml(ratingVotes)})</small></span>
          </div>
        ` : ''}
        ${lowestPrice ? `
          <div class="hhv-stat-item" title="${escapeHtml(numForSale)} copies for sale on Discogs">
            <span class="hhv-stat-label">Marketplace:</span>
            <span class="hhv-stat-val">from ${lowestPrice} <small>(${escapeHtml(numForSale)} for sale)</small></span>
          </div>
        ` : ''}
      </div>

      <div class="hhv-discogs-actions-grid">
        <button class="hhv-btn-wantlist ${isInWantlist ? 'in-wantlist' : ''}" id="hhv-btn-toggle-wantlist">
          ${isInWantlist ? '✓ In Wantlist (This Pressing)' : '+ Add This Pressing to Wantlist'}
        </button>

        ${masterId ? `
          <button class="hhv-btn-master-versions" id="hhv-btn-toggle-versions">
            <span>💿 Explore All Versions & Pressings</span>
            <span class="hhv-arrow-icon" id="hhv-versions-arrow">▼</span>
          </button>
        ` : ''}
      </div>

      ${masterId ? `
        <div class="hhv-master-versions-drawer" id="hhv-master-versions-drawer" style="display:none;">
          <div class="hhv-versions-header">
            <span>All Pressings for "${escapeHtml(match.title)}"</span>
            <span class="hhv-versions-loading" id="hhv-versions-loading">Loading pressings...</span>
          </div>
          <div class="hhv-versions-list" id="hhv-versions-list"></div>
        </div>
      ` : ''}
    `;

    target.parentNode.insertBefore(card, target.nextSibling);

    const toggleBtn = document.getElementById('hhv-btn-toggle-wantlist');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        toggleWantlist(match.id, hhvData.title);
      });
    }

    if (masterId) {
      const versionsBtn = document.getElementById('hhv-btn-toggle-versions');
      if (versionsBtn) {
        versionsBtn.addEventListener('click', () => {
          toggleMasterVersionsDrawer(masterId);
        });
      }
    }
  }

  async function toggleMasterVersionsDrawer(masterId) {
    const drawer = document.getElementById('hhv-master-versions-drawer');
    const arrow = document.getElementById('hhv-versions-arrow');
    const loadingText = document.getElementById('hhv-versions-loading');
    const listEl = document.getElementById('hhv-versions-list');

    if (!drawer) return;

    if (drawer.style.display === 'block') {
      drawer.style.display = 'none';
      if (arrow) arrow.innerText = '▼';
      return;
    }

    drawer.style.display = 'block';
    if (arrow) arrow.innerText = '▲';

    if (currentMasterVersions) {
      renderMasterVersions(currentMasterVersions);
      return;
    }

    try {
      if (loadingText) loadingText.style.display = 'inline';
      const res = await chrome.runtime.sendMessage({
        action: 'GET_DISCOGS_MASTER_VERSIONS',
        masterId: masterId
      });

      if (loadingText) loadingText.style.display = 'none';

      if (res && res.success && res.data?.versions) {
        currentMasterVersions = res.data.versions;
        renderMasterVersions(currentMasterVersions);
      } else {
        if (listEl) listEl.innerHTML = '<div class="hhv-version-empty">Could not load versions from Discogs.</div>';
      }
    } catch (e) {
      if (loadingText) loadingText.style.display = 'none';
      if (listEl) listEl.innerHTML = `<div class="hhv-version-empty">Error: ${escapeHtml(e.message)}</div>`;
    }
  }

  function renderMasterVersions(versions) {
    const listEl = document.getElementById('hhv-versions-list');
    if (!listEl) return;

    listEl.innerHTML = '';
    if (!versions || versions.length === 0) {
      listEl.innerHTML = '<div class="hhv-version-empty">No alternative versions found.</div>';
      return;
    }

    versions.forEach(v => {
      if (!v) return;
      const isItemInWant = userWantlistIds.has(v.id);
      const row = document.createElement('div');
      row.className = 'hhv-version-row';

      const formatBadge = v.major_formats ? v.major_formats.join(', ') : (v.format || 'Vinyl');
      const countryYear = [v.country, v.released].filter(Boolean).join(' • ');

      row.innerHTML = `
        <div class="hhv-version-meta">
          <div class="hhv-version-title-row">
            <a href="https://www.discogs.com/release/${escapeHtml(v.id)}" target="_blank" rel="noopener noreferrer" class="hhv-version-link">
              ${escapeHtml(v.title)} (${escapeHtml(v.label || 'Discogs')})
            </a>
            <span class="hhv-version-format-badge">${escapeHtml(formatBadge)}</span>
          </div>
          <div class="hhv-version-sub">${escapeHtml(countryYear ? countryYear + ' • ' : '')}Cat# ${escapeHtml(v.catno || 'N/A')}</div>
        </div>
        <button class="hhv-btn-version-want ${isItemInWant ? 'in-want' : ''}" data-release-id="${escapeHtml(v.id)}">
          ${isItemInWant ? '✓ In Want' : '+ Want'}
        </button>
      `;

      const wantBtn = row.querySelector('.hhv-btn-version-want');
      if (wantBtn) {
        wantBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          const btn = e.currentTarget;
          const relId = parseInt(btn.getAttribute('data-release-id'), 10);
          await toggleWantlist(relId, v.title);
          const nowIn = userWantlistIds.has(relId);
          btn.className = `hhv-btn-version-want ${nowIn ? 'in-want' : ''}`;
          btn.innerText = nowIn ? '✓ In Want' : '+ Want';
        });
      }

      listEl.appendChild(row);
    });
  }

  function updateWantlistButtonUI() {
    if (!currentDiscogsRelease) return;
    const btn = document.getElementById('hhv-btn-toggle-wantlist');
    if (!btn) return;

    const isIn = userWantlistIds.has(currentDiscogsRelease.id);
    btn.className = `hhv-btn-wantlist ${isIn ? 'in-wantlist' : ''}`;
    btn.innerText = isIn ? '✓ In Wantlist (This Pressing)' : '+ Add This Pressing to Wantlist';
  }

  async function toggleWantlist(releaseId, title = '') {
    if (!isConnected) {
      showToast('Bitte verbinde deinen Discogs Account im Extension-Popup!', 'warning');
      return;
    }

    const isIn = userWantlistIds.has(releaseId);

    if (isIn) {
      const res = await chrome.runtime.sendMessage({ action: 'REMOVE_FROM_WANTLIST', releaseId });
      if (res && res.success) {
        userWantlistIds.delete(releaseId);
        updateWantlistButtonUI();
        showToast(`Von Discogs Wantlist entfernt`, 'info');
      } else {
        showToast(`Fehler: ${res?.error || 'Konnte nicht entfernt werden'}`, 'error');
      }
    } else {
      const res = await chrome.runtime.sendMessage({ 
        action: 'ADD_TO_WANTLIST', 
        releaseId, 
        notes: `Added from HHV: ${title}` 
      });
      if (res && res.success) {
        userWantlistIds.add(releaseId);
        lastAddedReleaseIds.push(releaseId);
        updateWantlistButtonUI();
        showToast(`✓ Zu Discogs Wantlist hinzugefügt!`, 'success');
      } else {
        showToast(`Fehler: ${res?.error || 'Konnte nicht hinzugefügt werden'}`, 'error');
      }
    }
  }

  /**
   * 2. Wishlist / Wunschliste Page Enhancement with SECURE Process
   */
  async function enhanceWishlistPage() {
    if (!window.HHVDetector) return;
    const items = window.HHVDetector.parseWishlistItems();
    
    // Inject Top Sync Banner with Secure Options
    const targetHeader = document.querySelector('.wishlist-header, .page-title, h1, .account-content, .profile-content, .headline');
    if (targetHeader && targetHeader.parentNode && !document.getElementById('hhv-wishlist-sync-banner')) {
      const banner = document.createElement('div');
      banner.id = 'hhv-wishlist-sync-banner';
      banner.className = 'hhv-wishlist-sync-banner';

      banner.innerHTML = `
        <div class="hhv-sync-banner-content">
          <div class="hhv-sync-banner-info">
            <h3>⚡ Discogs Wunschliste Sync & Matcher</h3>
            <p>
              ${isConnected ? 
                `Verbunden als <strong>@${escapeHtml(authUsername)}</strong> • ${items.length} Artikel auf dieser Seite erkannt.` :
                `Verbinde deinen Discogs Account im Extension-Popup für sicheren Wantlist-Sync.`}
            </p>
          </div>
          <div class="hhv-sync-banner-actions">
            <button class="hhv-btn-secondary" id="hhv-btn-test-sync" ${!isConnected ? 'disabled' : ''} title="Synchronisiert nur den allerersten Artikel als Probe">
              <span>🧪 Test-Import (1 Artikel)</span>
            </button>
            <button class="hhv-btn-primary" id="hhv-btn-open-secure-modal" ${!isConnected ? 'disabled' : ''} title="Öffnet die interaktive Vorschau zur sicheren Bestätigung">
              <span>🔍 Vorschau & Batch-Sync</span>
            </button>
          </div>
        </div>
        <div class="hhv-test-sync-result" id="hhv-test-sync-result" style="display:none;"></div>
      `;

      targetHeader.parentNode.insertBefore(banner, targetHeader.nextSibling);

      // Event: Test-Import (1 Item)
      const testSyncBtn = document.getElementById('hhv-btn-test-sync');
      if (testSyncBtn) {
        testSyncBtn.addEventListener('click', () => {
          runTestSingleImport(items);
        });
      }

      // Event: Open Secure Batch Modal
      const openModalBtn = document.getElementById('hhv-btn-open-secure-modal');
      if (openModalBtn) {
        openModalBtn.addEventListener('click', () => {
          openSecureBatchModal(items);
        });
      }
    }

    if (showInlinePrices && isConnected) {
      loadWishlistInlinePrices(items);
    }
  }

  /**
   * Secure Feature 1: Test-Import (Synchronizes only 1 single item for verification)
   */
  async function runTestSingleImport(items) {
    if (!items || items.length === 0) {
      showToast('Keine Artikel auf der Seite gefunden', 'warning');
      return;
    }

    const testItem = items[0];
    const resultBox = document.getElementById('hhv-test-sync-result');
    if (resultBox) {
      resultBox.style.display = 'block';
      resultBox.innerHTML = `<span>⏳ Suche Treffer für Test-Artikel: <strong>${escapeHtml(testItem.title)}</strong>...</span>`;
    }

    try {
      const searchRes = await chrome.runtime.sendMessage({
        action: 'SEARCH_DISCOGS_RELEASE',
        query: {
          artist: testItem.artist,
          title: testItem.title,
          format: testItem.format
        }
      });

      if (searchRes && searchRes.success && searchRes.data && searchRes.data.length > 0) {
        const match = searchRes.data[0];
        
        // Add to Wantlist
        const addRes = await chrome.runtime.sendMessage({
          action: 'ADD_TO_WANTLIST',
          releaseId: match.id,
          notes: `HHV Test-Import: ${testItem.title}`
        });

        if (addRes && addRes.success) {
          userWantlistIds.add(match.id);
          injectWishlistItemBadge(testItem, match);

          if (resultBox) {
            resultBox.innerHTML = `
              <div class="hhv-test-success-row">
                <span>✅ <strong>Test-Import erfolgreich!</strong> "${escapeHtml(match.title)}" wurde zu deiner Discogs-Wantlist hinzugefügt.</span>
                <a href="https://www.discogs.com/release/${escapeHtml(match.id)}" target="_blank" rel="noopener noreferrer" class="hhv-test-link">Auf Discogs prüfen ↗</a>
                <button class="hhv-btn-undo" id="hhv-btn-undo-test">Rückgängig (Entfernen)</button>
              </div>
            `;

            document.getElementById('hhv-btn-undo-test')?.addEventListener('click', async () => {
              await chrome.runtime.sendMessage({ action: 'REMOVE_FROM_WANTLIST', releaseId: match.id });
              userWantlistIds.delete(match.id);
              resultBox.innerHTML = `<span>↩️ Test-Import wurde rückgängig gemacht.</span>`;
              showToast('Test-Import entfernt', 'info');
            });
          }
          showToast('Test-Import erfolgreich!', 'success');
        } else {
          if (resultBox) resultBox.innerHTML = `<span>❌ Fehler beim Hinzufügen: ${escapeHtml(addRes?.error || 'Unbekannt')}</span>`;
        }
      } else {
        if (resultBox) resultBox.innerHTML = `<span>⚠️ Kein Discogs-Treffer für "${escapeHtml(testItem.title)}" gefunden.</span>`;
      }
    } catch (err) {
      if (resultBox) resultBox.innerHTML = `<span>❌ Fehler: ${escapeHtml(err.message)}</span>`;
    }
  }

  /**
   * Secure Feature 2: Interactive Batch Modal with Dry-Run Preview
   */
  async function openSecureBatchModal(items) {
    let modal = document.getElementById('hhv-secure-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'hhv-secure-modal';
      modal.className = 'hhv-secure-modal-overlay';
      document.body.appendChild(modal);
    }

    modal.innerHTML = `
      <div class="hhv-modal-box">
        <div class="hhv-modal-header">
          <div class="hhv-modal-title">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
              <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z"/>
            </svg>
            <strong>Sicherer Wunschliste-Sync (Vorschau)</strong>
          </div>
          <button class="hhv-btn-close-modal" id="hhv-btn-close-modal">✕</button>
        </div>

        <div class="hhv-modal-body">
          <p class="hhv-modal-desc">
            Prüfe die erkannten Discogs-Treffer, bevor etwas zu deiner Wantlist hinzugefügt wird. Du kannst einzelne Artikel an- oder abwählen.
          </p>

          <div class="hhv-modal-toolbar">
            <label class="hhv-modal-select-all">
              <input type="checkbox" id="hhv-check-select-all" checked />
              <span>Alle Auswählen</span>
            </label>
            <div class="hhv-modal-batch-opt">
              <span>Batch-Größe:</span>
              <select id="hhv-batch-size-select">
                <option value="5">5 Artikel pro Schritt</option>
                <option value="10">10 Artikel pro Schritt</option>
                <option value="999" selected>Alle Ausgewählten</option>
              </select>
            </div>
          </div>

          <div class="hhv-modal-items-list" id="hhv-modal-items-list">
            <div class="hhv-modal-loading">⏳ Suche Discogs-Treffer für ${items.length} Artikel...</div>
          </div>

          <div class="hhv-modal-progress" id="hhv-modal-progress" style="display:none;">
            <div class="hhv-modal-progress-bar">
              <div class="hhv-modal-progress-fill" id="hhv-modal-progress-fill"></div>
            </div>
            <span class="hhv-modal-progress-text" id="hhv-modal-progress-text">Synchronisiere...</span>
          </div>
        </div>

        <div class="hhv-modal-footer">
          <button class="hhv-btn-secondary" id="hhv-btn-cancel-modal">Abbrechen</button>
          <button class="hhv-btn-primary" id="hhv-btn-execute-sync" disabled>
            <span>⚡ Ausgewählte synchronisieren</span>
          </button>
        </div>
      </div>
    `;

    modal.style.display = 'flex';

    document.getElementById('hhv-btn-close-modal')?.addEventListener('click', () => modal.style.display = 'none');
    document.getElementById('hhv-btn-cancel-modal')?.addEventListener('click', () => modal.style.display = 'none');

    // Perform dry-run matches
    const matchedData = [];
    const listEl = document.getElementById('hhv-modal-items-list');

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      try {
        const searchRes = await chrome.runtime.sendMessage({
          action: 'SEARCH_DISCOGS_RELEASE',
          query: {
            artist: item.artist,
            title: item.title,
            format: item.format
          }
        });

        const topMatch = (searchRes && searchRes.success && searchRes.data?.length > 0) ? searchRes.data[0] : null;
        matchedData.push({
          item,
          match: topMatch,
          isInWantlist: topMatch ? userWantlistIds.has(topMatch.id) : false
        });
      } catch (e) {
        matchedData.push({ item, match: null, isInWantlist: false });
      }
    }

    renderModalItems(matchedData);
  }

  function renderModalItems(matchedData) {
    const listEl = document.getElementById('hhv-modal-items-list');
    const executeBtn = document.getElementById('hhv-btn-execute-sync');
    const selectAllCheck = document.getElementById('hhv-check-select-all');

    if (!listEl) return;
    listEl.innerHTML = '';

    matchedData.forEach((entry, idx) => {
      const row = document.createElement('div');
      row.className = 'hhv-modal-row';

      const hasMatch = Boolean(entry.match);
      const isAlreadyIn = entry.isInWantlist;
      const willSync = hasMatch && !isAlreadyIn;

      row.innerHTML = `
        <label class="hhv-modal-row-check">
          <input type="checkbox" class="hhv-item-checkbox" data-index="${idx}" ${willSync ? 'checked' : ''} ${!hasMatch || isAlreadyIn ? 'disabled' : ''} />
        </label>
        <div class="hhv-modal-row-info">
          <div class="hhv-modal-row-hhv">
            <strong>${escapeHtml(entry.item.artist || 'HHV')}</strong> - ${escapeHtml(entry.item.title)}
          </div>
          <div class="hhv-modal-row-discogs">
            ${hasMatch ? `
              <span class="hhv-match-tag">Discogs:</span>
              <a href="https://www.discogs.com/release/${escapeHtml(entry.match.id)}" target="_blank" rel="noopener noreferrer" class="hhv-match-link">
                ${escapeHtml(entry.match.title)} (${escapeHtml(entry.match.format ? entry.match.format.join(', ') : 'Vinyl')}) ↗
              </a>
            ` : `<span class="hhv-no-match-tag">⚠️ Kein eindeutiger Discogs-Treffer</span>`}
          </div>
        </div>
        <div class="hhv-modal-row-status">
          ${isAlreadyIn ? '<span class="hhv-status-badge in-want">Bereits in Wantlist</span>' : 
            hasMatch ? '<span class="hhv-status-badge ready">Bereit</span>' : 
            '<span class="hhv-status-badge unlisted">Übersprungen</span>'}
        </div>
      `;

      listEl.appendChild(row);
    });

    const updateExecuteButtonState = () => {
      const checkedBoxes = listEl.querySelectorAll('.hhv-item-checkbox:checked');
      if (executeBtn) {
        executeBtn.disabled = checkedBoxes.length === 0;
        executeBtn.innerHTML = `<span>⚡ ${checkedBoxes.length} Ausgewählte jetzt synchronisieren</span>`;
      }
    };

    listEl.querySelectorAll('.hhv-item-checkbox').forEach(cb => {
      cb.addEventListener('change', updateExecuteButtonState);
    });

    if (selectAllCheck) {
      selectAllCheck.addEventListener('change', (e) => {
        listEl.querySelectorAll('.hhv-item-checkbox:not(:disabled)').forEach(cb => {
          cb.checked = e.target.checked;
        });
        updateExecuteButtonState();
      });
    }

    updateExecuteButtonState();

    if (executeBtn) {
      executeBtn.onclick = async () => {
        await executeModalBatchSync(matchedData);
      };
    }
  }

  async function executeModalBatchSync(matchedData) {
    const listEl = document.getElementById('hhv-modal-items-list');
    const executeBtn = document.getElementById('hhv-btn-execute-sync');
    const cancelBtn = document.getElementById('hhv-btn-cancel-modal');
    const progressBox = document.getElementById('hhv-modal-progress');
    const progressFill = document.getElementById('hhv-modal-progress-fill');
    const progressText = document.getElementById('hhv-modal-progress-text');
    const batchSize = parseInt(document.getElementById('hhv-batch-size-select')?.value || '999', 10);

    const checkedBoxes = Array.from(listEl.querySelectorAll('.hhv-item-checkbox:checked'));
    if (checkedBoxes.length === 0) return;

    if (executeBtn) executeBtn.disabled = true;
    if (cancelBtn) cancelBtn.disabled = true;
    if (progressBox) progressBox.style.display = 'block';

    const selectedEntries = checkedBoxes.map(cb => {
      const idx = parseInt(cb.getAttribute('data-index'), 10);
      return matchedData[idx];
    });

    let completed = 0;
    const newlyAddedIds = [];

    for (let i = 0; i < selectedEntries.length; i++) {
      const entry = selectedEntries[i];
      if (entry && entry.match) {
        if (progressText) progressText.innerText = `Synchronisiere (${i + 1}/${selectedEntries.length}): ${entry.match.title}`;
        if (progressFill) progressFill.style.width = `${Math.round(((i + 1) / selectedEntries.length) * 100)}%`;

        try {
          const addRes = await chrome.runtime.sendMessage({
            action: 'ADD_TO_WANTLIST',
            releaseId: entry.match.id,
            notes: `Batch-Sync von HHV Wunschliste`
          });

          if (addRes && addRes.success) {
            userWantlistIds.add(entry.match.id);
            newlyAddedIds.push(entry.match.id);
            injectWishlistItemBadge(entry.item, entry.match);
            completed++;
          }
        } catch (e) {
          console.warn('Batch add error:', e);
        }

        // Batch pause if batchSize reached
        if (batchSize < 999 && (i + 1) % batchSize === 0 && (i + 1) < selectedEntries.length) {
          if (progressText) progressText.innerText = `Batch abgeschlossen. Kurze Pause vor dem nächsten Schritt...`;
          await new Promise(r => setTimeout(r, 1500));
        }
      }
    }

    if (progressText) progressText.innerText = `Fertig! ${completed} von ${selectedEntries.length} erfolgreich zu Discogs hinzugefügt.`;
    if (cancelBtn) {
      cancelBtn.disabled = false;
      cancelBtn.innerText = 'Schließen';
    }

    showToast(`✓ ${completed} Artikel erfolgreich synchronisiert!`, 'success');
  }

  async function loadWishlistInlinePrices(items) {
    if (!items || items.length === 0) return;
    for (const item of items) {
      if (item && item.priceElement && !item.priceElement.querySelector('.hhv-inline-discogs-price') && !item.priceElement.querySelector('.hhv-inline-discogs-notfound')) {
        try {
          const searchRes = await chrome.runtime.sendMessage({
            action: 'SEARCH_DISCOGS_RELEASE',
            query: {
              artist: item.artist,
              title: item.title,
              format: item.format
            }
          });

          if (searchRes && searchRes.success && searchRes.data && searchRes.data.length > 0) {
            const match = searchRes.data[0];
            const detailsRes = await chrome.runtime.sendMessage({
              action: 'GET_DISCOGS_RELEASE_DETAILS',
              releaseId: match.id
            });

            if (detailsRes?.success && detailsRes.data?.lowest_price) {
              injectInlinePrice(item.priceElement, detailsRes.data.lowest_price, detailsRes.data.num_for_sale, match.id);
            } else {
              injectNotFoundPriceBadge(item.priceElement);
            }
          } else {
            injectNotFoundPriceBadge(item.priceElement);
          }
        } catch (e) {
          injectNotFoundPriceBadge(item.priceElement);
        }
      }
    }
  }

  function injectWishlistItemBadge(item, match) {
    if (!item || !item.element || item.element.querySelector('.hhv-item-discogs-badge')) return;

    const isIn = userWantlistIds.has(match.id);
    const badge = document.createElement('div');
    badge.className = 'hhv-item-discogs-badge';
    badge.innerHTML = `
      <a href="https://www.discogs.com/release/${escapeHtml(match.id)}" target="_blank" rel="noopener noreferrer" class="hhv-badge-discogs-link" title="Open on Discogs">
        Discogs ID: ${escapeHtml(match.id)} ↗
      </a>
      <span class="hhv-badge-want-status ${isIn ? 'in-want' : ''}">
        ${isIn ? '✓ In Wantlist' : ''}
      </span>
    `;

    const targetEl = item.element.querySelector('.product-title, .title, .item-details') || item.element;
    if (targetEl) targetEl.appendChild(badge);
  }

  /**
   * 3. Cart / Warenkorb Page Enhancement (/warenkorb, /cart)
   */
  async function enhanceCartPage() {
    if (!window.HHVDetector) return;
    const cartData = window.HHVDetector.parseCartItems();
    if (!cartData || !cartData.items || cartData.items.length === 0) return;

    const target = document.querySelector('.cart-summary, .order-summary, .cart-total, .cart-table, .shopping-cart, .checkout-sidebar, .page-header, .summary-container, h1');
    if (!target || !target.parentNode || document.getElementById('hhv-cart-compare-card')) return;

    const compareCard = document.createElement('div');
    compareCard.id = 'hhv-cart-compare-card';
    compareCard.className = 'hhv-cart-compare-card';

    compareCard.innerHTML = `
      <div class="hhv-cart-compare-header">
        <div class="hhv-cart-compare-title">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <path d="M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zM1 2v2h2l3.6 7.59-1.35 2.45c-.16.28-.25.61-.25.96 0 1.1.9 2 2 2h12v-2H7.42c-.14 0-.25-.11-.25-.25l.03-.12.9-1.63h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49c.08-.14.12-.31.12-.48 0-.55-.45-1-1-1H5.21l-.94-2H1zm16 16c-1.1 0-1.99.9-1.99 2s.89 2 1.99 2 2-.9 2-2-.9-2-2-2z"/>
          </svg>
          <strong>HHV vs. Discogs Warenkorb-Vergleich</strong>
        </div>
        <span class="hhv-cart-calc-status" id="hhv-cart-calc-status">${isConnected ? 'Berechne Discogs-Preise...' : 'Discogs Token im Popup benötigt'}</span>
      </div>

      <div class="hhv-cart-totals-grid">
        <div class="hhv-cart-total-col">
          <span class="hhv-col-label">HHV Gesamtsumme:</span>
          <strong class="hhv-col-val" id="hhv-cart-hhv-total">€${cartData.cartTotalNumeric.toFixed(2)}</strong>
        </div>
        <div class="hhv-cart-total-col">
          <span class="hhv-col-label">Discogs Marktplatz (Günstigste):</span>
          <strong class="hhv-col-val hhv-discogs-total-val" id="hhv-cart-discogs-total">${isConnected ? 'Wird ermittelt...' : '--'}</strong>
        </div>
        <div class="hhv-cart-total-col">
          <span class="hhv-col-label">Differenz:</span>
          <strong class="hhv-col-val" id="hhv-cart-diff-val">--</strong>
        </div>
      </div>
      <div class="hhv-cart-items-status" id="hhv-cart-items-status"></div>
    `;

    target.parentNode.insertBefore(compareCard, target);

    if (!isConnected) {
      const itemsStatusEl = document.getElementById('hhv-cart-items-status');
      if (itemsStatusEl) {
        itemsStatusEl.innerHTML = `<span>ℹ️ Verbinde deinen Discogs-Account im Extension-Popup, um den automatischen Warenkorb-Vergleich zu starten.</span>`;
      }
      return;
    }

    let discogsTotal = 0;
    let foundCount = 0;
    let missingCount = 0;

    for (const item of cartData.items) {
      if (!item) continue;
      const qty = item.quantity || 1;
      let itemDiscogsPrice = null;

      try {
        const searchRes = await chrome.runtime.sendMessage({
          action: 'SEARCH_DISCOGS_RELEASE',
          query: {
            artist: item.artist,
            title: item.title,
            format: item.format
          }
        });

        if (searchRes && searchRes.success && searchRes.data && searchRes.data.length > 0) {
          const match = searchRes.data[0];
          const detailsRes = await chrome.runtime.sendMessage({
            action: 'GET_DISCOGS_RELEASE_DETAILS',
            releaseId: match.id
          });

          if (detailsRes?.success && detailsRes.data?.lowest_price) {
            itemDiscogsPrice = detailsRes.data.lowest_price;
            foundCount++;
            discogsTotal += (itemDiscogsPrice * qty);

            if (item.priceElement) {
              injectInlinePrice(item.priceElement, itemDiscogsPrice, detailsRes.data.num_for_sale, match.id);
            }
          }
        }
      } catch (e) {}

      if (itemDiscogsPrice === null) {
        missingCount++;
        discogsTotal += (item.priceNumeric || 0);
        if (item.priceElement) {
          injectNotFoundPriceBadge(item.priceElement);
        }
      }
    }

    const hhvTotal = cartData.cartTotalNumeric;
    const diff = hhvTotal - discogsTotal;
    const diffPercent = hhvTotal > 0 ? Math.round((Math.abs(diff) / hhvTotal) * 100) : 0;

    const calcStatusEl = document.getElementById('hhv-cart-calc-status');
    if (calcStatusEl) calcStatusEl.innerText = `Vergleich fertig (${foundCount}/${cartData.items.length} gefunden)`;

    const discogsTotalEl = document.getElementById('hhv-cart-discogs-total');
    if (discogsTotalEl) discogsTotalEl.innerText = `€${discogsTotal.toFixed(2)}`;

    const diffEl = document.getElementById('hhv-cart-diff-val');
    if (diffEl) {
      if (diff > 0.05) {
        diffEl.className = 'hhv-col-val hhv-diff-cheaper';
        diffEl.innerText = `Discogs €${diff.toFixed(2)} günstiger (-${diffPercent}%)`;
      } else if (diff < -0.05) {
        diffEl.className = 'hhv-col-val hhv-diff-pricier';
        diffEl.innerText = `HHV €${Math.abs(diff).toFixed(2)} günstiger (+${diffPercent}%)`;
      } else {
        diffEl.className = 'hhv-col-val';
        diffEl.innerText = `Preise sind nahezu identisch (±€0.00)`;
      }
    }

    const itemsStatusEl = document.getElementById('hhv-cart-items-status');
    if (itemsStatusEl && missingCount > 0) {
      itemsStatusEl.innerHTML = `<span>ℹ️ Für ${missingCount} Artikel wurde kein Discogs-Treffer gefunden. Dafür wurde der originale HHV-Preis beibehalten.</span>`;
    }
  }

  function showToast(message, type = 'info') {
    let toast = document.getElementById('hhv-toast-notify');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'hhv-toast-notify';
      toast.className = 'hhv-toast-notify';
      document.body.appendChild(toast);
    }

    toast.className = `hhv-toast-notify hhv-toast-${type} hhv-toast-visible`;
    toast.innerText = message;

    setTimeout(() => {
      toast.classList.remove('hhv-toast-visible');
    }, 3500);
  }

  return {
    init,
    showToast
  };
})();

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => window.HHVSync.init());
} else {
  window.HHVSync.init();
}
