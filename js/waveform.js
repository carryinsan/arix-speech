/**
 * ArixPlayer — High-DPI Canvas Waveform & Region Visualizer
 * Renders PCM peaks, sentence timeline boundaries, loop region highlights,
 * and interactive click-to-seek playhead.
 */

export class WaveformRenderer {
  constructor(canvas, onSeek) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSeek = onSeek;
    this.pcm = null;
    this.durationSec = 0;
    this.timeline = [];
    this.currentTimeSec = 0;
    this.loopRegion = null; // { startSec, endSec }

    this._bindEvents();
    window.addEventListener('resize', () => this.draw());
  }

  _bindEvents() {
    this.canvas.addEventListener('click', (e) => {
      if (!this.durationSec) return;
      const rect = this.canvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      if (typeof this.onSeek === 'function') {
        this.onSeek(ratio * this.durationSec);
      }
    });
  }

  setData(pcm, durationSec, timeline = []) {
    this.pcm = pcm;
    this.durationSec = durationSec || 0;
    this.timeline = timeline || [];
    this.currentTimeSec = 0;
    this.draw();
  }

  setPlayhead(sec) {
    this.currentTimeSec = sec;
    this.draw();
  }

  setLoopRegion(region) {
    this.loopRegion = region;
    this.draw();
  }

  draw() {
    const dpr = window.devicePixelRatio || 1;
    const width = this.canvas.clientWidth || 640;
    const height = this.canvas.clientHeight || 116;
    if (this.canvas.width !== Math.floor(width * dpr) || this.canvas.height !== Math.floor(height * dpr)) {
      this.canvas.width = Math.floor(width * dpr);
      this.canvas.height = Math.floor(height * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#0d1320';
    ctx.fillRect(0, 0, width, height);

    // Center line
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    if (!this.pcm || this.pcm.length === 0 || !this.durationSec) {
      ctx.fillStyle = '#64748b';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Synthesize speech to inspect the PCM waveform & sentence timeline', width / 2, height / 2 + 4);
      ctx.restore();
      return;
    }

    // Loop region highlight
    if (this.loopRegion && this.durationSec > 0) {
      const lx1 = (this.loopRegion.startSec / this.durationSec) * width;
      const lx2 = (this.loopRegion.endSec / this.durationSec) * width;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      ctx.fillRect(lx1, 0, Math.max(2, lx2 - lx1), height);
    }

    // Sentence boundary dividers
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.setLineDash([3, 3]);
    for (const seg of this.timeline) {
      const x = (seg.startSec / this.durationSec) * width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Waveform bars
    const samplesPerPx = Math.max(1, Math.floor(this.pcm.length / width));
    const playX = (this.currentTimeSec / this.durationSec) * width;
    const midY = height / 2;

    for (let x = 0; x < width; x++) {
      const start = x * samplesPerPx;
      let min = 1;
      let max = -1;
      const end = Math.min(this.pcm.length, start + samplesPerPx);
      for (let i = start; i < end; i++) {
        const s = this.pcm[i];
        if (s < min) min = s;
        if (s > max) max = s;
      }
      const ampTop = Math.max(1, max * (midY - 8));
      const ampBot = Math.max(1, -min * (midY - 8));
      ctx.fillStyle = x <= playX ? '#38bdf8' : 'rgba(148, 163, 184, 0.55)';
      ctx.fillRect(x, midY - ampTop, 1, ampTop + ampBot);
    }

    // Playhead cursor
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, height);
    ctx.stroke();

    ctx.restore();
  }
}
