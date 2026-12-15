/**
 * HHV Digger & Discogs Companion - Background Service Worker
 * Manifest V3 background processor with robust error handling, caching, and rate limiting.
 */

const DISCOGS_BASE_URL = 'https://api.discogs.com';
const USER_AGENT = 'HHVDiggerCompanion/1.3.0';

// Only extension pages and this worker should be able to read the Discogs token.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.forceLeftAlign) return;
  const tabs = await chrome.tabs.query({ url: ['https://hhv.de/*', 'https://www.hhv.de/*'] });
  for (const tab of tabs) {
    if (tab.id == null) continue;
    chrome.tabs.sendMessage(tab.id, {
      action: 'SET_LEFT_ALIGN',
      enabled: changes.forceLeftAlign.newValue === true
    }).catch(() => {}); // The tab may have navigated or closed.
  }
});

// Rate limiting state for Discogs (max 60 req/min for authenticated calls)
let requestQueue = [];
let isProcessingQueue = false;
let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL_MS = 1100; // ~54 requests/min max

/**
 * Message Dispatcher
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (!message || !message.action) {
        sendResponse({ success: false, error: 'No action specified' });
        return;
      }

      if (sender.id !== chrome.runtime.id ||
          (message.action === 'VERIFY_TOKEN' && sender.url !== chrome.runtime.getURL('popup/popup.html'))) {
        sendResponse({ success: false, error: 'Unauthorized sender' });
        return;
      }

      switch (message.action) {
        case 'GET_DISPLAY_SETTINGS': {
          const { forceLeftAlign, showInlinePrices } = await chrome.storage.local.get([
            'forceLeftAlign', 'showInlinePrices'
          ]);
          sendResponse({ forceLeftAlign: forceLeftAlign === true, showInlinePrices: showInlinePrices !== false });
          break;
        }

        case 'CHECK_AUTH': {
          const { username, connected } = await getDiscogsAuth();
          sendResponse({ success: true, auth: { username, connected } });
          break;
        }

        case 'VERIFY_TOKEN': {
          const result = await verifyDiscogsToken(message.token);
          sendResponse(result);
          break;
        }

        case 'SEARCH_DISCOGS_RELEASE': {
          const result = await searchDiscogsRelease(message.query);
          sendResponse(result);
          break;
        }

        case 'GET_DISCOGS_RELEASE_DETAILS': {
          const result = await getDiscogsReleaseDetails(message.releaseId);
          sendResponse(result);
          break;
        }

        case 'GET_DISCOGS_MASTER_VERSIONS': {
          const result = await getDiscogsMasterVersions(message.masterId);
          sendResponse(result);
          break;
        }

        case 'GET_USER_WANTLIST': {
          const result = await getUserWantlist(message.forceRefresh);
          sendResponse(result);
          break;
        }

        case 'ADD_TO_WANTLIST': {
          const result = await addToWantlist(message.releaseId, message.notes);
          sendResponse(result);
          break;
        }

        case 'REMOVE_FROM_WANTLIST': {
          const result = await removeFromWantlist(message.releaseId);
          sendResponse(result);
          break;
        }

        case 'SEARCH_YOUTUBE_TRACK': {
          const result = await searchYouTubeTrack(message.trackQuery);
          sendResponse(result);
          break;
        }

        case 'SEARCH_YOUTUBE_PLAYLIST': {
          const result = await searchYouTubePlaylist(message.albumQuery);
          sendResponse(result);
          break;
        }

        case 'SEARCH_ITUNES_TRACK': {
          const result = await searchITunesTrack(message.trackQuery);
          sendResponse(result);
          break;
        }

        case 'SEARCH_SPOTIFY_EMBED': {
          const result = await searchSpotifyEmbed(message.trackQuery);
          sendResponse(result);
          break;
        }

        default:
          sendResponse({ success: false, error: `Unknown action: ${message.action}` });
      }
    } catch (err) {
      console.error('Service worker error:', err);
      sendResponse({ success: false, error: err?.message || 'Internal error' });
    }
  })();
  return true; // Keep message channel open for async response
});

/**
 * Retrieve saved Discogs auth settings
 */
async function getDiscogsAuth() {
  try {
    const { discogsToken = '', discogsUsername = '', discogsConnected = false } = 
      await chrome.storage.local.get(['discogsToken', 'discogsUsername', 'discogsConnected']);
    return { token: discogsToken, username: discogsUsername, connected: Boolean(discogsConnected && discogsToken) };
  } catch (e) {
    return { token: '', username: '', connected: false };
  }
}

/**
 * Verify Personal Access Token against Discogs Identity API
 */
async function verifyDiscogsToken(token) {
  if (!token || typeof token !== 'string' || !token.trim()) {
    return { success: false, error: 'Token is empty' };
  }

  const cleanToken = token.trim();
  try {
    const res = await fetch(`${DISCOGS_BASE_URL}/oauth/identity`, {
      redirect: 'error',
      headers: {
        'Accept': 'application/json',
        'Authorization': `Discogs token=${cleanToken}`
      }
    });

    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch (e) {}

    if (!res.ok) {
      if (res.status === 401) {
        return { success: false, error: 'Ungültiger Discogs Token (401 Unauthorized)' };
      }
      return { success: false, error: data.message || `Discogs API Status ${res.status}` };
    }

    if (!data.username) {
      return { success: false, error: 'Konnte Benutzername nicht verifizieren.' };
    }

    await chrome.storage.local.set({
      discogsToken: cleanToken,
      discogsUsername: data.username,
      discogsConnected: true,
      discogsUserId: data.id || ''
    });

    return { success: true, username: data.username, userId: data.id };
  } catch (err) {
    return { success: false, error: err?.message || 'Netzwerkfehler bei der Token-Verifizierung' };
  }
}

/**
 * Throttled Discogs Request Handler
 */
async function executeDiscogsRequest(endpoint, options = {}, requiresAuth = false) {
  const auth = await getDiscogsAuth();
  
  if (requiresAuth && !auth.token) {
    return { success: false, error: 'Discogs nicht verbunden. Bitte Token im Extension-Popup eingeben.' };
  }

  return new Promise((resolve, reject) => {
    requestQueue.push({
      endpoint,
      options,
      token: auth.token,
      resolve,
      reject
    });
    processQueue();
  });
}

async function processQueue() {
  if (isProcessingQueue || requestQueue.length === 0) return;
  isProcessingQueue = true;

  while (requestQueue.length > 0) {
    const now = Date.now();
    const elapsed = now - lastRequestTime;
    if (elapsed < MIN_REQUEST_INTERVAL_MS) {
      await new Promise(r => setTimeout(r, MIN_REQUEST_INTERVAL_MS - elapsed));
    }

    const item = requestQueue.shift();
    if (!item) continue;

    const { endpoint, options, token, resolve } = item;
    lastRequestTime = Date.now();

    try {
      const headers = {
        'Accept': 'application/json',
        ...(options.headers || {})
      };

      if (token) {
        headers['Authorization'] = `Discogs token=${token}`;
      }

      const url = new URL(endpoint, DISCOGS_BASE_URL);
      if (url.origin !== DISCOGS_BASE_URL) throw new Error('Invalid Discogs API origin');
      const res = await fetch(url, {
        ...options,
        redirect: 'error',
        headers
      });

      const responseText = await res.text();
      let json = {};
      if (responseText && res.status !== 204) {
        try {
          json = JSON.parse(responseText);
        } catch (parseErr) {
          json = { raw: responseText };
        }
      }

      if (!res.ok) {
        resolve({ 
          success: false, 
          status: res.status, 
          error: json?.message || `Discogs error (${res.status})` 
        });
      } else {
        resolve({ success: true, data: json });
      }
    } catch (err) {
      resolve({ success: false, error: err?.message || 'Network error' });
    }
  }

  isProcessingQueue = false;
}

/**
 * Search Discogs for a release (respecting format if provided)
 */
async function searchDiscogsRelease(queryObj) {
  if (!queryObj) return { success: false, error: 'No query provided' };

  const { artist = '', title = '', catno = '', barcode = '', format = '' } = queryObj;
  const auth = await getDiscogsAuth();

  // If no token is set, return early with clear message to prevent flood of 401s
  if (!auth.token) {
    return { success: false, unauthenticated: true, error: 'Discogs Token nicht verbunden' };
  }

  const cacheKey = `discogs_search_${encodeURIComponent(`${artist}_${title}_${catno}_${barcode}_${format}`)}`;
  try {
    const cached = await chrome.storage.local.get(cacheKey);
    if (cached[cacheKey] && (Date.now() - cached[cacheKey].timestamp < 86400000)) { // 24h cache
      return { success: true, data: cached[cacheKey].data, fromCache: true };
    }
  } catch (e) {}

  const params = new URLSearchParams();
  params.set('type', 'release');

  if (catno) params.set('catno', catno.trim());
  if (barcode) params.set('barcode', barcode.trim());
  if (artist) params.set('artist', artist.trim());
  if (title) params.set('release_title', title.trim());
  if (format && format !== 'All') params.set('format', format.trim());
  params.set('per_page', '10');

  let res = await executeDiscogsRequest(`/database/search?${params.toString()}`, {}, true);
  
  // If no exact match with format, try without format restriction
  if ((!res.success || !res.data?.results || res.data.results.length === 0) && format) {
    const looseParams = new URLSearchParams();
    looseParams.set('type', 'release');
    if (catno) looseParams.set('catno', catno.trim());
    if (artist) looseParams.set('artist', artist.trim());
    if (title) looseParams.set('release_title', title.trim());
    looseParams.set('per_page', '10');
    res = await executeDiscogsRequest(`/database/search?${looseParams.toString()}`, {}, true);
  }

  // Fallback to free-text search
  if (!res.success || !res.data?.results || res.data.results.length === 0) {
    if (artist || title) {
      const fallbackParams = new URLSearchParams();
      fallbackParams.set('type', 'release');
      fallbackParams.set('q', `${artist} ${title} ${catno}`.trim());
      fallbackParams.set('per_page', '10');
      const fallbackRes = await executeDiscogsRequest(`/database/search?${fallbackParams.toString()}`, {}, true);
      if (fallbackRes.success && fallbackRes.data?.results?.length > 0) {
        try {
          await chrome.storage.local.set({
            [cacheKey]: { data: fallbackRes.data.results, timestamp: Date.now() }
          });
        } catch (e) {}
        return { success: true, data: fallbackRes.data.results };
      }
    }
  }

  if (res.success && res.data?.results) {
    try {
      await chrome.storage.local.set({
        [cacheKey]: { data: res.data.results, timestamp: Date.now() }
      });
    } catch (e) {}
    return { success: true, data: res.data.results };
  }

  return res;
}

/**
 * Get detailed release stats (community rating, lowest price, tracklist, master_id)
 */
async function getDiscogsReleaseDetails(releaseId) {
  if (!/^[1-9][0-9]{0,14}$/.test(String(releaseId))) {
    return { success: false, error: 'Invalid Discogs ID' };
  }

  const cacheKey = `discogs_release_${releaseId}`;
  try {
    const cached = await chrome.storage.local.get(cacheKey);
    if (cached[cacheKey] && (Date.now() - cached[cacheKey].timestamp < 43200000)) { // 12h cache
      return { success: true, data: cached[cacheKey].data, fromCache: true };
    }
  } catch (e) {}

  const res = await executeDiscogsRequest(`/releases/${releaseId}`);
  if (res.success && res.data) {
    try {
      await chrome.storage.local.set({
        [cacheKey]: { data: res.data, timestamp: Date.now() }
      });
    } catch (e) {}
  }
  return res;
}

/**
 * Fetch all pressings/versions for a Master Release
 */
async function getDiscogsMasterVersions(masterId) {
  if (!/^[1-9][0-9]{0,14}$/.test(String(masterId))) {
    return { success: false, error: 'Invalid Discogs ID' };
  }

  const cacheKey = `discogs_master_versions_${masterId}`;
  try {
    const cached = await chrome.storage.local.get(cacheKey);
    if (cached[cacheKey] && (Date.now() - cached[cacheKey].timestamp < 43200000)) { // 12h cache
      return { success: true, data: cached[cacheKey].data, fromCache: true };
    }
  } catch (e) {}

  const res = await executeDiscogsRequest(`/masters/${masterId}/versions?page=1&per_page=30`);
  if (res.success && res.data) {
    try {
      await chrome.storage.local.set({
        [cacheKey]: { data: res.data, timestamp: Date.now() }
      });
    } catch (e) {}
  }
  return res;
}

/**
 * Fetch the logged-in user's Wantlist
 */
async function getUserWantlist(forceRefresh = false) {
  const auth = await getDiscogsAuth();
  if (!auth.token || !auth.username) {
    return { success: false, error: 'Discogs nicht verbunden. Bitte Token im Extension-Popup eingeben.' };
  }

  const cacheKey = `discogs_wantlist_${auth.username}`;
  if (!forceRefresh) {
    try {
      const cached = await chrome.storage.local.get(cacheKey);
      if (cached[cacheKey] && (Date.now() - cached[cacheKey].timestamp < 3600000)) { // 1h cache
        return { success: true, data: cached[cacheKey].data, fromCache: true };
      }
    } catch (e) {}
  }

  let page = 1;
  let allWants = [];
  let totalPages = 1;

  do {
    const res = await executeDiscogsRequest(`/users/${encodeURIComponent(auth.username)}/wants?page=${page}&per_page=100`, {}, true);
    if (!res.success) {
      return res;
    }
    const wants = res.data?.wants || [];
    allWants = allWants.concat(wants);
    totalPages = res.data?.pagination?.pages || 1;
    page++;
  } while (page <= totalPages && page <= 5);

  const releaseIds = allWants.map(w => w.id);
  const wantlistData = {
    wants: allWants,
    releaseIds: releaseIds,
    count: allWants.length
  };

  try {
    await chrome.storage.local.set({
      [cacheKey]: { data: wantlistData, timestamp: Date.now() }
    });
  } catch (e) {}

  return { success: true, data: wantlistData };
}

/**
 * Add a release to user's Wantlist
 */
async function addToWantlist(releaseId, notes = '') {
  if (!/^[1-9][0-9]{0,14}$/.test(String(releaseId))) {
    return { success: false, error: 'Invalid Discogs ID' };
  }
  const auth = await getDiscogsAuth();
  if (!auth.token || !auth.username) {
    return { success: false, error: 'Discogs nicht verbunden' };
  }

  const res = await executeDiscogsRequest(`/users/${encodeURIComponent(auth.username)}/wants/${releaseId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes: notes || 'Added via HHV Companion' })
  }, true);

  if (res.success) {
    try {
      await chrome.storage.local.remove(`discogs_wantlist_${auth.username}`);
    } catch (e) {}
  }

  return res;
}

/**
 * Remove a release from user's Wantlist
 */
async function removeFromWantlist(releaseId) {
  if (!/^[1-9][0-9]{0,14}$/.test(String(releaseId))) {
    return { success: false, error: 'Invalid Discogs ID' };
  }
  const auth = await getDiscogsAuth();
  if (!auth.token || !auth.username) {
    return { success: false, error: 'Discogs nicht verbunden' };
  }

  const res = await executeDiscogsRequest(`/users/${encodeURIComponent(auth.username)}/wants/${releaseId}`, {
    method: 'DELETE'
  }, true);

  if (res.success) {
    try {
      await chrome.storage.local.remove(`discogs_wantlist_${auth.username}`);
    } catch (e) {}
  }

  return res;
}

/**
 * Search YouTube for track / audio preview
 */
async function searchYouTubeTrack(query) {
  if (!query || !query.trim()) return { success: false, error: 'Empty query' };

  const cleanQuery = query.trim();
  const cacheKey = `yt_track_${encodeURIComponent(cleanQuery)}`;
  try {
    const cached = await chrome.storage.local.get(cacheKey);
    if (cached[cacheKey] && (Date.now() - cached[cacheKey].timestamp < 604800000)) { // 7 days cache
      return { success: true, videoId: cached[cacheKey].videoId, title: cached[cacheKey].title, fromCache: true };
    }
  } catch (e) {}

  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}`;
    const res = await fetch(searchUrl, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    if (!res.ok) {
      return { success: false, error: `YouTube search error: ${res.status}` };
    }

    const html = await res.text();
    const videoIdMatch = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    const titleMatch = html.match(/"title":\{"runs":\[\{"text":"([^"]+)"/);

    if (videoIdMatch && videoIdMatch[1]) {
      const videoId = videoIdMatch[1];
      const title = titleMatch ? titleMatch[1] : cleanQuery;

      try {
        await chrome.storage.local.set({
          [cacheKey]: { videoId, title, timestamp: Date.now() }
        });
      } catch (e) {}

      return { success: true, videoId, title };
    }

    const watchMatch = html.match(/\/watch\?v=([a-zA-Z0-9_-]{11})/);
    if (watchMatch && watchMatch[1]) {
      const videoId = watchMatch[1];
      try {
        await chrome.storage.local.set({
          [cacheKey]: { videoId, title: cleanQuery, timestamp: Date.now() }
        });
      } catch (e) {}
      return { success: true, videoId, title: cleanQuery };
    }

    return { success: false, error: 'Kein YouTube Video gefunden' };
  } catch (err) {
    return { success: false, error: err?.message || 'YouTube search failed' };
  }
}

/**
 * Search YouTube for Album Playlists (prioritizes official / full album playlists)
 * Filter 'EgIQAw%253D%253D' in YouTube search corresponds to Playlist filter.
 */
async function searchYouTubePlaylist(albumQuery) {
  if (!albumQuery || !albumQuery.trim()) return { success: false, error: 'Empty query' };

  const cleanQuery = albumQuery.trim();
  const cacheKey = `yt_playlist_${encodeURIComponent(cleanQuery)}`;
  try {
    const cached = await chrome.storage.local.get(cacheKey);
    if (cached[cacheKey] && (Date.now() - cached[cacheKey].timestamp < 604800000)) { // 7 days cache
      return { success: true, playlistId: cached[cacheKey].playlistId, title: cached[cacheKey].title, fromCache: true };
    }
  } catch (e) {}

  try {
    // Search with Playlist filter: &sp=EgIQAw%253D%253D
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery + ' full album')}&sp=EgIQAw%253D%253D`;
    const res = await fetch(searchUrl, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    if (!res.ok) {
      return { success: false, error: `YouTube playlist search error: ${res.status}` };
    }

    const html = await res.text();
    // Look for playlistId in HTML
    const playlistMatch = html.match(/"playlistId":"(PL[a-zA-Z0-9_-]+|OLAK5uy_[a-zA-Z0-9_-]+)"/);
    const titleMatch = html.match(/"title":\{"simpleText":"([^"]+)"/);

    if (playlistMatch && playlistMatch[1]) {
      const playlistId = playlistMatch[1];
      const title = titleMatch ? titleMatch[1] : cleanQuery;

      try {
        await chrome.storage.local.set({
          [cacheKey]: { playlistId, title, timestamp: Date.now() }
        });
      } catch (e) {}

      return { success: true, playlistId, title };
    }

    return { success: false, error: 'Keine YouTube Playlist gefunden' };
  } catch (err) {
    return { success: false, error: err?.message || 'YouTube playlist search failed' };
  }
}

/**
 * Search iTunes Search API for a 30s preview MP3
 * Apple's iTunes Search API is free, no auth required, CORS-friendly from service workers.
 * Returns: { success, previewUrl, trackName, artworkUrl }
 */
async function searchITunesTrack(query) {
  if (!query || !query.trim()) return { success: false, error: 'Empty query' };

  const cleanQuery = query.trim();
  const cacheKey = `itunes_track_${encodeURIComponent(cleanQuery)}`;

  try {
    const cached = await chrome.storage.local.get(cacheKey);
    if (cached[cacheKey] && (Date.now() - cached[cacheKey].timestamp < 604800000)) { // 7 day cache
      return { success: true, ...cached[cacheKey].data, fromCache: true };
    }
  } catch (e) {}

  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanQuery)}&media=music&entity=song&limit=5`;
    const res = await fetch(url, {
      headers: { 'Accept': 'application/json' }
    });

    if (!res.ok) {
      return { success: false, error: `iTunes API error: ${res.status}` };
    }

    const data = await res.json();
    if (data.resultCount > 0) {
      // Find the best match — prefer tracks with preview URLs
      const bestMatch = data.results.find(r => r.previewUrl) || data.results[0];
      
      if (bestMatch && bestMatch.previewUrl) {
        const result = {
          previewUrl: bestMatch.previewUrl,
          trackName: bestMatch.trackName || cleanQuery,
          artistName: bestMatch.artistName || '',
          artworkUrl: bestMatch.artworkUrl100 || bestMatch.artworkUrl60 || '',
          collectionName: bestMatch.collectionName || ''
        };

        try {
          await chrome.storage.local.set({
            [cacheKey]: { data: result, timestamp: Date.now() }
          });
        } catch (e) {}

        return { success: true, ...result };
      }
    }

    return { success: false, error: 'Kein iTunes Treffer mit Vorschau gefunden' };
  } catch (err) {
    return { success: false, error: err?.message || 'iTunes search failed' };
  }
}

/**
 * Search Spotify via oEmbed for an embeddable track player.
 * This uses Spotify's open search page to find a track URL, then generates an embed URL.
 * No Spotify API key needed — uses open.spotify.com/oembed endpoint.
 */
async function searchSpotifyEmbed(query) {
  if (!query || !query.trim()) return { success: false, error: 'Empty query' };

  const cleanQuery = query.trim();
  const cacheKey = `spotify_embed_${encodeURIComponent(cleanQuery)}`;

  try {
    const cached = await chrome.storage.local.get(cacheKey);
    if (cached[cacheKey] && (Date.now() - cached[cacheKey].timestamp < 604800000)) { // 7 day cache
      return { success: true, ...cached[cacheKey].data, fromCache: true };
    }
  } catch (e) {}

  try {
    // Strategy: Use Spotify's open search page to scrape a track URL
    const searchUrl = `https://open.spotify.com/search/${encodeURIComponent(cleanQuery)}`;
    const res = await fetch(searchUrl, {
      headers: {
        'Accept': 'text/html',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    if (!res.ok) {
      return { success: false, error: `Spotify search error: ${res.status}` };
    }

    const html = await res.text();
    
    // Find a track URL pattern: /track/XXXXX
    const trackMatch = html.match(/\/track\/([a-zA-Z0-9]{22})/);
    
    if (trackMatch && trackMatch[1]) {
      const trackId = trackMatch[1];
      const embedUrl = `https://open.spotify.com/embed/track/${trackId}?utm_source=generator&theme=0`;
      
      const result = { embedUrl, trackId };

      try {
        await chrome.storage.local.set({
          [cacheKey]: { data: result, timestamp: Date.now() }
        });
      } catch (e) {}

      return { success: true, ...result };
    }

    return { success: false, error: 'Kein Spotify Track gefunden' };
  } catch (err) {
    return { success: false, error: err?.message || 'Spotify search failed' };
  }
}
