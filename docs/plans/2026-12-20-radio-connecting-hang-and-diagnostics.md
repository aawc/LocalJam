# Radio Connecting Hang, Playback Lifecycle & Diagnostics Implementation Plan

**Goal:** Eliminate unbounded radio `'connecting'` hangs, premature `isPlaying: true` state reporting, `initWebAudio()` and deck-teardown race conditions, blind radio diagnostic telemetry, and stale Service Worker precache reloads across LocalJam.

**Architecture:** Extract a zero-dependency leaf log buffer (`src/utils/diagnostic-log.js`) to avoid circular ES module dependencies between `src/player/audio-engine.js` and `src/utils/diagnostics.js`; harden `AudioEngine` connection timeouts, deck teardown, Web Audio initialization locking, and radio stream EOF/stall recovery; expose accurate playback state and sanitized active `<audio>` telemetry in `src/utils/diagnostics.js`; align `src/ui/stage.js` transport control affordances during connecting/reconnecting; and force `{ cache: 'reload' }` during `sw.js` precaching.

**Baseline:** Commit `f863a00` (following `d48ba8c` / `v2026.12.147`), `node --test`: `[PASS]` 582/582 tests across 13 suites.

---

## 1. Verified Root Cause Summary

### 1.1 Unbounded `audio.play()` Hang in `'connecting'` (`src/player/audio-engine.js#L926-L929`, `#L983-L986`)
- **Mechanism:** In `d48ba8c` (`v2026.12.147`), the `'waiting'` listener (`src/player/audio-engine.js#L103-L114`) was tightened to fire only when `this.streamState === 'playing'` (preventing `startDeadSocketTimer()` from arming during `'connecting'`), and the `'error'` listener (`src/player/audio-engine.js#L155-L192`) intentionally returns early while `this._attemptingWebAudioRadio && !this.isUsingRadioFallback && this.radioAudio` (`#L172-L174`), relying exclusively on `await nextAudio.play()` rejecting to reach the `this.radioAudio` direct fallback. Neither `await nextAudio.play()` (`#L926-L929`) nor `await this.radioAudio.play()` (`#L983-L986`) has a connect timeout or a DOM `'error'` race.
- **Why it manifested:** If the browser leaves `nextAudio.play()` pending indefinitely during a CORS/network/AudioContext stall, emits a DOM `'error'` event on `nextAudio` without rejecting `play()`, or stalls on `radioAudio.play()`, `streamState` stays permanently pinned at `'connecting'` with neither fallback nor error recovery.
- **Objective Environment Observation:** Clean Linux Chrome 159 verification successfully played all three previously reported streams in `0.2s–1.9s`, meaning the exact macOS Chrome 162 / network stall trigger was not reproduced locally. This plan mitigates both sides deterministically:
  1. A bounded Web Audio connect timeout (`8000ms` default) raced against a DOM `'error'` listener recovers Web Audio / CORS stalls by tearing down `nextAudio` and falling back to `this.radioAudio`.
  2. A bounded direct connect timeout (`12000ms` default) prevents infinite `'connecting'` hangs on upstream network/proxy stalls and transitions cleanly to `streamState = 'error'`.
  3. Sanitized active `<audio>` telemetry (`readyState`, `networkState`, `paused`, `crossOrigin`, `errorCode`, `errorMessage`, `isUsingRadioFallback`) and runtime error logging capture exact failure evidence for any future user report.

### 1.2 Premature `isPlaying: true` and `togglePlay()` Re-entry Hazard (`src/player/audio-engine.js#L194-L199`, `#L847-L864`, `#L1148-L1154`)
- **Mechanism:** `playRadio()` (`src/player/audio-engine.js#L859-L863`) sets `this.streamState = 'connecting'` without resetting `this.isPlaying = false`. Additionally, the DOM `'play'` listener (`#L194-L199`) sets `this.isPlaying = true` immediately when `audio.play()` is invoked, before any audio frame buffers or decodes.
- **Why it manifested:** Users saw `[CONNECTING]` with zero audio while Diagnostics reported `Playing`, visualizers animated synthetically, and MediaSession advertised `'playing'`. Conversely, once `isPlaying` is truthfully `false` during `'connecting'`, `togglePlay()` (`#L1148-L1154`) checking only `if (this.isPlaying)` would invoke `this.play()` and launch a duplicate connect attempt instead of canceling.
- **How the fix eliminates it:** Reset `this.isPlaying = false` in `playRadio()`, suppress `this.isPlaying = true` in the DOM `'play'` listener while `this.isRadio && (this.streamState === 'connecting' || this.streamState === 'reconnecting')`, update `togglePlay()` to call `this.pause()` when canceling an in-flight radio connect/reconnect, and align `src/ui/stage.js#L630-L632` so the transport button reflects `⏸` (`aria-label="Pause"`) during connecting/reconnecting.

### 1.3 Deck Teardown, `initWebAudio()` Concurrency, and Radio Lifecycle Defects (`src/player/audio-engine.js`)
- **Teardown & stale-socket defects (`#L545-L563`, `#L905-L941`, `#L779-L784`, `#L987-L989`):**
  1. `_teardownAudioElement()` assigns `audio.src = ''` (`#L552`) before `removeAttribute('src')` (`#L557`), causing browsers to resolve `''` against `window.location.href` and queue spurious `MEDIA_ELEMENT_ERROR` events; it also removes `audio` from `_tearingDownAudios` synchronously in `finally` (`#L561`), before queued browser `'pause'`/`'error'` macrotasks execute.
  2. `executeStreamPlayback()` only calls `prevAudio.pause()` after `nextAudio.play()` resolves (`#L939-L941`), leaving the prior station's live HTTP stream socket open during connection and exposing Blink's identical-`src` stale-socket trap when returning to a previous station on the same deck.
  3. `playTrack()` (`#L779-L784`) does not clear `crossOrigin` before assigning a local `blob:` URL to a deck previously used for CORS radio.
  4. `pause()` (`#L1069-L1086`) and `stop()` (`#L1088-L1103`) do not reset `_attemptingWebAudioRadio = false`, and the stale-generation guard after `await this.radioAudio.play()` (`#L987-L989`) returns without tearing down `this.radioAudio`.
- **`initWebAudio()` concurrent initialization race (`#L481-L538`):** Global pointer/click unlock listeners (`src/main.js#L670-L677`) and `executeStreamPlayback()` (`#L902`) call `initWebAudio()` concurrently before `this.webAudioInitialized = true` (`#L534`) is set, allowing two `AudioContext` instances and colliding `createMediaElementSource()` calls.
- **Unhandled `'stalled'` and clean radio EOF (`#L97-L101`, `#L1243-L1253`):** Active radio streams have no `'stalled'` handler to enter `'buffering'` and arm the dead-socket timer; clean server-side TCP FIN emits `'ended'`, which routes into `handleTrackEnded()` -> `this.next()`, unexpectedly jumping to the next station instead of reconnecting.

### 1.4 Blind Radio Diagnostics & Broken `isPaused` Check (`src/utils/diagnostics.js`)
- **Mechanism:** `src/utils/diagnostics.js#L152` reads `audioEngine?.isPaused`, a property that does not exist on `AudioEngine`, so paused/connecting/error states misreport as `'Stopped'` or `'Playing'`. Neither `AudioEngine` errors/fallbacks/timeouts nor active `<audio>` media element states (`readyState`, `networkState`, `paused`, `crossOrigin`, `error`) are captured.
- **Circular-dependency check:** `src/utils/diagnostics.js#L9` imports `audioEngine` from `../player/audio-engine.js`. Importing `diagnostics.js` from `audio-engine.js` would create a circular ES module graph (`audio-engine.js` <-> `diagnostics.js`) and risk Temporal Dead Zone errors on module initialization. Extracting the ring buffer into a zero-dependency leaf module `src/utils/diagnostic-log.js` (re-exported by `src/utils/diagnostics.js`) guarantees a strictly acyclic DAG with zero breaking API changes.

### 1.5 Service Worker Precache HTTP Cache Hazard (`sw.js#L79-L85`)
- **Mechanism:** `sw.js#L82` calls `cache.addAll(APP_SHELL_ASSETS)` with bare relative URL strings, which obey the browser's default HTTP cache (GitHub Pages serves `Cache-Control: max-age=600`). When a new Service Worker installs within 10 minutes of a prior visit, `cache.addAll()` can populate the new versioned cache with stale pre-update `.js`/`.css` assets from the HTTP cache.
- **How the fix eliminates it:** Map each entry in `APP_SHELL_ASSETS` to `new Request(self.location?.href ? new URL(asset, self.location.href).href : asset, { cache: 'reload' })` before `cache.addAll(requests)`, forcing fresh origin fetches during SW install.

---

## 2. Visual Change Assessment

- **Modified UI file:** `src/ui/stage.js#L630-L632` (3-line transport control state alignment ONLY; zero CSS, layout, typography, theme, or modal edits).
- **Justification:** Once `AudioEngine` truthfully sets `isPlaying = false` while `streamState === 'connecting'`, leaving `src/ui/stage.js#L631-L632` (`playBtn.textContent = isPlaying ? '⏸' : '▶'`) untouched would display a Play icon (`▶`, `aria-label="Play"`) while Row 4 displays `▲ [CONNECTING]` and clicking it executes `togglePlay()` -> `pause()` (canceling connection), and would flicker `⏸ -> ▶ -> ⏸` on every station switch. Updating `stage.js#L630-L632` keeps the transport button synchronized 1-to-1 with `AudioEngine.togglePlay()`.
- **Mandatory Visual Verification:** Because `src/ui/stage.js` controls a UI transport element, Task 5 explicitly captures `[BEFORE]` and `[AFTER]` screenshots using `node scripts/capture-visual.js` under `./docs/artifacts/visual/radio-connecting-control/` for `desktop-1280x800` and `mobile-390x844` and cites them in the commit description.

---

## 3. Global Constraints & Review Focus

### Global Constraints
- **Test Runner:** Execute all unit/regression tests via `node --test` (and targeted `node --test <file>`); do not depend on `npm` on `$PATH`.
- **Zero Open Handles / Zero `setInterval`:** Every `setTimeout` added in `src/player/audio-engine.js` must invoke `timer.unref?.()` and be deterministically cleared on settle/cancel/pause/stop/destroy. Never introduce `setInterval` (enforced by `test/player/audio-engine.test.js#L1726-L1734`).
- **Existing Mock Compatibility:** Legacy unit tests (`test/player/audio-engine.test.js#L197-L457`, `test/radio/radio-navigation.test.js#L80-L102`) attach plain JS mock objects without `addEventListener`/`removeEventListener` and with no-op `removeAttribute: () => {}`. Guard all event listener calls and preserve `audio.src === ''` on non-DOM mocks without calling `audio.src = ''` on real `HTMLMediaElement` instances.
- **Public Repo Hygiene:** Zero absolute filesystem paths, corporate identifiers, or internal links in any repository file; verified by `node --test test/hygiene.test.js`.

### Review Focus (High-Risk Failure Modes Pinned to RED Tests)
1. **Web Audio `play()` stalls indefinitely without rejecting or emits DOM `'error'` without rejecting:** Must fall back to `this.radioAudio` immediately on DOM `'error'` and after `webAudioConnectTimeoutMs` on stall, recording a diagnostic entry and leaving zero leaked listeners or timers -> **Pinned in Task 2 RED**.
2. **Both Web Audio and `radioAudio` hang/timeout or fail:** Must abort after `directConnectTimeoutMs`, clear `connectTimer`, tear down `radioAudio`, record diagnostic error, and transition to `isPlaying = false`, `streamState = 'error'` -> **Pinned in Task 2 RED**.
3. **Rapid cancel (`pause()` / `togglePlay()` / `stop()` / station switch) while `_playWithConnectTimeout` is pending:** Must not leak `UnhandledPromiseRejection`, must not leave `radioAudio` playing after stale settlement, and must not corrupt the newer generation's deck -> **Pinned in Task 2 & Task 3 RED**.
4. **Async teardown macrotask + concurrent `initWebAudio()`:** Delayed `'pause'`/`'error'` macrotasks from `_teardownAudioElement` must be suppressed without swallowing events after element reuse, and concurrent `initWebAudio()` calls must construct exactly one `AudioContext` (while still allowing retry after failure) -> **Pinned in Task 3 RED**.
5. **Diagnostics circular import / inaccurate `playbackState` / raw `src` leak & SW stale precache:** Zero circular imports between `audio-engine.js` and `diagnostics.js`, accurate `'Connecting'`/`'Reconnecting'`/`'Buffering'`/`'Error'`/`'Paused'`/`'Stopped'` states without reading `isPaused`, no `blob:`/`src` URLs in `activeAudio`, and `Request.cache === 'reload'` in `sw.js` `install` -> **Pinned in Tasks 1, 4, and 6 RED**.

---

## 4. File Map & Task DAG

### File Inventory
| Action | Path | Responsibility | Companion Test |
| :--- | :--- | :--- | :--- |
| Create | `src/utils/diagnostic-log.js` | Zero-dependency error ring buffer (`recordDiagnosticError`, `getDiagnosticErrors`, `clearDiagnosticErrors`) | `test/utils/diagnostics.test.js` |
| Modify | `src/player/audio-engine.js` | Connect timeouts, instant error race, timer/teardown safety, `isPlaying`/`togglePlay()`, `initWebAudio()` lock, `'stalled'`/`'ended'` radio recovery, diagnostic logging | `test/player/audio-engine.test.js` |
| Modify | `src/utils/diagnostics.js` | Re-export log helpers, `resolvePlaybackState()`, sanitized `activeAudio`/`isUsingRadioFallback`/`activePlayer` telemetry and Markdown output | `test/utils/diagnostics.test.js` |
| Modify | `src/ui/stage.js` | Align `playBtn` glyph/`aria-label` to `⏸`/`Pause` during radio `connecting`/`reconnecting` | `test/ui/stage.test.js` |
| Modify | `sw.js` | Register `./src/utils/diagnostic-log.js` in `APP_SHELL_ASSETS`; use `Request(..., { cache: 'reload' })` in `install` | `test/pwa/pwa-assets.test.js` |

### Execution Dependency Graph
- **Wave 1 (Sequential Foundation):** Task 1 (`src/utils/diagnostic-log.js` + `src/utils/diagnostics.js` re-export)
- **Wave 2 (Parallelizable Disjoint Slices after Task 1):**
  - **Track A (Sequential):** Task 2 -> Task 3 (`src/player/audio-engine.js`) -> Task 5 (`src/ui/stage.js` + visual capture)
  - **Track B (Independent):** Task 4 (`src/utils/diagnostics.js`)
  - **Track C (Independent):** Task 6 (`sw.js`)
- **Wave 3 (Final Gate):** Task 7 (Full test suite, hygiene audit, headless Chrome live radio smoke test)

---

## 5. Bite-Sized TDD Task Checklist

### `[DONE]` Task 1: Extract Zero-Dependency Diagnostic Error Ring Buffer (Slice 3a)

**Files:**
- Create: `src/utils/diagnostic-log.js`
- Modify: `src/utils/diagnostics.js#L1-L53`
- Test: `test/utils/diagnostics.test.js`
- Verification Command: `node --test test/utils/diagnostics.test.js`

**Dependencies:** None (Wave 1 foundation).

**Interfaces:**
- Consumes: None (strictly zero static imports in `src/utils/diagnostic-log.js`).
- Produces (`src/utils/diagnostic-log.js`, re-exported unchanged from `src/utils/diagnostics.js`):
  - `MAX_ERROR_LOGS` (`25`)
  - `recordDiagnosticError(error, context = '') => void`
  - `getDiagnosticErrors() => Array<{ timestamp: string, message: string, name: string, stack: string|null, context: string|null }>`
  - `clearDiagnosticErrors() => void`

**Steps:**
- [x] **Audit:** Confirm all existing callers of `recordDiagnosticError`, `getDiagnosticErrors`, and `clearDiagnosticErrors` (`src/main.js#L22`, `test/utils/diagnostics.test.js#L13-L15`, `test/ui/shell.test.js#L12`).
- [x] **RED:** Add a test in `test/utils/diagnostics.test.js` verifying `src/utils/diagnostic-log.js` exports `recordDiagnosticError`, `getDiagnosticErrors`, and `clearDiagnosticErrors`, shares the exact same backing ring buffer as the re-exports from `src/utils/diagnostics.js`, and contains zero `import` statements (verifying acyclic dependency boundary). Run `node --test test/utils/diagnostics.test.js` and verify `[FAIL]`.
- [x] **GREEN:** Create `src/utils/diagnostic-log.js` containing `MAX_ERROR_LOGS`, `errorLogRingBuffer`, `recordDiagnosticError`, `getDiagnosticErrors`, and `clearDiagnosticErrors`. Update `src/utils/diagnostics.js#L14-L52` to import and re-export those three functions from `./diagnostic-log.js`.
- [x] **Verification:** Run `node --test test/utils/diagnostics.test.js test/ui/shell.test.js` and verify `[PASS]`.

---

### `[DONE]` Task 2: Bounded Radio Connect Timeouts, Instant Error Fallback & Timer Cleanup (Slice 1)

**Files:**
- Modify: `src/player/audio-engine.js#L1-L70`, `#L116-L125`, `#L201-L212`, `#L385-L410`, `#L847-L1019`, `#L1069-L1146`
- Test: `test/player/audio-engine.test.js`
- Verification Command: `node --test test/player/audio-engine.test.js test/radio/radio-navigation.test.js`

**Dependencies:** Task 1 (`recordDiagnosticError` from `../utils/diagnostic-log.js`).

**Interfaces:**
- Consumes: `recordDiagnosticError` from `src/utils/diagnostic-log.js`.
- Produces on `AudioEngine`:
  - `constructor(options = {})`: accepts optional `{ webAudioConnectTimeoutMs = 8000, directConnectTimeoutMs = 12000, audioContextResumeTimeoutMs = 750 }` (positive finite numbers override defaults; properties remain mutable for tests).
  - Fields: `this.connectTimer = null`, `this._cancelConnectAttempt = null`, `this._deckGenerations = new WeakMap()`.
  - `clearConnectTimer() => void`: clears `this.connectTimer` only (used on normal settle or `'playing'`; `'canplay'` intentionally keeps `connectTimer` armed until `'playing'` or `play()` settles so post-`canplay` hangs still time out).
  - `cancelConnectAttempt() => void`: invokes `this._cancelConnectAttempt()` (cleaning up temporary listeners, clearing `connectTimer`, and aborting any pending `_playWithConnectTimeout` without unhandled rejections).
  - `clearAllRadioTimers() => void`: calls `clearDeadSocketTimer()`, `clearReconnectTimer()`, `clearOnlineDebounceTimer()`, `clearConnectTimer()`, and `cancelConnectAttempt()`.
  - `_playWithConnectTimeout(audio, timeoutMs, gen, label) => Promise<void>`:
    - Calls `this.cancelConnectAttempt()` before arming a fresh attempt.
    - Guards listener attachment with `typeof audio.addEventListener === 'function'` and removal with `typeof audio.removeEventListener === 'function'` for plain-object mock compatibility.
    - Races `audio.play()` against:
      1. A generation-guarded `setTimeout(..., timeoutMs)` (stored in `this.connectTimer`, `.unref?.()` called) rejecting with `Error` (`name = 'TimeoutError'`).
      2. A temporary DOM `'error'` listener on `audio` (ignoring `_tearingDownAudios.has(audio)` and empty `src`) rejecting immediately with `Error` including `audio.error?.code` and `audio.error?.message`, so browsers emitting `'error'` during `_attemptingWebAudioRadio` without rejecting `play()` trigger fallback immediately instead of waiting `8000ms`.
      3. Temporary `'playing'` listener on `audio` (resolves race and clears `connectTimer`) guarded by `this.playbackGeneration === gen`; `'canplay'` does NOT clear `connectTimer`, preventing post-`canplay` hangs when `'playing'` never fires and `play()` stays pending.
      4. `cancelConnectAttempt()` (rejects with `Error` where `name = 'AbortError'`).
    - Unconditionally attaches `.then(onPlayResolve, onPlayReject)` to `Promise.resolve(playPromise)` so a late rejection from `audio.play()` after timeout, DOM `'error'`, or cancellation never becomes an `UnhandledPromiseRejection`.
    - Cleans up temporary listeners, `this.connectTimer`, and `this._cancelConnectAttempt` deterministically on every exit path (`finally`/shared `cleanup()`).
  - In `executeStreamPlayback(station, streamUrl, gen)`:
    - Stamps `this._deckGenerations.set(nextAudio, gen)` and uses `await this._playWithConnectTimeout(nextAudio, this.webAudioConnectTimeoutMs, gen, 'Web Audio radio')`.
    - On Web Audio timeout or error (when `this.playbackGeneration === gen`): calls `recordDiagnosticError(err, ...)`, sets `this.isUsingRadioFallback = true` (if `this.radioAudio`), tears down `nextAudio` with `{ clearCrossOrigin: true }`, and falls through to `this.radioAudio`.
    - Stamps `this._deckGenerations.set(this.radioAudio, gen)` and uses `await this._playWithConnectTimeout(this.radioAudio, this.directConnectTimeoutMs, gen, 'Direct radio fallback')`.
    - On `radioAudio` timeout or error (when `this.playbackGeneration === gen`): calls `recordDiagnosticError(fbErr, ...)` (when `fbErr?.name !== 'AbortError'`), resets `this.isUsingRadioFallback = false`, calls `this._teardownAudioElement(this.radioAudio)`, and rethrows so `playRadio()` sets `isPlaying = false` and `streamState = 'error'`.
    - On stale-generation exit (`this.playbackGeneration !== gen`) after `nextAudio` or `radioAudio` settles: tears down the element if and only if `this._deckGenerations.get(audio) === gen`.

**Steps:**
- [x] **Audit:** Inspect `test/player/audio-engine.test.js#L197-L457`, `#L516-L608` (`MockAudioElement`, `createMockClock`), `#L670-L704`, `#L900-L957`, and `#L1478-L1735`.
- [x] **RED:** Add failing unit tests in `test/player/audio-engine.test.js` (using short configurable timeouts such as `30ms`/`40ms` or `createMockClock()` and clearing diagnostic errors in test setup) covering:
  1. Web Audio `nextAudio.play()` hangs indefinitely -> after `webAudioConnectTimeoutMs`, `nextAudio` is torn down, diagnostic error is recorded, and playback falls back to `radioAudio` (`isUsingRadioFallback === true`, `streamState === 'playing'`, `connectTimer === null`).
  2. Web Audio `nextAudio.play()` stays pending while `nextAudio` emits DOM `'error'` -> falls back to `radioAudio` immediately (well before `webAudioConnectTimeoutMs`), cleans up temporary `'error'` listener, and records diagnostic error.
  3. Both Web Audio and `radioAudio.play()` hang indefinitely -> Web Audio times out to `radioAudio`, then `radioAudio` times out after `directConnectTimeoutMs`, tearing down `radioAudio`, recording both diagnostic errors, and transitioning to `isPlaying === false`, `streamState === 'error'`, `connectTimer === null`.
  4. Calling `pause()`, `stop()`, `playTrack()`, or a newer `playRadio()` while `_playWithConnectTimeout` is pending cancels `connectTimer` (`engine.connectTimer === null`), removes temporary listeners, and triggers zero unhandled promise rejections when the abandoned `play()` later rejects.
  5. Run `node --test test/player/audio-engine.test.js` and verify `[FAIL]`.
- [x] **GREEN:** Implement constructor timeout options, `clearConnectTimer()`, `cancelConnectAttempt()`, `_deckGenerations`, `_playWithConnectTimeout()`, `clearAllRadioTimers()` updates, `'playing'` `clearConnectTimer()` cleanup (leaving `connectTimer` armed across `'canplay'`), and `executeStreamPlayback()` timeout/error/fallback wiring in `src/player/audio-engine.js`.
- [x] **Verification:** Run `node --test test/player/audio-engine.test.js test/radio/radio-navigation.test.js` and verify `[PASS]` with prompt process exit (confirming zero leaked timers/handles).

---

### `[DONE]` Task 3: Accurate `isPlaying`, `togglePlay()`, `initWebAudio()` Lock, Deck Teardown & Radio Lifecycle (Slice 2)

**Files:**
- Modify: `src/player/audio-engine.js#L13-L70`, `#L97-L238`, `#L372-L383`, `#L418-L461`, `#L481-L563`, `#L663-L995`, `#L1069-L1154`, `#L1243-L1253`
- Test: `test/player/audio-engine.test.js` (including updating legacy assertion at `#L1571-L1615`)
- Verification Command: `node --test test/player/audio-engine.test.js test/radio/radio-navigation.test.js`

**Dependencies:** Task 2.

**Interfaces:**
- Consumes: `recordDiagnosticError` (`src/utils/diagnostic-log.js`), `_deckGenerations`, `clearAllRadioTimers()`, `_playWithConnectTimeout()` (Task 2).
- Produces / Enforces on `AudioEngine`:
  - `playRadio(station)`: resets `this.isPlaying = false` before `this.streamState = 'connecting'; this.notifyState();`.
  - DOM `'play'` listener (`#L194-L199`): returns early without setting `this.isPlaying = true` when `this.isRadio && (this.streamState === 'connecting' || this.streamState === 'reconnecting')`.
  - `togglePlay()` (`#L1148-L1154`): calls `this.pause()` when `this.isPlaying || (this.isRadio && (this.streamState === 'connecting' || this.streamState === 'reconnecting'))`; otherwise calls `this.play()`.
  - `pause()` (`#L1069-L1086`) and `stop()` (`#L1088-L1103`): set `this._attemptingWebAudioRadio = false`, increment `this.playbackGeneration` before `this.clearAllRadioTimers()`, and in `pause()` tear down active radio elements when `this.isRadio` (while keeping local `audio.src` intact for resume).
  - `_teardownAudioElement(audio, { clearCrossOrigin = false } = {})` (`#L545-L563`):
    - Tracks per-element teardown generation `this._teardownSeq = new WeakMap()` and pending cleanup timers `this._teardownTimers = new Map()`.
    - Adds `audio` to `this._tearingDownAudios`, pauses `audio`, optionally calls `audio.removeAttribute('crossorigin')` and resets `audio.crossOrigin = null`, calls `audio.removeAttribute('src')`, never assigns `audio.src = ''` on real `HTMLMediaElement` instances (only clears plain JS `audio.src = ''` when `!(typeof HTMLMediaElement !== 'undefined' && audio instanceof HTMLMediaElement) && audio.src`), and calls `audio.load()`.
    - Defers `this._tearingDownAudios.delete(audio)` to a `setTimeout(..., 0)` (with `.unref?.()`, guarded by `this._teardownSeq.get(audio) === seq`) so queued browser macrotasks from `pause()`/`load()` are suppressed.
    - Helper `_prepareAudioElementForLoad(audio)` clears any pending teardown timer, deletes `audio` from `this._tearingDownAudios`, and increments `this._teardownSeq` before assigning a new `src` in `playTrack()` and `executeStreamPlayback()`. `destroy()` clears all `_teardownTimers`.
  - Immediate `prevAudio` teardown in `executeStreamPlayback()`: switches `this.activePlayer = nextPlayer` and immediately calls `this._teardownAudioElement(prevAudio, { clearCrossOrigin: true })` (when `prevAudio && prevAudio !== nextAudio`) before configuring `nextAudio`.
  - `playTrack()` (`#L779-L784`): calls `_prepareAudioElementForLoad(nextAudio)`, clears `crossorigin` (`removeAttribute('crossorigin')` + `crossOrigin = null`), and stamps `this._deckGenerations.set(nextAudio, currentGen)` before assigning `nextAudio.src = mediaUrl`; if switching from radio (`wasRadio`), tears down `prevAudio` immediately.
  - `initWebAudio()` (`#L481-L538`) & `ensureAudioContextActive()`: constructs `AudioContext`, wires the entire Web Audio graph, and sets `this.webAudioInitialized = true` synchronously with zero `await` before `webAudioInitialized = true` (preventing concurrent `AudioContext` duplication without a deadlocking promise lock), logging initialization failures via `recordDiagnosticError` so failed initialization remains retryable; initiates `audioCtx.resume()` synchronously via bounded `_resumeAudioContextBounded()` (`audioContextResumeTimeoutMs = 750` default, per-call `.unref?.()` timer tracked in `_resumeAudioCtxCancelers` so concurrent waiters settle independently and `destroy()` resolves all pending waiters) so suspended contexts never deadlock playback or prevent subsequent user-gesture retries.
  - DOM `'stalled'` listener (`initAudioElements()`): when `this.getActiveAudio() === audio && this.isRadio && this.isPlaying && this.streamState === 'playing'`, transitions `streamState = 'buffering'`, arms `this.startDeadSocketTimer()`, calls `recordDiagnosticError(...)`, and calls `this.notifyState()`.
  - Radio clean EOF (`'ended'` / `handleTrackEnded()`): when `this.isRadio`, never calls `this.next()`; when `this.currentStation && this.isPlaying && (this.streamState === 'playing' || this.streamState === 'buffering')`, records a diagnostic error and calls `this.reconnectRadioStream({ immediate: false })`.
  - Additional diagnostic logging: record errors on active non-teardown media `'error'` events (outside `_attemptingWebAudioRadio`), 20s dead-socket expiration (`startDeadSocketTimer()`), and exhausted reconnects (`reconnectRadioStream()` `#L429-L435`).

**Steps:**
- [x] **Audit:** Review `test/player/audio-engine.test.js#L1571-L1615` (`Switching between radioAudio fallback stations...`) and confirm line `#L1607` previously asserted `s.isPlaying === false` was never emitted during station switches (coupled to the old premature `isPlaying` bug).
- [x] **RED:** Add failing unit tests in `test/player/audio-engine.test.js` covering:
  1. `playRadio()` resets `isPlaying = false` on `'connecting'`, and DOM `'play'` fired while `streamState === 'connecting'` or `'reconnecting'` does NOT flip `isPlaying` to `true`.
  2. `togglePlay()` while `isRadio && (streamState === 'connecting' || streamState === 'reconnecting')` calls `pause()` (canceling connection to `streamState === 'idle'`, `isPlaying === false`, `_attemptingWebAudioRadio === false`) instead of launching a duplicate `playRadio()`.
  3. `_teardownAudioElement()` calls `removeAttribute('src')` + `load()` without invoking a `src = ''` setter on DOM-faithful elements, clears `crossorigin` when `{ clearCrossOrigin: true }`, and suppresses async macrotask `'pause'`/`'error'` events dispatched on `setTimeout(..., 0)` while allowing genuine events once the element is reused for a new load.
  4. `executeStreamPlayback()` immediately tears down `prevAudio` (clearing `src` and `crossOrigin`) before `nextAudio.play()` starts; `playTrack()` clears leftover `crossOrigin = 'anonymous'` before setting a `blob:` `src`; stale-gen settlement of `radioAudio.play()` tears down owned stale `radioAudio` while preserving `radioAudio` if reclaimed by a newer generation.
  5. Concurrent `Promise.all([engine.initWebAudio(), engine.initWebAudio()])` instantiates `AudioContext` exactly once; if `initWebAudio()` fails, `webAudioInitialized` remains `false` so a subsequent call succeeds.
  6. Active radio `'stalled'` event while `streamState === 'playing'` transitions to `'buffering'`, arms `deadSocketTimer`, and records a diagnostic error (and is ignored during `'connecting'`).
  7. Active radio `'ended'` event while `streamState === 'playing'` triggers `reconnectRadioStream()` and records a diagnostic error without invoking `next()`.
  8. Exhausted reconnects (`5` failed attempts) and dead-socket timeout record diagnostic errors in `getDiagnosticErrors()`.
  9. Update `test/player/audio-engine.test.js#L1571-L1615` to assert `streamState === 'idle'` is never emitted during station switch while `{ isPlaying: false, streamState: 'connecting' }` IS emitted before `{ isPlaying: true, streamState: 'playing' }`.
  10. Run `node --test test/player/audio-engine.test.js` and verify `[FAIL]`.
- [x] **GREEN:** Implement all Slice 2 changes in `src/player/audio-engine.js`.
- [x] **Verification:** Run `node --test test/player/audio-engine.test.js test/radio/radio-navigation.test.js` and verify `[PASS]`.

---

### `[DONE]` Task 4: Fix Diagnostics `playbackState` & Add Sanitized Active `<audio>` Telemetry (Slice 3b)

**Files:**
- Modify: `src/utils/diagnostics.js#L150-L174`, `#L274-L284`, `#L331-L366`
- Test: `test/utils/diagnostics.test.js`
- Verification Command: `node --test test/utils/diagnostics.test.js test/ui/feedback-modal.test.js`

**Dependencies:** Task 1 (disjoint file scope from Tasks 2, 3, 5, and 6).

**Interfaces:**
- Consumes: `audioEngine` fields (`isRadio`, `isPlaying`, `streamState`, `_isStopped`, `currentTrack`, `currentStation`, `isUsingRadioFallback`, `activePlayer`, `getActiveAudio()`).
- Produces (`src/utils/diagnostics.js`):
  - Internal helper `resolvePlaybackState(audioEngine)`:
    - Removes non-existent `audioEngine?.isPaused`.
    - Returns `'Stopped'` if `!audioEngine`.
    - For radio (`audioEngine.isRadio`): maps `streamState` `'connecting' -> 'Connecting'`, `'reconnecting' -> 'Reconnecting'`, `'buffering' -> 'Buffering'`, `'error' -> 'Error'`; else `audioEngine.isPlaying ? 'Playing' : (audioEngine._isStopped || !audioEngine.currentStation ? 'Stopped' : 'Paused')`.
    - For local (`!audioEngine.isRadio`): returns `audioEngine.isPlaying ? 'Playing' : (audioEngine._isStopped || !audioEngine.currentTrack ? 'Stopped' : 'Paused')`.
  - `captureDiagnostics(deps).audio` adds:
    - `isUsingRadioFallback: Boolean(audioEngine?.isUsingRadioFallback)`
    - `activePlayer: audioEngine?.activePlayer || null`
    - `activeAudio`: `null` if `getActiveAudio()` unavailable/null, else `{ readyState, networkState, paused, crossOrigin, errorCode, errorMessage }` (strictly omitting `src`/`currentSrc`; truncating `errorMessage` to 200 chars).
  - `formatDiagnosticsMarkdown(diag, userNotes)`:
    - Preserves all existing headings and table rows.
    - Adds an **Audio Pipeline** row in `### Summary Metrics` reporting `activePlayer`, `isUsingRadioFallback`, and `activeAudio` telemetry (`readyState`, `networkState`, `paused`, `crossOrigin`, and `errorCode` when non-null).

**Steps:**
- [x] **Audit:** Check `test/utils/diagnostics.test.js` and `test/ui/feedback-modal.test.js` (confirming `#metric-audio` displays `${source} • ${playbackState}` and GitHub issue body truncates before `### Raw Diagnostic Payload`).
- [x] **RED:** Add failing unit tests in `test/utils/diagnostics.test.js` asserting:
  1. `captureDiagnostics()` reports `'Connecting'`, `'Reconnecting'`, `'Buffering'`, `'Error'`, `'Playing'`, `'Paused'`, and `'Stopped'` accurately without relying on `isPaused` (specifically asserting radio `streamState: 'connecting'` reports `'Connecting'` even if `isPaused` is absent).
  2. `captureDiagnostics()` captures `isUsingRadioFallback`, `activePlayer`, and sanitized `activeAudio` (`readyState`, `networkState`, `paused`, `crossOrigin`, `errorCode`, `errorMessage`) from `audioEngine.getActiveAudio()` while never exposing `activeAudio.src` or `activeAudio.currentSrc`.
  3. `formatDiagnosticsMarkdown()` includes the Audio Pipeline telemetry (`activePlayer`, fallback flag, `readyState`, `networkState`, `paused`, `crossOrigin`, `errorCode`) in the Summary Metrics table before `### Raw Diagnostic Payload`.
  4. Run `node --test test/utils/diagnostics.test.js` and verify `[FAIL]`.
- [x] **GREEN:** Implement `resolvePlaybackState()`, sanitized `activeAudio` extraction, and Markdown summary row in `src/utils/diagnostics.js`.
- [x] **Verification:** Run `node --test test/utils/diagnostics.test.js test/ui/feedback-modal.test.js` and verify `[PASS]`.

---

### `[DONE]` Task 5: Align Stage Play/Pause Control During Radio Connecting/Reconnecting + Visual Verification

**Files:**
- Modify: `src/ui/stage.js#L630-L633`
- Test: `test/ui/stage.test.js`
- Visual Artifacts:
  - `./docs/artifacts/visual/radio-connecting-control/stage-idle-desktop-1280x800-before.png`
  - `./docs/artifacts/visual/radio-connecting-control/stage-idle-desktop-1280x800-after.png`
  - `./docs/artifacts/visual/radio-connecting-control/stage-idle-mobile-390x844-before.png`
  - `./docs/artifacts/visual/radio-connecting-control/stage-idle-mobile-390x844-after.png`
- Verification Command: `node --test test/ui/stage.test.js`

**Dependencies:** Task 3 (must match `AudioEngine.togglePlay()` semantics).

**Interfaces:**
- Consumes: `state.isRadio`, `state.isPlaying`, `state.streamState` emitted by `AudioEngine.notifyState()`.
- Produces (`src/ui/stage.js#L630-L633`):
  - `const showPauseControl = isPlaying || (isRadio && (streamState === 'connecting' || streamState === 'reconnecting'));`
  - `playBtn.textContent = showPauseControl ? '⏸' : '▶';`
  - `playBtn.setAttribute('aria-label', showPauseControl ? 'Pause' : 'Play');`

**Steps:**
- [x] **Visual Capture `[BEFORE]`:** Before editing `src/ui/stage.js`, run:
  `node scripts/capture-visual.js --feature=radio-connecting-control --phase=before --scope=stage --state=idle --viewport=all`
  and verify both `-before.png` files exist under `docs/artifacts/visual/radio-connecting-control/`.
- [x] **RED:** Add failing unit tests in `test/ui/stage.test.js` verifying that when `isRadio: true`, `isPlaying: false`, and `streamState: 'connecting'` (and `'reconnecting'`), `.btn-stage-play` renders `'⏸'` with `aria-label="Pause"`, while `streamState: 'idle'` and `'error'` with `isPlaying: false` render `'▶'` with `aria-label="Play"`. Run `node --test test/ui/stage.test.js` and verify `[FAIL]`.
- [x] **GREEN:** Update `src/ui/stage.js#L630-L633` with `showPauseControl`.
- [x] **Visual Capture `[AFTER]`:** Run:
  `node scripts/capture-visual.js --feature=radio-connecting-control --phase=after --scope=stage --state=idle --viewport=all`
  and inspect `[BEFORE]` vs `[AFTER]` PNGs to confirm zero unintended Stage layout regressions.
- [x] **Verification:** Run `node --test test/ui/stage.test.js` and verify `[PASS]`.

---

### `[DONE]` Task 6: Service Worker Precache Reload Hygiene & Asset Registration (Slice 4)

**Files:**
- Modify: `sw.js#L35-L85`
- Test: `test/pwa/pwa-assets.test.js`
- Verification Command: `node --test test/pwa/pwa-assets.test.js test/hygiene.test.js`

**Dependencies:** Task 1 (`src/utils/diagnostic-log.js` must exist on disk for `test/pwa/pwa-assets.test.js#L50-L56`). Disjoint from Tasks 2–5.

**Interfaces:**
- Consumes: `APP_SHELL_ASSETS` (including new entry `'./src/utils/diagnostic-log.js'`), `self.location?.href`, `Request`, `URL`.
- Produces (`sw.js#L79-L85`):
  - `install` listener maps each `asset` in `APP_SHELL_ASSETS` to `new Request(self.location?.href ? new URL(asset, self.location.href).href : asset, { cache: 'reload' })` and passes the resulting `Request[]` array to `cache.addAll(requests)`.
  - Preserves `CACHE_NAME = 'localjam-v2026.09.051'` (updated dynamically by release automation; checked by `test/pwa/pwa-assets.test.js#L43`).

**Steps:**
- [x] **Audit:** Inspect `sw.js#L35-L85` and `test/pwa/pwa-assets.test.js#L36-L75`, `#L198-L261`.
- [x] **RED:** Add failing test in `test/pwa/pwa-assets.test.js` executing `sw.js` in the isolated `new Function('self', 'caches', 'fetch', content)` harness with `mockSelf.location = { origin: 'https://example.github.io', href: 'https://example.github.io/LocalJam/sw.js' }`, triggering `listeners.install(...)`, and asserting:
  1. `APP_SHELL_ASSETS` includes `'./src/utils/diagnostic-log.js'`.
  2. `cache.addAll()` receives `Request` objects (one per asset in `APP_SHELL_ASSETS`), every `Request` has `req.cache === 'reload'`, and URLs resolve cleanly against `self.location.href`.
  3. Run `node --test test/pwa/pwa-assets.test.js` and verify `[FAIL]`.
- [x] **GREEN:** Add `'./src/utils/diagnostic-log.js'` to `APP_SHELL_ASSETS` and update the `install` listener in `sw.js#L79-L85` to build `Request(..., { cache: 'reload' })` entries.
- [x] **Verification:** Run `node --test test/pwa/pwa-assets.test.js test/hygiene.test.js` and verify `[PASS]`.

---

### `[DONE]` Task 7: Full Suite Verification, Hygiene Audit & Live Headless Chrome Radio E2E

**Files:** Read-only verification across all modified files.
**Dependencies:** Tasks 1–6 complete.

**Steps:**
- [x] Run full automated suite: `node --test` — must report `[PASS]` 100% (baseline 582 + all newly added tests, zero skipped/failed, prompt exit without open-handle hang).
- [x] Run repository hygiene check: `node --test test/hygiene.test.js` — `[PASS]`, plus confirm zero absolute local filesystem paths or prohibited strings in any modified/added file or plan doc.
- [x] Run real headless Chrome E2E verification against a local server serving LocalJam (using `--password-store=basic --use-mock-keychain` and desktop Chrome UA):
  - Verify CORS station (`soma_groove_salad`), non-CORS fallback station (`nts_radio_1`), station switching (verifying `prevAudio` teardown and zero `'idle'` clobber), cancel during connecting (`togglePlay()`), and `captureDiagnostics()` output (accurate `playbackState`, `activeAudio`, `isUsingRadioFallback`).
- [x] Verify `[BEFORE]` and `[AFTER]` visual artifacts exist under `./docs/artifacts/visual/radio-connecting-control/` and prepare atomic commit message citing root cause, fix, test output, and repository-relative visual artifact paths.
