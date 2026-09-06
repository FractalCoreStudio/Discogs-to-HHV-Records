/**
 * HHV Digger & Discogs Companion - Page Detector & DOM Parser
 * Analyzes HHV.de pages to extract release metadata, format/medium, tracklists, wishlist, and cart items.
 */

window.HHVDetector = (function() {
  'use strict';

  function getPageType() {
    const pathname = window.location.pathname;
    const url = window.location.href;

    // Wishlist detection (including /profil/wunschliste, /profil/wunschliste-S16, /account/wishlist etc.)
    if (pathname.includes('/profil/wunschliste') || 
        pathname.includes('/wunschliste') || 
        pathname.includes('/wishlist') || 
        pathname.includes('/account/wishlist') || 
        pathname.includes('/merkzettel')) {
      return 'WISHLIST';
    }

    // Cart / Warenkorb detection
    if (pathname.includes('/warenkorb') || 
        pathname.includes('/cart') || 
        pathname.includes('/checkout/cart') || 
        pathname.includes('/basket') ||
        document.querySelector('.cart-container, .cart-table, .shopping-cart-table, #cart_items')) {
      return 'CART';
    }

    // HHV Record detail pages
    if (pathname.includes('/records/item/') || pathname.includes('/records/artikeldaten/') || 
        pathname.includes('/shop/de/records/item/') || pathname.includes('/shop/en/records/item/') ||
        pathname.includes('/artikel/') || pathname.includes('/shop/de/artikel/') || pathname.includes('/shop/en/artikel/') ||
        document.querySelector('.product-details, .record-details, [itemtype*="Product"], .tracklist-container')) {
      return 'RELEASE_DETAIL';
    }

    if (pathname.includes('/records/') || document.querySelector('.product-list, .records-list, .products-grid')) {
      return 'PRODUCT_LIST';
    }

    return 'OTHER';
  }

  /**
   * Helper: Normalize medium / format into standard Discogs formats
   */
  function normalizeMediaFormat(rawFormat) {
    if (!rawFormat) return { discogsFormat: 'Vinyl', raw: 'Vinyl' };
    const str = rawFormat.toLowerCase();

    if (str.includes('cd') || str.includes('compact disc')) {
      return { discogsFormat: 'CD', raw: rawFormat };
    }
    if (str.includes('cassette') || str.includes('tape') || str.includes('kassette')) {
      return { discogsFormat: 'Cassette', raw: rawFormat };
    }
    if (str.includes('boxset') || str.includes('box set') || str.includes('box-set')) {
      return { discogsFormat: 'Box Set', raw: rawFormat };
    }
    if (str.includes('7"') || str.includes('7 inch') || str.includes("7'")) {
      return { discogsFormat: 'Vinyl', subFormat: '7"', raw: rawFormat };
    }
    if (str.includes('10"') || str.includes('10 inch') || str.includes("10'")) {
      return { discogsFormat: 'Vinyl', subFormat: '10"', raw: rawFormat };
    }
    if (str.includes('12"') || str.includes('12 inch') || str.includes("12'")) {
      return { discogsFormat: 'Vinyl', subFormat: '12"', raw: rawFormat };
    }
    if (str.includes('2lp') || str.includes('2x12') || str.includes('double lp')) {
      return { discogsFormat: 'Vinyl', subFormat: '2xLP', raw: rawFormat };
    }
    if (str.includes('lp') || str.includes('vinyl') || str.includes('schallplatte')) {
      return { discogsFormat: 'Vinyl', subFormat: 'LP', raw: rawFormat };
    }

    return { discogsFormat: 'Vinyl', raw: rawFormat };
  }

  /**
   * Helper: Parse numeric price from currency string (e.g. "29,99 €" -> 29.99)
   */
  function parseNumericPrice(priceStr) {
    if (!priceStr) return 0;
    const clean = priceStr.replace(/[^\d,\.]/g, '').replace(',', '.');
    const num = parseFloat(clean);
    return isNaN(num) ? 0 : num;
  }

  /**
   * Parse Release Details on a single product page
   */
  function parseReleaseDetails() {
    const data = {
      artist: '',
      title: '',
      label: '',
      catno: '',
      barcode: '',
      rawFormat: '',
      discogsFormat: 'Vinyl',
      year: '',
      price: '',
      priceNumeric: 0,
      priceElement: null,
      coverUrl: '',
      tracks: []
    };

    // 1. Check schema.org / JSON-LD first
    const jsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of jsonLdScripts) {
      try {
        const json = JSON.parse(script.textContent);
        const product = json['@type'] === 'Product' ? json : (json['@graph']?.find(g => g['@type'] === 'Product'));
        if (product) {
          data.title = product.name || '';
          if (product.brand?.name) data.artist = product.brand.name;
          if (product.gtin13 || product.gtin8 || product.sku) data.barcode = product.gtin13 || product.gtin8 || product.sku;
          if (product.image) data.coverUrl = Array.isArray(product.image) ? product.image[0] : product.image;
          if (product.offers?.price) {
            data.price = `${product.offers.price} ${product.offers.priceCurrency || 'EUR'}`;
            data.priceNumeric = parseNumericPrice(String(product.offers.price));
          }
        }
      } catch (e) {
        // ignore json parse error
      }
    }

    // 2. DOM Selectors for Artist & Title
    if (!data.artist || !data.title) {
      const h1 = document.querySelector('h1.product-title, h1[itemprop="name"], h1.record-title, h1');
      if (h1) {
        const artistEl = h1.querySelector('.artist, [itemprop="byArtist"], strong, a') || 
                         document.querySelector('.product-artist, .record-artist, [itemprop="brand"]');
        if (artistEl) {
          data.artist = artistEl.innerText.trim();
          const titleText = h1.innerText.replace(data.artist, '').replace(/^[-:–]\s*/, '').trim();
          if (titleText) data.title = titleText;
        } else {
          const parts = h1.innerText.split(/\s*[-–—:]\s*/);
          if (parts.length >= 2) {
            data.artist = parts[0].trim();
            data.title = parts.slice(1).join(' - ').trim();
          } else {
            data.title = h1.innerText.trim();
          }
        }
      }
    }

    // Fallback OpenGraph meta tags
    if (!data.artist) {
      const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
      if (ogTitle) {
        const parts = ogTitle.split(/\s*[-–—|]\s*/);
        if (parts.length >= 2) {
          data.artist = parts[0].trim();
          if (!data.title) data.title = parts[1].trim();
        }
      }
    }

    // Cover Image
    if (!data.coverUrl) {
      const img = document.querySelector('.product-image img, .cover-art img, [itemprop="image"], .main-image img');
      if (img) data.coverUrl = img.src || img.getAttribute('data-src') || '';
    }

    // Price Element
    data.priceElement = document.querySelector('.product-price, .price, [itemprop="price"], .total-price, .price-box, .current-price');
    if (data.priceElement && !data.price) {
      data.price = data.priceElement.innerText.trim();
      data.priceNumeric = parseNumericPrice(data.price);
    }

    // 3. Scan for Attributes (Format / Medium, Label, Cat#, Barcode, Year)
    document.querySelectorAll('tr, li, div.attribute, dl, dt, dd, .product-attributes tr, .product-info-list li').forEach(el => {
      const text = el.innerText || '';
      
      if (/Format|Medium|Tonträger|Ausführung/i.test(text) && !data.rawFormat) {
        const val = text.split(/[:\t\n]/).slice(1).join(':').trim();
        if (val) data.rawFormat = val;
      }
      if (/Label|Plattenfirma/i.test(text) && !data.label) {
        const val = text.split(/[:\t\n]/).slice(1).join(':').trim();
        if (val) data.label = val;
      }
      if (/Katalognummer|Cat\s*#|Bestellnummer|Cat\.?\s*No|Artikel-Nr/i.test(text) && !data.catno) {
        const val = text.split(/[:\t\n]/).slice(1).join(':').trim();
        if (val) data.catno = val;
      }
      if (/Barcode|EAN|GTIN/i.test(text) && !data.barcode) {
        const match = text.match(/\b\d{12,13}\b/);
        if (match) data.barcode = match[0];
      }
      if (/Erscheinungsjahr|Release\s*Date|Jahr/i.test(text) && !data.year) {
        const match = text.match(/\b(19|20)\d{2}\b/);
        if (match) data.year = match[0];
      }
    });

    // Check title badges/tags for format
    if (!data.rawFormat) {
      const fullText = (data.title + ' ' + (document.querySelector('.product-details, .product-info')?.innerText || '')).toLowerCase();
      if (fullText.includes('2lp') || fullText.includes('2x vinyl')) data.rawFormat = '2LP Vinyl';
      else if (fullText.includes('7"') || fullText.includes('7 inch')) data.rawFormat = '7" Vinyl';
      else if (fullText.includes('10"') || fullText.includes('10 inch')) data.rawFormat = '10" Vinyl';
      else if (fullText.includes('12"') || fullText.includes('12 inch')) data.rawFormat = '12" Vinyl';
      else if (fullText.includes(' cd') || fullText.includes('[cd]')) data.rawFormat = 'CD';
      else if (fullText.includes('cassette') || fullText.includes('tape')) data.rawFormat = 'Cassette';
      else data.rawFormat = 'Vinyl';
    }

    const norm = normalizeMediaFormat(data.rawFormat);
    data.discogsFormat = norm.discogsFormat;
    data.subFormat = norm.subFormat || norm.raw;

    // 4. Tracklist Parsing
    data.tracks = parseTracklist();

    return data;
  }

  /**
   * Parse Tracklist items from HHV product page
   * HHV uses varying DOM structures — this parser tries multiple strategies.
   */
  function parseTracklist() {
    const tracks = [];
    const TRACK_PATTERN = /^([A-Z]\d{0,2}|\d{1,2}[\.)\-]?)\s+(.+)/i;

    // === Strategy 1: Known tracklist containers ===
    const trackContainers = document.querySelectorAll(
      '.tracklist, .tracks, .product-tracks, .track-list, table.tracks, ' +
      'ol.tracklist, [data-tracklist], .tracklisting, .trackList, ' +
      '.product-tracklist, .record-tracklist'
    );
    let candidateElements = [];

    if (trackContainers.length > 0) {
      trackContainers.forEach(container => {
        const items = container.querySelectorAll('li, tr, .track-row, .track-item, .track, div, p');
        if (items.length > 0) {
          candidateElements.push(...items);
        } else {
          candidateElements.push(container);
        }
      });
    }

    // === Strategy 2: List items in product description or detail sections ===
    if (candidateElements.length === 0) {
      const listSelectors = [
        '.product-description li',
        '.product-details li',
        '.tab-content li',
        '.article-description li',
        '.detail-description li',
        '.content-description li'
      ];
      
      const allListItems = document.querySelectorAll(listSelectors.join(', '));
      allListItems.forEach(el => {
        const text = el.innerText.trim();
        if (TRACK_PATTERN.test(text)) {
          candidateElements.push(el);
        }
      });
    }

    // === Strategy 3: Brute-force scan — find ANY element on the page whose text 
    //     matches "A1 SongTitle" or "1. SongTitle" patterns ===
    if (candidateElements.length === 0) {
      // Scan divs, paragraphs, table rows, list items, spans — anything that contains track-like text
      const allCandidates = document.querySelectorAll(
        'div, p, li, tr, span, dd, dt'
      );
      
      const potentialTrackEls = [];
      allCandidates.forEach(el => {
        // Skip very large containers (they contain the whole page)
        if (el.children.length > 5) return;
        // Skip elements that are inside known non-tracklist areas
        if (el.closest('nav, header, footer, .product-price, .price, form, .breadcrumb, script, style')) return;
        
        const text = el.innerText?.trim();
        if (!text || text.length < 3 || text.length > 200) return;
        
        // Must match "A1 Title" or "B2 Title" or "1. Title" etc.
        if (TRACK_PATTERN.test(text)) {
          // Make sure this element's text IS the track line, not a parent that contains many lines
          const directText = getDirectTextContent(el).trim();
          if (directText && TRACK_PATTERN.test(directText)) {
            potentialTrackEls.push(el);
          } else if (el.children.length <= 2) {
            potentialTrackEls.push(el);
          }
        }
      });

      // Only use brute-force results if we found at least 2 tracks (to filter false positives)
      if (potentialTrackEls.length >= 2) {
        candidateElements = potentialTrackEls;
      }
    }

    // === Parse candidates into track objects ===
    candidateElements.forEach((el, idx) => {
      const text = el.innerText.trim();
      if (!text || text.length < 2) return;

      const posMatch = text.match(/^([A-Z]\d{0,2}|\d{1,2}[\.)\-]?)\s*[-–.]?\s*/i);
      let position = posMatch ? posMatch[1].replace(/[\.)\-]/, '').trim() : `${idx + 1}`;
      let titleWithDuration = posMatch ? text.substring(posMatch[0].length).trim() : text;

      const durationMatch = titleWithDuration.match(/[\(\[]?(\d{1,2}:\d{2})[\)\]]?\s*$/);
      let duration = durationMatch ? durationMatch[1] : '';
      let title = durationMatch ? titleWithDuration.substring(0, durationMatch.index).trim() : titleWithDuration;
      title = title.replace(/[-–—]\s*$/, '').trim();

      if (title && title.length >= 2) {
        // Avoid duplicates
        const isDuplicate = tracks.some(t => t.title === title && t.position === position.toUpperCase());
        if (!isDuplicate) {
          tracks.push({
            position: position.toUpperCase(),
            title: title,
            duration: duration,
            element: el,
            rawText: text
          });
        }
      }
    });

    return tracks;
  }

  /**
   * Get direct text content of an element (excluding children)
   */
  function getDirectTextContent(el) {
    let text = '';
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.textContent;
      }
    }
    return text;
  }

  /**
   * Parse Wishlist Items on HHV (/profil/wunschliste, /profil/wunschliste-S*, /account/wishlist)
   */
  function parseWishlistItems() {
    const items = [];
    const rows = document.querySelectorAll('.wishlist-item, .cart-item, tr.item, .article-row, .product-card, [data-wishlist-item], tr.article, .product-list-item, .item-container, article');

    rows.forEach(row => {
      const titleLink = row.querySelector('a.title, a.product-title, .title a, h3 a, h4 a, a[href*="/records/"], a[href*="/item/"], a[href*="/artikel/"]');
      if (!titleLink) return;

      const url = titleLink.href;
      const fullTitle = titleLink.innerText.trim();
      
      let artist = '';
      let title = fullTitle;
      const artistEl = row.querySelector('.artist, .product-artist, strong, .brand');
      if (artistEl) {
        artist = artistEl.innerText.trim();
        title = fullTitle.replace(artist, '').replace(/^[-:–]\s*/, '').trim();
      } else if (fullTitle.includes(' - ')) {
        const parts = fullTitle.split(' - ');
        artist = parts[0].trim();
        title = parts.slice(1).join(' - ').trim();
      }

      // Format detection in row
      const rowText = row.innerText || '';
      const formatNorm = normalizeMediaFormat(rowText);

      const priceEl = row.querySelector('.price, .product-price, .total-price, .current-price, .amount');
      const price = priceEl ? priceEl.innerText.trim() : '';

      const imgEl = row.querySelector('img');
      const coverUrl = imgEl ? (imgEl.src || imgEl.getAttribute('data-src') || '') : '';

      const idMatch = url.match(/\/item\/([^\/\?]+)/) || url.match(/\/artikel\/[^\/]+-(\d+)/) || url.match(/\/(\d+)/);
      const itemId = idMatch ? idMatch[1] : `hhv_${Math.random().toString(36).substr(2, 9)}`;

      items.push({
        id: itemId,
        element: row,
        artist,
        title,
        price,
        priceNumeric: parseNumericPrice(price),
        priceElement: priceEl,
        format: formatNorm.discogsFormat,
        subFormat: formatNorm.subFormat || formatNorm.raw,
        url,
        coverUrl
      });
    });

    return items;
  }

  /**
   * Parse Cart Items on HHV (/warenkorb, /cart)
   */
  function parseCartItems() {
    const items = [];
    const rows = document.querySelectorAll(
      '.cart-item, tr.cart-item, .cart-table tbody tr, .basket-item, ' +
      'tr.product-row, .order-item, [data-cart-item], .shopping-cart__item, ' +
      '.cart-list li, article.item, .item-list .item, tr[data-article-id]'
    );

    rows.forEach(row => {
      const titleLink = row.querySelector(
        'a[href*="/records/"], a[href*="/item/"], a[href*="/artikel/"], ' +
        'a.product-title, .title a, .product-name a, .article-name a'
      );
      if (!titleLink) return;

      const url = titleLink.href;
      const fullTitle = titleLink.innerText.trim();

      let artist = '';
      let title = fullTitle;
      const artistEl = row.querySelector('.artist, .product-artist, strong, .brand, .article-brand');
      if (artistEl) {
        artist = artistEl.innerText.trim();
        title = fullTitle.replace(artist, '').replace(/^[-:–]\s*/, '').trim();
      } else if (fullTitle.includes(' - ')) {
        const parts = fullTitle.split(' - ');
        artist = parts[0].trim();
        title = parts.slice(1).join(' - ').trim();
      }

      const rowText = row.innerText || '';
      const formatNorm = normalizeMediaFormat(rowText);

      // Extract Quantity
      const qtyInput = row.querySelector('input[name*="quantity"], input.qty, select.quantity, .article-qty input');
      const qtyText = row.querySelector('.quantity, .qty, .amount-col');
      let quantity = 1;
      if (qtyInput) {
        quantity = parseInt(qtyInput.value, 10) || 1;
      } else if (qtyText) {
        const qm = qtyText.innerText.match(/\b\d+\b/);
        if (qm) quantity = parseInt(qm[0], 10) || 1;
      }

      // Price element (Item subtotal or unit price)
      const priceEl = row.querySelector('.total-price, .price, .item-price, .amount, .col-total, .article-price');
      const price = priceEl ? priceEl.innerText.trim() : '';

      const imgEl = row.querySelector('img');
      const coverUrl = imgEl ? (imgEl.src || imgEl.getAttribute('data-src') || '') : '';

      const idMatch = url.match(/\/item\/([^\/\?]+)/) || url.match(/\/artikel\/[^\/]+-(\d+)/) || url.match(/\/(\d+)/);
      const itemId = idMatch ? idMatch[1] : `hhv_cart_${Math.random().toString(36).substr(2, 9)}`;

      items.push({
        id: itemId,
        element: row,
        artist,
        title,
        quantity,
        price,
        priceNumeric: parseNumericPrice(price),
        priceElement: priceEl,
        format: formatNorm.discogsFormat,
        subFormat: formatNorm.subFormat || formatNorm.raw,
        url,
        coverUrl
      });
    });

    // Detect Cart Total Container & Amount
    const totalEl = document.querySelector('.cart-total, .total-amount, .order-total, .cart-summary .total, [data-cart-total], .summary-total, .grand-total');
    let cartTotalNumeric = 0;
    if (totalEl) {
      cartTotalNumeric = parseNumericPrice(totalEl.innerText);
    } else {
      cartTotalNumeric = items.reduce((sum, it) => sum + (it.priceNumeric || 0), 0);
    }

    return {
      items,
      totalElement: totalEl,
      cartTotalNumeric
    };
  }

  /**
   * Apply Left-Align Text setting dynamically
   */
  async function applyLeftAlignSetting() {
    const { forceLeftAlign = false } = await chrome.storage.local.get('forceLeftAlign');
    if (forceLeftAlign) {
      document.body.classList.add('hhv-force-left-align');
    } else {
      document.body.classList.remove('hhv-force-left-align');
    }
  }

  // Listen to storage changes for instant live toggle
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.forceLeftAlign) {
      if (changes.forceLeftAlign.newValue) {
        document.body.classList.add('hhv-force-left-align');
      } else {
        document.body.classList.remove('hhv-force-left-align');
      }
    }
  });

  // Apply on startup
  applyLeftAlignSetting();

  return {
    getPageType,
    normalizeMediaFormat,
    parseNumericPrice,
    parseReleaseDetails,
    parseTracklist,
    parseWishlistItems,
    parseCartItems,
    applyLeftAlignSetting
  };
})();
