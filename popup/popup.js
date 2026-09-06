/**
 * HHV Digger & Discogs Companion - Popup Controller
 * Highly resilient popup handler with error boundaries.
 */

document.addEventListener('DOMContentLoaded', () => {
  const tokenInput = document.getElementById('discogs-token-input');
  const btnSaveToken = document.getElementById('btn-save-token');
  const btnDisconnect = document.getElementById('btn-disconnect-token');
  const statusPill = document.getElementById('auth-status-pill');
  const statusMsg = document.getElementById('auth-status-msg');
  const disconnectedView = document.getElementById('auth-disconnected-view');
  const connectedView = document.getElementById('auth-connected-view');
  const usernameDisplay = document.getElementById('discogs-username');

  const settingAutoNext = document.getElementById('setting-auto-next');
  const settingInlinePrices = document.getElementById('setting-inline-prices');
  const settingForceLeftAlign = document.getElementById('setting-force-left-align');

  // Load stored state safely
  (async () => {
    try {
      const data = await chrome.storage.local.get([
        'discogsToken', 
        'discogsUsername', 
        'discogsConnected',
        'autoNextTrack',
        'showInlinePrices',
        'forceLeftAlign'
      ]);

      if (settingAutoNext) settingAutoNext.checked = data?.autoNextTrack !== false;
      if (settingInlinePrices) settingInlinePrices.checked = data?.showInlinePrices !== false;
      if (settingForceLeftAlign) settingForceLeftAlign.checked = data?.forceLeftAlign !== false;

      updateAuthStateUI(Boolean(data?.discogsConnected && data?.discogsToken), data?.discogsUsername || '');
    } catch (err) {
      console.warn('Could not load popup storage:', err);
      updateAuthStateUI(false);
    }
  })();

  // Connect Token Button
  if (btnSaveToken) {
    btnSaveToken.addEventListener('click', async () => {
      const token = tokenInput ? tokenInput.value.trim() : '';
      if (!token) {
        showMessage('Bitte gib einen gültigen Token ein.', 'error');
        return;
      }

      btnSaveToken.innerText = 'Prüfe...';
      btnSaveToken.disabled = true;
      showMessage('');

      try {
        const response = await chrome.runtime.sendMessage({
          action: 'VERIFY_TOKEN',
          token: token
        });

        if (response && response.success) {
          updateAuthStateUI(true, response.username);
          showMessage(`Erfolgreich verbunden als @${response.username}!`, 'success');
          if (tokenInput) tokenInput.value = '';
        } else {
          showMessage(response?.error || 'Token-Verifizierung fehlgeschlagen.', 'error');
        }
      } catch (err) {
        showMessage(err?.message || 'Fehler beim Verbinden mit dem Hintergrund-Dienst.', 'error');
      } finally {
        btnSaveToken.innerText = 'Verbinden';
        btnSaveToken.disabled = false;
      }
    });
  }

  // Disconnect Button
  if (btnDisconnect) {
    btnDisconnect.addEventListener('click', async () => {
      try {
        await chrome.storage.local.remove(['discogsToken', 'discogsUsername', 'discogsConnected', 'discogsUserId']);
        updateAuthStateUI(false);
        showMessage('Verbindung zu Discogs getrennt.', 'success');
      } catch (err) {
        updateAuthStateUI(false);
      }
    });
  }

  // Settings toggles
  if (settingAutoNext) {
    settingAutoNext.addEventListener('change', async (e) => {
      try { await chrome.storage.local.set({ autoNextTrack: e.target.checked }); } catch (err) {}
    });
  }

  if (settingInlinePrices) {
    settingInlinePrices.addEventListener('change', async (e) => {
      try { await chrome.storage.local.set({ showInlinePrices: e.target.checked }); } catch (err) {}
    });
  }

  if (settingForceLeftAlign) {
    settingForceLeftAlign.addEventListener('change', async (e) => {
      try { await chrome.storage.local.set({ forceLeftAlign: e.target.checked }); } catch (err) {}
    });
  }

  function updateAuthStateUI(isConnected, username = '') {
    if (!statusPill) return;

    if (isConnected && username) {
      statusPill.className = 'status-pill status-connected';
      statusPill.innerText = 'Verbunden';
      if (disconnectedView) disconnectedView.style.display = 'none';
      if (connectedView) connectedView.style.display = 'block';
      if (usernameDisplay) usernameDisplay.innerText = `@${username}`;
    } else {
      statusPill.className = 'status-pill status-disconnected';
      statusPill.innerText = 'Getrennt';
      if (disconnectedView) disconnectedView.style.display = 'block';
      if (connectedView) connectedView.style.display = 'none';
    }
  }

  function showMessage(msg, type = '') {
    if (!statusMsg) return;
    statusMsg.innerText = msg;
    statusMsg.className = `status-msg ${type}`;
  }
});
