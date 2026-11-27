# ArixTTS — The Independent Voice Engine

**Give every word a personality.**

ArixTTS is a 100% original, zero-dependency, non-AI, offline-capable speech-production platform built in vanilla HTML, CSS, and JavaScript using Web Audio API, AudioWorklet, Web Workers, Service Worker, IndexedDB, and Canvas. It never calls `window.speechSynthesis`, external TTS APIs, or neural models.

## Architecture (`ArixVox`)

- **ArixText** (`engine/text-normalizer.js`, `engine/tokenizer.js`): Normalizes numbers, currencies, dates, times, percentages, math/scientific notation, URLs, emails, abbreviations, acronyms, emojis, and inline directives (`[pause:400ms]`, `[breath]`, `*emphasis*`, `[word]{PH ON EM ES}`).
- **ArixLinguist** (`engine/pronunciation.js`, `engine/phoneme-engine.js`, `engine/syllable-engine.js`, `engine/stress-engine.js`): Custom dictionary, contextual homograph disambiguation, core English ARPAbet lexicon, rule-based G2P fallback, Maximal Onset syllabification, and sentence-level stress prominence.
- **ArixProsody** (`engine/prosody-engine.js`): Deterministic intonation contours (declarative, YN/WH questions, calibrated exclamations, hesitations, headings, dialogue, parentheticals), duration modeling, breath-gap insertion, and pitch smoothing.
- **ArixUnit Engine** (`engine/unit-selector.js`, `engine/target-cost.js`, `engine/join-cost.js`, `engine/concatenator.js`): Viterbi dynamic-programming unit selector and overlap-add concatenator supporting both built-in deterministic acoustic unit banks (offline ready) and imported CMU ARCTIC human speech corpora (`.wav` + `.lab`).
- **ArixDSP** (`engine/psola.js`, `engine/time-stretch.js`, `engine/audio-dsp.js`): TD-PSOLA pitch shifting, WSOLA time stretching, biquad warmth/brightness/resonance filters, split-band de-esser, RMS compressor, brickwall soft limiter, and normalization.
- **ArixAudio** (`engine/audio-mixer.js`, `engine/wav-encoder.js`, `engine/synthesis-core.js`): Multi-sentence ArixStage merging, resampling, mono/stereo layout, and standards-compliant RIFF/WAVE PCM export (16/24/32-bit with `LIST/INFO` metadata).

## Deployment (GitHub + Vercel)

1. Push all files at the root of your GitHub repository (`index.html`, `vercel.json`, `sw.js`, `css/`, `js/`, `engine/`, `workers/`, `data/`, `voices/`, `tests/`).
2. Import the repository into Vercel as a static site (no build command or framework preset required).
3. Local testing: serve the root directory with any static HTTP server (e.g. `npx serve .` or `python3 -m http.server 8080`).

## Voice Assets & CMU ARCTIC Corpus Support

Because this archive is packaged offline without bundled third-party audio downloads, the 4 voice directories (`indian-male`, `indian-female`, `american-male`, `american-female`) include SHA-256 verified unit indexes backed by deterministic speaker-calibrated acoustic unit banks so the engine works immediately out of the box.

To upgrade any voice slot with real human recordings from the permissively licensed **CMU ARCTIC** corpus (`http://festvox.org/cmu_arctic/`):
1. Download a speaker pack (e.g. `cmu_us_ksp_arctic`, `cmu_us_axb_arctic`, `cmu_us_bdl_arctic`, `cmu_us_slt_arctic`).
2. Open **Voice Library → Import Licensed CMU ARCTIC Speaker Corpus** inside ArixTTS and select the `.wav` and `.lab` files.
3. Retain the `LICENSE-CMU-ARCTIC.txt` attribution notice in each voice directory.

## Running Automated Acceptance Tests

Requires Node.js 18+:

```bash
node tests/pronunciation-tests.js
node tests/punctuation-tests.js
node tests/synthesis-tests.js
node tests/audio-quality-tests.js
node tests/export-tests.js
```
