import {
  SUBSTITUTE_PRESETS,
  createDefaultState
} from './constants.js';
import {
  genId,
  escapeHtml,
  formatMMSS,
  formatDurationHuman,
  formatPLN,
  formatIntervalHuman,
  formatCigsCount,
  formatPolishCount
} from './utils.js';
import {
  store,
  saveState,
  getAvgCostPerCig,
  applyPhaseChange,
  refreshViews
} from './state.js';
import {
  getTimedMeasurements,
  getRealAvgSmokeSeconds,
  getObservationBaselineInfo
} from './analytics.js';
import {
  buildExportJsonPayload,
  buildExportCsvContent,
  analyzeImportPlan,
  applyImportMergePlan,
  buildReplacedStateFromImport
} from './backup.js';
import {
  haptic,
  getSoundLevel,
  playSound,
  syncBreathSoundControls
} from './audio.js';
import {
  showToast,
  applyTheme,
  applyFontSize,
  downloadFile
} from './ui-toast.js';

export function openSettingsSub(subName) {
  store.ui.activeSettingsSub = subName || null;
  document.querySelectorAll('#view-settings .settings-pane').forEach(p => p.classList.remove('active'));
  const targetId = store.ui.activeSettingsSub ? `settings-pane-${store.ui.activeSettingsSub}` : 'settings-menu';
  const targetEl = document.getElementById(targetId) || document.getElementById('settings-menu');
  if (targetEl) targetEl.classList.add('active');
  window.scrollTo(0, 0);
}

export function setFontSize(size) {
  store.state.settings.fontSize = size;
  saveState();
  applyFontSize();
  renderSettings();
}

export function setTheme(theme) {
  store.state.settings.theme = theme;
  saveState();
  applyTheme();
  renderSettings();
}

export function toggleTheme() {
  haptic(12);
  setTheme(store.state.settings.theme === 'paper' ? 'graphite' : 'paper');
}

export function setSoundLevel(level) {
  const normalized = ['off', 'gentle', 'clear'].includes(level) ? level : 'gentle';
  store.state.settings.soundLevel = normalized;
  saveState();
  renderSettings();
  syncBreathSoundControls();
  if (normalized !== 'off') {
    playSound('skipped');
  }
}

export function previewCurrentSound() {
  if (getSoundLevel() === 'off') {
    showToast('Dźwięki są wyłączone — wybierz Delikatne lub Wyraźne, aby odsłuchać');
    return;
  }
  playSound('skipped');
}

export function setBreathSound(enabled, fromUser = false) {
  const turnOn = !!enabled;
  store.state.settings.breathSound = turnOn;
  if (turnOn && getSoundLevel() === 'off') {
    store.state.settings.soundLevel = 'gentle';
    if (fromUser) showToast('Włączono delikatne dźwięki dla oddechu w SOS');
  }
  saveState();
  syncBreathSoundControls();
  if (document.getElementById('view-settings').classList.contains('active')) {
    renderSettings();
  }
  if (fromUser && turnOn && !store.ui.sos.startedAt) {
    playSound('breathIn', { forceBreath: true });
  }
}

export function renderSettings() {
  const { state, ui } = store;
  const isPaper = state.settings.theme === 'paper';
  document.getElementById('theme-btn-graphite').classList.toggle('active', !isPaper);
  document.getElementById('theme-btn-paper').classList.toggle('active', isPaper);

  const fs = state.settings.fontSize || 'normal';
  document.getElementById('font-btn-normal').classList.toggle('active', fs === 'normal');
  document.getElementById('font-btn-large').classList.toggle('active', fs === 'large');
  document.getElementById('font-btn-xlarge').classList.toggle('active', fs === 'xlarge');

  const snd = getSoundLevel();
  ['off', 'gentle', 'clear'].forEach(lvl => {
    const btn = document.getElementById(`sound-btn-${lvl}`);
    if (btn) {
      const isSelected = snd === lvl;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }
  });
  syncBreathSoundControls();

  const isObs = state.settings.phase === 'observation';
  document.getElementById('phase-btn-obs').classList.toggle('active', isObs);
  document.getElementById('phase-btn-quit').classList.toggle('active', !isObs);
  document.getElementById('phase-desc').textContent = isObs
    ? 'Zbierasz bazę bez presji — aplikacja wyznacza z pełnych dni Twoją dzienną liczbę papierosów, typowy odstęp (medianę) oraz godziny snu.'
    : 'Ograniczasz lub rzucasz palenie — oszczędności i odzyskany czas liczą się względem Twojej bazy wyłącznie w godzinach aktywności (bez snu).';

  document.getElementById('set-autoclose').checked = !!state.settings.autoCloseSheet;
  document.getElementById('set-show-craving').checked = !!state.settings.showCravingLevel;

  document.getElementById('set-price').value = state.settings.packPrice;
  document.getElementById('set-per-pack').value = state.settings.cigsPerPack;
  document.getElementById('set-default-min').value = state.settings.minutesPerCig;

  const baseline = getObservationBaselineInfo();
  const manualInput = document.getElementById('set-baseline-cigs');
  const resetManualBtn = document.getElementById('reset-manual-baseline-btn');
  if (manualInput) {
    manualInput.value = baseline.manualBaselineCigs !== null ? baseline.manualBaselineCigs : '';
    manualInput.placeholder = baseline.autoBaselineCigs !== null
      ? `Auto z Obserwacji: ${formatCigsCount(baseline.autoBaselineCigs)} szt./dzień`
      : 'Auto z okresu Obserwacji';
  }
  if (resetManualBtn) {
    resetManualBtn.style.display = baseline.manualBaselineCigs !== null ? 'inline-flex' : 'none';
  }

  const baseSummaryEl = document.getElementById('settings-baseline-summary');
  if (baseSummaryEl) {
    let baseLabelHtml;
    if (baseline.source === 'manual') {
      const autoNote = baseline.autoBaselineCigs !== null
        ? ` <span class="muted">(z Obserwacji: ${formatCigsCount(baseline.autoBaselineCigs)} szt.)</span>`
        : '';
      baseLabelHtml = `<strong class="mono c-text">${formatCigsCount(baseline.cigsPerDay)} szt./dzień</strong> (ustawiona ręcznie)${autoNote}`;
    } else if (baseline.source === 'full') {
      const daysTxt = formatPolishCount(baseline.fullDaysCount, 'pełnego dnia', 'pełnych dni', 'pełnych dni');
      baseLabelHtml = `<strong class="mono c-text">${formatCigsCount(baseline.cigsPerDay)} szt./dzień</strong> (mediana z ${daysTxt} Obserwacji)`;
    } else if (baseline.source === 'provisional') {
      baseLabelHtml = `<strong class="mono c-text">~${formatCigsCount(baseline.cigsPerDay)} szt./dzień</strong> (szacunek wstępny — trwa 1. doba Obserwacji)`;
    } else {
      baseLabelHtml = `<strong class="c-amber">brak bazy</strong> — używaj trybu Obserwacja przez 1–3 dni lub wpisz dzienną liczbę sztuk poniżej`;
    }
    const gapStr = baseline.baselineGapMin ? formatIntervalHuman(baseline.baselineGapMin) : 'brak (min. 2 szt. w dzień)';
    const sleepStr = formatDurationHuman(baseline.sleepHoursPerDay * 3600);
    const winSource = baseline.windowDetected ? 'wykryte z wpisów' : 'domyślne';
    baseSummaryEl.innerHTML = `
      <div>Twoja baza dzienna: ${baseLabelHtml}</div>
      <div class="mt-4">Typowy odstęp w dzień (mediana): <strong class="mono c-text">${gapStr}</strong></div>
      <div class="mt-4">Okno dnia (bez snu): <strong class="mono c-text">${baseline.wakeStartLabel}–${baseline.wakeEndLabel}</strong> (${winSource}, pominięty sen: ~${sleepStr})</div>
    `;
  }

  const avgCost = getAvgCostPerCig();
  const realAvgSec = getRealAvgSmokeSeconds();
  const timedCount = getTimedMeasurements().length;

  const fsLabels = { normal: 'Normalny', large: 'Duży', xlarge: 'Bardzo duży' };
  const sndLabels = { off: 'Dźwięk: wył.', gentle: 'Dźwięk: delikatny', clear: 'Dźwięk: wyraźny' };
  const subApp = document.getElementById('settings-sub-appearance');
  if (subApp) {
    subApp.textContent = `${isPaper ? 'Ciepły papier' : 'Grafit'} · ${fsLabels[fs] || 'Normalny'} · ${sndLabels[snd] || 'Dźwięk: delikatny'}`;
  }
  const subParams = document.getElementById('settings-sub-params');
  if (subParams) {
    const basePart = baseline.cigsPerDay ? ` · baza ${formatCigsCount(baseline.cigsPerDay)}/dzień` : '';
    subParams.textContent = `${isObs ? 'Obserwacja' : 'Rzucanie'} · ${formatPLN(avgCost)}/szt.${basePart}`;
  }
  const subTrig = document.getElementById('settings-sub-triggers');
  if (subTrig) {
    subTrig.textContent = formatPolishCount(state.settings.triggers.length, 'pozycja', 'pozycje', 'pozycji');
  }
  const subSubs = document.getElementById('settings-sub-substitutes');
  if (subSubs) {
    subSubs.textContent = formatPolishCount(state.settings.substitutes.length, 'pozycja', 'pozycje', 'pozycji');
  }
  const subData = document.getElementById('settings-sub-data');
  if (subData) {
    const persistLabel = ui.storagePersistState === 'persisted' ? ' · Pamięć chroniona' : '';
    subData.textContent = `${formatPolishCount(state.events.length, 'wpis', 'wpisy', 'wpisów')} · JSON / CSV${persistLabel}`;
  }
  renderStorageAndInstallUI();

  const calcHint = document.getElementById('settings-calc-hint');
  if (calcHint) {
    calcHint.innerHTML = `
      <div>Średni koszt 1 papierosa: <strong class="mono c-text">${formatPLN(avgCost)}</strong></div>
      <div class="mt-4">Realna średnia ze stopera: <strong class="mono c-text">${realAvgSec ? formatMMSS(realAvgSec) : 'brak pomiarów'}</strong>${timedCount > 0 ? ` (${timedCount} pomiarów)` : ''}</div>
    `;
  }

  const samples = Array.isArray(state.smokeDurationSamples) ? state.smokeDurationSamples : [];
  const samplesSummary = document.getElementById('settings-samples-summary');
  const samplesList = document.getElementById('settings-samples-list');
  if (samplesSummary) {
    samplesSummary.textContent = `Zapisane pomiary ze stopera (${samples.length})`;
  }
  if (samplesList) {
    if (samples.length === 0) {
      samplesList.innerHTML = `<div class="muted fs-sm" style="padding:4px 0;">Brak zapisanych pomiarów ze stopera.</div>`;
    } else {
      samplesList.innerHTML = samples.slice().reverse().map(s => {
        const d = new Date(s.timestamp);
        const dateStr = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        return `
          <div class="list-item">
            <div>
              <span class="mono fw-600 c-amber">${formatMMSS(s.durationSeconds)}</span>
              <span class="muted fs-sm ml-8">${dateStr}</span>
            </div>
            <button type="button" class="del-btn" aria-label="Usuń pomiar ${formatMMSS(s.durationSeconds)} z ${dateStr}" data-action="delete-duration-sample" data-id="${escapeHtml(s.id)}">✕</button>
          </div>
        `;
      }).join('');
    }
  }

  document.getElementById('settings-triggers-list').innerHTML = state.settings.triggers.map(t => `
    <div class="list-item">
      <span>${escapeHtml(t.label)}</span>
      <button type="button" class="del-btn" aria-label="Usuń wyzwalacz ${escapeHtml(t.label)}" data-action="delete-trigger" data-id="${escapeHtml(t.id)}">✕</button>
    </div>
  `).join('');

  document.getElementById('new-sub-trigger').innerHTML = state.settings.triggers.map(t => `
    <option value="${escapeHtml(t.id)}">${escapeHtml(t.label)}</option>
  `).join('');

  document.getElementById('settings-subs-list').innerHTML = state.settings.substitutes.map(s => {
    const trig = state.settings.triggers.find(t => t.id === s.triggerId);
    return `
      <div class="list-item">
        <div>
          <div class="fs-xs c-slate">${escapeHtml(trig ? trig.label : 'Ogólny')}</div>
          <div>${escapeHtml(s.label)}</div>
        </div>
        <button type="button" class="del-btn" aria-label="Usuń zamiennik" data-action="delete-substitute" data-id="${escapeHtml(s.id)}">✕</button>
      </div>
    `;
  }).join('');
}

export function setPhase(phase) {
  if (!applyPhaseChange(phase)) return;
  store.ui.guideSelectedDay = null;
  store.ui.labTab = phase === 'quitting' ? 'progress' : 'habits';
  saveState();
  refreshViews({ start: true, settings: true, labIfActive: true });
}

export function saveUxSettings() {
  store.state.settings.autoCloseSheet = document.getElementById('set-autoclose').checked;
  store.state.settings.showCravingLevel = document.getElementById('set-show-craving').checked;
  saveState();
  refreshViews({ start: true, settings: true });
}

export function saveNumericSettings() {
  const { settings } = store.state;
  const price = parseFloat(String(document.getElementById('set-price').value).replace(',', '.'));
  const perPack = parseInt(document.getElementById('set-per-pack').value, 10);
  const defMin = parseFloat(String(document.getElementById('set-default-min').value).replace(',', '.'));
  const manualEl = document.getElementById('set-baseline-cigs');
  if (price > 0) settings.packPrice = price;
  if (perPack > 0) settings.cigsPerPack = perPack;
  if (defMin > 0) settings.minutesPerCig = defMin;
  if (manualEl) {
    const rawManual = manualEl.value.trim();
    if (rawManual === '') {
      settings.manualBaselineCigsPerDay = null;
    } else {
      const parsedManual = parseFloat(rawManual.replace(',', '.'));
      if (Number.isFinite(parsedManual) && parsedManual > 0) {
        settings.manualBaselineCigsPerDay = Math.min(120, Math.round(parsedManual * 10) / 10);
      }
    }
  }
  saveState();
  refreshViews({ start: true, settings: true, labIfActive: true });
  const baseInfo = getObservationBaselineInfo();
  const baseToast = baseInfo.cigsPerDay ? ` · baza: ${formatCigsCount(baseInfo.cigsPerDay)} szt./dzień` : '';
  showToast(`Zapisano · koszt 1 szt.: ${formatPLN(getAvgCostPerCig())}${baseToast}`);
}

export function clearManualBaseline() {
  store.state.settings.manualBaselineCigsPerDay = null;
  saveState();
  refreshViews({ settings: true, labIfActive: true });
  const baseInfo = getObservationBaselineInfo();
  showToast(baseInfo.autoBaselineCigs
    ? `Przywrócono bazę z Obserwacji: ${formatCigsCount(baseInfo.autoBaselineCigs)} szt./dzień`
    : 'Przywrócono automatyczne wyliczanie bazy z Obserwacji');
}

export function applySubstitutePreset(presetKey) {
  const preset = SUBSTITUTE_PRESETS[presetKey];
  if (!preset) return;
  const name = presetKey === 'gentle' ? 'Łagodny (70+)' : 'Standardowy (AuDHD)';
  if (!confirm(`Podmienić obecną listę zamienników SOS na zestaw „${name}”?`)) return;
  store.state.settings.substitutes = structuredClone(preset);
  saveState();
  renderSettings();
  showToast(`Załadowano zestaw: ${name}`);
}

export function deleteDurationSample(sampleId) {
  const { state } = store;
  if (!Array.isArray(state.smokeDurationSamples)) return;
  const sample = state.smokeDurationSamples.find(s => s.id === sampleId);
  if (!sample) return;
  if (!confirm(`Usunąć pomiar ${formatMMSS(sample.durationSeconds)} ze średniej?`)) return;
  state.smokeDurationSamples = state.smokeDurationSamples.filter(s => s.id !== sampleId);
  if (sample.linkedEventId) {
    const linked = state.events.find(e => e.id === sample.linkedEventId);
    if (linked && linked.durationSource === 'timer') {
      linked.durationSource = 'manual';
    }
  }
  saveState();
  refreshViews({ start: true, settings: true, labIfActive: true });
  showToast('Usunięto pomiar ze średniej');
}

export function addTrigger() {
  const input = document.getElementById('new-trigger-input');
  const label = input.value.trim();
  if (!label) return;
  store.state.settings.triggers.push({ id: genId('trg'), label });
  input.value = '';
  saveState();
  renderSettings();
}

export function deleteTrigger(id) {
  const { settings } = store.state;
  if (settings.triggers.length <= 1) {
    showToast('Zostaw przynajmniej jeden wyzwalacz');
    return;
  }
  const trig = settings.triggers.find(t => t.id === id);
  if (!confirm(`Usunąć wyzwalacz „${trig ? trig.label : ''}”?`)) return;
  settings.triggers = settings.triggers.filter(t => t.id !== id);
  saveState();
  renderSettings();
}

export function addSubstitute() {
  const input = document.getElementById('new-sub-input');
  const trigId = document.getElementById('new-sub-trigger').value;
  const label = input.value.trim();
  if (!label) return;
  store.state.settings.substitutes.push({ id: genId('sub'), triggerId: trigId, label });
  input.value = '';
  saveState();
  renderSettings();
}

export function deleteSubstitute(id) {
  if (!confirm('Usunąć ten zamiennik SOS?')) return;
  store.state.settings.substitutes = store.state.settings.substitutes.filter(s => s.id !== id);
  saveState();
  renderSettings();
}

/* ================= EXPORT / IMPORT ================= */
export function exportJSON() {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const payload = buildExportJsonPayload(now, store.state);
  downloadFile(JSON.stringify(payload, null, 2), `oddech-lab-backup-${dateStr}.json`, 'application/json');
  showToast('Pobrano kopię JSON (schemat v2)');
}

export function exportCSV() {
  const csv = buildExportCsvContent(store.state);
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadFile(csv, `oddech-lab-dane-${dateStr}.csv`, 'text/csv;charset=utf-8;');
  showToast('Pobrano plik CSV');
}

function openImportModal(fileName, parsed) {
  const plan = analyzeImportPlan(parsed, store.state);
  store.ui.pendingImportData = { fileName, parsed, plan };

  const schemaLabel = plan.schemaVersion >= 2 ? `schemat v${plan.schemaVersion}` : 'schemat v1 → aktualizacja do v2';
  const extras = [];
  if (plan.newTriggers.length > 0) extras.push(`+${plan.newTriggers.length} własny wyzwalacz`);
  if (plan.newSubs.length > 0) extras.push(`+${plan.newSubs.length} własny zamiennik`);
  if (plan.newSamples.length > 0) extras.push(`+${plan.newSamples.length} pomiar czasu`);

  document.getElementById('import-modal-summary').innerHTML = `
    <div class="fw-600 mb-4 break-word">${escapeHtml(fileName)}</div>
    <div class="muted fs-sm mb-8">Format: ${escapeHtml(schemaLabel)}</div>
    <div>Wpisy w pliku: <strong>${plan.totalEvents}</strong></div>
    <div>Nowe do dodania: <strong class="c-sage">${plan.newEvents.length}</strong>${plan.duplicateEvents > 0 ? ` <span class="muted">(pominięte duplikaty: ${plan.duplicateEvents})</span>` : ''}</div>
    ${extras.length > 0 ? `<div class="muted mt-4 fs-sm">Dodatkowo przy scalaniu: ${escapeHtml(extras.join(', '))}</div>` : ''}
  `;

  const mergeBtn = document.getElementById('import-merge-btn');
  if (plan.newEvents.length === 0 && plan.newSamples.length === 0 && plan.newTriggers.length === 0 && plan.newSubs.length === 0) {
    mergeBtn.textContent = 'Wszystkie wpisy są już zapisane (0 nowych)';
  } else {
    mergeBtn.textContent = `Połącz z obecnymi danymi (+${plan.newEvents.length} nowych)`;
  }

  document.getElementById('import-modal').classList.add('open');
}

export function closeImportModal() {
  store.ui.pendingImportData = null;
  document.getElementById('import-modal').classList.remove('open');
}

export function confirmImportMerge() {
  const { pendingImportData } = store.ui;
  if (!pendingImportData) return;
  const { plan, parsed } = pendingImportData;

  applyImportMergePlan(plan, parsed, store.state);
  saveState();
  refreshViews({ start: true, settings: true, lab: true });

  const added = plan.newEvents.length;
  const skipped = plan.duplicateEvents;
  closeImportModal();

  if (added === 0 && plan.newTriggers.length === 0 && plan.newSubs.length === 0 && plan.newSamples.length === 0) {
    showToast(`Brak nowych wpisów (pominięto ${skipped} duplikatów)`);
  } else {
    showToast(`Scalono: +${added} wpisów${skipped > 0 ? `, pominięto ${skipped} duplikatów` : ''}`);
  }
}

export function confirmImportReplace() {
  const { pendingImportData } = store.ui;
  if (!pendingImportData) return;
  if (store.state.events.length > 0) {
    if (!confirm('Zastąpić całą obecną historię i ustawienia danymi z tego pliku?')) return;
  }
  const { parsed, plan } = pendingImportData;
  store.state = buildReplacedStateFromImport(parsed, plan);
  store.ui.labTab = store.state.settings.phase === 'quitting' ? 'progress' : 'habits';
  store.ui.guideSelectedDay = null;

  saveState();
  applyTheme();
  applyFontSize();
  refreshViews({ start: true, settings: true, lab: true });
  closeImportModal();
  showToast(`Zastąpiono dane (${store.state.events.length} wpisów)`);
}

export function importJSON(fileInputEl) {
  const file = fileInputEl && fileInputEl.files && fileInputEl.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!parsed || !Array.isArray(parsed.events)) throw new Error('Invalid format');
      openImportModal(file.name, parsed);
    } catch (_) {
      showToast('Błąd pliku JSON');
    }
  };
  reader.readAsText(file);
  fileInputEl.value = '';
}

export function resetAllData() {
  if (!confirm('Czy na pewno chcesz usunąć całą historię i ustawienia? Warto najpierw zrobić Eksport JSON.')) return;
  if (!confirm('Drugie potwierdzenie: usunąć wszystkie dane bezpowrotnie?')) return;
  store.state = createDefaultState();
  store.ui.labTab = 'habits';
  store.ui.guideSelectedDay = null;
  store.ui.calcReduceBy = null;
  saveState();
  applyTheme();
  applyFontSize();
  refreshViews({ start: true, settings: true, labIfActive: true });
  showToast('Dane wyczyszczone');
}

/* ================= STORAGE PERSISTENCE & PWA INSTALL ================= */
function isRunningStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
         window.navigator.standalone === true;
}

export async function initStoragePersistence() {
  if (!navigator.storage || typeof navigator.storage.persisted !== 'function') {
    store.ui.storagePersistState = 'unsupported';
    renderStorageAndInstallUI();
    return;
  }
  try {
    let isPersisted = await navigator.storage.persisted();
    if (!isPersisted && typeof navigator.storage.persist === 'function') {
      isPersisted = await navigator.storage.persist();
    }
    store.ui.storagePersistState = isPersisted ? 'persisted' : 'not-persisted';
  } catch (_) {
    store.ui.storagePersistState = 'unsupported';
  }
  renderStorageAndInstallUI();
}

export async function requestManualStoragePersist() {
  if (!navigator.storage || typeof navigator.storage.persist !== 'function') {
    showToast('Ta przeglądarka nie obsługuje ręcznej blokady pamięci');
    return;
  }
  try {
    const granted = await navigator.storage.persist();
    store.ui.storagePersistState = granted ? 'persisted' : 'not-persisted';
    renderSettings();
    if (granted) {
      showToast('Włączono trwałą ochronę pamięci przeglądarki');
    } else {
      showToast('Pełna ochrona włączy się po dodaniu aplikacji na ekran główny');
    }
  } catch (_) {
    showToast('Nie udało się zmienić ustawienia pamięci');
  }
}

export function renderStorageAndInstallUI() {
  const { storagePersistState, deferredInstallPrompt } = store.ui;
  const box = document.getElementById('persist-status-box');
  const titleEl = document.getElementById('persist-status-title');
  const descEl = document.getElementById('persist-status-desc');
  const reqBtn = document.getElementById('persist-request-btn');

  if (box && titleEl && descEl && reqBtn) {
    if (storagePersistState === 'persisted') {
      box.classList.add('ok');
      titleEl.style.color = 'var(--sage)';
      titleEl.textContent = '✓ Aktywna ochrona pamięci przeglądarki';
      descEl.textContent = 'System oznaczył dane Oddech Lab jako trwałe i nie wyczyści ich automatycznie przy braku miejsca. Mimo to warto co jakiś czas pobrać kopię JSON poniżej.';
      reqBtn.style.display = 'none';
    } else if (storagePersistState === 'not-persisted') {
      box.classList.remove('ok');
      titleEl.style.color = 'var(--text)';
      titleEl.textContent = 'Standardowa pamięć przeglądarki';
      descEl.textContent = 'Dane są zapisane lokalnie. Aby zabezpieczyć je przed automatycznym czyszczeniem przez telefon, dodaj aplikację na ekran główny lub włącz trwałą ochronę.';
      reqBtn.style.display = (navigator.storage && typeof navigator.storage.persist === 'function') ? 'inline-flex' : 'none';
    } else if (storagePersistState === 'unsupported') {
      box.classList.remove('ok');
      titleEl.style.color = 'var(--text)';
      titleEl.textContent = 'Pamięć lokalna przeglądarki';
      descEl.textContent = 'Twoja przeglądarka przechowuje dane lokalnie, ale nie udostępnia funkcji blokady czyszczenia. Dodaj aplikację na ekran główny i wykonuj okresowo Eksport JSON.';
      reqBtn.style.display = 'none';
    }
  }

  const standalone = isRunningStandalone();
  const installedBadge = document.getElementById('pwa-installed-badge');
  const installInstr = document.getElementById('pwa-install-instructions');
  const installBtn = document.getElementById('pwa-install-btn');

  if (installedBadge && installInstr) {
    installedBadge.style.display = standalone ? 'block' : 'none';
    installInstr.style.display = standalone ? 'none' : 'block';
  }
  if (installBtn) {
    installBtn.style.display = (!standalone && deferredInstallPrompt) ? 'inline-flex' : 'none';
  }
}

export async function triggerPwaInstall() {
  const { ui } = store;
  if (!ui.deferredInstallPrompt) return;
  try {
    ui.deferredInstallPrompt.prompt();
    const choice = await ui.deferredInstallPrompt.userChoice;
    if (choice && choice.outcome === 'accepted') {
      ui.deferredInstallPrompt = null;
      showToast('Dodano aplikację do ekranu głównego');
    }
  } catch (_) {}
  renderStorageAndInstallUI();
}

export function setupPwaInstallListeners() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    store.ui.deferredInstallPrompt = e;
    renderStorageAndInstallUI();
  });

  window.addEventListener('appinstalled', () => {
    store.ui.deferredInstallPrompt = null;
    initStoragePersistence();
    renderStorageAndInstallUI();
  });
}

/* ================= AKCJE (delegacja zdarzeń w app.js) ================= */
export const clickActions = {
  'toggle-theme': () => toggleTheme(),
  'open-settings-sub': (el) => openSettingsSub(el.dataset.sub || null),
  'set-theme': (el) => setTheme(el.dataset.theme),
  'set-font-size': (el) => setFontSize(el.dataset.size),
  'set-sound-level': (el) => setSoundLevel(el.dataset.level),
  'preview-sound': () => previewCurrentSound(),
  'set-phase': (el) => setPhase(el.dataset.phase),
  'clear-manual-baseline': () => clearManualBaseline(),
  'apply-sub-preset': (el) => applySubstitutePreset(el.dataset.preset),
  'delete-duration-sample': (el) => deleteDurationSample(el.dataset.id),
  'add-trigger': () => addTrigger(),
  'delete-trigger': (el) => deleteTrigger(el.dataset.id),
  'add-substitute': () => addSubstitute(),
  'delete-substitute': (el) => deleteSubstitute(el.dataset.id),
  'request-storage-persist': () => requestManualStoragePersist(),
  'trigger-pwa-install': () => triggerPwaInstall(),
  'export-json': () => exportJSON(),
  'export-csv': () => exportCSV(),
  'close-import-modal': () => closeImportModal(),
  'confirm-import-merge': () => confirmImportMerge(),
  'confirm-import-replace': () => confirmImportReplace(),
  'reset-all-data': () => resetAllData()
};

export const changeActions = {
  'set-breath-sound': (el) => setBreathSound(el.checked, true),
  'save-ux-settings': () => saveUxSettings(),
  'save-numeric-settings': () => saveNumericSettings(),
  'import-json': (el) => importJSON(el)
};

export const backdropActions = {
  'import-modal': () => closeImportModal()
};
