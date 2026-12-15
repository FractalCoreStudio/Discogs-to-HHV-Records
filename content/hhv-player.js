/**
 * HHV Digger & Discogs Companion - Floating Digger Player
 * Injects audio/video player dock, handles playlist queue, and adds play buttons
 * ONLY for tracks without native HHV audio previews.
 * 
 * Audio source priority: YouTube → Spotify Embed → iTunes Preview → Direct link
 */

window.HHVPlayer = (function() {
  'use strict';

  let playlist = [];
  let currentIndex = -1;
  let isPlaying = false;
  let isMuted = false;
  let volume = 80;
  let currentVideoId = null;
  let currentReleaseInfo = null;
  let currentAudioSource = null; // 'youtube' | 'spotify' | 'itunes' | null

  let playerContainer = null;
  let iframeElement = null;
  let audioElement = null; // For iTunes preview MP3s
  let isInitialized = false;

  let progressInterval = null;
  let isUserSeeking = false;
  let currentDuration = 30; // default for iTunes 30s preview
  let currentPlaylistId = null;

  /**
   * Helper: Format seconds to MM:SS
   */
  function formatTime(seconds) {
    if (isNaN(seconds) || seconds < 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  /**
   * Initialize player and inject UI elements
   */
  function init() {
    if (isInitialized && document.getElementById('hhv-digger-dock')) {
      setupTracklistButtons();
      return;
    }

    try {
      createPlayerDock();
      setupTracklistButtons();
      setupKeyboardShortcuts();
      setupMessageListeners();
      isInitialized = true;
    } catch (err) {
      console.warn('HHV Player init error:', err);
    }
  }

  /**
   * Creates the floating bottom Digger Dock
   */
  function createPlayerDock() {
    if (document.getElementById('hhv-digger-dock')) return;
    if (!document.body) return;

    playerContainer = document.createElement('div');
    playerContainer.id = 'hhv-digger-dock';
    playerContainer.className = 'hhv-digger-dock hhv-digger-hidden';

    playerContainer.innerHTML = `
      <div class="hhv-digger-bar">
        <!-- Left: Vinyl Art & Track Details -->
        <div class="hhv-digger-track-info">
          <div class="hhv-digger-vinyl-wrapper" id="hhv-vinyl-disc">
            <div class="hhv-digger-vinyl"></div>
            <img class="hhv-digger-thumb" id="hhv-digger-thumb" src="" alt="Album Art" />
          </div>
          <div class="hhv-digger-meta">
            <div class="hhv-digger-track-title" id="hhv-current-title">Select a track to dig</div>
            <div class="hhv-digger-track-artist" id="hhv-current-artist">HHV Vinyl Digger</div>
          </div>
          <span class="hhv-digger-pos-badge" id="hhv-current-pos">--</span>
        </div>

        <!-- Center: Playback Controls & Progress Scrubber -->
        <div class="hhv-digger-center-controls">
          <div class="hhv-digger-buttons">
            <button class="hhv-btn-icon" id="hhv-btn-prev" title="Previous track (Shift + ←)">
              <svg viewBox="0 0 24 24"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
            </button>
            <button class="hhv-btn-icon hhv-btn-play" id="hhv-btn-play-pause" title="Play/Pause (Space)">
              <svg viewBox="0 0 24 24" id="hhv-icon-play"><path d="M8 5v14l11-7z"/></svg>
              <svg viewBox="0 0 24 24" id="hhv-icon-pause" style="display:none;"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
            </button>
            <button class="hhv-btn-icon" id="hhv-btn-next" title="Next track (Shift + →)">
              <svg viewBox="0 0 24 24"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
            </button>
            <button class="hhv-btn-icon" id="hhv-btn-playlist-toggle" title="Show Playlist">
              <svg viewBox="0 0 24 24"><path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/></svg>
            </button>
          </div>

          <!-- Playbar / Progress Scrubber -->
          <div class="hhv-digger-progress-wrap">
            <span class="hhv-progress-time" id="hhv-time-current">0:00</span>
            <input type="range" class="hhv-progress-slider" id="hhv-progress-slider" min="0" max="30" step="0.5" value="0" />
            <span class="hhv-progress-time" id="hhv-time-total">0:30</span>
          </div>

          <div class="hhv-digger-status-row">
            <span class="hhv-digger-status-text" id="hhv-digger-status">Ready to dig</span>
            <span class="hhv-digger-source-badge" id="hhv-source-badge" style="display:none;"></span>
          </div>
        </div>

        <!-- Right: Volume, Video Toggle & Minimize -->
        <div class="hhv-digger-right-controls">
          <div class="hhv-digger-volume-wrap">
            <button class="hhv-btn-icon" id="hhv-btn-mute" title="Mute/Unmute">
              <svg viewBox="0 0 24 24" id="hhv-icon-vol"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>
            </button>
            <input type="range" class="hhv-vol-slider" id="hhv-vol-slider" min="0" max="100" value="80" />
          </div>
          <button class="hhv-btn-icon" id="hhv-btn-video-toggle" title="Toggle Video Box">
            <svg viewBox="0 0 24 24"><path d="M21 3H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H3V5h18v14zm-10-7h9v6h-9z"/></svg>
          </button>
          <button class="hhv-btn-icon" id="hhv-btn-close-dock" title="Minimize Dock">
            <svg viewBox="0 0 24 24"><path d="M19 13H5v-2h14v2z"/></svg>
          </button>
        </div>
      </div>

      <!-- Expandable Video & Playlist Tray -->
      <div class="hhv-digger-drawer" id="hhv-digger-drawer" style="display:none;">
        <div class="hhv-drawer-video-pane" id="hhv-video-pane">
          <div id="hhv-yt-iframe-placeholder"></div>
        </div>
        <div class="hhv-drawer-playlist-pane" id="hhv-playlist-pane">
          <div class="hhv-playlist-header">
            <span>Digger Playlist Queue</span>
            <span class="hhv-playlist-count" id="hhv-playlist-count">0 tracks</span>
          </div>
          <div class="hhv-playlist-list" id="hhv-playlist-list"></div>
        </div>
      </div>
    `;

    document.body.appendChild(playerContainer);

    // Create hidden audio element for iTunes previews
    audioElement = document.createElement('audio');
    audioElement.id = 'hhv-itunes-audio';
    audioElement.preload = 'none';
    audioElement.addEventListener('ended', () => playNextTrack());
    audioElement.addEventListener('play', () => setPlayState(true));
    audioElement.addEventListener('pause', () => {
      if (!audioElement.ended) setPlayState(false);
    });
    audioElement.addEventListener('loadedmetadata', () => {
      if (audioElement.duration && !isNaN(audioElement.duration)) {
        currentDuration = audioElement.duration;
        updateProgressDuration(currentDuration);
      }
    });
    audioElement.addEventListener('timeupdate', () => {
      if (!isUserSeeking && audioElement) {
        updateProgressPosition(audioElement.currentTime, audioElement.duration || currentDuration);
      }
    });
    document.body.appendChild(audioElement);

    const addListener = (id, event, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(event, fn);
    };

    addListener('hhv-btn-play-pause', 'click', togglePlayPause);
    addListener('hhv-btn-next', 'click', playNextTrack);
    addListener('hhv-btn-prev', 'click', playPrevTrack);
    addListener('hhv-btn-video-toggle', 'click', toggleVideoDrawer);
    addListener('hhv-btn-playlist-toggle', 'click', togglePlaylistDrawer);
    addListener('hhv-btn-close-dock', 'click', toggleDockVisibility);

    // Progress slider events (seeking)
    const progressSlider = document.getElementById('hhv-progress-slider');
    if (progressSlider) {
      progressSlider.addEventListener('mousedown', () => { isUserSeeking = true; });
      progressSlider.addEventListener('touchstart', () => { isUserSeeking = true; });
      progressSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        const curTimeEl = document.getElementById('hhv-time-current');
        if (curTimeEl) curTimeEl.innerText = formatTime(val);
      });
      progressSlider.addEventListener('change', (e) => {
        const targetTime = parseFloat(e.target.value);
        seekToTime(targetTime);
        isUserSeeking = false;
      });
    }

    const volSlider = document.getElementById('hhv-vol-slider');
    if (volSlider) {
      volSlider.addEventListener('input', (e) => {
        volume = parseInt(e.target.value, 10);
        applyVolume();
      });
    }

    addListener('hhv-btn-mute', 'click', () => {
      isMuted = !isMuted;
      applyMute();
    });
  }

  /**
   * Helper: Check if a track row already has HHV's native audio preview button.
   * 
   * IMPORTANT: This must be conservative. Only return true if there is an actual 
   * audio playback element (data-audio, audio link, audio button). 
   * Do NOT treat decorative SVGs or layout icons as native audio.
   */
  function trackHasNativeAudio(trackEl) {
    if (!trackEl) return false;

    // Check for explicit native audio play triggers with audio-specific attributes
    const audioEl = trackEl.querySelector(
      'button[data-audio], [data-audio-url], [data-track-audio], ' +
      'a[href*=".mp3"], a[href*=".wav"], a[href*=".ogg"], a[href*="audio"], ' +
      'audio, .audio-player, .has-audio, .audio-button, ' +
      'button.play[data-src], button.play[data-url]'
    );
    if (audioEl) return true;

    // Check for HHV-specific audio preview buttons (they usually have a data-* attribute for audio)
    const buttons = trackEl.querySelectorAll('button, a');
    for (const btn of buttons) {
      const attrs = btn.attributes;
      for (let i = 0; i < attrs.length; i++) {
        const name = attrs[i].name.toLowerCase();
        const val = (attrs[i].value || '').toLowerCase();
        if ((name.includes('audio') || name.includes('preview') || name.includes('play')) && val) {
          return true;
        }
        if (val.includes('.mp3') || val.includes('.wav') || val.includes('audio')) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Injects Play buttons for tracks, positioned cleanly on the right.
   * Only shows for tracks without native HHV audio preview.
   */
  function setupTracklistButtons() {
    if (!window.HHVDetector) return;
    const releaseData = window.HHVDetector.parseReleaseDetails();
    if (!releaseData || !releaseData.tracks || releaseData.tracks.length === 0) {
      console.log('HHV Player: No tracks found on this page.');
      return;
    }

    console.log(`HHV Player: Found ${releaseData.tracks.length} tracks:`, releaseData.tracks.map(t => `${t.position} ${t.title}`));
    currentReleaseInfo = releaseData;

    // Injects header action button ("Dig Album")
    const headerTarget = document.querySelector(
      '.product-details h1, .product-title, h1, ' +
      '.tracklist-container h2, .tracks h3, .tracklist-header'
    );
    if (headerTarget && headerTarget.parentNode && !document.getElementById('hhv-dig-album-btn')) {
      const digAlbumBtn = document.createElement('button');
      digAlbumBtn.id = 'hhv-dig-album-btn';
      digAlbumBtn.className = 'hhv-btn-dig-album';
      digAlbumBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/></svg>
        <span>▶ Dig Album (${releaseData.tracks.length} Tracks)</span>
      `;
      digAlbumBtn.addEventListener('click', (e) => {
        e.preventDefault();
        loadReleasePlaylist(releaseData, 0);
      });

      headerTarget.parentNode.insertBefore(digAlbumBtn, headerTarget.nextSibling);
    }

    // Injects button for each individual track
    releaseData.tracks.forEach((track, idx) => {
      if (!track || !track.element) return;
      if (track.element.querySelector('.hhv-track-yt-btn')) return;

      const hasAudio = trackHasNativeAudio(track.element);
      if (hasAudio) {
        // Track already has native HHV audio -> skip
        return;
      }

      // Create play button on the right side
      const btn = document.createElement('button');
      btn.className = 'hhv-track-yt-btn';
      btn.title = `"${track.title}" anhören (YouTube / Spotify / iTunes)`;
      btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`;

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        loadReleasePlaylist(releaseData, idx);
      });

      if (track.element.tagName === 'TR') {
        const priceCell = track.element.querySelector(
          'td.price, td.product-price, td.total-price, td.current-price, td.amount, td[class*="price"]'
        );
        const buttonCell = document.createElement('td');
        buttonCell.className = 'hhv-track-yt-cell';
        buttonCell.appendChild(btn);
        if (priceCell) {
          track.element.insertBefore(buttonCell, priceCell);
        } else {
          track.element.appendChild(buttonCell);
        }
      } else {
        const priceElement = track.element.querySelector(
          '.price, .product-price, .total-price, .current-price, [itemprop="price"]'
        );
        if (priceElement?.parentNode) {
          priceElement.parentNode.insertBefore(btn, priceElement);
        } else {
          // Never override display to flex on elements that might be grid or block containers
          // Wrap button cleanly or append without touching track.element.style.display
          btn.style.marginLeft = '8px';
          btn.style.verticalAlign = 'middle';
          track.element.appendChild(btn);
        }
      }
    });
  }

  /**
   * Load entire album as playlist and start at target index
   */
  function loadReleasePlaylist(releaseData, startIndex = 0) {
    if (!releaseData || !releaseData.tracks) return;
    playlist = releaseData.tracks.map(t => ({
      position: t.position,
      title: t.title,
      artist: releaseData.artist || '',
      album: releaseData.title || '',
      catno: releaseData.catno || '',
      coverUrl: releaseData.coverUrl || '',
      duration: t.duration || ''
    }));

    renderPlaylistItems();
    showDock();
    playTrackAtIndex(startIndex);
  }

  /**
   * Play track by playlist index — tries YouTube first, then Spotify embed, then iTunes preview
   */
  async function playTrackAtIndex(index) {
    if (index < 0 || index >= playlist.length) return;

    // Stop any currently playing source
    stopAllPlayback();

    currentIndex = index;
    const track = playlist[index];

    const titleEl = document.getElementById('hhv-current-title');
    if (titleEl) titleEl.innerText = track.title;

    const artistEl = document.getElementById('hhv-current-artist');
    if (artistEl) artistEl.innerText = `${track.artist} - ${track.album}`;

    const posEl = document.getElementById('hhv-current-pos');
    if (posEl) posEl.innerText = track.position || `${index + 1}`;

    const statusEl = document.getElementById('hhv-digger-status');
    if (statusEl) statusEl.innerText = `Suche nach "${track.title}"...`;
    
    if (track.coverUrl) {
      const thumbEl = document.getElementById('hhv-digger-thumb');
      if (thumbEl) {
        thumbEl.src = track.coverUrl;
        thumbEl.style.display = 'block';
      }
    }

    highlightPlaylistItem(index);
    updateSourceBadge(null);
    resetProgress();

    const searchQuery = `${track.artist} ${track.title}`.trim();
    const albumQuery = `${track.artist} ${track.album} ${track.title}`.trim();
    const albumOnlyQuery = `${track.artist} ${track.album}`.trim();

    // === Priority 1: iTunes Search (Instant 30s preview MP3, no heavy video overhead) ===
    if (statusEl) statusEl.innerText = `Suche bei iTunes...`;
    const itunesResult = await tryITunesSearch(albumQuery, searchQuery);
    if (itunesResult) {
      currentAudioSource = 'itunes';
      if (statusEl) statusEl.innerText = `♪ ${itunesResult.trackName} (iTunes Vorschau)`;
      updateSourceBadge('itunes');
      playITunesPreview(itunesResult.previewUrl);
      return;
    }

    // === Priority 2: YouTube (Check for Album Playlist first, then video) ===
    if (statusEl) statusEl.innerText = `iTunes nicht verfügbar – suche auf YouTube...`;

    // Try YouTube Album Playlist if we haven't found one yet for this release
    if (!currentPlaylistId && albumOnlyQuery) {
      const playlistRes = await tryYouTubePlaylistSearch(albumOnlyQuery);
      if (playlistRes?.playlistId) {
        currentPlaylistId = playlistRes.playlistId;
      }
    }

    const ytResult = await tryYouTubeSearch(albumQuery, searchQuery, track);
    if (ytResult) {
      currentVideoId = ytResult.videoId;
      currentAudioSource = 'youtube';
      if (statusEl) statusEl.innerText = `♪ ${ytResult.title || track.title}`;
      updateSourceBadge('youtube');
      embedYouTubeVideo(ytResult.videoId, currentPlaylistId);
      return;
    }

    // === Priority 3: Spotify oEmbed ===
    if (statusEl) statusEl.innerText = `Suche Spotify Embed...`;
    const spotifyResult = await trySpotifyEmbed(albumQuery);
    if (spotifyResult) {
      currentAudioSource = 'spotify';
      if (statusEl) statusEl.innerText = `♪ ${track.title} (Spotify Embed)`;
      updateSourceBadge('spotify');
      embedSpotifyPlayer(spotifyResult.embedUrl);
      return;
    }

    // === All sources failed ===
    currentAudioSource = null;
    if (statusEl) statusEl.innerText = `⚠ Kein Audio gefunden für "${track.title}" — Weiter mit →`;
    updateSourceBadge(null);
  }

  /**
   * Try YouTube Album Playlist search
   */
  async function tryYouTubePlaylistSearch(albumQuery) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'SEARCH_YOUTUBE_PLAYLIST',
        albumQuery: albumQuery
      });
      if (response && response.success && response.playlistId) {
        return { playlistId: response.playlistId, title: response.title };
      }
    } catch (e) {
      console.warn('YouTube playlist search error:', e);
    }
    return null;
  }

  /**
   * Try YouTube search, returns { videoId, title } or null
   */
  async function tryYouTubeSearch(query, fallbackQuery, track) {
    const queries = [query, fallbackQuery].filter((value, index, all) => value && all.indexOf(value) === index);
    for (const searchQuery of queries) {
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'SEARCH_YOUTUBE_TRACK',
          trackQuery: searchQuery
        });

        if (response && response.success && response.videoId && isLikelyYouTubeMatch(response.title, track)) {
          return { videoId: response.videoId, title: response.title || searchQuery };
        }
      } catch (err) {
        console.warn('YouTube search error:', err);
      }
    }
    return null;
  }

  function normalizeSearchText(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function isLikelyYouTubeMatch(resultTitle, track) {
    const title = normalizeSearchText(resultTitle);
    const trackWords = normalizeSearchText(track?.title).split(' ').filter(word => word.length >= 3);
    const artistWords = normalizeSearchText(track?.artist).split(' ').filter(word => word.length >= 3);
    const albumWords = normalizeSearchText(track?.album).split(' ').filter(word => word.length >= 3);
    if (!title || trackWords.length === 0) return false;

    const hasTrackWord = trackWords.some(word => title.includes(word));
    const hasContextWord = [...artistWords, ...albumWords].some(word => title.includes(word));
    return hasTrackWord && hasContextWord;
  }

  /**
   * Try iTunes Search API (returns 30s preview MP3 URL)
   */
  async function tryITunesSearch(query, fallbackQuery) {
    const queries = [query, fallbackQuery].filter((value, index, all) => value && all.indexOf(value) === index);
    for (const searchQuery of queries) {
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'SEARCH_ITUNES_TRACK',
          trackQuery: searchQuery
        });

        if (response && response.success && response.previewUrl) {
          return {
            previewUrl: response.previewUrl,
            trackName: response.trackName || searchQuery,
            artworkUrl: response.artworkUrl || ''
          };
        }
      } catch (err) {
        console.warn('iTunes search error:', err);
      }
    }
    return null;
  }

  /**
   * Try Spotify Embed (open.spotify.com embed URL via search)
   */
  async function trySpotifyEmbed(query) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'SEARCH_SPOTIFY_EMBED',
        trackQuery: query
      });

      if (response && response.success && response.embedUrl) {
        return { embedUrl: response.embedUrl };
      }
    } catch (err) {
      console.warn('Spotify embed error:', err);
    }
    return null;
  }

  /**
   * Stop all currently playing sources
   */
  function stopAllPlayback() {
    stopProgressTracking();
    resetProgress();

    // Stop iTunes audio
    if (audioElement) {
      audioElement.pause();
      audioElement.src = '';
    }
    // Clear YouTube/Spotify iframe
    const placeholder = document.getElementById('hhv-yt-iframe-placeholder');
    if (placeholder) {
      placeholder.innerHTML = '';
    }
    iframeElement = null;
    currentVideoId = null;
    setPlayState(false);
  }

  /**
   * Play iTunes preview MP3
   */
  function playITunesPreview(previewUrl) {
    if (!audioElement || !previewUrl) return;
    
    // Clear any iframe
    const placeholder = document.getElementById('hhv-yt-iframe-placeholder');
    if (placeholder) placeholder.innerHTML = '';
    iframeElement = null;

    currentDuration = 30;
    updateProgressDuration(30);

    audioElement.src = previewUrl;
    audioElement.volume = volume / 100;
    audioElement.muted = isMuted;
    audioElement.play().catch(err => {
      console.warn('iTunes preview playback failed:', err);
      const statusEl = document.getElementById('hhv-digger-status');
      if (statusEl) statusEl.innerText = `iTunes Vorschau konnte nicht geladen werden.`;
    });
    setPlayState(true);
    startVinylSpin();
  }

  /**
   * Embed Spotify player iframe
   */
  function embedSpotifyPlayer(embedUrl) {
    const placeholder = document.getElementById('hhv-yt-iframe-placeholder');
    if (!placeholder || !embedUrl) return;

    // Stop audio element
    if (audioElement) {
      audioElement.pause();
      audioElement.src = '';
    }

    const url = new URL(embedUrl);
    if (url.origin !== 'https://open.spotify.com' || !url.pathname.startsWith('/embed/track/')) return;
    iframeElement = document.createElement('iframe');
    iframeElement.id = 'hhv-yt-iframe';
    iframeElement.src = url.href;
    iframeElement.width = '100%';
    iframeElement.height = '80';
    iframeElement.style.cssText = 'border: 0; border-radius: 6px';
    iframeElement.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    iframeElement.loading = 'lazy';
    placeholder.replaceChildren(iframeElement);
    setPlayState(true);
    startVinylSpin();
  }

  /**
   * Embed YouTube IFrame Player with postMessage bridge
   */
  function embedYouTubeVideo(videoId, playlistId = null) {
    const placeholder = document.getElementById('hhv-yt-iframe-placeholder');
    if (!placeholder) return;

    // Stop audio element
    if (audioElement) {
      audioElement.pause();
      audioElement.src = '';
    }

    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return;
    const origin = window.location.origin;
    let iframeSrc = `https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&autoplay=1&origin=${encodeURIComponent(origin)}`;
    if (playlistId) {
      iframeSrc += `&list=${encodeURIComponent(playlistId)}`;
    }

    iframeElement = document.createElement('iframe');
    iframeElement.id = 'hhv-yt-iframe';
    iframeElement.src = iframeSrc;
    iframeElement.width = '100%';
    iframeElement.height = '180';
    iframeElement.style.border = '0';
    iframeElement.allow = 'autoplay; encrypted-media; picture-in-picture';
    iframeElement.allowFullscreen = true;
    placeholder.replaceChildren(iframeElement);
    setPlayState(true);
    startVinylSpin();
    startYouTubeProgressPolling();
  }

  /**
   * Progress Bar & Scrubber Helpers
   */
  function updateProgressPosition(currentTime, totalDuration) {
    if (isUserSeeking) return;
    const curTimeEl = document.getElementById('hhv-time-current');
    const slider = document.getElementById('hhv-progress-slider');
    if (curTimeEl) curTimeEl.innerText = formatTime(currentTime);
    if (slider) slider.value = currentTime;
  }

  function updateProgressDuration(totalDuration) {
    const totalTimeEl = document.getElementById('hhv-time-total');
    const slider = document.getElementById('hhv-progress-slider');
    currentDuration = totalDuration || 30;
    if (totalTimeEl) totalTimeEl.innerText = formatTime(currentDuration);
    if (slider) slider.max = currentDuration;
  }

  function resetProgress() {
    const curTimeEl = document.getElementById('hhv-time-current');
    const totalTimeEl = document.getElementById('hhv-time-total');
    const slider = document.getElementById('hhv-progress-slider');
    if (curTimeEl) curTimeEl.innerText = '0:00';
    if (totalTimeEl) totalTimeEl.innerText = '0:30';
    if (slider) {
      slider.value = 0;
      slider.max = 30;
    }
  }

  function seekToTime(targetSeconds) {
    if (currentAudioSource === 'itunes' && audioElement) {
      audioElement.currentTime = targetSeconds;
    } else if (currentAudioSource === 'youtube') {
      sendIFrameCommand('seekTo', [targetSeconds, true]);
    }
  }

  function startYouTubeProgressPolling() {
    stopProgressTracking();
    progressInterval = setInterval(() => {
      if (currentAudioSource === 'youtube' && iframeElement && isPlaying && !isUserSeeking) {
        // Request currentTime from YouTube Player
        sendIFrameCommand('getCurrentTime');
        sendIFrameCommand('getDuration');
      }
    }, 1000);
  }

  function stopProgressTracking() {
    if (progressInterval) {
      clearInterval(progressInterval);
      progressInterval = null;
    }
  }

  /**
   * Update source badge in the dock
   */
  function updateSourceBadge(source) {
    const badge = document.getElementById('hhv-source-badge');
    if (!badge) return;

    if (!source) {
      badge.style.display = 'none';
      return;
    }

    const labels = {
      youtube: '▶ YouTube',
      spotify: '● Spotify',
      itunes: '♫ iTunes Preview'
    };

    badge.style.display = 'inline-block';
    badge.innerText = labels[source] || source;
    badge.className = `hhv-digger-source-badge hhv-source-${source}`;
  }

  /**
   * Listen to YouTube IFrame postMessage events (Auto-Next on track finish)
   */
  function setupMessageListeners() {
    window.addEventListener('message', (event) => {
      if (!event.data || !iframeElement?.contentWindow ||
          event.source !== iframeElement.contentWindow ||
          event.origin !== 'https://www.youtube-nocookie.com') return;
      try {
        let data = event.data;
        if (typeof data === 'string') {
          data = JSON.parse(data);
        }
        if (data && data.event === 'onStateChange') {
          if (data.info === 0) {
            playNextTrack();
          } else if (data.info === 1) {
            setPlayState(true);
          } else if (data.info === 2) {
            setPlayState(false);
          }
        }
        // Handle YouTube infoDelivery for currentTime & duration
        if (data && data.event === 'infoDelivery' && data.info) {
          if (typeof data.info.currentTime === 'number' && !isUserSeeking) {
            updateProgressPosition(data.info.currentTime, currentDuration);
          }
          if (typeof data.info.duration === 'number' && data.info.duration > 0) {
            currentDuration = data.info.duration;
            updateProgressDuration(currentDuration);
          }
        }
      } catch (e) {}
    });
  }

  function togglePlayPause() {
    if (currentAudioSource === 'itunes' && audioElement) {
      if (audioElement.paused) {
        audioElement.play().catch(() => {});
      } else {
        audioElement.pause();
      }
      return;
    }

    if (!iframeElement) return;
    if (currentAudioSource === 'youtube') {
      if (isPlaying) {
        sendIFrameCommand('pauseVideo');
        setPlayState(false);
      } else {
        sendIFrameCommand('playVideo');
        setPlayState(true);
      }
    }
    // Spotify embeds handle their own play/pause via the iframe UI
  }

  function playNextTrack() {
    if (currentIndex < playlist.length - 1) {
      playTrackAtIndex(currentIndex + 1);
    } else {
      const statusEl = document.getElementById('hhv-digger-status');
      if (statusEl) statusEl.innerText = 'Playlist beendet.';
      setPlayState(false);
    }
  }

  function playPrevTrack() {
    if (currentIndex > 0) {
      playTrackAtIndex(currentIndex - 1);
    }
  }

  function sendIFrameCommand(func, args = []) {
    if (!iframeElement || !iframeElement.contentWindow) return;
    try {
      iframeElement.contentWindow.postMessage(JSON.stringify({
        event: 'command',
        func: func,
        args: args
      }), 'https://www.youtube-nocookie.com');
    } catch (e) {}
  }

  function applyVolume() {
    if (currentAudioSource === 'itunes' && audioElement) {
      audioElement.volume = volume / 100;
    } else if (currentAudioSource === 'youtube') {
      sendIFrameCommand('setVolume', [volume]);
    }
  }

  function applyMute() {
    if (currentAudioSource === 'itunes' && audioElement) {
      audioElement.muted = isMuted;
    } else if (currentAudioSource === 'youtube') {
      sendIFrameCommand(isMuted ? 'mute' : 'unMute');
    }
    const volIcon = document.getElementById('hhv-icon-vol');
    if (volIcon) {
      volIcon.innerHTML = isMuted ? 
        '<path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>' :
        '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>';
    }
  }

  function setPlayState(playing) {
    isPlaying = playing;
    const playIcon = document.getElementById('hhv-icon-play');
    const pauseIcon = document.getElementById('hhv-icon-pause');
    if (playIcon && pauseIcon) {
      playIcon.style.display = playing ? 'none' : 'block';
      pauseIcon.style.display = playing ? 'block' : 'none';
    }
    if (playing) {
      startVinylSpin();
    } else {
      stopVinylSpin();
    }
  }

  function startVinylSpin() {
    const disc = document.getElementById('hhv-vinyl-disc');
    if (disc) disc.classList.add('spinning');
  }

  function stopVinylSpin() {
    const disc = document.getElementById('hhv-vinyl-disc');
    if (disc) disc.classList.remove('spinning');
  }

  function renderPlaylistItems() {
    const listEl = document.getElementById('hhv-playlist-list');
    const countEl = document.getElementById('hhv-playlist-count');
    if (!listEl) return;

    if (countEl) countEl.innerText = `${playlist.length} tracks`;
    listEl.innerHTML = '';

    playlist.forEach((track, idx) => {
      const item = document.createElement('div');
      item.className = 'hhv-playlist-item';
      item.id = `hhv-pl-item-${idx}`;
      for (const [field, text] of [
        ['pos', track.position || (idx + 1)],
        ['title', track.title],
        ['dur', track.duration || '']
      ]) {
        const span = document.createElement('span');
        span.className = 'hhv-pl-' + field;
        span.textContent = text;
        item.appendChild(span);
      }
      item.addEventListener('click', () => {
        playTrackAtIndex(idx);
      });
      listEl.appendChild(item);
    });
  }

  function highlightPlaylistItem(index) {
    document.querySelectorAll('.hhv-playlist-item').forEach((el, idx) => {
      if (idx === index) {
        el.classList.add('active');
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        el.classList.remove('active');
      }
    });
  }

  function showDock() {
    if (playerContainer) {
      playerContainer.classList.remove('hhv-digger-hidden');
    }
  }

  function toggleDockVisibility() {
    if (playerContainer) {
      playerContainer.classList.toggle('hhv-digger-hidden');
    }
  }

  function toggleVideoDrawer() {
    const drawer = document.getElementById('hhv-digger-drawer');
    const videoPane = document.getElementById('hhv-video-pane');
    const playlistPane = document.getElementById('hhv-playlist-pane');
    if (!drawer || !videoPane || !playlistPane) return;

    if (drawer.style.display === 'none') {
      drawer.style.display = 'flex';
      videoPane.style.display = 'block';
      playlistPane.style.display = 'none';
    } else if (videoPane.style.display === 'block') {
      drawer.style.display = 'none';
    } else {
      videoPane.style.display = 'block';
      playlistPane.style.display = 'none';
    }
  }

  function togglePlaylistDrawer() {
    const drawer = document.getElementById('hhv-digger-drawer');
    const videoPane = document.getElementById('hhv-video-pane');
    const playlistPane = document.getElementById('hhv-playlist-pane');
    if (!drawer || !videoPane || !playlistPane) return;

    if (drawer.style.display === 'none') {
      drawer.style.display = 'flex';
      playlistPane.style.display = 'block';
      videoPane.style.display = 'none';
    } else if (playlistPane.style.display === 'block') {
      drawer.style.display = 'none';
    } else {
      playlistPane.style.display = 'block';
      videoPane.style.display = 'none';
    }
  }

  function setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

      if (e.code === 'Space' && playerContainer && !playerContainer.classList.contains('hhv-digger-hidden')) {
        e.preventDefault();
        togglePlayPause();
      } else if (e.shiftKey && e.code === 'ArrowRight') {
        e.preventDefault();
        playNextTrack();
      } else if (e.shiftKey && e.code === 'ArrowLeft') {
        e.preventDefault();
        playPrevTrack();
      }
    });
  }

  return {
    init,
    loadReleasePlaylist,
    playTrackAtIndex
  };
})();

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => window.HHVPlayer.init());
} else {
  window.HHVPlayer.init();
}
