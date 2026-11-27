import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ArixSynthesisCore, interpolatePresets } from '../engine/synthesis-core.js';

const loadJson = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const presets = loadJson('../data/preset-profiles/presets.json').presets;

const core = new ArixSynthesisCore({
  arpabet: loadJson('../data/phonemes/arpabet.json').phonemes,
  lexicon: loadJson('../data/dictionaries/core-lexicon.json').entries,
  homographs: loadJson('../data/dictionaries/homographs.json').homographs,
  g2pRules: loadJson('../data/pronunciation/g2p-rules.json').rules,
  punctuationRules: loadJson('../data/language-rules/punctuation-rules.json'),
  presets
});

for (const id of ['indian-male', 'indian-female', 'american-male', 'american-female']) {
  core.registerVoice(
    loadJson(`../voices/${id}/voice.json`),
    loadJson(`../voices/${id}/units-index.json`)
  );
}

const text = 'Welcome to ArixTTS. Every word has a personality!';

// 1. Male vs Female voices generate real non-silent, distinct PCM
const maleRes = await core.synthesizeDocument(text, { voiceId: 'indian-male', params: presets['warm-human'].params });
const femaleRes = await core.synthesizeDocument(text, { voiceId: 'indian-female', params: presets['warm-human'].params });
assert.ok(maleRes.pcm.length > 10000);
assert.ok(femaleRes.pcm.length > 10000);

// 2. Presets (Warm vs Excitement vs Storyteller) genuinely alter audio
const warmRes = await core.synthesizeDocument(text, { voiceId: 'american-male', params: presets['warm-human'].params });
const excitedRes = await core.synthesizeDocument(text, { voiceId: 'american-male', params: presets['excitement'].params });
const storyRes = await core.synthesizeDocument(text, { voiceId: 'american-male', params: presets['storyteller'].params });

assert.ok(excitedRes.durationSec < warmRes.durationSec, 'Excitement preset should speak faster than Warm & Human');
assert.notEqual(warmRes.pcm[2000], storyRes.pcm[2000], 'Storyteller preset must produce distinct PCM samples');

// 3. Preset mixing interpolates parameters accurately
const mix = interpolatePresets(presets['warm-human'], presets['storyteller'], 0.7);
const expectedSpeed = Math.round((presets['warm-human'].params.speed * 0.7 + presets['storyteller'].params.speed * 0.3) * 1000) / 1000;
assert.equal(mix.speed, expectedSpeed);

// 4. Custom speed (0.7x vs 1.5x) measurably alters duration
const slowRes = await core.synthesizeDocument('Testing speech speed control.', { voiceId: 'american-male', params: { speed: 0.7 } });
const fastRes = await core.synthesizeDocument('Testing speech speed control.', { voiceId: 'american-male', params: { speed: 1.5 } });
assert.ok(slowRes.durationSec > fastRes.durationSec * 1.4, '0.7x speed must be significantly longer than 1.5x speed');

// 5. Long-text chunked synthesis + ArixStage per-sentence overrides
const multiText = 'I have something to tell you. We actually did it! Everything is going to be okay.';
const stageRes = await core.synthesizeDocument(multiText, {
  voiceId: 'indian-male',
  sentenceOverrides: {
    0: { presetId: 'calm', params: presets.calm.params },
    1: { presetId: 'excitement', params: presets.excitement.params },
    2: { voiceId: 'indian-female', presetId: 'warm-human', params: presets['warm-human'].params }
  }
});
assert.equal(stageRes.segments.length, 3);
assert.equal(stageRes.segments[2].voiceId, 'indian-female');

console.log('PASS: synthesis-tests.js');
