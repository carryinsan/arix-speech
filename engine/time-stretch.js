/**
 * ArixDSP — WSOLA Time-Scale Modification
 * Changes playback speed (0.65x–1.75x) without altering speaker pitch
 * using Waveform Similarity Overlap-Add with cross-correlation alignment.
 */

export function wsolaTimeStretch(pcm, sampleRate, speedFactor = 1.0) {
  if (!pcm || pcm.length < 512 || Math.abs(speedFactor - 1.0) < 0.005) {
    return pcm ? new Float32Array(pcm) : new Float32Array(0);
  }

  const speed = Math.max(0.5, Math.min(2.2, speedFactor));
  const winLen = Math.max(256, Math.round(sampleRate * 0.028)); // 28ms window
  const synHop = Math.floor(winLen / 2);
  const anaHop = Math.max(32, Math.round(synHop * speed));
  const searchRadius = Math.floor(winLen * 0.25);

  const outLen = Math.max(winLen, Math.round(pcm.length / speed));
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  // Precompute Hanning window
  const hann = new Float32Array(winLen);
  for (let i = 0; i < winLen; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winLen - 1)));
  }

  let anaPos = 0;
  let synPos = 0;
  let lastBestAna = 0;

  while (synPos + winLen < outLen && anaPos + winLen < pcm.length) {
    let bestOffset = 0;
    if (synPos > 0) {
      // Find best waveform overlap match near anaPos
      const refStart = Math.min(pcm.length - synHop - 1, lastBestAna + synHop);
      let bestCorr = -Infinity;
      const minDelta = -Math.min(searchRadius, anaPos);
      const maxDelta = Math.min(searchRadius, pcm.length - winLen - anaPos - 1);

      for (let d = minDelta; d <= maxDelta; d += 2) {
        let corr = 0;
        const candStart = anaPos + d;
        for (let k = 0; k < synHop; k += 2) {
          corr += pcm[refStart + k] * pcm[candStart + k];
        }
        if (corr > bestCorr) {
          bestCorr = corr;
          bestOffset = d;
        }
      }
    }

    const chosenAna = Math.max(0, Math.min(pcm.length - winLen, anaPos + bestOffset));
    lastBestAna = chosenAna;

    for (let i = 0; i < winLen; i++) {
      const w = hann[i];
      out[synPos + i] += pcm[chosenAna + i] * w;
      norm[synPos + i] += w;
    }

    anaPos += anaHop;
    synPos += synHop;
  }

  for (let i = 0; i < outLen; i++) {
    if (norm[i] > 1e-4) out[i] /= norm[i];
  }

  return out;
}
