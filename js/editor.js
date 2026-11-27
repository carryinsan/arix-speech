/**
 * ArixStudio — Script Editor & ArixStage Per-Sentence Delivery Controller
 */

export class ScriptEditor {
  constructor(textarea, stageContainer, callbacks = {}) {
    this.textarea = textarea;
    this.stageContainer = stageContainer;
    this.callbacks = callbacks;
    this.sentences = [];
    this.sentenceOverrides = {}; // index -> { voiceId, presetId }
  }

  getText() {
    return this.textarea.value || '';
  }

  setText(text) {
    this.textarea.value = text || '';
    if (this.callbacks.onTextChange) this.callbacks.onTextChange(this.getText());
  }

  insertAtCursor(snippet) {
    const el = this.textarea;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const selected = el.value.slice(start, end);

    let toInsert = snippet;
    if (snippet === '*emphasis*') {
      toInsert = selected ? `*${selected}*` : '*emphasized*';
    } else if (snippet === '[phoneme]') {
      toInsert = selected ? `[${selected}]{EH1 R IH0 K S}` : '[Arix]{EH1 R IH0 K S}';
    }

    el.value = el.value.slice(0, start) + toInsert + el.value.slice(end);
    el.focus();
    const pos = start + toInsert.length;
    el.setSelectionRange(pos, pos);
    if (this.callbacks.onTextChange) this.callbacks.onTextChange(el.value);
  }

  renderStage(sentences, voices, presets, onPlaySentence) {
    this.sentences = sentences || [];
    this.stageContainer.innerHTML = '';

    if (this.sentences.length === 0) {
      this.stageContainer.innerHTML = '<div class="muted">Enter text above to configure ArixStage per-sentence voices and delivery presets.</div>';
      return;
    }

    this.sentences.forEach((sent, idx) => {
      const ov = this.sentenceOverrides[idx] || {};
      const row = document.createElement('div');
      row.className = 'stage-row';
      row.dataset.sentenceIndex = String(idx);

      const idxEl = document.createElement('div');
      idxEl.className = 'stage-idx';
      idxEl.textContent = `#${idx + 1}`;

      const textEl = document.createElement('div');
      textEl.className = 'stage-text';
      textEl.textContent = sent.raw;
      const typeTag = document.createElement('span');
      typeTag.className = 'stage-type';
      typeTag.textContent = sent.sentenceType;
      textEl.appendChild(typeTag);

      const voiceSel = document.createElement('select');
      voiceSel.className = 'select';
      voiceSel.innerHTML = '<option value="">Default Voice</option>' +
        voices.map(v => `<option value="${v.id}" ${ov.voiceId === v.id ? 'selected' : ''}>${v.name}</option>`).join('');
      voiceSel.addEventListener('change', () => {
        this.sentenceOverrides[idx] = { ...(this.sentenceOverrides[idx] || {}), voiceId: voiceSel.value || undefined };
        if (this.callbacks.onOverridesChange) this.callbacks.onOverridesChange(this.sentenceOverrides);
      });

      const presetSel = document.createElement('select');
      presetSel.className = 'select';
      presetSel.innerHTML = '<option value="">Default Preset</option>' +
        presets.map(p => `<option value="${p.id}" ${ov.presetId === p.id ? 'selected' : ''}>${p.name}</option>`).join('');
      presetSel.addEventListener('change', () => {
        this.sentenceOverrides[idx] = { ...(this.sentenceOverrides[idx] || {}), presetId: presetSel.value || undefined };
        if (this.callbacks.onOverridesChange) this.callbacks.onOverridesChange(this.sentenceOverrides);
      });

      const playBtn = document.createElement('button');
      playBtn.className = 'btn btn-sm';
      playBtn.type = 'button';
      playBtn.textContent = 'Play';
      playBtn.addEventListener('click', () => {
        if (onPlaySentence) onPlaySentence(idx);
      });

      row.append(idxEl, textEl, voiceSel, presetSel, playBtn);
      this.stageContainer.appendChild(row);
    });
  }

  highlightSentence(index) {
    this.stageContainer.querySelectorAll('.stage-row').forEach((row) => {
      const isActive = Number(row.dataset.sentenceIndex) === index;
      row.classList.toggle('playing', isActive);
      if (isActive) {
        row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
  }

  buildResolvedOverrides(presetManager) {
    const resolved = {};
    for (const [idx, ov] of Object.entries(this.sentenceOverrides)) {
      if (!ov || (!ov.voiceId && !ov.presetId)) continue;
      const presetObj = ov.presetId ? presetManager.getPreset(ov.presetId) : null;
      resolved[idx] = {
        voiceId: ov.voiceId,
        presetId: ov.presetId,
        params: presetObj ? { ...presetObj.params } : undefined
      };
    }
    return resolved;
  }
}
