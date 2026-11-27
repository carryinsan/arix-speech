/**
 * ArixLinguist — Phoneme Engine
 * Converts ARPAbet phoneme strings into structured phoneme objects with
 * lexical stress, acoustic class, intrinsic duration, and diphone context.
 */

export class PhonemeEngine {
  constructor(arpabetTable = {}) {
    this.table = arpabetTable;
  }

  parsePhonemeSymbol(symbol) {
    const match = String(symbol).toUpperCase().match(/^([A-Z]+)(\d)?$/);
    if (!match) return { base: 'AH', stress: 0 };
    return {
      base: match[1],
      stress: match[2] !== undefined ? parseInt(match[2], 10) : 0
    };
  }

  buildPhonemeSequence(phonemeSymbols, wordMeta = {}) {
    const items = phonemeSymbols.map((sym, idx) => {
      const { base, stress } = this.parsePhonemeSymbol(sym);
      const spec = this.table[base] || this.table.AH || {
        type: 'vowel', voiced: true, durationMs: 90, f1: 500, f2: 1200, f3: 2400, gain: 0.9
      };
      const position = idx === 0
        ? 'initial'
        : (idx === phonemeSymbols.length - 1 ? 'final' : 'medial');
      return {
        symbol: sym,
        phoneme: base,
        stress,
        type: spec.type,
        voiced: Boolean(spec.voiced),
        intrinsicDurationMs: spec.durationMs,
        position,
        wordText: wordMeta.text || '',
        emphasis: wordMeta.emphasis || 1.0,
        inDialogue: Boolean(wordMeta.inDialogue),
        inParenthetical: Boolean(wordMeta.inParenthetical),
        leftContext: 'PAU',
        rightContext: 'PAU',
        spec
      };
    });

    for (let i = 0; i < items.length; i++) {
      items[i].leftContext = i > 0 ? items[i - 1].phoneme : 'PAU';
      items[i].rightContext = i < items.length - 1 ? items[i + 1].phoneme : 'PAU';
    }
    return items;
  }

  createSilence(durationMs = 150, isBreath = false) {
    const base = isBreath ? 'BR' : 'PAU';
    const spec = this.table[base] || { type: isBreath ? 'breath' : 'silence', voiced: false, durationMs, gain: 0 };
    return {
      symbol: base,
      phoneme: base,
      stress: 0,
      type: spec.type,
      voiced: false,
      intrinsicDurationMs: durationMs,
      targetDurationMs: durationMs,
      position: 'medial',
      leftContext: 'PAU',
      rightContext: 'PAU',
      spec
    };
  }
}
