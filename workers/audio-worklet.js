/**
 * ArixPerformance — Real-Time AudioWorklet DSP Processor
 * Provides low-latency real-time gain, soft-clipping limiter, and RMS/peak
 * metering during Web Audio playback in ArixPlayer.
 */

class ArixDspProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'gain', defaultValue: 1.0, minValue: 0.0, maxValue: 2.0, automationRate: 'k-rate' },
      { name: 'limiter', defaultValue: 1.0, minValue: 0.0, maxValue: 1.0, automationRate: 'k-rate' }
    ];
  }

  constructor() {
    super();
    this._frameCounter = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !output || input.length === 0) return true;

    const gain = parameters.gain[0];
    const limiterOn = parameters.limiter[0] > 0.5;
    let sumSq = 0;
    let peak = 0;
    let count = 0;

    for (let ch = 0; ch < output.length; ch++) {
      const inCh = input[Math.min(ch, input.length - 1)];
      const outCh = output[ch];
      if (!inCh || !outCh) continue;

      for (let i = 0; i < outCh.length; i++) {
        let s = inCh[i] * gain;
        if (limiterOn && Math.abs(s) > 0.94) {
          s = Math.sign(s) * (0.94 + 0.05 * Math.tanh((Math.abs(s) - 0.94) * 12));
        }
        outCh[i] = s;
        if (ch === 0) {
          sumSq += s * s;
          const a = Math.abs(s);
          if (a > peak) peak = a;
          count++;
        }
      }
    }

    this._frameCounter++;
    if (this._frameCounter >= 6 && count > 0) {
      this._frameCounter = 0;
      this.port.postMessage({
        rms: Math.sqrt(sumSq / count),
        peak
      });
    }
    return true;
  }
}

registerProcessor('arix-dsp-processor', ArixDspProcessor);
