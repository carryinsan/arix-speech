/**
 * ArixProsody — The Speaking Brain
 * Generates deterministic per-phoneme duration, F0 pitch targets, energy contours,
 * breath-gap planning, and context-sensitive pauses from sentence structure
 * and user/preset voice parameters.
 */

export class ProsodyEngine {
  constructor(punctuationRules = {}) {
    this.rules = punctuationRules.punctuation || {};
    this.paragraphPauseMs = punctuationRules.paragraphPauseMs || 580;
    this.headingPauseMs = punctuationRules.headingPauseMs || 520;
    this.dialoguePitchShift = punctuationRules.dialoguePitchShiftSemitones || 0.55;
    this.parentheticalPitchShift = punctuationRules.parentheticalPitchShiftSemitones || -0.75;
    this.parentheticalSpeedMul = punctuationRules.parentheticalSpeedMultiplier || 1.07;
  }

  planSentenceProsody(sentence, phonemeSequence, voiceProfile, params = {}) {
    const baseF0 = voiceProfile.baseF0Hz || 120;
    const [minF0, maxF0] = voiceProfile.f0RangeHz || [75, 340];

    const pitchSemitones = Number.isFinite(params.pitch) ? params.pitch : 0;
    const speed = Math.min(1.75, Math.max(0.65, Number.isFinite(params.speed) ? params.speed : 1.0));
    const energyParam = this._clamp01(params.energy, 0.6);
    const expressiveness = this._clamp01(params.expressiveness, 0.6);
    const pausesParam = this._clamp01(params.pauses, 0.5);
    const emphasisParam = this._clamp01(params.emphasis, 0.55);
    const intonationRange = this._clamp01(params.intonationRange, 0.6);
    const sentenceRhythm = this._clamp01(params.sentenceRhythm, 0.55);

    const pitchMultiplier = Math.pow(2, pitchSemitones / 12);
    const speakerBaseF0 = baseF0 * pitchMultiplier;
    const f0SpanRatio = 0.10 + intonationRange * 0.26 * (0.65 + expressiveness * 0.55);

    const speechItems = phonemeSequence.filter(p => p.type !== 'silence' && p.type !== 'breath');
    const totalSpeech = Math.max(1, speechItems.length);
    let speechIdx = 0;

    // Sentence-type baseline adjustments
    const type = sentence.sentenceType || 'declarative';
    const exclLevel = sentence.exclamationLevel || 0;
    const pauseScale = 0.55 + pausesParam * 1.15;
    const rhythmTempoScale = 0.90 + sentenceRhythm * 0.22;

    const planned = phonemeSequence.map((ph, idx) => {
      if (ph.type === 'silence' || ph.type === 'breath') {
        const scaledPause = Math.round(ph.intrinsicDurationMs * pauseScale / Math.sqrt(speed));
        return {
          ...ph,
          targetDurationMs: Math.max(40, Math.min(2400, scaledPause)),
          targetF0Hz: speakerBaseF0,
          targetEnergy: ph.type === 'breath' ? 0.04 : 0.0
        };
      }

      const progress = speechIdx / Math.max(1, totalSpeech - 1);
      speechIdx++;

      // 1. Natural declination contour across the sentence
      let f0Rel = 0.14 - 0.26 * progress;

      // 2. Sentence-type intonation contours
      if (type === 'yn-question') {
        if (progress > 0.68) {
          const tail = (progress - 0.68) / 0.32;
          f0Rel += 0.42 * Math.pow(tail, 1.4);
        }
      } else if (type === 'wh-question') {
        if (progress < 0.28) f0Rel += 0.22 * (1 - progress / 0.28);
        else if (progress > 0.78) f0Rel -= 0.14 * ((progress - 0.78) / 0.22);
      } else if (type === 'excited-question') {
        if (progress < 0.3) f0Rel += 0.24;
        if (progress > 0.62) {
          const tail = (progress - 0.62) / 0.38;
          f0Rel += 0.50 * Math.pow(tail, 1.25);
        }
      } else if (type === 'exclamation') {
        // Calibrated expressive peak without linear shouting on !!!
        const boost = 0.16 + 0.06 * Math.min(3, exclLevel);
        const arch = Math.sin(progress * Math.PI);
        f0Rel += boost * arch;
        if (progress > 0.85) f0Rel -= 0.10 * ((progress - 0.85) / 0.15);
      } else if (type === 'hesitation') {
        // Gentle trailing level/slight dip
        f0Rel = 0.05 - 0.10 * progress;
      } else if (type === 'heading') {
        f0Rel = 0.18 - 0.16 * progress;
      } else {
        // Declarative final lowering
        if (progress > 0.82) {
          f0Rel -= 0.16 * ((progress - 0.82) / 0.18);
        }
      }

      // 3. Word & syllable stress pitch accent
      const prom = ph.wordProminence || 1.0;
      const sylStress = ph.syllableStressFactor || 1.0;
      const emphasisDelta = (prom - 1.0) * (0.4 + emphasisParam * 0.9);
      if (ph.type === 'vowel' || ph.type === 'diphthong') {
        f0Rel += (sylStress - 1.0) * (0.55 + expressiveness * 0.65) + emphasisDelta * 0.42;
      }

      // 4. Dialogue & parenthetical shifts
      let localShiftSemitones = 0;
      if (ph.inDialogue) localShiftSemitones += this.dialoguePitchShift;
      if (ph.inParenthetical) localShiftSemitones += this.parentheticalPitchShift;

      let targetF0 = speakerBaseF0 * (1 + f0Rel * f0SpanRatio) * Math.pow(2, localShiftSemitones / 12);
      targetF0 = Math.max(minF0 * 0.72, Math.min(maxF0 * 1.35, targetF0));

      // 5. Duration planning (intrinsic * stress * prominence * pre-pausal lengthening / speed)
      const nextIsPause = idx === phonemeSequence.length - 1 ||
        phonemeSequence[idx + 1]?.type === 'silence' ||
        phonemeSequence[idx + 1]?.type === 'breath';
      const prePausalFactor = nextIsPause ? (type === 'hesitation' ? 1.38 : 1.24) : 1.0;
      const parenSpeed = ph.inParenthetical ? this.parentheticalSpeedMul : 1.0;
      const rhythmJitter = 1 + (sentenceRhythm - 0.5) * 0.08 * Math.sin(speechIdx * 1.7);

      let dur = ph.intrinsicDurationMs *
        (ph.syllableStressFactor || 1.0) *
        (ph.polysyllabicFactor || 1.0) *
        (1 + Math.max(-0.15, emphasisDelta * 0.25)) *
        prePausalFactor *
        rhythmJitter /
        (speed * rhythmTempoScale * parenSpeed);

      if (type === 'hesitation' && progress > 0.72) dur *= 1.18;
      if (type === 'heading') dur *= 1.10;
      dur = Math.max(26, Math.min(420, dur));

      // 6. Speaking energy control
      let targetEnergy = (0.55 + energyParam * 0.45) * (0.85 + Math.max(-0.2, emphasisDelta * 0.35));
      if (type === 'exclamation') targetEnergy *= (1.06 + 0.03 * exclLevel);
      if (type === 'hesitation' && progress > 0.75) targetEnergy *= 0.85;
      if (ph.inParenthetical) targetEnergy *= 0.86;
      targetEnergy = Math.max(0.25, Math.min(1.25, targetEnergy));

      return {
        ...ph,
        targetDurationMs: Math.round(dur),
        targetF0Hz: Math.round(targetF0 * 10) / 10,
        targetEnergy: Math.round(targetEnergy * 1000) / 1000
      };
    });

    // 7. Pitch-contour smoothing (3-point weighted moving average across voiced units)
    for (let i = 1; i < planned.length - 1; i++) {
      if (planned[i].voiced && planned[i - 1].voiced && planned[i + 1].voiced) {
        planned[i].targetF0Hz = Math.round(
          (planned[i - 1].targetF0Hz * 0.2 + planned[i].targetF0Hz * 0.6 + planned[i + 1].targetF0Hz * 0.2) * 10
        ) / 10;
      }
    }

    return planned;
  }

  _clamp01(v, fallback) {
    if (!Number.isFinite(v)) return fallback;
    return Math.max(0, Math.min(1, v));
  }
}
