# Radio Self-Diagnosing Telemetry & Connect Hardening Plan

**Goal:** Eliminate synchronous `HttpCache` lock contention and deferred-load hops during radio playback fallback, capture bounded per-attempt media event traces and sanitized telemetry without requiring DevTools, distinguish client-side connect timeouts from upstream offline errors in the UI, and provide an on-demand read-only stream probe in the Diagnostics & Feedback modal.

**Architecture & Module Boundaries:** Modify existing modules in place so `sw.js` `APP_SHELL_ASSETS` requires no additions and the zero-dependency leaf `src/utils/diagnostic-log.js` continues preventing circular imports between `src/player/audio-engine.js` and `src/utils/diagnostics.js`.

**Verification Runtime:** `node --test` (note: run sequentially, never concurrently with standalone Headless Chrome E2E scripts, to avoid transient `waitForDevToolsActivePort` timeouts in `test/scripts/capture-visual.test.js`). On hosts where `npm` is not on `$PATH`, invoke `node --test` and `node scripts/capture-visual.js` directly.

---

## File Map

| File | Responsibility | Slice |
| :--- | :--- | :--- |
| `src/player/audio-engine.js` | Cache-busted fallback URL, `radioAudio.preload = 'metadata'`, bounded `connectTraces` ring buffer, `lastConnectError` classification | 1 |
| `test/player/audio-engine.test.js` | Unit tests for fallback retry URL, `preload`, `connectTraces` lifecycle/cleanup/cap, and `lastConnectError` | 1 |
| `src/utils/diagnostics.js` | `activeDeck` fix, extended `activeAudio` fields, `visibilityState`/`documentHidden`, `connectTraces` + `lastConnectError` rendering, `probeRadioStream()` helper | 2 |
| `test/utils/diagnostics.test.js` | Unit tests for `activeDeck`, extended `activeAudio`, visibility fields, trace Markdown, and `probeRadioStream()` with injected `fetchImpl` | 2 |
| `src/ui/stage.js` | Dual-coded `[TIMED OUT]` status line and `[CONNECT TIMED OUT]` toast when `lastConnectError?.kind === 'timeout'` | 3 |
| `test/ui/stage.test.js` | Unit tests distinguishing timeout vs offline radio status line and toast | 3 |
| `src/ui/components/feedback-modal.js` | User-initiated "Run Stream Probe" button wired to `probeRadioStream()` and persisted onto `cachedDiagnostics.radioProbe` | 3 |
| `test/ui/feedback-modal.test.js` | Unit tests for stream probe button visibility, execution with injected `probeStream`, and report inclusion | 3 |
| `src/radio/stations.js` | Correct `bbc_world_service` bitrate metadata (`'128 kbps'` -> `'56 kbps'`) | 4 |
| `test/radio/stations.test.js` | Regression assertion for `bbc_world_service` bitrate label | 4 |

No changes to `sw.js` are required because no new JavaScript modules are introduced.

---

## Task Dependency Graph

```text
Slice 1 (audio-engine.js + test)
   |
   +---> Slice 2 (diagnostics.js + test)
   |        |
   |        +---> Slice 3b (feedback-modal.js + test)
   |
   +---> Slice 3a (stage.js + test)      [parallelizable with Slice 2]

Slice 4 (stations.js + test)             [independent, parallelizable with all]
```

---

## Slice 1: Radio Connect Hardening & Event Trace Capture

**Files:**
- Modify: `src/player/audio-engine.js` (`#L50-L106`, `#L752-L853`, `#L1154-L1364`)
- Test: `test/player/audio-engine.test.js`

**Design Decision — `HttpCache` Fallback Contention (`setTimeout(0)` vs `getRetryStreamUrl`):**
- When Web Audio radio (`audioA`/`audioB` with `crossOrigin = 'anonymous'`) fails or times out and immediately falls back to `radioAudio` (direct, no `crossOrigin`) at `src/player/audio-engine.js#L1312`, assigning the identical `streamUrl` synchronously can contend with Chromium's in-flight `HttpCache` entry while the prior element tears down.
- Yielding with `setTimeout(0)` only defers one macrotask and does not guarantee Chromium has released the cache lock on a slow or half-open TLS socket.
- **Chosen approach:** Reuse the existing `this.getRetryStreamUrl(streamUrl)` helper (`src/player/audio-engine.js#L492-L496`, already tested at `test/player/audio-engine.test.js#L771`) on the direct fallback (`this.radioAudio.src = this.getRetryStreamUrl(streamUrl)`). Both BBC World Service and Radio Paradise accept `?_lj_retry=<timestamp>`, and `src/utils/diagnostics.js#L308` already strips query parameters from `currentStation.streamUrl`.

**TDD Steps:**
- [ ] Write failing unit tests in `test/player/audio-engine.test.js`:
  - `radioAudio.preload` equals `'metadata'` (matching `audioA` and `audioB`).
  - Direct fallback after Web Audio failure/timeout sets `radioAudio.src` using `_lj_retry=` while preserving existing query strings.
  - `_playWithConnectTimeout()` records bounded `connectTraces` (max 4 entries) with relative milestone timestamps (`loadstartMs`, `progressCount`, `firstProgressMs`, `lastProgressMs`, `suspendMs`, `stalledMs`, `waitingMs`, `loadedmetadataMs`, `loadeddataMs`, `canplayMs`, `playingMs`, `errorMs`), `stage`, `deck` (`'A' | 'B' | 'radioAudio'`), `crossOrigin`, `preload`, `elapsedMs`, `outcome` (`'playing' | 'timeout' | 'error' | 'aborted'`), `errorCode`, `errorMessage`, `bufferedRanges`, and `bufferedEndSec`, without storing `src` or `currentSrc`.
  - All milestone listeners attached in `_playWithConnectTimeout()` are detached in `cleanup()` after resolve, reject, timeout, or cancel.
  - `lastConnectError` is set to `{ kind: 'timeout' | 'media' | 'network' | 'aborted', name, message, timestamp }` on failure and cleared to `null` on `'playing'` or new `playRadio()` / `playTrack()` start.
- [ ] Run `node --test test/player/audio-engine.test.js` and verify new tests fail (`[FAIL]`).
- [ ] Implement minimal changes in `src/player/audio-engine.js`:
  - Initialize `this.connectTraces = []`, `this.maxConnectTraces = 4`, and `this.lastConnectError = null` in the constructor (`#L50-L70`).
  - Change line `#L100` from `audio.preload = idx === 2 ? 'none' : 'metadata';` to `audio.preload = 'metadata';`.
  - Extend `_playWithConnectTimeout(audio, timeoutMs, gen, label)` (`#L752-L853`) to resolve `deck` (`audio === this.radioAudio ? 'radioAudio' : audio === this.audioA ? 'A' : audio === this.audioB ? 'B' : 'unknown'`), create a sanitized trace entry using monotonic `performance.now()` (falling back to `Date.now()`), record media event milestones (`loadstart`, `progress`, `suspend`, `stalled`, `waiting`, `loadedmetadata`, `loadeddata`, `canplay`, `playing`, `error`), snapshot `bufferedRanges` (`audio.buffered?.length ?? 0`) and `bufferedEndSec` (last range `end` rounded to 2 decimals or `null`), finalize `outcome` + `elapsedMs` + error fields on settle, push/cap `this.connectTraces` to `this.maxConnectTraces`, and remove every listener in `cleanup()`.
  - Update `this.lastConnectError` in `executeStreamPlayback()` / `playRadio()` error paths (classifying `TimeoutError` -> `'timeout'`, `AbortError` -> `'aborted'`, `navigator.onLine === false` or `MEDIA_ERR_NETWORK` code `2` -> `'network'`, otherwise `'media'`), and reset `this.lastConnectError = null` on `'playing'` and when starting a new playback attempt.
  - In `executeStreamPlayback()` direct fallback (`#L1312`), assign `this.radioAudio.src = this.getRetryStreamUrl(streamUrl);`.
- [ ] Run `node --test test/player/audio-engine.test.js` and verify all tests pass (`[PASS]`).

**Visual Verification:** Exempt (`Visual verification: exempt (non-visual audio engine change)`).

---

## Slice 2: Diagnostics Collector, Connect Traces & Stream Probe Helper

**Files:**
- Modify: `src/utils/diagnostics.js` (`#L102-L114`, `#L141-L185`, `#L341-L413`)
- Test: `test/utils/diagnostics.test.js`

**Design Details:**
- `audio.activeDeck`: `audioEngine?.isUsingRadioFallback ? 'radioAudio' : (audioEngine?.activePlayer || null)`. Keep `audio.activePlayer` for backward compatibility.
- Markdown `Audio Pipeline` line (`#L368`): report `Deck: radioAudio, Last A/B Deck: B, Radio Fallback: Yes (...)` when in fallback mode so `radioAudio` telemetry is never misattributed to `Player: A` or `Player: B`.
- `extractActiveAudioTelemetry()` (`#L102-L114`): add `preload`, `currentTime`, `bufferedRanges`, and `bufferedEndSec`. Continue omitting `src` and `currentSrc`.
- `app.visibilityState` and `app.documentHidden`: read safely from `typeof document !== 'undefined' ? document.visibilityState : 'unknown'` and `Boolean(document.hidden)` to isolate `DeferMediaLoad` visibility bugs.
- `audio.connectTraces` and `audio.lastConnectError`: copy bounded sanitized values from `audioEngine` into JSON and render a concise `### Recent Radio Connect Traces` Markdown section before `### Raw Diagnostic Payload (JSON)` when present.
- `probeRadioStream(streamUrl, options = {})`:
  - Options: `{ timeoutMs = 5000, fetchImpl = globalThis.fetch, includeRangeProbe = true }`.
  - Runs up to three bounded, read-only probes with `AbortController`:
    1. `cors`: `GET` with `mode: 'cors'`.
    2. `noCors`: `GET` with `mode: 'no-cors'`.
    3. `rangeCors` (when `includeRangeProbe` is `true`): `GET` with `mode: 'cors'` and header `Range: bytes=0-`.
  - Immediately calls `reader.cancel()` after reading the first chunk so live streams never stay open.
  - Returns `{ probedAt, cors, noCors, rangeCors }` where each probe result contains only `{ status, type, contentType, cacheControl, ttfbMs, firstChunkBytes, firstChunkMs, errorName, errorMessage }`. Never records authorization headers, query strings, or response body bytes.

**TDD Steps:**
- [ ] Update existing strict assertions in `test/utils/diagnostics.test.js`:
  - `#L391-L398` (`assert.deepEqual` on `diagWithAudio.audio.activeAudio`) to include `preload`, `currentTime`, `bufferedRanges`, and `bufferedEndSec`.
  - `#L406-L435` (`Audio Pipeline` Markdown row test) to assert `Deck: radioAudio` when `isUsingRadioFallback: true`.
- [ ] Add failing unit tests in `test/utils/diagnostics.test.js`:
  - `activeDeck` equals `'radioAudio'` during fallback and `activePlayer` otherwise; Markdown never prints `Player: A` for `radioAudio`.
  - `app.visibilityState` and `app.documentHidden` are captured accurately when `document` is defined and default safely in Node.
  - `audio.connectTraces` and `audio.lastConnectError` appear in both JSON and Markdown summary before `Raw Diagnostic Payload`.
  - `probeRadioStream()` with injected `fetchImpl`:
    - Records `status`, `type`, `contentType`, `cacheControl`, `ttfbMs`, `firstChunkBytes`, `firstChunkMs`, and cancels the stream reader after the first chunk.
    - Handles `no-cors` opaque response (`type: 'opaque'`, `status: 0`).
    - Handles timeout abort cleanly (`errorName: 'AbortError'`).
    - Omits `rangeCors` when `includeRangeProbe: false`.
    - Never leaks query parameters or response body text.
- [ ] Run `node --test test/utils/diagnostics.test.js` and verify new tests fail (`[FAIL]`).
- [ ] Implement the changes in `src/utils/diagnostics.js`.
- [ ] Run `node --test test/utils/diagnostics.test.js` and verify all tests pass (`[PASS]`).

**Visual Verification:** Exempt (`Visual verification: exempt (non-visual diagnostics utility change)`).

---

## Slice 3: UI Timeout vs Offline Labeling & On-Demand Stream Probe

**Dependencies:** Slice 1 (`lastConnectError`) and Slice 2 (`probeRadioStream`).

**Visual Verification (Mandatory per `GEMINI.md`):**
- Before editing `src/ui/stage.js` or `src/ui/components/feedback-modal.js`, run:
  ```bash
  node scripts/capture-visual.js --feature=radio-diagnostics --phase=before
  ```
- After implementing Slice 3, run:
  ```bash
  node scripts/capture-visual.js --feature=radio-diagnostics --phase=after
  ```
- Preserve both sets under `./docs/artifacts/visual/radio-diagnostics/` and cite `[BEFORE]` and `[AFTER]` repository-relative PNG paths in the commit description.

### Slice 3a: `src/ui/stage.js` Timeout vs Offline Status

**Files:**
- Modify: `src/ui/stage.js` (`#L548-L583`, `#L622-L629`)
- Test: `test/ui/stage.test.js`

**TDD Steps:**
- [ ] Add failing unit tests in `test/ui/stage.test.js`:
  - When `streamState === 'error'` and `audioEngine.lastConnectError?.kind === 'timeout'`, status line renders `▲` and `[TIMED OUT]` (not `[OFFLINE]`), and transitioning to `error` emits toast `[CONNECT TIMED OUT]`.
  - When `streamState === 'error'` and `lastConnectError?.kind` is `'media'`, `'network'`, or absent, existing `✖`, `[OFFLINE]`, and `[STREAM OFFLINE]` behavior is preserved.
- [ ] Run `node --test test/ui/stage.test.js` and verify new tests fail (`[FAIL]`).
- [ ] Update `renderRadioStatusLine(streamState, isPlaying, bitrate, lastConnectError)` (`#L548-L583`) and `syncState()` (`#L622-L629`) in `src/ui/stage.js`. Use `var(--accent-amber)` for `[TIMED OUT]` (`▲`) and keep `var(--accent-rose)` for `[OFFLINE]` (`✖`).
- [ ] Run `node --test test/ui/stage.test.js` and verify all tests pass (`[PASS]`).

### Slice 3b: `src/ui/components/feedback-modal.js` On-Demand Stream Probe

**Files:**
- Modify: `src/ui/components/feedback-modal.js` (`#L7-L23`, `#L79-L118`, `#L147-L233`, `#L263-L268`)
- Test: `test/ui/feedback-modal.test.js`

**Design Decision — Manual Button vs Auto-Probe on Modal Open:**
- **Chosen approach:** Explicit **"Run Stream Probe"** button (`#btn-probe-stream`) instead of auto-probing on modal open.
- **Rationale:** Opening Diagnostics should stay instantaneous and zero-network (safe on metered connections and offline/stuck states), avoid adding parallel traffic against a stream that is already hanging when the user only wants to copy `connectTraces`, and keep probe behavior deterministically testable.
- Accept optional `probeStream = probeRadioStream` dependency in `createFeedbackModal(deps)`.
- Show/enable `#btn-probe-stream` when `audioEngine?.isRadio && audioEngine?.currentStation?.streamUrl && (typeof navigator === 'undefined' || navigator.onLine !== false)`.
- On click: disable button with `[PROBING...]`, run `probeStream(streamUrl)`, store result in `cachedDiagnostics.radioProbe` (ensuring `Copy Report`, `Export JSON`, and the GitHub Issue link all include it), update `#feedback-probe-status` with dual-coded summary text (`[PASS]`, `[WARN]`, or `[FAIL]`), and re-enable the button.

**TDD Steps:**
- [ ] Add failing unit tests in `test/ui/feedback-modal.test.js`:
  - `#btn-probe-stream` is hidden or disabled when not on radio or when offline.
  - Clicking `#btn-probe-stream` invokes injected `probeStream`, displays dual-coded summary status in `#feedback-probe-status`, and includes `radioProbe` in the copied Markdown / JSON output.
  - Probe rejection displays `[FAIL]` in `#feedback-probe-status` and re-enables the button.
- [ ] Run `node --test test/ui/feedback-modal.test.js` and verify new tests fail (`[FAIL]`).
- [ ] Implement `#btn-probe-stream` and `#feedback-probe-status` in `src/ui/components/feedback-modal.js` (also adding it to the `Tab` focus-trap selector automatically via existing `button` query at `#L285`).
- [ ] Run `node --test test/ui/feedback-modal.test.js` and verify all tests pass (`[PASS]`).

---

## Slice 4: Catalog Metadata Accuracy (`bbc_world_service`)

**Files:**
- Modify: `src/radio/stations.js` (`#L505-L518`, specifically `#L512`)
- Test: `test/radio/stations.test.js`

**TDD Steps:**
- [ ] Add failing assertion in `test/radio/stations.test.js` verifying `CURATED_STATIONS.find((s) => s.id === 'bbc_world_service').bitrate === '56 kbps'`.
- [ ] Run `node --test test/radio/stations.test.js` and verify it fails (`[FAIL]`).
- [ ] Update `bitrate: '128 kbps'` -> `bitrate: '56 kbps'` at `src/radio/stations.js#L512`.
- [ ] Run `node --test test/radio/stations.test.js` and verify it passes (`[PASS]`).

**Visual Verification:** Exempt (`Visual verification: exempt (non-visual radio station catalog metadata change)`).

---

## Full Verification & Commit Hygiene

- [ ] Run the full test suite sequentially (no concurrent Chrome E2E sessions):
  ```bash
  node --test
  ```
  Confirm `test/hygiene.test.js` passes with zero prohibited strings or corporate metadata.
- [ ] Review each atomic slice with an expert subagent before committing.
- [ ] Keep commits atomic and single-purpose (one commit per slice or Slice 3a/3b separately).
- [ ] Use public author identity: `Varun Khaneja <git.bin@khaneja.org>`.
- [ ] Omit internal tracking tags, private issue links, and local filesystem paths from commit messages.
- [ ] Include either `Visual verification: exempt (non-visual <scope> change)` (Slices 1, 2, 4) or dual-coded `[BEFORE]` / `[AFTER]` repository-relative screenshot references under `./docs/artifacts/visual/radio-diagnostics/` (Slice 3).
- [ ] Note: local `.git/hooks/post-commit` automatically pushes `main` to `github-aawc` on commit (use `LOCALJAM_NO_PUSH=1` only if holding commits locally).
