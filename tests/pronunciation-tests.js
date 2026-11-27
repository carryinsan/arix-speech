import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TextNormalizer } from '../engine/text-normalizer.js';
import { PronunciationEngine } from '../engine/pronunciation.js';

const loadJson = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const abbr = loadJson('../data/language-rules/abbreviations.json');
const emojis = loadJson('../data/language-rules/emojis.json');
const lexicon = loadJson('../data/dictionaries/core-lexicon.json');
const homographs = loadJson('../data/dictionaries/homographs.json');
const g2p = loadJson('../data/pronunciation/g2p-rules.json');

const normalizer = new TextNormalizer({
  abbreviations: abbr.abbreviations,
  units: abbr.units,
  pronounceableAcronyms: abbr.pronounceableAcronyms,
  emojis: emojis.emojis
});

const pron = new PronunciationEngine({
  lexicon: lexicon.entries,
  homographs: homographs.homographs,
  g2pRules: g2p.rules
});

// 1. Currency, percentages, dates, times, math, URLs, emails, abbreviations
assert.ok(normalizer.normalize('$1,250.50').includes('one thousand two hundred fifty dollars and fifty cents'));
assert.ok(normalizer.normalize('98.5%').includes('ninety eight point five percent'));
assert.ok(normalizer.normalize('2026-11-27').includes('November twenty seventh'));
assert.ok(normalizer.normalize('3:05 PM').includes('three oh five P M'));
assert.ok(normalizer.normalize('Dr. Smith vs. Prof. Lee').includes('doctor Smith versus professor Lee'));
assert.ok(normalizer.normalize('hello@arixtts.org').includes('hello at arixtts dot org'));
assert.ok(normalizer.normalize('https://arixtts.dev/studio').includes('arixtts dot dev slash studio'));
assert.ok(normalizer.normalize('x^2 + 5 = 10').includes('x squared plus five equals ten'));

// 2. Homograph disambiguation
const readPast = pron.pronounceWord({ text: 'read', normalized: 'read' }, ['i', 'read', 'it', 'yesterday'], 1);
const readPres = pron.pronounceWord({ text: 'read', normalized: 'read' }, ['i', 'read', 'books', 'daily'], 1);
assert.deepEqual(readPast, ['R', 'EH1', 'D']);
assert.deepEqual(readPres, ['R', 'IY1', 'D']);

const liveAdj = pron.pronounceWord({ text: 'live', normalized: 'live' }, ['a', 'live', 'broadcast'], 1);
const liveVerb = pron.pronounceWord({ text: 'live', normalized: 'live' }, ['we', 'live', 'here'], 1);
assert.deepEqual(liveAdj, ['L', 'AY1', 'V']);
assert.deepEqual(liveVerb, ['L', 'IH1', 'V']);

// 3. Custom pronunciation dictionary & G2P fallback
pron.setCustomDictionary({ arixvox: '/EH1 R IH0 K S V AA1 K S/' });
assert.deepEqual(pron.pronounceWord({ text: 'arixvox', normalized: 'arixvox' }, [], 0), ['EH1', 'R', 'IH0', 'K', 'S', 'V', 'AA1', 'K', 'S']);

const g2pOut = pron.pronounceWord({ text: 'station', normalized: 'station' }, [], 0);
assert.ok(g2pOut.includes('SH') && g2pOut.includes('N'), 'G2P should handle -tion suffix');

console.log('PASS: pronunciation-tests.js');
