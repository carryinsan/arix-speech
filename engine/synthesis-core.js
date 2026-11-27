/**
 * ArixVox — Synthesis Core Orchestrator
 * Coordinates ArixText -> ArixLinguist -> ArixProsody -> ArixUnit -> ArixDSP -> ArixAudio
 * with chunked long-text synthesis, cancellation, preset mixing, ArixStage per-sentence
 * delivery, and voice-pack integrity verification.
 */

import { TextNormalizer } from './text-normalizer.js';
import { Tokenizer } from './tokenizer.js';
import { PronunciationEngine } from './pronunciation.js';
import { PhonemeEngine } from './phoneme-engine.js';
import { SyllableEngine } from './syllable-engine.js';
import { StressEngine } from './stress-engine.js';
import { ProsodyEngine } from './prosody-engine.js';
import { UnitSelector } from './unit-selector.js';
import { Concatenator } from './concatenator.js';
import { psolaPitchShift } from './psola.js';
import { wsolaTimeStretch } from './time-stretch.js';
import { applyDspChain } from './audio-dsp.js';
import { mergeSegments } from './audio-mixer.js';

export const DEFAULT_VOICE_PARAMS = {
  pitch: 0.0,
  speed: 1.0,
  warmth: 0.55,
  brightness: 0.55,
  resonance: 0.55,
  energy: 0.60,
  expressiveness: 0.60,
  pauses: 0.50,
  emphasis: 0.55,
  loudness: 0.78,
  intonationRange: 0.58,
  sentenceRhythm: 0.55,
  deEss: 0.35,
  compressor: true,
  normalize: true,
  eq: { low: 0, mid: 0, high: 0 }
};

export function interpolatePresets(presetA, presetB, weightA = 0.7) {
  const wA = Math.max(0, Math.min(1, weightA));
  const wB = 1 - wA;
  const pA = presetA?.params || DEFAULT_VOICE_PARAMS;
  const pB = presetB?.params || DEFAULT_VOICE_PARAMS;
  const mixed = { ...DEFAULT_VOICE_PARAMS };

  const numericKeys = [
    'pitch', 'speed', 'warmth', 'brightness', 'resonance', 'energy',
    'expressiveness', 'pauses', 'emphasis', 'loudness', 'intonationRange', 'sentenceRhythm'
  ];
  for (const key of numericKeys) {
    const vA = Number.isFinite(pA[key]) ? pA[key] : DEFAULT_VOICE_PARAMS[key];
    const vB = Number.isFinite(pB[key]) ? pB[key] : DEFAULT_VOICE_PARAMS[key];
    mixed[key] = Math.round((vA * wA + vB * wB) * 1000) / 1000;
  }
  return mixed;
}

export class ArixSynthesisCore {
  constructor(assets = {}) {
    this.sampleRate = assets.sampleRate || 22050;
    this.arpabet = assets.arpabet || {};
    this.presets = assets.presets || {};
    this.voices = new Map();
    this.unitIndexes = new Map();

    this.normalizer = new TextNormalizer({
      abbreviations: assets.abbreviations || {},
      units: assets.units || {},
      pronounceableAcronyms: assets.pronounceableAcronyms || [],
      emojis: assets.emojis || {}
    });
    this.tokenizer = new Tokenizer(assets.punctuationRules || {});
    this.pronunciation = new PronunciationEngine({
      lexicon: assets.lexicon || {},
      homographs: assets.homographs || {},
      g2pRules: assets.g2pRules || []
    });
    this.phonemeEngine = new PhonemeEngine(this.arpabet);
    this.syllableEngine = new SyllableEngine();
    this.stressEngine = new StressEngine();
    this.prosodyEngine = new ProsodyEngine(assets.punctuationRules || {});
    this.concatenator = new Concatenator({ sampleRate: this.sampleRate, arpabet: this.arpabet });
    this.punctuationRules = assets.punctuationRules || { punctuation: {} };
  }

  registerVoice(voiceProfile, unitIndex) {
    if (!voiceProfile || !voiceProfile.id) throw new Error('Invalid voice profile');
    this.voices.set(voiceProfile.id, voiceProfile);
    if (unitIndex) this.unitIndexes.set(voiceProfile.id, unitIndex);
  }

  setCustomDictionary(dict) {
    this.normalizer.setCustomDictionary(dict);
    this.pronunciation.setCustomDictionary(dict);
  }

  analyzeText(rawText) {
    const normalized = this.normalizer.normalize(rawText);
    const sentences = this.tokenizer.tokenizeDocument(normalized);
    return { normalized, sentences };
  }

  planSentence(sentence, voiceProfile, params = {}) {
    const wordTokens = sentence.tokens.filter(t => t.type === 'word');
    const contextWords = wordTokens.map(w => w.normalized);
    const wordPlans = [];

    let wIdx = 0;
    sentence.tokens.forEach(tok => {
      if (tok.type === 'word') {
        const symbols = this.pronunciation.pronounceWord(tok, contextWords, wIdx++);
        const phonemes = this.phonemeEngine.buildPhonemeSequence(symbols, tok);
        const syllables = this.syllableEngine.syllabify(phonemes);
        wordPlans.push({ ...tok, symbols, phonemes, syllables });
      }
    });

    this.stressEngine.annotateSentenceStress(wordPlans);

    // Flatten tokens back into an ordered phoneme + pause stream
    const stream = [];
    let wpCursor = 0;
    let wordsSinceBreath = 0;

    sentence.tokens.forEach(tok => {
      if (tok.type === 'word') {
        const wp = wordPlans[wpCursor++];
        if (wp && wp.phonemes.length > 0) {
          stream.push(...wp.phonemes);
          wordsSinceBreath++;
          // Insert subtle natural breath gap in long clauses (> 11 words)
          if (wordsSinceBreath >= 12) {
            stream.push(this.phonemeEngine.createSilence(110, true));
            wordsSinceBreath = 0;
          }
        }
      } else if (tok.type === 'pause') {
        stream.push(this.phonemeEngine.createSilence(tok.durationMs, false));
        wordsSinceBreath = 0;
      } else if (tok.type === 'breath') {
        stream.push(this.phonemeEngine.createSilence(tok.durationMs, true));
        wordsSinceBreath = 0;
      } else if (tok.type === 'punct') {
        const rule = this.punctuationRules.punctuation?.[tok.text];
        const pauseMs = tok.pauseMs || rule?.pauseMs || 0;
        if (pauseMs > 0) {
          stream.push(this.phonemeEngine.createSilence(pauseMs, false));
          if (pauseMs >= 160) wordsSinceBreath = 0;
        }
      }
    });

    return this.prosodyEngine.planSentenceProsody(sentence, stream, voiceProfile, params);
  }

  synthesizeSentence(sentence, options = {}) {
    const voiceId = options.voiceId || 'american-male';
    const voiceProfile = this.voices.get(voiceId);
    if (!voiceProfile) throw new Error(`Voice not loaded: ${voiceId}`);

    const unitIndex = this.unitIndexes.get(voiceId) || { units: {} };
    const params = { ...DEFAULT_VOICE_PARAMS, ...(options.params || {}) };

    // 1. Plan phonemes & prosody
    const planned = this.planSentence(sentence, voiceProfile, params);

    // 2. Viterbi unit selection
    const selector = new UnitSelector(unitIndex);
    const selected = selector.selectSequence(planned);

    // 3. Concatenation
    let pcm = this.concatenator.concatenate(selected, voiceProfile);

    // 4. Optional TD-PSOLA pitch polish for external corpus recordings or extreme pitch shifts
    if (voiceProfile.hasExternalCorpus && Math.abs(params.pitch) > 0.1) {
      const pitchRatio = Math.pow(2, params.pitch / 12);
      pcm = psolaPitchShift(pcm, this.sampleRate, pitchRatio);
    }

    // 5. Optional WSOLA time-stretch for external corpus recordings or fine speed scaling
    if (voiceProfile.hasExternalCorpus && Math.abs(params.speed - 1.0) > 0.02) {
      pcm = wsolaTimeStretch(pcm, this.sampleRate, params.speed);
    }

    // 6. Full Audio DSP Chain (Warmth, Brightness, Resonance, EQ, De-esser, Compressor, Limiter, Loudness)
    pcm = applyDspChain(pcm, this.sampleRate, {
      warmth: params.warmth,
      brightness: params.brightness,
      resonance: params.resonance,
      loudness: params.loudness,
      deEss: params.deEss,
      compressor: params.compressor,
      normalize: params.normalize,
      eq: params.eq
    });

    const postGapMs = sentence.isHeading
      ? (this.punctuationRules.headingPauseMs || 520)
      : (this.punctuationRules.punctuation?.[sentence.terminalPunct]?.pauseMs || 260);

    return {
      id: sentence.id,
      index: sentence.index,
      text: sentence.raw,
      sentenceType: sentence.sentenceType,
      voiceId,
      presetId: options.presetId || 'custom',
      pcm,
      sampleRate: this.sampleRate,
      postGapMs,
      plannedPhonemes: planned
    };
  }

  async synthesizeDocument(rawText, options = {}) {
    const { signal, onProgress, sentenceOverrides = {} } = options;
    const { normalized, sentences } = this.analyzeText(rawText);

    if (sentences.length === 0) {
      return {
        normalizedText: '',
        pcm: new Float32Array(0),
        sampleRate: this.sampleRate,
        durationSec: 0,
        timeline: [],
        segments: []
      };
    }

    const segments = [];
    let prevParagraph = sentences[0].paragraphIndex;

    for (let i = 0; i < sentences.length; i++) {
      if (signal?.aborted) {
        throw new Error('Synthesis cancelled');
      }
      const sent = sentences[i];
      const override = sentenceOverrides[sent.id] || sentenceOverrides[i] || {};
      const segVoiceId = override.voiceId || options.voiceId || 'american-male';
      const segParams = {
        ...DEFAULT_VOICE_PARAMS,
        ...(options.params || {}),
        ...(override.params || {})
      };

      const seg = this.synthesizeSentence(sent, {
        voiceId: segVoiceId,
        presetId: override.presetId || options.presetId || 'custom',
        params: segParams
      });

      // Add paragraph transition pause if next sentence starts a new paragraph
      if (i < sentences.length - 1 && sentences[i + 1].paragraphIndex !== sent.paragraphIndex) {
        seg.postGapMs = Math.max(seg.postGapMs, this.punctuationRules.paragraphPauseMs || 580);
      }
      prevParagraph = sent.paragraphIndex;

      segments.push(seg);
      if (typeof onProgress === 'function') {
        onProgress({
          completed: i + 1,
          total: sentences.length,
          segment: seg
        });
      }
      // Yield to event loop between chunks for UI responsiveness
      if (i < sentences.length - 1 && typeof setTimeout === 'function') {
        await new Promise(r => setTimeout(r, 0));
      }
    }

    const merged = mergeSegments(segments, this.sampleRate);
    return {
      normalizedText: normalized,
      pcm: merged.pcm,
      sampleRate: this.sampleRate,
      durationSec: merged.durationSec,
      timeline: merged.timeline,
      segments
    };
  }
}
