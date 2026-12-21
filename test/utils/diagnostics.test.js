/**
 * LocalJam - Diagnostics State Collector & Report Generator Test Suite
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  captureDiagnostics,
  formatDiagnosticsMarkdown,
  formatDiagnosticsJson,
  formatBytes,
  detectDisplayMode,
  probeRadioStream,
  recordDiagnosticError,
  getDiagnosticErrors,
  clearDiagnosticErrors
} from '../../src/utils/diagnostics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../');

describe('PWA Diagnostics & State Collector Suite', () => {
  beforeEach(() => {
    clearDiagnosticErrors();
  });

  it('formatBytes formats binary magnitudes accurately', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(-10), '0 B');
    assert.equal(formatBytes(500), '500 B');
    assert.equal(formatBytes(1024), '1.0 KB');
    assert.equal(formatBytes(1048576), '1.0 MB');
    assert.equal(formatBytes(1073741824), '1.0 GB');
    assert.equal(formatBytes(5368709120), '5.0 GB');
  });

  it('recordDiagnosticError stores errors in ring buffer up to max limit', () => {
    assert.equal(getDiagnosticErrors().length, 0);

    recordDiagnosticError(new Error('Sample error 1'), 'Unit test context');
    const errors = getDiagnosticErrors();
    assert.equal(errors.length, 1);
    assert.equal(errors[0].message, 'Sample error 1');
    assert.equal(errors[0].context, 'Unit test context');
    assert.ok(errors[0].timestamp);

    // Overflow ring buffer past 25 entries
    for (let i = 2; i <= 30; i++) {
      recordDiagnosticError(`Error ${i}`);
    }
    const overflowed = getDiagnosticErrors();
    assert.equal(overflowed.length, 25, 'ring buffer must cap at 25 entries');
    assert.equal(overflowed[overflowed.length - 1].message, 'Error 30');

    clearDiagnosticErrors();
    assert.equal(getDiagnosticErrors().length, 0);
  });

  it('detectDisplayMode defaults safely in headless environments', () => {
    const mode = detectDisplayMode();
    assert.ok(['standalone', 'browser', 'minimal-ui', 'fullscreen', 'unknown'].includes(mode));
  });

  it('captureDiagnostics captures structured metrics with mocked services', async () => {
    const mockDb = {
      getAllTracks: async () => [
        { id: 't1', isMissing: 0 },
        { id: 't2', isMissing: 1 },
        { id: 't3', isMissing: 0 }
      ],
      getAllDirectoryHandles: async () => [{ name: 'Music' }],
      getAllPlaylists: async () => [{ id: 'p1' }],
      getFavorites: async () => ['t1'],
      getRecentHistory: async () => [{ id: 't1' }],
      getStations: async () => [{ id: 's1' }]
    };

    const mockAudioEngine = {
      isRadio: false,
      isPlaying: true,
      isPaused: false,
      volume: 0.85,
      muted: false,
      audioCtx: { state: 'running', sampleRate: 44100 },
      currentTrack: {
        id: 'trk_42',
        title: 'Bohemian Rhapsody',
        artist: 'Queen',
        album: 'A Night at the Opera',
        duration: 354,
        format: 'audio/mp3'
      },
      currentStation: null
    };

    const mockQueueManager = {
      tracks: [{}, {}, {}],
      currentIndex: 1,
      shuffle: true,
      repeat: 'all'
    };

    const mockEqualizer = {
      currentPreset: 'Rock',
      gains: [3, 2, 0, -1, 0, 1, 2, 3, 2, 1]
    };

    const mockVisualizer = {
      isRunning: true,
      mode: 'nebula'
    };

    recordDiagnosticError(new Error('Test warning'), 'Playback test');

    const diag = await captureDiagnostics({
      db: mockDb,
      audioEngine: mockAudioEngine,
      queueManager: mockQueueManager,
      equalizer: mockEqualizer,
      visualizer: mockVisualizer
    });

    assert.ok(diag.timestamp);
    assert.ok(diag.app.version);
    assert.equal(diag.storage.storeCounts.tracks, 3);
    assert.equal(diag.storage.storeCounts.missingTracks, 1);
    assert.equal(diag.storage.storeCounts.roots, 1);
    assert.equal(diag.storage.storeCounts.playlists, 1);
    assert.equal(diag.storage.storeCounts.favorites, 1);

    assert.equal(diag.audio.source, 'Local');
    assert.equal(diag.audio.playbackState, 'Playing');
    assert.equal(diag.audio.volume, '85%');
    assert.equal(diag.audio.muted, false);
    assert.equal(diag.audio.currentTrack.title, 'Bohemian Rhapsody');
    assert.equal(diag.audio.currentTrack.artist, 'Queen');
    assert.equal(diag.audio.equalizer.preset, 'Rock');
    assert.equal(diag.audio.equalizer.isCustom, true);
    assert.equal(diag.audio.visualizer.running, true);
    assert.equal(diag.audio.visualizer.mode, 'nebula');

    assert.equal(diag.recentErrors.length, 1);
    assert.equal(diag.recentErrors[0].message, 'Test warning');
  });

  it('formatDiagnosticsMarkdown formats readable report with notes and summary table', async () => {
    const mockAudioEngine = {
      isRadio: true,
      isPlaying: true,
      volume: 1,
      muted: false,
      audioCtx: { state: 'running' },
      streamState: 'playing',
      currentStation: {
        id: 'kohl',
        name: 'KOHL 89.3 FM',
        genre: 'College / Pop',
        bitrate: '128 kbps',
        streamUrl: 'https://ice10.securenetsystems.net/KOHL'
      }
    };

    const diag = await captureDiagnostics({
      audioEngine: mockAudioEngine,
      db: null
    });

    const md = formatDiagnosticsMarkdown(diag, 'Streams pause unexpectedly on mobile');
    assert.ok(md.includes('LocalJam Diagnostic Report'));
    assert.ok(md.includes('User Feedback & Observations'));
    assert.ok(md.includes('Streams pause unexpectedly on mobile'));
    assert.ok(md.includes('Radio: KOHL 89.3 FM [playing]'));
    assert.ok(md.includes('Raw Diagnostic Payload (JSON)'));
    assert.ok(md.includes('```json'));
  });

  it('formatDiagnosticsJson produces valid parseable JSON', async () => {
    const diag = await captureDiagnostics({ db: null, audioEngine: null });
    const jsonStr = formatDiagnosticsJson(diag);
    assert.equal(typeof jsonStr, 'string');
    const parsed = JSON.parse(jsonStr);
    assert.ok(parsed.timestamp);
    assert.ok(parsed.app);
    assert.ok(parsed.storage);
    assert.ok(parsed.audio);
  });

  it('formatDiagnosticsMarkdown labels App Version as (Local Bundle) and Remote Version as (Deployed Origin)', async () => {
    const diag = await captureDiagnostics({ db: null, audioEngine: null });
    diag.app.version = 'v2026.09.111';
    diag.app.remoteVersion = 'v2026.09.115';

    const md = formatDiagnosticsMarkdown(diag);
    assert.ok(md.includes('App Version (Local Bundle)'), 'header or metrics must label App Version (Local Bundle)');
    assert.ok(md.includes('Remote Version (Deployed Origin)'), 'header or metrics must label Remote Version (Deployed Origin)');
    assert.ok(md.includes('v2026.09.111'));
    assert.ok(md.includes('v2026.09.115'));

    // Check with null remoteVersion / synced
    diag.app.remoteVersion = null;
    const mdSynced = formatDiagnosticsMarkdown(diag);
    assert.ok(mdSynced.includes('App Version (Local Bundle)'));
    assert.ok(mdSynced.includes('Remote Version (Deployed Origin)'));
    assert.ok(mdSynced.includes('synced'));
  });

  it('captureDiagnostics populates storeCounts.roots from getAllDirectoryHandles, getRoots, or getDirectoryHandles', async () => {
    const diagWithGetAll = await captureDiagnostics({
      db: { getAllDirectoryHandles: async () => [{ name: 'A' }, { name: 'B' }] }
    });
    assert.equal(diagWithGetAll.storage.storeCounts.roots, 2);

    const diagWithGetRoots = await captureDiagnostics({
      db: { getRoots: async () => [{ name: 'A' }] }
    });
    assert.equal(diagWithGetRoots.storage.storeCounts.roots, 1);

    const diagWithGetHandles = await captureDiagnostics({
      db: { getDirectoryHandles: async () => [{ name: 'A' }, { name: 'B' }, { name: 'C' }] }
    });
    assert.equal(diagWithGetHandles.storage.storeCounts.roots, 3);
  });

  it('captureDiagnostics and formatDiagnosticsMarkdown report Update Alerts state', async () => {
    const prevNotif = globalThis.Notification;
    try {
      globalThis.Notification = { permission: 'granted' };
      const diag = await captureDiagnostics({ db: null, audioEngine: null });
      assert.equal(diag.notifications.supported, true);
      assert.equal(diag.notifications.permission, 'granted');

      const md = formatDiagnosticsMarkdown(diag);
      assert.ok(md.includes('Update Alerts'), 'Markdown summary table must include Update Alerts');
      assert.ok(md.includes('[GRANTED]'));
    } finally {
      globalThis.Notification = prevNotif;
    }
  });

  it('re-exports diagnostic ring buffer from zero-dependency diagnostic-log.js leaf module', async () => {
    const logModule = await import('../../src/utils/diagnostic-log.js');

    assert.strictEqual(logModule.recordDiagnosticError, recordDiagnosticError);
    assert.strictEqual(logModule.getDiagnosticErrors, getDiagnosticErrors);
    assert.strictEqual(logModule.clearDiagnosticErrors, clearDiagnosticErrors);

    logModule.recordDiagnosticError(new Error('Leaf module error'), 'Leaf context');
    const viaDiagnostics = getDiagnosticErrors();
    assert.equal(viaDiagnostics.length, 1);
    assert.equal(viaDiagnostics[0].message, 'Leaf module error');
    assert.equal(viaDiagnostics[0].context, 'Leaf context');

    clearDiagnosticErrors();
    assert.equal(logModule.getDiagnosticErrors().length, 0);

    logModule.recordDiagnosticError('Second leaf error');
    assert.equal(getDiagnosticErrors().length, 1);
    logModule.clearDiagnosticErrors();
    assert.equal(getDiagnosticErrors().length, 0);

    const leafPath = path.join(ROOT_DIR, 'src', 'utils', 'diagnostic-log.js');
    const source = fs.readFileSync(leafPath, 'utf8');
    assert.doesNotMatch(source, /^\s*import\b/m, 'diagnostic-log.js must contain zero import declarations');
    assert.doesNotMatch(source, /\bimport\s*\(/, 'diagnostic-log.js must contain zero dynamic imports');
  });

  it('captureDiagnostics resolves radio and local playbackState without relying on isPaused', async () => {
    const station = { id: 'somafm', name: 'SomaFM Groove Salad' };
    const track = { id: 't1', title: 'Track 1' };

    const cases = [
      {
        name: 'radio connecting with isPlaying false and undefined isPaused',
        engine: { isRadio: true, isPlaying: false, streamState: 'connecting', _isStopped: false, currentStation: station },
        expected: 'Connecting'
      },
      {
        name: 'radio reconnecting',
        engine: { isRadio: true, isPlaying: false, streamState: 'reconnecting', _isStopped: false, currentStation: station },
        expected: 'Reconnecting'
      },
      {
        name: 'radio buffering',
        engine: { isRadio: true, isPlaying: true, streamState: 'buffering', _isStopped: false, currentStation: station },
        expected: 'Buffering'
      },
      {
        name: 'radio error',
        engine: { isRadio: true, isPlaying: false, streamState: 'error', _isStopped: false, currentStation: station },
        expected: 'Error'
      },
      {
        name: 'radio playing',
        engine: { isRadio: true, isPlaying: true, streamState: 'playing', _isStopped: false, currentStation: station },
        expected: 'Playing'
      },
      {
        name: 'radio paused (idle, not stopped, station present)',
        engine: { isRadio: true, isPlaying: false, streamState: 'idle', _isStopped: false, currentStation: station },
        expected: 'Paused'
      },
      {
        name: 'radio stopped via _isStopped',
        engine: { isRadio: true, isPlaying: false, streamState: 'idle', _isStopped: true, currentStation: station },
        expected: 'Stopped'
      },
      {
        name: 'radio stopped via missing currentStation',
        engine: { isRadio: true, isPlaying: false, streamState: 'idle', _isStopped: false, currentStation: null },
        expected: 'Stopped'
      },
      {
        name: 'local playing',
        engine: { isRadio: false, isPlaying: true, _isStopped: false, currentTrack: track },
        expected: 'Playing'
      },
      {
        name: 'local paused',
        engine: { isRadio: false, isPlaying: false, _isStopped: false, currentTrack: track },
        expected: 'Paused'
      },
      {
        name: 'local stopped via _isStopped',
        engine: { isRadio: false, isPlaying: false, _isStopped: true, currentTrack: track },
        expected: 'Stopped'
      },
      {
        name: 'local stopped via missing currentTrack',
        engine: { isRadio: false, isPlaying: false, _isStopped: false, currentTrack: null },
        expected: 'Stopped'
      }
    ];

    for (const testCase of cases) {
      const diag = await captureDiagnostics({ db: null, audioEngine: testCase.engine });
      assert.equal(diag.audio.playbackState, testCase.expected, `Failed case: ${testCase.name}`);
    }
  });

  it('captureDiagnostics captures sanitized activeAudio pipeline telemetry without exposing src or currentSrc', async () => {
    const diagAbsent = await captureDiagnostics({
      db: null,
      audioEngine: { isRadio: false, isPlaying: false, activePlayer: 'A', isUsingRadioFallback: false }
    });
    assert.equal(diagAbsent.audio.isUsingRadioFallback, false);
    assert.equal(diagAbsent.audio.activePlayer, 'A');
    assert.equal(diagAbsent.audio.activeAudio, null);

    const diagNullAudio = await captureDiagnostics({
      db: null,
      audioEngine: {
        isRadio: true,
        isPlaying: false,
        isUsingRadioFallback: true,
        activePlayer: 'B',
        getActiveAudio: () => null
      }
    });
    assert.equal(diagNullAudio.audio.isUsingRadioFallback, true);
    assert.equal(diagNullAudio.audio.activePlayer, 'B');
    assert.equal(diagNullAudio.audio.activeAudio, null);

    const longMessage = 'E'.repeat(250);
    const mockEl = {
      readyState: 2,
      networkState: 3,
      paused: true,
      crossOrigin: 'anonymous',
      src: 'https://private.example.com/secret-token-url.mp3?auth=xyz',
      currentSrc: 'blob:http://localhost:3000/private-blob-id',
      error: { code: 4, message: longMessage }
    };

    const diagWithAudio = await captureDiagnostics({
      db: null,
      audioEngine: {
        isRadio: true,
        isPlaying: false,
        streamState: 'error',
        isUsingRadioFallback: true,
        activePlayer: 'A',
        getActiveAudio: () => mockEl
      }
    });

    assert.equal(diagWithAudio.audio.isUsingRadioFallback, true);
    assert.equal(diagWithAudio.audio.activePlayer, 'A');
    assert.deepEqual(diagWithAudio.audio.activeAudio, {
      readyState: 2,
      networkState: 3,
      paused: true,
      crossOrigin: 'anonymous',
      preload: null,
      currentTime: null,
      bufferedRanges: 0,
      bufferedEndSec: null,
      errorCode: 4,
      errorMessage: 'E'.repeat(200)
    });
    assert.equal('src' in diagWithAudio.audio.activeAudio, false);
    assert.equal('currentSrc' in diagWithAudio.audio.activeAudio, false);
    const serialized = formatDiagnosticsJson(diagWithAudio);
    assert.equal(serialized.includes('secret-token-url'), false);
    assert.equal(serialized.includes('private-blob-id'), false);
  });

  it('formatDiagnosticsMarkdown includes Audio Pipeline row in Summary Metrics before Raw Diagnostic Payload', async () => {
    const diagWithError = await captureDiagnostics({
      db: null,
      audioEngine: {
        isRadio: true,
        isPlaying: false,
        streamState: 'error',
        isUsingRadioFallback: true,
        activePlayer: 'B',
        getActiveAudio: () => ({
          readyState: 1,
          networkState: 3,
          paused: true,
          crossOrigin: null,
          error: { code: 4, message: 'MEDIA_ERR_SRC_NOT_SUPPORTED' }
        })
      }
    });

    const mdWithError = formatDiagnosticsMarkdown(diagWithError);
    const summarySection = mdWithError.split('### Raw Diagnostic Payload')[0];
    assert.ok(summarySection.includes('### Summary Metrics'));
    assert.ok(summarySection.includes('| **Audio Pipeline** |'), 'Summary Metrics must contain Audio Pipeline row');
    assert.ok(summarySection.includes('Deck: radioAudio'), 'Audio Pipeline row must report Deck: radioAudio during fallback');
    assert.ok(summarySection.includes('Last A/B Deck: B'), 'Audio Pipeline row must report Last A/B Deck during fallback');
    assert.ok(summarySection.includes('Yes'), 'Audio Pipeline row must display fallback status');
    assert.ok(summarySection.includes('readyState=1'));
    assert.ok(summarySection.includes('networkState=3'));
    assert.ok(summarySection.includes('paused=true'));
    assert.ok(summarySection.includes('crossOrigin=null'));
    assert.ok(summarySection.includes('errorCode=4'));

    const diagNoError = await captureDiagnostics({
      db: null,
      audioEngine: {
        isRadio: false,
        isPlaying: true,
        isUsingRadioFallback: false,
        activePlayer: 'A',
        getActiveAudio: () => ({
          readyState: 4,
          networkState: 1,
          paused: false,
          crossOrigin: 'anonymous',
          error: null
        })
      }
    });

    const mdNoError = formatDiagnosticsMarkdown(diagNoError);
    const summaryNoError = mdNoError.split('### Raw Diagnostic Payload')[0];
    assert.ok(summaryNoError.includes('| **Audio Pipeline** |'));
    assert.ok(summaryNoError.includes('Deck: A'));
    assert.ok(summaryNoError.includes('Radio Fallback: No'));
    assert.ok(summaryNoError.includes('readyState=4'));
    assert.ok(summaryNoError.includes('networkState=1'));
    assert.ok(summaryNoError.includes('paused=false'));
    assert.ok(summaryNoError.includes('crossOrigin=anonymous'));
    assert.equal(summaryNoError.includes('errorCode='), false, 'errorCode should be omitted when null');
  });

  it('captureDiagnostics sets audio.activeDeck to radioAudio during fallback and Markdown never prints Player: A for radioAudio', async () => {
    const diagFallback = await captureDiagnostics({
      db: null,
      audioEngine: {
        isRadio: true,
        isPlaying: true,
        isUsingRadioFallback: true,
        activePlayer: 'A',
        getActiveAudio: () => ({
          readyState: 4,
          networkState: 2,
          paused: false,
          crossOrigin: null,
          preload: 'none',
          currentTime: 12.345,
          buffered: {
            length: 2,
            end: (idx) => (idx === 1 ? 45.6789 : 10)
          }
        })
      }
    });

    assert.equal(diagFallback.audio.activeDeck, 'radioAudio');
    assert.equal(diagFallback.audio.activePlayer, 'A');
    assert.deepEqual(diagFallback.audio.activeAudio, {
      readyState: 4,
      networkState: 2,
      paused: false,
      crossOrigin: null,
      preload: 'none',
      currentTime: 12.35,
      bufferedRanges: 2,
      bufferedEndSec: 45.68,
      errorCode: null,
      errorMessage: null
    });

    const mdFallback = formatDiagnosticsMarkdown(diagFallback);
    const pipelineRow = mdFallback
      .split('\n')
      .find((line) => line.includes('| **Audio Pipeline** |'));
    assert.ok(pipelineRow, 'Audio Pipeline row must exist');
    assert.ok(pipelineRow.includes('Deck: radioAudio'));
    assert.ok(pipelineRow.includes('Last A/B Deck: A'));
    assert.equal(pipelineRow.includes('Player: A'), false, 'Markdown must never print Player: A for radioAudio');

    const diagDirect = await captureDiagnostics({
      db: null,
      audioEngine: {
        isRadio: true,
        isPlaying: true,
        isUsingRadioFallback: false,
        activePlayer: 'B'
      }
    });
    assert.equal(diagDirect.audio.activeDeck, 'B');
    assert.equal(diagDirect.audio.activePlayer, 'B');

    const diagEmpty = await captureDiagnostics({ db: null, audioEngine: null });
    assert.equal(diagEmpty.audio.activeDeck, null);
  });

  it('captureDiagnostics captures app.visibilityState and app.documentHidden safely in Node and when document is defined', async () => {
    const prevDocument = globalThis.document;
    try {
      delete globalThis.document;
      const diagNode = await captureDiagnostics({ db: null, audioEngine: null });
      assert.equal(diagNode.app.visibilityState, 'unknown');
      assert.equal(diagNode.app.documentHidden, false);

      globalThis.document = { visibilityState: 'hidden', hidden: true };
      const diagHidden = await captureDiagnostics({ db: null, audioEngine: null });
      assert.equal(diagHidden.app.visibilityState, 'hidden');
      assert.equal(diagHidden.app.documentHidden, true);

      globalThis.document = { visibilityState: 'visible', hidden: false };
      const diagVisible = await captureDiagnostics({ db: null, audioEngine: null });
      assert.equal(diagVisible.app.visibilityState, 'visible');
      assert.equal(diagVisible.app.documentHidden, false);
    } finally {
      if (prevDocument === undefined) {
        delete globalThis.document;
      } else {
        globalThis.document = prevDocument;
      }
    }
  });

  it('captureDiagnostics and formatDiagnosticsMarkdown include audio.connectTraces and audio.lastConnectError before Raw Diagnostic Payload', async () => {
    const mockTraces = [
      {
        stage: 'primary_cors',
        deck: 'A',
        crossOrigin: 'anonymous',
        preload: 'none',
        loadstartMs: 5,
        progressCount: 0,
        firstProgressMs: null,
        lastProgressMs: null,
        suspendMs: null,
        stalledMs: null,
        waitingMs: 120,
        loadedmetadataMs: null,
        loadeddataMs: null,
        canplayMs: null,
        playingMs: null,
        errorMs: 8005,
        elapsedMs: 8005,
        outcome: 'timeout',
        errorCode: null,
        errorMessage: 'Stream connect timeout after 8000ms for https://radio.example.com/live?secret=token123',
        bufferedRanges: 0,
        bufferedEndSec: null,
        src: 'https://radio.example.com/live?secret=token123'
      },
      {
        stage: 'fallback_nocors',
        deck: 'radioAudio',
        crossOrigin: null,
        preload: 'none',
        loadstartMs: 4,
        progressCount: 3,
        firstProgressMs: 90,
        lastProgressMs: 240,
        suspendMs: null,
        stalledMs: null,
        waitingMs: 10,
        loadedmetadataMs: 110,
        loadeddataMs: 150,
        canplayMs: 190,
        playingMs: 210,
        errorMs: null,
        elapsedMs: 215,
        outcome: 'playing',
        errorCode: null,
        errorMessage: null,
        bufferedRanges: 1,
        bufferedEndSec: 2.5
      }
    ];
    const mockLastConnectError = {
      kind: 'timeout',
      name: 'TimeoutError',
      message: 'Connect timed out on https://radio.example.com/live?auth=secret999',
      timestamp: '2026-12-21T09:00:00.000Z'
    };

    const diag = await captureDiagnostics({
      db: null,
      audioEngine: {
        isRadio: true,
        isPlaying: true,
        isUsingRadioFallback: true,
        activePlayer: 'A',
        connectTraces: mockTraces,
        lastConnectError: mockLastConnectError
      }
    });

    assert.equal(Array.isArray(diag.audio.connectTraces), true);
    assert.equal(diag.audio.connectTraces.length, 2);
    assert.equal(diag.audio.connectTraces[0].stage, 'primary_cors');
    assert.equal(diag.audio.connectTraces[1].outcome, 'playing');
    assert.equal('src' in diag.audio.connectTraces[0], false);
    assert.deepEqual(diag.audio.lastConnectError, {
      kind: 'timeout',
      name: 'TimeoutError',
      message: 'Connect timed out on https://radio.example.com/live',
      timestamp: '2026-12-21T09:00:00.000Z'
    });

    const jsonStr = formatDiagnosticsJson(diag);
    assert.equal(jsonStr.includes('secret=token123'), false);
    assert.equal(jsonStr.includes('auth=secret999'), false);

    const md = formatDiagnosticsMarkdown(diag);
    const tracesIndex = md.indexOf('### Recent Radio Connect Traces');
    const rawIndex = md.indexOf('### Raw Diagnostic Payload (JSON)');
    assert.ok(tracesIndex !== -1, 'Markdown must include ### Recent Radio Connect Traces');
    assert.ok(rawIndex !== -1, 'Markdown must include ### Raw Diagnostic Payload (JSON)');
    assert.ok(tracesIndex < rawIndex, 'Connect traces section must precede Raw Diagnostic Payload');

    const tracesSection = md.slice(tracesIndex, rawIndex);
    assert.ok(tracesSection.includes('primary_cors'));
    assert.ok(tracesSection.includes('fallback_nocors'));
    assert.ok(tracesSection.includes('TimeoutError'));
    assert.equal(tracesSection.includes('secret=token123'), false);
    assert.equal(tracesSection.includes('auth=secret999'), false);
  });

  it('probeRadioStream probes cors, noCors, and rangeCors, cancels reader immediately, and strips sensitive data', async () => {
    const calls = [];
    const cancelCalls = [];
    let readCalls = 0;

    const makeBody = (bytes, label) => ({
      getReader() {
        return {
          async read() {
            readCalls += 1;
            return { value: new Uint8Array(bytes), done: false };
          },
          async cancel() {
            cancelCalls.push(label);
          }
        };
      }
    });

    const fakeFetch = async (url, init = {}) => {
      calls.push({ url, init });
      if (init.mode === 'no-cors') {
        return {
          status: 0,
          type: 'opaque',
          headers: { get: () => null },
          body: null
        };
      }
      if (init.headers?.Range === 'bytes=0-') {
        return {
          status: 206,
          type: 'cors',
          headers: {
            get: (k) => ({ 'content-type': 'audio/aac', 'cache-control': 'no-cache' }[k.toLowerCase()] ?? null)
          },
          body: makeBody([0x49, 0x44, 0x33, 0x04, 0x00, 0x01], 'rangeCors')
        };
      }
      return {
        status: 200,
        type: 'cors',
        headers: {
          get: (k) => ({ 'content-type': 'audio/mpeg', 'cache-control': 'no-store' }[k.toLowerCase()] ?? null)
        },
        body: makeBody([0xff, 0xfb, 0x90, 0x64], 'cors')
      };
    };

    const result = await probeRadioStream(
      'https://stream.example.com/live.mp3?token=supersecret&user=alice',
      { fetchImpl: fakeFetch, timeoutMs: 2000 }
    );

    assert.ok(result.probedAt);
    assert.equal(calls.length, 3);
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.mode, 'cors');
    assert.equal(calls[0].init.headers, undefined);
    assert.equal(calls[1].init.method, 'GET');
    assert.equal(calls[1].init.mode, 'no-cors');
    assert.equal(calls[2].init.method, 'GET');
    assert.equal(calls[2].init.mode, 'cors');
    assert.equal(calls[2].init.headers.Range, 'bytes=0-');

    assert.equal(result.cors.status, 200);
    assert.equal(result.cors.type, 'cors');
    assert.equal(result.cors.contentType, 'audio/mpeg');
    assert.equal(result.cors.cacheControl, 'no-store');
    assert.equal(typeof result.cors.ttfbMs, 'number');
    assert.equal(result.cors.firstChunkBytes, 4);
    assert.equal(typeof result.cors.firstChunkMs, 'number');
    assert.equal(result.cors.errorName, null);
    assert.equal(result.cors.errorMessage, null);

    assert.equal(result.noCors.status, 0);
    assert.equal(result.noCors.type, 'opaque');
    assert.equal(result.noCors.contentType, null);
    assert.equal(result.noCors.cacheControl, null);
    assert.equal(result.noCors.firstChunkBytes, null);
    assert.equal(result.noCors.firstChunkMs, null);
    assert.equal(result.noCors.errorName, null);

    assert.equal(result.rangeCors.status, 206);
    assert.equal(result.rangeCors.type, 'cors');
    assert.equal(result.rangeCors.contentType, 'audio/aac');
    assert.equal(result.rangeCors.cacheControl, 'no-cache');
    assert.equal(result.rangeCors.firstChunkBytes, 6);
    assert.equal(result.rangeCors.errorName, null);

    assert.equal(readCalls, 2);
    assert.deepEqual(cancelCalls, ['cors', 'rangeCors']);

    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes('supersecret'), false);
    assert.equal(serialized.includes('alice'), false);
    assert.equal(serialized.includes('Authorization'), false);
    assert.equal(serialized.includes('ID3'), false);
  });

  it('probeRadioStream handles timeout abort cleanly and omits rangeCors when includeRangeProbe is false', async () => {
    const modes = [];
    const hangingFetch = (_url, init = {}) => {
      modes.push(init.mode);
      return new Promise((_resolve, reject) => {
        if (init.signal) {
          init.signal.addEventListener('abort', () => {
            const err = new Error('The operation was aborted: https://stream.example.com/live?secret=abc');
            err.name = 'AbortError';
            reject(err);
          }, { once: true });
        }
      });
    };

    const result = await probeRadioStream(
      'https://stream.example.com/live?secret=abc',
      { fetchImpl: hangingFetch, timeoutMs: 20, includeRangeProbe: false }
    );

    assert.deepEqual(modes, ['cors', 'no-cors']);
    assert.equal(result.rangeCors, null);
    assert.equal(result.cors.errorName, 'AbortError');
    assert.equal(result.noCors.errorName, 'AbortError');
    assert.equal(result.cors.status, null);
    assert.equal(JSON.stringify(result).includes('secret=abc'), false);
  });

  it('formatDiagnosticsMarkdown renders data.radioProbe cleanly in Markdown and JSON', async () => {
    const radioProbe = {
      probedAt: '2026-12-21T09:05:00.000Z',
      cors: {
        status: 200,
        type: 'cors',
        contentType: 'audio/mpeg',
        cacheControl: 'no-cache',
        ttfbMs: 42,
        firstChunkBytes: 512,
        firstChunkMs: 55,
        errorName: null,
        errorMessage: null
      },
      noCors: {
        status: 0,
        type: 'opaque',
        contentType: null,
        cacheControl: null,
        ttfbMs: 38,
        firstChunkBytes: null,
        firstChunkMs: null,
        errorName: null,
        errorMessage: null
      },
      rangeCors: null
    };

    const diag = await captureDiagnostics({
      db: null,
      audioEngine: null,
      radioProbe
    });

    assert.deepEqual(diag.radioProbe, radioProbe);
    const md = formatDiagnosticsMarkdown(diag);
    const probeIdx = md.indexOf('### Radio Stream Probe');
    const rawIdx = md.indexOf('### Raw Diagnostic Payload (JSON)');
    assert.ok(probeIdx !== -1, 'Markdown must include ### Radio Stream Probe when radioProbe is present');
    assert.ok(probeIdx < rawIdx, 'Radio Stream Probe section must precede Raw Diagnostic Payload');

    const probeSection = md.slice(probeIdx, rawIdx);
    assert.ok(probeSection.includes('200'));
    assert.ok(probeSection.includes('audio/mpeg'));
    assert.ok(probeSection.includes('opaque'));
    assert.ok(probeSection.includes('512'));
    assert.ok(JSON.parse(formatDiagnosticsJson(diag)).radioProbe);
  });
});
