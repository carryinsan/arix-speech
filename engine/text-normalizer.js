/**
 * ArixText — Text Normalizer
 * Deterministic expansion of numbers, currency, dates, times, percentages,
 * math/scientific notation, URLs, emails, abbreviations, acronyms, emojis,
 * custom dictionary entries, and inline pause/emphasis/phoneme directives.
 */

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen'
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const CURRENCIES = {
  '$': { major: 'dollar', minor: 'cent' },
  '₹': { major: 'rupee', minor: 'paisa' },
  '€': { major: 'euro', minor: 'cent' },
  '£': { major: 'pound', minor: 'penny' },
  '¥': { major: 'yen', minor: 'sen' }
};

export function integerToWords(n) {
  if (!Number.isFinite(n)) return String(n);
  if (n < 0) return `minus ${integerToWords(Math.abs(n))}`;
  if (n < 20) return ONES[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const r = n % 10;
    return r ? `${TENS[t]} ${ONES[r]}` : TENS[t];
  }
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const r = n % 100;
    return r ? `${ONES[h]} hundred ${integerToWords(r)}` : `${ONES[h]} hundred`;
  }
  const parts = [];
  let scaleIdx = 0;
  let num = Math.floor(n);
  while (num > 0 && scaleIdx < SCALES.length) {
    const chunk = num % 1000;
    if (chunk > 0) {
      const words = integerToWords(chunk);
      parts.unshift(SCALES[scaleIdx] ? `${words} ${SCALES[scaleIdx]}` : words);
    }
    num = Math.floor(num / 1000);
    scaleIdx++;
  }
  return parts.join(' ');
}

export function ordinalToWords(n) {
  const specials = {
    1: 'first', 2: 'second', 3: 'third', 5: 'fifth', 8: 'eighth',
    9: 'ninth', 12: 'twelfth'
  };
  if (specials[n]) return specials[n];
  const base = integerToWords(n);
  const words = base.split(' ');
  const last = words[words.length - 1];
  const lastSpecial = {
    one: 'first', two: 'second', three: 'third', five: 'fifth',
    eight: 'eighth', nine: 'ninth', twelve: 'twelfth'
  };
  if (lastSpecial[last]) {
    words[words.length - 1] = lastSpecial[last];
  } else if (last.endsWith('y')) {
    words[words.length - 1] = `${last.slice(0, -1)}ieth`;
  } else {
    words[words.length - 1] = `${last}th`;
  }
  return words.join(' ');
}

export function numberToWords(raw) {
  const clean = String(raw).replace(/,/g, '');
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(clean)) {
    const [mantissa, exp] = clean.split(/[eE]/);
    return `${numberToWords(mantissa)} times ten to the power of ${integerToWords(parseInt(exp, 10))}`;
  }
  if (clean.includes('.')) {
    const neg = clean.startsWith('-');
    const unsigned = clean.replace(/^[+-]/, '');
    const [intPart, fracPart] = unsigned.split('.');
    const intWords = integerToWords(parseInt(intPart || '0', 10));
    const fracWords = fracPart.split('').map(d => ONES[parseInt(d, 10)] || d).join(' ');
    return `${neg ? 'minus ' : ''}${intWords} point ${fracWords}`;
  }
  return integerToWords(parseInt(clean, 10));
}

export function yearToWords(year) {
  if (year >= 2000 && year <= 2009) return `two thousand ${year === 2000 ? '' : integerToWords(year - 2000)}`.trim();
  if (year >= 1100 && year <= 2099) {
    const hi = Math.floor(year / 100);
    const lo = year % 100;
    if (lo === 0) return `${integerToWords(hi)} hundred`;
    if (lo < 10) return `${integerToWords(hi)} oh ${integerToWords(lo)}`;
    return `${integerToWords(hi)} ${integerToWords(lo)}`;
  }
  return integerToWords(year);
}

export class TextNormalizer {
  constructor(options = {}) {
    this.abbreviations = options.abbreviations || {};
    this.units = options.units || {};
    this.pronounceableAcronyms = new Set((options.pronounceableAcronyms || []).map(a => a.toUpperCase()));
    this.emojis = options.emojis || {};
    this.customDictionary = options.customDictionary || {};
    this.readEmojis = options.readEmojis !== false;
  }

  setCustomDictionary(dict) {
    this.customDictionary = { ...(dict || {}) };
  }

  normalize(rawText) {
    if (!rawText || typeof rawText !== 'string') return '';
    let text = rawText.replace(/\r\n?/g, '\n');

    // Protect inline directives: [pause:400ms], [breath], [word]{PH ON EM ES}
    const protectedTokens = [];
    const protect = (match) => {
      const key = `__ARIX_DIRECTIVE_${protectedTokens.length}__`;
      protectedTokens.push(match);
      return key;
    };
    text = text.replace(/\[pause:\s*\d+\s*m?s\]/gi, protect);
    text = text.replace(/\[breath\]/gi, protect);
    text = text.replace(/\[([^\]]+)\]\{([^}]+)\}/g, protect);

    // Emojis
    if (this.readEmojis && Object.keys(this.emojis).length > 0) {
      for (const [emoji, label] of Object.entries(this.emojis)) {
        if (text.includes(emoji)) {
          text = text.split(emoji).join(` ${label} `);
        }
      }
    }

    // Emails
    text = text.replace(/\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, (_, user, domain) => {
      const spokenUser = user.replace(/\./g, ' dot ').replace(/_/g, ' underscore ');
      const spokenDomain = domain.replace(/\./g, ' dot ');
      return `${spokenUser} at ${spokenDomain}`;
    });

    // URLs
    text = text.replace(/\bhttps?:\/\/([^\s]+)/gi, (_, rest) => {
      const cleaned = rest.replace(/\/+$/, '');
      return cleaned
        .replace(/^www\./i, '')
        .replace(/\//g, ' slash ')
        .replace(/\./g, ' dot ')
        .replace(/-/g, ' dash ')
        .replace(/\?/g, ' question ');
    });

    // ISO Dates (YYYY-MM-DD)
    text = text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => {
      const monthIdx = parseInt(mo, 10) - 1;
      const day = parseInt(d, 10);
      if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return m;
      return `${MONTHS[monthIdx]} ${ordinalToWords(day)}, ${yearToWords(parseInt(y, 10))}`;
    });

    // Slash Dates (MM/DD/YYYY)
    text = text.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (m, mo, d, y) => {
      const monthIdx = parseInt(mo, 10) - 1;
      const day = parseInt(d, 10);
      if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return m;
      return `${MONTHS[monthIdx]} ${ordinalToWords(day)}, ${yearToWords(parseInt(y, 10))}`;
    });

    // Times (HH:MM AM/PM or 24h)
    text = text.replace(/\b(\d{1,2}):(\d{2})(?:\s*(AM|PM|am|pm))?\b/g, (m, hStr, mStr, mer) => {
      const h = parseInt(hStr, 10);
      const min = parseInt(mStr, 10);
      if (h > 23 || min > 59) return m;
      const hWord = integerToWords(h === 0 ? 12 : (h > 12 && !mer ? h : h));
      let minWord = '';
      if (min === 0) minWord = mer ? '' : "o'clock";
      else if (min < 10) minWord = `oh ${integerToWords(min)}`;
      else minWord = integerToWords(min);
      const merWord = mer ? (mer.toUpperCase() === 'AM' ? 'A M' : 'P M') : '';
      return [hWord, minWord, merWord].filter(Boolean).join(' ');
    });

    // Currency ($1,250.50, ₹500, €42.10, £19)
    text = text.replace(/([$₹€£¥])\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?\b/g, (_, sym, intPart, fracPart) => {
      const cur = CURRENCIES[sym];
      const majorVal = parseInt(intPart.replace(/,/g, ''), 10);
      const majorUnit = majorVal === 1 ? cur.major : `${cur.major}s`;
      let out = `${integerToWords(majorVal)} ${majorUnit}`;
      if (fracPart) {
        const minorVal = parseInt(fracPart.padEnd(2, '0'), 10);
        if (minorVal > 0) {
          const minorUnit = minorVal === 1 ? cur.minor : (cur.minor === 'penny' ? 'pence' : `${cur.minor}s`);
          out += ` and ${integerToWords(minorVal)} ${minorUnit}`;
        }
      }
      return out;
    });

    // Percentages
    text = text.replace(/([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*%/g, (_, num) => `${numberToWords(num)} percent`);

    // Scientific notation
    text = text.replace(/\b([+-]?\d+(?:\.\d+)?[eE][+-]?\d+)\b/g, (_, sci) => numberToWords(sci));

    // Math symbols & formulas
    text = text
      .replace(/(\w)\s*\^\s*(\d+)/g, (_, base, exp) => {
        if (exp === '2') return `${base} squared`;
        if (exp === '3') return `${base} cubed`;
        return `${base} to the power of ${integerToWords(parseInt(exp, 10))}`;
      })
      .replace(/√\s*(\d+(?:\.\d+)?)/g, (_, num) => `square root of ${numberToWords(num)}`)
      .replace(/π/g, ' pi ')
      .replace(/±/g, ' plus or minus ')
      .replace(/≤/g, ' less than or equal to ')
      .replace(/≥/g, ' greater than or equal to ')
      .replace(/≠/g, ' not equal to ')
      .replace(/≈/g, ' approximately equal to ')
      .replace(/×/g, ' times ')
      .replace(/÷/g, ' divided by ')
      .replace(/(?<=\s)\+(?=\s)/g, 'plus')
      .replace(/(?<=\s)=(?=\s)/g, 'equals');

    // Units attached to numbers (e.g., 22kHz, 400ms, 10km)
    if (Object.keys(this.units).length > 0) {
      const unitPattern = Object.keys(this.units).sort((a, b) => b.length - a.length).join('|');
      const unitRegex = new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s*(${unitPattern})\\b`, 'gi');
      text = text.replace(unitRegex, (_, num, unit) => {
        const expanded = this.units[unit.toLowerCase()] || unit;
        return `${numberToWords(num)} ${expanded}`;
      });
    }

    // Abbreviations (Dr., Mr., etc., e.g., vs.)
    if (Object.keys(this.abbreviations).length > 0) {
      const abbrKeys = Object.keys(this.abbreviations)
        .sort((a, b) => b.length - a.length)
        .map(k => k.replace(/\./g, '\\.'));
      const abbrRegex = new RegExp(`\\b(${abbrKeys.join('|')})(?=\\s|$|[,;!?])`, 'gi');
      text = text.replace(abbrRegex, (m) => this.abbreviations[m.toLowerCase()] || m);
    }

    // Ordinals (1st, 2nd, 3rd, 24th)
    text = text.replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, num) => ordinalToWords(parseInt(num, 10)));

    // Plain numbers (decimals and integers)
    text = text.replace(/\b(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\b/g, (m) => {
      const clean = m.replace(/,/g, '');
      if (/^(19|20)\d{2}$/.test(clean)) return yearToWords(parseInt(clean, 10));
      return numberToWords(clean);
    });

    // Acronyms (2-5 uppercase letters that aren't pronounceable words or common emphatic words)
    text = text.replace(/\b([A-Z]{2,5})\b/g, (word) => {
      if (this.pronounceableAcronyms.has(word)) return word;
      // Preserve common all-caps emphatic English words (WAIT, STOP, WOW, YES, NO, HELP)
      const hasVowel = /[AEIOUY]/.test(word);
      if (hasVowel && word.length >= 3 && !['CPU', 'GPU', 'API', 'URL', 'PCM', 'WAV', 'DSP', 'TTS', 'HTML', 'CSS', 'JSON', 'MIDI', 'RGB', 'USB', 'PDF', 'FAQ'].includes(word)) {
        return word;
      }
      if (!hasVowel || ['CPU', 'GPU', 'API', 'URL', 'PCM', 'WAV', 'DSP', 'TTS', 'HTML', 'CSS', 'JSON', 'USB', 'PDF', 'FAQ'].includes(word)) {
        return word.split('').join(' ');
      }
      return word;
    });

    // Custom dictionary word-to-word text replacements (non-phoneme)
    for (const [term, replacement] of Object.entries(this.customDictionary)) {
      if (typeof replacement === 'string' && !replacement.startsWith('/')) {
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        text = text.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), replacement);
      }
    }

    // Restore protected directives
    text = text.replace(/__ARIX_DIRECTIVE_(\d+)__/g, (_, idx) => protectedTokens[Number(idx)]);

    // Collapse excess horizontal whitespace while preserving paragraph breaks
    text = text.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    return text;
  }
}
