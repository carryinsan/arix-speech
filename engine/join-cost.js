/**
 * ArixUnit Engine — Join Cost Calculator
 * Evaluates spectral/formant continuity (F1/F2/F3), F0 continuity, energy jump,
 * and contiguous-utterance bonus (zero join cost when two corpus units are naturally adjacent).
 */

export const DEFAULT_JOIN_WEIGHTS = {
  spectral: 1.8,
  f0: 1.6,
  energy: 1.0
};

export function computeJoinCost(prevCandidate, nextCandidate, weights = DEFAULT_JOIN_WEIGHTS) {
  if (!prevCandidate || !nextCandidate) return 0;

  // Naturally consecutive units from the same recorded utterance have zero join cost
  if (
    prevCandidate.utteranceId &&
    prevCandidate.utteranceId === nextCandidate.utteranceId &&
    prevCandidate.unitOrder + 1 === nextCandidate.unitOrder
  ) {
    return 0;
  }

  let cost = 0;

  // Spectral continuity via normalized F1/F2/F3 distance
  if (prevCandidate.f1 > 0 && nextCandidate.f1 > 0) {
    const df1 = (prevCandidate.f1 - nextCandidate.f1) / 300;
    const df2 = (prevCandidate.f2 - nextCandidate.f2) / 600;
    const df3 = (prevCandidate.f3 - nextCandidate.f3) / 800;
    const spectralDist = Math.sqrt(df1 * df1 + df2 * df2 + df3 * df3);
    cost += weights.spectral * Math.min(2.5, spectralDist);
  }

  // F0 pitch continuity
  if (prevCandidate.f0Hz > 0 && nextCandidate.f0Hz > 0) {
    const semitones = Math.abs(12 * Math.log2(prevCandidate.f0Hz / nextCandidate.f0Hz));
    cost += weights.f0 * Math.min(2.0, semitones / 6.0);
  }

  // Energy continuity
  if (Number.isFinite(prevCandidate.energy) && Number.isFinite(nextCandidate.energy)) {
    cost += weights.energy * Math.abs(prevCandidate.energy - nextCandidate.energy);
  }

  return cost;
}
