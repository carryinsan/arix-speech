import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ArixSynthesisCore } from '../engine/synthesis-core.js';

const loadJson = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const arpabet = loadJson('../data/phonemes/arpabet.json').phonemes;
const lexicon = loadJson('../data/dictionaries/core-lexicon.json').entries;
const homographs = loadJson('../data/dictionaries/homographs.json').homographs;
const g2pRules = loadJson('../data/pronunciation/g2p-rules.json').rules;
const punct = loadJson('../data/language-rules/punctuation-rules.json');
const voice = loadJson('../voices/american-male/voice.json');
const unitIndex = loadJson('../voices/american-male/units-index.json');

const core = new ArixSynthesisCore({ arpabet, lexicon, homographs, g2pRules, punctuationRules: punct });
core.registerVoice(voice, unitIndex);

const sample = 'WAIT!!! Are you seriously telling me we actually won?! This is unbelievable...';
const { sentences } = core.analyzeText(sample);
assert.equal(sentences.length, 3);
assert.equal(sentences[0].sentenceType, 'exclamation');
assert.equal(sentences[1].sentenceType, 'excited-question');
assert.equal(sentences[2].sentenceType, 'hesitation');

// Verify YN-question rises at end compared to declarative statement
const decl = core.analyzeText('We actually won.').sentences[0];
const quest = core.analyzeText('Are we actually winning?').sentences[0];
assert.equal(decl.sentenceType, 'declarative');
assert.equal(quest.sentenceType, 'yn-question');

const declPlan = core.planSentence(decl, voice);
const questPlan = core.planSentence(quest, voice);
const declVoiced = declPlan.filter(p => p.voiced);
const questVoiced = questPlan.filter(p => p.voiced);

assert.ok(
  questVoiced[questVoiced.length - 1].targetF0Hz > declVoiced[declVoiced.length - 1].targetF0Hz,
  'Yes/No question final F0 should be higher than declarative final F0'
);

console.log('PASS: punctuation-tests.js');
