/**
 * ArixDSP — Pitch-Synchronous Overlap-Add (TD-PSOLA)
 * Performs true time-domain pitch shifting without altering speech duration
 * by estimating local pitch periods via autocorrelation, placing pitch marks,
 * windowing pitch periods with Hanning windows, and re-spacing synthesis marks.
 */

export function estimatePitchPeriod(pcm, startIdx, sr, minF0 = 65, maxF0 = 360) {
  const minLag = Math.max(16, Math.floor(sr / maxF0));
  const maxLag = Math.min(Math.floor(sr / minF0), Math.floor((pcm.length - startIdx) / 2));
  if (maxLag <= minLag) return Math.floor(sr / 140);

  const frameSize = Math.min(maxLag, 512);
  let bestLag = Math.floor(sr / 140);
  let bestCorr = -Infinity;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < frameSize; i++) {
      const a = pcm[startIdx + i] || 0;
      const b = pcm[startIdx + i + lag] || 0;
      corr += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB) + 1e-9;
    const score = corr / denom;
    if (score > bestCorr) {
      bestCorr = score;
      bestLag = lag;
    }
  }
  return bestCorr > 0.25 ? bestLag : Math.floor(sr / 140);
}

export function psolaPitchShift(pcm, sampleRate, pitchRatio = 1.0) {
  if (!pcm || pcm.length < 256 || Math.abs(pitchRatio - 1.0) < 0.005) {
    return pcm ? new Float32Array(pcm) : new Float32Array(0);
  }

  const ratio = Math.max(0.5, Math.min(2.0, pitchRatio));
  const len = pcm.length;

  // Step 1: Detect analysis pitch marks
  const marks = [];
  let pos = 0;
  while (pos < len - 128) {
    const period = estimatePitchPeriod(pcm, pos, sampleRate);
    // Snap mark to local energy peak within half period
    let peakIdx = pos;
    let peakVal = -1;
    const searchEnd = Math.min(len - 1, pos + Math.floor(period * 0.5));
    for (let i = pos; i < searchEnd; i++) {
      const v = Math.abs(pcm[i]);
      if (v > peakVal) {
        peakVal = v;
        peakIdx = i;
      }
    }
    marks.push({ index: peakIdx, period });
    pos = Math.max(pos + Math.floor(period * 0.6), peakIdx + period);
  }

  if (marks.length < 3) return new Float32Array(pcm);

  // Step 2: Pitch-synchronous overlap-add at scaled synthesis periods
  const out = new Float32Array(len);
  const weightSum = new Float32Array(len);

  let synthPos = marks[0].index;
  let markIdx = 0;

  while (synthPos < len) {
    // Find nearest analysis mark to current synthesis position
    while (markIdx < marks.length - 1 && marks[markIdx + 1].index < synthPos) {
      markIdx++;
    }
    const mark = marks[markIdx];
    const halfWin = Math.max(32, mark.period);
    const synPeriod = Math.max(24, Math.round(mark.period / ratio));

    for (let offset = -halfWin; offset <= halfWin; offset++) {
      const srcIdx = mark.index + offset;
      const dstIdx = Math.round(synthPos) + offset;
      if (srcIdx >= 0 && srcIdx < len && dstIdx >= 0 && dstIdx < len) {
        const w = 0.5 * (1 + Math.cos((Math.PI * offset) / halfWin));
        out[dstIdx] += pcm[srcIdx] * w;
        weightSum[dstIdx] += w;
      }
    }
    synthPos += synPeriod;
  }

  for (let i = 0; i < len; i++) {
    if (weightSum[i] > 1e-4) {
      out[i] /= weightSum[i];
    } else {
      out[i] = pcm[i];
    }
  }

  return out;
}
