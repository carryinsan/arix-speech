/**
 * ArixUnit Engine — Target Cost Calculator
 * Scores how closely a candidate inventory unit matches the prosody target
 * (phoneme identity, stress, position in word, F0 pitch, duration, energy, diphone context).
 */

export const DEFAULT_TARGET_WEIGHTS = {
  stress: 1.4,
  position: 1.0,
  f0: 2.2,
  duration: 1.6,
  energy: 0.9,
  leftContext: 1.5,
  rightContext: 1.5
};

export function computeTargetCost(target, candidate, weights = DEFAULT_TARGET_WEIGHTS) {
  if (!candidate || candidate.phoneme !== target.phoneme) return 1000;
  let cost = 0;

  // Stress match
  const tStress = target.stress > 0 ? 1 : 0;
  const cStress = candidate.stress > 0 ? 1 : 0;
  if (tStress !== cStress) cost += weights.stress;

  // Word position match
  if (target.position && candidate.position && target.position !== candidate.position) {
    cost += weights.position;
  }

  // F0 distance (log-semitone difference)
  if (target.voiced && target.targetF0Hz > 0 && candidate.f0Hz > 0) {
    const semitones = Math.abs(12 * Math.log2(target.targetF0Hz / candidate.f0Hz));
    cost += weights.f0 * Math.min(2.0, semitones / 6.0);
  }

  // Duration ratio distance
  if (target.targetDurationMs > 0 && candidate.durationMs > 0) {
    const durRatio = Math.abs(Math.log(target.targetDurationMs / candidate.durationMs));
    cost += weights.duration * Math.min(2.0, durRatio);
  }

  // Energy distance
  if (Number.isFinite(target.targetEnergy) && Number.isFinite(candidate.energy)) {
    cost += weights.energy * Math.abs(target.targetEnergy - candidate.energy);
  }

  // Diphone context bonus/penalty (active when external CMU ARCTIC corpus provides context tags)
  if (candidate.leftContext && target.leftContext && candidate.leftContext !== target.leftContext) {
    cost += weights.leftContext;
  }
  if (candidate.rightContext && target.rightContext && candidate.rightContext !== target.rightContext) {
    cost += weights.rightContext;
  }

  return cost;
}
