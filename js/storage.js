/**
 * ArixMemory — Local-First IndexedDB Workspace Storage
 * Persists projects, auto-saved drafts, custom voice profiles, pronunciation dictionary,
 * and favorite presets entirely on the user's device.
 */

const DB_NAME = 'ArixTTS_Memory_v1';
const DB_VERSION = 1;
const STORES = ['projects', 'profiles', 'settings'];

export class ArixStorage {
  constructor() {
    this.db = null;
  }

  async init() {
    if (this.db) return this.db;
    if (typeof indexedDB === 'undefined') return null;

    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        STORES.forEach((name) => {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'id' });
          }
        });
      };
      req.onsuccess = () => {
        this.db = req.result;
        resolve(this.db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async _tx(storeName, mode, fn) {
    await this.init();
    if (!this.db) return null;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async listProjects() {
    const items = (await this._tx('projects', 'readonly', (s) => s.getAll())) || [];
    return items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async saveProject(project) {
    const record = { ...project, updatedAt: Date.now() };
    await this._tx('projects', 'readwrite', (s) => s.put(record));
    return record;
  }

  async deleteProject(id) {
    await this._tx('projects', 'readwrite', (s) => s.delete(id));
  }

  async listProfiles() {
    return (await this._tx('profiles', 'readonly', (s) => s.getAll())) || [];
  }

  async saveProfile(profile) {
    const record = { ...profile, updatedAt: Date.now() };
    await this._tx('profiles', 'readwrite', (s) => s.put(record));
    return record;
  }

  async deleteProfile(id) {
    await this._tx('profiles', 'readwrite', (s) => s.delete(id));
  }

  async getSetting(id, fallback = null) {
    const res = await this._tx('settings', 'readonly', (s) => s.get(id));
    return res ? res.value : fallback;
  }

  async setSetting(id, value) {
    await this._tx('settings', 'readwrite', (s) => s.put({ id, value, updatedAt: Date.now() }));
  }

  async getStorageUsage() {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usageBytes: est.usage || 0,
        quotaBytes: est.quota || 0
      };
    }
    return { usageBytes: 0, quotaBytes: 0 };
  }

  async exportAllConfig() {
    const [projects, profiles, dictionary, draft] = await Promise.all([
      this.listProjects(),
      this.listProfiles(),
      this.getSetting('dictionary', {}),
      this.getSetting('autosave_draft', null)
    ]);
    return {
      schema: 'arixtts-backup-v1',
      exportedAt: new Date().toISOString(),
      projects,
      profiles,
      dictionary,
      draft
    };
  }

  async importAllConfig(bundle) {
    if (!bundle || bundle.schema !== 'arixtts-backup-v1') {
      throw new Error('Invalid ArixTTS configuration file');
    }
    for (const p of bundle.projects || []) await this.saveProject(p);
    for (const prof of bundle.profiles || []) await this.saveProfile(prof);
    if (bundle.dictionary) await this.setSetting('dictionary', bundle.dictionary);
  }

  async clearAll() {
    await this.init();
    if (!this.db) return;
    await Promise.all(
      STORES.map((storeName) => this._tx(storeName, 'readwrite', (s) => s.clear()))
    );
  }
}
