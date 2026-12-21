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
    assert.ok(summarySection.includes('B'), 'Audio Pipeline row must display activePlayer');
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
    assert.ok(summaryNoError.includes('readyState=4'));
    assert.ok(summaryNoError.includes('networkState=1'));
    assert.ok(summaryNoError.includes('paused=false'));
    assert.ok(summaryNoError.includes('crossOrigin=anonymous'));
    assert.equal(summaryNoError.includes('errorCode='), false, 'errorCode should be omitted when null');
  });
});
