import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { encodeWav } from '../engine/wav-encoder.js';

const sr = 22050;
const pcm = new Float32Array(sr); // 1 second test PCM
for (let i = 0; i < pcm.length; i++) pcm[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / sr);

// 1. Validate 16-bit mono WAV header + LIST/INFO metadata
const wav16 = encodeWav(pcm, {
  sourceSampleRate: sr,
  sampleRate: 22050,
  bitDepth: 16,
  channels: 1,
  metadata: { title: 'Test Export', voice: 'Arix Male - Indian' }
});
const ascii = (arr, start, len) => Buffer.from(arr.slice(start, start + len)).toString('ascii');
const view16 = new DataView(wav16.buffer, wav16.byteOffset, wav16.byteLength);

assert.equal(ascii(wav16, 0, 4), 'RIFF');
assert.equal(ascii(wav16, 8, 4), 'WAVE');
assert.equal(ascii(wav16, 12, 4), 'fmt ');
assert.equal(view16.getUint16(20, true), 1); // PCM
assert.equal(view16.getUint16(22, true), 1); // Mono
assert.equal(view16.getUint32(24, true), 22050);
assert.equal(view16.getUint16(34, true), 16);
assert.equal(ascii(wav16, 36, 4), 'data');
assert.equal(view16.getUint32(40, true), sr * 2);
assert.ok(Buffer.from(wav16).includes(Buffer.from('LIST')), 'Expected LIST/INFO metadata chunk');

// 2. Validate 24-bit stereo 44.1kHz resampled WAV
const wav24 = encodeWav(pcm, { sourceSampleRate: sr, sampleRate: 44100, bitDepth: 24, channels: 2 });
const view24 = new DataView(wav24.buffer, wav24.byteOffset, wav24.byteLength);
assert.equal(view24.getUint16(22, true), 2);
assert.equal(view24.getUint32(24, true), 44100);
assert.equal(view24.getUint16(34, true), 24);

// 3. Validate 32-bit IEEE float WAV
const wav32 = encodeWav(pcm, { sourceSampleRate: sr, sampleRate: 48000, bitDepth: 32, channels: 1 });
const view32 = new DataView(wav32.buffer, wav32.byteOffset, wav32.byteLength);
assert.equal(view32.getUint16(20, true), 3); // IEEE float
assert.equal(view32.getUint16(34, true), 32);

// 4. Verify SHA-256 integrity of all voice unit indexes
const manifest = JSON.parse(fs.readFileSync(new URL('../voices/manifest.json', import.meta.url), 'utf8'));
for (const entry of manifest.voices) {
  const voiceMeta = JSON.parse(fs.readFileSync(new URL(`../${entry.path}`, import.meta.url), 'utf8'));
  const idxBytes = fs.readFileSync(new URL(`../${entry.unitsIndexPath}`, import.meta.url));
  const sha = crypto.createHash('sha256').update(idxBytes).digest('hex');
  assert.equal(sha, voiceMeta.unitsChecksumSha256, `SHA-256 mismatch for ${entry.id}`);
}

console.log('PASS: export-tests.js');
