/**
 * ArixUnit Engine — Viterbi Dynamic-Programming Unit Selector
 * Selects the minimum-cost sequence of acoustic units from the active voice's
 * unit inventory (either imported CMU ARCTIC corpus units or built-in acoustic unit bank).
 */

import { computeTargetCost } from './target-cost.js';
import { computeJoinCost } from './join-cost.js';

export class UnitSelector {
  constructor(unitIndex) {
    this.unitIndex = unitIndex || { units: {} };
  }

  setUnitIndex(unitIndex) {
    this.unitIndex = unitIndex || { units: {} };
  }

  selectSequence(plannedPhonemes) {
    if (!plannedPhonemes || plannedPhonemes.length === 0) return [];

    // Build candidate lattice per target step
    const lattice = plannedPhonemes.map(target => {
      if (target.type === 'silence' || target.type === 'breath') {
        return [{
          uid: `sil_${target.phoneme}_${target.targetDurationMs}`,
          phoneme: target.phoneme,
          isSilence: target.type === 'silence',
          isBreath: target.type === 'breath',
          durationMs: target.targetDurationMs,
          f0Hz: target.targetF0Hz || 0,
          energy: target.targetEnergy || 0,
          f1: 0, f2: 0, f3: 0
        }];
      }
      const pool = this.unitIndex.units?.[target.phoneme] || this.unitIndex.units?.AH || [];
      if (pool.length === 0) {
        return [{
          uid: `fallback_${target.phoneme}`,
          phoneme: target.phoneme,
          durationMs: target.targetDurationMs,
          f0Hz: target.targetF0Hz,
          energy: target.targetEnergy,
          f1: target.spec?.f1 || 500,
          f2: target.spec?.f2 || 1200,
          f3: target.spec?.f3 || 2400,
          sourceType: 'built-in-unit-bank'
        }];
      }
      // Beam prune to top 6 candidates by target cost for fast real-time Viterbi
      return pool
        .map(c => ({ candidate: c, tCost: computeTargetCost(target, c) }))
        .sort((a, b) => a.tCost - b.tCost)
        .slice(0, 6)
        .map(x => ({ ...x.candidate, _targetCost: x.tCost }));
    });

    // Viterbi forward pass
    const dp = lattice.map(cands => new Float64Array(cands.length).fill(Infinity));
    const back = lattice.map(cands => new Int32Array(cands.length).fill(-1));

    for (let j = 0; j < lattice[0].length; j++) {
      dp[0][j] = lattice[0][j]._targetCost || 0;
    }

    for (let t = 1; t < lattice.length; t++) {
      const prevCands = lattice[t - 1];
      const currCands = lattice[t];
      for (let j = 0; j < currCands.length; j++) {
        const tCost = currCands[j]._targetCost || 0;
        let bestCost = Infinity;
        let bestPrev = 0;
        for (let i = 0; i < prevCands.length; i++) {
          const jCost = (prevCands[i].isSilence || currCands[j].isSilence)
            ? 0
            : computeJoinCost(prevCands[i], currCands[j]);
          const total = dp[t - 1][i] + tCost + jCost;
          if (total < bestCost) {
            bestCost = total;
            bestPrev = i;
          }
        }
        dp[t][j] = bestCost;
        back[t][j] = bestPrev;
      }
    }

    // Backtrack optimal path
    const lastIdx = lattice.length - 1;
    let bestEnd = 0;
    let bestEndCost = Infinity;
    for (let j = 0; j < lattice[lastIdx].length; j++) {
      if (dp[lastIdx][j] < bestEndCost) {
        bestEndCost = dp[lastIdx][j];
        bestEnd = j;
      }
    }

    const selected = new Array(lattice.length);
    let curr = bestEnd;
    for (let t = lastIdx; t >= 0; t--) {
      selected[t] = {
        target: plannedPhonemes[t],
        unit: lattice[t][curr]
      };
      curr = back[t][curr];
    }

    return selected;
  }
}
