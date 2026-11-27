/**
 * ArixTTS — Main Application Controller
 * Connects ArixStudio, ArixStage, ArixPresets, ArixPlayer, ArixExport, ArixMemory,
 * Web Workers (with automatic main-thread fallback), and offline Service Worker.
 */

import { ArixSynthesisCore, DEFAULT_VOICE_PARAMS } from '../engine/synthesis-core.js';
import { trimSilence } from '../engine/audio-dsp.js';
import { Router } from './router.js';
import { ArixStorage } from './storage.js';
import { VoiceLibrary } from './voice-library.js';
import { PresetManager } from './presets.js';
import { WaveformRenderer } from './waveform.js';
import { ArixPlayer } from './player.js';
import { ScriptEditor } from './editor.js';
import { ProjectManager } from './projects.js';
import { ArixExporter } from './exporter.js';

const SAMPLE_SCRIPT = `I have something to tell you.
WAIT!!! Are you seriously telling me we actually won?! This is unbelievable...
Everything is going to be okay. Today is 2026-11-27, and ArixTTS runs 100% locally at 22kHz for $0.00!`;

const SLIDER_DEFS = [
  { key: 'pitch', label: 'Pitch (st)', min: -6, max: 6, step: 0.1, fmt: v => `${v >= 0 ? '+' : ''}${Number(v).toFixed(1)}` },
  { key: 'speed', label: 'Speed', min: 0.65, max: 1.75, step: 0.01, fmt: v => `${Number(v).toFixed(2)}×` },
  { key: 'warmth', label: 'Warmth', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'brightness', label: 'Brightness', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'resonance', label: 'Resonance', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'energy', label: 'Energy', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'expressiveness', label: 'Expressiveness', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'pauses', label: 'Pauses', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'emphasis', label: 'Emphasis', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'loudness', label: 'Loudness', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'intonationRange', label: 'Intonation Range', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` },
  { key: 'sentenceRhythm', label: 'Sentence Rhythm', min: 0, max: 1, step: 0.01, fmt: v => `${Math.round(v * 100)}%` }
];

class ArixApp {
  constructor() {
    this.router = new Router('studio');
    this.storage = new ArixStorage();
    this.voiceLibrary = new VoiceLibrary();
    this.presetManager = new PresetManager();
    this.projects = new ProjectManager(this.storage);
    this.exporter = new ArixExporter();

    this.core = null;
    this.synthWorker = null;
    this.workerReady = false;
    this.workerSeq = 0;
    this.workerPending = new Map();

    this.lastResult = null;
    this.abSnapshot = null; // Stores Take A for A/B playback comparison
    this.customDictionary = {};
    this.activeAbort = null;
    this.isSynthesizing = false;
  }

  async init() {
    this.router.init();
    this._registerServiceWorker();
    await this.storage.init();

    // Load all linguistic and voice data
    const [arpabet, g2p, lexicon, homographs, abbr, emojis, punct] = await Promise.all([
      fetch('./data/phonemes/arpabet.json').then(r => r.json()),
      fetch('./data/pronunciation/g2p-rules.json').then(r => r.json()),
      fetch('./data/dictionaries/core-lexicon.json').then(r => r.json()),
      fetch('./data/dictionaries/homographs.json').then(r => r.json()),
      fetch('./data/language-rules/abbreviations.json').then(r => r.json()),
      fetch('./data/language-rules/emojis.json').then(r => r.json()),
      fetch('./data/language-rules/punctuation-rules.json').then(r => r.json())
    ]);

    await Promise.all([this.voiceLibrary.loadAll(), this.presetManager.load()]);

    this.assets = {
      sampleRate: 22050,
      arpabet: arpabet.phonemes,
      g2pRules: g2p.rules,
      lexicon: lexicon.entries,
      homographs: homographs.homographs,
      abbreviations: abbr.abbreviations,
      units: abbr.units,
      pronounceableAcronyms: abbr.pronounceableAcronyms,
      emojis: emojis.emojis,
      punctuationRules: punct,
      presets: this.presetManager.presets
    };

    // Initialize main-thread core (always available as instant analyzer & worker fallback)
    this.core = new ArixSynthesisCore(this.assets);
    for (const v of this.voiceLibrary.getVoiceList()) {
      this.core.registerVoice(v, this.voiceLibrary.getUnitIndex(v.id));
    }

    // Initialize Synthesis Web Worker (off-thread PCM synthesis)
    await this._initWorker();

    // Restore custom dictionary & autosaved draft
    this.customDictionary = (await this.storage.getSetting('dictionary', {})) || {};
    this._syncDictionary();

    // Setup Waveform & Player
    this.waveform = new WaveformRenderer(document.getElementById('waveform-canvas'), (sec) => {
      this.player.seek(sec);
    });

    this.player = new ArixPlayer({
      onTimeUpdate: ({ currentSec, durationSec, activeSentenceIndex }) => {
        this.waveform.setPlayhead(currentSec);
        document.getElementById('time-current').textContent = this._fmtTime(currentSec);
        document.getElementById('time-total').textContent = this._fmtTime(durationSec);
        this.editor.highlightSentence(activeSentenceIndex);
        this._highlightTimelinePill(activeSentenceIndex);
      },
      onStateChange: (playing) => {
        document.getElementById('btn-play').textContent = playing ? 'Pause' : 'Play';
      },
      onMeter: ({ rms }) => {
        const pct = Math.min(100, Math.round(rms * 240));
        document.getElementById('meter-fill').style.width = `${pct}%`;
      }
    });

    // Setup Script Editor & ArixStage
    this.editor = new ScriptEditor(
      document.getElementById('script-input'),
      document.getElementById('stage-list'),
      {
        onTextChange: () => this._onScriptEdited(),
        onOverridesChange: () => this._autosaveDraft()
      }
    );

    this._buildControlsUi();
    this._renderVoicesUi();
    this._renderPresetsUi();
    this._bindEvents();

    // Load autosaved draft or default showcase script
    const savedDraft = await this.storage.getSetting('autosave_draft', null);
    if (savedDraft?.text) {
      document.getElementById('project-title').value = savedDraft.title || 'My ArixTTS Project';
      this.editor.setText(savedDraft.text);
      if (savedDraft.voiceId) this.voiceLibrary.activeVoiceId = savedDraft.voiceId;
    } else {
      this.editor.setText(SAMPLE_SCRIPT);
    }

    this._renderDictionaryUi();
    await this._renderProjectsUi();
    await this._updateStorageMeter();
    this._updateStatus('Ready · 100% Local Offline Engine');
  }

  async _initWorker() {
    if (typeof Worker === 'undefined') return;
    try {
      this.synthWorker = new Worker('./workers/synthesis-worker.js', { type: 'module' });
      this.synthWorker.onmessage = (e) => {
        const msg = e.data;
        if (msg.type === 'progress') {
          this._updateStatus(`Synthesizing sentence ${msg.completed} of ${msg.total}...`);
          return;
        }
        const pending = this.workerPending.get(msg.id);
        if (pending) {
          this.workerPending.delete(msg.id);
          if (msg.ok) pending.resolve(msg.result);
          else pending.reject(new Error(msg.error));
        }
      };
      this.synthWorker.onerror = () => {
        this.workerReady = false;
      };

      const voicesPayload = this.voiceLibrary.getVoiceList().map(v => ({
        profile: v,
        unitIndex: this.voiceLibrary.getUnitIndex(v.id)
      }));
      await this._callWorker('init', { assets: this.assets, voices: voicesPayload });
      this.workerReady = true;
    } catch {
      this.workerReady = false;
    }
  }

  _callWorker(type, payload) {
    return new Promise((resolve, reject) => {
      const id = ++this.workerSeq;
      this.workerPending.set(id, { resolve, reject });
      this.synthWorker.postMessage({ id, type, payload });
    });
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  _buildControlsUi() {
    const grid = document.getElementById('controls-grid');
    grid.innerHTML = '';
    SLIDER_DEFS.forEach(def => {
      const wrap = document.createElement('div');
      wrap.className = 'slider-field';
      const val = this.presetManager.currentParams[def.key] ?? DEFAULT_VOICE_PARAMS[def.key];
      wrap.innerHTML = `
        <div class="slider-label">
          <span>${def.label}</span>
          <strong id="val-${def.key}">${def.fmt(val)}</strong>
        </div>
        <input type="range" id="ctrl-${def.key}" min="${def.min}" max="${def.max}" step="${def.step}" value="${val}">
      `;
      const input = wrap.querySelector('input');
      input.addEventListener('input', () => {
        const num = parseFloat(input.value);
        this.presetManager.setParam(def.key, num);
        document.getElementById(`val-${def.key}`).textContent = def.fmt(num);
        this._highlightActivePreset();
      });
      grid.appendChild(wrap);
    });
  }

  _syncSlidersFromParams() {
    SLIDER_DEFS.forEach(def => {
      const val = this.presetManager.currentParams[def.key] ?? DEFAULT_VOICE_PARAMS[def.key];
      const input = document.getElementById(`ctrl-${def.key}`);
      const label = document.getElementById(`val-${def.key}`);
      if (input) input.value = val;
      if (label) label.textContent = def.fmt(val);
    });
  }

  _renderVoicesUi() {
    const voices = this.voiceLibrary.getVoiceList();
    const quickSel = document.getElementById('quick-voice-select');
    const importSel = document.getElementById('import-voice-target');
    const grid = document.getElementById('voice-library-grid');

    quickSel.innerHTML = voices.map(v => `<option value="${v.id}" ${v.id === this.voiceLibrary.activeVoiceId ? 'selected' : ''}>${v.name}</option>`).join('');
    importSel.innerHTML = voices.map(v => `<option value="${v.id}">${v.name}</option>`).join('');

    grid.innerHTML = '';
    voices.forEach(v => {
      const card = document.createElement('div');
      card.className = `voice-card ${v.id === this.voiceLibrary.activeVoiceId ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="voice-card-name">${v.name}</div>
        <div class="muted">${v.accent} · ${v.gender} · F0 ${v.baseF0Hz}Hz</div>
        <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
          <span class="badge ${v.integrityVerified ? 'badge-ok' : 'badge-warn'}">${v.integrityVerified ? 'SHA-256 Verified' : 'Unverified'}</span>
          <span class="badge">${v.hasExternalCorpus ? `CMU ARCTIC (${v.importedUtteranceCount} utt)` : `${v.unitCount} Units Ready`}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.voiceLibrary.activeVoiceId = v.id;
        this._renderVoicesUi();
        this._toast(`Selected voice: ${v.name}`);
      });
      grid.appendChild(card);
    });
  }

  _renderPresetsUi() {
    const presets = this.presetManager.getList();
    const grid = document.getElementById('preset-grid');
    const mixA = document.getElementById('mix-preset-a');
    const mixB = document.getElementById('mix-preset-b');

    grid.innerHTML = '';
    presets.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-chip ${p.id === this.presetManager.activePresetId ? 'active' : ''}`;
      btn.dataset.presetId = p.id;
      btn.innerHTML = `<span class="preset-chip-title">${p.name}</span><span class="preset-chip-desc">${p.description}</span>`;
      btn.addEventListener('click', () => {
        this.presetManager.applyPreset(p.id);
        this._syncSlidersFromParams();
        this._highlightActivePreset();
        this._toast(`Applied preset: ${p.name}`);
      });
      grid.appendChild(btn);
    });

    const opts = presets.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
    mixA.innerHTML = opts;
    mixB.innerHTML = opts;
    mixA.value = 'warm-human';
    mixB.value = 'storyteller';
  }

  _highlightActivePreset() {
    document.querySelectorAll('.preset-chip').forEach(el => {
      el.classList.toggle('active', el.dataset.presetId === this.presetManager.activePresetId);
    });
  }

  _onScriptEdited() {
    const text = this.editor.getText();
    const { normalized, sentences } = this.core.analyzeText(text);
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    document.getElementById('editor-stats-text').textContent =
      `${words} words · ${sentences.length} sentences · ${text.length} chars`;
    document.getElementById('normalized-preview').textContent = normalized || '(empty)';
    this.editor.renderStage(
      sentences,
      this.voiceLibrary.getVoiceList(),
      this.presetManager.getList(),
      (idx) => this.player.playSentence(idx)
    );
    this._autosaveDraft();
  }

  async _autosaveDraft() {
    await this.storage.setSetting('autosave_draft', {
      title: document.getElementById('project-title').value,
      text: this.editor.getText(),
      voiceId: this.voiceLibrary.activeVoiceId,
      presetId: this.presetManager.activePresetId
    });
  }

  async synthesizeAndPlay(autoPlay = true) {
    const text = this.editor.getText().trim();
    if (!text) {
      this._toast('Enter some text before synthesizing.');
      return;
    }

    this.isSynthesizing = true;
    document.getElementById('btn-synthesize').disabled = true;
    document.getElementById('btn-cancel').disabled = false;
    this._updateStatus('Synthesizing speech locally...');

    const params = {
      ...this.presetManager.currentParams,
      deEss: document.getElementById('toggle-deess').checked ? 0.45 : 0,
      compressor: document.getElementById('toggle-compressor').checked,
      normalize: document.getElementById('toggle-normalize').checked
    };
    const overrides = this.editor.buildResolvedOverrides(this.presetManager);
    const t0 = performance.now();

    try {
      let result;
      if (this.workerReady) {
        result = await this._callWorker('synthesize', {
          text,
          voiceId: this.voiceLibrary.activeVoiceId,
          presetId: this.presetManager.activePresetId,
          params,
          sentenceOverrides: overrides
        });
      } else {
        this.activeAbort = new AbortController();
        result = await this.core.synthesizeDocument(text, {
          voiceId: this.voiceLibrary.activeVoiceId,
          presetId: this.presetManager.activePresetId,
          params,
          sentenceOverrides: overrides,
          signal: this.activeAbort.signal,
          onProgress: ({ completed, total }) => {
            this._updateStatus(`Synthesizing sentence ${completed} of ${total}...`);
          }
        });
      }

      this.lastResult = result;
      const elapsedMs = Math.round(performance.now() - t0);
      await this.player.loadPcm(result.pcm, result.sampleRate, result.timeline);
      this.waveform.setData(result.pcm, result.durationSec, result.timeline);
      this._renderTimelineStrip(result.timeline);
      this._updateStatus(`Generated ${result.durationSec.toFixed(2)}s PCM in ${elapsedMs}ms · 0 bytes sent to cloud`);

      if (autoPlay) await this.player.play(0);
    } catch (err) {
      this._updateStatus(err.message === 'Synthesis cancelled' ? 'Synthesis cancelled' : `Error: ${err.message}`);
      this._toast(err.message);
    } finally {
      this.isSynthesizing = false;
      document.getElementById('btn-synthesize').disabled = false;
      document.getElementById('btn-cancel').disabled = true;
    }
  }

  _renderTimelineStrip(timeline) {
    const strip = document.getElementById('timeline-strip');
    strip.innerHTML = '';
    (timeline || []).forEach((seg, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'timeline-pill';
      btn.dataset.index = String(idx);
      btn.textContent = `S${idx + 1} (${seg.durationSec.toFixed(1)}s)`;
      btn.title = seg.text;
      btn.addEventListener('click', () => this.player.playSentence(idx));
      strip.appendChild(btn);
    });
  }

  _highlightTimelinePill(index) {
    document.querySelectorAll('.timeline-pill').forEach(el => {
      el.classList.toggle('active', Number(el.dataset.index) === index);
    });
  }

  _syncDictionary() {
    if (this.core) this.core.setCustomDictionary(this.customDictionary);
    if (this.workerReady) {
      this._callWorker('setDictionary', { dictionary: this.customDictionary }).catch(() => {});
    }
  }

  _renderDictionaryUi() {
    const list = document.getElementById('dict-list');
    list.innerHTML = '';
    const entries = Object.entries(this.customDictionary);
    if (entries.length === 0) {
      list.innerHTML = '<div class="muted">No custom overrides yet. Add a word replacement or ARPAbet phonemes (e.g. /EH1 R IH0 K S/).</div>';
      return;
    }
    entries.forEach(([word, val]) => {
      const row = document.createElement('div');
      row.className = 'dict-row';
      row.innerHTML = `<strong>${word}</strong><span class="muted">${val}</span>`;
      const del = document.createElement('button');
      del.className = 'btn btn-sm btn-danger';
      del.textContent = 'Remove';
      del.addEventListener('click', async () => {
        delete this.customDictionary[word];
        await this.storage.setSetting('dictionary', this.customDictionary);
        this._syncDictionary();
        this._renderDictionaryUi();
        this._onScriptEdited();
      });
      row.appendChild(del);
      list.appendChild(row);
    });
  }

  async _renderProjectsUi() {
    const list = await this.projects.list();
    const container = document.getElementById('projects-grid');
    container.innerHTML = '';
    if (list.length === 0) {
      container.innerHTML = '<div class="muted">No saved projects yet. Click "Save Project" in ArixStudio to persist locally in IndexedDB.</div>';
      return;
    }
    list.forEach(proj => {
      const card = document.createElement('div');
      card.className = 'card project-card';
      card.innerHTML = `
        <div>
          <h4 class="card-title">${proj.title}</h4>
          <div class="muted">${new Date(proj.updatedAt).toLocaleString()} · Voice: ${proj.voiceId}</div>
        </div>
        <p class="muted" style="margin:0;">${(proj.text || '').slice(0, 120)}${proj.text?.length > 120 ? '...' : ''}</p>
        <div class="project-card-actions">
          <button class="btn btn-sm btn-primary" data-act="open">Open</button>
          <button class="btn btn-sm" data-act="dup">Duplicate</button>
          <button class="btn btn-sm btn-danger" data-act="del">Delete</button>
        </div>
      `;
      card.querySelector('[data-act="open"]').addEventListener('click', () => {
        this.projects.activeProjectId = proj.id;
        document.getElementById('project-title').value = proj.title;
        this.voiceLibrary.activeVoiceId = proj.voiceId || 'indian-male';
        if (proj.params) this.presetManager.currentParams = { ...DEFAULT_VOICE_PARAMS, ...proj.params };
        this.editor.sentenceOverrides = proj.sentenceOverrides || {};
        this.editor.setText(proj.text || '');
        this._renderVoicesUi();
        this._syncSlidersFromParams();
        this.router.navigate('studio');
        this._toast(`Loaded project: ${proj.title}`);
      });
      card.querySelector('[data-act="dup"]').addEventListener('click', async () => {
        await this.projects.duplicate(proj);
        await this._renderProjectsUi();
      });
      card.querySelector('[data-act="del"]').addEventListener('click', async () => {
        await this.projects.remove(proj.id);
        await this._renderProjectsUi();
        await this._updateStorageMeter();
      });
      container.appendChild(card);
    });
  }

  async _updateStorageMeter() {
    const { usageBytes, quotaBytes } = await this.storage.getStorageUsage();
    const kb = (usageBytes / 1024).toFixed(1);
    const mbQuota = quotaBytes ? (quotaBytes / (1024 * 1024)).toFixed(0) : '—';
    document.getElementById('storage-meter').textContent = `Local IndexedDB usage: ${kb} KB (quota ~${mbQuota} MB)`;
  }

  _bindEvents() {
    document.getElementById('script-input').addEventListener('input', () => this._onScriptEdited());
    document.getElementById('quick-voice-select').addEventListener('change', (e) => {
      this.voiceLibrary.activeVoiceId = e.target.value;
      this._renderVoicesUi();
    });

    // Editor toolbar insertions
    document.getElementById('btn-ins-pause').addEventListener('click', () => this.editor.insertAtCursor(' [pause:400ms] '));
    document.getElementById('btn-ins-breath').addEventListener('click', () => this.editor.insertAtCursor(' [breath] '));
    document.getElementById('btn-ins-emphasis').addEventListener('click', () => this.editor.insertAtCursor('*emphasis*'));
    document.getElementById('btn-ins-phoneme').addEventListener('click', () => this.editor.insertAtCursor('[phoneme]'));

    // Synthesize & Cancel
    document.getElementById('btn-synthesize').addEventListener('click', () => this.synthesizeAndPlay(true));
    document.getElementById('btn-cancel').addEventListener('click', () => {
      if (this.workerReady) this._callWorker('cancel', {}).catch(() => {});
      if (this.activeAbort) this.activeAbort.abort();
    });

    // Preset Mixer
    const mixRatio = document.getElementById('mix-ratio');
    const applyMix = () => {
      const a = document.getElementById('mix-preset-a').value;
      const b = document.getElementById('mix-preset-b').value;
      const pct = parseInt(mixRatio.value, 10);
      document.getElementById('mix-ratio-label').textContent = `${pct}% / ${100 - pct}%`;
      this.presetManager.mixPresets(a, b, pct);
      this._syncSlidersFromParams();
      this._highlightActivePreset();
    };
    document.getElementById('btn-apply-mix').addEventListener('click', () => {
      applyMix();
      this._toast('Mixed presets into engine parameters.');
    });
    mixRatio.addEventListener('input', () => {
      const pct = parseInt(mixRatio.value, 10);
      document.getElementById('mix-ratio-label').textContent = `${pct}% / ${100 - pct}%`;
    });

    // Trim silence & A/B snapshot
    document.getElementById('btn-trim-silence').addEventListener('click', async () => {
      if (!this.lastResult?.pcm) return;
      this.lastResult.pcm = trimSilence(this.lastResult.pcm);
      this.lastResult.durationSec = this.lastResult.pcm.length / this.lastResult.sampleRate;
      await this.player.loadPcm(this.lastResult.pcm, this.lastResult.sampleRate, this.lastResult.timeline);
      this.waveform.setData(this.lastResult.pcm, this.lastResult.durationSec, this.lastResult.timeline);
      this._toast('Trimmed leading and trailing silence.');
    });

    document.getElementById('btn-save-ab').addEventListener('click', () => {
      if (!this.lastResult?.pcm) return;
      this.abSnapshot = {
        pcm: new Float32Array(this.lastResult.pcm),
        sampleRate: this.lastResult.sampleRate,
        timeline: this.lastResult.timeline
      };
      document.getElementById('btn-play-ab').disabled = false;
      this._toast('Saved Take A for A/B comparison.');
    });

    document.getElementById('btn-play-ab').addEventListener('click', async () => {
      if (!this.abSnapshot) return;
      await this.player.loadPcm(this.abSnapshot.pcm, this.abSnapshot.sampleRate, this.abSnapshot.timeline);
      await this.player.play(0);
    });

    // Player Transport
    document.getElementById('btn-play').addEventListener('click', () => this.player.togglePlay());
    document.getElementById('btn-prev-sent').addEventListener('click', () => this.player.jumpSentence(-1));
    document.getElementById('btn-next-sent').addEventListener('click', () => this.player.jumpSentence(1));
    document.getElementById('btn-back-5').addEventListener('click', () => this.player.skip(-5));
    document.getElementById('btn-fwd-5').addEventListener('click', () => this.player.skip(5));
    document.getElementById('player-volume').addEventListener('input', (e) => this.player.setVolume(parseFloat(e.target.value)));
    document.getElementById('player-rate').addEventListener('change', (e) => this.player.setPlaybackRate(parseFloat(e.target.value)));
    document.getElementById('player-repeat').addEventListener('change', (e) => this.player.setRepeatMode(e.target.value));

    // Keyboard shortcuts (Space when not typing)
    window.addEventListener('keydown', (e) => {
      if (['TEXTAREA', 'INPUT', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); this.player.togglePlay(); }
      if (e.code === 'ArrowLeft') this.player.skip(-5);
      if (e.code === 'ArrowRight') this.player.skip(5);
    });

    // Save Project
    document.getElementById('btn-save-project').addEventListener('click', async () => {
      const payload = this.projects.createProjectPayload({
        title: document.getElementById('project-title').value,
        text: this.editor.getText(),
        voiceId: this.voiceLibrary.activeVoiceId,
        presetId: this.presetManager.activePresetId,
        params: this.presetManager.currentParams,
        sentenceOverrides: this.editor.sentenceOverrides
      });
      await this.projects.saveCurrent(payload);
      await this._renderProjectsUi();
      await this._updateStorageMeter();
      this._toast(`Saved "${payload.title}" to local IndexedDB.`);
    });

    // Dictionary add
    document.getElementById('btn-add-dict').addEventListener('click', async () => {
      const w = document.getElementById('dict-word').value.trim().toLowerCase();
      const rep = document.getElementById('dict-val').value.trim();
      if (!w || !rep) return;
      this.customDictionary[w] = rep;
      await this.storage.setSetting('dictionary', this.customDictionary);
      document.getElementById('dict-word').value = '';
      document.getElementById('dict-val').value = '';
      this._syncDictionary();
      this._renderDictionaryUi();
      this._onScriptEdited();
    });

    // CMU ARCTIC Importer
    document.getElementById('btn-import-arctic').addEventListener('click', async () => {
      const files = document.getElementById('arctic-files').files;
      const voiceId = document.getElementById('import-voice-target').value;
      try {
        const res = await this.voiceLibrary.importCmuArcticFiles(voiceId, files);
        const profile = this.voiceLibrary.getVoice(voiceId);
        const unitIndex = this.voiceLibrary.getUnitIndex(voiceId);
        const utts = this.voiceLibrary.getExternalUtterances(voiceId);
        this.core.registerVoice(profile, unitIndex);
        for (const [uid, pcm] of Object.entries(utts)) {
          this.core.concatenator.registerExternalUtterance(uid, pcm);
        }
        if (this.workerReady) {
          await this._callWorker('registerVoice', { profile, unitIndex, externalUtterances: utts });
        }
        this._renderVoicesUi();
        this._toast(`Imported ${res.utterancesImported} CMU ARCTIC utterances (${res.unitsIndexed} phoneme units)!`);
      } catch (err) {
        this._toast(err.message);
      }
    });

    // Exports
    const getExportOpts = () => ({
      title: document.getElementById('project-title').value || 'ArixTTS Export',
      voiceName: this.voiceLibrary.getVoice(this.voiceLibrary.activeVoiceId)?.name,
      presetId: this.presetManager.activePresetId,
      sourceSampleRate: this.lastResult?.sampleRate || 22050,
      sampleRate: parseInt(document.getElementById('export-rate').value, 10),
      bitDepth: parseInt(document.getElementById('export-depth').value, 10),
      channels: parseInt(document.getElementById('export-channels').value, 10)
    });

    document.getElementById('btn-export-wav').addEventListener('click', () => {
      try { this.exporter.exportFullWav(this.lastResult?.pcm, getExportOpts()); }
      catch (err) { this._toast(err.message); }
    });
    document.getElementById('btn-quick-wav').addEventListener('click', () => {
      try { this.exporter.exportFullWav(this.lastResult?.pcm, getExportOpts()); }
      catch (err) { this._toast(err.message); }
    });
    document.getElementById('btn-export-segments').addEventListener('click', () => {
      try { this.exporter.exportIndividualSegments(this.lastResult?.segments, getExportOpts()); }
      catch (err) { this._toast(err.message); }
    });
    document.getElementById('btn-export-transcript').addEventListener('click', () => {
      const { normalized } = this.core.analyzeText(this.editor.getText());
      this.exporter.exportTranscript(normalized, document.getElementById('project-title').value);
    });
    document.getElementById('btn-export-preset').addEventListener('click', () => {
      this.exporter.exportJson(this.presetManager.exportPresetConfig(), 'arixtts-preset.json');
    });
    document.getElementById('btn-export-backup').addEventListener('click', async () => {
      const bundle = await this.storage.exportAllConfig();
      this.exporter.exportJson(bundle, 'arixtts-workspace-backup.json');
    });
    document.getElementById('btn-clear-storage').addEventListener('click', async () => {
      await this.storage.clearAll();
      this.customDictionary = {};
      this._syncDictionary();
      this._renderDictionaryUi();
      await this._renderProjectsUi();
      await this._updateStorageMeter();
      this._toast('Cleared all local IndexedDB workspace data.');
    });
  }

  _fmtTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const rem = (s % 60).toFixed(1).padStart(4, '0');
    return `${m}:${rem}`;
  }

  _updateStatus(msg) {
    document.getElementById('engine-status').textContent = msg;
  }

  _toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new ArixApp();
  app.init().catch(err => {
    console.error('ArixTTS boot error:', err);
    const status = document.getElementById('engine-status');
    if (status) status.textContent = `Boot Error: ${err.message}`;
  });
});
