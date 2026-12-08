import { MEASURE_SAFEGUARD_SIGNAL_SEC } from './constants.js';
import { mergeActionMaps } from './utils.js';
import { store, saveState, registerViewRefresher, registerStorageNoticeHandler } from './state.js';
import {
  haptic,
  initAudioUnlock,
  playSound,
  syncBreathSoundControls,
  syncScreenWakeLock
} from './audio.js';
import {
  hideToast,
  showToast,
  applyTheme,
  applyFontSize
} from './ui-toast.js';
import * as startUi from './ui-start.js';
import * as labUi from './ui-lab.js';
import * as settingsUi from './ui-settings.js';
import { initReviewerMode } from './dev-notes.js';

const { renderStart, updateMeasureClockDisplay } = startUi;
const { renderLab, handleLabSectionToggle } = labUi;
const { renderSettings, openSettingsSub, initStoragePersistence, setupPwaInstallListeners } = settingsUi;

export function switchView(viewName) {
  store.ui.activeView = viewName;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const viewEl = document.getElementById(`view-${viewName}`);
  if (viewEl) viewEl.classList.add('active');

  document.querySelectorAll('.nav-btn').forEach(b => {
    const isActive = b.dataset.view === viewName;
    b.classList.toggle('active', isActive);
    if (isActive) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });

  if (viewName === 'start') renderStart();
  if (viewName === 'lab') renderLab();
  if (viewName === 'settings') {
    openSettingsSub(null);
    renderSettings();
  }
  window.scrollTo(0, 0);
}

registerViewRefresher(({ start, lab, labIfActive, settings, settingsIfActive }) => {
  if (start) renderStart();
  const isLabActive = document.getElementById('view-lab').classList.contains('active');
  const isSettingsActive = document.getElementById('view-settings').classList.contains('active');
  if (lab || (labIfActive && isLabActive)) renderLab();
  if (settings || (settingsIfActive && isSettingsActive)) renderSettings();
});

function checkBackgroundTimers() {
  const { state } = store;
  if (state.activeMeasure) {
    const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(state.activeMeasure.startedAt).getTime()) / 1000));
    if (elapsedSec >= MEASURE_SAFEGUARD_SIGNAL_SEC && !state.activeMeasure.safeguard7mNotified) {
      state.activeMeasure.safeguard7mNotified = true;
      saveState();
      playSound('safeguard');
      haptic([40, 100, 40, 100, 40]);
      showToast('Minęło 7 minut pomiaru — zatrzymaj stoper, jeśli papieros już zgasł');
    }
    if (document.getElementById('measure-modal').classList.contains('open')) {
      updateMeasureClockDisplay();
    }
  }

  if (state.activeDelay) {
    const remSec = Math.floor((new Date(state.activeDelay.targetAt).getTime() - Date.now()) / 1000);
    if (remSec <= 0 && !state.activeDelay.notified) {
      state.activeDelay.notified = true;
      saveState();
      playSound('delayComplete');
      haptic([30, 80, 30]);
      showToast('Czas odroczenia minął — możesz spokojnie podjąć decyzję');
    }
  }

  if (document.getElementById('view-start').classList.contains('active')) {
    renderStart();
  }
}

/* ================= AKCJE ================= */
// Każdy moduł widoku eksportuje własne mapy akcji; tutaj tylko je łączymy.
// Akcje potrzebujące nawigacji (switchView) zostają w app.js.
const appClickActions = {
  'hide-toast': () => hideToast(),
  'switch-view': (el) => switchView(el.dataset.view),
  'open-baseline-settings': () => {
    switchView('settings');
    openSettingsSub('params');
  }
};

const clickActions = mergeActionMaps(appClickActions, startUi.clickActions, labUi.clickActions, settingsUi.clickActions);
const changeActions = mergeActionMaps(startUi.changeActions, settingsUi.changeActions);
const inputActions = mergeActionMaps(startUi.inputActions);
const backdropActions = mergeActionMaps(startUi.backdropActions, settingsUi.backdropActions);

function setupEventDelegation() {
  document.addEventListener('click', (e) => {
    const backdrop = e.target.closest('[data-backdrop-close]');
    if (backdrop && e.target === backdrop) {
      const close = backdropActions[backdrop.dataset.backdropClose];
      if (close) { close(backdrop, e); return; }
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl || actionEl.disabled) return;
    const handler = clickActions[actionEl.dataset.action];
    if (handler) handler(actionEl, e);
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change-action]');
    const handler = el && changeActions[el.dataset.changeAction];
    if (handler) handler(el, e);
  });

  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-input-action]');
    const handler = el && inputActions[el.dataset.inputAction];
    if (handler) handler(el, e);
  });

  document.addEventListener('toggle', (e) => {
    if (e.target instanceof HTMLDetailsElement && e.target.dataset.labSection) {
      handleLabSectionToggle(e.target.dataset.labSection, e.target.open);
    }
  }, true);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncScreenWakeLock();
      checkBackgroundTimers();
    }
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

const STORAGE_NOTICE_TEXT = {
  'corrupt-backed-up': 'Nie udało się odczytać zapisanych danych. Ich kopia została zachowana w pamięci przeglądarki — aplikacja zaczyna od czystej karty.',
  'corrupt-not-backed-up': 'Nie udało się odczytać zapisanych danych ani zrobić ich kopii. Jeśli masz plik eksportu JSON, możesz go zaimportować w Ustawieniach.',
  'read-failed': 'Przeglądarka nie pozwala odczytać danych. Wpisy mogą nie zostać zapamiętane.',
  'save-failed': 'Nie udało się zapisać danych w telefonie (brak miejsca lub tryb prywatny). Warto zrobić eksport JSON w Ustawieniach.'
};

function setupStorageNotices() {
  registerStorageNoticeHandler((kind) => {
    const msg = STORAGE_NOTICE_TEXT[kind];
    // Odroczone, aby komunikat o zapisie nie został zasłonięty zwykłym toastem „Zapisano”.
    if (msg) setTimeout(() => showToast(msg), 0);
  });
}

/* ================= BOOTSTRAP ================= */
initAudioUnlock();
setupPwaInstallListeners();
setupEventDelegation();
registerServiceWorker();

applyTheme();
applyFontSize();
syncBreathSoundControls();
renderStart();
setupStorageNotices();
initStoragePersistence();
initReviewerMode();
setInterval(checkBackgroundTimers, 1000);
