import assert from 'node:assert/strict';
import { psolaPitchShift } from '../engine/psola.js';
import { wsolaTimeStretch } from '../engine/time-stretch.js';
import { applyDspChain } from '../engine/audio-dsp.js';

const sr = 22050;
// Generate clean 140Hz harmonic test tone (0.5s)
const len = Math.floor(sr * 0.5);
const tone = new Float32Array(len);
for (let i = 0; i < len; i++) {
  const t = i / sr;
  tone[i] = 0.5 * Math.sin(2 * Math.PI * 140 * t) + 0.25 * Math.sin(2 * Math.PI * 280 * t) + 0.05; // +0.05 DC offset
}

// 1. TD-PSOLA preserves length while shifting pitch
const shifted = psolaPitchShift(tone, sr, 1.25);
assert.equal(shifted.length, tone.length);
assert.ok(shifted.every(Number.isFinite), 'PSOLA output must have no NaN/Infinity');

// 2. WSOLA changes length proportionally to speed
const stretchedSlow = wsolaTimeStretch(tone, sr, 0.75);
const stretchedFast = wsolaTimeStretch(tone, sr, 1.40);
assert.ok(stretchedSlow.length > tone.length * 1.2, 'WSOLA 0.75x must lengthen audio');
assert.ok(stretchedFast.length < tone.length * 0.8, 'WSOLA 1.4x must shorten audio');

// 3. DSP chain removes DC offset, limits peaks below 1.0, and responds to warmth/brightness
const warmOut = applyDspChain(tone, sr, { warmth: 0.95, brightness: 0.1, loudness: 0.9 });
const brightOut = applyDspChain(tone, sr, { warmth: 0.1, brightness: 0.95, loudness: 0.9 });

let maxPeak = 0;
let mean = 0;
for (let i = 0; i < warmOut.length; i++) {
  assert.ok(Number.isFinite(warmOut[i]));
  maxPeak = Math.max(maxPeak, Math.abs(warmOut[i]));
  mean += warmOut[i];
}
mean /= warmOut.length;
assert.ok(maxPeak <= 0.99, `Limiter failed: peak ${maxPeak}`);
assert.ok(Math.abs(mean) < 0.02, `DC offset removal failed: mean ${mean}`);

let diff = 0;
for (let i = 0; i < warmOut.length; i++) diff += Math.abs(warmOut[i] - brightOut[i]);
assert.ok(diff > 10, 'Warmth and brightness controls must measurably alter DSP output');

console.log('PASS: audio-quality-tests.js');
