/**
 * ArixLinguist — Stress & Prominence Engine
 * Computes sentence-level word prominence from lexical class (content vs function),
 * inline emphasis, ALL-CAPS emphasis, nuclear sentence accent, and repetition awareness.
 */

const FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for',
  'of', 'with', 'by', 'from', 'as', 'is', 'am', 'are', 'was', 'were', 'be',
  'been', 'being', 'it', 'its', 'he', 'she', 'we', 'they', 'you', 'i', 'me',
  'him', 'her', 'us', 'them', 'my', 'your', 'his', 'our', 'their', 'this',
  'that', 'these', 'those', 'do', 'does', 'did', 'have', 'has', 'had', 'will',
  'would', 'can', 'could', 'should', 'may', 'might', 'shall'
]);

export class StressEngine {
  annotateSentenceStress(wordPlans) {
    if (!wordPlans || wordPlans.length === 0) return wordPlans;
    const seenContentWords = new Map();

    // Find last content word for nuclear sentence stress
    let nuclearIndex = wordPlans.length - 1;
    for (let i = wordPlans.length - 1; i >= 0; i--) {
      if (!FUNCTION_WORDS.has(wordPlans[i].normalized)) {
        nuclearIndex = i;
        break;
      }
    }

    return wordPlans.map((wp, idx) => {
      const isFunction = FUNCTION_WORDS.has(wp.normalized);
      let prominence = isFunction ? 0.78 : 1.08;

      // Repetition-aware delivery: slightly de-accent repeated content words unless emphasized
      if (!isFunction) {
        const count = seenContentWords.get(wp.normalized) || 0;
        seenContentWords.set(wp.normalized, count + 1);
        if (count > 0 && (wp.emphasis || 1.0) <= 1.05) {
          prominence *= 0.92;
        }
      }

      // Nuclear accent on final content word
      if (idx === nuclearIndex) {
        prominence *= 1.12;
      }

      // Apply explicit emphasis (*word*, **word**, ALL CAPS)
      prominence *= (wp.emphasis || 1.0);

      // Propagate prominence to syllables & phonemes
      const syllableCount = Math.max(1, wp.syllables.length);
      const polysyllabicFactor = syllableCount > 2 ? Math.max(0.84, 1 - (syllableCount - 2) * 0.05) : 1.0;

      wp.prominence = prominence;
      wp.syllables.forEach(syl => {
        const sylBoost = syl.stress === 1 ? 1.16 : (syl.stress === 2 ? 1.06 : 0.90);
        syl.phonemes.forEach(ph => {
          ph.wordProminence = prominence;
          ph.syllableStressFactor = sylBoost;
          ph.polysyllabicFactor = polysyllabicFactor;
        });
      });
      return wp;
    });
  }
}
