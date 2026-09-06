# 🎧 HHV Digger & Discogs Companion

Eine moderne Manifest V3 Chrome-Erweiterung für **HHV.de** mit automatischem YouTube-Tracklist-Player ("Digger Playlist") und Discogs-Sync (Wantlist & Marktpreise).

---

## ✨ Features

1. **YouTube Tracklist Player ("Digger Dock")**:
   - Erkennt Tracklists auf HHV-Artikelseiten (A1, A2, B1, B2...).
   - Fügt Play-Buttons `▶` direkt neben jedem Track ein.
   - Button **"▶ Dig Album"** lädt alle Tracks des Albums in die Warteschlange.
   - **Auto-Next:** Spielt nach Beenden eines Songs automatisch den nächsten Track des Albums ab (wie bei Discogs Digger).
   - Schwebende, einklappbare Player-Leiste mit drehendem Vinyl-Effekt, Lautstärkeregler und Video-Drawer.
   - **Shortcuts:** `Leertaste` (Play/Pause), `Shift + Rechts` (Nächster Track), `Shift + Links` (Vorheriger Track).

2. **Discogs Wishlist & Wantlist Sync**:
   - **Auf der HHV-Artikelseite:** Zeigt Discogs-Community-Bewertungen (⭐), den niedrigsten Marktplatzpreis (🏷️) und erlaubt das Hinzufügen zur Wantlist mit 1 Klick.
   - **Auf der HHV-Merkzettel-Seite:** Button **"⚡ Sync All to Discogs Wantlist"** gleicht alle Merkzettel-Artikel mit Discogs ab.

3. **100% Client-Side & Sicher**:
   - Alle Anfragen erfolgen direkt vom Browser an Discogs und YouTube.
   - Keine externen Tracking-Server.
   - Token & Cache werden ausschließlich lokal in `chrome.storage.local` gespeichert.

---

## 🚀 Installation (Entwicklermodus in Chrome / Brave / Edge)

1. Öffne im Browser die Erweiterungs-Verwaltung:
   - Chrome: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
2. Aktiviere oben rechts den **Entwicklermodus (Developer mode)**.
3. Klicke auf **"Entpackte Erweiterung laden" (Load unpacked)**.
4. Wähle diesen Ordner aus:
   ```
   C:\Users\Chris\.gemini\antigravity\scratch\hhv-discogs-companion
   ```
5. Fertig! Das Vinyl-Icon der Erweiterung erscheint in deiner Browser-Leiste.

---

## 🔑 Discogs Token einrichten

1. Öffne die Discogs Developer Settings: [https://www.discogs.com/settings/developers](https://www.discogs.com/settings/developers)
2. Klicke auf **"Generate new token"** und kopiere den Token.
3. Klicke auf das Extension-Icon im Browser, füge den Token ein und klicke auf **"Connect"**.
4. Sobald der Status grün auf **"Connected"** wechselt, ist die Wantlist-Synchronisation aktiv!

---

## 📁 Projektstruktur

```
hhv-discogs-companion/
├── manifest.json                  # Manifest V3 Konfiguration
├── CHROMEWEBSTORE.md              # Store Listing & Berechtigungs-Dokumentation
├── README.md                      # Dokumentation & Installationsanleitung
├── background/
│   └── service-worker.js         # Discogs API, Rate Limiting, Caching & YouTube Search
├── content/
│   ├── hhv-detector.js            # DOM-Parser für Release-Details & Wishlists
│   ├── hhv-player.js              # Floating Digger Dock & YouTube Player Logik
│   ├── hhv-sync.js                # Discogs Wantlist Sync & Badge-Injection
│   └── player-styles.css          # Dark-Vinyl Theme & Animationen
├── popup/
│   ├── popup.html                 # Popup-Menü & Token-Eingabe
│   ├── popup.css                  # Popup Styling
│   └── popup.js                   # Popup Controller
└── icons/
    ├── icon-16.png                # 16x16 Favicon
    ├── icon-48.png                # 48x48 Extension-Icon
    └── icon-128.png               # 128x128 Store-Icon
```
