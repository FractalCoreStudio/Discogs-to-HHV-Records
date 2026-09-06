# Chrome Web Store Listing & GitHub Release Guide

**Extension Name:** HHV Digger & Discogs Companion  
**Current Version:** 1.1.0  
**Last Updated:** 2026-08-28  
**Category:** Productivity / Shopping & Music  
**Target Audience:** Vinyl collectors, DJs, record diggers, HHV customers  

---

## 1. Chrome Web Store Listing Copy

### Single-Sentence Summary (132 chars max)
Enhances HHV.de with Discogs Wantlist/Price sync, all pressings explorer, and an integrated YouTube tracklist digger playlist player.

### Detailed Description (Formatted for Web Store)
Take your vinyl digging on HHV.de to the next level. **HHV Digger & Discogs Companion** seamlessly bridges HHV's catalog with Discogs and YouTube.

🎧 **Integrated Tracklist Digger Player:**
- **One-Click Previews:** Adds instant play buttons directly beside each song in the HHV tracklist.
- **Continuous Digging (Auto-Next):** Automatically queues and plays the next song on the vinyl, giving you a smooth listening experience just like "Discogs Digger".
- **Floating Vinyl Dock:** Sleek, collapsible bottom player bar with playback controls, spinning vinyl indicator, volume controls, and YouTube video/playlist drawers.
- **Keyboard Shortcuts:** Use `Space` for play/pause and `Shift + Arrow keys` to skip tracks without leaving your browsing flow.

⚡ **Discogs Wishlist, Prices & Master Pressings:**
- **Inline Market Prices:** View the lowest Discogs marketplace price displayed subtly right next to the HHV price.
- **Master Release Explorer:** Browse all known pressings (Originals, Reissues, Formats) and add specific versions to your Discogs Wantlist.
- **Media Format Respect:** Accurately matches your medium (Vinyl, 2LP, 12", 7", CD, Tape).
- **Batch Wishlist Sync:** Add HHV Merkzettel items to your Discogs Wantlist with one click.
- **Clean Left-Aligned Layout:** Optional toggle to format all text, headers, and descriptions on HHV cleanly left-aligned.

---

## 2. Permissions Justifications (Required by Chrome Web Store)

| Permission / Host | Plain-English Justification for Review Team |
|---|---|
| `storage` | Used to store the user's Discogs Personal Access Token locally, cache API responses to avoid rate limits, and save user UI preferences (e.g., auto-play, left-align). |
| `https://www.hhv.de/*`, `https://hhv.de/*` | Used to inject track play buttons, the bottom audio player dock, and Discogs sync badges/prices into HHV product and wishlist pages. |
| `https://api.discogs.com/*` | Used to communicate directly with the official Discogs API to look up release ratings, marketplace prices, master release versions, and manage the user's Wantlist. |
| `https://www.youtube.com/*`, `https://www.youtube-nocookie.com/*` | Used to search for track audio previews and embed the official YouTube IFrame Player. |

---

## 3. Privacy Policy & Data Use

- **Data Collection:** Zero personal data or telemetry is collected, tracked, or sent to external servers.
- **Token Security:** The Discogs Personal Access Token is stored solely in the user's browser local storage (`chrome.storage.local`) and is sent only over HTTPS to `https://api.discogs.com`.
- **No Third Parties:** No third-party analytics or ad networks are loaded.

---

## 4. Release Packaging & Deployment

### Packaging a New Version (Local PowerShell)
Run the automated packaging script from the project directory:
```powershell
.\package-release.ps1
```
This produces `dist/hhv-discogs-companion-v1.1.0.zip` ready for upload.

### Uploading to Chrome Web Store
1. Go to the [Chrome Developer Dashboard](https://chrome.google.com/webstore/devconsole).
2. Click **"New Item"** (or select your existing extension).
3. Upload `dist/hhv-discogs-companion-v1.1.0.zip`.
4. Copy the copy-paste listing text and permissions justifications from this document into the dashboard fields.
5. Upload at least one 1280×800 screenshot showing the player in action on HHV.de.
6. Click **"Submit for Review"**.

### Publishing on GitHub
1. Initialize git and commit:
   ```bash
   git init
   git add .
   git commit -m "Release v1.1.0: HHV Digger & Discogs Companion"
   git tag v1.1.0
   git push origin main --tags
   ```
2. The GitHub Action in `.github/workflows/build-and-release.yml` will automatically build the ZIP and attach it to the new GitHub Release!
