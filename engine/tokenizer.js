/**
 * ArixText — Tokenizer & Sentence Classifier
 * Splits text into paragraphs, headings, sentences, dialogue spans,
 * parentheticals, inline emphasis, custom pauses, and punctuation metadata.
 */

const WH_WORDS = new Set([
  'who', 'what', 'where', 'when', 'why', 'how', 'which', 'whose', 'whom'
]);

export class Tokenizer {
  constructor(punctuationRules = {}) {
    this.rules = punctuationRules;
  }

  tokenizeDocument(text) {
    if (!text || !text.trim()) return [];
    const rawParagraphs = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    const sentences = [];
    let sentenceIndex = 0;

    rawParagraphs.forEach((paragraph, paragraphIndex) => {
      const lines = paragraph.split('\n').map(l => l.trim()).filter(Boolean);
      lines.forEach((line) => {
        const isMarkdownHeading = /^#{1,6}\s+/.test(line);
        const cleanLine = line.replace(/^#{1,6}\s+/, '').trim();
        const isAllCapsHeading = cleanLine.length > 2 && cleanLine.length <= 70 &&
          cleanLine === cleanLine.toUpperCase() && /[A-Z]/.test(cleanLine) && !/[.!?]$/.test(cleanLine);

        if (isMarkdownHeading || isAllCapsHeading) {
          sentences.push(this._buildSentence(cleanLine, sentenceIndex++, paragraphIndex, true));
          return;
        }

        const rawSentences = this.splitSentences(cleanLine);
        rawSentences.forEach((rawSentence) => {
          sentences.push(this._buildSentence(rawSentence, sentenceIndex++, paragraphIndex, false));
        });
      });
    });

    return sentences;
  }

  splitSentences(text) {
    // Splits on sentence-ending punctuation including repeated !!!, ?!, ...
    const regex = /[^.!?\u2026]+(?:\.\.\.|[!?]+|\.|(?=$))/g;
    const matches = text.match(regex);
    if (!matches) return [text.trim()].filter(Boolean);
    return matches.map(s => s.trim()).filter(Boolean);
  }

  _buildSentence(raw, index, paragraphIndex, isHeading) {
    const trailingMatch = raw.match(/(\.\.\.|\?!|!\?|!{1,3}|\?+|\.)\s*["'”’)\]]*$/);
    const terminalPunct = trailingMatch ? trailingMatch[1] : (isHeading ? '.' : '.');
    const tokens = this.tokenizeWords(raw);
    const words = tokens.filter(t => t.type === 'word');
    const firstWord = words[0]?.normalized || '';
    const hasDialogue = /["“”]/.test(raw);
    const hasParenthetical = /\([^)]+\)/.test(raw);

    let sentenceType = 'declarative';
    if (isHeading) {
      sentenceType = 'heading';
    } else if (terminalPunct === '...') {
      sentenceType = 'hesitation';
    } else if (terminalPunct === '?!' || terminalPunct === '!?') {
      sentenceType = 'excited-question';
    } else if (terminalPunct.startsWith('!')) {
      sentenceType = 'exclamation';
    } else if (terminalPunct.startsWith('?')) {
      sentenceType = WH_WORDS.has(firstWord) ? 'wh-question' : 'yn-question';
    }

    // Calibrated exclamation intensity (1..3, capped so !!! never forces clipping/shouting)
    const exclamationLevel = terminalPunct.startsWith('!')
      ? Math.min(3, terminalPunct.length)
      : (sentenceType === 'excited-question' ? 2 : 0);

    return {
      id: `sent_${index}`,
      index,
      paragraphIndex,
      raw,
      isHeading,
      sentenceType,
      terminalPunct,
      exclamationLevel,
      hasDialogue,
      hasParenthetical,
      tokens
    };
  }

  tokenizeWords(sentence) {
    const tokens = [];
    // Matches directives, inline phoneme overrides, emphasized words, words, or punctuation
    const pattern = /(\[pause:\s*(\d+)\s*m?s\]|\[breath\]|\[([^\]]+)\]\{([^}]+)\}|\*\*([^*]+)\*\*|\*([^*]+)\*|[A-Za-z]+(?:['’][A-Za-z]+)*|\.\.\.|\?!|!\?|!{1,3}|\?+|[.,;:—–()"“”])/g;
    let inDialogue = false;
    let inParenthetical = false;
    let match;

    while ((match = pattern.exec(sentence)) !== null) {
      const full = match[0];

      if (match[2]) {
        tokens.push({ type: 'pause', durationMs: Math.min(3000, Math.max(40, parseInt(match[2], 10))) });
        continue;
      }
      if (/^\[breath\]$/i.test(full)) {
        tokens.push({ type: 'breath', durationMs: 115 });
        continue;
      }
      if (match[3] && match[4]) {
        tokens.push({
          type: 'word',
          text: match[3],
          normalized: match[3].toLowerCase(),
          phonemeOverride: match[4].trim().split(/\s+/),
          emphasis: 1.0,
          inDialogue,
          inParenthetical
        });
        continue;
      }
      if (match[5] || match[6]) {
        const inner = (match[5] || match[6]).trim();
        const boost = match[5] ? 1.45 : 1.25;
        inner.split(/\s+/).forEach(w => {
          const clean = w.replace(/[^A-Za-z'’]/g, '');
          if (clean) {
            tokens.push({
              type: 'word',
              text: clean,
              normalized: clean.toLowerCase(),
              emphasis: boost,
              inDialogue,
              inParenthetical
            });
          }
        });
        continue;
      }
      if (full === '"' || full === '“' || full === '”') {
        inDialogue = !inDialogue;
        continue;
      }
      if (full === '(') {
        inParenthetical = true;
        tokens.push({ type: 'punct', text: ',', pauseMs: 120 });
        continue;
      }
      if (full === ')') {
        inParenthetical = false;
        tokens.push({ type: 'punct', text: ',', pauseMs: 120 });
        continue;
      }
      if (/^[A-Za-z]/.test(full)) {
        const isAllCaps = full.length >= 2 && full === full.toUpperCase();
        tokens.push({
          type: 'word',
          text: full,
          normalized: full.toLowerCase().replace(/’/g, "'"),
          isAllCaps,
          emphasis: isAllCaps ? 1.32 : 1.0,
          inDialogue,
          inParenthetical
        });
        continue;
      }
      tokens.push({
        type: 'punct',
        text: full
      });
    }

    return tokens;
  }
}
