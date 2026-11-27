/**
 * ArixPerformance — Synthesis Web Worker
 * Runs incremental chunked synthesis off the main UI thread with cancellation support
 * and transferable Float32Array PCM buffers.
 */

import { ArixSynthesisCore } from '../engine/synthesis-core.js';

let core = null;
let activeController = null;

self.onmessage = async (event) => {
  const { id, type, payload } = event.data || {};
  try {
    if (type === 'init') {
      core = new ArixSynthesisCore(payload.assets || {});
      for (const v of payload.voices || []) {
        core.registerVoice(v.profile, v.unitIndex);
      }
      self.postMessage({ id, ok: true });
      return;
    }

    if (type === 'registerVoice') {
      if (!core) throw new Error('Synthesis worker not initialized');
      core.registerVoice(payload.profile, payload.unitIndex);
      if (payload.externalUtterances) {
        for (const [uttId, pcm] of Object.entries(payload.externalUtterances)) {
          core.concatenator.registerExternalUtterance(uttId, pcm);
        }
      }
      self.postMessage({ id, ok: true });
      return;
    }

    if (type === 'setDictionary') {
      if (core) core.setCustomDictionary(payload.dictionary || {});
      self.postMessage({ id, ok: true });
      return;
    }

    if (type === 'cancel') {
      if (activeController) activeController.abort();
      self.postMessage({ id, ok: true });
      return;
    }

    if (type === 'synthesize') {
      if (!core) throw new Error('Synthesis worker not initialized');
      if (activeController) activeController.abort();
      activeController = new AbortController();

      const result = await core.synthesizeDocument(payload.text, {
        voiceId: payload.voiceId,
        presetId: payload.presetId,
        params: payload.params,
        sentenceOverrides: payload.sentenceOverrides || {},
        signal: activeController.signal,
        onProgress: ({ completed, total, segment }) => {
          self.postMessage({
            id,
            type: 'progress',
            completed,
            total,
            sentenceId: segment.id,
            sentenceText: segment.text
          });
        }
      });

      const pcmCopy = new Float32Array(result.pcm);
      const segmentsLight = result.segments.map(s => ({
        id: s.id,
        index: s.index,
        text: s.text,
        sentenceType: s.sentenceType,
        voiceId: s.voiceId,
        presetId: s.presetId,
        sampleRate: s.sampleRate,
        pcm: new Float32Array(s.pcm)
      }));

      const transferables = [pcmCopy.buffer, ...segmentsLight.map(s => s.pcm.buffer)];
      self.postMessage({
        id,
        ok: true,
        result: {
          normalizedText: result.normalizedText,
          pcm: pcmCopy,
          sampleRate: result.sampleRate,
          durationSec: result.durationSec,
          timeline: result.timeline,
          segments: segmentsLight
        }
      }, transferables);
      return;
    }

    self.postMessage({ id, ok: false, error: `Unknown message type: ${type}` });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err.message || String(err) });
  }
};
