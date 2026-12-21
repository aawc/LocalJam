# Radio Stations & Playback Fixes Implementation Plan

## 1. Context & Root Cause Analysis

A live audit of LocalJam's internet radio catalog and playback pipeline identified five interconnected defects affecting stream playback reliability, station switching, catalog freshness, cold-start hydration, and Service Worker fetch handling.

### 1.1 `AudioEngine` Unreachable `radioAudio` Fallback (`src/player/audio-engine.js`)
- In `playRadio()` (`src/player/audio-engine.js#L792-L823`), `this.streamState` is set to `'connecting'` (`#L806`) and `currentGen = ++this.playbackGeneration` (`#L801`), then `executeStreamPlayback()` (`#L831-L974`) attempts Web Audio playback first via `nextAudio` (`audioA`/`audioB`) with `nextAudio.crossOrigin = 'anonymous'` (`#L867`).
- When a non-CORS stream fails CORS/decode in Chromium (affecting all 5 non-CORS curated stations: `nts_radio_1`, `stanford_kzsu`, `berkeley_kalx`, `lofi_radio_chill`, `wpfw_dc`), two events collide before the `this.radioAudio` fallback (`#L923-L973`) can execute:
  1. The `'waiting'` listener (`src/player/audio-engine.js#L101-L107`) checks `this.getActiveAudio() === audio && this.isRadio && this.isPlaying` without excluding `this.streamState === 'connecting'`. During station switches (while `this.isPlaying` is still `true` from the previous station), `'waiting'` overwrites `this.streamState` from `'connecting'` to `'buffering'` and arms `startDeadSocketTimer()`.
  2. When the media element dispatches `'error'` (`src/player/audio-engine.js#L148-L170`), because `this.streamState` transitioned to `'buffering'` (or was still `'playing'`/`'buffering'`), line `#L153-L154` invokes `this.reconnectRadioStream({ immediate: false })`.
  3. `reconnectRadioStream()` (`src/player/audio-engine.js#L381-L423`) increments `this.playbackGeneration` (`#L407`).
  4. When `await nextAudio.play()` (`#L878-L881`) subsequently rejects into `catch (err)` (`#L906-L917`), line `#L920` checks `if (this.playbackGeneration !== gen) return;` and short-circuits because `playbackGeneration` was already bumped by `reconnectRadioStream()`. The `this.radioAudio` direct fallback (`#L923-L973`) is never reached.

### 1.2 `AudioEngine` Station-Switch `'pause'` Race & Empty-Src Teardown Noise (`src/player/audio-engine.js`)
- At the start of `executeStreamPlayback()` (`src/player/audio-engine.js#L843-L853`), `this.radioAudio.pause()` (`#L845`) and `this.radioAudio.src = ''` / `load()` (`#L850-L851`) run **before** `this.isUsingRadioFallback = false` (`#L853`). Because `getActiveAudio()` (`#L502-L507`) returns `this.radioAudio` whenever `this.isUsingRadioFallback` is `true`, pausing `radioAudio` fires the `'pause'` handler (`#L192-L200`) on the active element, spuriously flipping `this.isPlaying = false` and `this.streamState = 'idle'` during a station switch.
- Similarly, in the Web Audio `catch` block (`src/player/audio-engine.js#L906-L917`), `this.activePlayer` has already been switched to `nextPlayer` (`#L865`), so `this.getActiveAudio() === nextAudio` is `true` while `nextAudio.pause()`, `nextAudio.removeAttribute('src')`, `nextAudio.src = ''`, and `nextAudio.load()` execute. That empty-src teardown triggers spurious `'pause'`/`'error'` events against `nextAudio` while it is still treated as the active audio element.

### 1.3 Curated Catalog Defects (`src/radio/stations.js`)
- **Dead Bollywood Stream (`bollywood_bangers`)**: `https://mml2.prostream.se/listen/bollywood_bangers/radio.mp3` (`src/radio/stations.js#L999-L1013`) fails with `ECONNREFUSED`.
- **Broken MPR Stream (`the_current_mpr`)**: `https://current.stream.publicradio.org/kcmp.mp3` (`src/radio/stations.js#L774-L788`) returns HTTP 404 on 2 of 3 backend instances; the canonical live endpoint is `https://current.stream.publicradio.org/current.mp3`.
- **Duplicate SomaFM Entry**: `soma_left_coast_70s` (`src/radio/stations.js#L789-L803`) duplicates `soma_seventies` (`src/radio/stations.js#L399-L413`), with both entries pointing to `https://ice1.somafm.com/seventies-128-mp3`.
- **11 Dead 404 Favicons**: `kusc_classical` (`#L273`), `king_classical` (`#L288`), `ohlone_kohl` (`#L708`), `princeton_wprb` (`#L753`), `dance_wave` (`#L813`), `chillsky_lofi` (`#L828`), `lofi_radio_chill` (`#L843`), `wamu_dc` (`#L858`), `weta_dc` (`#L873`), `wtop_dc` (`#L888`), and `worldwide_fm` (`#L933`).
- **5 Mismatched Bitrates**: `nts_radio_1` (`#L152`: `128 kbps` vs actual `256 kbps`), `king_classical` (`#L287`: `128 kbps AAC` vs actual `256 kbps AAC`), `kqed_fm` (`#L542`: `128 kbps` vs actual `32 kbps`), `ohlone_kohl` (`#L707`: `128 kbps` vs actual `32 kbps AAC`), and `lofi_radio_chill` (`#L842`: `128 kbps` vs actual `192 kbps`).

### 1.4 Stale `playbackState.currentStation` Hydration (`src/main.js`)
- `hydratePlaybackState()` (`src/main.js#L36-L201`) uses `savedState.currentStation` verbatim when present (`#L72-L74`) and only runs a hardcoded migration check for `bbc_radio_6` (`#L89-L107`).
- Returning users whose IndexedDB `playbackState` record contains a deprecated or updated station (such as `the_current_mpr` with `/kcmp.mp3`, `bollywood_bangers`, `soma_left_coast_70s`, `mirchi_edge`, `radio_city_hindi`, `bollywood_gaane`, or stations with cleared favicons/updated bitrates) retain stale station URLs and metadata on cold start.

### 1.5 Service Worker Cross-Origin Interception Risk (`sw.js`)
- Section 3 of `sw.js` (`sw.js#L162-L187`) bypasses audio streams by checking `request.destination === 'audio'`, `request.headers.has('range')`, audio file extensions, and an allowlist of only 8 hostnames (`#L177-L184`).
- Although Section 4 (`sw.js#L190-L220`) only caches same-origin `networkResponse.type === 'basic'` responses (`#L199`), any cross-origin request (`url.origin !== self.location.origin`) on a non-allowlisted domain without an audio extension or `audio` destination still flows through Section 4's `event.respondWith` promise chain instead of bypassing the Service Worker cleanly.

---

## 2. Design & Scoped Workstreams

### Workstream A: Playback Engine, Cold-Start Hydration, and Service Worker

1. **`src/player/audio-engine.js`**
   - **Fix `waiting` and `error` handlers during initial connection (`#L101-L107`, `#L148-L170`)**:
     - In `'waiting'` (`#L101-L107`): guard with `this.streamState !== 'connecting'` so initial stream connection on Web Audio cannot flip `streamState` to `'buffering'` or arm `startDeadSocketTimer()` before fallback can run.
     - In `'error'` (`#L148-L170`): ignore empty-src teardown (`!audio.getAttribute?.('src') && !audio.src`), and during `this.streamState === 'connecting'`, do not call `reconnectRadioStream()` while Web Audio still has `this.radioAudio` fallback available (`!this.isUsingRadioFallback && this.radioAudio`).
   - **Fix station-switch `'pause'` race and empty-src teardown noise (`#L792-L823`, `#L831-L974`)**:
     - In `playRadio()` (`#L792-L807`): reset `this.isPlaying = false` before setting `this.streamState = 'connecting'` so stale `'playing'` state from a previous station does not trigger `'waiting'` -> `'buffering'` on the new connection attempt.
     - In `executeStreamPlayback()` (`#L843-L853`): set `this.isUsingRadioFallback = false` **before** pausing and clearing `this.radioAudio`, preventing `getActiveAudio() === this.radioAudio` from firing the `'pause'` handler as an idle transition mid-switch.
     - In `executeStreamPlayback()` (`#L906-L917`): when Web Audio `nextAudio` fails and tears down (`pause()`, `removeAttribute('src')`, `src = ''`, `load()`), switch `this.isUsingRadioFallback = true` (when `this.radioAudio` exists) or clear active pointer before mutating `nextAudio` so `getActiveAudio()` does not match `nextAudio` during teardown. Also ensure `'pause'` (`#L192-L200`) ignores events when `this.streamState === 'connecting'` or when the element has no `src`.

2. **`src/main.js`**
   - **Generalize `hydratePlaybackState()` station reconciliation (`src/main.js#L71-L120`)**:
     - Import `DEPRECATED_STATIONS` from `./radio/stations.js` (`#L16`).
     - In the `savedState?.isRadio` branch (`#L71-L120`), always resolve the active station catalog (`deps.stations` -> `await loadStations(database)` -> `CURATED_STATIONS`).
     - Resolve deprecated IDs via `DEPRECATED_STATIONS[stationId]` (including legacy `bbc_6music` URL detection) to `replacementId`.
     - Match the resolved `stationId` against the loaded `stations` catalog so returning users receive updated `streamUrl`, `favicon`, `bitrate`, and metadata on cold start.
     - When the resolved station differs from the stored `savedState.currentStation` (e.g., ID replaced or `streamUrl`/metadata updated), persist the migrated `{ ...savedState, stationId: resolved.id, currentStation: resolved }` back to `database.savePlaybackState()` asynchronously.

3. **`sw.js`**
   - **Bypass all cross-origin requests in Section 3 (`sw.js#L162-L187`)**:
     - Add `url.origin !== self.location.origin ||` to the Section 3 bypass condition (`#L163-L185`) while keeping all existing `request.destination === 'audio'`, `request.headers.has('range')`, `blob:`, `data:`, audio extension, and hostname checks intact (preserving full compatibility with `test/pwa/pwa-assets.test.js`).

---

### Workstream B: Curated Radio Catalog & Holiday Category (`src/radio/stations.js`)

1. **Fix & Replace Broken / Duplicate Curated Stations (`CURATED_STATIONS`, `DEPRECATED_STATIONS`)**:
   - Update `the_current_mpr` (`#L774-L788`): change `streamUrl` from `https://current.stream.publicradio.org/kcmp.mp3` to `https://current.stream.publicradio.org/current.mp3`.
   - Replace `bollywood_bangers` (`#L999-L1013`) with `bollywood_2010s`:
     - `id: 'bollywood_2010s'`
     - `name: "Bollywood 2010's"`
     - `streamUrl: 'https://drive.uber.radio/uber/bollywood2010s/icecast.audio'`
     - `bitrate: '128 kbps'`
     - `genre: 'Bollywood / Hindi'`
     - `provider: 'Uber Radio'`
     - `country: 'India'`, `favicon: ''`, `homepageUrl: ''`, `isCustom: false`, `isFavorite: false`
   - Update `DEPRECATED_STATIONS` (`#L1016-L1033`):
     - Point `bollywood_gaane.replacementId` -> `'bollywood_2010s'`.
     - Add `bollywood_bangers` -> `{ replacementId: 'bollywood_2010s', reason: 'Stream offline (ECONNREFUSED); replaced with Bollywood 2010\'s' }`.
   - Deduplicate `soma_left_coast_70s` (`#L789-L803`):
     - Remove `soma_left_coast_70s` from `CURATED_STATIONS` (keeping canonical `soma_seventies` at `#L399-L413`).
     - Add `soma_left_coast_70s` to `DEPRECATED_STATIONS` with `{ replacementId: 'soma_seventies', reason: 'Duplicate SomaFM Left Coast 70s entry; consolidated into soma_seventies' }`.

2. **Clear 11 Dead 404 Favicons (`favicon: ''`)**:
   - Clear `favicon` to `''` (falling back to `getStationFallbackArtwork()`) on:
     1. `kusc_classical` (`#L273`)
     2. `king_classical` (`#L288`)
     3. `ohlone_kohl` (`#L708`)
     4. `princeton_wprb` (`#L753`)
     5. `dance_wave` (`#L813`)
     6. `chillsky_lofi` (`#L828`)
     7. `lofi_radio_chill` (`#L843`)
     8. `wamu_dc` (`#L858`)
     9. `weta_dc` (`#L873`)
     10. `wtop_dc` (`#L888`)
     11. `worldwide_fm` (`#L933`)

3. **Correct 5 Mismatched Bitrates**:
   - `nts_radio_1` (`#L152`): `'128 kbps'` -> `'256 kbps'`
   - `king_classical` (`#L287`): `'128 kbps AAC'` -> `'256 kbps AAC'`
   - `kqed_fm` (`#L542`): `'128 kbps'` -> `'32 kbps'`
   - `ohlone_kohl` (`#L707`): `'128 kbps'` -> `'32 kbps AAC'`
   - `lofi_radio_chill` (`#L842`): `'128 kbps'` -> `'192 kbps'`

4. **Add 5 Verified `PASS_CORS` Stations**:
   1. `nightride_fm`: **Nightride FM** — `https://stream.nightride.fm/nightride.mp3`, `genre: 'Synthwave / Retrowave'`, `country: 'USA'`, `bitrate: '320 kbps'`, `provider: 'Nightride FM'`, `homepageUrl: 'https://nightride.fm/'`, `favicon: ''`
   2. `classic_fm_uk`: **Classic FM (UK)** — `https://media-ice.musicradio.com/ClassicFMMP3`, `genre: 'Classical / Film Scores'`, `country: 'UK'`, `bitrate: '128 kbps'`, `provider: 'Global'`, `homepageUrl: 'https://www.classicfm.com/'`, `favicon: ''`
   3. `wfuv_nyc`: **WFUV 90.7 FM (New York)** — `https://onair.wfuv.org/onair-hi`, `genre: 'Rock / Adult Alternative'`, `country: 'USA'`, `bitrate: '128 kbps'`, `provider: 'Public Radio'`, `homepageUrl: 'https://wfuv.org/'`, `favicon: ''`
   4. `tsf_jazz`: **TSF Jazz (Paris)** — `https://tsfjazz.ice.infomaniak.ch/tsfjazz-high.mp3`, `genre: 'Jazz'`, `country: 'France'`, `bitrate: '128 kbps'`, `provider: 'TSF Jazz'`, `homepageUrl: 'https://www.tsfjazz.com/'`, `favicon: ''`
   5. `nightwave_plaza`: **Nightwave Plaza** — `https://radio.plaza.one/mp3`, `genre: 'Lo-Fi / Vaporwave'`, `country: 'Global'`, `bitrate: '128 kbps'`, `provider: 'Nightwave Plaza'`, `homepageUrl: 'https://plaza.one/'`, `favicon: ''`

5. **Add 2 Verified `PASS_CORS` Christmas-Themed Stations & `'Holiday'` Category / Artwork**:
   1. `xmas_181fm_classics`: **181.FM: Christmas Classics** — `https://listen.181fm.com/181-xtraditional_128k.mp3`, `genre: 'Holiday / Classic Christmas'`, `country: 'USA'`, `bitrate: '128 kbps'`, `provider: '181.FM'`, `homepageUrl: 'https://www.181.fm/'`, `favicon: ''` (year-round 24/7)
   2. `soma_christmas_lounge`: **SomaFM: Christmas Lounge** — `https://ice1.somafm.com/christmas-256-mp3`, `genre: 'Holiday / Christmas Lounge'`, `country: 'USA'`, `bitrate: '256 kbps'`, `provider: 'SomaFM'`, `homepageUrl: 'https://somafm.com/christmas/'`, `favicon: ''` (seasonal chill holiday grooves)
   - **`HIGH_LEVEL_GENRES` (`src/radio/stations.js#L1035-L1053`)**: insert `'Holiday'` between `'Folk & Roots'` (`#L1042`) and `'Jazz'` (`#L1043`).
   - **`getStationCategory()` (`src/radio/stations.js#L1062-L1114`)**: add a `'Holiday'` branch (checked before `'Lounge'`/`'Classical'` so `Christmas Lounge` maps to `'Holiday'`) matching `holiday`, `christmas`, and `xmas` in `genre` or `name`.
   - **`getStationFallbackArtwork()` (`src/radio/stations.js#L1121-L1249`)**: add a colorblind-safe `'HOLIDAY'` branch using Cyan/Sky (`#0284c7` / `#38bdf8`) background/accents and Amber/Gold (`#fbbf24`) snowflake/star SVG motif, with zero red-green reliance.
   - **Net Catalog Count**: `67` existing - `2` removed (`bollywood_bangers`, `soma_left_coast_70s`) + `1` replacement (`bollywood_2010s`) + `5` new `PASS_CORS` + `2` new `PASS_CORS` Holiday = **`73` curated stations**.

---

### Workstream C: Regression Tests, Live Stream Validation, & Visual Verification

1. **Unit & Regression Tests**:
   - `test/player/audio-engine.test.js`:
     - Add regression tests verifying `'waiting'` during `'connecting'` does not transition `streamState` to `'buffering'` or block `radioAudio` fallback when `nextAudio` rejects `play()` with `'error'`.
     - Add regression tests verifying station-switch teardown (`radioAudio.pause()` before `isUsingRadioFallback = false` / `nextAudio` empty-src cleanup) does not spuriously flip `isPlaying = false` or `streamState = 'idle'`.
   - `test/ui/shell.test.js`:
     - Add regression tests for `hydratePlaybackState()` migrating deprecated `currentStation` snapshots (`bollywood_bangers`, `soma_left_coast_70s`, `bbc_radio_6`) and refreshing stale `streamUrl`s (`the_current_mpr`) against the loaded catalog while persisting updated `playbackState`.
   - `test/radio/stations.test.js`:
     - Update assertions for `the_current_mpr` (`https://current.stream.publicradio.org/current.mp3`), `bollywood_2010s` replacing `bollywood_bangers`, `soma_left_coast_70s` consolidated into `soma_seventies` via `DEPRECATED_STATIONS`, corrected bitrates, cleared dead favicons, 5 new `PASS_CORS` stations, 2 new Holiday stations, `'Holiday'` in `HIGH_LEVEL_GENRES`, `getStationCategory()` `'Holiday'` mapping, `'HOLIDAY'` SVG fallback artwork, and exact `CURATED_STATIONS.length === 73`.
   - `test/pwa/pwa-assets.test.js`:
     - Add assertion confirming `sw.js` bypasses all cross-origin requests (`url.origin !== self.location.origin`).

2. **Before / After Visual Verification (`docs/artifacts/visual/radio-stations-update/`)**:
   - Capture `[BEFORE]` and `[AFTER]` screenshots of the Browse Sheet Radio view (`#/browse?tab=radio`) across `desktop-1280x800` and `mobile-390x844` using `npm run capture` (`./scripts/capture-visual.js`).
   - Verify `[BEFORE]` vs `[AFTER]` artifacts cleanly reflect the `'Holiday'` genre chip, updated station rows, and colorblind-safe fallback artwork.

3. **Live Stream & Headless Browser Playback Verification**:
   - Run `node scripts/validate-streams.js --all` to validate HTTP/HTTPS reachability and audio `Content-Type` across all 73 curated stations.
   - Run real Headless Chrome `AudioEngine.playRadio()` verification on all 5 non-CORS stations (`nts_radio_1`, `stanford_kzsu`, `berkeley_kalx`, `lofi_radio_chill`, `wpfw_dc`) plus updated/new/Christmas stations (`the_current_mpr`, `bollywood_2010s`, `nightride_fm`, `classic_fm_uk`, `wfuv_nyc`, `tsf_jazz`, `nightwave_plaza`, `xmas_181fm_classics`, `soma_christmas_lounge`).

---

## 3. Verification & Acceptance Criteria

- **Full Test Suite (`node --test`)**:
  - Must pass 100% (baseline 564/564 plus all newly added regression and catalog tests, with zero skipped, weakened, or deleted assertions).
- **Hygiene Check (`node --test test/hygiene.test.js`)**:
  - `[PASS]` Zero absolute filesystem paths, corporate emails, internal hostnames, or prohibited tracking strings in repository files and documentation.
- **Live Stream Probe (`node scripts/validate-streams.js --all`)**:
  - `[PASS]` All 73 curated stations reachable over HTTPS with valid audio MIME types (`audio/*` or `application/ogg`).
- **Headless Chrome Playback Check**:
  - `[PASS]` All 5 non-CORS stations transition cleanly via `this.radioAudio` fallback to `streamState === 'playing'`; all updated, new, and Holiday `PASS_CORS` stations start playback cleanly without station-switch race regressions.
- **Visual Capture (`npm run capture`)**:
  - `[PASS]` Both `[BEFORE]` and `[AFTER]` PNGs committed under `./docs/artifacts/visual/radio-stations-update/` (`browse-sheet-radio-idle-desktop-1280x800-{before,after}.png` and `browse-sheet-radio-idle-mobile-390x844-{before,after}.png`) and cited in the commit description.
