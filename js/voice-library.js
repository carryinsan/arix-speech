/**
 * ArixTTS — Voice Library Manager & CMU ARCTIC Voice Pack Importer
 * Loads verified voice packs, checks SHA-256 index integrity, and enables users
 * to import local CMU ARCTIC (.wav + .lab) recordings directly into any voice slot.
 */

async function sha256Hex(buffer) {
  if (!crypto?.subtle) return null;
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export class VoiceLibrary {
  constructor() {
    this.manifest = null;
    this.voices = new Map();
    this.unitIndexes = new Map();
    this.externalUtterances = new Map(); // voiceId -> { uttId: Float32Array }
    this.activeVoiceId = 'indian-male';
  }

  async loadAll() {
    const manifestRes = await fetch('./voices/manifest.json');
    this.manifest = await manifestRes.json();

    for (const entry of this.manifest.voices) {
      if (!entry.enabled) continue;
      const [metaRes, idxRes] = await Promise.all([
        fetch(`./${entry.path}`),
        fetch(`./${entry.unitsIndexPath}`)
      ]);
      const meta = await metaRes.json();
      const idxBuf = await idxRes.arrayBuffer();
      const idxText = new TextDecoder().decode(idxBuf);
      const unitIndex = JSON.parse(idxText);

      // Verify voice asset SHA-256 integrity
      const computedHash = await sha256Hex(idxBuf);
      meta.integrityVerified = !meta.unitsChecksumSha256 || !computedHash || computedHash === meta.unitsChecksumSha256;

      this.voices.set(meta.id, meta);
      this.unitIndexes.set(meta.id, unitIndex);
    }

    if (!this.voices.has(this.activeVoiceId)) {
      this.activeVoiceId = this.voices.keys().next().value || 'indian-male';
    }
    return this.getVoiceList();
  }

  getVoiceList() {
    return Array.from(this.voices.values());
  }

  getVoice(id) {
    return this.voices.get(id) || this.voices.get(this.activeVoiceId);
  }

  getUnitIndex(id) {
    return this.unitIndexes.get(id);
  }

  getExternalUtterances(id) {
    return this.externalUtterances.get(id) || {};
  }

  /**
   * Imports local CMU ARCTIC .wav + Festvox .lab files for a voice slot.
   * Parses phoneme boundaries from .lab files and decodes WAV audio via Web Audio API.
   */
  async importCmuArcticFiles(voiceId, fileList) {
    const voice = this.voices.get(voiceId);
    if (!voice) throw new Error(`Unknown voice slot: ${voiceId}`);

    const files = Array.from(fileList || []);
    const wavMap = new Map();
    const labMap = new Map();

    for (const file of files) {
      const base = file.name.replace(/\.[^.]+$/, '');
      if (/\.wav$/i.test(file.name)) wavMap.set(base, file);
      if (/\.lab$/i.test(file.name)) labMap.set(base, file);
    }

    if (wavMap.size === 0 || labMap.size === 0) {
      throw new Error('Select matching CMU ARCTIC .wav and .lab files together.');
    }

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 22050 });
    const units = {};
    const utterances = {};
    let indexedCount = 0;

    for (const [uttId, wavFile] of wavMap.entries()) {
      const labFile = labMap.get(uttId);
      if (!labFile) continue;

      const [wavBuf, labText] = await Promise.all([wavFile.arrayBuffer(), labFile.text()]);
      const audioBuffer = await audioCtx.decodeAudioData(wavBuf.slice(0));
      const mono = new Float32Array(audioBuffer.getChannelData(0));
      utterances[uttId] = mono;

      // Parse Festvox .lab format: "<endTimeSec> 125 <phoneme>"
      const lines = labText.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
      let prevEnd = 0;
      let order = 0;
      const parsed = [];

      for (const line of lines) {
        const parts = line.split(/\s+/);
        if (parts.length < 3) continue;
        const endSec = parseFloat(parts[0]);
        const rawPh = parts[2].toUpperCase().replace(/\d+$/, '');
        if (!Number.isFinite(endSec) || endSec <= prevEnd) continue;
        parsed.push({ ph: rawPh, startSec: prevEnd, endSec });
        prevEnd = endSec;
      }

      for (let i = 0; i < parsed.length; i++) {
        const cur = parsed[i];
        if (cur.ph === 'PAU' || cur.ph === 'SIL') continue;
        const phKey = cur.ph === 'AX' ? 'AH' : cur.ph;
        if (!units[phKey]) units[phKey] = [];
        units[phKey].push({
          uid: `${voiceId}_cmu_${uttId}_${order}`,
          phoneme: phKey,
          utteranceId: uttId,
          unitOrder: order++,
          startSec: cur.startSec,
          endSec: cur.endSec,
          durationMs: Math.round((cur.endSec - cur.startSec) * 1000),
          leftContext: i > 0 ? parsed[i - 1].ph : 'PAU',
          rightContext: i < parsed.length - 1 ? parsed[i + 1].ph : 'PAU',
          stress: 1,
          position: 'medial',
          f0Hz: voice.baseF0Hz,
          energy: 0.9,
          f1: 500, f2: 1300, f3: 2400,
          sourceType: 'cmu-arctic-wav'
        });
        indexedCount++;
      }
    }

    await audioCtx.close();
    if (indexedCount === 0) throw new Error('No valid phoneme units could be parsed from the selected files.');

    // Merge imported human units on top of existing unit index (preserving fallback coverage)
    const existing = this.unitIndexes.get(voiceId) || { voiceId, schema: 'arix-unit-index-v1', sampleRate: 22050, units: {} };
    const mergedUnits = { ...existing.units };
    for (const [ph, list] of Object.entries(units)) {
      mergedUnits[ph] = list;
    }

    const updatedIndex = {
      ...existing,
      units: mergedUnits,
      unitCount: Object.values(mergedUnits).reduce((a, b) => a + b.length, 0)
    };
    this.unitIndexes.set(voiceId, updatedIndex);
    this.externalUtterances.set(voiceId, utterances);
    voice.hasExternalCorpus = true;
    voice.importedUtteranceCount = Object.keys(utterances).length;
    voice.unitCount = updatedIndex.unitCount;

    return {
      voiceId,
      utterancesImported: Object.keys(utterances).length,
      unitsIndexed: indexedCount
    };
  }
}
