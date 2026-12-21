import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hydratePlaybackState, togglePlaybackSource, savePlaybackState, initApp } from '../../src/main.js';
import { AudioEngine } from '../../src/player/audio-engine.js';
import { setupMockDom, teardownMockDom } from '../helpers/mock-dom.js';
import { db } from '../../src/storage/db.js';
import { layers } from '../../src/ui/layers.js';
import { getDiagnosticErrors, clearDiagnosticErrors } from '../../src/utils/diagnostics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../');
const INDEX_PATH = path.join(ROOT_DIR, 'index.html');

test('Shell Architecture - index.html has minimal containers and no legacy shell chrome', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');

  // Must contain minimal 4 container roots
  assert.ok(html.includes('id="stage-root"'), 'Must contain stage-root container');
  assert.ok(html.includes('id="layer-root"'), 'Must contain layer-root container');
  assert.ok(html.includes('id="toast-root"'), 'Must contain toast-root container');
  assert.ok(html.includes('id="aria-live-region"'), 'Must contain aria-live-region container');

  // Must NOT contain legacy multi-view shell elements
  assert.ok(!html.includes('app-sidebar'), 'Must not contain legacy app-sidebar');
  assert.ok(!html.includes('mobile-nav'), 'Must not contain legacy mobile-nav');
  assert.ok(!html.includes('top-bar'), 'Must not contain legacy top-bar');
  assert.ok(!html.includes('player-bar-container'), 'Must not contain legacy player-bar-container');
  assert.ok(!html.includes('global-search-input'), 'Must not contain legacy global-search-input');

  // Preserves verbatim PWA and Security assets
  assert.ok(html.includes('<link rel="manifest" href="./manifest.webmanifest" />'), 'Preserves relative manifest link');
  assert.ok(html.includes('<link rel="icon" type="image/svg+xml" href="./favicon.svg" />'), 'Preserves relative favicon link');
  assert.ok(html.includes('<meta name="theme-color" content="#0b0f17" />'), 'Preserves theme-color meta');
  assert.ok(html.includes('<script type="module" src="./src/main.js"></script>'), 'Preserves relative main.js script');
  assert.ok(html.includes('Content-Security-Policy'), 'Preserves CSP meta tag');
});

test('Shell Hydration - hydratePlaybackState restores radio state on cold start', async () => {
  const mockDb = {
    async getPlaybackState() {
      return {
        isRadio: true,
        stationId: 'station-ambient',
        volume: 0.65,
        muted: false
      };
    },
    async getAllTracks() {
      return [];
    }
  };

  const mockAudioEngine = {
    isRadio: false,
    isPlaying: true, // should be forced to false
    volume: 1.0,
    muted: false,
    currentStation: null,
    currentTrack: null,
    streamState: 'playing',
    notified: false,
    setVolume(v) {
      this.volume = v;
    },
    notifyState() {
      this.notified = true;
    }
  };

  const mockQueueManager = {
    shuffle: false,
    repeat: 'off',
    setQueue() {}
  };

  const mockStations = [
    { id: 'station-ambient', name: 'Ambient Space', genre: 'Ambient' }
  ];

  const result = await hydratePlaybackState({
    db: mockDb,
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    stations: mockStations
  });

  assert.equal(result.type, 'radio');
  assert.equal(mockAudioEngine.isRadio, true, 'AudioEngine isRadio must be true');
  assert.equal(mockAudioEngine.currentStation?.id, 'station-ambient', 'Station must be restored');
  assert.equal(mockAudioEngine.volume, 0.65, 'Volume must be restored to 0.65');
  assert.equal(mockAudioEngine.isPlaying, false, 'AudioEngine must NOT auto-play on cold start');
  assert.equal(mockAudioEngine.streamState, 'idle', 'Stream state must be idle');
  assert.equal(mockAudioEngine.notified, true, 'State listeners must be notified');
});

test('Shell Hydration - hydratePlaybackState restores local track state on cold start', async () => {
  const mockTrack = {
    id: 'trk-1',
    title: 'Solar Flare',
    artist: 'Astral',
    duration: 240
  };

  const mockDb = {
    async getPlaybackState() {
      return {
        isRadio: false,
        trackId: 'trk-1',
        currentTime: 75.5,
        duration: 240,
        volume: 0.8,
        muted: true,
        shuffle: true,
        repeat: 'all'
      };
    },
    async getAllTracks() {
      return [mockTrack];
    }
  };

  let queuedTracks = null;
  let queuedIndex = -1;

  const mockQueueManager = {
    shuffle: false,
    repeat: 'off',
    setQueue(tracks, idx) {
      queuedTracks = tracks;
      queuedIndex = idx;
    }
  };

  const mockAudioEngine = {
    isRadio: true,
    isPlaying: true,
    volume: 1.0,
    muted: false,
    currentTime: 0,
    duration: 0,
    currentTrack: null,
    currentStation: { id: 'old-st' },
    notified: false,
    setVolume(v) {
      this.volume = v;
    },
    notifyState() {
      this.notified = true;
    }
  };

  const result = await hydratePlaybackState({
    db: mockDb,
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager
  });

  assert.equal(result.type, 'track');
  assert.equal(mockAudioEngine.isRadio, false, 'AudioEngine isRadio must be false');
  assert.equal(mockAudioEngine.currentTrack?.id, 'trk-1', 'Track must be hydrated');
  assert.equal(mockAudioEngine.currentStation, null, 'CurrentStation must be null');
  assert.equal(mockAudioEngine.currentTime, 75.5, 'Current time must be restored');
  assert.equal(mockAudioEngine.duration, 240, 'Duration must be restored');
  assert.equal(mockAudioEngine.volume, 0.8, 'Volume must be 0.8');
  assert.equal(mockAudioEngine.muted, true, 'Muted state must be restored');
  assert.equal(mockAudioEngine.isPlaying, false, 'AudioEngine must NOT auto-play');
  assert.equal(mockQueueManager.shuffle, true, 'Queue shuffle must be restored');
  assert.equal(mockQueueManager.repeat, 'all', 'Queue repeat must be restored');
  assert.equal(queuedIndex, 0, 'Queue index must be set');
  assert.equal(queuedTracks?.length, 1, 'Queue tracks must be populated');
  assert.equal(mockAudioEngine.notified, true, 'Listeners must be notified');
});

test('Shell Hydration - fallback to first track if no saved state exists', async () => {
  const mockTrack = { id: 'trk-default', title: 'Default Song', duration: 180 };

  const mockDb = {
    async getPlaybackState() {
      return null;
    },
    async getAllTracks() {
      return [mockTrack];
    }
  };

  const mockQueueManager = {
    shuffle: false,
    repeat: 'off',
    setQueue() {}
  };

  const mockAudioEngine = {
    isRadio: false,
    isPlaying: false,
    volume: 1.0,
    muted: false,
    currentTrack: null,
    currentStation: null,
    notifyState() {}
  };

  const result = await hydratePlaybackState({
    db: mockDb,
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager
  });

  assert.equal(result.type, 'track');
  assert.equal(mockAudioEngine.currentTrack?.id, 'trk-default');
  assert.equal(mockAudioEngine.isPlaying, false);
});

test('Shell Hydration - fallback to first curated station if no saved state and no tracks', async () => {
  const mockDb = {
    async getPlaybackState() {
      return null;
    },
    async getAllTracks() {
      return [];
    }
  };

  const mockQueueManager = {
    shuffle: false,
    repeat: 'off',
    setQueue() {}
  };

  const mockAudioEngine = {
    isRadio: false,
    isPlaying: false,
    volume: 1.0,
    muted: false,
    currentTrack: null,
    currentStation: null,
    notifyState() {}
  };

  const mockStations = [
    { id: 'fallback-radio', name: 'Fallback Radio' }
  ];

  const result = await hydratePlaybackState({
    db: mockDb,
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    stations: mockStations
  });

  assert.equal(result.type, 'radio');
  assert.equal(mockAudioEngine.currentStation?.id, 'fallback-radio');
  assert.equal(mockAudioEngine.isRadio, true);
  assert.equal(mockAudioEngine.isPlaying, false);
});

test('Shell Hydration - hydratePlaybackState handles real AudioEngine and getter-only prototype without TypeError', async () => {
  const mockTrack = {
    id: 'trk-prototype-test',
    title: 'Hydration Safety',
    duration: 300
  };

  const mockDb = {
    async getPlaybackState() {
      return {
        isRadio: false,
        trackId: 'trk-prototype-test',
        currentTime: 45.2,
        duration: 300,
        volume: 0.7,
        muted: false
      };
    },
    async getAllTracks() {
      return [mockTrack];
    }
  };

  const mockQueueManager = {
    shuffle: false,
    repeat: 'off',
    setQueue() {}
  };

  // 1. Verify with real AudioEngine instance
  const realEngine = new AudioEngine();
  const resultReal = await hydratePlaybackState({
    db: mockDb,
    audioEngine: realEngine,
    queueManager: mockQueueManager
  });

  assert.equal(resultReal.type, 'track');
  assert.equal(realEngine.currentTime, 45.2, 'Real AudioEngine currentTime should be hydrated');
  assert.equal(realEngine.duration, 300, 'Real AudioEngine duration should be hydrated');

  // 2. Verify with an object having getter-only prototype (defensive try/catch check)
  const getterOnlyProto = {};
  Object.defineProperty(getterOnlyProto, 'currentTime', {
    get() { return 10; },
    configurable: true
  });
  Object.defineProperty(getterOnlyProto, 'duration', {
    get() { return 100; },
    configurable: true
  });

  const strictGetterEngine = Object.create(getterOnlyProto);
  strictGetterEngine.isRadio = false;
  strictGetterEngine.isPlaying = true;
  strictGetterEngine.currentTrack = null;
  strictGetterEngine.currentStation = null;
  strictGetterEngine.volume = 1.0;
  strictGetterEngine.muted = false;
  strictGetterEngine.notifyState = () => {};

  // This must not throw TypeError: Cannot set property currentTime of #<Object> which has only a getter
  const resultStrict = await hydratePlaybackState({
    db: mockDb,
    audioEngine: strictGetterEngine,
    queueManager: mockQueueManager
  });

  assert.equal(resultStrict.type, 'track');
  assert.equal(strictGetterEngine.isPlaying, false);
});

test('Shell Source Switching - togglePlaybackSource switches radio to local track', async () => {
  const mockTrack = { id: 'trk-fav', title: 'Favorite Track' };
  let playedTrack = null;
  const toasts = [];

  const mockAudioEngine = {
    isRadio: true,
    currentTrack: mockTrack,
    currentStation: { id: 'st-1', name: 'Radio One' },
    async playTrack(t) {
      playedTrack = t;
      this.isRadio = false;
    }
  };

  const mockQueueManager = {
    getCurrent() {
      return { track: mockTrack };
    }
  };

  await togglePlaybackSource({
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    onToast: (msg) => toasts.push(msg)
  });

  assert.equal(playedTrack?.id, 'trk-fav', 'Should have called playTrack on local track');
  assert.equal(mockAudioEngine.isRadio, false, 'Audio engine isRadio must be false');
  assert.ok(toasts.includes('[SOURCE: LOCAL]'), 'Toast announcing [SOURCE: LOCAL] must be shown');
});

test('Shell Source Switching - togglePlaybackSource opens browse sheet and prompts user to choose when no prior track was selected', async () => {
  let openedTab = null;
  let playedTrack = null;
  let paused = false;
  const toasts = [];

  const mockAudioEngine = {
    isRadio: true,
    currentTrack: null,
    currentStation: { id: 'st-ambient', name: 'Ambient Radio' },
    pause() {
      paused = true;
    },
    async playTrack(t) {
      playedTrack = t;
      this.isRadio = false;
    }
  };

  const mockDb = {
    async getAllTracks() {
      return [
        { id: 'trk-1', title: 'First Song', isMissing: false },
        { id: 'trk-2', title: 'Second Song', isMissing: false }
      ];
    }
  };

  const mockQueueManager = {
    getCurrent() { return null; },
    setQueue() {}
  };

  await togglePlaybackSource({
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    db: mockDb,
    lastTrack: null,
    onOpenBrowse: (tab) => {
      openedTab = tab;
    },
    onToast: (msg) => toasts.push(msg)
  });

  assert.equal(playedTrack, null, 'Must NOT auto-play unchosen track');
  assert.equal(paused, true, 'Radio must be paused');
  assert.equal(mockAudioEngine.isRadio, false, 'Source must switch to local');
  assert.equal(openedTab, 'library', 'Must open library browse sheet');
  assert.ok(toasts.includes('[CHOOSE A TRACK]'), 'Must toast [CHOOSE A TRACK]');
});

test('Shell Source Switching - togglePlaybackSource prompts pickFolder when switching from radio with no local tracks', async () => {
  let pickFolderCalled = false;
  let playedTrack = null;
  const toasts = [];

  const mockAudioEngine = {
    isRadio: true,
    currentTrack: null,
    currentStation: { id: 'st-1', name: 'Radio One' },
    async playTrack(t) {
      playedTrack = t;
      this.isRadio = false;
    }
  };

  let tracksInDb = [];
  const mockDb = {
    async getAllTracks() {
      return tracksInDb;
    }
  };

  const mockQueueManager = {
    getCurrent() { return null; },
    setQueue() {}
  };

  await togglePlaybackSource({
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    db: mockDb,
    onPickFolder: async () => {
      pickFolderCalled = true;
      tracksInDb = [{ id: 'new-trk', title: 'New Local Song' }];
      return true;
    },
    onToast: (msg) => toasts.push(msg)
  });

  assert.equal(pickFolderCalled, true, 'pickFolder must be invoked when switching to local without tracks');
  assert.equal(playedTrack?.id, 'new-trk', 'Should play newly indexed track after folder selection');
  assert.equal(mockAudioEngine.isRadio, false, 'Audio engine isRadio must be false');
  assert.ok(toasts.includes('[SOURCE: LOCAL]'), 'Toast announcing [SOURCE: LOCAL] must be shown');
});

test('Shell Source Switching - togglePlaybackSource retains radio when folder picker is canceled', async () => {
  let playedTrack = null;
  const toasts = [];

  const mockAudioEngine = {
    isRadio: true,
    currentTrack: null,
    currentStation: { id: 'st-1', name: 'Radio One' },
    async playTrack(t) {
      playedTrack = t;
      this.isRadio = false;
    }
  };

  const mockDb = {
    async getAllTracks() {
      return [];
    }
  };

  const mockQueueManager = {
    getCurrent() { return null; },
    setQueue() {}
  };

  await togglePlaybackSource({
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    db: mockDb,
    onPickFolder: async () => false,
    onToast: (msg) => toasts.push(msg)
  });

  assert.equal(playedTrack, null, 'No track should be played when picker is canceled');
  assert.equal(mockAudioEngine.isRadio, true, 'Audio engine must remain on radio');
  assert.ok(toasts.includes('[NO LOCAL TRACKS]'), 'Toast announcing [NO LOCAL TRACKS] must be shown');
});

test('Shell Source Switching - togglePlaybackSource switches local track to radio station', async () => {
  const mockStation = { id: 'st-fav', name: 'Favorite Radio' };
  let playedStation = null;
  const toasts = [];

  const mockAudioEngine = {
    isRadio: false,
    currentTrack: { id: 'trk-1' },
    currentStation: mockStation,
    async playRadio(s) {
      playedStation = s;
      this.isRadio = true;
    }
  };

  const mockQueueManager = {
    getCurrent() {
      return { track: { id: 'trk-1' } };
    }
  };

  await togglePlaybackSource({
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    onToast: (msg) => toasts.push(msg)
  });

  assert.equal(playedStation?.id, 'st-fav', 'Should have called playRadio on station');
  assert.equal(mockAudioEngine.isRadio, true, 'Audio engine isRadio must be true');
  assert.ok(toasts.includes('[SOURCE: RADIO]'), 'Toast announcing [SOURCE: RADIO] must be shown');
});

test('Shell Source Switching - togglePlaybackSource preserves lastStation across transitions', async () => {
  const stationAlpha = { id: 'st-alpha', name: 'Alpha Jazz' };
  const trackBeta = { id: 'trk-beta', title: 'Beta Beat' };
  let currentPlaying = null;

  const mockAudioEngine = {
    isRadio: true,
    currentStation: stationAlpha,
    currentTrack: trackBeta,
    async playTrack(t) {
      this.isRadio = false;
      this.currentTrack = t;
      this.currentStation = null; // simulate audio engine clearing station
      currentPlaying = t;
    },
    async playRadio(s) {
      this.isRadio = true;
      this.currentStation = s;
      currentPlaying = s;
    }
  };

  const mockQueueManager = {
    getCurrent() {
      return { track: trackBeta };
    }
  };

  // 1. Switch from radio stationAlpha to local trackBeta
  await togglePlaybackSource({
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    onToast: () => {}
  });

  assert.equal(mockAudioEngine.isRadio, false);
  assert.equal(currentPlaying.id, 'trk-beta');
  assert.equal(mockAudioEngine.currentStation, null);

  // 2. Switch back to radio: must recover stationAlpha, NOT fallback to stations[0]
  const mockFallbackStations = [
    { id: 'st-fallback', name: 'Fallback Station' }
  ];

  await togglePlaybackSource({
    audioEngine: mockAudioEngine,
    queueManager: mockQueueManager,
    stations: mockFallbackStations,
    onToast: () => {}
  });

  assert.equal(mockAudioEngine.isRadio, true);
  assert.equal(mockAudioEngine.currentStation?.id, 'st-alpha', 'Must recover stationAlpha');
});

test('Shell Persistence - savePlaybackState serializes state cleanly with null safety', async () => {
  let savedRecord = null;
  const mockDb = {
    async savePlaybackState(rec) {
      savedRecord = rec;
      return rec;
    }
  };

  // 1. Null safety: should not throw
  await savePlaybackState(null, mockDb);
  assert.equal(savedRecord, null, 'Null state must no-op without saving');

  await savePlaybackState(undefined, mockDb);
  assert.equal(savedRecord, null, 'Undefined state must no-op without saving');

  // 2. Valid local track state serialization
  const localState = {
    isRadio: false,
    currentTrack: { id: 'trk-101', title: 'Cosmic Drift' },
    currentStation: null,
    currentTime: 124.5,
    duration: 300,
    volume: 0.75,
    muted: false,
    repeat: 'one',
    shuffle: true
  };

  await savePlaybackState(localState, mockDb);

  assert.ok(savedRecord, 'Record must be saved');
  assert.equal(savedRecord.isRadio, false);
  assert.equal(savedRecord.trackId, 'trk-101');
  assert.equal(savedRecord.currentStation, null);
  assert.equal(savedRecord.currentTime, 124.5);
  assert.equal(savedRecord.duration, 300);
  assert.equal(savedRecord.volume, 0.75);
  assert.equal(savedRecord.muted, false);
  assert.equal(savedRecord.repeat, 'one');
  assert.equal(savedRecord.shuffle, true);

  // 3. Valid radio state serialization with defaults
  const radioState = {
    isRadio: true,
    currentStation: { id: 'st-groove', name: 'Groove FM' }
  };

  await savePlaybackState(radioState, mockDb);

  assert.equal(savedRecord.isRadio, true);
  assert.equal(savedRecord.stationId, 'st-groove');
  assert.equal(savedRecord.currentTrack, null);
  assert.equal(savedRecord.volume, 1.0, 'Default volume 1.0');
  assert.equal(savedRecord.repeat, 'off', 'Default repeat off');
  assert.equal(savedRecord.shuffle, false, 'Default shuffle false');
});

test('Shell Hydration - automatically migrates saved bbc_radio_6 to nts_radio_1', async () => {
  let savedRecord = null;
  const mockDb = {
    async getPlaybackState() {
      return {
        isRadio: true,
        stationId: 'bbc_radio_6',
        currentStation: { id: 'bbc_radio_6', name: 'BBC Radio 6 Music', streamUrl: 'https://stream.live.vc.bbcmedia.co.uk/bbc_6music' },
        volume: 0.8
      };
    },
    async savePlaybackState(state) {
      savedRecord = state;
    },
    async getAllTracks() {
      return [];
    },
    async getStations() {
      return [];
    },
    async saveStations() {}
  };

  const mockAudioEngine = {
    isRadio: false,
    isPlaying: true,
    volume: 1.0,
    muted: false,
    currentStation: null,
    currentTrack: null,
    streamState: 'idle',
    notifyState() {}
  };

  const result = await hydratePlaybackState({
    db: mockDb,
    audioEngine: mockAudioEngine,
    queueManager: { clear() {}, setQueue() {} }
  });

  assert.equal(result.type, 'radio');
  assert.equal(result.station.id, 'nts_radio_1', 'Must migrate bbc_radio_6 to nts_radio_1');
  assert.equal(mockAudioEngine.currentStation.id, 'nts_radio_1');
  assert.equal(mockAudioEngine.isRadio, true);
  assert.equal(savedRecord?.stationId, 'nts_radio_1', 'Must persist migrated stationId to DB');
});

test('Shell Hydration - migrates any DEPRECATED_STATIONS entry (e.g. mirchi_edge -> mixify_hindi) and persists playbackState', async () => {
  let savedRecord = null;
  const mockDb = {
    async getPlaybackState() {
      return {
        isRadio: true,
        stationId: 'mirchi_edge',
        currentStation: {
          id: 'mirchi_edge',
          name: 'Mirchi Edge',
          streamUrl: 'https://stale.example.com/mirchi.mp3'
        },
        volume: 0.75
      };
    },
    async savePlaybackState(state) {
      savedRecord = state;
    },
    async getAllTracks() {
      return [];
    },
    async getStations() {
      return [];
    },
    async saveStations() {}
  };

  const mockAudioEngine = {
    isRadio: false,
    isPlaying: true,
    volume: 1.0,
    muted: false,
    currentStation: null,
    currentTrack: null,
    streamState: 'idle',
    notifyState() {}
  };

  const replacementCatalog = [
    {
      id: 'mixify_hindi',
      name: 'Mixify Hindi',
      streamUrl: 'https://stream.example.org/mixify.mp3',
      genre: 'Bollywood / Hindi',
      bitrate: '128 kbps',
      favicon: '',
      description: 'Hindi hits',
      country: 'India',
      homepageUrl: 'https://mixify.in/',
      provider: 'Mixify',
      isCustom: false,
      isFavorite: false
    }
  ];

  const result = await hydratePlaybackState({
    db: mockDb,
    audioEngine: mockAudioEngine,
    queueManager: { clear() {}, setQueue() {} },
    stations: replacementCatalog
  });

  assert.equal(result.type, 'radio');
  assert.equal(result.station.id, 'mixify_hindi', 'Must migrate mirchi_edge to mixify_hindi');
  assert.equal(mockAudioEngine.currentStation.id, 'mixify_hindi');
  assert.equal(savedRecord?.stationId, 'mixify_hindi', 'Must persist migrated stationId');
  assert.equal(savedRecord?.currentStation?.id, 'mixify_hindi', 'Must persist migrated currentStation');
});

test('Shell Hydration - refreshes stale curated station streamUrl and metadata from catalog and persists playbackState', async () => {
  let savedRecord = null;
  const mockDb = {
    async getPlaybackState() {
      return {
        isRadio: true,
        stationId: 'rp_main',
        currentStation: {
          id: 'rp_main',
          name: 'Radio Paradise Old',
          streamUrl: 'https://stale.radioparadise.com/old.mp3',
          genre: 'Eclectic',
          favicon: 'https://stale.example.com/dead.png',
          bitrate: '128 kbps',
          description: 'Old desc',
          country: 'USA',
          homepageUrl: 'https://old.example.com/',
          provider: 'RP',
          isCustom: false,
          isFavorite: true
        },
        volume: 0.9
      };
    },
    async savePlaybackState(state) {
      savedRecord = state;
    },
    async getAllTracks() {
      return [];
    },
    async getStations() {
      return [];
    },
    async saveStations() {}
  };

  const mockAudioEngine = {
    isRadio: false,
    isPlaying: true,
    volume: 1.0,
    muted: false,
    currentStation: null,
    currentTrack: null,
    streamState: 'idle',
    notifyState() {}
  };

  const freshCatalog = [
    {
      id: 'rp_main',
      name: 'Radio Paradise (Main Mix)',
      streamUrl: 'https://stream.radioparadise.com/mp3-320',
      genre: 'Eclectic / Rock / World',
      favicon: '',
      bitrate: '320 kbps',
      description: 'Listener-supported eclectic mix',
      country: 'USA',
      homepageUrl: 'https://radioparadise.com/',
      provider: 'Radio Paradise',
      isCustom: false,
      isFavorite: false
    }
  ];

  const result = await hydratePlaybackState({
    db: mockDb,
    audioEngine: mockAudioEngine,
    queueManager: { clear() {}, setQueue() {} },
    stations: freshCatalog
  });

  assert.equal(result.type, 'radio');
  assert.equal(result.station.streamUrl, 'https://stream.radioparadise.com/mp3-320', 'Must refresh stale streamUrl');
  assert.equal(result.station.name, 'Radio Paradise (Main Mix)', 'Must refresh stale name');
  assert.equal(result.station.favicon, '', 'Must refresh cleared favicon');
  assert.equal(result.station.bitrate, '320 kbps', 'Must refresh stale bitrate');
  assert.equal(result.station.isFavorite, true, 'Must preserve saved isFavorite flag');
  assert.equal(savedRecord?.currentStation?.streamUrl, 'https://stream.radioparadise.com/mp3-320', 'Must persist refreshed station');
});

test('Shell Hydration - preserves user custom station (isCustom: true) intact without overwriting', async () => {
  let saveCalled = false;
  const customStation = {
    id: 'rp_main',
    name: 'My Custom Override',
    streamUrl: 'https://my-custom-stream.example.org/live',
    genre: 'Custom',
    isCustom: true,
    isFavorite: true
  };

  const mockDb = {
    async getPlaybackState() {
      return {
        isRadio: true,
        stationId: customStation.id,
        currentStation: customStation,
        volume: 0.5
      };
    },
    async savePlaybackState() {
      saveCalled = true;
    },
    async getAllTracks() {
      return [];
    },
    async getStations() {
      return [];
    },
    async saveStations() {}
  };

  const mockAudioEngine = {
    isRadio: false,
    isPlaying: true,
    volume: 1.0,
    muted: false,
    currentStation: null,
    currentTrack: null,
    streamState: 'idle',
    notifyState() {}
  };

  const catalogWithSameId = [
    {
      id: 'rp_main',
      name: 'Radio Paradise (Main Mix)',
      streamUrl: 'https://stream.radioparadise.com/mp3-320',
      isCustom: false
    }
  ];

  const result = await hydratePlaybackState({
    db: mockDb,
    audioEngine: mockAudioEngine,
    queueManager: { clear() {}, setQueue() {} },
    stations: catalogWithSameId
  });

  assert.equal(result.type, 'radio');
  assert.equal(result.station.streamUrl, 'https://my-custom-stream.example.org/live', 'Custom station streamUrl must be preserved');
  assert.equal(result.station.name, 'My Custom Override', 'Custom station name must be preserved');
  assert.equal(result.station.isCustom, true, 'isCustom must remain true');
  assert.equal(saveCalled, false, 'Custom station must not trigger overwrite savePlaybackState');
});

test('Shell Module - src/main.js explicitly imports equalizer from ./player/equalizer.js', () => {
  const mainJsPath = path.join(ROOT_DIR, 'src/main.js');
  const code = fs.readFileSync(mainJsPath, 'utf8');

  const hasEqualizerImport = /import\s*\{\s*[^}]*\bequalizer\b[^}]*\}\s*from\s*['"]\.\/player\/equalizer\.js['"]/.test(code);
  assert.ok(
    hasEqualizerImport,
    'src/main.js must import { equalizer } from "./player/equalizer.js" to prevent ReferenceError at runtime'
  );
});

test('Shell Bootstrap - initApp initializes modals and mounts stage without ReferenceError on equalizer', async () => {
  setupMockDom();
  clearDiagnosticErrors();

  const originalDbInit = db.init;
  const originalGetPlaybackState = db.getPlaybackState;
  const originalGetAllTracks = db.getAllTracks;
  const originalGetStations = db.getStations;
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;

  const timerIds = [];
  globalThis.setInterval = (...args) => {
    const timer = originalSetInterval(...args);
    if (typeof timer?.unref === 'function') timer.unref();
    timerIds.push({ type: 'interval', timer });
    return timer;
  };
  globalThis.setTimeout = (...args) => {
    const timer = originalSetTimeout(...args);
    if (typeof timer?.unref === 'function') timer.unref();
    timerIds.push({ type: 'timeout', timer });
    return timer;
  };

  db.init = async () => {};
  db.getPlaybackState = async () => null;
  db.getAllTracks = async () => [];
  db.getStations = async () => [];

  // Setup DOM roots required by index.html / initApp
  document.body.innerHTML = `
    <div id="stage-root"></div>
    <div id="layer-root"></div>
    <div id="toast-root"></div>
    <div id="aria-live-region"></div>
  `;

  try {
    await initApp();

    const diagnosticErrors = getDiagnosticErrors().filter(
      (err) => err.context === 'App bootstrap failure'
    );
    assert.equal(
      diagnosticErrors.length,
      0,
      `App bootstrap must not encounter errors. Found: ${diagnosticErrors.map((e) => e.message).join(', ')}`
    );

    const stageRoot = document.getElementById('stage-root');
    assert.ok(stageRoot.children.length > 0, 'Stage must be mounted into stage-root on successful bootstrap');

    assert.ok(layers._factories.has('feedback'), 'Feedback layer must be registered');
    const feedbackLayer = layers._factories.get('feedback')();
    assert.ok(feedbackLayer.element, 'Feedback layer element must exist');
  } finally {
    for (const t of timerIds) {
      if (t.type === 'interval') {
        clearInterval(t.timer);
      } else {
        clearTimeout(t.timer);
      }
    }
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
    db.init = originalDbInit;
    db.getPlaybackState = originalGetPlaybackState;
    db.getAllTracks = originalGetAllTracks;
    db.getStations = originalGetStations;
    layers.destroy();
    teardownMockDom();
  }
});

test('Shell Bootstrap - initApp registers ServiceWorker immediately when document.readyState is complete', async () => {
  setupMockDom({ readyState: 'complete' });
  clearDiagnosticErrors();

  const originalDbInit = db.init;
  const originalGetPlaybackState = db.getPlaybackState;
  const originalGetAllTracks = db.getAllTracks;
  const originalGetStations = db.getStations;
  const originalFetch = globalThis.fetch;
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  const prevNavDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const timerIds = [];
  globalThis.setInterval = (...args) => {
    const timer = originalSetInterval(...args);
    if (typeof timer?.unref === 'function') timer.unref();
    timerIds.push({ type: 'interval', timer });
    return timer;
  };
  globalThis.setTimeout = (...args) => {
    const timer = originalSetTimeout(...args);
    if (typeof timer?.unref === 'function') timer.unref();
    timerIds.push({ type: 'timeout', timer });
    return timer;
  };

  let registeredPath = null;
  let registeredOptions = null;
  let controllerChangeListeners = [];

  const mockRegistration = {
    scope: 'http://localhost:3000/',
    update: async () => {},
    addEventListener: () => {}
  };

  Object.defineProperty(globalThis, 'navigator', {
    value: {
      userAgent: 'MockBrowser/1.0',
      serviceWorker: {
        addEventListener: (evt, fn) => {
          if (evt === 'controllerchange') controllerChangeListeners.push(fn);
        },
        register: async (scriptPath, options) => {
          registeredPath = scriptPath;
          registeredOptions = options;
          return mockRegistration;
        },
        getRegistration: async () => mockRegistration
      }
    },
    configurable: true,
    writable: true
  });

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ version: 'v2026.09.040' })
  });

  db.init = async () => {};
  db.getPlaybackState = async () => null;
  db.getAllTracks = async () => [];
  db.getStations = async () => [];

  document.body.innerHTML = `
    <div id="stage-root"></div>
    <div id="layer-root"></div>
    <div id="toast-root"></div>
    <div id="aria-live-region"></div>
  `;

  try {
    await initApp();

    // Assert that navigator.serviceWorker.register was called without relying on a window 'load' event
    assert.ok(
      registeredPath !== null,
      'navigator.serviceWorker.register must be called when document.readyState is complete'
    );
    assert.equal(registeredPath, './sw.js');
    assert.deepEqual(registeredOptions, { scope: './' });
  } finally {
    for (const t of timerIds) {
      if (t.type === 'interval') clearInterval(t.timer);
      else clearTimeout(t.timer);
    }
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
    if (prevNavDescriptor) {
      Object.defineProperty(globalThis, 'navigator', prevNavDescriptor);
    }
    globalThis.fetch = originalFetch;
    db.init = originalDbInit;
    db.getPlaybackState = originalGetPlaybackState;
    db.getAllTracks = originalGetAllTracks;
    db.getStations = originalGetStations;
    layers.destroy();
    teardownMockDom();
  }
});

test('Shell Bootstrap - initApp registers ServiceWorker when document.readyState is loading on load event', async () => {
  setupMockDom({ readyState: 'loading' });
  clearDiagnosticErrors();

  const originalDbInit = db.init;
  const originalGetPlaybackState = db.getPlaybackState;
  const originalGetAllTracks = db.getAllTracks;
  const originalGetStations = db.getStations;
  const originalFetch = globalThis.fetch;
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  const prevNavDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const timerIds = [];
  globalThis.setInterval = (...args) => {
    const timer = originalSetInterval(...args);
    if (typeof timer?.unref === 'function') timer.unref();
    timerIds.push({ type: 'interval', timer });
    return timer;
  };
  globalThis.setTimeout = (...args) => {
    const timer = originalSetTimeout(...args);
    if (typeof timer?.unref === 'function') timer.unref();
    timerIds.push({ type: 'timeout', timer });
    return timer;
  };

  let registeredPath = null;
  const mockRegistration = {
    scope: 'http://localhost:3000/',
    update: async () => {},
    addEventListener: () => {}
  };

  Object.defineProperty(globalThis, 'navigator', {
    value: {
      userAgent: 'MockBrowser/1.0',
      serviceWorker: {
        addEventListener: () => {},
        register: async (scriptPath) => {
          registeredPath = scriptPath;
          return mockRegistration;
        },
        getRegistration: async () => mockRegistration
      }
    },
    configurable: true,
    writable: true
  });

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ version: 'v2026.09.040' })
  });

  db.init = async () => {};
  db.getPlaybackState = async () => null;
  db.getAllTracks = async () => [];
  db.getStations = async () => [];

  document.body.innerHTML = `
    <div id="stage-root"></div>
    <div id="layer-root"></div>
    <div id="toast-root"></div>
    <div id="aria-live-region"></div>
  `;

  try {
    await initApp();

    // Before load event, registeredPath is null (waiting for load or fallback timeout)
    assert.equal(registeredPath, null, 'Should not register immediately when readyState is loading');

    // Dispatch load event
    globalThis.window.dispatchEvent(new Event('load'));

    // Now registeredPath must be set
    assert.equal(registeredPath, './sw.js');
  } finally {
    for (const t of timerIds) {
      if (t.type === 'interval') clearInterval(t.timer);
      else clearTimeout(t.timer);
    }
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
    if (prevNavDescriptor) {
      Object.defineProperty(globalThis, 'navigator', prevNavDescriptor);
    }
    globalThis.fetch = originalFetch;
    db.init = originalDbInit;
    db.getPlaybackState = originalGetPlaybackState;
    db.getAllTracks = originalGetAllTracks;
    db.getStations = originalGetStations;
    layers.destroy();
    teardownMockDom();
  }
});

test('Shell Overflow - onRescan purges missing tracks and updates library state', async () => {
  setupMockDom();
  const timerIds = [];
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  globalThis.setInterval = (fn, ms) => {
    const t = originalSetInterval(fn, ms);
    timerIds.push({ timer: t, type: 'interval' });
    return t;
  };
  globalThis.setTimeout = (fn, ms) => {
    const t = originalSetTimeout(fn, ms);
    timerIds.push({ timer: t, type: 'timeout' });
    return t;
  };

  const originalFetch = globalThis.fetch;
  const originalDbInit = db.init;
  const originalGetPlaybackState = db.getPlaybackState;
  const originalGetAllTracks = db.getAllTracks;
  const originalPurgeMissingTracks = db.purgeMissingTracks;
  const originalGetStations = db.getStations;

  let purgeCalled = false;
  let tracks = [
    { id: 't1', title: 'Active Song', isMissing: 0 },
    { id: 't2', title: 'Missing Song', isMissing: 1 }
  ];

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ version: 'v2026.09.040' })
  });

  globalThis.window.showDirectoryPicker = async () => {};
  const mockHandle = {
    name: 'Music',
    queryPermission: async () => 'granted',
    async *values() {},
    async *entries() {}
  };
  const originalGetAllDirectoryHandles = db.getAllDirectoryHandles;
  db.getAllDirectoryHandles = async () => [{ id: 'root_1', name: 'Music', handle: mockHandle }];

  db.init = async () => {};
  db.getPlaybackState = async () => null;
  db.getAllTracks = async () => tracks;
  db.getStations = async () => [];
  db.purgeMissingTracks = async () => {
    purgeCalled = true;
    const count = tracks.filter((t) => t.isMissing).length;
    tracks = tracks.filter((t) => !t.isMissing);
    return count;
  };

  document.body.innerHTML = `
    <div id="stage-root"></div>
    <div id="layer-root"></div>
    <div id="toast-root"></div>
    <div id="aria-live-region"></div>
  `;

  try {
    await initApp();

    // Open overflow menu
    layers.open('overflow');
    const overflowEl = document.querySelector('.overflow-sheet-layer');
    assert.ok(overflowEl);

    const rescanBtn = overflowEl.querySelector('[data-action="rescan"]');
    assert.ok(rescanBtn);

    // Trigger rescan
    await rescanBtn.dispatchEvent(new Event('click'));
    // Wait for async onRescan completion
    await new Promise((r) => setTimeout(r, 50));

    assert.equal(purgeCalled, true, 'db.purgeMissingTracks must be called during rescan');
    assert.equal(tracks.length, 1);
    assert.equal(tracks[0].id, 't1');
  } finally {
    for (const t of timerIds) {
      if (t.type === 'interval') clearInterval(t.timer);
      else clearTimeout(t.timer);
    }
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
    globalThis.fetch = originalFetch;
    db.init = originalDbInit;
    db.getPlaybackState = originalGetPlaybackState;
    db.getAllTracks = originalGetAllTracks;
    db.getStations = originalGetStations;
    db.purgeMissingTracks = originalPurgeMissingTracks;
    db.getAllDirectoryHandles = originalGetAllDirectoryHandles;
    delete globalThis.window.showDirectoryPicker;
    layers.destroy();
    teardownMockDom();
  }
});

test('Shell Bootstrap - initApp runs startup library hygiene purging missing tracks and normalizing yt-dlp albums', async () => {
  setupMockDom();

  const timerIds = [];
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  globalThis.setInterval = (fn, ms) => {
    const t = originalSetInterval(fn, ms);
    timerIds.push({ timer: t, type: 'interval' });
    return t;
  };
  globalThis.setTimeout = (fn, ms) => {
    const t = originalSetTimeout(fn, ms);
    timerIds.push({ timer: t, type: 'timeout' });
    return t;
  };

  const originalFetch = globalThis.fetch;
  const originalDbInit = db.init;
  const originalGetPlaybackState = db.getPlaybackState;
  const originalGetAllTracks = db.getAllTracks;
  const originalPurgeMissingTracks = db.purgeMissingTracks;
  const originalPutTracksBatch = db.putTracksBatch;
  const originalGetStations = db.getStations;

  let purgeCalled = false;
  let updatedBatch = null;

  const initialTracks = [
    {
      id: 'trk_legacy',
      title: 'Speak to Me',
      artist: 'Pink Floyd',
      album: 'yt-dlp',
      filename: '01 - Speak to Me.mp3',
      relativePath: 'Songs/yt-dlp/01 - Speak to Me.mp3',
      isMissing: 0
    }
  ];

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ version: 'v2026.10.137' })
  });

  db.init = async () => {};
  db.getPlaybackState = async () => null;
  db.getAllTracks = async () => initialTracks;
  db.getStations = async () => [];
  db.purgeMissingTracks = async () => {
    purgeCalled = true;
    return 0;
  };
  db.putTracksBatch = async (batch) => {
    updatedBatch = batch;
  };

  document.body.innerHTML = `
    <div id="stage-root"></div>
    <div id="layer-root"></div>
    <div id="toast-root"></div>
    <div id="aria-live-region"></div>
  `;

  try {
    await initApp();

    assert.equal(purgeCalled, true, 'db.purgeMissingTracks must be called on app startup');
    assert.ok(updatedBatch, 'putTracksBatch must be called to normalize yt-dlp album');
    assert.equal(updatedBatch.length, 1);
    assert.equal(updatedBatch[0].album, 'Songs', 'yt-dlp album must be normalized to parent folder Songs');
  } finally {
    for (const t of timerIds) {
      if (t.type === 'interval') clearInterval(t.timer);
      else clearTimeout(t.timer);
    }
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
    globalThis.fetch = originalFetch;
    db.init = originalDbInit;
    db.getPlaybackState = originalGetPlaybackState;
    db.getAllTracks = originalGetAllTracks;
    db.getStations = originalGetStations;
    db.purgeMissingTracks = originalPurgeMissingTracks;
    db.putTracksBatch = originalPutTracksBatch;
    layers.destroy();
    teardownMockDom();
  }
});

test('Shell Bootstrap - initApp detects physically deleted tracks and purges them on startup', async () => {
  setupMockDom();

  const timerIds = [];
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  globalThis.setInterval = (fn, ms) => {
    const t = originalSetInterval(fn, ms);
    timerIds.push({ timer: t, type: 'interval' });
    return t;
  };
  globalThis.setTimeout = (fn, ms) => {
    const t = originalSetTimeout(fn, ms);
    timerIds.push({ timer: t, type: 'timeout' });
    return t;
  };

  const originalFetch = globalThis.fetch;
  const originalDbInit = db.init;
  const originalGetPlaybackState = db.getPlaybackState;
  const originalGetAllTracks = db.getAllTracks;
  const originalPurgeMissingTracks = db.purgeMissingTracks;
  const originalDeleteTracksBatch = db.deleteTracksBatch;
  const originalPutTracksBatch = db.putTracksBatch;
  const originalGetStations = db.getStations;

  let purgeMissingCalled = false;
  let tracksToUpdateBatch = null;

  const initialTracks = [
    {
      id: 'trk_scraper',
      title: 'Scraped Track',
      artist: 'yt-dlp',
      album: 'yt-dlp',
      albumArtist: 'yt-dlp',
      rootId: 'root_yt-dlp',
      filename: 'song.mp3'
    },
    {
      id: 'trk_alive',
      title: 'Alive Track',
      artist: 'Singer',
      album: 'Songs',
      rootId: 'root_Songs',
      filename: 'alive.mp3'
    }
  ];

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ version: 'v2026.10.137' })
  });

  db.init = async () => {};
  db.getPlaybackState = async () => null;
  db.getAllTracks = async () => initialTracks;
  db.getStations = async () => [];
  db.purgeMissingTracks = async () => {
    purgeMissingCalled = true;
    return 1;
  };
  db.putTracksBatch = async (tracks) => {
    tracksToUpdateBatch = tracks;
  };

  document.body.innerHTML = `
    <div id="stage-root"></div>
    <div id="layer-root"></div>
    <div id="toast-root"></div>
    <div id="aria-live-region"></div>
  `;

  try {
    await initApp();

    assert.equal(purgeMissingCalled, true, 'db.purgeMissingTracks must be called on startup');
    assert.ok(tracksToUpdateBatch, 'putTracksBatch must be called to normalize scraper tracks');
    assert.equal(tracksToUpdateBatch.length, 1);
    assert.equal(tracksToUpdateBatch[0].album, 'Songs', 'Album must be normalized from yt-dlp to Songs');
    assert.equal(tracksToUpdateBatch[0].artist, 'Unknown Artist', 'Artist must be normalized from yt-dlp to Unknown Artist');
    assert.equal(tracksToUpdateBatch[0].albumArtist, 'Unknown Artist', 'albumArtist must be normalized from yt-dlp to Unknown Artist');
    assert.equal(tracksToUpdateBatch[0].rootId, 'root_Songs', 'rootId must be normalized from root_yt-dlp to root_Songs');
  } finally {
    for (const t of timerIds) {
      if (t.type === 'interval') clearInterval(t.timer);
      else clearTimeout(t.timer);
    }
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
    globalThis.fetch = originalFetch;
    db.init = originalDbInit;
    db.getPlaybackState = originalGetPlaybackState;
    db.getAllTracks = originalGetAllTracks;
    db.getStations = originalGetStations;
    db.purgeMissingTracks = originalPurgeMissingTracks;
    db.deleteTracksBatch = originalDeleteTracksBatch;
    db.putTracksBatch = originalPutTracksBatch;
    layers.destroy();
    teardownMockDom();
  }
});



