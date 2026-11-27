/**
 * ArixMemory — Local Project Manager
 */

export class ProjectManager {
  constructor(storage) {
    this.storage = storage;
    this.activeProjectId = null;
  }

  createProjectPayload({ title, text, voiceId, presetId, params, sentenceOverrides }) {
    return {
      id: this.activeProjectId || `proj_${Date.now()}`,
      title: (title || 'Untitled ArixTTS Project').trim(),
      text: text || '',
      voiceId: voiceId || 'indian-male',
      presetId: presetId || 'warm-human',
      params: { ...(params || {}) },
      sentenceOverrides: { ...(sentenceOverrides || {}) },
      updatedAt: Date.now()
    };
  }

  async saveCurrent(payload) {
    const saved = await this.storage.saveProject(payload);
    this.activeProjectId = saved.id;
    return saved;
  }

  async list() {
    return this.storage.listProjects();
  }

  async duplicate(project) {
    const copy = {
      ...project,
      id: `proj_${Date.now()}`,
      title: `${project.title} (Copy)`,
      updatedAt: Date.now()
    };
    return this.storage.saveProject(copy);
  }

  async rename(project, newTitle) {
    const updated = { ...project, title: newTitle.trim() || project.title, updatedAt: Date.now() };
    return this.storage.saveProject(updated);
  }

  async remove(id) {
    if (this.activeProjectId === id) this.activeProjectId = null;
    await this.storage.deleteProject(id);
  }
}
