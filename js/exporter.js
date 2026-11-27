/**
 * ArixExport — Professional WAV, Segment, Project, Preset & Transcript Exporter
 */

import { encodeWav } from '../engine/wav-encoder.js';

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class ArixExporter {
  exportFullWav(pcm, options = {}) {
    if (!pcm || pcm.length === 0) throw new Error('No synthesized audio available to export.');
    const wavBytes = encodeWav(pcm, {
      sourceSampleRate: options.sourceSampleRate || 22050,
      sampleRate: options.sampleRate || 22050,
      bitDepth: options.bitDepth || 16,
      channels: options.channels || 1,
      metadata: {
        title: options.title || 'ArixTTS Export',
        voice: options.voiceName || 'ArixTTS Voice',
        comment: `Preset: ${options.presetId || 'custom'} | Rate: ${options.sampleRate || 22050}Hz`
      }
    });
    const safeName = (options.title || 'arixtts-export').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
    triggerDownload(new Blob([wavBytes], { type: 'audio/wav' }), `${safeName}.wav`);
  }

  exportIndividualSegments(segments, options = {}) {
    if (!segments || segments.length === 0) throw new Error('No sentence segments available.');
    segments.forEach((seg, idx) => {
      const wavBytes = encodeWav(seg.pcm, {
        sourceSampleRate: seg.sampleRate || 22050,
        sampleRate: options.sampleRate || 22050,
        bitDepth: options.bitDepth || 16,
        channels: options.channels || 1,
        metadata: {
          title: `Segment ${idx + 1}`,
          voice: seg.voiceId,
          comment: seg.text.slice(0, 120)
        }
      });
      triggerDownload(new Blob([wavBytes], { type: 'audio/wav' }), `arixtts_segment_${String(idx + 1).padStart(2, '0')}.wav`);
    });
  }

  exportTranscript(normalizedText, title = 'arixtts-transcript') {
    const safeName = title.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
    triggerDownload(new Blob([normalizedText || ''], { type: 'text/plain;charset=utf-8' }), `${safeName}.txt`);
  }

  exportJson(data, filename) {
    const json = JSON.stringify(data, null, 2);
    triggerDownload(new Blob([json], { type: 'application/json' }), filename);
  }
}
