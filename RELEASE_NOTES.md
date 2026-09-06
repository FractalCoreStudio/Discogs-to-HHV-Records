# 📋 Release Notes

Alle wichtigen Änderungen und Versionen der **HHV Digger & Discogs Companion** Chrome-Erweiterung.

---

## [v1.3.0] - 2026-09-06

### 🎵 Audio-Priorität & iTunes First
- **iTunes Previews zuerst:** Audio wird primär über Apples offizielle iTunes Search API (30s AAC/MP3) gestartet. Sofortige Wiedergabe ohne IFrame-Ladezeiten oder Video-Overhead.
- **YouTube Album-Playlisten:** Falls ein Track auf YouTube abgespielt wird, sucht die Erweiterung vorrangig nach vollständigen Album-Playlisten (`&sp=EgIQAw%253D%253D` / `list=...`), um zusammenhängende Alben unterbrechungsfrei durchzuhören.

### ⏱️ Interaktiver Playbar / Scrubber (Seekbar)
- **Echter Playbar im Digger Dock:** Fortschrittsbalken mit sekundengenauer Zeitanzeige (`MM:SS / MM:SS`).
- **Freies Spulen (Seeking):** Direkter Klick oder Ziehen am Schieberegler springt sofort zur gewünschten Zeit – sowohl für iTunes-Vorschauen als auch für YouTube-Videos.

### 🎨 Respektieren der originalen HHV-UI (Clean Layout)
- **Keine verzerrten Tracklists mehr:** Beseitigung der störenden horizontalen Stauchung von Tracklists. Die HHV-Artikelseite bleibt in ihrer Originalstruktur (saubere vertikale Liste unter dem Albumcover).
- **Entfernen aggressiver globaler CSS-Regeln:** Die automatische Links-Ausrichtung von Produkt- und Shop-Containern wurde standardmäßig deaktiviert und auf eine rein optionale Funktion beschränkt.
- **Dezente Play-Buttons:** Die Wiedergabe-Buttons integrieren sich natürlich und unaufdringlich neben jedem Track, ohne das Layout aufzubrechen.

---

## [v1.2.1] - 2026-09-06

### ✨ Highlights & Verbesserungen
- **Audio & Tracklist-Digger Optimierung:**
  - Verbesserte Erkennungslogik für HHV-Artikelseiten mit komplexen Multi-Vinyl-Tracklists (A/B/C/D-Seiten).
  - Zuverlässigeres Auto-Next-Verhalten beim Wechsel von Videos/Tracks im YouTube-Digger-Player.
- **Discogs Wantlist & Preis-Synchronisation:**
  - Optimiertes Caching von Discogs-Release-Abfragen zur Vermeidung von Rate Limits (`429 Too Many Requests`).
  - Schnellere Erkennung von Merkzettel-Artikeln bei der Stapel-Synchronisation ("Sync All to Wantlist").
- **UI & Experience:**
  - Flüssigere Vinyl-Rotationsanimationen und feiner abgestimmter Lautstärkeregler im schwebenden Digger Dock.
  - Bereinigte Icons und Manifest-Referenzen für den Chrome Web Store Release.

---

## [v1.2.0]

### ✨ Features
- **Floating Digger Dock:** Schwebende, einklappbare Leiste am unteren Bildschirmrand mit Vinyl-Player und Video-Drawer.
- **Keyboard Shortcuts:** Schnelle Steuerung mit `Leertaste` (Play/Pause) sowie `Shift + Pfeiltasten` (Next/Previous).
- **Discogs Marketplace Quick-Check:** Direktanzeige der Community-Ratings (⭐) und des niedrigsten Marktwerts (🏷️).

---

## [v1.1.0]

### ✨ Features
- **HHV Wishlist Integration:** Erkennung und Synchronisation von Merkzetteln direkt im HHV-Konto.
- **Discogs Personal Access Token:** Gesicherte, lokale Speicherung des Tokens in `chrome.storage.local`.

---

## [v1.0.0] - Initiales Release

- Basis-Architektur auf Manifest V3.
- Parsing von HHV-Artikelseiten nach Künstler, Titel, Label und Katalognummer.
- Einfacher YouTube-Suchabgleich und Playback.
