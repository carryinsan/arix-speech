/**
 * ArixAudio — Audio Mixer, Segment Merger & Resampler
 * Merges multi-sentence ArixStage audio segments with silence gaps,
 * computes exact segment timestamps for sentence highlighting,
 * handles mono/stereo channel conversion, and resamples PCM to target output rate.
 */

export function mergeSegments(segments, sampleRate, gapMs = 180) {
  if (!segments || segments.length === 0) {
    return { pcm: new Float32Array(0), timeline: [], durationSec: 0 };
  }

  const gapSamples = Math.max(0, Math.round((gapMs / 1000) * sampleRate));
  let totalLen = 0;
  segments.forEach((seg, idx) => {
    totalLen += seg.pcm.length;
    if (idx < segments.length - 1) totalLen += Math.round(((seg.postGapMs ?? gapMs) / 1000) * sampleRate);
  });

  const merged = new Float32Array(totalLen);
  const timeline = [];
  let cursor = 0;

  segments.forEach((seg, idx) => {
    const startSec = cursor / sampleRate;
    merged.set(seg.pcm, cursor);
    cursor += seg.pcm.length;
    const endSec = cursor / sampleRate;

    timeline.push({
      id: seg.id,
      index: seg.index,
      text: seg.text,
      presetId: seg.presetId,
      voiceId: seg.voiceId,
      startSec,
      endSec,
      durationSec: endSec - startSec
    });

    if (idx < segments.length - 1) {
      const customGap = seg.postGapMs !== undefined
        ? Math.round((seg.postGapMs / 1000) * sampleRate)
        : gapSamples;
      cursor += customGap;
    }
  });

  return {
    pcm: merged,
    timeline,
    durationSec: merged.length / sampleRate
  };
}

export function resamplePcm(pcm, fromRate, toRate) {
  if (!pcm || pcm.length === 0 || fromRate === toRate) {
    return new Float32Array(pcm || 0);
  }
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.round(pcm.length / ratio));
  const out = new Float32Array(outLen);

  for (let i = 0; i < outLen; i++) {
    const srcPos = i * ratio;
    const i0 = Math.floor(srcPos);
    const i1 = Math.min(pcm.length - 1, i0 + 1);
    const frac = srcPos - i0;
    out[i] = pcm[i0] * (1 - frac) + pcm[i1] * frac;
  }
  return out;
}

export function toChannelLayout(monoPcm, channels = 1) {
  if (channels === 1) return [monoPcm];
  // Stereo dual-mono with subtle micro-width (safe for mono fold-down)
  const left = new Float32Array(monoPcm);
  const right = new Float32Array(monoPcm);
  return [left, right];
}
