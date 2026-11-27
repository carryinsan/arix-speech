/**
 * ArixPresets — Personality Preset Manager & Deterministic Parameter Mixer
 */

import { DEFAULT_VOICE_PARAMS, interpolatePresets } from '../engine/synthesis-core.js';

export class PresetManager {
  constructor() {
    this.presets = {};
    this.activePresetId = 'warm-human';
    this.currentParams = { ...DEFAULT_VOICE_PARAMS };
  }

  async load() {
    const res = await fetch('./data/preset-profiles/presets.json');
    const data = await res.json();
    this.presets = data.presets || {};
    this.applyPreset('warm-human');
    return this.presets;
  }

  getList() {
    return Object.values(this.presets);
  }

  getPreset(id) {
    return this.presets[id] || null;
  }

  applyPreset(id) {
    const preset = this.presets[id];
    if (!preset) return this.currentParams;
    this.activePresetId = id;
    this.currentParams = {
      ...DEFAULT_VOICE_PARAMS,
      ...preset.params,
      eq: { ...(this.currentParams.eq || { low: 0, mid: 0, high: 0 }) }
    };
    return this.currentParams;
  }

  mixPresets(idA, idB, percentA = 70) {
    const presetA = this.presets[idA];
    const presetB = this.presets[idB];
    if (!presetA || !presetB) return this.currentParams;
    const weightA = Math.max(0, Math.min(100, percentA)) / 100;
    this.activePresetId = `mix:${idA}:${Math.round(percentA)}+${idB}:${Math.round(100 - percentA)}`;
    this.currentParams = {
      ...interpolatePresets(presetA, presetB, weightA),
      eq: { ...(this.currentParams.eq || { low: 0, mid: 0, high: 0 }) }
    };
    return this.currentParams;
  }

  setParam(key, value) {
    if (key.startsWith('eq.')) {
      const band = key.split('.')[1];
      this.currentParams.eq = { ...(this.currentParams.eq || { low: 0, mid: 0, high: 0 }), [band]: value };
    } else {
      this.currentParams[key] = value;
    }
    this.activePresetId = 'custom';
    return this.currentParams;
  }

  exportPresetConfig(name = 'Custom ArixPreset') {
    return {
      schema: 'arixtts-preset-v1',
      name,
      createdAt: new Date().toISOString(),
      params: { ...this.currentParams }
    };
  }
}
