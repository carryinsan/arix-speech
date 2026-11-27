/**
 * ArixTTS Service Worker — Offline-First Static Asset Cache
 */

const CACHE_NAME = 'arixtts-cache-v1';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/design-system.css',
  './css/dashboard.css',
  './css/editor.css',
  './css/voice-studio.css',
  './css/player.css',
  './css/timeline.css',
  './css/responsive.css',
  './js/app.js',
  './js/router.js',
  './js/editor.js',
  './js/voice-library.js',
  './js/presets.js',
  './js/player.js',
  './js/waveform.js',
  './js/projects.js',
  './js/storage.js',
  './js/exporter.js',
  './engine/text-normalizer.js',
  './engine/tokenizer.js',
  './engine/pronunciation.js',
  './engine/phoneme-engine.js',
  './engine/syllable-engine.js',
  './engine/stress-engine.js',
  './engine/prosody-engine.js',
  './engine/unit-selector.js',
  './engine/target-cost.js',
  './engine/join-cost.js',
  './engine/concatenator.js',
  './engine/psola.js',
  './engine/time-stretch.js',
  './engine/audio-dsp.js',
  './engine/audio-mixer.js',
  './engine/wav-encoder.js',
  './engine/synthesis-core.js',
  './workers/text-worker.js',
  './workers/synthesis-worker.js',
  './workers/audio-worklet.js',
  './data/phonemes/arpabet.json',
  './data/pronunciation/g2p-rules.json',
  './data/dictionaries/core-lexicon.json',
  './data/dictionaries/homographs.json',
  './data/language-rules/abbreviations.json',
  './data/language-rules/emojis.json',
  './data/language-rules/punctuation-rules.json',
  './data/preset-profiles/presets.json',
  './voices/manifest.json',
  './voices/indian-male/voice.json',
  './voices/indian-male/units-index.json',
  './voices/indian-female/voice.json',
  './voices/indian-female/units-index.json',
  './voices/american-male/voice.json',
  './voices/american-male/units-index.json',
  './voices/american-female/voice.json',
  './voices/american-female/units-index.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (!response || response.status !== 200 || response.type !== 'basic') return response;
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return response;
      });
    })
  );
});
