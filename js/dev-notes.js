import { APP_VERSION, SCHEMA_VERSION } from './constants.js';
import { store } from './state.js';
import { escapeHtml } from './utils.js';
import { haptic } from './audio.js';
import { showToast } from './ui-toast.js';

const REVIEW_MODE_KEY = 'oddech_lab_review_mode';
const REVIEW_NOTES_KEY = 'oddech_lab_review_notes';
const HOLD_DURATION_MS = 3000;
const HOLD_MOVE_TOLERANCE_PX = 14;

let isReviewActive = false;
let isPickerActive = false;
let pendingTarget = null;
let rootMounted = false;
let highlightedEl = null;
let highlightTimer = null;

function loadNotes() {
  try {
    const raw = localStorage.getItem(REVIEW_NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveNotes(notes) {
  try {
    localStorage.setItem(REVIEW_NOTES_KEY, JSON.stringify(notes));
    return true;
  } catch {
    showToast('Nie udało się zapisać notatki w pamięci przeglądarki');
    return false;
  }
}

function getActiveSettingsSub() {
  const activePane = document.querySelector('#view-settings .settings-pane.active');
  if (!activePane || activePane.id === 'settings-menu') return 'menu';
  return activePane.id.replace(/^settings-pane-/, '');
}

function getOpenModalsSummary() {
  const open = [];
  document.querySelectorAll('.backdrop.open').forEach((el) => {
    if (!el.id || el.id === 'dev-notes-modal') return;
    if (el.id === 'sos-modal') {
      const activeTab = el.querySelector('.tab-btn.active')?.dataset.tab;
      open.push(activeTab ? `sos-modal(${activeTab})` : 'sos-modal');
    } else {
      open.push(el.id);
    }
  });
  return open;
}

function captureContext() {
  const view = store.ui.activeView || 'start';
  const settingsSub = view === 'settings' ? getActiveSettingsSub() : null;
  const displayMode = window.matchMedia?.('(display-mode: standalone)').matches
    ? 'pwa-standalone'
    : 'browser';
  return {
    timestamp: new Date().toISOString(),
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    phase: store.state.phase || 'observation',
    theme: document.documentElement.dataset.theme || 'graphite',
    fontSize: document.documentElement.dataset.fontSize || 'normal',
    displayMode,
    viewport: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio || 1}x`,
    scrollY: Math.round(window.scrollY),
    view,
    settingsSub,
    openModals: getOpenModalsSummary()
  };
}

function buildShortSelector(el) {
  const parts = [];
  let curr = el;
  for (let depth = 0; depth < 4 && curr && curr.nodeType === 1 && curr !== document.body; depth++) {
    let seg = curr.tagName.toLowerCase();
    if (curr.id) {
      parts.unshift(`#${curr.id}`);
      break;
    }
    const cls = [...curr.classList]
      .filter((c) => c !== 'dev-picker-highlight' && c !== 'active' && c !== 'open')
      .slice(0, 2);
    if (cls.length) seg += `.${cls.join('.')}`;
    parts.unshift(seg);
    curr = curr.parentElement;
  }
  return parts.join(' > ');
}

function describeElement(el) {
  const rect = el.getBoundingClientRect();
  const actionAttrs = ['data-action', 'data-change-action', 'data-input-action', 'data-view', 'data-tab', 'data-outcome', 'data-backdrop-close'];
  const attrs = {};
  for (const name of actionAttrs) {
    const val = el.getAttribute(name);
    if (val) attrs[name] = val;
  }
  const rawText = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    tag: el.tagName.toLowerCase(),
    id: el.id ? `#${el.id}` : null,
    selector: buildShortSelector(el),
    attrs,
    text: rawText.slice(0, 80),
    rect: {
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      y: Math.round(rect.top)
    }
  };
}

function formatContextBadge(ctx) {
  let loc = `view-${ctx.view}`;
  if (ctx.settingsSub) loc += ` → ${ctx.settingsSub}`;
  if (ctx.openModals?.length) loc += ` [${ctx.openModals.join(', ')}]`;
  return loc;
}

function formatMarkdownReport(notes) {
  if (!notes.length) return '';
  const latest = notes[notes.length - 1].context;
  const lines = [
    `### Uwagi z Oddech Lab v${latest.appVersion} (schemat v${latest.schemaVersion})`,
    `Środowisko: ${latest.displayMode} | ${latest.viewport} | motyw: ${latest.theme} | tekst: ${latest.fontSize} | faza: ${latest.phase}`,
    ''
  ];

  notes.forEach((note, idx) => {
    const c = note.context;
    const time = note.context.timestamp ? note.context.timestamp.slice(11, 16) : '';
    const loc = formatContextBadge(c);
    const metaParts = [`${loc}`];
    if (c.theme !== latest.theme) metaParts.push(`motyw: ${c.theme}`);
    if (c.fontSize !== latest.fontSize) metaParts.push(`tekst: ${c.fontSize}`);
    if (c.scrollY) metaParts.push(`scrollY: ${c.scrollY}`);
    if (time) metaParts.push(time);

    if (note.target) {
      const t = note.target;
      const attrStr = Object.entries(t.attrs || {}).map(([k, v]) => `${k}="${v}"`).join(' ');
      const idOrSel = t.id || t.selector;
      lines.push(`${idx + 1}. **[${metaParts.join(' | ')}] \`${idOrSel}\`${attrStr ? ` (${attrStr})` : ''}**`);
      if (t.text) lines.push(`   Tekst: "${t.text}" | Rozmiar: ${t.rect.w}×${t.rect.h} px (y=${t.rect.y})`);
      else lines.push(`   Selektor: \`${t.selector}\` | Rozmiar: ${t.rect.w}×${t.rect.h} px (y=${t.rect.y})`);
    } else {
      lines.push(`${idx + 1}. **[${metaParts.join(' | ')}] (uwaga ogólna do widoku)**`);
    }
    lines.push(`   Uwaga: ${note.text}`);
    lines.push('');
  });

  return lines.join('\n');
}

function mountReviewerUi() {
  if (rootMounted) return;
  rootMounted = true;

  const root = document.createElement('div');
  root.id = 'dev-notes-root';
  root.innerHTML = `
    <button type="button" id="dev-notes-fab" class="dev-notes-fab" data-dev-action="open-modal" aria-label="Otwórz notatki recenzenta">
      Uwagi <span id="dev-notes-count" class="dev-notes-count">0</span>
    </button>

    <div id="dev-picker-banner" class="dev-picker-banner" role="region" aria-label="Tryb wskazywania elementu">
      <div class="fs-sm fw-600 c-text">Tryb wskazywania: dotknij dowolny element</div>
      <button type="button" class="btn btn-sm" data-dev-action="cancel-picker">Anuluj</button>
    </div>

    <div id="dev-notes-modal" class="backdrop center dev-notes-backdrop" role="dialog" aria-modal="true" aria-labelledby="dev-notes-title">
      <div class="modal-box dev-notes-box">
        <div class="row mb-10">
          <div>
            <div class="fw-600 fs-lg" id="dev-notes-title">Tryb recenzenta</div>
            <div id="dev-notes-ctx-line" class="fs-xs muted mt-2"></div>
          </div>
          <button type="button" class="del-btn" aria-label="Zamknij okno uwag" data-dev-action="close-modal">✕</button>
        </div>

        <div id="dev-notes-target-box" class="dev-target-box mb-10 hidden">
          <div class="row gap-8">
            <div class="min-w-0">
              <div class="fs-xs muted">Wskazany element</div>
              <div id="dev-notes-target-label" class="fs-sm fw-600 mono break-word"></div>
            </div>
            <button type="button" class="del-btn" aria-label="Usuń wskazany element" data-dev-action="clear-target">✕</button>
          </div>
        </div>

        <div class="field mb-10">
          <label for="dev-notes-input">Uwaga / poprawka do tego ekranu</label>
          <textarea id="dev-notes-input" class="input dev-notes-textarea" rows="3" placeholder="Np. Za mały odstęp między przyciskami w trybie dużego tekstu…"></textarea>
        </div>

        <div class="grid grid-2 gap-8 mb-14">
          <button type="button" class="btn btn-sage" data-dev-action="save-note">Zapisz uwagę</button>
          <button type="button" class="btn btn-slate" data-dev-action="start-picker">Wskaż element</button>
        </div>

        <div class="border-top pt-12">
          <div class="row mb-8">
            <div class="fs-sm fw-600">Zapisane uwagi (<span id="dev-notes-list-count">0</span>)</div>
            <button type="button" class="btn btn-sm muted" data-dev-action="clear-all">Wyczyść</button>
          </div>
          <div id="dev-notes-list" class="dev-notes-list"></div>
        </div>

        <div class="grid grid-2 gap-8 mt-12 pt-12 border-top">
          <button type="button" class="btn btn-amber" data-dev-action="copy-report">Kopiuj dla AI</button>
          <button type="button" id="dev-share-btn" class="btn" data-dev-action="share-report">Udostępnij</button>
          <button type="button" class="btn" data-dev-action="download-report">Pobierz .md</button>
          <button type="button" class="btn muted" data-dev-action="disable-review">Wyłącz tryb</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(root);

  const shareBtn = document.getElementById('dev-share-btn');
  if (shareBtn && typeof navigator.share !== 'function') {
    shareBtn.classList.add('hidden');
  }

  root.addEventListener('click', (e) => {
    if (e.target === document.getElementById('dev-notes-modal')) {
      closeModal();
      return;
    }
    const btn = e.target.closest('[data-dev-action]');
    if (!btn) return;
    handleDevAction(btn.dataset.devAction, btn);
  });
}

function handleDevAction(action, el) {
  switch (action) {
    case 'open-modal':
      openModal();
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'clear-target':
      pendingTarget = null;
      renderModal();
      break;
    case 'start-picker':
      closeModal();
      enablePicker();
      break;
    case 'cancel-picker':
      disablePicker();
      openModal();
      break;
    case 'save-note':
      saveCurrentNote();
      break;
    case 'delete-note':
      deleteNoteById(el.dataset.noteId);
      break;
    case 'clear-all':
      clearAllNotes();
      break;
    case 'copy-report':
      copyReportToClipboard();
      break;
    case 'share-report':
      shareReport();
      break;
    case 'download-report':
      downloadReport();
      break;
    case 'disable-review':
      setReviewerMode(false);
      break;
  }
}

function syncFab() {
  const fab = document.getElementById('dev-notes-fab');
  const countEl = document.getElementById('dev-notes-count');
  const banner = document.getElementById('dev-picker-banner');
  const notes = loadNotes();
  if (countEl) countEl.textContent = String(notes.length);
  if (fab) fab.classList.toggle('visible', isReviewActive && !isPickerActive);
  if (banner) banner.classList.toggle('visible', isReviewActive && isPickerActive);
}

function openModal() {
  mountReviewerUi();
  const modal = document.getElementById('dev-notes-modal');
  if (!modal) return;
  renderModal();
  modal.classList.add('open');
  const input = document.getElementById('dev-notes-input');
  if (input) setTimeout(() => input.focus(), 50);
}

function closeModal() {
  const modal = document.getElementById('dev-notes-modal');
  if (modal) modal.classList.remove('open');
}

function renderModal() {
  const ctx = captureContext();
  const ctxLine = document.getElementById('dev-notes-ctx-line');
  if (ctxLine) {
    ctxLine.textContent = `v${ctx.appVersion} · ${formatContextBadge(ctx)} · ${ctx.theme} · ${ctx.fontSize}`;
  }

  const targetBox = document.getElementById('dev-notes-target-box');
  const targetLabel = document.getElementById('dev-notes-target-label');
  if (targetBox && targetLabel) {
    if (pendingTarget) {
      const idOrSel = pendingTarget.id || pendingTarget.selector;
      const act = pendingTarget.attrs?.['data-action'] ? ` (${pendingTarget.attrs['data-action']})` : '';
      targetLabel.textContent = `${idOrSel}${act} · ${pendingTarget.rect.w}×${pendingTarget.rect.h} px`;
      targetBox.classList.remove('hidden');
    } else {
      targetBox.classList.add('hidden');
      targetLabel.textContent = '';
    }
  }

  const notes = loadNotes();
  const listCount = document.getElementById('dev-notes-list-count');
  if (listCount) listCount.textContent = String(notes.length);

  const listEl = document.getElementById('dev-notes-list');
  if (listEl) {
    if (!notes.length) {
      listEl.innerHTML = '<div class="fs-sm muted">Brak zapisanych uwag.</div>';
    } else {
      listEl.innerHTML = [...notes].reverse().map((n) => {
        const badge = formatContextBadge(n.context);
        const targetInfo = n.target ? ` · ${n.target.id || n.target.selector}` : '';
        return `
          <div class="dev-note-item">
            <div class="min-w-0 flex-1">
              <div class="fs-xs muted mono break-word">${escapeHtml(badge + targetInfo)}</div>
              <div class="fs-sm mt-2 break-word">${escapeHtml(n.text)}</div>
            </div>
            <button type="button" class="del-btn" aria-label="Usuń uwagę" data-dev-action="delete-note" data-note-id="${escapeHtml(n.id)}">✕</button>
          </div>
        `;
      }).join('');
    }
  }

  syncFab();
}

function saveCurrentNote() {
  const input = document.getElementById('dev-notes-input');
  const text = input?.value.trim() || '';
  if (!text) {
    showToast('Wpisz treść uwagi przed zapisaniem');
    return;
  }

  const notes = loadNotes();
  notes.push({
    id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    context: captureContext(),
    target: pendingTarget,
    text
  });
  if (!saveNotes(notes)) return;

  if (input) input.value = '';
  pendingTarget = null;
  haptic(20);
  renderModal();
  showToast('Uwaga zapisana');
}

function deleteNoteById(id) {
  const notes = loadNotes().filter((n) => n.id !== id);
  saveNotes(notes);
  renderModal();
}

function clearAllNotes() {
  const notes = loadNotes();
  if (!notes.length) return;
  if (!confirm(`Usunąć wszystkie zapisane uwagi (${notes.length})?`)) return;
  saveNotes([]);
  renderModal();
  showToast('Wyczyszczono uwagi');
}

async function copyReportToClipboard() {
  const notes = loadNotes();
  if (!notes.length) {
    showToast('Brak uwag do skopiowania');
    return;
  }
  const md = formatMarkdownReport(notes);
  try {
    await navigator.clipboard.writeText(md);
    haptic(25);
    showToast(`Skopiowano raport (${notes.length}) do schowka`);
  } catch {
    showToast('Przeglądarka zablokowała schowek — użyj Pobierz .md lub Udostępnij');
  }
}

async function shareReport() {
  const notes = loadNotes();
  if (!notes.length) {
    showToast('Brak uwag do udostępnienia');
    return;
  }
  const md = formatMarkdownReport(notes);
  try {
    await navigator.share({
      title: `Oddech Lab v${APP_VERSION} — uwagi`,
      text: md
    });
  } catch (err) {
    if (err?.name !== 'AbortError') {
      showToast('Nie udało się otworzyć udostępniania');
    }
  }
}

function downloadReport() {
  const notes = loadNotes();
  if (!notes.length) {
    showToast('Brak uwag do pobrania');
    return;
  }
  const md = formatMarkdownReport(notes);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `oddech-lab-uwagi-v${APP_VERSION}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Pobrano plik z uwagami');
}

function clearHighlight() {
  if (highlightTimer) {
    clearTimeout(highlightTimer);
    highlightTimer = null;
  }
  if (highlightedEl) {
    highlightedEl.classList.remove('dev-picker-highlight');
    highlightedEl = null;
  }
}

function onPickerClickCapture(e) {
  if (!isPickerActive) return;
  const banner = document.getElementById('dev-picker-banner');
  if (banner && banner.contains(e.target)) return;

  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();

  const targetEl = e.target.closest('button, a, input, select, textarea, summary, label, [data-action], [data-change-action], .card, .stat-card, .summary-card') || e.target;
  clearHighlight();
  highlightedEl = targetEl;
  highlightedEl.classList.add('dev-picker-highlight');
  pendingTarget = describeElement(targetEl);
  haptic(25);

  highlightTimer = setTimeout(() => {
    clearHighlight();
    disablePicker();
    openModal();
  }, 220);
}

function onPickerBlockCapture(e) {
  if (!isPickerActive) return;
  const banner = document.getElementById('dev-picker-banner');
  if (banner && banner.contains(e.target)) return;
  e.preventDefault();
  e.stopPropagation();
}

function enablePicker() {
  if (isPickerActive) return;
  isPickerActive = true;
  document.body.classList.add('dev-picker-active');
  document.addEventListener('click', onPickerClickCapture, true);
  document.addEventListener('change', onPickerBlockCapture, true);
  document.addEventListener('submit', onPickerBlockCapture, true);
  syncFab();
}

function disablePicker() {
  if (!isPickerActive) return;
  isPickerActive = false;
  clearHighlight();
  document.body.classList.remove('dev-picker-active');
  document.removeEventListener('click', onPickerClickCapture, true);
  document.removeEventListener('change', onPickerBlockCapture, true);
  document.removeEventListener('submit', onPickerBlockCapture, true);
  syncFab();
}

export function setReviewerMode(enabled) {
  isReviewActive = Boolean(enabled);
  try {
    localStorage.setItem(REVIEW_MODE_KEY, isReviewActive ? '1' : '0');
  } catch {
    // ignore storage errors
  }

  const versionBtn = document.getElementById('app-version-btn');
  if (versionBtn) versionBtn.classList.toggle('review-on', isReviewActive);

  if (isReviewActive) {
    mountReviewerUi();
    syncFab();
    showToast(`Tryb recenzenta włączony (v${APP_VERSION})`);
  } else {
    disablePicker();
    closeModal();
    syncFab();
    showToast('Tryb recenzenta wyłączony');
  }
}

function setupVersionHoldTrigger() {
  const btn = document.getElementById('app-version-btn');
  if (!btn) return;
  btn.textContent = `v${APP_VERSION}`;

  let holdTimer = null;
  let startX = 0;
  let startY = 0;
  let triggeredByHold = false;

  const cancelHold = () => {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    btn.classList.remove('holding');
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    cancelHold();
    triggeredByHold = false;
    startX = e.clientX;
    startY = e.clientY;
    btn.classList.add('holding');
    holdTimer = setTimeout(() => {
      holdTimer = null;
      triggeredByHold = true;
      btn.classList.remove('holding');
      haptic([30, 50, 30]);
      setReviewerMode(!isReviewActive);
    }, HOLD_DURATION_MS);
  });

  btn.addEventListener('pointermove', (e) => {
    if (!holdTimer) return;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > HOLD_MOVE_TOLERANCE_PX) {
      cancelHold();
    }
  });

  btn.addEventListener('pointerup', cancelHold);
  btn.addEventListener('pointercancel', cancelHold);
  btn.addEventListener('pointerleave', cancelHold);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());

  btn.addEventListener('click', () => {
    if (triggeredByHold) {
      triggeredByHold = false;
      return;
    }
    showToast(
      isReviewActive
        ? `Oddech Lab v${APP_VERSION} — tryb recenzenta aktywny`
        : `Oddech Lab v${APP_VERSION} — przytrzymaj 3 s, aby włączyć tryb recenzenta`
    );
  });
}

export function initReviewerMode() {
  setupVersionHoldTrigger();
  let savedActive = false;
  try {
    savedActive = localStorage.getItem(REVIEW_MODE_KEY) === '1';
  } catch {
    savedActive = false;
  }
  const urlActive = new URLSearchParams(window.location.search).get('review') === '1';
  if (savedActive || urlActive) {
    isReviewActive = true;
    const versionBtn = document.getElementById('app-version-btn');
    if (versionBtn) versionBtn.classList.add('review-on');
    mountReviewerUi();
    syncFab();
  }
}
