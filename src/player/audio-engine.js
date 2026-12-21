/**
 * LocalJam - Production Audio Playback Engine
 * Hybrid HTMLAudioElement + Web Audio API pipeline with 10-band EQ, FFT Analyser,
 * Object URL lifecycle management, Media Session API, and CORS fallback for Radio.
 */

import { equalizer } from './equalizer.js';
import { queueManager } from './queue.js';
import { sessionRegistry } from '../storage/session-registry.js';
import { db } from '../storage/db.js';
import { CURATED_STATIONS } from '../radio/stations.js';
import { recordDiagnosticError } from '../utils/diagnostic-log.js';

export class AudioEngine {
  constructor(options = {}) {
    const {
      webAudioConnectTimeoutMs = 8000,
      directConnectTimeoutMs = 12000,
      audioContextResumeTimeoutMs = 750
    } = options || {};
    this.webAudioConnectTimeoutMs =
      Number.isFinite(webAudioConnectTimeoutMs) && webAudioConnectTimeoutMs > 0
        ? webAudioConnectTimeoutMs
        : 8000;
    this.directConnectTimeoutMs =
      Number.isFinite(directConnectTimeoutMs) && directConnectTimeoutMs > 0
        ? directConnectTimeoutMs
        : 12000;
    this.audioContextResumeTimeoutMs =
      Number.isFinite(audioContextResumeTimeoutMs) && audioContextResumeTimeoutMs > 0
        ? audioContextResumeTimeoutMs
        : 750;

    this.audioA = typeof Audio !== 'undefined' ? new Audio() : null;
    this.audioB = typeof Audio !== 'undefined' ? new Audio() : null;
    this.radioAudio = typeof Audio !== 'undefined' ? new Audio() : null;

    this.activePlayer = 'A'; // 'A' or 'B'
    this.currentTrack = null;
    this.currentStation = null;
    this.stationCatalog = Array.isArray(CURATED_STATIONS) ? [...CURATED_STATIONS] : [];
    this.isPlaying = false;
    this.isRadio = false;
    /** @type {'idle'|'connecting'|'buffering'|'reconnecting'|'playing'|'error'} */
    this.streamState = 'idle';
    this.deadSocketTimer = null;
    this.reconnectTimer = null;
    this.onlineDebounceTimer = null;
    this.connectTimer = null;
    this._cancelConnectAttempt = null;
    this.connectTraces = [];
    this.maxConnectTraces = 4;
    this.lastConnectError = null;
    this._deckGenerations = new WeakMap();
    this._teardownSeq = new WeakMap();
    this._teardownTimers = new Map();
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.playbackGeneration = 0;
    this.isUsingRadioFallback = false;
    this.volume = 0.8;
    this.muted = false;
    this.crossfadeSeconds = 0;
    this._savedTime = 0;
    this._savedDuration = 0;
    this._isStopped = false;
    this._userInitiatedPause = false;
    this._attemptingWebAudioRadio = false;
    this._tearingDownAudios = new Set();
    this._lastMediaSessionPlaybackState = null;
    this._onAudioCtxStateChange = null;
    this._onVisibilityChange = null;

    /** @type {AudioContext|null} */
    this.audioCtx = null;
    this.gainA = null;
    this.gainB = null;
    this.masterGain = null;
    /** @type {AnalyserNode|null} */
    this.analyser = null;
    this.sourceA = null;
    this.sourceB = null;
    this.webAudioInitialized = false;
    this._resumeAudioCtxCancelers = new Set();

    // Track active object URLs for memory leak protection
    this.activeObjectUrls = new Set();
    this.currentObjectUrl = null;

    /** @type {Set<Function>} */
    this.stateListeners = new Set();

    if (this.audioA && this.audioB && this.radioAudio) {
      this.initAudioElements();
    }
    this.initMediaSession();
    this.initWindowListeners();
  }

  initAudioElements() {
    [this.audioA, this.audioB, this.radioAudio].forEach((audio, idx) => {
      if (!audio) return;
      audio.preload = 'metadata';
      audio.playsInline = true;
      if (typeof audio.setAttribute === 'function') {
        audio.setAttribute('playsinline', '');
        audio.setAttribute('webkit-playsinline', '');
      }

      // Attach to document.body to ensure active document media lifecycle in mobile Chromium
      if (typeof document !== 'undefined' && typeof document.body?.appendChild === 'function' && !audio.parentNode) {
        if (audio.style) audio.style.display = 'none';
        try {
          document.body.appendChild(audio);
        } catch (_) {}
      }

      audio.addEventListener('timeupdate', () => {
        if (this.getActiveAudio() === audio) {
          this.notifyState();
          this.syncMediaSessionPosition();
        }
      });

      audio.addEventListener('ended', () => {
        if (this.getActiveAudio() === audio) {
          if (this._tearingDownAudios.has(audio)) {
            return;
          }
          this.handleTrackEnded();
        }
      });

      audio.addEventListener('waiting', () => {
        if (this._tearingDownAudios.has(audio)) {
          return;
        }
        if (
          this.getActiveAudio() === audio &&
          this.isRadio &&
          this.isPlaying &&
          this.streamState === 'playing'
        ) {
          this.streamState = 'buffering';
          this.startDeadSocketTimer();
          this.notifyState();
        }
      });

      audio.addEventListener('stalled', () => {
        if (this._tearingDownAudios.has(audio)) {
          return;
        }
        if (
          this.getActiveAudio() === audio &&
          this.isRadio &&
          this.isPlaying &&
          this.streamState === 'playing'
        ) {
          this.streamState = 'buffering';
          this.startDeadSocketTimer();
          recordDiagnosticError(new Error('Radio stream stalled'), 'AudioEngine:stalled');
          this.notifyState();
        }
      });

      audio.addEventListener('canplay', () => {
        if (this.getActiveAudio() === audio && this.isRadio) {
          this.clearDeadSocketTimer();
          this.reconnectAttempts = 0;
          if (this.isPlaying) {
            this.streamState = 'playing';
          }
          this.notifyState();
        }
      });

      const handleDurationUpdate = () => {
        if (this.getActiveAudio() !== audio || this.isRadio) return;

        const targetTrack = this.currentTrack;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          if (targetTrack && (!targetTrack.duration || !Number.isFinite(targetTrack.duration) || targetTrack.duration <= 0)) {
            targetTrack.duration = audio.duration;
            if (db && typeof db.putTrack === 'function') {
              db.putTrack(targetTrack).catch(() => {});
            }
          }
          this.notifyState();
          this.syncMediaSessionPosition();
        } else if ((audio.duration === Infinity || isNaN(audio.duration)) && targetTrack) {
          if (Number.isFinite(targetTrack.duration) && targetTrack.duration > 0) {
            this.notifyState();
            this.syncMediaSessionPosition();
          } else if (audio.src) {
            // Chromium Blob URL duration workaround: run an ISOLATED background probe
            // on an offscreen, muted Audio element. Never seek or mutate the active playback element!
            this.probeTrackDuration(audio.src, targetTrack);
          }
        }
      };

      audio.addEventListener('loadedmetadata', handleDurationUpdate);
      audio.addEventListener('durationchange', handleDurationUpdate);

      audio.addEventListener('error', () => {
        if (this.getActiveAudio() === audio) {
          if (this._tearingDownAudios.has(audio)) {
            return;
          }
          const docHref = typeof window !== 'undefined' ? (window.location?.href || '') : '';
          const hasAttrSrc = typeof audio.getAttribute === 'function' ? Boolean(audio.getAttribute('src')) : null;
          const hasPropSrc = Boolean(audio.src && audio.src !== docHref);
          const isEmptySrc =
            (hasAttrSrc === false && !hasPropSrc) ||
            (!hasPropSrc && this.streamState !== 'playing' && this.streamState !== 'buffering');
          if (isEmptySrc) {
            return;
          }
          const err = audio.error;
          const deckLabel = idx === 2 ? 'Radio' : idx === 0 ? 'Player A' : 'Player B';
          console.error(`[AudioEngine] ${deckLabel} error (code ${err?.code}): ${err?.message}`);
          if (this.isRadio) {
            if (this._attemptingWebAudioRadio && !this.isUsingRadioFallback && this.radioAudio) {
              return;
            }
            recordDiagnosticError(
              new Error(`${deckLabel} error (code ${err?.code ?? 'unknown'}): ${err?.message || 'MEDIA_ELEMENT_ERROR'}`),
              'AudioEngine:mediaError'
            );
            if (this.streamState === 'playing' || this.streamState === 'buffering') {
              this.reconnectRadioStream({ immediate: false });
            } else if (this.streamState === 'connecting') {
              if (this.isUsingRadioFallback || !this.radioAudio) {
                this.streamState = 'error';
                this.isPlaying = false;
                this.notifyState();
              }
            } else if (this.streamState !== 'reconnecting') {
              this.streamState = 'error';
              this.isPlaying = false;
              this.notifyState();
            }
          } else {
            recordDiagnosticError(
              new Error(`${deckLabel} error (code ${err?.code ?? 'unknown'}): ${err?.message || 'MEDIA_ELEMENT_ERROR'}`),
              'AudioEngine:mediaError'
            );
            this.notifyState();
          }
        }
      });

      audio.addEventListener('play', () => {
        if (this.getActiveAudio() === audio) {
          if (this.isRadio && (this.streamState === 'connecting' || this.streamState === 'reconnecting')) {
            return;
          }
          this.isPlaying = true;
          this.notifyState();
        }
      });

      audio.addEventListener('playing', () => {
        if (this.getActiveAudio() === audio) {
          this.isPlaying = true;
          this.lastConnectError = null;
          if (this.isRadio) {
            this.streamState = 'playing';
            this.clearDeadSocketTimer();
            this.clearConnectTimer();
            this.clearReconnectTimer();
            this.reconnectAttempts = 0;
          }
          this.notifyState();
        }
      });

      audio.addEventListener('pause', () => {
        if (this.getActiveAudio() === audio) {
          if (this._tearingDownAudios.has(audio)) {
            return;
          }
          if (this.isRadio && (this.streamState === 'connecting' || this.streamState === 'reconnecting')) {
            return;
          }
          const docHref = typeof window !== 'undefined' ? (window.location?.href || '') : '';
          if (
            this.isRadio &&
            typeof audio.getAttribute === 'function' &&
            !audio.getAttribute('src') &&
            (!audio.src || audio.src === docHref)
          ) {
            return;
          }
          this.isPlaying = false;
          if (this.isRadio && this.streamState !== 'error') {
            this.streamState = 'idle';
          }
          this.notifyState();
        }
      });
    });
  }

  /**
   * Probe true duration for files where Chromium Blob URL reports Infinity on initial load.
   * Runs strictly on an isolated, offscreen, muted Audio element so the active playback
   * head and audio stream are never mutated, seeked, or interrupted.
   * @param {string} src - Media URL to probe
   * @param {any} targetTrack - Target track record to populate with resolved duration
   */
  probeTrackDuration(src, targetTrack) {
    if (!src || !targetTrack) return;
    if (Number.isFinite(targetTrack.duration) && targetTrack.duration > 0) return;
    if (targetTrack._isProbingDuration) return;
    if (typeof Audio === 'undefined') return;

    targetTrack._isProbingDuration = true;
    try {
      const probe = new Audio();
      probe.muted = true;
      probe.preload = 'metadata';

      let resolved = false;
      let timer = null;
      const cleanup = () => {
        if (resolved) return;
        resolved = true;
        targetTrack._isProbingDuration = false;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        probe.removeEventListener('loadedmetadata', onLoaded);
        probe.removeEventListener('seeked', onSeeked);
        probe.removeEventListener('error', onError);
        probe.src = '';
        if (typeof probe.load === 'function') probe.load();
      };

      const finishWithDuration = (dur) => {
        cleanup();
        if (Number.isFinite(dur) && dur > 0) {
          if (!targetTrack.duration || targetTrack.duration <= 0) {
            targetTrack.duration = dur;
            if (db && typeof db.putTrack === 'function') {
              db.putTrack(targetTrack).catch(() => {});
            }
          }
          if (this.currentTrack && this.currentTrack.id === targetTrack.id) {
            this.notifyState();
            this.syncMediaSessionPosition();
          }
        }
      };

      const onSeeked = () => {
        finishWithDuration(probe.duration);
      };

      const onLoaded = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          finishWithDuration(probe.duration);
        } else {
          probe.addEventListener('seeked', onSeeked, { once: true });
          try {
            probe.currentTime = 1e101;
          } catch (_) {
            cleanup();
          }
        }
      };

      const onError = () => cleanup();

      probe.addEventListener('loadedmetadata', onLoaded, { once: true });
      probe.addEventListener('error', onError, { once: true });
      probe.src = src;

      timer = setTimeout(() => cleanup(), 10000);
      if (typeof timer?.unref === 'function') {
        timer.unref();
      }
    } catch (_) {
      targetTrack._isProbingDuration = false;
    }
  }

  initWindowListeners() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;

    this._onWindowOffline = () => {
      if (this.isRadio && this.isPlaying) {
        this.streamState = 'buffering';
        this.clearDeadSocketTimer();
        this.clearReconnectTimer();
        this.clearOnlineDebounceTimer();
        this.notifyState();
      }
    };

    this._onWindowOnline = () => {
      if (!this.isRadio || !this.isPlaying || this.streamState === 'error') {
        return;
      }
      this.clearOnlineDebounceTimer();
      this.onlineDebounceTimer = setTimeout(() => {
        if (this.isRadio && this.isPlaying && this.streamState !== 'error') {
          this.reconnectRadioStream({ force: true, immediate: true });
        }
      }, 800);
      if (typeof this.onlineDebounceTimer?.unref === 'function') {
        this.onlineDebounceTimer.unref();
      }
    };

    this._onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        if (this.isPlaying) {
          this.ensureAudioContextActive().catch(() => {});
          const audio = this.getActiveAudio();
          if (audio && audio.paused && !this.isRadio) {
            audio.play().catch(() => {});
          }
        }
      }
    };

    window.addEventListener('offline', this._onWindowOffline);
    window.addEventListener('online', this._onWindowOnline);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
  }

  startDeadSocketTimer() {
    this.clearDeadSocketTimer();
    this.deadSocketTimer = setTimeout(() => {
      if (this.isRadio && this.isPlaying && this.streamState === 'buffering') {
        console.warn('[AudioEngine] Dead socket detected (buffered >20s). Reconnecting...');
        recordDiagnosticError(new Error('Dead socket detected (buffered >20s)'), 'AudioEngine:deadSocket');
        this.reconnectRadioStream({ immediate: true });
      }
    }, 20000);
    if (typeof this.deadSocketTimer?.unref === 'function') {
      this.deadSocketTimer.unref();
    }
  }

  clearDeadSocketTimer() {
    if (this.deadSocketTimer) {
      clearTimeout(this.deadSocketTimer);
      this.deadSocketTimer = null;
    }
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  clearOnlineDebounceTimer() {
    if (this.onlineDebounceTimer) {
      clearTimeout(this.onlineDebounceTimer);
      this.onlineDebounceTimer = null;
    }
  }

  clearConnectTimer() {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  cancelConnectAttempt() {
    const cancel = this._cancelConnectAttempt;
    this._cancelConnectAttempt = null;
    this.clearConnectTimer();
    if (typeof cancel === 'function') {
      cancel();
    }
  }

  clearAllRadioTimers() {
    this.clearDeadSocketTimer();
    this.clearReconnectTimer();
    this.clearOnlineDebounceTimer();
    this.clearConnectTimer();
    this.cancelConnectAttempt();
  }

  getRetryStreamUrl(url, timestamp = Date.now()) {
    if (!url) return '';
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}_lj_retry=${timestamp}`;
  }

  async reconnectRadioStream({ force = false, immediate = false } = {}) {
    if (!this.isRadio || !this.currentStation) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.streamState = 'buffering';
      this.clearDeadSocketTimer();
      this.clearReconnectTimer();
      this.notifyState();
      return;
    }

    if (this.reconnectAttempts >= this.maxReconnectAttempts && !force) {
      recordDiagnosticError(
        new Error(`Radio reconnect exhausted after ${this.maxReconnectAttempts} attempts`),
        'AudioEngine:reconnectExhausted'
      );
      this.streamState = 'error';
      this.isPlaying = false;
      this.clearAllRadioTimers();
      this.notifyState();
      return;
    }

    this.reconnectAttempts++;
    this.streamState = 'reconnecting';
    this.notifyState();

    const delay = immediate ? 0 : Math.min(16000, 1000 * Math.pow(2, this.reconnectAttempts - 1));
    this.clearReconnectTimer();
    this.cancelConnectAttempt();

    const currentGen = ++this.playbackGeneration;
    this._attemptingWebAudioRadio = false;
    this.reconnectTimer = setTimeout(async () => {
      if (this.playbackGeneration !== currentGen || !this.isPlaying || !this.isRadio) return;
      const baseStreamUrl = this.currentStation.streamUrl || this.currentStation.url;
      const retryUrl = this.getRetryStreamUrl(baseStreamUrl);
      try {
        await this.executeStreamPlayback(this.currentStation, retryUrl, currentGen);
      } catch (_) {
        if (this.playbackGeneration === currentGen && this.isPlaying && this.isRadio) {
          this.reconnectRadioStream({ immediate: false });
        }
      }
    }, delay);
    if (typeof this.reconnectTimer?.unref === 'function') {
      this.reconnectTimer.unref();
    }
  }

  unlock() {
    this.ensureAudioContextActive().catch(() => {});
  }

  _resumeAudioContextBounded() {
    if (!this.audioCtx || this.audioCtx.state !== 'suspended') {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        this._resumeAudioCtxCancelers.delete(finish);
        resolve();
      };

      this._resumeAudioCtxCancelers.add(finish);
      timer = setTimeout(finish, this.audioContextResumeTimeoutMs);
      if (typeof timer?.unref === 'function') {
        timer.unref();
      }

      let resumePromise;
      try {
        resumePromise = this.audioCtx.resume();
      } catch (err) {
        console.warn(`[AudioEngine] AudioContext resume warning: ${err?.message}`);
        finish();
        return;
      }

      Promise.resolve(resumePromise).then(
        finish,
        (err) => {
          if (!settled) {
            console.warn(`[AudioEngine] AudioContext resume warning: ${err?.message}`);
          }
          finish();
        }
      );
    });
  }

  async ensureAudioContextActive() {
    if (!this.webAudioInitialized) {
      await this.initWebAudio();
    } else if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this._resumeAudioContextBounded();
    }
    return this.audioCtx;
  }

  async initWebAudio() {
    if (!this.webAudioInitialized) {
      try {
        const AudioContextClass = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
        if (!AudioContextClass) return;

        // latencyHint: 'playback' configures Android AAudio into power-saving mode,
        // sustaining the audio thread during screen-off / background lock (Chromium bug 40779448 / 1231090)
        try {
          this.audioCtx = new AudioContextClass({ latencyHint: 'playback' });
        } catch (_) {
          this.audioCtx = new AudioContextClass();
        }
        if (typeof this.audioCtx.addEventListener === 'function') {
          this._onAudioCtxStateChange = () => {
            if (this.isPlaying && (this.audioCtx.state === 'suspended' || this.audioCtx.state === 'interrupted')) {
              this.audioCtx.resume().catch(() => {});
            }
          };
          this.audioCtx.addEventListener('statechange', this._onAudioCtxStateChange);
        }

        this.sourceA = this.audioCtx.createMediaElementSource(this.audioA);
        this.sourceB = this.audioCtx.createMediaElementSource(this.audioB);

        this.gainA = this.audioCtx.createGain();
        this.gainB = this.audioCtx.createGain();
        this.masterGain = this.audioCtx.createGain();

        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 2048;
        this.analyser.smoothingTimeConstant = 0.85;

        this.sourceA.connect(this.gainA);
        this.sourceB.connect(this.gainB);

        // Connect both gains to EQ input
        const preEqGain = this.audioCtx.createGain();
        this.gainA.connect(preEqGain);
        this.gainB.connect(preEqGain);

        equalizer.connect(this.audioCtx, preEqGain, this.masterGain);

        this.masterGain.connect(this.analyser);
        this.analyser.connect(this.audioCtx.destination);

        this.gainA.gain.value = 1;
        this.gainB.gain.value = 0;
        this.masterGain.gain.value = this.muted ? 0 : this.volume;

        this.webAudioInitialized = true;
      } catch (err) {
        recordDiagnosticError(err, 'AudioEngine:initWebAudio');
        console.error(`[AudioEngine] Web Audio initialization warning: ${err?.message}`);
        if (this.audioCtx && this.audioCtx.state === 'suspended' && typeof this.audioCtx.resume === 'function') {
          try {
            Promise.resolve(this.audioCtx.resume()).catch(() => {});
          } catch (_) {}
        }
        return;
      }
    }

    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this._resumeAudioContextBounded();
    }
  }

  /**
   * Cancel any pending teardown guard so an element can be safely reused for a new load.
   * @param {HTMLAudioElement|null} audio
   */
  _prepareAudioElementForLoad(audio) {
    if (!audio) return;
    const pendingTimer = this._teardownTimers.get(audio);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this._teardownTimers.delete(audio);
    }
    this._tearingDownAudios.delete(audio);
    this._teardownSeq.set(audio, (this._teardownSeq.get(audio) || 0) + 1);
  }

  /**
   * Pause and clear an audio element while guarding against spurious async teardown events.
   * @param {HTMLAudioElement|null} audio
   * @param {{ clearCrossOrigin?: boolean }} [options]
   */
  _teardownAudioElement(audio, { clearCrossOrigin = false } = {}) {
    if (!audio) return;
    const priorTimer = this._teardownTimers.get(audio);
    if (priorTimer) {
      clearTimeout(priorTimer);
      this._teardownTimers.delete(audio);
    }
    const seq = (this._teardownSeq.get(audio) || 0) + 1;
    this._teardownSeq.set(audio, seq);
    this._tearingDownAudios.add(audio);

    try {
      try {
        if (typeof audio.pause === 'function') audio.pause();
      } catch (_) {}

      if (clearCrossOrigin) {
        if (typeof audio.removeAttribute === 'function') {
          audio.removeAttribute('crossorigin');
        }
        try {
          audio.crossOrigin = null;
        } catch (_) {}
      }

      if (typeof audio.removeAttribute === 'function') {
        audio.removeAttribute('src');
      }

      const isDomMedia = typeof HTMLMediaElement !== 'undefined' && audio instanceof HTMLMediaElement;
      if (!isDomMedia && audio.src) {
        audio.src = '';
      }

      if (typeof audio.load === 'function') audio.load();
    } finally {
      const t = setTimeout(() => {
        if (this._teardownSeq.get(audio) === seq) {
          this._tearingDownAudios.delete(audio);
          this._teardownTimers.delete(audio);
        }
      }, 0);
      if (typeof t?.unref === 'function') {
        t.unref();
      }
      this._teardownTimers.set(audio, t);
    }
  }

  /**
   * Build a sanitized connect error summary for diagnostics and UI status rendering.
   * @param {any} err
   * @param {HTMLAudioElement|any} [audio=null]
   * @returns {{ kind: 'timeout'|'media'|'network'|'aborted', name: string, message: string, timestamp: string }}
   */
  _buildConnectError(err, audio = null) {
    const errName = err?.name || 'Error';
    const errCode = audio?.error?.code ?? err?.code ?? null;
    let kind = 'media';
    if (errName === 'TimeoutError') {
      kind = 'timeout';
    } else if (errName === 'AbortError') {
      kind = 'aborted';
    } else if ((typeof navigator !== 'undefined' && navigator.onLine === false) || errCode === 2) {
      kind = 'network';
    }
    return {
      kind,
      name: errName,
      message: err?.message ? String(err.message) : String(err || 'Unknown connect error'),
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Race `audio.play()` against a bounded connect timeout, DOM error events,
   * playing readiness signal, and external cancellation.
   * @param {HTMLAudioElement|any} audio
   * @param {number} timeoutMs
   * @param {number} gen
   * @param {string} label
   * @returns {Promise<void>}
   */
  _playWithConnectTimeout(audio, timeoutMs, gen, label) {
    this.cancelConnectAttempt();

    const deck = audio === this.radioAudio
      ? 'radioAudio'
      : audio === this.audioA
        ? 'A'
        : audio === this.audioB
          ? 'B'
          : 'unknown';
    const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now());
    const startedAt = nowMs();
    const relMs = () => Math.max(0, Math.round(nowMs() - startedAt));

    const trace = {
      stage: label || '',
      deck,
      crossOrigin: audio?.crossOrigin ?? null,
      preload: audio?.preload ?? null,
      loadstartMs: null,
      progressCount: 0,
      firstProgressMs: null,
      lastProgressMs: null,
      suspendMs: null,
      stalledMs: null,
      waitingMs: null,
      loadedmetadataMs: null,
      loadeddataMs: null,
      canplayMs: null,
      playingMs: null,
      errorMs: null,
      elapsedMs: 0,
      outcome: 'error',
      errorCode: null,
      errorMessage: null,
      bufferedRanges: 0,
      bufferedEndSec: null
    };

    const snapshotBuffered = () => {
      let bufferedRanges = 0;
      let bufferedEndSec = null;
      try {
        const buffered = audio?.buffered;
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
      trace.bufferedRanges = bufferedRanges;
      trace.bufferedEndSec = bufferedEndSec;
    };

    const recordTrace = (outcome, err = null) => {
      trace.elapsedMs = relMs();
      trace.outcome = outcome;
      if (err) {
        const code = audio?.error?.code ?? err?.code ?? null;
        trace.errorCode = typeof code === 'number' ? code : null;
        trace.errorMessage = err?.message ? String(err.message).slice(0, 200) : String(err).slice(0, 200);
      }
      snapshotBuffered();
      this.connectTraces.push(trace);
      const maxTraces = Number.isFinite(this.maxConnectTraces) && this.maxConnectTraces > 0
        ? Math.floor(this.maxConnectTraces)
        : 4;
      while (this.connectTraces.length > maxTraces) {
        this.connectTraces.shift();
      }
    };

    return new Promise((resolve, reject) => {
      let settled = false;
      const canListen = typeof audio?.addEventListener === 'function';
      const canUnlisten = typeof audio?.removeEventListener === 'function';
      const attachedListeners = [];

      const attach = (eventName, handler) => {
        if (!canListen) return;
        audio.addEventListener(eventName, handler);
        attachedListeners.push([eventName, handler]);
      };

      const cleanup = () => {
        this.clearConnectTimer();
        if (this._cancelConnectAttempt === cancelAttempt) {
          this._cancelConnectAttempt = null;
        }
        if (canUnlisten) {
          for (const [eventName, handler] of attachedListeners) {
            audio.removeEventListener(eventName, handler);
          }
        }
        attachedListeners.length = 0;
      };

      const settleResolve = () => {
        if (settled) return;
        settled = true;
        recordTrace('playing');
        cleanup();
        resolve();
      };

      const settleReject = (err) => {
        if (settled) return;
        settled = true;
        const outcome = err?.name === 'TimeoutError'
          ? 'timeout'
          : err?.name === 'AbortError'
            ? 'aborted'
            : 'error';
        recordTrace(outcome, err);
        cleanup();
        reject(err);
      };

      const cancelAttempt = () => {
        const abortErr = new Error(`${label} connect cancelled`);
        abortErr.name = 'AbortError';
        settleReject(abortErr);
      };

      const onDomError = () => {
        if (settled || this._tearingDownAudios.has(audio)) return;
        const docHref = typeof window !== 'undefined' ? (window.location?.href || '') : '';
        const hasAttrSrc = typeof audio?.getAttribute === 'function' ? Boolean(audio.getAttribute('src')) : null;
        const hasPropSrc = Boolean(audio?.src && audio.src !== docHref);
        if (!hasPropSrc && !hasAttrSrc) {
          return;
        }
        if (trace.errorMs === null) {
          trace.errorMs = relMs();
        }
        const code = audio?.error?.code;
        const msg = audio?.error?.message || 'MEDIA_ELEMENT_ERROR';
        const err = new Error(`${label} media error (code ${code ?? 'unknown'}): ${msg}`);
        if (code !== undefined && code !== null) {
          err.code = code;
        }
        settleReject(err);
      };

      const onPlaying = () => {
        if (!settled && trace.playingMs === null) {
          trace.playingMs = relMs();
        }
        if (this.playbackGeneration === gen) {
          settleResolve();
        }
      };

      const milestoneFields = {
        loadstart: 'loadstartMs',
        suspend: 'suspendMs',
        stalled: 'stalledMs',
        waiting: 'waitingMs',
        loadedmetadata: 'loadedmetadataMs',
        loadeddata: 'loadeddataMs',
        canplay: 'canplayMs'
      };

      this._cancelConnectAttempt = cancelAttempt;

      for (const [eventName, field] of Object.entries(milestoneFields)) {
        attach(eventName, () => {
          if (!settled && trace[field] === null) {
            trace[field] = relMs();
          }
        });
      }
      attach('progress', () => {
        if (settled) return;
        const t = relMs();
        trace.progressCount += 1;
        if (trace.firstProgressMs === null) {
          trace.firstProgressMs = t;
        }
        trace.lastProgressMs = t;
      });
      attach('error', onDomError);
      attach('playing', onPlaying);

      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        this.connectTimer = setTimeout(() => {
          if (settled) return;
          if (this.playbackGeneration !== gen) {
            cancelAttempt();
            return;
          }
          const timeoutErr = new Error(`${label} connect timed out after ${timeoutMs}ms`);
          timeoutErr.name = 'TimeoutError';
          settleReject(timeoutErr);
        }, timeoutMs);
        if (typeof this.connectTimer?.unref === 'function') {
          this.connectTimer.unref();
        }
      }

      let playPromise;
      try {
        playPromise = audio.play();
      } catch (syncErr) {
        settleReject(syncErr);
        return;
      }

      Promise.resolve(playPromise).then(
        () => settleResolve(),
        (err) => {
          if (settled) {
            // Absorb late rejection from abandoned play() promise to prevent UnhandledPromiseRejection
            return;
          }
          settleReject(err);
        }
      );
    });
  }

  getActiveAudio() {
    if (this.isRadio && ((this.isUsingRadioFallback && this.radioAudio) || (!this.audioA && !this.audioB && this.radioAudio))) {
      return this.radioAudio;
    }
    return this.activePlayer === 'A' ? this.audioA : this.audioB;
  }

  getInactiveAudio() {
    return this.activePlayer === 'A' ? this.audioB : this.audioA;
  }

  subscribe(listener) {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  setStationCatalog(stations) {
    if (Array.isArray(stations)) {
      this.stationCatalog = [...stations];
    }
  }

  getStationCatalog() {
    return this.stationCatalog;
  }

  setCrossfadeDuration(seconds) {
    this.crossfadeSeconds = Math.max(0, Math.min(10, parseFloat(seconds) || 0));
  }

  get crossfadeDuration() {
    return this.crossfadeSeconds;
  }

  get currentTime() {
    const audio = this.getActiveAudio();
    if (audio) {
      if (audio.currentTime > 0) return audio.currentTime;
      if (audio.src && audio.src !== (typeof window !== 'undefined' ? (window.location?.href || '') : '')) {
        return audio.currentTime || 0;
      }
    }
    return this._savedTime || 0;
  }

  set currentTime(val) {
    this._savedTime = Math.max(0, Number.isFinite(val) ? val : 0);
    const audio = this.getActiveAudio();
    if (audio && !this.isRadio) {
      try {
        audio.currentTime = this._savedTime;
      } catch (_) {}
    }
  }

  get duration() {
    if (this.isRadio) return 0;
    const audio = this.getActiveAudio();
    const audioDur = (audio && Number.isFinite(audio.duration) && audio.duration > 0) ? audio.duration : null;
    const trackDur = (this.currentTrack && Number.isFinite(this.currentTrack.duration) && this.currentTrack.duration > 0) ? this.currentTrack.duration : null;
    const savedDur = (Number.isFinite(this._savedDuration) && this._savedDuration > 0) ? this._savedDuration : null;
    return audioDur || trackDur || savedDur || 0;
  }

  set duration(val) {
    this._savedDuration = Math.max(0, Number.isFinite(val) ? val : 0);
  }

  notifyState() {
    this.updateMediaSessionPlaybackState();
    const state = {
      isPlaying: this.isPlaying,
      isRadio: this.isRadio,
      streamState: this.isRadio ? this.streamState : (this.isPlaying ? 'playing' : 'idle'),
      currentTrack: this.currentTrack,
      currentStation: this.currentStation,
      currentTime: this.currentTime,
      duration: this.duration,
      volume: this.volume,
      muted: this.muted,
      repeat: queueManager.repeat,
      shuffle: queueManager.shuffle
    };

    for (const listener of this.stateListeners) {
      try {
        listener(state);
      } catch (err) {
        console.error(`[AudioEngine] State listener error: ${err?.message}`);
      }
    }
  }

  /**
   * Play a track from IndexedDB or File handle/object with A/B switching and crossfade
   * @param {any} track
   * @param {number} [startPosition=0]
   */
  async playTrack(track, startPosition = 0) {
    if (!track) return;
    const wasRadio = this.isRadio;
    const radioPrevAudio = wasRadio ? this.getActiveAudio() : null;
    this._isStopped = false;
    this._userInitiatedPause = false;
    this.lastConnectError = null;
    this._savedTime = startPosition || 0;
    this.clearAllRadioTimers();
    this.reconnectAttempts = 0;
    const currentGen = ++this.playbackGeneration;
    this._attemptingWebAudioRadio = false;

    await this.ensureAudioContextActive();
    if (this.playbackGeneration !== currentGen) return;

    this.isRadio = false;
    this.currentStation = null;
    this.currentTrack = track;
    this.isUsingRadioFallback = false;
    this._teardownAudioElement(this.radioAudio);
    if (wasRadio && radioPrevAudio && radioPrevAudio !== this.radioAudio) {
      const upcomingNextAudio = (this.activePlayer === 'A' ? 'B' : 'A') === 'B' ? this.audioB : this.audioA;
      if (radioPrevAudio !== upcomingNextAudio) {
        this._teardownAudioElement(radioPrevAudio, { clearCrossOrigin: true });
      }
    }

    // Trigger background audio unlock
    this.unlock();

    // Obtain File object
    let file = null;
    try {
      file = sessionRegistry.getFile(track.id);

      // Tier 1: Stored FileSystemFileHandle with permission check
      if (!file && track.handle) {
        try {
          if (typeof track.handle.queryPermission === 'function') {
            let perm = await track.handle.queryPermission({ mode: 'read' });
            if (perm !== 'granted' && typeof track.handle.requestPermission === 'function') {
              perm = await track.handle.requestPermission({ mode: 'read' });
            }
          }
          if (typeof track.handle.getFile === 'function') {
            file = await track.handle.getFile();
          }
        } catch (handleErr) {
          console.warn(`[AudioEngine] Direct handle access failed for ${track.title}: ${handleErr?.message}`);
        }
      }

      // Tier 1 Fallback: Root directory handle traversal from IndexedDB
      if (!file && track.relativePath && db && typeof db.getRoots === 'function') {
        try {
          const roots = await db.getRoots();
          const root = roots.find((r) => r.id === track.rootId) || roots[0];
          if (root && root.handle) {
            if (typeof root.handle.queryPermission === 'function') {
              let perm = await root.handle.queryPermission({ mode: 'read' });
              if (perm !== 'granted' && typeof root.handle.requestPermission === 'function') {
                perm = await root.handle.requestPermission({ mode: 'read' });
              }
            }
            const parts = track.relativePath.split('/').filter(Boolean);
            let currHandle = root.handle;
            for (let i = 0; i < parts.length - 1; i++) {
              if (typeof currHandle.getDirectoryHandle === 'function') {
                currHandle = await currHandle.getDirectoryHandle(parts[i]);
              }
            }
            if (typeof currHandle.getFileHandle === 'function') {
              const fileHandle = await currHandle.getFileHandle(parts[parts.length - 1]);
              file = await fileHandle.getFile();
              track.handle = fileHandle;
              if (typeof db.putTrack === 'function') {
                db.putTrack(track).catch(() => {});
              }
            }
          }
        } catch (rootErr) {
          console.warn(`[AudioEngine] Root directory handle traversal failed for ${track.relativePath}: ${rootErr?.message}`);
        }
      }

      if (file && sessionRegistry && typeof sessionRegistry.registerFile === 'function') {
        sessionRegistry.registerFile(file, track.relativePath || track.filename);
      }
    } catch (err) {
      console.error(`[AudioEngine] Failed to obtain File for track ${track.title}: ${err?.message}`);
    }

    if (!file && !track.src) {
      console.error(`[AudioEngine] Track file unavailable for ${track.title}`);
      this.notifyState();
      return;
    }

    // Clean up previous object URL if any
    if (this.currentObjectUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.activeObjectUrls.delete(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }

    let mediaUrl = track.src;
    if (file && typeof URL !== 'undefined' && URL.createObjectURL) {
      mediaUrl = URL.createObjectURL(file);
      this.currentObjectUrl = mediaUrl;
      this.activeObjectUrls.add(mediaUrl);
    }

    // Dual-Element A/B Crossfade Switching
    const prevAudio = this.getActiveAudio();
    const nextPlayer = this.activePlayer === 'A' ? 'B' : 'A';
    const nextAudio = nextPlayer === 'B' ? this.audioB : this.audioA;
    const nextGain = nextPlayer === 'B' ? this.gainB : this.gainA;
    const prevGain = nextPlayer === 'B' ? this.gainA : this.gainB;

    if (wasRadio && prevAudio && prevAudio !== nextAudio) {
      this._teardownAudioElement(prevAudio, { clearCrossOrigin: true });
    }

    if (nextAudio) {
      this._prepareAudioElementForLoad(nextAudio);
      if (typeof nextAudio.removeAttribute === 'function') {
        nextAudio.removeAttribute('crossorigin');
      }
      try {
        nextAudio.crossOrigin = null;
      } catch (_) {}
      this._deckGenerations.set(nextAudio, currentGen);
      nextAudio.src = mediaUrl;
      if (startPosition > 0) {
        nextAudio.currentTime = startPosition;
      }
    }

    this.activePlayer = nextPlayer;

    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
    }

    if (!this.crossfadeSeconds || this.crossfadeSeconds <= 0) {
      if (nextGain) nextGain.gain.value = 1;
      if (prevGain && prevGain !== nextGain) prevGain.gain.value = 0;
    }

    try {
      if (nextAudio) {
        const playPromise = nextAudio.play();
        if (playPromise !== undefined) {
          await playPromise;
        }
        if (this.playbackGeneration !== currentGen) {
          if (this._deckGenerations.get(nextAudio) === currentGen) {
            this._teardownAudioElement(nextAudio);
          }
          return;
        }
      }

      // Handle Crossfade Gain Transition if Web Audio is active
      if (this.audioCtx && nextGain && prevGain && this.crossfadeSeconds > 0) {
        const now = this.audioCtx.currentTime;
        nextGain.gain.setValueAtTime(0, now);
        nextGain.gain.linearRampToValueAtTime(1, now + this.crossfadeSeconds);

        prevGain.gain.setValueAtTime(1, now);
        prevGain.gain.linearRampToValueAtTime(0, now + this.crossfadeSeconds);

        setTimeout(() => {
          if (prevAudio && prevAudio !== nextAudio) prevAudio.pause();
        }, this.crossfadeSeconds * 1000);
      } else {
        if (nextGain) nextGain.gain.value = 1;
        if (prevGain && prevGain !== nextGain) prevGain.gain.value = 0;
        if (prevAudio && prevAudio !== nextAudio) prevAudio.pause();
      }

      this.isPlaying = true;
      this.lastConnectError = null;
      this.updateMediaSessionMetadata(track);
      this.notifyState();

      // Log to play history
      if (db && typeof db.addPlayHistory === 'function') {
        db.addPlayHistory(track.id, 0, false).catch((e) => console.error(e));
      }
    } catch (playErr) {
      if (this.playbackGeneration !== currentGen) return;
      console.error(`[AudioEngine] Playback failed: ${playErr?.message}`);
      this.isPlaying = false;
      this.notifyState();
    }
  }

  /**
   * Play Internet Radio Station with Web Audio pipeline & fallback
   * @param {any} station
   */
  async playRadio(station) {
    if (!station) return;
    const streamUrl = station.streamUrl || station.url;
    if (!streamUrl) return;

    this._isStopped = false;
    this._userInitiatedPause = false;
    this.lastConnectError = null;
    this.reconnectAttempts = 0;
    this.clearAllRadioTimers();
    const currentGen = ++this.playbackGeneration;
    this._attemptingWebAudioRadio = false;

    this.isRadio = true;
    this.currentStation = station;
    this.currentTrack = null;
    this.isPlaying = false;
    this.streamState = 'connecting';
    this.notifyState();

    try {
      await this.executeStreamPlayback(station, streamUrl, currentGen);
    } catch (fbErr) {
      if (this.playbackGeneration !== currentGen) return;
      this.lastConnectError = this._buildConnectError(fbErr, this.radioAudio || this.getActiveAudio());
      this.isUsingRadioFallback = false;
      this.isPlaying = false;
      if (fbErr?.name !== 'AbortError') {
        console.error(`[AudioEngine] Radio stream fallback playback failed: ${fbErr?.message}`);
        this.streamState = 'error';
      } else {
        this.streamState = 'idle';
      }
      this.notifyState();
    }
  }

  /**
   * Internal stream playback executor with Web Audio pipeline & fallback
   * @param {any} station
   * @param {string} streamUrl
   * @param {number} [gen=this.playbackGeneration]
   */
  async executeStreamPlayback(station, streamUrl, gen = this.playbackGeneration) {
    // Revoke local object URL immediately to prevent memory leaks during radio sessions
    if (this.currentObjectUrl) {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(this.currentObjectUrl);
        } catch (_) {}
      }
      this.activeObjectUrls.delete(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }

    const prevAudio = this.getActiveAudio();
    this.isUsingRadioFallback = false;
    this._teardownAudioElement(this.radioAudio);

    await this.ensureAudioContextActive().catch(() => {});
    if (this.playbackGeneration !== gen) return;

    const nextPlayer = this.activePlayer === 'A' ? 'B' : 'A';
    const nextAudio = nextPlayer === 'B' ? this.audioB : this.audioA;
    const nextGain = nextPlayer === 'B' ? this.gainB : this.gainA;
    const prevGain = nextPlayer === 'B' ? this.gainA : this.gainB;

    if (nextAudio) {
      this.activePlayer = nextPlayer;
      if (prevAudio && prevAudio !== nextAudio && prevAudio !== this.radioAudio) {
        this._teardownAudioElement(prevAudio, { clearCrossOrigin: true });
      }
      this._prepareAudioElementForLoad(nextAudio);
      try {
        nextAudio.crossOrigin = 'anonymous';
      } catch (_) {}
      nextAudio.src = streamUrl;
      this._deckGenerations.set(nextAudio, gen);

      if (this.masterGain) {
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
      }
      if (nextGain) nextGain.gain.value = 1;
      if (prevGain && prevGain !== nextGain) prevGain.gain.value = 0;

      this._attemptingWebAudioRadio = true;
      try {
        await this._playWithConnectTimeout(
          nextAudio,
          this.webAudioConnectTimeoutMs,
          gen,
          'Web Audio radio'
        );
        if (this.playbackGeneration === gen) {
          this._attemptingWebAudioRadio = false;
        }
        if (this.playbackGeneration !== gen) {
          if (this._deckGenerations.get(nextAudio) === gen) {
            this._teardownAudioElement(nextAudio, { clearCrossOrigin: true });
          }
          return;
        }
        if (prevAudio && prevAudio !== nextAudio && typeof prevAudio.pause === 'function') {
          try { prevAudio.pause(); } catch (_) {}
        }

        this.isPlaying = true;
        this.streamState = 'playing';
        this.isUsingRadioFallback = false;
        this.lastConnectError = null;
        this.clearDeadSocketTimer();
        this.clearReconnectTimer();
        this.reconnectAttempts = 0;
        this.updateMediaSessionRadio(station);
        this.notifyState();

        if (station && station.id) {
          station.lastPlayedAt = Date.now();
          if (db && typeof db.recordStationPlay === 'function') {
            db.recordStationPlay(station.id).catch(() => {});
          }
        }
        return;
      } catch (err) {
        if (this.playbackGeneration === gen) {
          this._attemptingWebAudioRadio = false;
          this.lastConnectError = this._buildConnectError(err, nextAudio);
        }
        if (this.playbackGeneration !== gen || err?.name === 'AbortError') {
          if (this._deckGenerations.get(nextAudio) === gen) {
            this._teardownAudioElement(nextAudio, { clearCrossOrigin: true });
          }
          if (this.playbackGeneration === gen && err?.name === 'AbortError') {
            throw err;
          }
          return;
        }
        recordDiagnosticError(err, 'AudioEngine:webAudioRadio');
        console.warn(`[AudioEngine] Web Audio radio playback failed, attempting direct fallback: ${err?.message}`);
        if (this.radioAudio) {
          this.isUsingRadioFallback = true;
        }
        this._teardownAudioElement(nextAudio, { clearCrossOrigin: true });
      }
    }

    if (this.playbackGeneration !== gen) return;

    // Direct fallback with radioAudio (for non-CORS streams or standalone element)
    if (this.radioAudio) {
      if (prevAudio && prevAudio !== nextAudio && prevAudio !== this.radioAudio) {
        this._teardownAudioElement(prevAudio, { clearCrossOrigin: true });
      }
      try {
        this.isUsingRadioFallback = true;
        this._prepareAudioElementForLoad(this.radioAudio);
        if (typeof this.radioAudio.removeAttribute === 'function') {
          this.radioAudio.removeAttribute('crossorigin');
        }
        try {
          this.radioAudio.crossOrigin = null;
        } catch (_) {}
        this.radioAudio.src = this.getRetryStreamUrl(streamUrl);
        this.radioAudio.volume = this.muted ? 0 : this.volume;
        this._deckGenerations.set(this.radioAudio, gen);
        await this._playWithConnectTimeout(
          this.radioAudio,
          this.directConnectTimeoutMs,
          gen,
          'Direct radio fallback'
        );
        if (this.playbackGeneration !== gen) {
          if (this._deckGenerations.get(this.radioAudio) === gen) {
            this._teardownAudioElement(this.radioAudio);
          }
          return;
        }
        if (prevAudio && prevAudio !== this.radioAudio && typeof prevAudio.pause === 'function') {
          try { prevAudio.pause(); } catch (_) {}
        }
        this.isPlaying = true;
        this.streamState = 'playing';
        this.lastConnectError = null;
        this.clearDeadSocketTimer();
        this.clearReconnectTimer();
        this.reconnectAttempts = 0;
        this.updateMediaSessionRadio(station);
        this.notifyState();

        if (station && station.id) {
          station.lastPlayedAt = Date.now();
          if (db && typeof db.recordStationPlay === 'function') {
            db.recordStationPlay(station.id).catch(() => {});
          }
        }
        return;
      } catch (fbErr) {
        if (this.playbackGeneration !== gen) {
          if (this._deckGenerations.get(this.radioAudio) === gen) {
            this._teardownAudioElement(this.radioAudio);
          }
          return;
        }
        this.lastConnectError = this._buildConnectError(fbErr, this.radioAudio);
        if (fbErr?.name !== 'AbortError') {
          recordDiagnosticError(fbErr, 'AudioEngine:directRadioFallback');
        }
        this.isUsingRadioFallback = false;
        this._teardownAudioElement(this.radioAudio);

        throw fbErr;
      }
    } else {
      this.isUsingRadioFallback = false;
      throw new Error('No audio element available for radio playback');
    }
  }

  async play() {
    this._isStopped = false;
    this._userInitiatedPause = false;
    this.unlock();
    if (this.isRadio) {
      if (this.currentStation) {
        await this.playRadio(this.currentStation);
      }
      return;
    }
    const audio = this.getActiveAudio();
    if (audio && audio.src && audio.src !== (typeof window !== 'undefined' ? (window.location?.href || '') : '')) {
      try {
        const dur = this.duration;
        if (Number.isFinite(dur) && dur > 0 && audio.currentTime >= dur - 0.25) {
          audio.currentTime = 0;
        }
        const playPromise = audio.play();
        if (playPromise !== undefined) {
          await playPromise;
        }
        this.isPlaying = true;
        this.notifyState();
      } catch (err) {
        console.error(`[AudioEngine] Play error: ${err?.message}`);
      }
    } else {
      let item = queueManager.getCurrent();
      if (!item && db && typeof db.getAllTracks === 'function') {
        try {
          const allTracks = await db.getAllTracks();
          const availableTracks = allTracks.filter((t) => !t.isMissing);
          if (availableTracks.length > 0) {
            queueManager.setQueue(availableTracks, 0);
            item = queueManager.getCurrent();
          }
        } catch (dbErr) {
          console.warn(`[AudioEngine] Failed to auto-populate queue from DB: ${dbErr?.message}`);
        }
      }
      if (item && item.track) {
        const startPos = this._savedTime || 0;
        this._savedTime = 0;
        await this.playTrack(item.track, startPos);
      }
    }
  }

  pause() {
    this._userInitiatedPause = true;
    this._attemptingWebAudioRadio = false;
    this.playbackGeneration++;
    this.clearAllRadioTimers();
    this.reconnectAttempts = 0;
    this.isPlaying = false;

    if (this.isRadio) {
      this._teardownAudioElement(this.radioAudio);
      this._teardownAudioElement(this.audioA, { clearCrossOrigin: true });
      this._teardownAudioElement(this.audioB, { clearCrossOrigin: true });
      this.isUsingRadioFallback = false;
      if (this.streamState !== 'error') {
        this.streamState = 'idle';
      }
    } else {
      const audio = this.getActiveAudio();
      if (audio && typeof audio.pause === 'function') {
        try { audio.pause(); } catch (_) {}
      }
    }
    this.notifyState();
  }

  stop() {
    this._userInitiatedPause = true;
    this.pause();
    this._isStopped = true;
    this._savedTime = 0;
    this._attemptingWebAudioRadio = false;
    this.playbackGeneration++;
    this.clearAllRadioTimers();
    this.reconnectAttempts = 0;
    this._teardownAudioElement(this.audioA, { clearCrossOrigin: true });
    this._teardownAudioElement(this.audioB, { clearCrossOrigin: true });
    this._teardownAudioElement(this.radioAudio);
    this.isUsingRadioFallback = false;
    this.isPlaying = false;
    this.streamState = 'idle';
    this.notifyState();
  }

  destroy() {
    this.stop();
    for (const cancel of [...this._resumeAudioCtxCancelers]) {
      cancel();
    }
    this._resumeAudioCtxCancelers.clear();
    for (const timer of this._teardownTimers.values()) {
      clearTimeout(timer);
    }
    this._teardownTimers.clear();
    this._tearingDownAudios.clear();
    if (typeof window !== 'undefined') {
      if (this._onWindowOffline) window.removeEventListener('offline', this._onWindowOffline);
      if (this._onWindowOnline) window.removeEventListener('online', this._onWindowOnline);
    }
    if (typeof document !== 'undefined' && this._onVisibilityChange && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (this.audioCtx) {
      if (this._onAudioCtxStateChange && typeof this.audioCtx.removeEventListener === 'function') {
        this.audioCtx.removeEventListener('statechange', this._onAudioCtxStateChange);
      }
      if (typeof this.audioCtx.close === 'function') {
        this.audioCtx.close().catch(() => {});
      }
    }
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of this.activeObjectUrls) {
        try { URL.revokeObjectURL(url); } catch (_) {}
      }
    }
    this.activeObjectUrls.clear();
    this.currentObjectUrl = null;

    [this.audioA, this.audioB, this.radioAudio].forEach((audio) => {
      if (audio && audio.parentNode) {
        try { audio.parentNode.removeChild(audio); } catch (_) {}
      }
    });

    this._lastMediaSessionPlaybackState = 'none';
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      const actions = ['play', 'pause', 'stop', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'seekto'];
      for (const action of actions) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch (_) {}
      }
      try {
        navigator.mediaSession.playbackState = 'none';
      } catch (_) {}
    }
  }

  togglePlay() {
    if (
      this.isPlaying ||
      (this.isRadio && (this.streamState === 'connecting' || this.streamState === 'reconnecting'))
    ) {
      this.pause();
    } else {
      this.play();
    }
  }

  seek(seconds) {
    if (this.isRadio || !Number.isFinite(seconds)) return;
    const audio = this.getActiveAudio();
    if (audio) {
      const dur = this.duration;
      const target = Math.max(0, dur > 0 ? Math.min(seconds, dur) : seconds);
      if (Number.isFinite(target)) {
        this._savedTime = target;
        audio.currentTime = target;
        if (this.isPlaying && audio.paused) {
          audio.play().catch(() => {});
        }
        this.notifyState();
        this.syncMediaSessionPosition();
      }
    }
  }

  seekRelative(deltaSeconds) {
    if (this.isRadio) return;
    const delta = Number.isFinite(deltaSeconds) ? deltaSeconds : 0;
    if (delta === 0) return;
    const audio = this.getActiveAudio();
    if (audio) {
      this.seek((audio.currentTime || 0) + delta);
    }
  }

  setVolume(volumeFraction) {
    this.volume = Math.max(0, Math.min(1, volumeFraction));
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.audioCtx.currentTime, 0.05);
    }
    if (this.radioAudio) this.radioAudio.volume = this.muted ? 0 : this.volume;
    if (this.audioA) this.audioA.volume = this.muted ? 0 : this.volume;
    if (this.audioB) this.audioB.volume = this.muted ? 0 : this.volume;
    this.notifyState();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.setVolume(this.volume);
  }

  async next() {
    if (this.isRadio) {
      if (this.stationCatalog && this.stationCatalog.length > 0) {
        const currentId = this.currentStation?.id;
        const currentUrl = this.currentStation?.streamUrl || this.currentStation?.url;
        let index = this.stationCatalog.findIndex((s) => (currentId && s.id === currentId) || (currentUrl && (s.streamUrl === currentUrl || s.url === currentUrl)));
        const nextIndex = index === -1 ? 0 : (index + 1) % this.stationCatalog.length;
        const nextStation = this.stationCatalog[nextIndex];
        if (nextStation) {
          await this.playRadio(nextStation);
        }
      }
      return;
    }
    const nextItem = queueManager.next();
    if (nextItem) {
      await this.playTrack(nextItem.track);
    } else {
      this.pause();
    }
  }

  async previous() {
    if (this.isRadio) {
      if (this.stationCatalog && this.stationCatalog.length > 0) {
        const currentId = this.currentStation?.id;
        const currentUrl = this.currentStation?.streamUrl || this.currentStation?.url;
        let index = this.stationCatalog.findIndex((s) => (currentId && s.id === currentId) || (currentUrl && (s.streamUrl === currentUrl || s.url === currentUrl)));
        const prevIndex = index === -1 ? 0 : (index - 1 + this.stationCatalog.length) % this.stationCatalog.length;
        const prevStation = this.stationCatalog[prevIndex];
        if (prevStation) {
          await this.playRadio(prevStation);
        }
      }
      return;
    }
    const currentAudio = this.getActiveAudio();
    const prevItem = queueManager.previous(true, (currentAudio && currentAudio.currentTime) || 0);
    if (prevItem) {
      await this.playTrack(prevItem.track);
    }
  }

  handleTrackEnded() {
    if (this.isRadio) {
      if (
        this.currentStation &&
        this.isPlaying &&
        (this.streamState === 'playing' || this.streamState === 'buffering')
      ) {
        recordDiagnosticError(new Error('Radio stream ended unexpectedly'), 'AudioEngine:radioEnded');
        this.reconnectRadioStream({ immediate: false });
      }
      return;
    }
    if (this.currentTrack && db && typeof db.addPlayHistory === 'function') {
      db.addPlayHistory(this.currentTrack.id, this.currentTrack.duration || 0, true).catch((e) => console.error(e));
    }
    if (queueManager.repeat === 'one') {
      const current = queueManager.getCurrent();
      if (current) this.playTrack(current.track);
    } else {
      this.next();
    }
  }

  initMediaSession() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const handlers = {
      play: () => this.play(),
      pause: () => this.pause(),
      stop: () => this.stop(),
      previoustrack: () => this.previous(),
      nexttrack: () => this.next(),
      seekbackward: (details) => this.seekRelative(-(details?.seekOffset || 5)),
      seekforward: (details) => this.seekRelative(details?.seekOffset || 5),
      seekto: (details) => {
        if (details && details.seekTime !== undefined) this.seek(details.seekTime);
      }
    };

    for (const [action, handler] of Object.entries(handlers)) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch (_) {}
    }

    this.updateMediaSessionPlaybackState();
  }

  updateMediaSessionPlaybackState() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    let state = 'none';
    if (this.isPlaying) {
      state = 'playing';
    } else if (!this._isStopped && (this.currentTrack || (this.isRadio && this.currentStation && this.streamState !== 'idle' && this.streamState !== 'error'))) {
      state = 'paused';
    } else {
      state = 'none';
    }

    if (this._lastMediaSessionPlaybackState === state) return;
    this._lastMediaSessionPlaybackState = state;
    try {
      navigator.mediaSession.playbackState = state;
    } catch (_) {}
  }

  updateMediaSessionMetadata(track) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;

    const artworkList = [];
    if (track.artwork && track.artwork.dataUrl) {
      artworkList.push(
        { src: track.artwork.dataUrl, sizes: '96x96', type: track.artwork.mimeType || 'image/jpeg' },
        { src: track.artwork.dataUrl, sizes: '256x256', type: track.artwork.mimeType || 'image/jpeg' },
        { src: track.artwork.dataUrl, sizes: '512x512', type: track.artwork.mimeType || 'image/jpeg' }
      );
    }

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'Unknown Title',
      artist: track.artist || 'Unknown Artist',
      album: track.album || 'Unknown Album',
      artwork: artworkList
    });
    this.updateMediaSessionPlaybackState();
  }

  updateMediaSessionRadio(station) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: station.name || 'Internet Radio',
      artist: station.genre || 'Live Stream',
      album: station.description || 'LocalJam Radio',
      artwork: station.favicon ? [{ src: station.favicon, sizes: '192x192', type: 'image/png' }] : []
    });
    this.updateMediaSessionPlaybackState();
  }

  syncMediaSessionPosition() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    const audio = this.getActiveAudio();
    const dur = this.duration;
    if (!this.isRadio && audio && Number.isFinite(dur) && dur > 0) {
      try {
        const curTime = Number.isFinite(audio.currentTime) ? audio.currentTime : (this._savedTime || 0);
        navigator.mediaSession.setPositionState({
          duration: dur,
          playbackRate: audio.playbackRate || 1.0,
          position: Math.max(0, Math.min(curTime, dur))
        });
      } catch (_) {
        // Ignored if state changed during seek or non-finite position
      }
    } else if (!this.isRadio) {
      try {
        navigator.mediaSession.setPositionState(null);
      } catch (_) {}
    }
  }

  /**
   * Synthesize organic, rhythmically pulsing frequency spectrum data for CORS-isolated radio streams
   * @param {Uint8Array} dataArray
   */
  generateSyntheticRadioFrequencyData(dataArray) {
    const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const vol = this.muted ? 0 : this.volume;
    const count = dataArray.length;
    for (let i = 0; i < count; i++) {
      const freqNorm = i / count;
      const bassPulse = Math.sin(t * 3.2) * 0.5 + 0.5;
      const midPulse = Math.sin(t * 6.5 + i * 0.1) * 0.5 + 0.5;
      const treblePulse = Math.sin(t * 12.0 + i * 0.3) * 0.5 + 0.5;

      let energy = 0;
      if (freqNorm < 0.15) {
        energy = bassPulse * (1 - freqNorm / 0.15) * 220 + 35;
      } else if (freqNorm < 0.6) {
        energy = midPulse * 160 + 20;
      } else {
        energy = treblePulse * 110 + 10;
      }

      const decay = Math.pow(1 - freqNorm, 0.75);
      dataArray[i] = Math.min(255, Math.max(0, Math.floor(energy * decay * vol)));
    }
  }

  /**
   * Synthesize oscillating time-domain waveform data for radio streams
   * @param {Uint8Array} dataArray
   */
  generateSyntheticRadioTimeDomainData(dataArray) {
    const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const vol = this.muted ? 0 : this.volume;
    const count = dataArray.length;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 4 + t * 5;
      const wave = Math.sin(angle) * 35 * vol + Math.sin(angle * 2.5) * 15 * vol;
      dataArray[i] = Math.min(255, Math.max(0, Math.floor(128 + wave)));
    }
  }

  /**
   * Get FFT frequency data for real-time visualizers
   * @param {Uint8Array} dataArray
   */
  getByteFrequencyData(dataArray) {
    if (this.isPlaying) {
      if (this.analyser) {
        this.analyser.getByteFrequencyData(dataArray);
      }
      if (this.isRadio) {
        let hasData = false;
        if (this.analyser) {
          for (let i = 0; i < Math.min(32, dataArray.length); i++) {
            if (dataArray[i] > 0) {
              hasData = true;
              break;
            }
          }
        }
        if (!hasData) {
          this.generateSyntheticRadioFrequencyData(dataArray);
        }
      }
    } else {
      dataArray.fill(0);
    }
  }

  /**
   * Get waveform time-domain data for visualizers
   * @param {Uint8Array} dataArray
   */
  getByteTimeDomainData(dataArray) {
    if (this.isPlaying) {
      if (this.analyser) {
        this.analyser.getByteTimeDomainData(dataArray);
      }
      if (this.isRadio) {
        let hasVariation = false;
        if (this.analyser) {
          for (let i = 0; i < Math.min(32, dataArray.length); i++) {
            if (dataArray[i] !== 128) {
              hasVariation = true;
              break;
            }
          }
        }
        if (!hasVariation) {
          this.generateSyntheticRadioTimeDomainData(dataArray);
        }
      }
    } else {
      dataArray.fill(128);
    }
  }
}

export const audioEngine = new AudioEngine();
