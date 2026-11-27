/**
 * ArixAudio — Standard RIFF/WAVE PCM Encoder
 * Generates valid, standards-compliant WAV files (16-bit PCM, 24-bit PCM, or 32-bit IEEE Float)
 * with configurable sample rate, channels, and embedded LIST/INFO metadata chunk.
 */

import { resamplePcm, toChannelLayout } from './audio-mixer.js';

function writeAscii(view, offset, str) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i) & 0x7f);
  }
}

function buildInfoChunk(metadata = {}) {
  const fields = [
    ['INAM', metadata.title || 'ArixTTS Project'],
    ['IART', metadata.voice || 'ArixTTS Voice Engine'],
    ['ISFT', 'ArixTTS Independent Concatenative Engine v1.0'],
    ['ICMT', metadata.comment || 'Synthesized locally offline with ArixTTS']
  ];

  const subChunks = [];
  let totalPayload = 4; // 'INFO'
  for (const [id, rawVal] of fields) {
    const val = String(rawVal).replace(/[^\x20-\x7E]/g, ' ') + '\0';
    const paddedLen = val.length + (val.length % 2);
    subChunks.push({ id, val, paddedLen });
    totalPayload += 8 + paddedLen;
  }

  const buf = new ArrayBuffer(8 + totalPayload);
  const view = new DataView(buf);
  writeAscii(view, 0, 'LIST');
  view.setUint32(4, totalPayload, true);
  writeAscii(view, 8, 'INFO');

  let pos = 12;
  for (const { id, val, paddedLen } of subChunks) {
    writeAscii(view, pos, id);
    view.setUint32(pos + 4, val.length, true);
    writeAscii(view, pos + 8, val);
    pos += 8 + paddedLen;
  }
  return new Uint8Array(buf);
}

export function encodeWav(pcmFloat32, options = {}) {
  const sourceRate = options.sourceSampleRate || 22050;
  const sampleRate = options.sampleRate || sourceRate;
  const bitDepth = [16, 24, 32].includes(options.bitDepth) ? options.bitDepth : 16;
  const numChannels = options.channels === 2 ? 2 : 1;
  const metadata = options.metadata || null;

  const resampled = sourceRate !== sampleRate ? resamplePcm(pcmFloat32, sourceRate, sampleRate) : pcmFloat32;
  const channelBuffers = toChannelLayout(resampled, numChannels);
  const numFrames = resampled.length;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const audioFormat = bitDepth === 32 ? 3 : 1; // 3 = IEEE float, 1 = PCM

  const infoBytes = metadata ? buildInfoChunk(metadata) : new Uint8Array(0);
  const riffChunkSize = 36 + dataSize + infoBytes.length;

  const buffer = new ArrayBuffer(44 + dataSize + infoBytes.length);
  const view = new DataView(buffer);

  // RIFF header
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, riffChunkSize, true);
  writeAscii(view, 8, 'WAVE');

  // fmt chunk
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, audioFormat, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  // data chunk
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channelBuffers[ch][i] || 0));
      if (bitDepth === 16) {
        const s = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
        view.setInt16(offset, s, true);
        offset += 2;
      } else if (bitDepth === 24) {
        const s = sample < 0 ? Math.round(sample * 0x800000) : Math.round(sample * 0x7fffff);
        view.setUint8(offset, s & 0xff);
        view.setUint8(offset + 1, (s >> 8) & 0xff);
        view.setUint8(offset + 2, (s >> 16) & 0xff);
        offset += 3;
      } else {
        view.setFloat32(offset, sample, true);
        offset += 4;
      }
    }
  }

  if (infoBytes.length > 0) {
    new Uint8Array(buffer, offset).set(infoBytes);
  }

  return new Uint8Array(buffer);
}
