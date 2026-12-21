import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setupMockDom, teardownMockDom } from '../helpers/mock-dom.js';
import { AudioEngine } from '../../src/player/audio-engine.js';
import { queueManager } from '../../src/player/queue.js';
import { getDiagnosticErrors, clearDiagnosticErrors } from '../../src/utils/diagnostic-log.js';

test('Audio Engine State & Control Suite', async (t) => {
  await t.test('Initializes with default volume and inactive state', () => {
    const engine = new AudioEngine();
    assert.equal(engine.volume, 0.8);
    assert.equal(engine.muted, false);
    assert.equal(engine.isPlaying, false);
    assert.equal(engine.isRadio, false);
  });

  await t.test('Clamps volume between 0.0 and 1.0', () => {
    const engine = new AudioEngine();
    engine.setVolume(1.5);
    assert.equal(engine.volume, 1.0);

    engine.setVolume(-0.5);
    assert.equal(engine.volume, 0.0);

    engine.setVolume(0.42);
    assert.equal(engine.volume, 0.42);
  });

  await t.test('Toggles mute accurately while preserving volume level', () => {
    const engine = new AudioEngine();
    engine.setVolume(0.75);
    assert.equal(engine.muted, false);

    engine.toggleMute();
    assert.equal(engine.muted, true);
    assert.equal(engine.volume, 0.75);

    engine.toggleMute();
    assert.equal(engine.muted, false);
    assert.equal(engine.volume, 0.75);
  });

  await t.test('Notifies state listeners on state modifications', () => {
    const engine = new AudioEngine();
    let listenerState = null;
    const unsubscribe = engine.subscribe((state) => {
      listenerState = state;
    });

    engine.setVolume(0.6);
    assert.ok(listenerState);
    assert.equal(listenerState.volume, 0.6);
    assert.equal(listenerState.muted, false);

    unsubscribe();
    engine.setVolume(0.3);
    assert.equal(listenerState.volume, 0.6); // Listener no longer called
  });

  await t.test('Tracks and revokes Object URLs to prevent browser memory leaks', () => {
    const engine = new AudioEngine();
    // Simulate active URL tracking
    const fakeUrl1 = 'blob:http://localhost/fake-audio-1';
    engine.currentObjectUrl = fakeUrl1;
    engine.activeObjectUrls.add(fakeUrl1);

    assert.equal(engine.activeObjectUrls.has(fakeUrl1), true);

    // Switching to radio clears active local Object URLs
    engine.playRadio({ streamUrl: 'https://stream.radioparadise.com/mp3-320', name: 'Radio Paradise' });
    assert.equal(engine.currentObjectUrl, null);
    assert.equal(engine.isRadio, true);
  });

  await t.test('Returns silence for frequency and time-domain data when not actively playing', () => {
    const engine = new AudioEngine();
    const freqBuf = new Uint8Array(64).fill(255);
    const timeBuf = new Uint8Array(64).fill(0);

    engine.isPlaying = false;
    engine.getByteFrequencyData(freqBuf);
    engine.getByteTimeDomainData(timeBuf);

    assert.ok(freqBuf.every((v) => v === 0), 'Frequency data should be zero when stopped/paused');
    assert.ok(timeBuf.every((v) => v === 128), 'Time-domain data should be 128 (center line) when stopped/paused');
  });

  await t.test('Delegates to analyser when actively playing and analyser is connected', () => {
    const engine = new AudioEngine();
    let freqCalled = false;
    let timeCalled = false;

    engine.analyser = {
      getByteFrequencyData: (arr) => {
        freqCalled = true;
        arr.fill(150);
      },
      getByteTimeDomainData: (arr) => {
        timeCalled = true;
        arr.fill(75);
      }
    };
    engine.isPlaying = true;

    const freqBuf = new Uint8Array(32);
    const timeBuf = new Uint8Array(32);

    engine.getByteFrequencyData(freqBuf);
    engine.getByteTimeDomainData(timeBuf);

    assert.equal(freqCalled, true);
    assert.equal(timeCalled, true);
    assert.equal(freqBuf[0], 150);
    assert.equal(timeBuf[0], 75);
  });

  await t.test('playRadio updates radio state and notifies subscribers', async () => {
    const engine = new AudioEngine();
    let receivedState = null;
    engine.subscribe((state) => {
      receivedState = state;
    });

    const station = { id: 'test_station', name: 'Test Radio', streamUrl: 'https://stream.example.org/test' };
    await engine.playRadio(station);

    assert.equal(engine.isRadio, true);
    assert.equal(engine.currentStation.name, 'Test Radio');
    assert.equal(engine.currentStation.id, 'test_station');
  });

  await t.test('playRadio handles AbortError gracefully during rapid station switching', async () => {
    const engine = new AudioEngine();
    if (engine.radioAudio) {
      engine.radioAudio.play = async () => {
        const err = new Error('The play() request was interrupted by a new load request.');
        err.name = 'AbortError';
        throw err;
      };
    }

    const station = { id: 'abort_station', name: 'Abort Radio', streamUrl: 'https://stream.example.org/abort' };
    await engine.playRadio(station);
    assert.equal(engine.isRadio, true);
  });

  await t.test('Local and radio audio elements configure playsInline and do not enforce crossOrigin', () => {
    const engine = new AudioEngine();
    if (engine.audioA) {
      assert.equal(engine.audioA.playsInline, true);
      assert.notEqual(engine.audioA.crossOrigin, 'anonymous', 'audioA must not force anonymous crossOrigin on blob URLs');
    }
    if (engine.audioB) {
      assert.equal(engine.audioB.playsInline, true);
      assert.notEqual(engine.audioB.crossOrigin, 'anonymous', 'audioB must not force anonymous crossOrigin on blob URLs');
    }
    if (engine.radioAudio) {
      assert.equal(engine.radioAudio.playsInline, true);
      assert.notEqual(engine.radioAudio.crossOrigin, 'anonymous', 'radioAudio must not force anonymous crossOrigin');
    }
  });

  await t.test('unlock method resumes suspended AudioContext or initializes WebAudio', async () => {
    const prevWindow = globalThis.window;
    try {
      let resumed = false;
      globalThis.window = {
        AudioContext: class {
          constructor() {
            this.state = 'suspended';
            this.destination = {};
          }
          createGain() { return { gain: { value: 1 }, connect: () => {} }; }
          createAnalyser() { return { fftSize: 2048, smoothingTimeConstant: 0.85, connect: () => {} }; }
          createMediaElementSource() { return { connect: () => {} }; }
          resume() {
            resumed = true;
            this.state = 'running';
            return Promise.resolve();
          }
        }
      };

      const engine = new AudioEngine();
      await engine.initWebAudio();
      assert.equal(resumed, true);

      engine.audioCtx.state = 'suspended';
      resumed = false;
      engine.unlock();
      assert.equal(resumed, true);
    } finally {
      globalThis.window = prevWindow;
    }
  });

  await t.test('playRadio streams audio directly without crossOrigin blockers', async () => {
    const engine = new AudioEngine();
    let playCalled = false;

    engine.radioAudio = {
      src: '',
      volume: 1,
      removeAttribute: () => {},
      play: async () => {
        playCalled = true;
        return Promise.resolve();
      }
    };

    const station = { id: 'clean_station', name: 'Clean Radio', streamUrl: 'https://stream.example.org/live' };
    await engine.playRadio(station);

    assert.equal(playCalled, true);
    assert.equal(engine.isPlaying, true);
    assert.match(engine.radioAudio.src, /^https:\/\/stream\.example\.org\/live\?_lj_retry=\d+$/);
  });

  await t.test('playTrack resolves File from sessionRegistry and initiates playback', async () => {
    const { sessionRegistry } = await import('../../src/storage/session-registry.js');
    const engine = new AudioEngine();
    let playCalled = false;

    engine.audioB = {
      src: '',
      play: async () => {
        playCalled = true;
        return Promise.resolve();
      },
      pause: () => {}
    };
    engine.audioA = {
      src: '',
      play: async () => Promise.resolve(),
      pause: () => {}
    };

    const mockFile = { name: 'song.mp3', size: 1024, lastModified: Date.now() };
    const trackId = sessionRegistry.registerFile(mockFile, 'song.mp3');
    const track = { id: trackId, title: 'Local Song', relativePath: 'song.mp3' };

    // Mock URL.createObjectURL
    const prevCreateObjectURL = globalThis.URL?.createObjectURL;
    if (!globalThis.URL) globalThis.URL = {};
    globalThis.URL.createObjectURL = (f) => 'blob:http://localhost/song-blob-url';

    try {
      await engine.playTrack(track);
      assert.equal(playCalled, true);
      assert.equal(engine.isPlaying, true);
      assert.equal(engine.currentTrack.id, trackId);
    } finally {
      globalThis.URL.createObjectURL = prevCreateObjectURL;
    }
  });

  await t.test('playTrack queries and requests permission for stored FileSystemFileHandle', async () => {
    const engine = new AudioEngine();
    let playCalled = false;
    let queryCalled = false;
    let requestCalled = false;

    engine.audioB = {
      src: '',
      play: async () => {
        playCalled = true;
        return Promise.resolve();
      },
      pause: () => {}
    };
    engine.audioA = {
      src: '',
      play: async () => Promise.resolve(),
      pause: () => {}
    };

    const mockHandle = {
      queryPermission: async () => {
        queryCalled = true;
        return 'prompt';
      },
      requestPermission: async () => {
        requestCalled = true;
        return 'granted';
      },
      getFile: async () => ({ name: 'track.flac', size: 5000, lastModified: Date.now() })
    };

    const track = { id: 'trk_fsaa_1', title: 'FSAA Track', handle: mockHandle, relativePath: 'track.flac' };

    const prevCreateObjectURL = globalThis.URL?.createObjectURL;
    if (!globalThis.URL) globalThis.URL = {};
    globalThis.URL.createObjectURL = () => 'blob:http://localhost/fsaa-blob';

    try {
      await engine.playTrack(track);
      assert.equal(queryCalled, true);
      assert.equal(requestCalled, true);
      assert.equal(playCalled, true);
      assert.equal(engine.isPlaying, true);
    } finally {
      globalThis.URL.createObjectURL = prevCreateObjectURL;
    }
  });

  await t.test('play auto-populates queue from DB when queue is empty and starts playback', async () => {
    const { queueManager } = await import('../../src/player/queue.js');
    const { db } = await import('../../src/storage/db.js');
    const engine = new AudioEngine();
    let trackPlayed = null;

    queueManager.clear();
    engine.playTrack = async (t) => {
      trackPlayed = t;
      engine.isPlaying = true;
    };

    const prevGetAllTracks = db.getAllTracks;
    db.getAllTracks = async () => [
      { id: 'db_trk_1', title: 'DB Song 1', isMissing: 0 },
      { id: 'db_trk_2', title: 'DB Song 2', isMissing: 0 }
    ];

    try {
      await engine.play();
      assert.ok(trackPlayed);
      assert.equal(trackPlayed.id, 'db_trk_1');
      assert.equal(queueManager.items.length, 2);
    } finally {
      db.getAllTracks = prevGetAllTracks;
    }
  });

  await t.test('playRadio falls back to radioAudio when Web Audio player rejects with CORS/media error', async () => {
    const engine = new AudioEngine();
    let radioPlayCalled = false;

    engine.audioB = {
      src: '',
      crossOrigin: '',
      play: async () => {
        throw new Error('MEDIA_ELEMENT_ERROR: Format error');
      },
      pause: () => {},
      load: () => {},
      removeAttribute: () => {}
    };
    engine.audioA = {
      src: '',
      play: async () => Promise.resolve(),
      pause: () => {},
      load: () => {},
      removeAttribute: () => {}
    };
    engine.radioAudio = {
      src: '',
      crossOrigin: '',
      volume: 1,
      play: async () => {
        radioPlayCalled = true;
        return Promise.resolve();
      },
      pause: () => {},
      load: () => {},
      removeAttribute: () => {}
    };

    const station = {
      id: 'test_stream',
      name: 'Test Radio',
      streamUrl: 'https://stream.example.com/live.mp3'
    };

    await engine.playRadio(station);
    assert.equal(radioPlayCalled, true, 'radioAudio.play must be invoked as direct fallback');
    assert.equal(engine.isUsingRadioFallback, true, 'isUsingRadioFallback flag must be true');
    assert.equal(engine.getActiveAudio(), engine.radioAudio, 'getActiveAudio must return radioAudio');
    assert.equal(engine.isPlaying, true, 'isPlaying must be true');
    assert.equal(engine.streamState, 'playing', 'streamState must be playing');
    assert.equal(engine.audioB.src, '', 'audioB.src must be cleared after Web Audio failure');
  });

  await t.test('playRadio unloads radioAudio and sets streamState=error when both Web Audio and direct fallback fail', async () => {
    const engine = new AudioEngine();

    engine.audioB = {
      src: '',
      play: async () => {
        throw new Error('CORS blocked');
      },
      pause: () => {},
      load: () => {},
      removeAttribute: () => {}
    };
    engine.radioAudio = {
      src: '',
      play: async () => {
        throw new Error('Format error');
      },
      pause: () => {},
      load: () => {},
      removeAttribute: () => {}
    };

    const station = {
      id: 'failing_stream',
      name: 'Failing Radio',
      streamUrl: 'https://stream.example.com/fail.mp3'
    };

    await engine.playRadio(station);
    assert.equal(engine.isUsingRadioFallback, false, 'isUsingRadioFallback must be false');
    assert.equal(engine.isPlaying, false, 'isPlaying must be false');
    assert.equal(engine.streamState, 'error', 'streamState must be error');
    assert.equal(engine.radioAudio.src, '', 'radioAudio.src must be cleared on failure');
  });

  await t.test('play() re-invokes playRadio when isRadio is true', async () => {
    const engine = new AudioEngine();
    let playRadioStation = null;
    engine.isRadio = true;
    engine.currentStation = { id: 'station_play_test', name: 'Play Test', streamUrl: 'https://example.com/play.mp3' };
    engine.playRadio = async (st) => {
      playRadioStation = st;
      engine.isPlaying = true;
    };

    await engine.play();
    assert.ok(playRadioStation);
    assert.equal(playRadioStation.id, 'station_play_test');
    assert.equal(engine.isPlaying, true);
  });

  await t.test('stop() cleanly pauses and unloads all audio elements and resets state', () => {
    const engine = new AudioEngine();
    let pauseACalled = false;
    let pauseBCalled = false;
    let pauseRadioCalled = false;

    engine.audioA = { src: 'blob:a', pause: () => { pauseACalled = true; }, load: () => {}, removeAttribute: () => {} };
    engine.audioB = { src: 'blob:b', pause: () => { pauseBCalled = true; }, load: () => {}, removeAttribute: () => {} };
    engine.radioAudio = { src: 'https://radio', pause: () => { pauseRadioCalled = true; }, load: () => {}, removeAttribute: () => {} };
    engine.isPlaying = true;
    engine.streamState = 'playing';
    engine.isUsingRadioFallback = true;

    engine.stop();
    assert.equal(pauseACalled, true);
    assert.equal(pauseBCalled, true);
    assert.equal(pauseRadioCalled, true);
    assert.equal(engine.audioA.src, '');
    assert.equal(engine.audioB.src, '');
    assert.equal(engine.radioAudio.src, '');
    assert.equal(engine.isPlaying, false);
    assert.equal(engine.streamState, 'idle');
    assert.equal(engine.isUsingRadioFallback, false);
  });

  await t.test('seekRelative(+15) and seekRelative(-15) adjust playback position with boundary clamping', () => {
    const engine = new AudioEngine();
    let notifiedState = null;
    engine.subscribe((s) => { notifiedState = s; });

    const mockAudio = {
      currentTime: 30,
      duration: 120
    };
    engine.activePlayer = 'A';
    engine.audioA = mockAudio;

    // Test getters
    assert.equal(engine.currentTime, 30, 'engine.currentTime must reflect active audio currentTime');
    assert.equal(engine.duration, 120, 'engine.duration must reflect active audio duration');

    // Forward 15s
    engine.seekRelative(15);
    assert.equal(mockAudio.currentTime, 45, 'seekRelative(15) must advance currentTime by 15s');
    assert.equal(notifiedState.currentTime, 45, 'notifyState must broadcast updated currentTime');

    // Rewind 15s
    engine.seekRelative(-15);
    assert.equal(mockAudio.currentTime, 30, 'seekRelative(-15) must rewind currentTime by 15s');

    // Rewind past 0 clamps to 0
    engine.seekRelative(-40);
    assert.equal(mockAudio.currentTime, 0, 'seekRelative beyond start must clamp to 0');

    // Forward past duration clamps to duration
    engine.seekRelative(200);
    assert.equal(mockAudio.currentTime, 120, 'seekRelative beyond duration must clamp to duration');

    // In radio mode, seekRelative is a no-op
    engine.isRadio = true;
    engine.seekRelative(15);
    assert.equal(mockAudio.currentTime, 120, 'seekRelative in radio mode must not alter position');
    assert.equal(engine.duration, 0, 'engine.duration in radio mode must be 0');

    // Non-finite values safely no-op without mutating currentTime or throwing TypeError
    engine.isRadio = false;
    engine.seek(NaN);
    assert.equal(mockAudio.currentTime, 120, 'seek(NaN) must not alter position');
    engine.seek(Infinity);
    assert.equal(mockAudio.currentTime, 120, 'seek(Infinity) must not alter position');
    engine.seek(-Infinity);
    assert.equal(mockAudio.currentTime, 120, 'seek(-Infinity) must not alter position');
    engine.seekRelative(undefined);
    assert.equal(mockAudio.currentTime, 120, 'seekRelative(undefined) must not alter position');
    engine.seekRelative(NaN);
    assert.equal(mockAudio.currentTime, 120, 'seekRelative(NaN) must not alter position');
  });

  // =========================================================================
  // Passive Event-Driven Radio Resilience Suite (Design Doc Specification)
  // =========================================================================

  class MockAudioElement {
    constructor() {
      this.src = '';
      this.preload = 'metadata';
      this.playsInline = true;
      this.currentTime = 0;
      this.duration = 0;
      this.volume = 1;
      this.error = null;
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      if (this._listeners.has(type)) this._listeners.get(type).delete(fn);
    }
    dispatchEvent(type, eventObj = {}) {
      const handlers = this._listeners.get(type);
      if (handlers) {
        for (const h of Array.from(handlers)) {
          h({ type, target: this, ...eventObj });
        }
      }
    }
    play() {
      return Promise.resolve();
    }
    pause() {}
    load() {}
    removeAttribute() {}
    setAttribute() {}
  }

  async function withRefTimeout(promise, ms, label) {
    let safetyTimer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          safetyTimer = setTimeout(() => reject(new Error(`${label} exceeded ${ms}ms safety timeout`)), ms);
        })
      ]);
    } finally {
      clearTimeout(safetyTimer);
    }
  }

  function createMockClock() {
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    let now = 0;
    let nextId = 1;
    const timers = new Map();

    globalThis.setTimeout = (fn, delay = 0, ...args) => {
      const id = nextId++;
      const timerObj = {
        id,
        fn,
        delay: Math.max(0, delay),
        due: now + Math.max(0, delay),
        args,
        unref() { return this; }
      };
      timers.set(id, timerObj);
      return timerObj;
    };

    globalThis.clearTimeout = (timerObj) => {
      if (!timerObj) return;
      const id = typeof timerObj === 'object' ? timerObj.id : timerObj;
      timers.delete(id);
    };

    return {
      get now() { return now; },
      get timers() { return timers; },
      async tick(ms) {
        now += ms;
        let ranAny = true;
        while (ranAny) {
          ranAny = false;
          let earliest = null;
          for (const timer of timers.values()) {
            if (timer.due <= now) {
              if (!earliest || timer.due < earliest.due || (timer.due === earliest.due && timer.id < earliest.id)) {
                earliest = timer;
              }
            }
          }
          if (earliest) {
            timers.delete(earliest.id);
            earliest.fn(...earliest.args);
            await Promise.resolve();
            ranAny = true;
          }
        }
        await Promise.resolve();
      },
      restore() {
        globalThis.setTimeout = origSetTimeout;
        globalThis.clearTimeout = origClearTimeout;
      }
    };
  }

  await t.test('waiting event sets streamState = buffering and arms 20s dead-socket timer', () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.isRadio = true;
    engine.isPlaying = true;
    engine.isUsingRadioFallback = true;
    engine.streamState = 'playing';

    engine.getActiveAudio().dispatchEvent('waiting');
    assert.equal(engine.streamState, 'buffering', 'streamState must transition to buffering');
    assert.ok(engine.deadSocketTimer, 'dead-socket timer must be armed');
    engine.clearDeadSocketTimer();
  });

  await t.test('playing event sets streamState = playing, clears dead-socket timer, and resets retry counter', () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.isRadio = true;
    engine.isPlaying = true;
    engine.isUsingRadioFallback = true;
    engine.streamState = 'buffering';
    engine.startDeadSocketTimer();
    engine.reconnectAttempts = 3;

    assert.ok(engine.deadSocketTimer, 'dead-socket timer should be active before playing');

    engine.getActiveAudio().dispatchEvent('playing');
    assert.equal(engine.streamState, 'playing', 'streamState must transition to playing');
    assert.equal(engine.deadSocketTimer, null, 'dead-socket timer must be cleared');
    assert.equal(engine.reconnectAttempts, 0, 'reconnectAttempts must be reset to 0');
  });

  await t.test('canplay event clears dead-socket timer, resets reconnectAttempts, and sets streamState = playing when playing', () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.isRadio = true;
    engine.isPlaying = true;
    engine.isUsingRadioFallback = true;
    engine.streamState = 'buffering';
    engine.startDeadSocketTimer();
    engine.reconnectAttempts = 3;

    engine.getActiveAudio().dispatchEvent('canplay');
    assert.equal(engine.streamState, 'playing', 'streamState must transition to playing on canplay');
    assert.equal(engine.deadSocketTimer, null, 'dead-socket timer must be cleared on canplay');
    assert.equal(engine.reconnectAttempts, 0, 'reconnectAttempts must be reset to 0 on canplay');
  });

  await t.test('playRadio successfully falls back to radioAudio when Web Audio play rejection dispatches DOM error event', async () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let radioAudioPlayCalled = false;
    // When Web Audio element (audioB) plays, simulate CORS / format failure
    // where the browser dispatches a DOM 'error' event and rejects play()
    engine.audioB.play = async () => {
      engine.audioB.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error / CORS' };
      engine.audioB.dispatchEvent('error');
      throw new Error('MEDIA_ELEMENT_ERROR: Format error / CORS');
    };

    engine.radioAudio.play = async () => {
      radioAudioPlayCalled = true;
      return Promise.resolve();
    };

    const station = {
      id: 'cors_station',
      name: 'CORS Radio',
      streamUrl: 'https://stream.example.com/cors.mp3'
    };

    await engine.playRadio(station);

    assert.equal(radioAudioPlayCalled, true, 'radioAudio.play must be invoked as direct fallback');
    assert.equal(engine.isUsingRadioFallback, true, 'isUsingRadioFallback flag must be true');
    assert.equal(engine.getActiveAudio(), engine.radioAudio, 'getActiveAudio must return radioAudio');
    assert.equal(engine.isPlaying, true, 'isPlaying must be true');
    assert.equal(engine.streamState, 'playing', 'streamState must transition to playing');
  });

  await t.test('20s dead-socket expiration triggers reconnect with immediate: true', async () => {
    const clock = createMockClock();
    try {
      const engine = new AudioEngine();
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();

      engine.isRadio = true;
      engine.isPlaying = true;
      engine.isUsingRadioFallback = true;
      engine.streamState = 'buffering';
      engine.currentStation = { id: 's1', name: 'Station 1', streamUrl: 'https://stream.example.com/live' };

      let reconnectCalledWith = null;
      engine.reconnectRadioStream = (opts) => {
        reconnectCalledWith = opts;
      };

      engine.startDeadSocketTimer();

      await clock.tick(19999);
      assert.equal(reconnectCalledWith, null, 'reconnect must not fire before 20s');

      await clock.tick(1);
      assert.ok(reconnectCalledWith, 'reconnect must fire at exactly 20s');
      assert.equal(reconnectCalledWith.immediate, true, 'dead-socket reconnect must be immediate');
    } finally {
      clock.restore();
    }
  });

  await t.test('error event triggers exponential backoff reconnect with up to 5 retries (1s, 2s, 4s, 8s, 16s) and cache-busting', async () => {
    const clock = createMockClock();
    try {
      const engine = new AudioEngine();
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();

      engine.isRadio = true;
      engine.isPlaying = true;
      engine.isUsingRadioFallback = true;
      engine.streamState = 'playing';
      engine.currentStation = { id: 'test_s', name: 'Test', streamUrl: 'https://stream.example.com/live' };

      const attemptedUrls = [];
      engine.executeStreamPlayback = async (station, url) => {
        attemptedUrls.push(url);
        throw new Error('Network stream failed');
      };

      // Trigger error on active element
      engine.getActiveAudio().dispatchEvent('error');

      // Attempt 1: backoff delay = 1000ms (1s)
      assert.equal(engine.streamState, 'reconnecting', 'State should be reconnecting');
      assert.equal(engine.reconnectAttempts, 1, 'Attempt 1');
      await clock.tick(999);
      assert.equal(attemptedUrls.length, 0, 'Should not execute playback before 1s');
      await clock.tick(1);
      assert.equal(attemptedUrls.length, 1, 'Attempt 1 executed after 1s');
      assert.ok(attemptedUrls[0].includes('_lj_retry='), 'Retry URL must include cache-busting _lj_retry');

      // Attempt 2: backoff delay = 2000ms (2s)
      assert.equal(engine.reconnectAttempts, 2, 'Attempt 2 scheduled');
      await clock.tick(1999);
      assert.equal(attemptedUrls.length, 1);
      await clock.tick(1);
      assert.equal(attemptedUrls.length, 2, 'Attempt 2 executed after 2s');

      // Attempt 3: backoff delay = 4000ms (4s)
      assert.equal(engine.reconnectAttempts, 3, 'Attempt 3 scheduled');
      await clock.tick(4000);
      assert.equal(attemptedUrls.length, 3, 'Attempt 3 executed after 4s');

      // Attempt 4: backoff delay = 8000ms (8s)
      assert.equal(engine.reconnectAttempts, 4, 'Attempt 4 scheduled');
      await clock.tick(8000);
      assert.equal(attemptedUrls.length, 4, 'Attempt 4 executed after 8s');

      // Attempt 5: backoff delay = 16000ms (16s)
      assert.equal(engine.reconnectAttempts, 5, 'Attempt 5 scheduled');
      await clock.tick(16000);
      assert.equal(attemptedUrls.length, 5, 'Attempt 5 executed after 16s');
    } finally {
      clock.restore();
    }
  });

  await t.test('5 failed retries transitions to streamState = error and halts playback', async () => {
    const clock = createMockClock();
    try {
      const engine = new AudioEngine();
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();

      engine.isRadio = true;
      engine.isPlaying = true;
      engine.isUsingRadioFallback = true;
      engine.streamState = 'playing';
      engine.currentStation = { id: 'fail_s', name: 'Fail Station', streamUrl: 'https://stream.example.com/fail' };

      engine.executeStreamPlayback = async () => {
        throw new Error('Always fail');
      };

      engine.getActiveAudio().dispatchEvent('error');

      // Tick through all 5 retries: 1s + 2s + 4s + 8s + 16s = 31000ms
      await clock.tick(1000); // retry 1
      await clock.tick(2000); // retry 2
      await clock.tick(4000); // retry 3
      await clock.tick(8000); // retry 4
      await clock.tick(16000); // retry 5 (fails)

      assert.equal(engine.streamState, 'error', 'Must transition to error state after 5 failed retries');
      assert.equal(engine.isPlaying, false, 'Playback must be halted after 5 failed retries');
      assert.equal(engine.reconnectTimer, null, 'Reconnect timer must be cleared');
      assert.equal(engine.deadSocketTimer, null, 'Dead socket timer must be cleared');
    } finally {
      clock.restore();
    }
  });

  await t.test('offline window event sets buffering and suspends timers', () => {
    setupMockDom();
    try {
      const engine = new AudioEngine();
      engine.isRadio = true;
      engine.isPlaying = true;
      engine.streamState = 'playing';
      engine.startDeadSocketTimer();
      engine.reconnectTimer = { id: 99 };

      assert.ok(engine.deadSocketTimer, 'Dead socket timer should be set');
      assert.ok(engine.reconnectTimer, 'Reconnect timer should be set');

      window.dispatchEvent(new Event('offline'));

      assert.equal(engine.streamState, 'buffering', 'offline event must set streamState to buffering');
      assert.equal(engine.deadSocketTimer, null, 'offline event must suspend/clear dead socket timer');
      assert.equal(engine.reconnectTimer, null, 'offline event must suspend/clear reconnect timer');
    } finally {
      teardownMockDom();
    }
  });

  await t.test('online window event debounces 800ms and recovers active playback without retriggering on error state', async () => {
    setupMockDom();
    const clock = createMockClock();
    try {
      const engine = new AudioEngine();
      engine.isRadio = true;
      engine.isPlaying = true;
      engine.streamState = 'buffering';
      engine.currentStation = { id: 'online_s', name: 'Online Radio', streamUrl: 'https://stream.example.com/live' };

      let reconnectCount = 0;
      engine.reconnectRadioStream = ({ force, immediate }) => {
        reconnectCount++;
        assert.equal(force, true);
        assert.equal(immediate, true);
      };

      // First online event
      window.dispatchEvent(new Event('online'));
      await clock.tick(400);
      assert.equal(reconnectCount, 0, 'Should not reconnect before 800ms debounce');

      // Second online event before 800ms expires (debounce reset)
      window.dispatchEvent(new Event('online'));
      await clock.tick(799);
      assert.equal(reconnectCount, 0, 'Debounced timer should reset on subsequent online event');

      await clock.tick(1);
      assert.equal(reconnectCount, 1, 'Should trigger reconnect at exactly 800ms after last online event');

      // If streamState was explicitly error, online event must NOT auto-reconnect
      reconnectCount = 0;
      engine.streamState = 'error';
      window.dispatchEvent(new Event('online'));
      await clock.tick(1000);
      assert.equal(reconnectCount, 0, 'online event must NOT auto-reconnect if streamState is error');
    } finally {
      clock.restore();
      teardownMockDom();
    }
  });

  await t.test('Concurrency guards: pause(), stop(), and track switches cancel in-flight playback and clear all timers', async () => {
    const clock = createMockClock();
    try {
      const engine = new AudioEngine();
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();

      engine.isRadio = true;
      engine.isPlaying = true;
      engine.streamState = 'reconnecting';
      engine.startDeadSocketTimer();
      engine.reconnectAttempts = 3;

      const genBeforePause = engine.playbackGeneration;
      engine.pause();

      assert.equal(engine.deadSocketTimer, null, 'pause() must clear deadSocketTimer');
      assert.equal(engine.reconnectTimer, null, 'pause() must clear reconnectTimer');
      assert.equal(engine.reconnectAttempts, 0, 'pause() must reset reconnectAttempts');
      assert.ok(engine.playbackGeneration > genBeforePause, 'pause() must increment playbackGeneration');
      assert.equal(engine.isPlaying, false, 'pause() must set isPlaying = false');
      assert.equal(engine.streamState, 'idle', 'pause() must set streamState = idle');

      // Test stop()
      engine.isRadio = true;
      engine.isPlaying = true;
      engine.streamState = 'buffering';
      engine.startDeadSocketTimer();
      engine.reconnectAttempts = 2;
      const genBeforeStop = engine.playbackGeneration;

      engine.stop();
      assert.equal(engine.deadSocketTimer, null, 'stop() must clear deadSocketTimer');
      assert.equal(engine.reconnectTimer, null, 'stop() must clear reconnectTimer');
      assert.equal(engine.reconnectAttempts, 0, 'stop() must reset reconnectAttempts');
      assert.ok(engine.playbackGeneration > genBeforeStop, 'stop() must increment playbackGeneration');
      assert.equal(engine.streamState, 'idle', 'stop() must set streamState = idle');

      // Test track switch (playTrack)
      engine.isRadio = true;
      engine.isPlaying = true;
      engine.currentStation = { id: 's1' };
      engine.startDeadSocketTimer();
      engine.reconnectAttempts = 4;
      const genBeforeTrack = engine.playbackGeneration;

      await engine.playTrack({ id: 't1', title: 'Local Track' });
      assert.equal(engine.deadSocketTimer, null, 'playTrack must clear deadSocketTimer');
      assert.equal(engine.reconnectTimer, null, 'playTrack must clear reconnectTimer');
      assert.equal(engine.reconnectAttempts, 0, 'playTrack must reset reconnectAttempts');
      assert.ok(engine.playbackGeneration > genBeforeTrack, 'playTrack must increment playbackGeneration');
      assert.equal(engine.isRadio, false, 'playTrack must switch isRadio to false');
    } finally {
      clock.restore();
    }
  });

  await t.test('currentTime getter and setter operate correctly with and without active audio', () => {
    const engine = new AudioEngine();
    // 1. Without active audio element
    engine.audioA = null;
    engine.audioB = null;

    engine.currentTime = 42.5;
    assert.equal(engine.currentTime, 42.5, 'Getter should return _savedTime when no active audio');

    // Clamping & validation
    engine.currentTime = -10;
    assert.equal(engine.currentTime, 0, 'Negative value should clamp to 0');

    engine.currentTime = NaN;
    assert.equal(engine.currentTime, 0, 'NaN should clamp to 0');

    engine.currentTime = Infinity;
    assert.equal(engine.currentTime, 0, 'Infinity should clamp to 0');

    // 2. With active audio element
    const mockAudio = { currentTime: 0, src: 'blob:test' };
    engine.audioA = mockAudio;
    engine.activePlayer = 'A';
    engine.isRadio = false;

    // Verify Defect 1: when mockAudio.currentTime = 0 with active src,
    // engine.currentTime must return 0 (not falling back to _savedTime).
    engine._savedTime = 55.5;
    mockAudio.currentTime = 0;
    assert.equal(engine.currentTime, 0, 'engine.currentTime must return 0 when active audio has src, not falling back to _savedTime');

    engine.currentTime = 88.5;
    assert.equal(mockAudio.currentTime, 88.5, 'Setter should update active audio.currentTime');
    assert.equal(engine.currentTime, 88.5, 'Getter should return active audio.currentTime');

    mockAudio.currentTime = 120;
    assert.equal(engine.currentTime, 120, 'Getter should track active audio currentTime changes');

    // When mockAudio.currentTime is reset back to 0 with valid src, it must return 0 even if _savedTime > 0
    mockAudio.currentTime = 0;
    engine._savedTime = 99.9;
    assert.equal(engine.currentTime, 0, 'engine.currentTime must return 0 when mockAudio.currentTime is 0 with valid src');
  });

  await t.test('duration getter and setter operate correctly', () => {
    const engine = new AudioEngine();
    engine.audioA = null;
    engine.audioB = null;

    engine.duration = 195.4;
    assert.equal(engine.duration, 195.4, 'Getter should return _savedDuration when no audio or track');

    // Clamping
    engine.duration = -20;
    assert.equal(engine.duration, 0, 'Negative duration should clamp to 0');

    engine.duration = NaN;
    assert.equal(engine.duration, 0, 'NaN duration should clamp to 0');

    // Radio returns 0 duration
    engine.duration = 300;
    engine.isRadio = true;
    assert.equal(engine.duration, 0, 'Radio must always return 0 duration');
    engine.isRadio = false;

    // Track duration precedence over saved duration when audio has no duration
    engine.currentTrack = { duration: 250 };
    assert.equal(engine.duration, 250, 'Track duration should take precedence over _savedDuration');

    // Active audio duration takes precedence
    engine.audioA = { duration: 320 };
    engine.activePlayer = 'A';
    assert.equal(engine.duration, 320, 'Active audio duration should take highest precedence');

    // Non-finite duration (Infinity / NaN) should be sanitized and fall back to track duration
    engine.audioA = { duration: Infinity };
    engine.currentTrack = { duration: 250 };
    assert.equal(engine.duration, 250, 'Non-finite audio.duration should fall back to track duration');

    // When both audio and track have non-finite duration, fallback to saved duration or 0
    engine.currentTrack = { duration: 0 };
    engine.duration = 100;
    assert.equal(engine.duration, 100, 'Non-finite audio and track duration should fall back to _savedDuration');

    engine.duration = Infinity;
    assert.equal(engine._savedDuration, 0, 'setter must not accept Infinity');
  });

  await t.test('engine.play() passes saved time to playTrack and resets saved time', async () => {
    const engine = new AudioEngine();
    engine.audioA = null;
    engine.audioB = null;
    engine.isRadio = false;

    // Set saved time
    engine.currentTime = 73.5;
    assert.equal(engine.currentTime, 73.5);

    let playedTrack = null;
    let playedStartPosition = null;
    engine.playTrack = async (track, startPosition) => {
      playedTrack = track;
      playedStartPosition = startPosition;
    };

    // Set up queue with a mock track
    const mockTrack = { id: 'trk-cold', title: 'Cold Resume Track', duration: 200 };
    queueManager.setQueue([mockTrack], 0);

    await engine.play();

    assert.deepEqual(playedTrack, mockTrack, 'play() should pass queue item track to playTrack');
    assert.equal(playedStartPosition, 73.5, 'play() should pass saved start position to playTrack');
    assert.equal(engine._savedTime, 0, '_savedTime must be reset to 0 after starting playback');
  });

  await t.test('_savedTime lifecycle across playTrack(), seek(), and stop()', async () => {
    const { sessionRegistry } = await import('../../src/storage/session-registry.js');
    const engine = new AudioEngine();
    assert.equal(engine._savedTime, 0, '_savedTime initializes to 0');

    engine.audioB = {
      src: '',
      currentTime: 0,
      duration: 180,
      play: async () => Promise.resolve(),
      pause: () => {},
      removeAttribute: () => {},
      load: () => {}
    };
    engine.audioA = {
      src: '',
      currentTime: 0,
      duration: 180,
      play: async () => Promise.resolve(),
      pause: () => {},
      removeAttribute: () => {},
      load: () => {}
    };

    const mockFile = { name: 'lifecycle.mp3', size: 2048, lastModified: Date.now() };
    const trackId = sessionRegistry.registerFile(mockFile, 'lifecycle.mp3');
    const track = { id: trackId, title: 'Lifecycle Song', relativePath: 'lifecycle.mp3', duration: 180 };

    const prevCreateObjectURL = globalThis.URL?.createObjectURL;
    if (!globalThis.URL) globalThis.URL = {};
    globalThis.URL.createObjectURL = () => 'blob:http://localhost/lifecycle-blob-url';

    try {
      // 1. playTrack with startPosition updates _savedTime
      await engine.playTrack(track, 42.5);
      assert.equal(engine._savedTime, 42.5, 'playTrack(track, 42.5) sets _savedTime to startPosition');

      // 2. seek(target) updates _savedTime to target
      engine.seek(85);
      assert.equal(engine._savedTime, 85, 'seek(85) updates _savedTime to 85');

      // 3. stop() resets _savedTime to 0
      engine.stop();
      assert.equal(engine._savedTime, 0, 'stop() resets _savedTime to 0');
    } finally {
      globalThis.URL.createObjectURL = prevCreateObjectURL;
    }
  });

  await t.test('MediaSession registers standard action handlers including stop', () => {
    const { navigator } = setupMockDom();
    try {
      const engine = new AudioEngine();
      let stopCalled = false;
      engine.stop = () => { stopCalled = true; };

      assert.ok(navigator.mediaSession, 'navigator.mediaSession is present');
      const registered = Array.from(navigator.mediaSession.actionHandlers.keys());
      assert.ok(registered.includes('play'), 'registers play');
      assert.ok(registered.includes('pause'), 'registers pause');
      assert.ok(registered.includes('stop'), 'registers stop');
      assert.ok(registered.includes('previoustrack'), 'registers previoustrack');
      assert.ok(registered.includes('nexttrack'), 'registers nexttrack');
      assert.ok(registered.includes('seekbackward'), 'registers seekbackward');
      assert.ok(registered.includes('seekforward'), 'registers seekforward');
      assert.ok(registered.includes('seekto'), 'registers seekto');

      const stopHandler = navigator.mediaSession.actionHandlers.get('stop');
      assert.equal(typeof stopHandler, 'function');
      stopHandler();
      assert.equal(stopCalled, true, 'stop handler delegates to engine.stop()');

      engine.destroy();
    } finally {
      teardownMockDom();
    }
  });

  await t.test('MediaSession playbackState updates reactively across play, pause, and stop', () => {
    const { navigator } = setupMockDom();
    try {
      const engine = new AudioEngine();
      engine.currentTrack = { id: 't1', title: 'Test Track', duration: 120 };

      // 1. Initial state without playback
      engine.notifyState();
      assert.equal(navigator.mediaSession.playbackState, 'paused');

      // 2. Playing state
      engine.isPlaying = true;
      engine.notifyState();
      assert.equal(navigator.mediaSession.playbackState, 'playing');

      // 3. Pause
      engine.pause();
      assert.equal(navigator.mediaSession.playbackState, 'paused');

      // 4. Stop
      engine.stop();
      assert.equal(navigator.mediaSession.playbackState, 'none');

      engine.destroy();
      assert.equal(navigator.mediaSession.playbackState, 'none');
    } finally {
      teardownMockDom();
    }
  });

  await t.test('syncMediaSessionPosition safely handles finite durations and ignores non-finite values', () => {
    const { navigator } = setupMockDom();
    try {
      const engine = new AudioEngine();
      engine.currentTrack = { id: 't1', title: 'Test Track', duration: 180 };
      engine.audioA = { currentTime: 45, duration: 180, playbackRate: 1 };
      engine.activePlayer = 'A';

      // Finite duration sync
      engine.syncMediaSessionPosition();
      assert.ok(navigator.mediaSession.positionState, 'positionState was set');
      assert.equal(navigator.mediaSession.positionState.duration, 180);
      assert.equal(navigator.mediaSession.positionState.position, 45);

      // Reset and test with Infinity duration (should not crash with TypeError or pass Infinity)
      navigator.mediaSession.positionState = null;
      engine.audioA.duration = Infinity;
      engine.currentTrack.duration = 0;
      engine._savedDuration = 0;
      assert.doesNotThrow(() => {
        engine.syncMediaSessionPosition();
      }, 'Must not throw TypeError on non-finite duration');
      assert.equal(navigator.mediaSession.positionState, null, 'positionState remains null when duration is indeterminate');

      engine.destroy();
    } finally {
      teardownMockDom();
    }
  });

  await t.test('AudioContext statechange auto-resumes when suspended during active playback', async () => {
    const prevWindow = globalThis.window;
    let resumeCalled = false;
    let stateChangeHandler = null;

    globalThis.window = {
      AudioContext: class {
        constructor() {
          this.state = 'running';
          this.destination = {};
        }
        createGain() { return { gain: { value: 1 }, connect: () => {} }; }
        createAnalyser() { return { fftSize: 2048, smoothingTimeConstant: 0.85, connect: () => {} }; }
        createBiquadFilter() { return { connect: () => {}, frequency: { value: 0 }, gain: { value: 0 }, Q: { value: 0 } }; }
        createMediaElementSource() { return { connect: () => {} }; }
        addEventListener(event, handler) {
          if (event === 'statechange') {
            stateChangeHandler = handler;
          }
        }
        removeEventListener() {}
        resume() {
          resumeCalled = true;
          this.state = 'running';
          return Promise.resolve();
        }
      }
    };

    try {
      const engine = new AudioEngine();
      await engine.initWebAudio();
      assert.ok(stateChangeHandler, 'statechange listener registered on AudioContext');

      // If engine is not playing, statechange should not auto-resume
      engine.isPlaying = false;
      engine.audioCtx.state = 'suspended';
      resumeCalled = false;
      stateChangeHandler();
      assert.equal(resumeCalled, false, 'Does not resume when engine is not playing');

      // If engine IS playing and state becomes suspended, auto-resumes
      engine.isPlaying = true;
      stateChangeHandler();
      assert.equal(resumeCalled, true, 'Auto-resumes AudioContext when suspended during active playback');

      engine.destroy();
    } finally {
      globalThis.window = prevWindow;
    }
  });

  await t.test('visibilitychange foreground event ensures AudioContext is active and recovers paused audio', () => {
    const { document } = setupMockDom();
    try {
      const engine = new AudioEngine();
      engine.isPlaying = true;
      let playTriggered = false;
      let ensureAudioContextCalled = false;

      engine.ensureAudioContextActive = async () => {
        ensureAudioContextCalled = true;
      };

      const mockAudio = {
        paused: true,
        play: async () => {
          playTriggered = true;
        }
      };
      engine.audioA = mockAudio;
      engine.activePlayer = 'A';

      // Simulate app coming to foreground
      document.visibilityState = 'visible';
      document.dispatchEvent(new globalThis.Event('visibilitychange'));

      assert.equal(ensureAudioContextCalled, true, 'Calls ensureAudioContextActive on foregrounding');
      assert.equal(playTriggered, true, 'Calls audio.play() to recover paused audio element');

      engine.destroy();
    } finally {
      teardownMockDom();
    }
  });

  await t.test('probeTrackDuration uses an isolated probe and never modifies active playback element currentTime', () => {
    const prevAudio = globalThis.Audio;
    let probeInstantiated = false;
    let probeSeekedTo = null;
    let probeMuted = false;
    let probeSrc = null;

    globalThis.Audio = class {
      constructor() {
        probeInstantiated = true;
        this.muted = false;
        this.preload = '';
        this.duration = Infinity;
        this._listeners = {};
      }
      set muted(val) {
        probeMuted = val;
      }
      get muted() {
        return probeMuted;
      }
      set src(val) {
        probeSrc = val;
        // Simulate loadedmetadata
        if (this._listeners['loadedmetadata']) {
          this._listeners['loadedmetadata']();
        }
      }
      set currentTime(val) {
        probeSeekedTo = val;
        this.duration = 7656.321;
        // Simulate seeked
        if (this._listeners['seeked']) {
          this._listeners['seeked']();
        }
      }
      addEventListener(event, handler) {
        this._listeners[event] = handler;
      }
      removeEventListener(event) {
        delete this._listeners[event];
      }
      load() {}
    };

    try {
      const engine = new AudioEngine();
      const mockActiveAudio = { currentTime: 0, duration: Infinity, paused: false, src: 'blob:active-media' };
      engine.audioA = mockActiveAudio;
      engine.activePlayer = 'A';
      engine.isPlaying = true;

      const track = { id: 'trk_long', title: 'Long Song', duration: 0 };
      engine.currentTrack = track;

      engine.probeTrackDuration('blob:active-media', track);

      assert.equal(probeInstantiated, true, 'Probe Audio element was instantiated');
      assert.equal(probeMuted, true, 'Probe element must be muted');
      assert.equal(probeSeekedTo, 1e101, 'Probe sought to 1e101 to force duration calculation');
      assert.equal(track.duration, 7656.321, 'Target track duration resolved to 7656.321');
      assert.equal(mockActiveAudio.currentTime, 0, 'Active playback audio.currentTime must remain 0 and NEVER be seeked by probe');
      assert.equal(track._isProbingDuration, false, '_isProbingDuration flag cleared after probe completion');

      // Concurrent invocation while _isProbingDuration is true should skip probe
      probeInstantiated = false;
      track._isProbingDuration = true;
      track.duration = 0;
      engine.probeTrackDuration('blob:active-media', track);
      assert.equal(probeInstantiated, false, 'probeTrackDuration skips probing when probe is already in-flight');

      // Subsequent call when track.duration is already positive should skip probe
      track._isProbingDuration = false;
      track.duration = 7656.321;
      probeInstantiated = false;
      engine.probeTrackDuration('blob:active-media', track);
      assert.equal(probeInstantiated, false, 'probeTrackDuration skips probing when track already has duration');
    } finally {
      globalThis.Audio = prevAudio;
    }
  });

  await t.test('pause event updates isPlaying to false and sets mediaSession playbackState to paused even when document is hidden', () => {
    const { document, navigator } = setupMockDom();
    try {
      const engine = new AudioEngine();
      const mockAudio = {
        paused: true,
        addEventListener: (event, handler) => {
          mockAudio['_' + event] = handler;
        }
      };
      engine.audioA = mockAudio;
      engine.activePlayer = 'A';
      engine.currentTrack = { id: 't1', title: 'Track 1', duration: 180 };
      engine.isPlaying = true;
      engine.notifyState();
      assert.equal(navigator.mediaSession.playbackState, 'playing');

      // Simulate browser background suspension where document.hidden = true and audio fires pause
      document.hidden = true;
      document.visibilityState = 'hidden';

      let pauseHandler = null;
      mockAudio.addEventListener = (event, handler) => {
        if (event === 'pause') pauseHandler = handler;
      };
      engine.initAudioElements();

      assert.ok(pauseHandler, 'pause handler registered');
      pauseHandler();

      assert.equal(engine.isPlaying, false, 'engine.isPlaying must be false after audio pause in background');
      assert.equal(navigator.mediaSession.playbackState, 'paused', 'mediaSession.playbackState must be paused so lockscreen shows Play button');
    } finally {
      teardownMockDom();
    }
  });

  await t.test('AudioContext constructor is initialized with latencyHint: playback for Android background audio preservation', async () => {
    const prevWindow = globalThis.window;
    let passedOptions = null;
    globalThis.window = {
      AudioContext: class {
        constructor(options) {
          passedOptions = options;
          this.state = 'running';
          this.destination = {};
        }
        createGain() { return { gain: { value: 1 }, connect: () => {} }; }
        createAnalyser() { return { fftSize: 2048, smoothingTimeConstant: 0.85, connect: () => {} }; }
        createBiquadFilter() { return { connect: () => {}, frequency: { value: 0 }, gain: { value: 0 }, Q: { value: 0 } }; }
        createMediaElementSource() { return { connect: () => {} }; }
        resume() { return Promise.resolve(); }
      }
    };

    try {
      const engine = new AudioEngine();
      await engine.initWebAudio();
      assert.ok(passedOptions, 'Options were passed to AudioContext constructor');
      assert.equal(passedOptions.latencyHint, 'playback', 'latencyHint must be playback to enable power-saving mode on Android AAudio');
      engine.destroy();
    } finally {
      globalThis.window = prevWindow;
    }
  });

  await t.test('play() from EOF resets currentTime to 0 and seek() resumes playback if engine was playing', async () => {
    const engine = new AudioEngine();
    let playCalled = false;
    const mockAudio = {
      src: 'blob:test',
      currentTime: 120,
      duration: 120,
      paused: true,
      play: async () => {
        playCalled = true;
        mockAudio.paused = false;
      }
    };
    engine.audioA = mockAudio;
    engine.activePlayer = 'A';
    engine.currentTrack = { id: 't1', title: 'Track 1', duration: 120 };

    // 1. Play from EOF
    await engine.play();
    assert.equal(mockAudio.currentTime, 0, 'play() at EOF resets currentTime to 0');
    assert.equal(playCalled, true, 'play() called audio.play()');
    assert.equal(engine.isPlaying, true, 'engine.isPlaying is true');

    // 2. Seeking while engine isPlaying resumes playback if paused
    mockAudio.paused = true;
    playCalled = false;
    engine.seek(30);
    assert.equal(mockAudio.currentTime, 30, 'seek() updated currentTime to 30');
    assert.equal(playCalled, true, 'seek() resumed paused audio element when engine.isPlaying is true');
  });

  await t.test('Non-CORS initial connect firing play, waiting, and error before play() rejects falls back cleanly to radioAudio without reconnect or generation bump', async () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let reconnectCalled = false;
    engine.reconnectRadioStream = () => {
      reconnectCalled = true;
    };

    let genDuringConnect = null;
    engine.audioB.play = async () => {
      genDuringConnect = engine.playbackGeneration;
      engine.audioB.dispatchEvent('play');
      engine.audioB.dispatchEvent('waiting');
      engine.audioB.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: CORS' };
      engine.audioB.dispatchEvent('error');
      throw new Error('MEDIA_ELEMENT_ERROR: CORS');
    };

    let radioAudioPlayCalled = false;
    engine.radioAudio.play = async () => {
      radioAudioPlayCalled = true;
      return Promise.resolve();
    };

    const station = {
      id: 'nts_radio_1',
      name: 'NTS Radio 1',
      streamUrl: 'https://stream-relay-geo.ntslive.net/stream'
    };

    await engine.playRadio(station);

    assert.equal(reconnectCalled, false, 'reconnectRadioStream must NOT be called during Web Audio initial connect failure');
    assert.equal(engine.playbackGeneration, genDuringConnect, 'playbackGeneration must NOT be bumped before radioAudio fallback');
    assert.equal(radioAudioPlayCalled, true, 'radioAudio.play must be called as fallback');
    assert.equal(engine.isUsingRadioFallback, true, 'isUsingRadioFallback must be true');
    assert.equal(engine.streamState, 'playing', 'streamState must be playing');
    assert.equal(engine.isPlaying, true, 'isPlaying must be true');
    assert.equal(engine.deadSocketTimer, null, 'deadSocketTimer must NOT be armed during initial connecting');
  });

  await t.test('Non-CORS reconnect (streamState=reconnecting) firing waiting and error falls back cleanly to radioAudio', async () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let reconnectCalled = false;
    engine.reconnectRadioStream = () => {
      reconnectCalled = true;
    };

    const station = {
      id: 'stanford_kzsu',
      name: 'KZSU Stanford',
      streamUrl: 'https://kzsu-streams.stanford.edu/kzsu-1-128.mp3'
    };

    engine.isRadio = true;
    engine.isPlaying = true;
    engine.streamState = 'reconnecting';
    engine.currentStation = station;
    const gen = ++engine.playbackGeneration;

    engine.audioB.play = async () => {
      engine.audioB.dispatchEvent('waiting');
      engine.audioB.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: CORS' };
      engine.audioB.dispatchEvent('error');
      throw new Error('MEDIA_ELEMENT_ERROR: CORS');
    };

    let radioAudioPlayCalled = false;
    engine.radioAudio.play = async () => {
      radioAudioPlayCalled = true;
      return Promise.resolve();
    };

    await engine.executeStreamPlayback(station, station.streamUrl, gen);

    assert.equal(reconnectCalled, false, 'reconnectRadioStream must NOT be called during Web Audio reconnect fallback');
    assert.equal(engine.playbackGeneration, gen, 'playbackGeneration must NOT be bumped during reconnect fallback');
    assert.equal(radioAudioPlayCalled, true, 'radioAudio.play must be called as fallback during reconnect');
    assert.equal(engine.isUsingRadioFallback, true, 'isUsingRadioFallback must be true');
    assert.equal(engine.streamState, 'playing', 'streamState must transition to playing');
    assert.equal(engine.isPlaying, true, 'isPlaying must remain true');
    assert.equal(engine.deadSocketTimer, null, 'deadSocketTimer must NOT be armed during reconnecting');
  });

  await t.test('Switching between radioAudio fallback stations where radioAudio.pause() dispatches pause must not clobber streamState or isPlaying', async () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.radioAudio.pause = () => {
      engine.radioAudio.dispatchEvent('pause');
    };

    engine.audioB.play = async () => {
      throw new Error('CORS blocked station 1');
    };
    engine.audioA.play = async () => {
      throw new Error('CORS blocked station 2');
    };
    engine.radioAudio.play = async () => Promise.resolve();

    const station1 = { id: 'non_cors_1', name: 'Non CORS 1', streamUrl: 'https://stream.example.org/1.mp3' };
    const station2 = { id: 'non_cors_2', name: 'Non CORS 2', streamUrl: 'https://stream.example.org/2.mp3' };

    await engine.playRadio(station1);
    assert.equal(engine.isUsingRadioFallback, true);
    assert.equal(engine.streamState, 'playing');
    assert.equal(engine.isPlaying, true);

    const emittedStates = [];
    const unsubscribe = engine.subscribe((state) => {
      emittedStates.push({ isPlaying: state.isPlaying, streamState: state.streamState });
    });

    await engine.playRadio(station2);
    unsubscribe();

    assert.equal(
      emittedStates.some((s) => s.streamState === 'idle'),
      false,
      `Switch must not emit idle; emitted: ${JSON.stringify(emittedStates)}`
    );
    const connectingIdx = emittedStates.findIndex((s) => s.isPlaying === false && s.streamState === 'connecting');
    const playingIdx = emittedStates.findIndex((s) => s.isPlaying === true && s.streamState === 'playing');
    assert.ok(connectingIdx !== -1, `Switch must emit { isPlaying: false, streamState: 'connecting' }; emitted: ${JSON.stringify(emittedStates)}`);
    assert.ok(playingIdx > connectingIdx, `Switch must emit { isPlaying: true, streamState: 'playing' } after connecting; emitted: ${JSON.stringify(emittedStates)}`);
    assert.equal(engine.isUsingRadioFallback, true);
    assert.equal(engine.streamState, 'playing');
    assert.equal(engine.isPlaying, true);
    assert.equal(engine.currentStation.id, 'non_cors_2');
  });

  await t.test('Mid-stream waiting while playing transitions to buffering and mid-stream error triggers reconnectRadioStream', () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let reconnectCount = 0;
    let lastReconnectOpts = null;
    engine.reconnectRadioStream = (opts) => {
      reconnectCount++;
      lastReconnectOpts = opts;
    };

    engine.isRadio = true;
    engine.isPlaying = true;
    engine.isUsingRadioFallback = false;
    engine.activePlayer = 'A';
    engine.audioA.src = 'https://stream.example.org/live.mp3';
    engine.streamState = 'playing';

    engine.getActiveAudio().dispatchEvent('waiting');
    assert.equal(engine.streamState, 'buffering', 'Mid-stream waiting while playing must transition to buffering');
    assert.ok(engine.deadSocketTimer, 'Mid-stream waiting while playing must arm deadSocketTimer');

    engine.getActiveAudio().error = { code: 2, message: 'MEDIA_ELEMENT_ERROR: Network error' };
    engine.getActiveAudio().dispatchEvent('error');
    assert.equal(reconnectCount, 1, 'Mid-stream error while buffering must trigger reconnectRadioStream');
    assert.deepEqual(lastReconnectOpts, { immediate: false });

    engine.clearDeadSocketTimer();
    engine.streamState = 'playing';
    engine.getActiveAudio().dispatchEvent('error');
    assert.equal(reconnectCount, 2, 'Mid-stream error while playing must trigger reconnectRadioStream');
  });

  await t.test('Outdated generation Web Audio rejection must not set isUsingRadioFallback or corrupt newer Web Audio playback', async () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let resolveOldPlayStarted;
    const oldPlayStarted = new Promise((resolve) => {
      resolveOldPlayStarted = resolve;
    });
    let rejectOldPlay;
    engine.audioB.play = () => {
      resolveOldPlayStarted();
      return new Promise((_, reject) => {
        rejectOldPlay = reject;
      });
    };
    engine.audioA.play = async () => Promise.resolve();

    const station1 = { id: 'slow_cors_1', name: 'Slow 1', streamUrl: 'https://stream.example.org/slow1.mp3' };
    const station2 = { id: 'fast_cors_2', name: 'Fast 2', streamUrl: 'https://stream.example.org/fast2.mp3' };

    const p1 = engine.playRadio(station1);
    await oldPlayStarted;

    // User immediately switches to station2 before station1's play() settles
    await engine.playRadio(station2);
    assert.equal(engine.isUsingRadioFallback, false);
    assert.equal(engine.getActiveAudio(), engine.audioA);
    assert.equal(engine.streamState, 'playing');

    // Now the stale station1 play() rejects
    rejectOldPlay(new Error('AbortError: superseded'));
    await p1;

    assert.equal(engine.isUsingRadioFallback, false, 'Stale generation catch must NOT flip isUsingRadioFallback to true');
    assert.equal(engine.getActiveAudio(), engine.audioA, 'Active audio must remain audioA');
    assert.equal(engine.streamState, 'playing', 'streamState must remain playing');
    assert.equal(engine.isPlaying, true, 'isPlaying must remain true');
  });

  await t.test('Genuinely dead stream where both Web Audio and radioAudio fail surfaces streamState=error and isPlaying=false', async () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let reconnectCalled = false;
    engine.reconnectRadioStream = () => {
      reconnectCalled = true;
    };

    engine.audioB.play = async () => {
      engine.audioB.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: NotFound' };
      engine.audioB.dispatchEvent('error');
      throw new Error('NotFound');
    };
    engine.radioAudio.play = async () => {
      engine.radioAudio.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: NotFound' };
      engine.radioAudio.dispatchEvent('error');
      throw new Error('NotFound');
    };

    await engine.playRadio({ id: 'dead_1', name: 'Dead Station', streamUrl: 'https://stream.example.org/dead.mp3' });

    assert.equal(reconnectCalled, false, 'Initial dead stream must not enter reconnect loop');
    assert.equal(engine.isUsingRadioFallback, false);
    assert.equal(engine.isPlaying, false);
    assert.equal(engine.streamState, 'error');
  });

  await t.test('Web Audio play() timeout falls back cleanly to radioAudio, tears down nextAudio, and records diagnostic error', async () => {
    clearDiagnosticErrors();
    const engine = new AudioEngine({ webAudioConnectTimeoutMs: 30, directConnectTimeoutMs: 200 });
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let audioBPauseCalled = false;
    let audioBLoadCalled = false;
    engine.audioB.pause = () => { audioBPauseCalled = true; };
    engine.audioB.load = () => { audioBLoadCalled = true; };
    engine.audioB.play = () => new Promise(() => {});

    let radioPlayCalled = false;
    engine.radioAudio.play = async () => {
      radioPlayCalled = true;
    };

    const station = { id: 'timeout_1', name: 'Timeout Station', streamUrl: 'https://stream.example.org/hang.mp3' };
    let safetyTimer;
    try {
      await Promise.race([
        engine.playRadio(station),
        new Promise((_, reject) => {
          safetyTimer = setTimeout(() => reject(new Error('Test hung: Web Audio connect timeout did not fire')), 500);
        })
      ]);
    } finally {
      clearTimeout(safetyTimer);
    }

    assert.equal(radioPlayCalled, true, 'radioAudio.play must be called after Web Audio timeout');
    assert.equal(engine.isUsingRadioFallback, true, 'isUsingRadioFallback must be true');
    assert.equal(engine.isPlaying, true, 'isPlaying must be true');
    assert.equal(engine.streamState, 'playing', 'streamState must be playing');
    assert.equal(engine.connectTimer, null, 'connectTimer must be cleared');
    assert.equal(engine.getActiveAudio(), engine.radioAudio, 'active audio must be radioAudio');
    assert.equal(audioBPauseCalled, true, 'timed-out nextAudio must be paused during teardown');
    assert.equal(audioBLoadCalled, true, 'timed-out nextAudio must be loaded/reset during teardown');
    assert.equal(engine.audioB.src, '', 'timed-out nextAudio.src must be cleared');
    assert.equal(engine.audioB.crossOrigin, null, 'timed-out nextAudio.crossOrigin must be cleared');

    const errors = getDiagnosticErrors();
    assert.equal(errors.length, 1, 'one diagnostic error must be recorded');
    assert.equal(errors[0].context, 'AudioEngine:webAudioRadio');
    assert.match(errors[0].message, /timed out|timeout/i);
  });

  await t.test('Pending Web Audio play() with DOM error event falls back immediately before timeout and cleans up temporary listener', async () => {
    clearDiagnosticErrors();
    const engine = new AudioEngine({ webAudioConnectTimeoutMs: 5000, directConnectTimeoutMs: 5000 });
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    const initialErrorCount = engine.audioB._listeners.get('error')?.size || 0;
    const initialPlayingCount = engine.audioB._listeners.get('playing')?.size || 0;
    const initialCanplayCount = engine.audioB._listeners.get('canplay')?.size || 0;

    engine.audioB.play = () => {
      queueMicrotask(() => {
        engine.audioB.error = { code: 4, message: 'MEDIA_ERR_SRC_NOT_SUPPORTED' };
        engine.audioB.dispatchEvent('error');
      });
      return new Promise(() => {});
    };

    let radioPlayCalled = false;
    engine.radioAudio.play = async () => {
      radioPlayCalled = true;
    };

    const startedAt = Date.now();
    const station = { id: 'dom_err_race', name: 'DOM Error Race', streamUrl: 'https://stream.example.org/err.mp3' };
    let safetyTimer;
    try {
      await Promise.race([
        engine.playRadio(station),
        new Promise((_, reject) => {
          safetyTimer = setTimeout(() => reject(new Error('Test hung: DOM error race did not trigger immediate fallback')), 500);
        })
      ]);
    } finally {
      clearTimeout(safetyTimer);
    }
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 1000, `Expected immediate fallback well before 5000ms timeout, took ${elapsedMs}ms`);
    assert.equal(radioPlayCalled, true, 'radioAudio.play must be called immediately on DOM error');
    assert.equal(engine.isUsingRadioFallback, true);
    assert.equal(engine.streamState, 'playing');
    assert.equal(engine.connectTimer, null);
    assert.equal(engine.audioB._listeners.get('error')?.size || 0, initialErrorCount, 'temporary error listener must be removed');
    assert.equal(engine.audioB._listeners.get('playing')?.size || 0, initialPlayingCount, 'temporary playing listener must be removed');
    assert.equal(engine.audioB._listeners.get('canplay')?.size || 0, initialCanplayCount, 'temporary canplay listener must be removed');

    const errors = getDiagnosticErrors();
    assert.equal(errors.length, 1);
    assert.equal(errors[0].context, 'AudioEngine:webAudioRadio');
    assert.match(errors[0].message, /MEDIA_ERR_SRC_NOT_SUPPORTED/);
  });

  await t.test('Both Web Audio and radioAudio hanging times out sequentially, tears down radioAudio, records both errors, and enters error state', async () => {
    clearDiagnosticErrors();
    const engine = new AudioEngine({ webAudioConnectTimeoutMs: 30, directConnectTimeoutMs: 40 });
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let radioPauseCalled = false;
    let radioLoadCalled = false;
    engine.radioAudio.pause = () => { radioPauseCalled = true; };
    engine.radioAudio.load = () => { radioLoadCalled = true; };
    engine.audioB.play = () => new Promise(() => {});
    engine.radioAudio.play = () => new Promise(() => {});

    const station = { id: 'both_hang', name: 'Both Hang', streamUrl: 'https://stream.example.org/dead-hang.mp3' };
    let safetyTimer;
    try {
      await Promise.race([
        engine.playRadio(station),
        new Promise((_, reject) => {
          safetyTimer = setTimeout(() => reject(new Error('Test hung: dual connect timeouts did not fire')), 500);
        })
      ]);
    } finally {
      clearTimeout(safetyTimer);
    }

    assert.equal(engine.isPlaying, false);
    assert.equal(engine.streamState, 'error');
    assert.equal(engine.isUsingRadioFallback, false);
    assert.equal(engine.connectTimer, null);
    assert.equal(radioPauseCalled, true, 'timed-out radioAudio must be paused during teardown');
    assert.equal(radioLoadCalled, true, 'timed-out radioAudio must be loaded/reset during teardown');
    assert.equal(engine.radioAudio.src, '', 'timed-out radioAudio.src must be cleared');

    const errors = getDiagnosticErrors();
    assert.equal(errors.length, 2, 'both Web Audio and direct fallback timeout errors must be recorded');
    assert.equal(errors[0].context, 'AudioEngine:webAudioRadio');
    assert.equal(errors[1].context, 'AudioEngine:directRadioFallback');
  });

  await t.test('Cancelling pending connect via pause(), stop(), playTrack(), or newer playRadio() clears connectTimer, listeners, and causes zero unhandledRejection', async () => {
    const unhandledRejections = [];
    const onUnhandled = (reason) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      for (const action of ['pause', 'stop', 'playTrack', 'playRadio']) {
        clearDiagnosticErrors();
        const engine = new AudioEngine({ webAudioConnectTimeoutMs: 5000, directConnectTimeoutMs: 5000 });
        engine.audioA = new MockAudioElement();
        engine.audioB = new MockAudioElement();
        engine.radioAudio = new MockAudioElement();
        engine.initAudioElements();

        const initialErrorCount = engine.audioB._listeners.get('error')?.size || 0;
        const initialPlayingCount = engine.audioB._listeners.get('playing')?.size || 0;
        const initialCanplayCount = engine.audioB._listeners.get('canplay')?.size || 0;

        let resolvePlayStarted;
        const playStarted = new Promise((resolve) => { resolvePlayStarted = resolve; });
        let rejectAbandonedPlay;

        engine.audioB.play = () => {
          resolvePlayStarted();
          return new Promise((_, reject) => {
            rejectAbandonedPlay = reject;
          });
        };
        engine.audioA.play = async () => {};

        const station1 = { id: 'pending_1', name: 'Pending 1', streamUrl: 'https://stream.example.org/p1.mp3' };
        const station2 = { id: 'newer_2', name: 'Newer 2', streamUrl: 'https://stream.example.org/p2.mp3' };

        const p1 = engine.playRadio(station1);
        await playStarted;
        assert.ok(engine.connectTimer, `${action}: connectTimer should be armed while play() is pending`);

        if (action === 'pause') {
          engine.pause();
        } else if (action === 'stop') {
          engine.stop();
        } else if (action === 'playTrack') {
          await engine.playTrack({ id: 'local_1', title: 'Local 1', src: 'blob:http://localhost/local1' });
        } else if (action === 'playRadio') {
          await engine.playRadio(station2);
        }

        assert.equal(engine.connectTimer, null, `${action}: connectTimer must be null immediately after cancel`);
        assert.equal(engine.audioB._listeners.get('error')?.size || 0, initialErrorCount, `${action}: temporary error listener must be removed`);
        assert.equal(engine.audioB._listeners.get('playing')?.size || 0, initialPlayingCount, `${action}: temporary playing listener must be removed`);
        assert.equal(engine.audioB._listeners.get('canplay')?.size || 0, initialCanplayCount, `${action}: temporary canplay listener must be removed`);

        let safetyTimer;
        try {
          await Promise.race([
            p1,
            new Promise((_, reject) => {
              safetyTimer = setTimeout(() => reject(new Error(`${action}: abandoned playRadio() hung after cancellation`)), 300);
            })
          ]);
        } finally {
          clearTimeout(safetyTimer);
        }

        rejectAbandonedPlay(new Error(`late rejection after ${action}`));
        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      assert.equal(unhandledRejections.length, 0, `Expected zero unhandledRejection events, got: ${unhandledRejections.map((e) => e?.message).join(', ')}`);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  await t.test('playRadio() resets isPlaying = false on connecting and DOM play event during connecting/reconnecting does not flip isPlaying to true', async () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.isRadio = true;
    engine.isPlaying = true;
    engine.streamState = 'playing';

    const emittedStates = [];
    engine.subscribe((s) => {
      emittedStates.push({ isPlaying: s.isPlaying, streamState: s.streamState });
    });

    let resolvePlayStarted;
    const playStarted = new Promise((resolve) => { resolvePlayStarted = resolve; });
    let resolveAudioPlay;
    engine.audioB.play = () => {
      resolvePlayStarted();
      return new Promise((resolve) => {
        resolveAudioPlay = resolve;
      });
    };

    const station = { id: 'conn_1', name: 'Connecting Radio', streamUrl: 'https://stream.example.org/conn.mp3' };
    const playPromise = engine.playRadio(station);
    await playStarted;

    assert.equal(engine.streamState, 'connecting');
    assert.equal(engine.isPlaying, false, 'playRadio() must reset isPlaying to false on connecting');
    assert.deepEqual(emittedStates[0], { isPlaying: false, streamState: 'connecting' });

    engine.audioB.dispatchEvent('play');
    assert.equal(engine.isPlaying, false, 'DOM play during connecting must NOT set isPlaying = true');

    engine.streamState = 'reconnecting';
    engine.audioB.dispatchEvent('play');
    assert.equal(engine.isPlaying, false, 'DOM play during reconnecting must NOT set isPlaying = true');

    engine.streamState = 'connecting';
    engine.audioB.dispatchEvent('playing');
    assert.equal(engine.isPlaying, true, 'DOM playing event sets isPlaying = true');
    assert.equal(engine.streamState, 'playing', 'DOM playing event sets streamState = playing');

    resolveAudioPlay();
    await playPromise;
    assert.equal(engine.isPlaying, true);
    assert.equal(engine.streamState, 'playing');
    engine.destroy();
  });

  await t.test('togglePlay() cancels in-flight connecting or reconnecting radio via pause() instead of launching duplicate playRadio()', async () => {
    const engine = new AudioEngine({ webAudioConnectTimeoutMs: 5000, directConnectTimeoutMs: 5000 });
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let resolvePlayStarted;
    const playStarted = new Promise((resolve) => { resolvePlayStarted = resolve; });
    engine.audioB.play = () => {
      resolvePlayStarted();
      return new Promise(() => {});
    };

    const station = { id: 'toggle_conn', name: 'Toggle Radio', streamUrl: 'https://stream.example.org/toggle.mp3' };
    const p = engine.playRadio(station);
    await playStarted;

    assert.equal(engine.isRadio, true);
    assert.equal(engine.streamState, 'connecting');
    assert.equal(engine.isPlaying, false);
    assert.ok(engine.connectTimer, 'connectTimer must be active while connecting');

    let playRadioCalls = 0;
    const origPlayRadio = engine.playRadio.bind(engine);
    engine.playRadio = async (...args) => {
      playRadioCalls++;
      return origPlayRadio(...args);
    };

    let pauseCalls = 0;
    const origPause = engine.pause.bind(engine);
    engine.pause = (...args) => {
      pauseCalls++;
      return origPause(...args);
    };

    engine.togglePlay();
    await p;

    assert.equal(pauseCalls, 1, 'togglePlay() during connecting must call pause()');
    assert.equal(playRadioCalls, 0, 'togglePlay() during connecting must NOT launch duplicate playRadio()');
    assert.equal(engine.streamState, 'idle');
    assert.equal(engine.isPlaying, false);
    assert.equal(engine._attemptingWebAudioRadio, false);
    assert.equal(engine.connectTimer, null);

    // Also verify reconnecting state with isPlaying === false
    engine.isRadio = true;
    engine.currentStation = station;
    engine.streamState = 'reconnecting';
    engine.isPlaying = false;
    engine._attemptingWebAudioRadio = true;
    pauseCalls = 0;
    playRadioCalls = 0;

    engine.togglePlay();
    assert.equal(pauseCalls, 1, 'togglePlay() during reconnecting must call pause()');
    assert.equal(playRadioCalls, 0, 'togglePlay() during reconnecting must NOT launch duplicate playRadio()');
    assert.equal(engine.streamState, 'idle');
    assert.equal(engine.isPlaying, false);
    assert.equal(engine._attemptingWebAudioRadio, false);
    assert.equal(engine.connectTimer, null);
    engine.destroy();
  });

  await t.test('_teardownAudioElement() uses removeAttribute(src)+load() without src setter on DOM-faithful elements and suppresses async macrotask events until _prepareAudioElementForLoad()', async () => {
    const prevHtmlMedia = globalThis.HTMLMediaElement;
    class FakeHTMLMediaElement extends MockAudioElement {
      constructor() {
        super();
        this._src = '';
        this._crossOrigin = null;
        this.srcSetterCalls = 0;
        this.loadCalls = 0;
        this.pauseCalls = 0;
      }
      get src() {
        return this._src || 'http://localhost/app';
      }
      set src(val) {
        this.srcSetterCalls++;
        this._src = val;
      }
      get crossOrigin() {
        return this._crossOrigin;
      }
      set crossOrigin(val) {
        this._crossOrigin = val;
      }
      removeAttribute(name) {
        const lower = String(name).toLowerCase();
        if (lower === 'src') this._src = '';
        if (lower === 'crossorigin') this._crossOrigin = null;
      }
      pause() {
        this.pauseCalls++;
      }
      load() {
        this.loadCalls++;
      }
    }
    globalThis.HTMLMediaElement = FakeHTMLMediaElement;

    try {
      const engine = new AudioEngine();
      engine.audioA = new FakeHTMLMediaElement();
      engine.audioB = new FakeHTMLMediaElement();
      engine.radioAudio = new FakeHTMLMediaElement();
      engine.initAudioElements();

      // Also test non-HTMLMediaElement DOM-faithful mock where removeAttribute('src') clears src to ''
      const domFaithfulNonMedia = {
        _src: 'https://stream.example.org/dom.mp3',
        _crossOrigin: 'anonymous',
        srcSetterCalls: 0,
        loadCalls: 0,
        pauseCalls: 0,
        get src() { return this._src; },
        set src(val) { this.srcSetterCalls++; this._src = val; },
        get crossOrigin() { return this._crossOrigin; },
        set crossOrigin(val) { this._crossOrigin = val; },
        removeAttribute(name) {
          const lower = String(name).toLowerCase();
          if (lower === 'src') this._src = '';
          if (lower === 'crossorigin') this._crossOrigin = null;
        },
        pause() { this.pauseCalls++; },
        load() { this.loadCalls++; }
      };

      engine._teardownAudioElement(domFaithfulNonMedia, { clearCrossOrigin: true });
      assert.equal(domFaithfulNonMedia.srcSetterCalls, 0, 'removeAttribute("src") cleared src so src="" setter must not be called');
      assert.equal(domFaithfulNonMedia.src, '');
      assert.equal(domFaithfulNonMedia.crossOrigin, null);
      assert.equal(domFaithfulNonMedia.loadCalls, 1);

      // Test HTMLMediaElement instance where getter returns baseURI after removeAttribute('src')
      engine.activePlayer = 'A';
      engine.isRadio = true;
      engine.isPlaying = true;
      engine.streamState = 'playing';
      engine.audioA.src = 'https://stream.example.org/live.mp3';
      engine.audioA.crossOrigin = 'anonymous';
      engine.audioA.srcSetterCalls = 0;

      // Schedule async macrotask pause & error events during load()
      const origLoad = engine.audioA.load.bind(engine.audioA);
      engine.audioA.load = () => {
        origLoad();
        setTimeout(() => {
          engine.audioA.error = { code: 4, message: 'EMPTY_SRC' };
          engine.audioA.dispatchEvent('error');
          engine.audioA.dispatchEvent('pause');
        }, 0);
      };

      engine._teardownAudioElement(engine.audioA, { clearCrossOrigin: true });
      assert.equal(engine.audioA.srcSetterCalls, 0, 'HTMLMediaElement instance must never invoke src="" setter');
      assert.equal(engine.audioA._src, '');
      assert.equal(engine.audioA.crossOrigin, null);
      assert.equal(engine.audioA.loadCalls, 1);

      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.equal(engine.isPlaying, true, 'Async macrotask pause event from teardown must be suppressed');
      assert.equal(engine.streamState, 'playing', 'Async macrotask error/pause events from teardown must not alter streamState');

      // Now verify _prepareAudioElementForLoad() immediately lifts suppression for a new load
      engine.audioA.load = origLoad;
      engine._teardownAudioElement(engine.audioA, { clearCrossOrigin: true });
      engine._prepareAudioElementForLoad(engine.audioA);
      engine.audioA.src = 'https://stream.example.org/new.mp3';
      engine.audioA.dispatchEvent('pause');
      assert.equal(engine.isPlaying, false, 'Genuine pause event immediately after _prepareAudioElementForLoad() must be processed');
      assert.equal(engine.streamState, 'idle');

      // Verify throwing load() still clears _tearingDownAudios via try/finally cleanup
      engine.audioA.load = () => {
        throw new Error('Simulated host load error');
      };
      assert.throws(() => engine._teardownAudioElement(engine.audioA), /Simulated host load error/);
      assert.equal(engine._tearingDownAudios.has(engine.audioA), true);
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(
        engine._tearingDownAudios.has(engine.audioA),
        false,
        '_tearingDownAudios must be cleared even when audio.load() throws'
      );

      engine.audioA.load = origLoad;
      engine.destroy();
    } finally {
      globalThis.HTMLMediaElement = prevHtmlMedia;
    }
  });

  await t.test('executeStreamPlayback tears down prevAudio before nextAudio.play(), playTrack clears leftover crossOrigin, and stale radioAudio settlement tears down radioAudio', async () => {
    const { sessionRegistry } = await import('../../src/storage/session-registry.js');
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    // Part A: executeStreamPlayback immediately tears down prevAudio before nextAudio.play()
    engine.isRadio = true;
    engine.activePlayer = 'A';
    engine.audioA.src = 'https://stream.example.org/prev-station.mp3';
    engine.audioA.crossOrigin = 'anonymous';
    engine.audioA.removeAttribute = (name) => {
      if (String(name).toLowerCase() === 'src') engine.audioA.src = '';
      if (String(name).toLowerCase() === 'crossorigin') engine.audioA.crossOrigin = null;
    };

    let prevSrcDuringNextPlay = 'NOT_CHECKED';
    let prevCrossOriginDuringNextPlay = 'NOT_CHECKED';
    engine.audioB.play = async () => {
      prevSrcDuringNextPlay = engine.audioA.src;
      prevCrossOriginDuringNextPlay = engine.audioA.crossOrigin;
    };

    await engine.playRadio({ id: 'next_st', name: 'Next Station', streamUrl: 'https://stream.example.org/next-station.mp3' });
    assert.equal(prevSrcDuringNextPlay, '', 'prevAudio.src must be cleared BEFORE nextAudio.play() starts');
    assert.equal(prevCrossOriginDuringNextPlay, null, 'prevAudio.crossOrigin must be cleared BEFORE nextAudio.play() starts');

    // Part B: playTrack() tears down radio prevAudio and clears leftover crossOrigin on nextAudio before assigning blob: src
    engine.audioA.crossOrigin = 'anonymous';
    let srcAssignedValue = null;
    let crossOriginWhenSrcAssigned = 'UNSET';
    let rawSrcA = '';
    Object.defineProperty(engine.audioA, 'src', {
      configurable: true,
      get() { return rawSrcA; },
      set(v) {
        srcAssignedValue = v;
        crossOriginWhenSrcAssigned = engine.audioA.crossOrigin;
        rawSrcA = v;
      }
    });
    engine.audioA.removeAttribute = (name) => {
      if (String(name).toLowerCase() === 'src') rawSrcA = '';
      if (String(name).toLowerCase() === 'crossorigin') engine.audioA.crossOrigin = null;
    };
    engine.audioB.removeAttribute = (name) => {
      if (String(name).toLowerCase() === 'src') engine.audioB.src = '';
      if (String(name).toLowerCase() === 'crossorigin') engine.audioB.crossOrigin = null;
    };

    const mockFile = { name: 'local-after-radio.mp3', size: 1024, lastModified: Date.now() };
    const trackId = sessionRegistry.registerFile(mockFile, 'local-after-radio.mp3');
    const prevCreateObjectURL = globalThis.URL?.createObjectURL;
    if (!globalThis.URL) globalThis.URL = {};
    globalThis.URL.createObjectURL = () => 'blob:http://localhost/local-after-radio';

    try {
      await engine.playTrack({ id: trackId, title: 'Local After Radio', relativePath: 'local-after-radio.mp3' });
      assert.equal(engine.audioB.src, '', 'Previous radio deck audioB must be torn down on switch to local track');
      assert.equal(engine.audioB.crossOrigin, null, 'Previous radio deck crossOrigin must be cleared on switch to local track');
      assert.equal(srcAssignedValue, 'blob:http://localhost/local-after-radio');
      assert.equal(crossOriginWhenSrcAssigned, null, 'Leftover crossOrigin must be cleared BEFORE assigning blob: src');
    } finally {
      globalThis.URL.createObjectURL = prevCreateObjectURL;
    }

    // Part C: stale-generation settlement of radioAudio.play() without prior pause() teardown
    // Case 1 (owned stale radioAudio): generation bumped without clearing radioAudio -> tears down radioAudio
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.audioB.play = async () => {
      throw new Error('CORS blocked');
    };
    let resolveOwnedStarted;
    const ownedStarted = new Promise((resolve) => { resolveOwnedStarted = resolve; });
    let resolveOwnedPlay;
    let ownedPauseCalls = 0;
    engine.radioAudio.pause = () => { ownedPauseCalls++; };
    engine.radioAudio.removeAttribute = (name) => {
      if (String(name).toLowerCase() === 'src') engine.radioAudio.src = '';
    };
    engine.radioAudio.play = () => {
      resolveOwnedStarted();
      return new Promise((resolve) => {
        resolveOwnedPlay = resolve;
      });
    };

    const ownedPromise = engine.playRadio({ id: 'stale_ra_owned', name: 'Stale RA Owned', streamUrl: 'https://stream.example.org/stale-owned.mp3' });
    await ownedStarted;
    assert.match(engine.radioAudio.src, /^https:\/\/stream\.example\.org\/stale-owned\.mp3\?_lj_retry=\d+$/);

    // Advance playbackGeneration directly without calling pause() so radioAudio is still owned by stale gen
    ownedPauseCalls = 0;
    engine.playbackGeneration++;
    resolveOwnedPlay();
    await ownedPromise;
    assert.equal(ownedPauseCalls, 1, 'Stale owned radioAudio settlement must pause radioAudio');
    assert.equal(engine.radioAudio.src, '', 'Stale owned radioAudio settlement must clear radioAudio.src');

    // Case 2 (reclaimed radioAudio): generation bumped AND newer gen reclaimed radioAudio -> must NOT tear down
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.audioA.play = async () => {
      throw new Error('CORS blocked');
    };
    let resolveReclaimedStarted;
    const reclaimedStarted = new Promise((resolve) => { resolveReclaimedStarted = resolve; });
    let resolveReclaimedPlay;
    let reclaimedPauseCalls = 0;
    engine.radioAudio.pause = () => { reclaimedPauseCalls++; };
    engine.radioAudio.removeAttribute = (name) => {
      if (String(name).toLowerCase() === 'src') engine.radioAudio.src = '';
    };
    engine.radioAudio.play = () => {
      resolveReclaimedStarted();
      return new Promise((resolve) => {
        resolveReclaimedPlay = resolve;
      });
    };

    const reclaimedPromise = engine.playRadio({ id: 'stale_ra_reclaimed', name: 'Stale RA Reclaimed', streamUrl: 'https://stream.example.org/stale-reclaimed.mp3' });
    await reclaimedStarted;

    reclaimedPauseCalls = 0;
    const newerRadioGen = ++engine.playbackGeneration;
    engine._deckGenerations.set(engine.radioAudio, newerRadioGen);
    engine.radioAudio.src = 'https://stream.example.org/newer-owner.mp3';

    resolveReclaimedPlay();
    await reclaimedPromise;
    assert.equal(reclaimedPauseCalls, 0, 'Stale settlement must NOT pause radioAudio after newer generation reclaimed it');
    assert.equal(
      engine.radioAudio.src,
      'https://stream.example.org/newer-owner.mp3',
      'Stale settlement must NOT clear radioAudio.src after newer generation reclaimed it'
    );
    engine.destroy();
  });

  await t.test('initWebAudio() deduplicates concurrent calls and allows retry after failure while logging error', async () => {
    clearDiagnosticErrors();
    const prevWindow = globalThis.window;
    let constructorCount = 0;
    let shouldFail = true;

    globalThis.window = {
      AudioContext: class {
        constructor() {
          constructorCount++;
          if (shouldFail) {
            throw new Error('AudioContext hardware unavailable');
          }
          this.state = 'suspended';
          this.destination = {};
        }
        createGain() { return { gain: { value: 1 }, connect: () => {} }; }
        createAnalyser() { return { fftSize: 2048, smoothingTimeConstant: 0.85, connect: () => {} }; }
        createBiquadFilter() { return { connect: () => {}, frequency: { value: 0 }, gain: { value: 0 }, Q: { value: 0 } }; }
        createMediaElementSource() { return { connect: () => {} }; }
        resume() {
          this.state = 'running';
          return Promise.resolve();
        }
      }
    };

    try {
      const engine = new AudioEngine();
      // First attempt fails
      await engine.initWebAudio();
      assert.equal(engine.webAudioInitialized, false, 'webAudioInitialized must remain false after failed initWebAudio()');
      const errors = getDiagnosticErrors();
      assert.equal(errors.length, 1);
      assert.equal(errors[0].context, 'AudioEngine:initWebAudio');
      assert.match(errors[0].message, /AudioContext hardware unavailable/);

      // Second attempt: concurrent calls must construct AudioContext exactly once
      shouldFail = false;
      constructorCount = 0;
      await Promise.all([engine.initWebAudio(), engine.initWebAudio()]);
      assert.equal(constructorCount, 1, 'Concurrent initWebAudio() calls must construct AudioContext exactly once');
      assert.equal(engine.webAudioInitialized, true);

      engine.destroy();
    } finally {
      globalThis.window = prevWindow;
    }
  });

  await t.test('Active radio stalled event while playing transitions to buffering, arms deadSocketTimer, and records diagnostic error (ignored during connecting)', () => {
    clearDiagnosticErrors();
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.isRadio = true;
    engine.activePlayer = 'B';
    engine.isPlaying = false;
    engine.streamState = 'connecting';

    engine.getActiveAudio().dispatchEvent('stalled');
    assert.equal(engine.streamState, 'connecting', 'stalled must be ignored during connecting');
    assert.equal(engine.deadSocketTimer, null);
    assert.equal(getDiagnosticErrors().length, 0);

    engine.isPlaying = true;
    engine.streamState = 'playing';
    engine.getActiveAudio().dispatchEvent('stalled');
    assert.equal(engine.streamState, 'buffering', 'stalled while playing must transition to buffering');
    assert.ok(engine.deadSocketTimer, 'stalled while playing must arm deadSocketTimer');

    const errors = getDiagnosticErrors();
    assert.equal(errors.length, 1);
    assert.equal(errors[0].context, 'AudioEngine:stalled');
    engine.destroy();
  });

  await t.test('Active radio ended event while playing triggers reconnectRadioStream() and records diagnostic error without invoking next()', () => {
    clearDiagnosticErrors();
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let nextCalled = false;
    engine.next = async () => {
      nextCalled = true;
    };
    let reconnectCalls = 0;
    let lastReconnectOpts = null;
    engine.reconnectRadioStream = (opts) => {
      reconnectCalls++;
      lastReconnectOpts = opts;
    };

    engine.isRadio = true;
    engine.isPlaying = true;
    engine.activePlayer = 'A';
    engine.streamState = 'playing';
    engine.currentStation = { id: 'eof_radio', name: 'EOF Radio', streamUrl: 'https://stream.example.org/eof.mp3' };

    engine.getActiveAudio().dispatchEvent('ended');
    assert.equal(nextCalled, false, 'Radio ended event must NEVER invoke next()');
    assert.equal(reconnectCalls, 1, 'Radio ended event while playing must trigger reconnectRadioStream');
    assert.deepEqual(lastReconnectOpts, { immediate: false });

    const errors = getDiagnosticErrors();
    assert.equal(errors.length, 1);
    assert.equal(errors[0].context, 'AudioEngine:radioEnded');
    engine.destroy();
  });

  await t.test('Exhausted reconnects (5 failed attempts) and 20s dead-socket timeout record diagnostic errors in getDiagnosticErrors()', async () => {
    const clock = createMockClock();
    try {
      clearDiagnosticErrors();
      const engine = new AudioEngine();
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();

      engine.isRadio = true;
      engine.isPlaying = true;
      engine.isUsingRadioFallback = true;
      engine.streamState = 'buffering';
      engine.currentStation = { id: 'diag_radio', name: 'Diag Radio', streamUrl: 'https://stream.example.org/diag.mp3' };

      engine.executeStreamPlayback = async () => {
        throw new Error('Always fail');
      };

      // 1. Trigger 20s dead-socket timeout
      engine.startDeadSocketTimer();
      await clock.tick(20000);
      assert.ok(
        getDiagnosticErrors().some((e) => e.context === 'AudioEngine:deadSocket'),
        '20s dead-socket timeout must record AudioEngine:deadSocket diagnostic error'
      );

      // 2. Exhaust all 5 reconnect attempts (1s + 2s + 4s + 8s + 16s = 31s)
      await clock.tick(1000);
      await clock.tick(2000);
      await clock.tick(4000);
      await clock.tick(8000);
      await clock.tick(16000);

      assert.equal(engine.streamState, 'error');
      assert.equal(engine.isPlaying, false);
      assert.ok(
        getDiagnosticErrors().some((e) => e.context === 'AudioEngine:reconnectExhausted'),
        'Exhausted reconnects must record AudioEngine:reconnectExhausted diagnostic error'
      );
      engine.destroy();
    } finally {
      clock.restore();
    }
  });

  await t.test('canplay during pending play() does NOT clear connectTimer; timeout still fires and falls back to radioAudio', async () => {
    clearDiagnosticErrors();
    const engine = new AudioEngine({ webAudioConnectTimeoutMs: 40, directConnectTimeoutMs: 200 });
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let timerAfterCanplay = null;
    engine.audioB.play = () => {
      queueMicrotask(() => {
        engine.audioB.dispatchEvent('canplay');
        timerAfterCanplay = engine.connectTimer;
      });
      return new Promise(() => {});
    };
    engine.radioAudio.play = async () => Promise.resolve();

    let safetyTimer;
    try {
      await Promise.race([
        engine.playRadio({ id: 'canplay_hang', name: 'Canplay Hang', streamUrl: 'https://stream.example.org/canplay-hang.mp3' }),
        new Promise((_, reject) => {
          safetyTimer = setTimeout(() => reject(new Error('Test hung: connectTimer was cleared by canplay')), 500);
        })
      ]);
    } finally {
      clearTimeout(safetyTimer);
    }

    assert.ok(timerAfterCanplay, 'connectTimer must remain armed after canplay when play() has not settled');
    assert.equal(engine.isUsingRadioFallback, true, 'Must fall back to radioAudio after timeout');
    assert.equal(engine.streamState, 'playing');
    assert.equal(engine.connectTimer, null);
    const errors = getDiagnosticErrors();
    assert.equal(errors.length, 1);
    assert.equal(errors[0].context, 'AudioEngine:webAudioRadio');
    engine.destroy();
  });

  await t.test('ensureAudioContextActive() bounds hung audioCtx.resume() and allows subsequent user-gesture playRadio() to retry resume and succeed', async () => {
    const prevWindow = globalThis.window;
    let constructorCount = 0;
    let resumeCalls = 0;

    globalThis.window = {
      AudioContext: class {
        constructor() {
          constructorCount++;
          this.state = 'suspended';
          this.destination = {};
        }
        createGain() { return { gain: { value: 1 }, connect: () => {} }; }
        createAnalyser() { return { fftSize: 2048, smoothingTimeConstant: 0.85, connect: () => {} }; }
        createBiquadFilter() { return { connect: () => {}, frequency: { value: 0 }, gain: { value: 0 }, Q: { value: 0 } }; }
        createMediaElementSource() { return { connect: () => {} }; }
        resume() {
          resumeCalls++;
          if (resumeCalls === 1) {
            return new Promise(() => {});
          }
          this.state = 'running';
          return Promise.resolve();
        }
      }
    };

    try {
      const engine = new AudioEngine({
        audioContextResumeTimeoutMs: 30,
        webAudioConnectTimeoutMs: 200,
        directConnectTimeoutMs: 200
      });
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();

      let safetyTimer;
      try {
        await Promise.race([
          engine.ensureAudioContextActive(),
          new Promise((_, reject) => {
            safetyTimer = setTimeout(() => reject(new Error('Test hung: ensureAudioContextActive deadlocked on resume()')), 400);
          })
        ]);
      } finally {
        clearTimeout(safetyTimer);
      }

      assert.equal(constructorCount, 1, 'AudioContext constructed once');
      assert.equal(engine.webAudioInitialized, true, 'Web Audio graph must be marked initialized synchronously');
      assert.equal(resumeCalls, 1);

      // Subsequent user-gesture playRadio() retries resume(), succeeds, and reaches playing
      await engine.playRadio({ id: 'gesture_retry', name: 'Gesture Retry', streamUrl: 'https://stream.example.org/retry.mp3' });
      assert.equal(constructorCount, 1, 'AudioContext must not be reconstructed on subsequent playRadio()');
      assert.equal(resumeCalls, 2, 'playRadio() must retry audioCtx.resume() when still suspended');
      assert.equal(engine.streamState, 'playing');
      assert.equal(engine.isPlaying, true);
      engine.destroy();
    } finally {
      globalThis.window = prevWindow;
    }
  });

  await t.test('Permanently stuck audioCtx.resume() + hanging nextAudio.play() falls back cleanly to radioAudio without deadlocking', async () => {
    clearDiagnosticErrors();
    const prevWindow = globalThis.window;
    globalThis.window = {
      AudioContext: class {
        constructor() {
          this.state = 'suspended';
          this.destination = {};
        }
        createGain() { return { gain: { value: 1 }, connect: () => {} }; }
        createAnalyser() { return { fftSize: 2048, smoothingTimeConstant: 0.85, connect: () => {} }; }
        createBiquadFilter() { return { connect: () => {}, frequency: { value: 0 }, gain: { value: 0 }, Q: { value: 0 } }; }
        createMediaElementSource() { return { connect: () => {} }; }
        resume() {
          return new Promise(() => {});
        }
      }
    };

    try {
      const engine = new AudioEngine({
        audioContextResumeTimeoutMs: 25,
        webAudioConnectTimeoutMs: 30,
        directConnectTimeoutMs: 200
      });
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();

      engine.audioB.play = () => new Promise(() => {});
      engine.radioAudio.play = async () => Promise.resolve();

      let safetyTimer;
      try {
        await Promise.race([
          engine.playRadio({ id: 'stuck_ctx', name: 'Stuck Ctx', streamUrl: 'https://stream.example.org/stuck-ctx.mp3' }),
          new Promise((_, reject) => {
            safetyTimer = setTimeout(() => reject(new Error('Test hung: playRadio deadlocked on permanently stuck audioCtx.resume()')), 500);
          })
        ]);
      } finally {
        clearTimeout(safetyTimer);
      }

      assert.equal(engine.isUsingRadioFallback, true, 'Must reach radioAudio fallback even when audioCtx.resume() is permanently stuck');
      assert.equal(engine.streamState, 'playing');
      assert.equal(engine.isPlaying, true);
      engine.destroy();
    } finally {
      globalThis.window = prevWindow;
    }
  });

  await t.test('playTrack() stale-generation settlement does NOT pause a deck reclaimed by a newer generation', async () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    let resolveG1Started;
    const g1Started = new Promise((resolve) => { resolveG1Started = resolve; });
    let resolveG1Play;
    let audioBPlayCount = 0;
    engine.audioB.play = () => {
      audioBPlayCount++;
      if (audioBPlayCount === 1) {
        resolveG1Started();
        return new Promise((resolve) => {
          resolveG1Play = resolve;
        });
      }
      return Promise.resolve();
    };
    engine.audioA.play = async () => Promise.resolve();

    const p1 = engine.playTrack({ id: 'trk_g1', title: 'G1', src: 'blob:http://localhost/g1' });
    await g1Started;

    // G2 takes audioA, then G3 reclaims audioB
    await engine.playTrack({ id: 'trk_g2', title: 'G2', src: 'blob:http://localhost/g2' });
    await engine.playTrack({ id: 'trk_g3', title: 'G3', src: 'blob:http://localhost/g3' });

    let pauseCallsAfterReclaim = 0;
    engine.audioB.pause = () => {
      pauseCallsAfterReclaim++;
    };

    resolveG1Play();
    await p1;

    assert.equal(pauseCallsAfterReclaim, 0, 'Stale G1 settlement must NOT pause audioB after G3 reclaimed it');
    engine.destroy();
  });

  await t.test('Concurrent _resumeAudioContextBounded() calls settle independently without deadlocking, and destroy() resolves pending waiters', async () => {
    clearDiagnosticErrors();
    const prevWindow = globalThis.window;
    globalThis.window = {
      AudioContext: class {
        constructor() {
          this.state = 'suspended';
          this.destination = {};
        }
        createGain() { return { gain: { value: 1 }, connect: () => {} }; }
        createAnalyser() { return { fftSize: 2048, smoothingTimeConstant: 0.85, connect: () => {} }; }
        createBiquadFilter() { return { connect: () => {}, frequency: { value: 0 }, gain: { value: 0 }, Q: { value: 0 } }; }
        createMediaElementSource() { return { connect: () => {} }; }
        resume() {
          return new Promise(() => {});
        }
      }
    };

    try {
      // Sub-case A: playRadio() + concurrent unlock() / ensureAudioContextActive() while resume() never resolves
      const engine = new AudioEngine({
        audioContextResumeTimeoutMs: 40,
        webAudioConnectTimeoutMs: 25,
        directConnectTimeoutMs: 200
      });
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();
      engine.audioB.play = () => new Promise(() => {});
      engine.radioAudio.play = async () => Promise.resolve();

      const radioPromise = engine.playRadio({
        id: 'concurrent_resume',
        name: 'Concurrent Resume',
        streamUrl: 'https://stream.example.org/concurrent.mp3'
      });
      engine.unlock();
      const ensurePromise = engine.ensureAudioContextActive();

      let safetyTimerA;
      try {
        await Promise.race([
          Promise.all([radioPromise, ensurePromise]),
          new Promise((_, reject) => {
            safetyTimerA = setTimeout(() => reject(new Error('Test hung: concurrent _resumeAudioContextBounded() deadlocked')), 500);
          })
        ]);
      } finally {
        clearTimeout(safetyTimerA);
      }

      assert.equal(engine.streamState, 'playing');
      assert.equal(engine.isUsingRadioFallback, true);
      assert.equal(engine._resumeAudioCtxCancelers.size, 0);
      engine.destroy();

      // Sub-case B: destroy() immediately resolves a pending _resumeAudioContextBounded() waiter
      const engine2 = new AudioEngine({ audioContextResumeTimeoutMs: 5000 });
      const pendingEnsure = engine2.ensureAudioContextActive();
      engine2.destroy();

      let safetyTimerB;
      try {
        await Promise.race([
          pendingEnsure,
          new Promise((_, reject) => {
            safetyTimerB = setTimeout(() => reject(new Error('Test hung: destroy() did not resolve pending _resumeAudioContextBounded() waiter')), 100);
          })
        ]);
      } finally {
        clearTimeout(safetyTimerB);
      }

      assert.equal(engine2._resumeAudioCtxCancelers.size, 0);
    } finally {
      globalThis.window = prevWindow;
    }
  });

  await t.test('initAudioElements configures radioAudio.preload as metadata matching audioA and audioB', () => {
    const engine = new AudioEngine();
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.audioA.preload = 'none';
    engine.audioB.preload = 'none';
    engine.radioAudio.preload = 'none';

    engine.initAudioElements();

    assert.equal(engine.audioA.preload, 'metadata');
    assert.equal(engine.audioB.preload, 'metadata');
    assert.equal(engine.radioAudio.preload, 'metadata');
    engine.destroy();
  });

  await t.test('Direct radio fallback sets radioAudio.src via getRetryStreamUrl() preserving existing query strings', async () => {
    const engine = new AudioEngine({ webAudioConnectTimeoutMs: 30, directConnectTimeoutMs: 200 });
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    engine.audioB.play = () => new Promise(() => {});
    let capturedFallbackSrc = null;
    engine.radioAudio.play = async () => {
      capturedFallbackSrc = engine.radioAudio.src;
    };

    const station = {
      id: 'query_fallback',
      name: 'Query Fallback Radio',
      streamUrl: 'https://stream.example.org/live.mp3?token=secret&quality=high'
    };

    await withRefTimeout(
      engine.playRadio(station),
      2000,
      'Direct radio fallback getRetryStreamUrl'
    );

    assert.equal(engine.isUsingRadioFallback, true);
    assert.equal(engine.streamState, 'playing');
    assert.ok(capturedFallbackSrc, 'radioAudio.src must be set before radioAudio.play()');
    assert.match(
      capturedFallbackSrc,
      /^https:\/\/stream\.example\.org\/live\.mp3\?token=secret&quality=high&_lj_retry=\d+$/
    );
    engine.destroy();
  });

  await t.test('_playWithConnectTimeout records bounded connectTraces with milestones, deck, buffered snapshot, and zero src leakage', async () => {
    const engine = new AudioEngine({ webAudioConnectTimeoutMs: 200, directConnectTimeoutMs: 200 });
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    assert.ok(Array.isArray(engine.connectTraces));
    assert.equal(engine.connectTraces.length, 0);
    assert.equal(engine.maxConnectTraces, 4);
    assert.equal(engine.lastConnectError, null);

    // 1. Successful connect on audioA with all media milestones and buffered ranges
    engine.audioA.src = 'https://stream.example.org/secret-token-url.mp3?auth=tok123';
    engine.audioA.currentSrc = 'https://stream.example.org/secret-token-url.mp3?auth=tok123';
    engine.audioA.crossOrigin = 'anonymous';
    engine.audioA.preload = 'metadata';
    engine.audioA.buffered = {
      length: 2,
      end: (idx) => (idx === 0 ? 1.25 : 4.5678)
    };
    engine.audioA.play = () => {
      queueMicrotask(() => {
        engine.audioA.dispatchEvent('loadstart');
        engine.audioA.dispatchEvent('progress');
        engine.audioA.dispatchEvent('suspend');
        engine.audioA.dispatchEvent('stalled');
        engine.audioA.dispatchEvent('waiting');
        engine.audioA.dispatchEvent('progress');
        engine.audioA.dispatchEvent('loadedmetadata');
        engine.audioA.dispatchEvent('loadeddata');
        engine.audioA.dispatchEvent('canplay');
        engine.audioA.dispatchEvent('playing');
      });
      return new Promise(() => {});
    };

    const gen1 = ++engine.playbackGeneration;
    await engine._playWithConnectTimeout(engine.audioA, 200, gen1, 'Web Audio radio');

    assert.equal(engine.connectTraces.length, 1);
    const t1 = engine.connectTraces[0];
    assert.equal(t1.stage, 'Web Audio radio');
    assert.equal(t1.deck, 'A');
    assert.equal(t1.crossOrigin, 'anonymous');
    assert.equal(t1.preload, 'metadata');
    assert.equal(t1.outcome, 'playing');
    assert.equal(t1.errorCode, null);
    assert.equal(t1.errorMessage, null);
    assert.equal(t1.bufferedRanges, 2);
    assert.equal(t1.bufferedEndSec, 4.57);
    assert.equal(typeof t1.elapsedMs, 'number');
    assert.ok(t1.elapsedMs >= 0);
    assert.equal(typeof t1.loadstartMs, 'number');
    assert.equal(t1.progressCount, 2);
    assert.equal(typeof t1.firstProgressMs, 'number');
    assert.equal(typeof t1.lastProgressMs, 'number');
    assert.ok(t1.lastProgressMs >= t1.firstProgressMs);
    assert.equal(typeof t1.suspendMs, 'number');
    assert.equal(typeof t1.stalledMs, 'number');
    assert.equal(typeof t1.waitingMs, 'number');
    assert.equal(typeof t1.loadedmetadataMs, 'number');
    assert.equal(typeof t1.loadeddataMs, 'number');
    assert.equal(typeof t1.canplayMs, 'number');
    assert.equal(typeof t1.playingMs, 'number');
    assert.equal(t1.errorMs, null);
    assert.equal('src' in t1, false, 'trace must never store src');
    assert.equal('currentSrc' in t1, false, 'trace must never store currentSrc');
    assert.equal(JSON.stringify(t1).includes('secret-token-url'), false, 'trace must never leak stream URL');

    // 2. DOM error on radioAudio
    engine.radioAudio.src = 'https://stream.example.org/err.mp3';
    engine.radioAudio.crossOrigin = null;
    engine.radioAudio.preload = 'metadata';
    engine.radioAudio.buffered = { length: 0 };
    engine.radioAudio.play = () => {
      queueMicrotask(() => {
        engine.radioAudio.error = { code: 4, message: 'MEDIA_ERR_SRC_NOT_SUPPORTED' };
        engine.radioAudio.dispatchEvent('error');
      });
      return new Promise(() => {});
    };

    const gen2 = ++engine.playbackGeneration;
    await assert.rejects(
      () => engine._playWithConnectTimeout(engine.radioAudio, 200, gen2, 'Direct radio fallback'),
      /MEDIA_ERR_SRC_NOT_SUPPORTED/
    );

    assert.equal(engine.connectTraces.length, 2);
    const t2 = engine.connectTraces[1];
    assert.equal(t2.stage, 'Direct radio fallback');
    assert.equal(t2.deck, 'radioAudio');
    assert.equal(t2.crossOrigin, null);
    assert.equal(t2.outcome, 'error');
    assert.equal(t2.errorCode, 4);
    assert.match(t2.errorMessage, /MEDIA_ERR_SRC_NOT_SUPPORTED/);
    assert.equal(typeof t2.errorMs, 'number');
    assert.equal(t2.bufferedRanges, 0);
    assert.equal(t2.bufferedEndSec, null);

    // 3. Timeout on audioB
    engine.audioB.play = () => new Promise(() => {});
    const gen3 = ++engine.playbackGeneration;
    await assert.rejects(
      () => withRefTimeout(
        engine._playWithConnectTimeout(engine.audioB, 25, gen3, 'Timeout stage'),
        2000,
        'connectTraces Timeout stage'
      ),
      (err) => err.name === 'TimeoutError'
    );
    assert.equal(engine.connectTraces.length, 3);
    assert.equal(engine.connectTraces[2].deck, 'B');
    assert.equal(engine.connectTraces[2].outcome, 'timeout');

    // 4. Aborted via cancelConnectAttempt + cap at maxConnectTraces (4)
    for (const label of ['Aborted stage 4', 'Resolve stage 5', 'Resolve stage 6']) {
      const genLoop = ++engine.playbackGeneration;
      if (label === 'Aborted stage 4') {
        engine.audioB.play = () => new Promise(() => {});
        const p = engine._playWithConnectTimeout(engine.audioB, 500, genLoop, label);
        engine.cancelConnectAttempt();
        await assert.rejects(() => p, (err) => err.name === 'AbortError');
      } else {
        engine.audioA.play = async () => {};
        await engine._playWithConnectTimeout(engine.audioA, 200, genLoop, label);
      }
    }

    assert.equal(engine.connectTraces.length, 4, 'connectTraces must be capped at maxConnectTraces (4)');
    assert.deepEqual(
      engine.connectTraces.map((tr) => tr.stage),
      ['Timeout stage', 'Aborted stage 4', 'Resolve stage 5', 'Resolve stage 6']
    );
    assert.equal(engine.connectTraces[1].outcome, 'aborted');
    engine.destroy();
  });

  await t.test('_playWithConnectTimeout detaches all milestone listeners in cleanup() on resolve, reject, timeout, and cancel', async () => {
    const milestoneEvents = [
      'loadstart',
      'progress',
      'suspend',
      'stalled',
      'waiting',
      'loadedmetadata',
      'loadeddata',
      'canplay',
      'playing',
      'error'
    ];

    const snapshotCounts = (audio) =>
      Object.fromEntries(milestoneEvents.map((evt) => [evt, audio._listeners.get(evt)?.size || 0]));

    for (const mode of ['resolve', 'reject', 'timeout', 'cancel']) {
      const engine = new AudioEngine({ webAudioConnectTimeoutMs: 25 });
      engine.audioA = new MockAudioElement();
      engine.audioB = new MockAudioElement();
      engine.radioAudio = new MockAudioElement();
      engine.initAudioElements();

      const audio = engine.audioB;
      const before = snapshotCounts(audio);
      let during = null;

      audio.play = () => {
        during = snapshotCounts(audio);
        if (mode === 'resolve') {
          return Promise.resolve();
        }
        if (mode === 'reject') {
          return Promise.reject(new Error('play rejected'));
        }
        return new Promise(() => {});
      };

      const gen = ++engine.playbackGeneration;
      const promise = engine._playWithConnectTimeout(audio, mode === 'timeout' ? 25 : 500, gen, `cleanup-${mode}`);
      for (const evt of milestoneEvents) {
        assert.equal(during[evt], before[evt] + 1, `${mode}: listener for ${evt} must be attached while pending`);
      }

      if (mode === 'cancel') {
        engine.cancelConnectAttempt();
      }

      if (mode === 'resolve') {
        await promise;
      } else if (mode === 'timeout') {
        await assert.rejects(
          () => withRefTimeout(promise, 2000, 'cleanup-timeout'),
          (err) => err.name === 'TimeoutError'
        );
      } else {
        await assert.rejects(() => promise);
      }

      const after = snapshotCounts(audio);
      assert.deepEqual(after, before, `${mode}: all milestone listeners must be detached after cleanup`);
      engine.destroy();
    }
  });

  await t.test('lastConnectError classifies timeout, media, network, aborted and clears on playing or new playRadio/playTrack start', async () => {
    const engine = new AudioEngine({ webAudioConnectTimeoutMs: 25, directConnectTimeoutMs: 25 });
    engine.audioA = new MockAudioElement();
    engine.audioB = new MockAudioElement();
    engine.radioAudio = new MockAudioElement();
    engine.initAudioElements();

    // 1. Timeout classification
    engine.audioB.play = () => new Promise(() => {});
    engine.radioAudio.play = () => new Promise(() => {});
    await withRefTimeout(
      engine.playRadio({ id: 'err_timeout', name: 'Timeout', streamUrl: 'https://stream.example.org/t.mp3' }),
      2000,
      'lastConnectError timeout classification'
    );
    assert.equal(engine.streamState, 'error');
    assert.ok(engine.lastConnectError);
    assert.equal(engine.lastConnectError.kind, 'timeout');
    assert.equal(engine.lastConnectError.name, 'TimeoutError');
    assert.match(engine.lastConnectError.message, /timed out/i);
    assert.ok(engine.lastConnectError.timestamp);

    // Cleared immediately on new playRadio() start
    let resolveStarted;
    const started = new Promise((resolve) => { resolveStarted = resolve; });
    engine.audioA.play = () => {
      resolveStarted();
      return new Promise(() => {});
    };
    const pendingRadio = engine.playRadio({ id: 'clear_check', name: 'Clear Check', streamUrl: 'https://stream.example.org/c.mp3' });
    await started;
    assert.equal(engine.lastConnectError, null, 'lastConnectError must clear to null when new playRadio() starts');
    engine.cancelConnectAttempt();
    await pendingRadio;

    // 2. Aborted classification when cancelConnectAttempt occurs for active gen
    assert.ok(engine.lastConnectError);
    assert.equal(engine.lastConnectError.kind, 'aborted');
    assert.equal(engine.lastConnectError.name, 'AbortError');

    // Cleared on 'playing' event
    engine.isRadio = true;
    engine.activePlayer = 'A';
    engine.getActiveAudio().dispatchEvent('playing');
    assert.equal(engine.lastConnectError, null, 'lastConnectError must clear to null on playing event');

    // 3. Media error classification (code 4)
    engine.audioB.play = () => {
      queueMicrotask(() => {
        engine.audioB.error = { code: 4, message: 'MEDIA_ERR_SRC_NOT_SUPPORTED' };
        engine.audioB.dispatchEvent('error');
      });
      return new Promise(() => {});
    };
    engine.radioAudio.play = () => {
      queueMicrotask(() => {
        engine.radioAudio.error = { code: 4, message: 'MEDIA_ERR_SRC_NOT_SUPPORTED' };
        engine.radioAudio.dispatchEvent('error');
      });
      return new Promise(() => {});
    };
    await engine.playRadio({ id: 'err_media', name: 'Media Err', streamUrl: 'https://stream.example.org/m.mp3' });
    assert.equal(engine.lastConnectError.kind, 'media');
    assert.match(engine.lastConnectError.message, /MEDIA_ERR_SRC_NOT_SUPPORTED/);

    // 4. Network error classification via MEDIA_ERR_NETWORK (code 2)
    engine.audioA.play = () => {
      queueMicrotask(() => {
        engine.audioA.error = { code: 2, message: 'MEDIA_ERR_NETWORK' };
        engine.audioA.dispatchEvent('error');
      });
      return new Promise(() => {});
    };
    engine.radioAudio.play = () => {
      queueMicrotask(() => {
        engine.radioAudio.error = { code: 2, message: 'MEDIA_ERR_NETWORK' };
        engine.radioAudio.dispatchEvent('error');
      });
      return new Promise(() => {});
    };
    await engine.playRadio({ id: 'err_net_code', name: 'Net Code', streamUrl: 'https://stream.example.org/n1.mp3' });
    assert.equal(engine.lastConnectError.kind, 'network');

    // 5. Network error classification via navigator.onLine === false
    const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { onLine: false }
    });
    try {
      engine.audioB.play = async () => { throw new Error('Failed to fetch stream'); };
      engine.radioAudio.play = async () => { throw new Error('Failed to fetch stream'); };
      await engine.playRadio({ id: 'err_offline', name: 'Offline', streamUrl: 'https://stream.example.org/off.mp3' });
      assert.equal(engine.lastConnectError.kind, 'network');
    } finally {
      if (prevNavigatorDesc) {
        Object.defineProperty(globalThis, 'navigator', prevNavigatorDesc);
      } else {
        delete globalThis.navigator;
      }
    }

    // 6. Cleared on new playTrack() start
    engine.audioA.play = async () => {};
    engine.audioB.play = async () => {};
    await engine.playTrack({ id: 'trk_clear', title: 'Local Clear', src: 'blob:http://localhost/clear' });
    assert.equal(engine.lastConnectError, null, 'lastConnectError must clear to null when playTrack() starts');

    engine.destroy();
  });

  await t.test('Verification that zero setInterval polling loops exist in audio-engine.js', () => {
    const enginePath = new URL('../../src/player/audio-engine.js', import.meta.url);
    const sourceCode = fs.readFileSync(enginePath, 'utf8');
    assert.equal(
      sourceCode.includes('setInterval'),
      false,
      'audio-engine.js must NOT contain any setInterval polling loops (zero synthetic polling)'
    );
  });
});

