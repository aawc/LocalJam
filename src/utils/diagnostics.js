/**
 * LocalJam - PWA Diagnostic State Collector & Report Generator
 * Captures comprehensive browser, Service Worker, storage, audio engine,
 * and playback telemetry to assist with troubleshooting and issue diagnosis.
 */

import { APP_VERSION } from '../version.js';
import { db as defaultDb } from '../storage/db.js';
import { audioEngine as defaultAudioEngine } from '../player/audio-engine.js';
import { queueManager as defaultQueueManager } from '../player/queue.js';
import { equalizer as defaultEqualizer } from '../player/equalizer.js';
import { audioVisualizer as defaultVisualizer } from '../visualizer/visualizer.js';
import {
  recordDiagnosticError,
  getDiagnosticErrors,
  clearDiagnosticErrors
} from './diagnostic-log.js';

export { recordDiagnosticError, getDiagnosticErrors, clearDiagnosticErrors };

const MAX_CONNECT_TRACES = 10;

const TRACE_KEYS = [
  'stage',
  'deck',
  'crossOrigin',
  'preload',
  'loadstartMs',
  'progressCount',
  'firstProgressMs',
  'lastProgressMs',
  'suspendMs',
  'stalledMs',
  'waitingMs',
  'loadedmetadataMs',
  'loadeddataMs',
  'canplayMs',
  'playingMs',
  'errorMs',
  'elapsedMs',
  'outcome',
  'errorCode',
  'bufferedRanges',
  'bufferedEndSec'
];

/**
 * Strips query strings from any embedded URLs and bounds text length.
 * @param {unknown} value
 * @param {number} [maxLen=200]
 * @returns {string}
 */
function sanitizeText(value, maxLen = 200) {
  if (value == null) return '';
  return String(value)
    .replace(/https?:\/\/[^\s?#]+(?:\?[^\s#]*)?/gi, (url) => url.replace(/\?.*$/, ''))
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .slice(0, maxLen);
}

/**
 * Returns a monotonic millisecond timestamp when available.
 * @returns {number}
 */
function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Converts a byte count into a human-readable size string.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!bytes || isNaN(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i] || 'B'}`;
}

/**
 * Detects the current PWA display mode.
 * @returns {'standalone'|'browser'|'minimal-ui'|'fullscreen'|'unknown'}
 */
export function detectDisplayMode() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'unknown';
  }
  if (window.matchMedia('(display-mode: standalone)').matches) {
    return 'standalone';
  }
  if (window.matchMedia('(display-mode: minimal-ui)').matches) {
    return 'minimal-ui';
  }
  if (window.matchMedia('(display-mode: fullscreen)').matches) {
    return 'fullscreen';
  }
  if (window.matchMedia('(display-mode: browser)').matches) {
    return 'browser';
  }
  if (navigator?.standalone) {
    return 'standalone';
  }
  return 'browser';
}

/**
 * Resolves the human-readable playback state from the audio engine without relying on
 * deprecated or nonexistent properties.
 * @param {object|null|undefined} audioEngine
 * @returns {'Connecting'|'Reconnecting'|'Buffering'|'Error'|'Playing'|'Paused'|'Stopped'}
 */
function resolvePlaybackState(audioEngine) {
  if (!audioEngine) return 'Stopped';
  if (audioEngine.isRadio) {
    switch (audioEngine.streamState) {
      case 'connecting':
        return 'Connecting';
      case 'reconnecting':
        return 'Reconnecting';
      case 'buffering':
        return 'Buffering';
      case 'error':
        return 'Error';
      default:
        break;
    }
    if (audioEngine.isPlaying) return 'Playing';
    if (!audioEngine._isStopped && audioEngine.currentStation) return 'Paused';
    return 'Stopped';
  }
  if (audioEngine.isPlaying) return 'Playing';
  if (!audioEngine._isStopped && audioEngine.currentTrack) return 'Paused';
  return 'Stopped';
}

/**
 * Extracts sanitized telemetry from the active HTMLAudioElement without exposing src/currentSrc.
 * @param {object|null|undefined} audioEngine
 * @returns {{
 *   readyState: number|null,
 *   networkState: number|null,
 *   paused: boolean|null,
 *   crossOrigin: string|null,
 *   preload: string|null,
 *   currentTime: number|null,
 *   bufferedRanges: number,
 *   bufferedEndSec: number|null,
 *   errorCode: number|null,
 *   errorMessage: string|null
 * }|null}
 */
function extractActiveAudioTelemetry(audioEngine) {
  if (typeof audioEngine?.getActiveAudio !== 'function') return null;
  const el = audioEngine.getActiveAudio();
  if (!el) return null;

  let bufferedRanges = 0;
  let bufferedEndSec = null;
  try {
    const buffered = el.buffered;
    const len = typeof buffered?.length === 'number' && Number.isFinite(buffered.length) && buffered.length >= 0
      ? Math.floor(buffered.length)
      : 0;
    bufferedRanges = len;
    if (len > 0 && typeof buffered.end === 'function') {
      const endVal = buffered.end(len - 1);
      if (typeof endVal === 'number' && Number.isFinite(endVal)) {
        bufferedEndSec = Number(endVal.toFixed(2));
      }
    }
  } catch (_) {}

  return {
    readyState: typeof el.readyState === 'number' ? el.readyState : null,
    networkState: typeof el.networkState === 'number' ? el.networkState : null,
    paused: typeof el.paused === 'boolean' ? el.paused : null,
    crossOrigin: el.crossOrigin ?? null,
    preload: el.preload ?? null,
    currentTime: typeof el.currentTime === 'number' && Number.isFinite(el.currentTime)
      ? Number(el.currentTime.toFixed(2))
      : null,
    bufferedRanges,
    bufferedEndSec,
    errorCode: typeof el.error?.code === 'number' ? el.error.code : null,
    errorMessage: el.error?.message ? sanitizeText(el.error.message, 200) : null
  };
}

/**
 * Copies and sanitizes bounded radio connect traces without leaking media URLs.
 * @param {unknown} traces
 * @returns {Array<object>}
 */
function sanitizeConnectTraces(traces) {
  if (!Array.isArray(traces)) return [];
  return traces
    .slice(-MAX_CONNECT_TRACES)
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => {
      const out = {};
      for (const key of TRACE_KEYS) {
        if (key in entry) {
          out[key] = entry[key] ?? null;
        }
      }
      out.errorMessage = entry.errorMessage ? sanitizeText(entry.errorMessage, 200) : null;
      return out;
    });
}

/**
 * Copies and sanitizes the last radio connect error summary.
 * @param {unknown} err
 * @returns {{ kind: string, name: string, message: string, timestamp: string|null }|null}
 */
function sanitizeConnectError(err) {
  if (!err || typeof err !== 'object') return null;
  return {
    kind: typeof err.kind === 'string' ? err.kind : 'unknown',
    name: typeof err.name === 'string' ? err.name : 'Error',
    message: err.message ? sanitizeText(err.message, 300) : '',
    timestamp: typeof err.timestamp === 'string' ? err.timestamp : null
  };
}

/**
 * Executes a single bounded HTTP stream probe and immediately cancels reading after the first chunk.
 * @param {string} streamUrl
 * @param {RequestInit} fetchInit
 * @param {{ fetchImpl: Function, timeoutMs: number }} opts
 * @returns {Promise<{
 *   status: number|null,
 *   type: string|null,
 *   contentType: string|null,
 *   cacheControl: string|null,
 *   ttfbMs: number|null,
 *   firstChunkBytes: number|null,
 *   firstChunkMs: number|null,
 *   errorName: string|null,
 *   errorMessage: string|null
 * }>}
 */
async function runSingleStreamProbe(streamUrl, fetchInit, { fetchImpl, timeoutMs }) {
  const result = {
    status: null,
    type: null,
    contentType: null,
    cacheControl: null,
    ttfbMs: null,
    firstChunkBytes: null,
    firstChunkMs: null,
    errorName: null,
    errorMessage: null
  };

  if (!streamUrl || typeof streamUrl !== 'string') {
    result.errorName = 'TypeError';
    result.errorMessage = 'Missing stream URL';
    return result;
  }
  if (typeof fetchImpl !== 'function') {
    result.errorName = 'TypeError';
    result.errorMessage = 'Fetch API is unavailable';
    return result;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const startMs = nowMs();
  let timerId = null;
  let reader = null;
  let readerCancelled = false;

  const cancelReader = async () => {
    if (!reader || readerCancelled) return;
    readerCancelled = true;
    try {
      if (typeof reader.cancel === 'function') {
        await reader.cancel();
      }
    } catch (_) {}
  };

  const timeoutPromise = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? new Promise((_, reject) => {
        timerId = setTimeout(() => {
          if (controller) {
            try {
              controller.abort();
            } catch (_) {}
          }
          const abortErr = new Error(`Probe timed out after ${timeoutMs}ms`);
          abortErr.name = 'AbortError';
          reject(abortErr);
        }, timeoutMs);
      })
    : null;

  const withTimeout = (promise) => (timeoutPromise ? Promise.race([promise, timeoutPromise]) : promise);

  try {
    const init = {
      ...fetchInit,
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {})
    };
    const response = await withTimeout(fetchImpl(streamUrl, init));
    result.ttfbMs = Math.max(0, Math.round(nowMs() - startMs));
    result.status = typeof response?.status === 'number' ? response.status : null;
    result.type = typeof response?.type === 'string' ? response.type : null;
    result.contentType = typeof response?.headers?.get === 'function'
      ? (response.headers.get('content-type') ?? null)
      : null;
    result.cacheControl = typeof response?.headers?.get === 'function'
      ? (response.headers.get('cache-control') ?? null)
      : null;

    if (response?.body && typeof response.body.getReader === 'function') {
      reader = response.body.getReader();
      const chunk = await withTimeout(reader.read());
      result.firstChunkMs = Math.max(0, Math.round(nowMs() - startMs));
      if (!chunk?.done && chunk?.value != null) {
        result.firstChunkBytes = typeof chunk.value.byteLength === 'number'
          ? chunk.value.byteLength
          : (typeof chunk.value.length === 'number' ? chunk.value.length : 0);
      } else {
        result.firstChunkBytes = 0;
      }
      await cancelReader();
    }
  } catch (err) {
    result.errorName = err?.name ? String(err.name) : 'Error';
    result.errorMessage = err?.message
      ? sanitizeText(err.message, 200)
      : sanitizeText(err || 'Probe failed', 200);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    await cancelReader();
  }

  return result;
}

/**
 * Probes a radio stream URL with CORS, no-cors, and optional Range CORS requests
 * to diagnose CORS headers, TTFB, opaque responses, and first-chunk delivery without
 * buffering the stream or leaking query parameters/response body bytes.
 *
 * @param {string} streamUrl
 * @param {{
 *   timeoutMs?: number,
 *   fetchImpl?: Function,
 *   includeRangeProbe?: boolean
 * }} [options]
 * @returns {Promise<{
 *   probedAt: string,
 *   cors: object,
 *   noCors: object,
 *   rangeCors: object|null
 * }>}
 */
export async function probeRadioStream(streamUrl, options = {}) {
  const {
    timeoutMs = 5000,
    fetchImpl = globalThis.fetch,
    includeRangeProbe = true
  } = options;

  const probeOpts = { fetchImpl, timeoutMs };
  const cors = await runSingleStreamProbe(streamUrl, { method: 'GET', mode: 'cors' }, probeOpts);
  const noCors = await runSingleStreamProbe(streamUrl, { method: 'GET', mode: 'no-cors' }, probeOpts);
  const rangeCors = includeRangeProbe !== false
    ? await runSingleStreamProbe(
        streamUrl,
        { method: 'GET', mode: 'cors', headers: { Range: 'bytes=0-' } },
        probeOpts
      )
    : null;

  return {
    probedAt: new Date().toISOString(),
    cors,
    noCors,
    rangeCors
  };
}

/**
 * Captures comprehensive PWA local state across storage, audio, Service Worker, and environment.
 *
 * @param {{
 *   db?: object,
 *   audioEngine?: object,
 *   queueManager?: object,
 *   equalizer?: object,
 *   visualizer?: object,
 *   radioProbe?: object|null
 * }} [deps]
 * @returns {Promise<object>}
 */
export async function captureDiagnostics(deps = {}) {
  const {
    db = defaultDb,
    audioEngine = defaultAudioEngine,
    queueManager = defaultQueueManager,
    equalizer = defaultEqualizer,
    visualizer = defaultVisualizer,
    radioProbe = null
  } = deps;

  const now = new Date();
  const result = {
    timestamp: now.toISOString(),
    localTime: now.toLocaleString(),
    app: {
      version: APP_VERSION,
      remoteVersion: typeof window !== 'undefined' ? (window.localjamRemoteVersionData?.version || null) : null,
      releaseDate: typeof window !== 'undefined' ? (window.localjamRemoteVersionData?.releaseDate || null) : null,
      isPwa: detectDisplayMode() === 'standalone',
      displayMode: detectDisplayMode(),
      online: typeof navigator !== 'undefined' ? Boolean(navigator.onLine) : true,
      visibilityState: typeof document !== 'undefined' && typeof document.visibilityState === 'string' ? document.visibilityState : 'unknown',
      documentHidden: typeof document !== 'undefined' ? Boolean(document.hidden) : false,
      url: typeof window !== 'undefined' && window.location ? (window.location.origin + window.location.pathname + window.location.hash) : 'localhost'
    },
    environment: {
      userAgent: typeof navigator !== 'undefined' ? (navigator.userAgent || 'unknown') : 'Node.js',
      platform: typeof navigator !== 'undefined' ? (navigator.platform || navigator.userAgentData?.platform || 'unknown') : 'unknown',
      language: typeof navigator !== 'undefined' ? (navigator.language || 'en') : 'en',
      screen: typeof window !== 'undefined' && window.screen ? `${window.screen.width}x${window.screen.height} (DPR ${window.devicePixelRatio || 1})` : 'headless',
      viewport: typeof window !== 'undefined' ? `${window.innerWidth || 0}x${window.innerHeight || 0}` : 'headless',
      touch: typeof navigator !== 'undefined' && navigator.maxTouchPoints ? navigator.maxTouchPoints > 0 : false,
      maxTouchPoints: typeof navigator !== 'undefined' ? (navigator.maxTouchPoints || 0) : 0
    },
    storage: {
      tier: typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' ? 'Tier 1 (FileSystemAccess API)' : 'Tier 2 (Session File Registry)',
      indexedDbSupported: typeof indexedDB !== 'undefined',
      quotaEstimate: null,
      storeCounts: {
        tracks: 0,
        missingTracks: 0,
        roots: 0,
        playlists: 0,
        favorites: 0,
        history: 0,
        stations: 0
      }
    },
    audio: {
      source: audioEngine?.isRadio ? 'Radio' : 'Local',
      playbackState: resolvePlaybackState(audioEngine),
      audioContextState: audioEngine?.audioCtx?.state || 'not_initialized',
      sampleRate: audioEngine?.audioCtx?.sampleRate || null,
      volume: typeof audioEngine?.volume === 'number' ? `${Math.round(audioEngine.volume * 100)}%` : '100%',
      muted: Boolean(audioEngine?.muted),
      isUsingRadioFallback: Boolean(audioEngine?.isUsingRadioFallback),
      activePlayer: audioEngine?.activePlayer || null,
      activeDeck: audioEngine?.isUsingRadioFallback ? 'radioAudio' : (audioEngine?.activePlayer || null),
      activeAudio: extractActiveAudioTelemetry(audioEngine),
      connectTraces: sanitizeConnectTraces(audioEngine?.connectTraces),
      lastConnectError: sanitizeConnectError(audioEngine?.lastConnectError),
      equalizer: {
        preset: equalizer?.currentPreset || 'Flat',
        isCustom: Array.isArray(equalizer?.gains) ? equalizer.gains.some((g) => g !== 0) : false,
        gains: Array.isArray(equalizer?.gains) ? [...equalizer.gains] : []
      },
      visualizer: {
        running: Boolean(visualizer?.isRunning),
        mode: visualizer?.mode || 'bars'
      },
      currentTrack: null,
      currentStation: null,
      queue: {
        size: queueManager?.tracks ? queueManager.tracks.length : 0,
        currentIndex: queueManager?.currentIndex ?? -1,
        shuffle: Boolean(queueManager?.shuffle),
        repeat: queueManager?.repeat || 'off'
      }
    },
    serviceWorker: {
      supported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
      controllerPresent: typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller),
      controllerState: typeof navigator !== 'undefined' ? (navigator.serviceWorker?.controller?.state || 'none') : 'none',
      registrationScope: null,
      activeWorkerState: null,
      waitingWorkerState: null,
      installingWorkerState: null,
      caches: []
    },
    notifications: {
      supported: typeof Notification !== 'undefined',
      permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
    },
    recentErrors: getDiagnosticErrors()
  };

  // 1. Storage Quota Estimation
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const estimate = await navigator.storage.estimate();
      const usage = estimate.usage || 0;
      const quota = estimate.quota || 0;
      const pct = quota > 0 ? ((usage / quota) * 100).toFixed(1) : '0';
      result.storage.quotaEstimate = {
        usageBytes: usage,
        quotaBytes: quota,
        usageFormatted: formatBytes(usage),
        quotaFormatted: formatBytes(quota),
        percentUsed: `${pct}%`
      };
    } catch (_) {}
  }

  // 2. IndexedDB Store Counts
  if (db) {
    try {
      if (typeof db.getAllTracks === 'function') {
        const tracks = (await db.getAllTracks()) || [];
        result.storage.storeCounts.tracks = tracks.length;
        result.storage.storeCounts.missingTracks = tracks.filter((t) => t.isMissing).length;
      }
    } catch (_) {}

    try {
      if (typeof db.getAllDirectoryHandles === 'function') {
        const roots = (await db.getAllDirectoryHandles()) || [];
        result.storage.storeCounts.roots = roots.length;
      } else if (typeof db.getRoots === 'function') {
        const roots = (await db.getRoots()) || [];
        result.storage.storeCounts.roots = roots.length;
      } else if (typeof db.getDirectoryHandles === 'function') {
        const roots = (await db.getDirectoryHandles()) || [];
        result.storage.storeCounts.roots = roots.length;
      }
    } catch (_) {}

    try {
      if (typeof db.getAllPlaylists === 'function') {
        const playlists = (await db.getAllPlaylists()) || [];
        result.storage.storeCounts.playlists = playlists.length;
      }
    } catch (_) {}

    try {
      if (typeof db.getFavorites === 'function') {
        const favs = (await db.getFavorites()) || [];
        result.storage.storeCounts.favorites = favs.length;
      }
    } catch (_) {}

    try {
      if (typeof db.getRecentHistory === 'function') {
        const hist = (await db.getRecentHistory(100)) || [];
        result.storage.storeCounts.history = hist.length;
      }
    } catch (_) {}

    try {
      if (typeof db.getStations === 'function') {
        const stations = (await db.getStations()) || [];
        result.storage.storeCounts.stations = stations.length;
      }
    } catch (_) {}
  }

  // 3. Current Track / Station Details
  if (audioEngine?.currentTrack) {
    const t = audioEngine.currentTrack;
    result.audio.currentTrack = {
      id: t.id || 'unknown',
      title: t.title || t.filename || 'Unknown Title',
      artist: t.artist || 'Unknown Artist',
      album: t.album || 'Unknown Album',
      durationSec: t.duration || 0,
      format: t.format || t.container || 'unknown'
    };
  }

  if (audioEngine?.currentStation) {
    const s = audioEngine.currentStation;
    result.audio.currentStation = {
      id: s.id || 'unknown',
      name: s.name || 'Unknown Station',
      genre: s.genre || 'unknown',
      bitrate: s.bitrate || 'unknown',
      streamState: audioEngine.streamState || 'idle',
      streamUrl: s.streamUrl ? s.streamUrl.replace(/\?.*$/, '') : 'unknown'
    };
  }

  // 4. Service Worker Details
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistration === 'function') {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        result.serviceWorker.registrationScope = reg.scope || null;
        result.serviceWorker.activeWorkerState = reg.active?.state || null;
        result.serviceWorker.waitingWorkerState = reg.waiting?.state || null;
        result.serviceWorker.installingWorkerState = reg.installing?.state || null;
      }
    } catch (_) {}
  }

  // 5. Cache Names
  if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
    try {
      result.serviceWorker.caches = (await caches.keys()) || [];
    } catch (_) {}
  }

  if (radioProbe && typeof radioProbe === 'object') {
    result.radioProbe = radioProbe;
  }

  return result;
}

/**
 * Formats a diagnostic payload into a clean Markdown report suitable for clipboard copying and issue creation.
 * @param {object} diag
 * @param {string} [userNotes=""]
 * @returns {string}
 */
export function formatDiagnosticsMarkdown(diag, userNotes = '') {
  if (!diag) return '# LocalJam Diagnostic Report\n\n[NO DATA AVAILABLE]';

  const notesSection = userNotes?.trim()
    ? `### User Feedback & Observations\n${userNotes.trim()}\n\n`
    : '';

  const quota = diag.storage?.quotaEstimate;
  const storageStr = quota
    ? `${quota.usageFormatted} / ${quota.quotaFormatted} (${quota.percentUsed})`
    : 'Not available';

  const swStatus = diag.serviceWorker?.controllerPresent
    ? `[ACTIVE] (State: ${diag.serviceWorker.controllerState || 'active'})`
    : (diag.serviceWorker?.supported ? '[INACTIVE / UNCONTROLLED]' : '[NOT SUPPORTED]');

  const nowPlaying = diag.audio?.source === 'Radio'
    ? (diag.audio?.currentStation?.name ? `Radio: ${diag.audio.currentStation.name} [${diag.audio.currentStation.streamState}]` : 'Radio: None')
    : (diag.audio?.currentTrack?.title ? `Track: ${diag.audio.currentTrack.title} (${diag.audio.currentTrack.artist})` : 'Track: None');

  const appVer = diag.app?.version || 'unknown';
  const remoteVer = diag.app?.remoteVersion || 'synced';

  const activeAudio = diag.audio?.activeAudio;
  const activeAudioSummary = activeAudio
    ? `readyState=${activeAudio.readyState ?? 'null'}, networkState=${activeAudio.networkState ?? 'null'}, paused=${activeAudio.paused ?? 'null'}, crossOrigin=${activeAudio.crossOrigin ?? 'null'}, preload=${activeAudio.preload ?? 'null'}, buffered=${activeAudio.bufferedRanges ?? 0}${activeAudio.bufferedEndSec != null ? `@${activeAudio.bufferedEndSec}s` : ''}${activeAudio.errorCode != null ? `, errorCode=${activeAudio.errorCode}` : ''}`
    : 'activeAudio=none';
  const activeDeck = diag.audio?.activeDeck || (diag.audio?.isUsingRadioFallback ? 'radioAudio' : (diag.audio?.activePlayer || 'none'));
  const audioPipelineStr = diag.audio?.isUsingRadioFallback
    ? `Deck: ${activeDeck}, Last A/B Deck: ${diag.audio?.activePlayer || 'none'}, Radio Fallback: Yes (${activeAudioSummary})`
    : `Deck: ${activeDeck}, Radio Fallback: No (${activeAudioSummary})`;

  const connectTraces = Array.isArray(diag.audio?.connectTraces) ? diag.audio.connectTraces : [];
  const lastConnectError = diag.audio?.lastConnectError || null;
  let connectTracesSection = '';
  if (lastConnectError || connectTraces.length > 0) {
    const traceLines = [];
    if (lastConnectError) {
      traceLines.push(`- **Last Connect Error:** \`[${lastConnectError.kind || 'unknown'}] ${lastConnectError.name || 'Error'}\`: ${lastConnectError.message || 'Unknown error'}${lastConnectError.timestamp ? ` (${lastConnectError.timestamp})` : ''}`);
    }
    for (const t of connectTraces) {
      traceLines.push(`- \`${t.stage || 'unknown'}\` (\`${t.deck || 'unknown'}\`): **${t.outcome || 'unknown'}** in \`${t.elapsedMs ?? '?'}ms\` (crossOrigin=\`${t.crossOrigin ?? 'null'}\`, preload=\`${t.preload ?? 'null'}\`, progress=\`${t.progressCount ?? 0}\`, buffered=\`${t.bufferedRanges ?? 0}\`${t.bufferedEndSec != null ? `/${t.bufferedEndSec}s` : ''}${t.errorCode != null ? `, errorCode=${t.errorCode}` : ''}${t.errorMessage ? `, error=${t.errorMessage}` : ''})`);
    }
    connectTracesSection = `### Recent Radio Connect Traces (${connectTraces.length})\n${traceLines.join('\n')}\n\n`;
  }

  let radioProbeSection = '';
  if (diag.radioProbe && typeof diag.radioProbe === 'object') {
    const probeRows = [];
    for (const [key, label] of [['cors', 'CORS'], ['noCors', 'no-cors'], ['rangeCors', 'Range CORS']]) {
      const p = diag.radioProbe[key];
      if (!p) continue;
      const outcomeStr = p.errorName
        ? `[ERROR] ${p.errorName}${p.errorMessage ? `: ${p.errorMessage}` : ''}`
        : `status=${p.status ?? 'null'}, type=${p.type ?? 'null'}, contentType=${p.contentType ?? 'null'}, cacheControl=${p.cacheControl ?? 'null'}, ttfbMs=${p.ttfbMs ?? 'null'}, firstChunkBytes=${p.firstChunkBytes ?? 'null'}, firstChunkMs=${p.firstChunkMs ?? 'null'}`;
      probeRows.push(`- **${label}:** \`${outcomeStr}\``);
    }
    if (probeRows.length > 0 || diag.radioProbe.probedAt) {
      radioProbeSection = `### Radio Stream Probe${diag.radioProbe.probedAt ? ` (${diag.radioProbe.probedAt})` : ''}\n${probeRows.join('\n')}\n\n`;
    }
  }

  return `## LocalJam Diagnostic Report
**Generated:** \`${diag.timestamp || new Date().toISOString()}\`  
**App Version (Local Bundle):** \`${appVer}\`  
**Remote Version (Deployed Origin):** \`${remoteVer}\`  
**Status:** \`[PASS]\` Diagnostics Captured  

${notesSection}### Summary Metrics
| Dimension | Status / Telemetry |
| :--- | :--- |
| **App Version (Local Bundle)** | \`${appVer}\` |
| **Remote Version (Deployed Origin)** | \`${remoteVer}\` |
| **PWA Display Mode** | \`${diag.app?.displayMode || 'browser'}\` (Online: \`${diag.app?.online ? 'Yes' : 'No'}\`) |
| **Storage Architecture** | \`${diag.storage?.tier || 'Tier 2'}\` |
| **Storage Usage** | \`${storageStr}\` |
| **Library Records** | \`${diag.storage?.storeCounts?.tracks ?? 0}\` tracks (\`${diag.storage?.storeCounts?.missingTracks ?? 0}\` missing), \`${diag.storage?.storeCounts?.playlists ?? 0}\` playlists |
| **Service Worker** | \`${swStatus}\` |
| **SW Caches** | \`${(diag.serviceWorker?.caches || []).join(', ') || 'None'}\` |
| **Audio Engine** | \`${diag.audio?.source || 'Local'}\` — \`${diag.audio?.playbackState || 'Stopped'}\` (AudioContext: \`${diag.audio?.audioContextState || 'idle'}\`) |
| **Audio Pipeline** | \`${audioPipelineStr}\` |
| **Now Playing** | \`${nowPlaying}\` |
| **Volume & EQ** | \`${diag.audio?.volume || '100%'}\` (Muted: \`${diag.audio?.muted ? 'Yes' : 'No'}\`, Preset: \`${diag.audio?.equalizer?.preset || 'Flat'}\`) |
| **Update Alerts** | \`${diag.notifications?.supported ? `[${(diag.notifications.permission || 'default').toUpperCase()}]` : '[NOT SUPPORTED]'}\` |
| **Browser / OS** | \`${diag.environment?.platform || 'unknown'}\` — \`${diag.environment?.screen || 'unknown'}\` |

### Environment Details
- **User Agent:** \`${diag.environment?.userAgent || 'unknown'}\`
- **Viewport:** \`${diag.environment?.viewport || 'unknown'}\` (Touch: \`${diag.environment?.touch ? 'Yes' : 'No'}\`)
- **Visibility:** \`${diag.app?.visibilityState || 'unknown'}\` (Hidden: \`${diag.app?.documentHidden ? 'Yes' : 'No'}\`)
- **Active URL:** \`${diag.app?.url || 'unknown'}\`

${connectTracesSection}${radioProbeSection}${diag.recentErrors && diag.recentErrors.length > 0 ? `### Recent Runtime Errors (${diag.recentErrors.length})\n` + diag.recentErrors.map(e => `- \`${e.timestamp}\`: **[${e.name}]** ${e.message}${e.context ? ` (${e.context})` : ''}`).join('\n') + '\n\n' : ''}### Raw Diagnostic Payload (JSON)
\`\`\`json
${JSON.stringify(diag, null, 2)}
\`\`\`
`;
}

/**
 * Serializes the diagnostics object into a formatted JSON string.
 * @param {object} diag
 * @returns {string}
 */
export function formatDiagnosticsJson(diag) {
  return JSON.stringify(diag, null, 2);
}
