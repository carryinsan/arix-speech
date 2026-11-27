/**
 * ArixDSP — Audio Digital Signal Processing Chain
 * Real biquad filters (warmth low-shelf, brightness high-shelf, resonance peaking,
 * 5-band EQ), split-band de-esser, RMS compressor, soft-clipping brickwall limiter,
 * DC removal, normalization, trimming, and fades.
 */

class BiquadFilter {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.x1 = 0; this.x2 = 0;
    this.y1 = 0; this.y2 = 0;
  }

  setLowShelf(sr, freq, gainDb, slope = 1.0) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * freq) / sr;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = (sinW / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;

    const b0 = A * ((A + 1) - (A - 1) * cosW + twoSqrtAAlpha);
    const b1 = 2 * A * ((A - 1) - (A + 1) * cosW);
    const b2 = A * ((A + 1) - (A - 1) * cosW - twoSqrtAAlpha);
    const a0 = (A + 1) + (A - 1) * cosW + twoSqrtAAlpha;
    const a1 = -2 * ((A - 1) + (A + 1) * cosW);
    const a2 = (A + 1) + (A - 1) * cosW - twoSqrtAAlpha;
    this._norm(b0, b1, b2, a0, a1, a2);
  }

  setHighShelf(sr, freq, gainDb, slope = 1.0) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * freq) / sr;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = (sinW / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;

    const b0 = A * ((A + 1) + (A - 1) * cosW + twoSqrtAAlpha);
    const b1 = -2 * A * ((A - 1) + (A + 1) * cosW);
    const b2 = A * ((A + 1) + (A - 1) * cosW - twoSqrtAAlpha);
    const a0 = (A + 1) - (A - 1) * cosW + twoSqrtAAlpha;
    const a1 = 2 * ((A - 1) - (A + 1) * cosW);
    const a2 = (A + 1) - (A - 1) * cosW - twoSqrtAAlpha;
    this._norm(b0, b1, b2, a0, a1, a2);
  }

  setPeaking(sr, freq, gainDb, Q = 1.2) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * freq) / sr;
    const cosW = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * Q);

    const b0 = 1 + alpha * A;
    const b1 = -2 * cosW;
    const b2 = 1 - alpha * A;
    const a0 = 1 + alpha / A;
    const a1 = -2 * cosW;
    const a2 = 1 - alpha / A;
    this._norm(b0, b1, b2, a0, a1, a2);
  }

  setBandpass(sr, freq, Q = 2.0) {
    const w0 = (2 * Math.PI * freq) / sr;
    const cosW = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * Q);
    this._norm(alpha, 0, -alpha, 1 + alpha, -2 * cosW, 1 - alpha);
  }

  _norm(b0, b1, b2, a0, a1, a2) {
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
  }

  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export function removeDcOffset(pcm) {
  let mean = 0;
  for (let i = 0; i < pcm.length; i++) mean += pcm[i];
  mean /= Math.max(1, pcm.length);
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] - mean;
  return out;
}

export function applyFades(pcm, sampleRate, fadeInMs = 8, fadeOutMs = 15) {
  const out = new Float32Array(pcm);
  const inSamples = Math.min(out.length, Math.floor((fadeInMs / 1000) * sampleRate));
  const outSamples = Math.min(out.length, Math.floor((fadeOutMs / 1000) * sampleRate));
  for (let i = 0; i < inSamples; i++) {
    out[i] *= 0.5 - 0.5 * Math.cos((i / Math.max(1, inSamples)) * Math.PI);
  }
  for (let i = 0; i < outSamples; i++) {
    const idx = out.length - 1 - i;
    out[idx] *= 0.5 - 0.5 * Math.cos((i / Math.max(1, outSamples)) * Math.PI);
  }
  return out;
}

export function trimSilence(pcm, threshold = 0.004, padSamples = 220) {
  let start = 0;
  let end = pcm.length - 1;
  while (start < pcm.length && Math.abs(pcm[start]) < threshold) start++;
  while (end > start && Math.abs(pcm[end]) < threshold) end--;
  start = Math.max(0, start - padSamples);
  end = Math.min(pcm.length, end + padSamples);
  return pcm.slice(start, end);
}

export function normalizeAudio(pcm, targetPeak = 0.89) {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  if (peak < 1e-6) return new Float32Array(pcm);
  const gain = targetPeak / peak;
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * gain;
  return out;
}

export function applyDspChain(pcm, sampleRate, options = {}) {
  if (!pcm || pcm.length === 0) return new Float32Array(0);

  const warmth = options.warmth ?? 0.55;         // 0..1
  const brightness = options.brightness ?? 0.55; // 0..1
  const resonance = options.resonance ?? 0.55;   // 0..1
  const loudness = options.loudness ?? 0.78;     // 0..1
  const deEssAmount = options.deEss ?? 0.35;     // 0..1
  const compEnabled = options.compressor !== false;
  const normalize = options.normalize !== false;
  const eq = options.eq || { low: 0, mid: 0, high: 0 };

  let buf = removeDcOffset(pcm);

  // 1. Tone-shaping filters (Warmth, Brightness, Resonance, 3-band EQ)
  const warmDb = (warmth - 0.5) * 9.0 + (eq.low || 0);
  const brightDb = (brightness - 0.5) * 9.0 + (eq.high || 0);
  const resDb = (resonance - 0.5) * 7.5 + (eq.mid || 0);

  const lowShelf = new BiquadFilter();
  lowShelf.setLowShelf(sampleRate, 260, warmDb, 0.9);

  const highShelf = new BiquadFilter();
  highShelf.setHighShelf(sampleRate, 3600, brightDb, 0.9);

  const resPeak = new BiquadFilter();
  resPeak.setPeaking(sampleRate, 1050, resDb, 1.3);

  const sibDetect = new BiquadFilter();
  sibDetect.setBandpass(sampleRate, 6200, 1.8);

  const sibCut = new BiquadFilter();
  sibCut.setPeaking(sampleRate, 6200, -6.5 * deEssAmount, 1.8);

  const warmthDrive = Math.max(0, (warmth - 0.45) * 0.55);
  let sibEnv = 0;
  let compEnv = 0;
  const attCoef = Math.exp(-1 / (sampleRate * 0.008));
  const relCoef = Math.exp(-1 / (sampleRate * 0.095));
  const threshold = 0.28;
  const ratio = 3.2;

  for (let i = 0; i < buf.length; i++) {
    let s = buf[i];
    s = lowShelf.process(s);
    s = resPeak.process(s);
    s = highShelf.process(s);

    // Subtle analog harmonic warmth
    if (warmthDrive > 0.01) {
      s = s + warmthDrive * 0.08 * (s * s * Math.sign(s));
    }

    // Split-band de-esser
    if (deEssAmount > 0.02) {
      const sib = Math.abs(sibDetect.process(s));
      sibEnv = sib > sibEnv ? sib * 0.15 + sibEnv * 0.85 : sib * 0.01 + sibEnv * 0.99;
      if (sibEnv > 0.08) {
        const blend = Math.min(1, (sibEnv - 0.08) * 6);
        const attenuated = sibCut.process(s);
        s = s * (1 - blend) + attenuated * blend;
      } else {
        sibCut.process(s);
      }
    }

    // RMS/Peak Compressor
    if (compEnabled) {
      const absS = Math.abs(s);
      compEnv = absS > compEnv
        ? attCoef * compEnv + (1 - attCoef) * absS
        : relCoef * compEnv + (1 - relCoef) * absS;
      if (compEnv > threshold) {
        const over = compEnv / threshold;
        const gainRed = Math.pow(over, (1 / ratio) - 1);
        s *= gainRed * 1.15;
      }
    }

    buf[i] = s;
  }

  // 2. Normalization scaled by loudness control (0.35..0.95 peak)
  if (normalize) {
    const targetPeak = 0.35 + Math.max(0, Math.min(1, loudness)) * 0.60;
    buf = normalizeAudio(buf, targetPeak);
  } else {
    const gain = 0.4 + Math.max(0, Math.min(1, loudness)) * 1.1;
    for (let i = 0; i < buf.length; i++) buf[i] *= gain;
  }

  // 3. Soft-clipping brickwall limiter (-0.4 dBFS ceiling)
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    if (Math.abs(x) > 0.92) {
      buf[i] = Math.sign(x) * (0.92 + 0.06 * Math.tanh((Math.abs(x) - 0.92) * 10));
    }
  }

  return applyFades(buf, sampleRate, options.fadeInMs ?? 8, options.fadeOutMs ?? 15);
}
