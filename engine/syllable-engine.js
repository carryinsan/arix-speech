/**
 * ArixLinguist — Syllable Engine
 * Groups phoneme sequences into syllables using the Maximal Onset Principle
 * so stress and rhythm rules can operate at syllable resolution.
 */

const VALID_ONSETS = new Set([
  'P', 'T', 'K', 'B', 'D', 'G', 'F', 'V', 'TH', 'DH', 'S', 'Z', 'SH', 'HH',
  'M', 'N', 'L', 'R', 'W', 'Y', 'CH', 'JH',
  'PL', 'PR', 'TR', 'TW', 'KL', 'KR', 'KW', 'BL', 'BR', 'DR', 'GL', 'GR',
  'FL', 'FR', 'THR', 'SHL', 'SHR', 'SP', 'ST', 'SK', 'SM', 'SN', 'SL', 'SW',
  'SPL', 'SPR', 'STR', 'SKR', 'SKW'
]);

export class SyllableEngine {
  syllabify(phonemeItems) {
    if (!phonemeItems || phonemeItems.length === 0) return [];
    const vowelIndices = [];
    phonemeItems.forEach((p, idx) => {
      if (p.type === 'vowel' || p.type === 'diphthong') vowelIndices.push(idx);
    });

    if (vowelIndices.length === 0) {
      return [{
        onset: phonemeItems,
        nucleus: null,
        coda: [],
        stress: 0,
        phonemes: phonemeItems
      }];
    }

    const boundaries = [0];
    for (let v = 0; v < vowelIndices.length - 1; v++) {
      const v1 = vowelIndices[v];
      const v2 = vowelIndices[v + 1];
      const consonants = phonemeItems.slice(v1 + 1, v2);
      let split = v2;
      for (let c = 0; c < consonants.length; c++) {
        const candidateOnset = consonants.slice(c).map(x => x.phoneme).join('');
        if (VALID_ONSETS.has(candidateOnset)) {
          split = v1 + 1 + c;
          break;
        }
      }
      boundaries.push(split);
    }
    boundaries.push(phonemeItems.length);

    const syllables = [];
    for (let s = 0; s < boundaries.length - 1; s++) {
      const chunk = phonemeItems.slice(boundaries[s], boundaries[s + 1]);
      const nucIdx = chunk.findIndex(p => p.type === 'vowel' || p.type === 'diphthong');
      const nucleus = nucIdx >= 0 ? chunk[nucIdx] : null;
      syllables.push({
        onset: nucIdx > 0 ? chunk.slice(0, nucIdx) : [],
        nucleus,
        coda: nucIdx >= 0 ? chunk.slice(nucIdx + 1) : [],
        stress: nucleus ? nucleus.stress : 0,
        phonemes: chunk
      });
    }
    return syllables;
  }
}
