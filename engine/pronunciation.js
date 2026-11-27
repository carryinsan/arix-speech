/**
 * ArixLinguist — Pronunciation Engine
 * Resolves words to ARPAbet phonemes via:
 * 1. Inline phonetic override
 * 2. User custom pronunciation dictionary
 * 3. Deterministic contextual homograph disambiguation
 * 4. Core English lexicon
 * 5. Rule-based letter-to-sound (G2P) fallback with suffix & morphology handling
 */

const LETTER_PHONEMES = {
  a: ['AE1'], b: ['B'], c: ['K'], d: ['D'], e: ['EH1'], f: ['F'],
  g: ['G'], h: ['HH'], i: ['IH1'], j: ['JH'], k: ['K'], l: ['L'],
  m: ['M'], n: ['N'], o: ['AA1'], p: ['P'], q: ['K'], r: ['R'],
  s: ['S'], t: ['T'], u: ['AH1'], v: ['V'], w: ['W'], x: ['K', 'S'],
  y: ['Y'], z: ['Z']
};

const SINGLE_LETTER_NAMES = {
  a: ['EY1'], b: ['B', 'IY1'], c: ['S', 'IY1'], d: ['D', 'IY1'],
  e: ['IY1'], f: ['EH1', 'F'], g: ['JH', 'IY1'], h: ['EY1', 'CH'],
  i: ['AY1'], j: ['JH', 'EY1'], k: ['K', 'EY1'], l: ['EH1', 'L'],
  m: ['EH1', 'M'], n: ['EH1', 'N'], o: ['OW1'], p: ['P', 'IY1'],
  q: ['K', 'Y', 'UW1'], r: ['AA1', 'R'], s: ['EH1', 'S'], t: ['T', 'IY1'],
  u: ['Y', 'UW1'], v: ['V', 'IY1'], w: ['D', 'AH1', 'B', 'AH0', 'L', 'Y', 'UW0'],
  x: ['EH1', 'K', 'S'], y: ['W', 'AY1'], z: ['Z', 'IY1']
};

const LONG_VOWELS = { a: 'EY1', e: 'IY1', i: 'AY1', o: 'OW1', u: 'UW1' };

export class PronunciationEngine {
  constructor(options = {}) {
    this.lexicon = { ...(options.lexicon || {}) };
    this.homographs = { ...(options.homographs || {}) };
    this.g2pRules = Array.isArray(options.g2pRules) ? options.g2pRules : [];
    this.customDictionary = {};
  }

  setCustomDictionary(dict) {
    this.customDictionary = {};
    for (const [word, val] of Object.entries(dict || {})) {
      const key = word.toLowerCase().trim();
      if (Array.isArray(val)) {
        this.customDictionary[key] = val;
      } else if (typeof val === 'string' && val.startsWith('/')) {
        this.customDictionary[key] = val.replace(/\//g, '').trim().split(/\s+/);
      }
    }
  }

  pronounceWord(wordToken, contextWords = [], wordIndex = 0) {
    if (wordToken.phonemeOverride && wordToken.phonemeOverride.length > 0) {
      return [...wordToken.phonemeOverride];
    }

    const raw = (wordToken.normalized || wordToken.text || '').toLowerCase();
    const clean = raw.replace(/[^a-z']/g, '');
    if (!clean) return [];

    // 1. Custom pronunciation dictionary
    if (this.customDictionary[clean]) {
      return [...this.customDictionary[clean]];
    }

    // 2. Single-letter spelling (acronyms expanded to "A P I")
    if (clean.length === 1 && wordToken.text === wordToken.text.toUpperCase() && clean !== 'i' && clean !== 'a') {
      return [...(SINGLE_LETTER_NAMES[clean] || ['AH0'])];
    }

    // 3. Homograph disambiguation
    if (this.homographs[clean]) {
      return this._disambiguateHomograph(clean, contextWords, wordIndex);
    }

    // 4. Direct lexicon lookup
    if (this.lexicon[clean]) {
      return [...this.lexicon[clean]];
    }

    // 5. Possessives / simple inflections (-s, -es, -ed, -ing, -ly)
    if (clean.endsWith("'s")) {
      const stem = clean.slice(0, -2);
      if (this.lexicon[stem]) return [...this.lexicon[stem], 'Z'];
    }
    if (clean.endsWith('s') && clean.length > 3) {
      const stem = clean.slice(0, -1);
      if (this.lexicon[stem]) {
        const lastPh = this.lexicon[stem][this.lexicon[stem].length - 1].replace(/\d/, '');
        const suffix = ['P', 'T', 'K', 'F', 'TH'].includes(lastPh) ? 'S' : 'Z';
        return [...this.lexicon[stem], suffix];
      }
    }
    if (clean.endsWith('ing') && clean.length > 4) {
      const stem = clean.slice(0, -3);
      if (this.lexicon[stem]) return [...this.lexicon[stem], 'IH0', 'NG'];
      if (this.lexicon[`${stem}e`]) return [...this.lexicon[`${stem}e`], 'IH0', 'NG'];
    }
    if (clean.endsWith('ed') && clean.length > 3) {
      const stem = clean.slice(0, -2);
      if (this.lexicon[stem]) return [...this.lexicon[stem], 'D'];
      const stemE = clean.slice(0, -1);
      if (this.lexicon[stemE]) return [...this.lexicon[stemE], 'D'];
    }
    if (clean.endsWith('ly') && clean.length > 4) {
      const stem = clean.slice(0, -2);
      if (this.lexicon[stem]) return [...this.lexicon[stem], 'L', 'IY0'];
    }

    // 6. Rule-based G2P fallback
    return this.g2pFallback(clean.replace(/'/g, ''));
  }

  _disambiguateHomograph(word, contextWords, idx) {
    const entry = this.homographs[word];
    const windowWords = new Set();
    for (let i = Math.max(0, idx - 3); i <= Math.min(contextWords.length - 1, idx + 3); i++) {
      if (i !== idx) windowWords.add(contextWords[i]);
    }

    for (const [key, list] of Object.entries(entry)) {
      if (key.endsWith('Context') && Array.isArray(list)) {
        const variantKey = key.replace(/Context$/, '');
        if (list.some(ctxWord => windowWords.has(ctxWord))) {
          return [...(entry[variantKey] || entry.default)];
        }
      }
    }
    return [...entry.default];
  }

  g2pFallback(word) {
    if (!word) return [];
    const phonemes = [];
    let i = 0;

    // Silent-e detection (e.g., "make", "time", "hope")
    const hasSilentE = word.length >= 4 && word.endsWith('e') &&
      !/[aeiou]e$/.test(word) && !/[aeiou]{2}.e$/.test(word) &&
      /[aeiou][^aeiou]e$/.test(word);
    const effectiveLen = hasSilentE ? word.length - 1 : word.length;
    const silentEVowelIdx = hasSilentE ? word.length - 3 : -1;

    while (i < effectiveLen) {
      const slice = word.slice(i, effectiveLen);
      let matched = false;

      // Try ordered digraph/trigraph/suffix rules
      for (const rule of this.g2pRules) {
        if (rule.pattern.endsWith('$')) {
          const core = rule.pattern.slice(0, -1);
          if (slice === core) {
            phonemes.push(...rule.phonemes);
            i += core.length;
            matched = true;
            break;
          }
        } else if (slice.startsWith(rule.pattern)) {
          phonemes.push(...rule.phonemes);
          i += rule.pattern.length;
          matched = true;
          break;
        }
      }
      if (matched) continue;

      const ch = word[i];
      const next = word[i + 1] || '';

      // Double consonant collapse
      if (ch === next && !'aeiou'.includes(ch)) {
        i++;
        continue;
      }

      // Soft c / g before e, i, y
      if (ch === 'c' && 'eiy'.includes(next)) {
        phonemes.push('S');
        i++;
        continue;
      }
      if (ch === 'g' && 'eiy'.includes(next)) {
        phonemes.push('JH');
        i++;
        continue;
      }

      // Final y -> IY0 (e.g., "happy") or AY1 in short words ("sky")
      if (ch === 'y' && i === effectiveLen - 1) {
        phonemes.push(effectiveLen <= 3 ? 'AY1' : 'IY0');
        i++;
        continue;
      }

      // Silent-e lengthens preceding vowel
      if (i === silentEVowelIdx && LONG_VOWELS[ch]) {
        phonemes.push(LONG_VOWELS[ch]);
        i++;
        continue;
      }

      phonemes.push(...(LETTER_PHONEMES[ch] || []));
      i++;
    }

    // Ensure at most one primary stress in G2P output
    let seenPrimary = false;
    return phonemes.map(ph => {
      if (ph.endsWith('1')) {
        if (!seenPrimary) {
          seenPrimary = true;
          return ph;
        }
        return `${ph.slice(0, -1)}0`;
      }
      return ph;
    });
  }
}
