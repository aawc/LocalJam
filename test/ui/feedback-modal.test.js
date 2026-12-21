/**
 * LocalJam - Diagnostics & Feedback Modal Component Test Suite
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupMockDom, teardownMockDom } from '../helpers/mock-dom.js';
import { createFeedbackModal } from '../../src/ui/components/feedback-modal.js';

describe('Diagnostics & Feedback Modal Component Suite', () => {
  let container;

  beforeEach(() => {
    setupMockDom();
    container = document.createElement('div');
    container.id = 'modal-test-container';
    document.body.appendChild(container);
  });

  afterEach(() => {
    teardownMockDom();
  });

  it('createFeedbackModal renders modal dialog with role="dialog" and metrics cards', () => {
    const modal = createFeedbackModal();
    container.appendChild(modal.element);

    assert.equal(modal.element.id, 'feedback-modal');
    assert.equal(modal.element.getAttribute('role'), 'dialog');
    assert.equal(modal.element.getAttribute('aria-modal'), 'true');
    assert.equal(modal.element.style.display, 'none');

    assert.ok(modal.element.querySelector('#metric-version'));
    assert.ok(modal.element.querySelector('#metric-display'));
    assert.ok(modal.element.querySelector('#metric-storage-tier'));
    assert.ok(modal.element.querySelector('#metric-tracks'));
    assert.ok(modal.element.querySelector('#metric-sw'));
    assert.ok(modal.element.querySelector('#metric-audio'));
    assert.ok(modal.element.querySelector('#feedback-user-notes'));
    assert.ok(modal.element.querySelector('#btn-copy-diagnostics'));
    assert.ok(modal.element.querySelector('#btn-export-json'));
    assert.ok(modal.element.querySelector('#btn-github-issue'));
  });

  it('openModal displays modal and populates telemetry metrics', async () => {
    const mockDb = {
      getAllTracks: async () => [{ id: '1' }, { id: '2' }],
      getDirectoryHandles: async () => [{ name: 'Music' }],
      getAllPlaylists: async () => [],
      getFavorites: async () => [],
      getRecentHistory: async () => [],
      getStations: async () => []
    };

    const mockAudioEngine = {
      isRadio: true,
      isPlaying: true,
      volume: 1,
      muted: false,
      audioCtx: { state: 'running' },
      streamState: 'playing',
      currentStation: { name: 'KALX 90.7 FM' }
    };

    const modal = createFeedbackModal({
      db: mockDb,
      audioEngine: mockAudioEngine
    });
    container.appendChild(modal.element);

    modal.open();
    assert.equal(modal.element.style.display, 'flex');

    await modal.refreshMetrics();

    const tracksMetric = modal.element.querySelector('#metric-tracks');
    assert.ok(tracksMetric.textContent.includes('2 tracks'));

    const audioMetric = modal.element.querySelector('#metric-audio');
    assert.ok(audioMetric.textContent.includes('Radio • Playing'));
  });

  it('clicking close button hides modal, restores focus, and dispatches layer-close', () => {
    let closed = false;
    let eventDispatched = false;
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    const modal = createFeedbackModal({
      onClose: () => { closed = true; }
    });
    modal.element.addEventListener('layer-close', () => {
      eventDispatched = true;
    });
    container.appendChild(modal.element);

    modal.open({ openerEl: trigger });
    assert.equal(modal.element.style.display, 'flex');

    const closeBtn = modal.element.querySelector('#btn-close-feedback');
    assert.ok(closeBtn);
    closeBtn.click();

    assert.equal(modal.element.style.display, 'none');
    assert.equal(closed, true);
    assert.equal(eventDispatched, true);
  });

  it('Escape key dismisses the feedback modal', () => {
    let closed = false;
    const modal = createFeedbackModal({
      onClose: () => { closed = true; }
    });
    container.appendChild(modal.element);
    modal.open();

    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    modal.element.dispatchEvent(escEvent);

    assert.equal(modal.element.style.display, 'none');
    assert.equal(closed, true);
  });

  it('typing user notes updates GitHub issue URL query parameters', async () => {
    const modal = createFeedbackModal();
    container.appendChild(modal.element);
    modal.open();
    await modal.refreshMetrics();

    const notesArea = modal.element.querySelector('#feedback-user-notes');
    const githubLink = modal.element.querySelector('#btn-github-issue');
    assert.ok(notesArea);
    assert.ok(githubLink);

    notesArea.value = 'Audio skips during background playback';
    notesArea.dispatchEvent(new Event('input'));

    assert.ok(githubLink.href.includes('github.com/aawc/LocalJam/issues/new'));
    assert.ok(githubLink.href.includes('Audio%20skips%20during%20background%20playback'));
  });

  it('copy button copies diagnostics and invokes onToast', async () => {
    let copiedText = null;
    let toastMessage = null;

    globalThis.navigator.clipboard = {
      writeText: async (text) => {
        copiedText = text;
      }
    };

    const modal = createFeedbackModal({
      onToast: (msg) => { toastMessage = msg; }
    });
    container.appendChild(modal.element);
    modal.open();

    const copyBtn = modal.element.querySelector('#btn-copy-diagnostics');
    assert.ok(copyBtn);
    copyBtn.click();

    // Allow promise resolution
    await new Promise((r) => setTimeout(r, 20));

    assert.ok(copiedText);
    assert.ok(copiedText.includes('LocalJam Diagnostic Report'));
    assert.equal(toastMessage, '[DIAGNOSTICS COPIED]');
  });

  it('hides or disables #btn-probe-stream when not on radio, missing streamUrl, or offline', async () => {
    const cases = [
      {
        label: 'not on radio',
        onLine: true,
        audioEngine: { isRadio: false, currentStation: { name: 'KALX', streamUrl: 'https://stream.example.com/live' } }
      },
      {
        label: 'missing currentStation.streamUrl',
        onLine: true,
        audioEngine: { isRadio: true, currentStation: { name: 'KALX' } }
      },
      {
        label: 'offline',
        onLine: false,
        audioEngine: { isRadio: true, currentStation: { name: 'KALX', streamUrl: 'https://stream.example.com/live' } }
      }
    ];

    for (const c of cases) {
      globalThis.navigator.onLine = c.onLine;
      const modal = createFeedbackModal({ audioEngine: c.audioEngine });
      container.appendChild(modal.element);
      modal.open();
      await modal.refreshMetrics();

      const probeBtn = modal.element.querySelector('#btn-probe-stream');
      assert.ok(probeBtn, `Expected #btn-probe-stream to exist (${c.label})`);
      const hiddenOrDisabled = Boolean(probeBtn.hidden || probeBtn.disabled || probeBtn.style.display === 'none');
      assert.equal(hiddenOrDisabled, true, `Expected #btn-probe-stream to be hidden or disabled when ${c.label}`);
      container.removeChild(modal.element);
    }

    globalThis.navigator.onLine = true;
    const onlineRadioModal = createFeedbackModal({
      audioEngine: {
        isRadio: true,
        currentStation: { name: 'KALX', streamUrl: 'https://stream.example.com/live.mp3' }
      }
    });
    container.appendChild(onlineRadioModal.element);
    onlineRadioModal.open();
    await onlineRadioModal.refreshMetrics();

    const enabledBtn = onlineRadioModal.element.querySelector('#btn-probe-stream');
    assert.ok(enabledBtn);
    assert.equal(Boolean(enabledBtn.hidden), false);
    assert.equal(Boolean(enabledBtn.disabled), false);
    assert.notEqual(enabledBtn.style.display, 'none');
  });

  it('clicking #btn-probe-stream runs probeStream, shows [PASS]/[WARN]/[FAIL], and attaches radioProbe to Markdown and JSON', async () => {
    const streamUrl = 'https://stream.example.com/kalx.mp3';
    const probeCalls = [];
    let resolveProbe;
    const probeResult = {
      probedAt: '2026-12-21T09:15:00.000Z',
      cors: {
        status: 200,
        type: 'cors',
        contentType: 'audio/mpeg',
        cacheControl: 'no-store',
        ttfbMs: 35,
        firstChunkBytes: 1024,
        firstChunkMs: 48,
        errorName: null,
        errorMessage: null
      },
      noCors: {
        status: 0,
        type: 'opaque',
        contentType: null,
        cacheControl: null,
        ttfbMs: 30,
        firstChunkBytes: null,
        firstChunkMs: null,
        errorName: null,
        errorMessage: null
      },
      rangeCors: null
    };

    let copiedText = null;
    globalThis.navigator.clipboard = {
      writeText: async (text) => {
        copiedText = text;
      }
    };

    let exportedBlob = null;
    const origCreateObjectURL = globalThis.URL?.createObjectURL;
    const origRevokeObjectURL = globalThis.URL?.revokeObjectURL;
    globalThis.URL.createObjectURL = (blob) => {
      exportedBlob = blob;
      return 'blob:mock-diagnostics';
    };
    globalThis.URL.revokeObjectURL = () => {};

    try {
      const modal = createFeedbackModal({
        audioEngine: {
          isRadio: true,
          isPlaying: true,
          streamState: 'playing',
          currentStation: { name: 'KALX 90.7 FM', streamUrl }
        },
        probeStream: (url) => {
          probeCalls.push(url);
          return new Promise((resolve) => {
            resolveProbe = resolve;
          });
        }
      });
      container.appendChild(modal.element);
      modal.open();
      await modal.refreshMetrics();

      const probeBtn = modal.element.querySelector('#btn-probe-stream');
      const probeStatus = modal.element.querySelector('#feedback-probe-status');
      assert.ok(probeBtn);
      assert.ok(probeStatus);

      probeBtn.click();
      assert.equal(probeBtn.disabled, true);
      assert.ok(probeBtn.textContent.includes('[PROBING...]'));
      assert.deepEqual(probeCalls, [streamUrl]);

      resolveProbe(probeResult);
      await new Promise((r) => setTimeout(r, 20));

      assert.equal(probeBtn.disabled, false);
      assert.ok(probeStatus.textContent.includes('[PASS]'), `Expected [PASS], got: ${probeStatus.textContent}`);

      const copyBtn = modal.element.querySelector('#btn-copy-diagnostics');
      copyBtn.click();
      await new Promise((r) => setTimeout(r, 20));

      assert.ok(copiedText);
      assert.ok(copiedText.includes('### Radio Stream Probe'));
      assert.ok(copiedText.includes('firstChunkBytes=1024'));

      const exportBtn = modal.element.querySelector('#btn-export-json');
      exportBtn.click();
      assert.ok(exportedBlob, 'Expected JSON export Blob to be created');
      const exportedJson = JSON.parse(await exportedBlob.text());
      assert.deepEqual(exportedJson.radioProbe, probeResult);

      // Verify [WARN] when noCors is opaque without CORS bytes
      const warnModal = createFeedbackModal({
        audioEngine: {
          isRadio: true,
          currentStation: { name: 'Opaque FM', streamUrl }
        },
        probeStream: async () => ({
          probedAt: '2026-12-21T09:16:00.000Z',
          cors: {
            status: null,
            type: null,
            contentType: null,
            cacheControl: null,
            ttfbMs: null,
            firstChunkBytes: null,
            firstChunkMs: null,
            errorName: 'TypeError',
            errorMessage: 'Failed to fetch'
          },
          noCors: {
            status: 0,
            type: 'opaque',
            contentType: null,
            cacheControl: null,
            ttfbMs: 44,
            firstChunkBytes: null,
            firstChunkMs: null,
            errorName: null,
            errorMessage: null
          },
          rangeCors: null
        })
      });
      container.appendChild(warnModal.element);
      warnModal.open();
      await warnModal.refreshMetrics();
      warnModal.element.querySelector('#btn-probe-stream').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(warnModal.element.querySelector('#feedback-probe-status').textContent.includes('[WARN]'));

      // Verify [FAIL] when both cors and noCors fail
      const failModal = createFeedbackModal({
        audioEngine: {
          isRadio: true,
          currentStation: { name: 'Down FM', streamUrl }
        },
        probeStream: async () => ({
          probedAt: '2026-12-21T09:17:00.000Z',
          cors: {
            status: null,
            type: null,
            contentType: null,
            cacheControl: null,
            ttfbMs: null,
            firstChunkBytes: null,
            firstChunkMs: null,
            errorName: 'AbortError',
            errorMessage: 'Probe timed out after 5000ms'
          },
          noCors: {
            status: null,
            type: null,
            contentType: null,
            cacheControl: null,
            ttfbMs: null,
            firstChunkBytes: null,
            firstChunkMs: null,
            errorName: 'AbortError',
            errorMessage: 'Probe timed out after 5000ms'
          },
          rangeCors: null
        })
      });
      container.appendChild(failModal.element);
      failModal.open();
      await failModal.refreshMetrics();
      failModal.element.querySelector('#btn-probe-stream').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(failModal.element.querySelector('#feedback-probe-status').textContent.includes('[FAIL]'));
    } finally {
      if (origCreateObjectURL !== undefined) globalThis.URL.createObjectURL = origCreateObjectURL;
      else delete globalThis.URL.createObjectURL;
      if (origRevokeObjectURL !== undefined) globalThis.URL.revokeObjectURL = origRevokeObjectURL;
      else delete globalThis.URL.revokeObjectURL;
    }
  });

  it('probe rejection displays [FAIL] in #feedback-probe-status and re-enables #btn-probe-stream', async () => {
    const modal = createFeedbackModal({
      audioEngine: {
        isRadio: true,
        currentStation: { name: 'KALX 90.7 FM', streamUrl: 'https://stream.example.com/live.mp3' }
      },
      probeStream: async () => {
        throw new Error('Network connection lost');
      }
    });
    container.appendChild(modal.element);
    modal.open();
    await modal.refreshMetrics();

    const probeBtn = modal.element.querySelector('#btn-probe-stream');
    const probeStatus = modal.element.querySelector('#feedback-probe-status');
    assert.ok(probeBtn);
    assert.ok(probeStatus);

    probeBtn.click();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(probeBtn.disabled, false);
    assert.ok(probeStatus.textContent.includes('[FAIL]'), `Expected [FAIL], got: ${probeStatus.textContent}`);
    assert.ok(probeStatus.textContent.includes('Network connection lost'));
  });

  it('ignores an in-flight probe from before reopening the modal when it resolves after reopen', async () => {
    let resolveProbe;
    let copiedText = null;
    globalThis.navigator.clipboard = {
      writeText: async (text) => {
        copiedText = text;
      }
    };

    const modal = createFeedbackModal({
      audioEngine: {
        isRadio: true,
        currentStation: { name: 'KALX 90.7 FM', streamUrl: 'https://stream.example.com/live.mp3' }
      },
      probeStream: () => new Promise((resolve) => {
        resolveProbe = resolve;
      })
    });
    container.appendChild(modal.element);

    modal.open();
    await modal.refreshMetrics();

    const probeBtn = modal.element.querySelector('#btn-probe-stream');
    const probeStatus = modal.element.querySelector('#feedback-probe-status');
    probeBtn.click();
    assert.equal(probeBtn.disabled, true);
    assert.ok(probeBtn.textContent.includes('[PROBING...]'));

    // Close and reopen while probe is still in flight
    modal.close();
    modal.open();
    await modal.refreshMetrics();

    assert.equal(probeBtn.disabled, false);
    assert.equal(probeBtn.textContent.includes('[PROBING...]'), false);
    assert.equal(probeStatus.textContent, '');

    // Resolve stale probe from previous modal session
    resolveProbe({
      probedAt: '2026-12-21T09:18:00.000Z',
      cors: {
        status: 200,
        type: 'cors',
        contentType: 'audio/mpeg',
        cacheControl: 'no-store',
        ttfbMs: 25,
        firstChunkBytes: 512,
        firstChunkMs: 30,
        errorName: null,
        errorMessage: null
      },
      noCors: { status: 0, type: 'opaque', errorName: null, errorMessage: null },
      rangeCors: null
    });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(probeStatus.textContent, '');
    modal.element.querySelector('#btn-copy-diagnostics').click();
    await new Promise((r) => setTimeout(r, 20));

    assert.ok(copiedText);
    assert.equal(copiedText.includes('### Radio Stream Probe'), false);
  });

  it('prevents old station radioProbe from attaching during refreshMetrics after currentStation.streamUrl changes', async () => {
    let copiedText = null;
    globalThis.navigator.clipboard = {
      writeText: async (text) => {
        copiedText = text;
      }
    };

    const audioEngine = {
      isRadio: true,
      currentStation: { name: 'Station A', streamUrl: 'https://a.example.com/live.mp3' }
    };

    const modal = createFeedbackModal({
      audioEngine,
      probeStream: async () => ({
        probedAt: '2026-12-21T09:19:00.000Z',
        cors: {
          status: 200,
          type: 'cors',
          contentType: 'audio/mpeg',
          cacheControl: 'no-store',
          ttfbMs: 20,
          firstChunkBytes: 256,
          firstChunkMs: 25,
          errorName: null,
          errorMessage: null
        },
        noCors: { status: 0, type: 'opaque', errorName: null, errorMessage: null },
        rangeCors: null
      })
    });
    container.appendChild(modal.element);

    modal.open();
    await modal.refreshMetrics();

    const probeBtn = modal.element.querySelector('#btn-probe-stream');
    const probeStatus = modal.element.querySelector('#feedback-probe-status');
    probeBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(probeStatus.textContent.includes('[PASS]'));

    // Switch station before refreshing metrics
    audioEngine.currentStation = { name: 'Station B', streamUrl: 'https://b.example.com/live.mp3' };
    await modal.refreshMetrics();

    assert.equal(probeStatus.textContent, '');
    modal.element.querySelector('#btn-copy-diagnostics').click();
    await new Promise((r) => setTimeout(r, 20));

    assert.ok(copiedText);
    assert.equal(copiedText.includes('### Radio Stream Probe'), false);
  });
});
