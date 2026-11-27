/**
 * ArixTTS — Client-Side View Router
 */

export class Router {
  constructor(defaultView = 'studio') {
    this.currentView = defaultView;
    this.listeners = new Set();
  }

  init() {
    document.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => this.navigate(btn.dataset.route));
    });
    const hashView = window.location.hash.replace('#', '');
    this.navigate(hashView || this.currentView, false);
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  navigate(viewId, updateHash = true) {
    const target = document.getElementById(`view-${viewId}`);
    if (!target) return;
    this.currentView = viewId;

    document.querySelectorAll('.view-panel').forEach((el) => {
      el.classList.toggle('active', el.id === `view-${viewId}`);
    });
    document.querySelectorAll('[data-route]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.route === viewId);
    });

    if (updateHash) {
      history.replaceState(null, '', `#${viewId}`);
    }
    this.listeners.forEach((fn) => fn(viewId));
  }
}
