/**
 * ArixUnit Engine — Acoustic Unit Renderer & Overlap-Add Concatenator
 * Renders each selected unit either by slicing imported human CMU ARCTIC WAV PCM
 * OR from the deterministic Klatt-cascade acoustic unit bank (calibrated to the
 * speaker's vocal tract scale, spectral tilt, breathiness, and F0 contour),
 * then joins units with smooth raised-cosine crossfades and formant coarticulation.
 */

function createDeterministicRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

class FormantResonator {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.y1 = 0;
    this.y2 = 0;
    this.a0 = 1;
    this.b1 = 0;
    this.b2 = 0;
  }

  setParams(freq, bw) {
    const f = Math.max(60, Math.min(this.sr * 0.45, freq));
    const b = Math.max(30, Math.min(2400, bw));
    const r = Math.exp(-Math.PI * b / this.sr);
    this.b2 = -r * r;
    this.b1 = 2 * r * Math.cos(2 * Math.PI * f / this.sr);
    this.a0 = 1 - this.b1 - this.b2;
  }

  process(x) {
    const y = this.a0 * x + this.b1 * this.y1 + this.b2 * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

export class Concatenator {
  constructor(options = {}) {
    this.sampleRate = options.sampleRate || 22050;
    this.arpabet = options.arpabet || {};
    this.externalAudioBuffers = new Map(); // utteranceId -> Float32Array PCM
  }

  registerExternalUtterance(utteranceId, pcmFloat32) {
    this.externalAudioBuffers.set(utteranceId, pcmFloat32);
  }

  clearExternalUtterances() {
    this.externalAudioBuffers.clear();
  }

  concatenate(selectedUnits, voiceProfile) {
    if (!selectedUnits || selectedUnits.length === 0) {
      return new Float32Array(Math.floor(this.sampleRate * 0.05));
    }

    const sr = this.sampleRate;
    const crossfadeSamples = Math.floor(sr * 0.012); // 12ms raised-cosine join
    const renderedSegments = [];
    const rng = createDeterministicRng(42071);

    // Persistent vocal-tract resonators for smooth coarticulation across built-in units
    const res1 = new FormantResonator(sr);
    const res2 = new FormantResonator(sr);
    const res3 = new FormantResonator(sr);
    const fricRes = new FormantResonator(sr);
    let glottalPhase = 0;
    let tiltPrev = 0;

    for (let i = 0; i < selectedUnits.length; i++) {
      const { target, unit } = selectedUnits[i];
      const nextTarget = i < selectedUnits.length - 1 ? selectedUnits[i + 1].target : null;
      const prevTarget = i > 0 ? selectedUnits[i - 1].target : null;

      // 1. If unit comes from an imported CMU ARCTIC WAV recording, slice exact human PCM
      if (
        unit.sourceType === 'cmu-arctic-wav' &&
        unit.utteranceId &&
        this.externalAudioBuffers.has(unit.utteranceId)
      ) {
        const buf = this.externalAudioBuffers.get(unit.utteranceId);
        const start = Math.max(0, Math.floor(unit.startSec * sr));
        const end = Math.min(buf.length, Math.floor(unit.endSec * sr));
        const slice = buf.slice(start, Math.max(start + 32, end));
        const energyScale = target.targetEnergy || 0.8;
        for (let k = 0; k < slice.length; k++) slice[k] *= energyScale;
        renderedSegments.push(slice);
        continue;
      }

      // 2. Silence or breath gap
      const durSamples = Math.max(64, Math.round((target.targetDurationMs / 1000) * sr));
      if (target.type === 'silence') {
        renderedSegments.push(new Float32Array(durSamples));
        continue;
      }
      if (target.type === 'breath') {
        const out = new Float32Array(durSamples);
        fricRes.setParams(1450, 1200);
        for (let n = 0; n < durSamples; n++) {
          const env = Math.sin((n / durSamples) * Math.PI);
          out[n] = fricRes.process(rng()) * env * 0.045;
        }
        renderedSegments.push(out);
        continue;
      }

      // 3. Built-in deterministic acoustic unit synthesis (Klatt cascade + glottal pulse + frication)
      const spec = target.spec || this.arpabet[target.phoneme] || {};
      const vtScale = voiceProfile.vocalTractScale || 1.0;
      const breathiness = voiceProfile.breathiness ?? 0.08;
      const spectralTilt = voiceProfile.spectralTilt ?? -0.15;

      const f1Start = (spec.f1 || 500) * vtScale;
      const f2Start = (spec.f2 || 1300) * vtScale;
      const f3Start = (spec.f3 || 2400) * vtScale;
      const f1End = (spec.f1End || spec.f1 || 500) * vtScale;
      const f2End = (spec.f2End || spec.f2 || 1300) * vtScale;
      const f3End = (spec.f3End || spec.f3 || 2400) * vtScale;

      // Coarticulation blend toward neighboring phoneme formants at edges
      const nextF1 = (nextTarget?.spec?.f1 ? nextTarget.spec.f1 * vtScale : f1End);
      const nextF2 = (nextTarget?.spec?.f2 ? nextTarget.spec.f2 * vtScale : f2End);
      const prevF1 = (prevTarget?.spec?.f1 ? prevTarget.spec.f1 * vtScale : f1Start);
      const prevF2 = (prevTarget?.spec?.f2 ? prevTarget.spec.f2 * vtScale : f2Start);

      const f0Start = prevTarget?.voiced ? (prevTarget.targetF0Hz * 0.35 + target.targetF0Hz * 0.65) : target.targetF0Hz;
      const f0End = nextTarget?.voiced ? (nextTarget.targetF0Hz * 0.35 + target.targetF0Hz * 0.65) : target.targetF0Hz;
      const gain = (spec.gain || 0.8) * (target.targetEnergy || 0.8);

      const out = new Float32Array(durSamples);
      const isStop = target.type === 'stop';
      const isFric = target.type === 'fricative' || target.type === 'affricate';
      const burstStart = Math.floor(durSamples * 0.62);

      for (let n = 0; n < durSamples; n++) {
        const t = n / durSamples;

        // Smooth formant interpolation with edge coarticulation
        let f1 = f1Start + (f1End - f1Start) * t;
        let f2 = f2Start + (f2End - f2Start) * t;
        const f3 = f3Start + (f3End - f3Start) * t;

        if (t < 0.18) {
          const w = (0.18 - t) / 0.18 * 0.32;
          f1 = f1 * (1 - w) + prevF1 * w;
          f2 = f2 * (1 - w) + prevF2 * w;
        } else if (t > 0.82) {
          const w = (t - 0.82) / 0.18 * 0.32;
          f1 = f1 * (1 - w) + nextF1 * w;
          f2 = f2 * (1 - w) + nextF2 * w;
        }

        // Update resonators every 16 samples for speed & stability
        if ((n & 15) === 0) {
          res1.setParams(f1, spec.bw1 || 90);
          res2.setParams(f2, spec.bw2 || 120);
          res3.setParams(f3, spec.bw3 || 180);
          if (isFric || isStop) {
            fricRes.setParams(spec.fricFreq || spec.burstFreq || 3200, spec.fricBw || 1200);
          }
        }

        // Glottal source (Liljencrants-Fant inspired smooth asymmetric pulse)
        let voicedSignal = 0;
        if (target.voiced) {
          const f0 = Math.max(55, f0Start + (f0End - f0Start) * t);
          glottalPhase += f0 / sr;
          if (glottalPhase >= 1.0) glottalPhase -= 1.0;

          // Asymmetric glottal pulse (open phase 0..0.62, sharp return 0.62..0.72)
          let glottal = 0;
          if (glottalPhase < 0.62) {
            const u = glottalPhase / 0.62;
            glottal = Math.sin(Math.PI * u) * (1 - 0.25 * u);
          } else if (glottalPhase < 0.74) {
            const u = (glottalPhase - 0.62) / 0.12;
            glottal = -0.38 * Math.sin(Math.PI * u);
          }

          // First-order spectral tilt (radiation + glottal roll-off)
          const tilted = glottal + spectralTilt * tiltPrev;
          tiltPrev = glottal;

          const excitation = tilted + rng() * breathiness * 0.18;
          // Cascade vocal tract filtering
          const v1 = res1.process(excitation);
          const v2 = res2.process(v1);
          voicedSignal = res3.process(v2) * 0.65 + v1 * 0.35;
        }

        // Noise / frication / plosive burst excitation
        let noiseSignal = 0;
        if (isFric) {
          const fEnv = Math.sin(Math.PI * Math.min(1, t * 1.15));
          noiseSignal = fricRes.process(rng()) * fEnv * (target.voiced ? 0.35 : 0.72);
        } else if (isStop) {
          if (n < burstStart) {
            voicedSignal *= target.voiced ? 0.22 : 0.0;
          } else {
            const bt = (n - burstStart) / Math.max(1, durSamples - burstStart);
            const burstEnv = Math.exp(-bt * 4.5);
            noiseSignal = fricRes.process(rng()) * burstEnv * (spec.burstGain || 0.45);
          }
        }

        // Smooth unit amplitude envelope
        let ampEnv = 1.0;
        const attack = Math.min(120, Math.floor(durSamples * 0.12));
        const release = Math.min(120, Math.floor(durSamples * 0.14));
        if (n < attack) ampEnv = 0.5 - 0.5 * Math.cos((n / attack) * Math.PI);
        else if (n > durSamples - release) ampEnv = 0.5 - 0.5 * Math.cos(((durSamples - n) / release) * Math.PI);

        out[n] = (voicedSignal + noiseSignal) * gain * ampEnv;
      }

      renderedSegments.push(out);
    }

    return this._overlapAddSegments(renderedSegments, crossfadeSamples);
  }

  _overlapAddSegments(segments, fadeSamples) {
    if (segments.length === 1) return segments[0];
    let totalLen = segments[0].length;
    for (let i = 1; i < segments.length; i++) {
      const ov = Math.min(fadeSamples, Math.floor(segments[i - 1].length / 3), Math.floor(segments[i].length / 3));
      totalLen += segments[i].length - ov;
    }

    const out = new Float32Array(totalLen);
    out.set(segments[0], 0);
    let cursor = segments[0].length;

    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      const ov = Math.min(fadeSamples, Math.floor(cursor / 2), Math.floor(seg.length / 3));
      const startPos = cursor - ov;

      for (let k = 0; k < ov; k++) {
        const w = 0.5 - 0.5 * Math.cos((k / Math.max(1, ov)) * Math.PI);
        out[startPos + k] = out[startPos + k] * (1 - w) + seg[k] * w;
      }
      out.set(seg.subarray(ov), startPos + ov);
      cursor = startPos + seg.length;
    }

    return out;
  }
}
