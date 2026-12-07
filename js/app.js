import { MEASURE_SAFEGUARD_SIGNAL_SEC } from './constants.js';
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
import {
  renderStart,
  handleSmokedTap,
  handleSkippedTap,
  undoLastEvent,
  editLastEvent,
  editEventById,
  deleteEventById,
  closeContextSheet,
  selectEventTrigger,
  selectCravingLevel,
  saveEditedEventDuration,
  openMeasureModal,
  closeMeasureModal,
  startMeasureTimer,
  stopMeasureTimer,
  cancelMeasureTimer,
  onMeasureTimeInput,
  adjustPendingMeasure,
  setPendingMeasureToAvg,
  updateMeasureDoneButtons,
  updateMeasureClockDisplay,
  saveMeasureResult,
  discardMeasureResult,
  resolveSafeguard,
  openSosModal,
  closeSosModal,
  switchSosTab,
  selectSosTrigger,
  cycleSubstitute,
  toggleSosTimer,
  finishSos,
  startDelay,
  resolveDelay,
  cancelDelay
} from './ui-start.js';
import {
  renderLab,
  setLabTab,
  setLabRange,
  handleLabSectionToggle,
  adjustCalcReduction,
  setCalcReduction,
  stepWithdrawalGuideDay,
  resetWithdrawalGuideDay,
  fillPiggyPreset,
  saveSavingsGoal,
  clearSavingsGoal
} from './ui-lab.js';
import {
  renderSettings,
  openSettingsSub,
  setTheme,
  toggleTheme,
  setFontSize,
  setSoundLevel,
  previewCurrentSound,
  setBreathSound,
  saveUxSettings,
  setPhase,
  saveNumericSettings,
  clearManualBaseline,
  applySubstitutePreset,
  deleteDurationSample,
  addTrigger,
  deleteTrigger,
  addSubstitute,
  deleteSubstitute,
  exportJSON,
  exportCSV,
  importJSON,
  closeImportModal,
  confirmImportMerge,
  confirmImportReplace,
  resetAllData,
  initStoragePersistence,
  requestManualStoragePersist,
  triggerPwaInstall,
  setupPwaInstallListeners
} from './ui-settings.js';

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

function setupEventDelegation() {
  document.addEventListener('click', (e) => {
    const backdrop = e.target.closest('[data-backdrop-close]');
    if (backdrop && e.target === backdrop) {
      switch (backdrop.dataset.backdropClose) {
        case 'context-sheet': closeContextSheet(); return;
        case 'sos-modal': closeSosModal(); return;
        case 'measure-modal': closeMeasureModal(); return;
        case 'import-modal': closeImportModal(); return;
      }
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    if (actionEl.disabled) return;

    const { action } = actionEl.dataset;
    switch (action) {
      // Global & Navigation
      case 'hide-toast': hideToast(); break;
      case 'toggle-theme': toggleTheme(); break;
      case 'switch-view': switchView(actionEl.dataset.view); break;

      // Start & Events
      case 'smoked-tap': handleSmokedTap(); break;
      case 'skipped-tap': handleSkippedTap(); break;
      case 'open-sos-modal': openSosModal(actionEl.dataset.tab || 'sos'); break;
      case 'edit-last-event': editLastEvent(); break;
      case 'undo-last-event': undoLastEvent(); break;
      case 'edit-event': editEventById(actionEl.dataset.id); break;
      case 'delete-event': deleteEventById(actionEl.dataset.id); break;

      // Context Sheet
      case 'close-context-sheet': closeContextSheet(); break;
      case 'select-event-trigger': selectEventTrigger(actionEl.dataset.id); break;
      case 'select-craving-level': selectCravingLevel(Number(actionEl.dataset.lvl)); break;
      case 'save-edited-duration': saveEditedEventDuration(); break;

      // SOS & Delay
      case 'close-sos-modal': closeSosModal(); break;
      case 'switch-sos-tab': switchSosTab(actionEl.dataset.tab); break;
      case 'select-sos-trigger': selectSosTrigger(actionEl.dataset.id); break;
      case 'cycle-substitute': cycleSubstitute(); break;
      case 'toggle-sos-timer': toggleSosTimer(); break;
      case 'finish-sos': finishSos(actionEl.dataset.outcome); break;
      case 'start-delay': startDelay(Number(actionEl.dataset.minutes)); break;
      case 'resolve-delay': resolveDelay(actionEl.dataset.outcome); break;
      case 'cancel-delay': cancelDelay(); break;

      // Standalone Measure Timer & Safeguard
      case 'open-measure-modal': openMeasureModal(); break;
      case 'close-measure-modal': closeMeasureModal(); break;
      case 'start-measure': startMeasureTimer(); break;
      case 'stop-measure': stopMeasureTimer(); break;
      case 'cancel-measure': cancelMeasureTimer(); break;
      case 'adjust-pending-measure': adjustPendingMeasure(Number(actionEl.dataset.delta)); break;
      case 'pending-measure-to-avg': setPendingMeasureToAvg(); break;
      case 'save-measure-result': saveMeasureResult(actionEl.dataset.addSmoked === 'true'); break;
      case 'discard-measure-result': discardMeasureResult(); break;
      case 'resolve-safeguard': {
        const rawChoice = actionEl.dataset.choice;
        const choice = /^\d+$/.test(rawChoice) ? Number(rawChoice) : rawChoice;
        resolveSafeguard(choice);
        break;
      }

      // Lab (Wykresy)
      case 'set-lab-tab': setLabTab(actionEl.dataset.tab); break;
      case 'set-lab-range': setLabRange(actionEl.dataset.range); break;
      case 'adjust-calc-reduction': adjustCalcReduction(Number(actionEl.dataset.delta)); break;
      case 'set-calc-reduction': setCalcReduction(actionEl.dataset.val); break;
      case 'step-guide-day': stepWithdrawalGuideDay(Number(actionEl.dataset.delta)); break;
      case 'reset-guide-day': resetWithdrawalGuideDay(); break;
      case 'fill-piggy-preset': fillPiggyPreset(actionEl.dataset.name, Number(actionEl.dataset.amount)); break;
      case 'save-savings-goal': saveSavingsGoal(); break;
      case 'clear-savings-goal': clearSavingsGoal(); break;
      case 'open-baseline-settings':
        switchView('settings');
        openSettingsSub('params');
        break;

      // Settings & Backup
      case 'open-settings-sub': openSettingsSub(actionEl.dataset.sub || null); break;
      case 'set-theme': setTheme(actionEl.dataset.theme); break;
      case 'set-font-size': setFontSize(actionEl.dataset.size); break;
      case 'set-sound-level': setSoundLevel(actionEl.dataset.level); break;
      case 'preview-sound': previewCurrentSound(); break;
      case 'set-phase': setPhase(actionEl.dataset.phase); break;
      case 'clear-manual-baseline': clearManualBaseline(); break;
      case 'apply-sub-preset': applySubstitutePreset(actionEl.dataset.preset); break;
      case 'delete-duration-sample': deleteDurationSample(actionEl.dataset.id); break;
      case 'add-trigger': addTrigger(); break;
      case 'delete-trigger': deleteTrigger(actionEl.dataset.id); break;
      case 'add-substitute': addSubstitute(); break;
      case 'delete-substitute': deleteSubstitute(actionEl.dataset.id); break;
      case 'request-storage-persist': requestManualStoragePersist(); break;
      case 'trigger-pwa-install': triggerPwaInstall(); break;
      case 'export-json': exportJSON(); break;
      case 'export-csv': exportCSV(); break;
      case 'close-import-modal': closeImportModal(); break;
      case 'confirm-import-merge': confirmImportMerge(); break;
      case 'confirm-import-replace': confirmImportReplace(); break;
      case 'reset-all-data': resetAllData(); break;
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change-action]');
    if (!el) return;
    switch (el.dataset.changeAction) {
      case 'set-breath-sound': setBreathSound(el.checked, true); break;
      case 'save-ux-settings': saveUxSettings(); break;
      case 'save-numeric-settings': saveNumericSettings(); break;
      case 'update-measure-done-buttons': updateMeasureDoneButtons(); break;
      case 'import-json': importJSON(el); break;
    }
  });

  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-input-action]');
    if (!el) return;
    if (el.dataset.inputAction === 'measure-time-input') {
      onMeasureTimeInput();
    }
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
setInterval(checkBackgroundTimers, 1000);
