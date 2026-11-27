/**
 * ArixPerformance — Text Analysis Web Worker
 * Runs ArixText normalization and sentence/punctuation tokenization off the main UI thread.
 */

import { TextNormalizer } from '../engine/text-normalizer.js';
import { Tokenizer } from '../engine/tokenizer.js';

let normalizer = null;
let tokenizer = null;

self.onmessage = (event) => {
  const { id, type, payload } = event.data || {};
  try {
    if (type === 'init') {
      normalizer = new TextNormalizer({
        abbreviations: payload.abbreviations || {},
        units: payload.units || {},
        pronounceableAcronyms: payload.pronounceableAcronyms || [],
        emojis: payload.emojis || {}
      });
      tokenizer = new Tokenizer(payload.punctuationRules || {});
      self.postMessage({ id, ok: true });
      return;
    }

    if (type === 'setDictionary') {
      if (normalizer) normalizer.setCustomDictionary(payload.dictionary || {});
      self.postMessage({ id, ok: true });
      return;
    }

    if (type === 'analyze') {
      if (!normalizer || !tokenizer) throw new Error('Text worker not initialized');
      const normalized = normalizer.normalize(payload.text || '');
      const sentences = tokenizer.tokenizeDocument(normalized);
      self.postMessage({ id, ok: true, result: { normalized, sentences } });
      return;
    }

    self.postMessage({ id, ok: false, error: `Unknown message type: ${type}` });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err.message || String(err) });
  }
};
