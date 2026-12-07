import { TOAST_DURATION_MS } from './constants.js';
import { store } from './state.js';

export function hideToast() {
  const el = document.getElementById('toast');
  if (!el) return;
  clearTimeout(el._t);
  el.classList.remove('show');
}

export function showToast(msg) {
  const el = document.getElementById('toast');
  const txt = document.getElementById('toast-text');
  if (!el) return;
  if (txt) txt.textContent = msg;
  else el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), TOAST_DURATION_MS);
}

export function applyTheme() {
  const theme = store.state.settings.theme === 'paper' ? 'paper' : 'graphite';
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', theme === 'paper' ? '#f2efe9' : '#121315');

  const btn = document.getElementById('theme-quick-btn');
  if (btn) {
    if (theme === 'graphite') {
      btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg><span>Dzień</span>';
      btn.setAttribute('aria-label', 'Przełącz na jasny motyw Dzień');
    } else {
      btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><span>Noc</span>';
      btn.setAttribute('aria-label', 'Przełącz na ciemny motyw Noc');
    }
  }
}

export function applyFontSize() {
  const size = ['normal', 'large', 'xlarge'].includes(store.state.settings.fontSize)
    ? store.state.settings.fontSize
    : 'normal';
  document.documentElement.setAttribute('data-font-size', size);
}

export function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
