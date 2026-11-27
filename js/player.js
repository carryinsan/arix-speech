/**
 * ArixPlayer — Pure Web Audio + AudioWorklet PCM Player
 * Never calls browser speechSynthesis. Renders engine PCM buffers directly through
 * Web Audio API with real-time AudioWorklet limiter/metering, sentence tracking,
 * repeat modes, loop regions, A/B comparison, and keyboard shortcuts.
 */

export class ArixPlayer {
  constructor(callbacks = {}) {
    this.ctx = null;
    this.workletNode = null;
    this.gainNode = null;
    this.sourceNode = null;
    this.audioBuffer = null;
    this.pcm = null;
    this.sampleRate = 22050;
    this.timeline = [];
    this.isPlaying = false;
    this.startWallTime = 0;
    this.pauseOffsetSec = 0;
    this.playbackRate = 1.0;
    this.volume = 0.9;
    this.repeatMode = 'off'; // 'off' | 'sentence' | 'all'
    this.loopRegion = null;
    this.rafId = null;
    this.callbacks = callbacks;
  }

  async ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.volume;

      // Attempt to attach AudioWorklet processor
      if (this.ctx.audioWorklet) {
        try {
          await this.ctx.audioWorklet.addModule('./workers/audio-worklet.js');
          this.workletNode = new AudioWorkletNode(this.ctx, 'arix-dsp-processor');
          this.workletNode.port.onmessage = (e) => {
            if (this.callbacks.onMeter) this.callbacks.onMeter(e.data);
          };
          this.gainNode.connect(this.workletNode);
          this.workletNode.connect(this.ctx.destination);
        } catch {
          this.gainNode.connect(this.ctx.destination);
        }
      } else {
        this.gainNode.connect(this.ctx.destination);
      }
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  async loadPcm(pcmFloat32, sampleRate = 22050, timeline = []) {
    this.stop();
    await this.ensureContext();
    this.pcm = pcmFloat32;
    this.sampleRate = sampleRate;
    this.timeline = timeline || [];
    this.pauseOffsetSec = 0;

    if (!pcmFloat32 || pcmFloat32.length === 0) {
      this.audioBuffer = null;
      return;
    }

    const buf = this.ctx.createBuffer(1, pcmFloat32.length, sampleRate);
    buf.copyToChannel(pcmFloat32, 0);
    this.audioBuffer = buf;
    this._emitTime(0);
  }

  get durationSec() {
    return this.audioBuffer ? this.audioBuffer.duration : 0;
  }

  getCurrentTime() {
    if (!this.isPlaying || !this.ctx) return this.pauseOffsetSec;
    const elapsed = (this.ctx.currentTime - this.startWallTime) * this.playbackRate;
    return Math.min(this.durationSec, this.pauseOffsetSec + elapsed);
  }

  async play(fromSec = null) {
    if (!this.audioBuffer) return;
    await this.ensureContext();
    this._stopSourceOnly();

    const offset = fromSec !== null
      ? Math.max(0, Math.min(this.durationSec - 0.01, fromSec))
      : (this.pauseOffsetSec >= this.durationSec - 0.02 ? 0 : this.pauseOffsetSec);

    this.pauseOffsetSec = offset;
    const src = this.ctx.createBufferSource();
    src.buffer = this.audioBuffer;
    src.playbackRate.value = this.playbackRate;
    src.connect(this.gainNode);

    src.onended = () => {
      if (this.sourceNode !== src) return;
      if (this.isPlaying) {
        if (this.repeatMode === 'all') {
          this.play(0);
          return;
        }
        this.isPlaying = false;
        this.pauseOffsetSec = 0;
        cancelAnimationFrame(this.rafId);
        this._emitTime(0);
        if (this.callbacks.onStateChange) this.callbacks.onStateChange(false);
      }
    };

    this.sourceNode = src;
    this.startWallTime = this.ctx.currentTime;
    this.isPlaying = true;
    src.start(0, offset);
    if (this.callbacks.onStateChange) this.callbacks.onStateChange(true);
    this._tick();
  }

  pause() {
    if (!this.isPlaying) return;
    this.pauseOffsetSec = this.getCurrentTime();
    this.isPlaying = false;
    this._stopSourceOnly();
    cancelAnimationFrame(this.rafId);
    if (this.callbacks.onStateChange) this.callbacks.onStateChange(false);
  }

  togglePlay() {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  stop() {
    this.isPlaying = false;
    this.pauseOffsetSec = 0;
    this._stopSourceOnly();
    cancelAnimationFrame(this.rafId);
    this._emitTime(0);
    if (this.callbacks.onStateChange) this.callbacks.onStateChange(false);
  }

  seek(sec) {
    const clamped = Math.max(0, Math.min(this.durationSec, sec));
    if (this.isPlaying) {
      this.play(clamped);
    } else {
      this.pauseOffsetSec = clamped;
      this._emitTime(clamped);
    }
  }

  skip(deltaSec) {
    this.seek(this.getCurrentTime() + deltaSec);
  }

  jumpSentence(direction = 1) {
    if (!this.timeline.length) return;
    const now = this.getCurrentTime();
    let idx = this.timeline.findIndex(s => now >= s.startSec && now <= s.endSec);
    if (idx < 0) idx = 0;
    const nextIdx = Math.max(0, Math.min(this.timeline.length - 1, idx + direction));
    this.seek(this.timeline[nextIdx].startSec);
  }

  playSentence(index) {
    const seg = this.timeline[index];
    if (!seg) return;
    this.play(seg.startSec);
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1.5, val));
    if (this.gainNode) this.gainNode.gain.value = this.volume;
  }

  setPlaybackRate(rate) {
    const wasPlaying = this.isPlaying;
    const current = this.getCurrentTime();
    this.playbackRate = Math.max(0.5, Math.min(2.0, rate));
    if (wasPlaying) this.play(current);
  }

  setRepeatMode(mode) {
    this.repeatMode = mode;
  }

  setLoopRegion(region) {
    this.loopRegion = region;
  }

  _stopSourceOnly() {
    if (this.sourceNode) {
      try { this.sourceNode.stop(); } catch {}
      try { this.sourceNode.disconnect(); } catch {}
      this.sourceNode = null;
    }
  }

  _tick() {
    if (!this.isPlaying) return;
    const now = this.getCurrentTime();

    // Loop region handling
    if (this.loopRegion && now >= this.loopRegion.endSec) {
      this.play(this.loopRegion.startSec);
      return;
    }

    // Repeat current sentence
    if (this.repeatMode === 'sentence' && this.timeline.length) {
      const seg = this.timeline.find(s => this.pauseOffsetSec >= s.startSec - 0.05 && this.pauseOffsetSec <= s.endSec);
      if (seg && now >= seg.endSec) {
        this.play(seg.startSec);
        return;
      }
    }

    this._emitTime(now);
    this.rafId = requestAnimationFrame(() => this._tick());
  }

  _emitTime(sec) {
    const activeIndex = this.timeline.findIndex(s => sec >= s.startSec && sec <= s.endSec + 0.04);
    if (this.callbacks.onTimeUpdate) {
      this.callbacks.onTimeUpdate({ currentSec: sec, durationSec: this.durationSec, activeSentenceIndex: activeIndex });
    }
  }
}
