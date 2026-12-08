import {
  SAFEGUARD_LIMIT_SEC,
  MEASURE_SAFEGUARD_SIGNAL_SEC,
  SOS_DURATION_SEC,
  LAST_EVENT_VISIBILITY_MS,
  AUTO_CLOSE_DELAY_MS,
  SMOKE_DEBOUNCE_MS,
  SOS_WAVE_STAGES
} from './constants.js';
import {
  genId,
  escapeHtml,
  isSameHabitDay,
  formatMMSS,
  formatDurationHuman,
  getSmokedEndMs
} from './utils.js';
import {
  store,
  saveState,
  createEvent,
  refreshViews
} from './state.js';
import {
  getTimedMeasurements,
  getRealAvgSmokeSeconds,
  getEffectiveAvgSmokeSeconds,
  getSubstituteStatsMap,
  getMatchingSubstitutes
} from './analytics.js';
import {
  haptic,
  playSound,
  isBreathSoundEnabled,
  syncBreathSoundControls,
  syncScreenWakeLock
} from './audio.js';
import { showToast } from './ui-toast.js';

/* ================= RENDER START ================= */
export function renderStart() {
  const { state } = store;
  const isObs = state.settings.phase === 'observation';
  const pill = document.getElementById('phase-pill');
  if (pill) {
    pill.textContent = isObs ? 'Obserwacja' : 'Rzucanie';
    pill.className = `pill ${isObs ? 'obs' : 'quit'}`;
  }

  const todayEvents = state.events.filter(e => isSameHabitDay(e.timestamp));
  const todaySmoked = todayEvents.filter(e => e.type === 'smoked').length;
  const todaySkipped = todayEvents.filter(e => e.type === 'skipped').length;

  document.getElementById('today-smoked-mini').textContent = todaySmoked;
  document.getElementById('today-skipped-mini').textContent = todaySkipped;
  document.getElementById('btn-skipped-right').textContent = todaySkipped;

  // Main smoked button: always logs immediately with averaged duration (no inline timer)
  const avgSec = getEffectiveAvgSmokeSeconds();
  document.getElementById('btn-smoked-title').textContent = 'Zapaliłem';
  document.getElementById('btn-smoked-sub').textContent = `Zapisuje od razu (średni czas: ${formatMMSS(avgSec)})`;
  document.getElementById('btn-smoked-right').textContent = todaySmoked;

  // Active standalone measurement banner (only when calibration timer runs)
  const measureBanner = document.getElementById('measure-banner');
  if (state.activeMeasure) {
    measureBanner.classList.add('visible');
    updateMeasureClockDisplay();
  } else {
    measureBanner.classList.remove('visible');
  }

  // Time since last smoked
  const smokedEvents = state.events.filter(e => e.type === 'smoked');
  const sinceEl = document.getElementById('since-last');
  let sinceHtml = '<span class="since-unit">brak zapisów</span>';
  if (smokedEvents.length > 0) {
    const last = smokedEvents[smokedEvents.length - 1];
    const refTime = getSmokedEndMs(last);
    const diffSec = Math.max(0, Math.floor((Date.now() - refTime) / 1000));
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    // Numbers large, units small — scale carries the hierarchy (values are integers, safe for HTML)
    const minPart = `<span class="since-num">${m}</span><span class="since-unit"> min</span>`;
    sinceHtml = h > 0
      ? `<span class="since-num">${h}</span><span class="since-unit"> godz. </span>${minPart}`
      : minPart;
  }
  // Rewrite only on change: avoids re-announcing the same text every second
  if (sinceEl.innerHTML !== sinceHtml) sinceEl.innerHTML = sinceHtml;

  // Active delay banner
  const delayBanner = document.getElementById('delay-banner');
  if (state.activeDelay) {
    delayBanner.classList.add('visible');
    const remSec = Math.floor((new Date(state.activeDelay.targetAt).getTime() - Date.now()) / 1000);
    const cd = document.getElementById('delay-countdown');
    const st = document.getElementById('delay-subtext');
    if (remSec > 0) {
      cd.textContent = formatMMSS(remSec);
      st.textContent = 'Możesz zdecydować spokojnie, gdy minie czas.';
    } else {
      cd.textContent = '00:00';
      st.textContent = 'Czas zwłoki minął. Wybierz spokojnie kolejną akcję.';
    }
  } else {
    delayBanner.classList.remove('visible');
  }

  // Progressive Disclosure: Last event bar visible only within 2 minutes of event
  const lastBar = document.getElementById('last-event-bar');
  if (state.events.length > 0) {
    const last = state.events[state.events.length - 1];
    const refTs = last.type === 'smoked' ? getSmokedEndMs(last) : new Date(last.endedAt || last.timestamp).getTime();
    const ageMs = Date.now() - refTs;
    if (ageMs <= LAST_EVENT_VISIBILITY_MS) {
      const t = new Date(last.timestamp);
      const hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
      const trig = state.settings.triggers.find(x => x.id === last.triggerId);
      const typeLabel = last.type === 'smoked' ? 'Zapaliłem' : 'Ominąłem';
      const durPart = last.durationSeconds ? ` · ${formatMMSS(last.durationSeconds)}` : '';
      const trigPart = trig ? ` · ${trig.label}` : '';
      document.getElementById('last-event-text').textContent = `${hm} ${typeLabel}${durPart}${trigPart}`;
      lastBar.classList.add('visible');
    } else {
      lastBar.classList.remove('visible');
    }
  } else {
    lastBar.classList.remove('visible');
  }
}

function computeEndedAtIso(startMs, durationSeconds) {
  const sec = typeof durationSeconds === 'number' && durationSeconds > 0 ? durationSeconds : 0;
  return new Date(startMs + sec * 1000).toISOString();
}

/* ================= START ACTIONS ================= */
export function handleSmokedTap() {
  haptic(25);
  playSound('smoked');
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const avgSec = Math.round(getEffectiveAvgSmokeSeconds());
  const evt = createEvent({
    type: 'smoked',
    timestamp: nowIso,
    endedAt: computeEndedAtIso(nowMs, avgSec),
    durationSeconds: avgSec,
    durationSource: 'estimated'
  });
  store.state.events.push(evt);
  saveState();
  renderStart();
  openContextSheet(evt.id);
}

export function handleSkippedTap(extra = {}) {
  haptic(20);
  playSound('skipped');
  const evt = createEvent({
    type: 'skipped',
    triggerId: extra.triggerId || null,
    sosUsed: !!extra.sosUsed,
    substituteId: extra.substituteId || null,
    delayMinutes: extra.delayMinutes || 0
  });
  store.state.events.push(evt);
  saveState();
  renderStart();
  if (!extra.skipSheet) {
    openContextSheet(evt.id);
  }
}

export function undoLastEvent() {
  const { state } = store;
  if (state.events.length === 0) return;
  haptic(15);
  playSound('undo');
  const removed = state.events.pop();
  if (Array.isArray(state.smokeDurationSamples)) {
    state.smokeDurationSamples = state.smokeDurationSamples.filter(s => s.linkedEventId !== removed.id);
  }
  saveState();
  refreshViews({ start: true, labIfActive: true, settingsIfActive: true });
  showToast('Cofnięto ostatni wpis');
}

export function editLastEvent() {
  const { events } = store.state;
  if (events.length === 0) return;
  const last = events[events.length - 1];
  openContextSheet(last.id, true);
}

export function editEventById(eventId) {
  openContextSheet(eventId, true);
}

export function deleteEventById(eventId) {
  if (!confirm('Usunąć ten wpis z historii?')) return;
  const { state } = store;
  state.events = state.events.filter(e => e.id !== eventId);
  if (Array.isArray(state.smokeDurationSamples)) {
    state.smokeDurationSamples = state.smokeDurationSamples.filter(s => s.linkedEventId !== eventId);
  }
  saveState();
  refreshViews({ start: true, lab: true, settingsIfActive: true });
  showToast('Usunięto wpis');
}

/* ================= STANDALONE MEASURE TIMER ================= */
export function openMeasureModal() {
  renderMeasureModal();
  document.getElementById('measure-modal').classList.add('open');
  syncScreenWakeLock();
}

export function closeMeasureModal() {
  document.getElementById('measure-modal').classList.remove('open');
  syncScreenWakeLock();
}

export function renderMeasureModal() {
  const { state, ui } = store;
  const realAvg = getRealAvgSmokeSeconds();
  const count = getTimedMeasurements().length;
  const infoEl = document.getElementById('measure-avg-info');
  if (infoEl) {
    infoEl.textContent = realAvg
      ? `Aktualna realna średnia: ${formatMMSS(realAvg)} (${count} pomiarów)`
      : `Brak pomiarów — obecnie używany czas domyślny: ${formatMMSS(state.settings.minutesPerCig * 60)}`;
  }

  const idlePanel = document.getElementById('measure-idle-panel');
  const runPanel = document.getElementById('measure-running-panel');
  const donePanel = document.getElementById('measure-done-panel');

  if (state.activeMeasure) {
    idlePanel.style.display = 'none';
    runPanel.style.display = 'block';
    donePanel.style.display = 'none';
    updateMeasureClockDisplay();
  } else if (ui.measure.pendingSec !== null) {
    idlePanel.style.display = 'none';
    runPanel.style.display = 'none';
    donePanel.style.display = 'block';
    syncMeasureEditInputs();
    const warnEl = document.getElementById('measure-warning-box');
    if (warnEl) {
      if (ui.measure.pendingWarning) {
        warnEl.textContent = ui.measure.pendingWarning;
        warnEl.classList.add('visible');
      } else {
        warnEl.textContent = '';
        warnEl.classList.remove('visible');
      }
    }
    const includeCb = document.getElementById('measure-include-avg');
    if (includeCb) {
      includeCb.checked = !ui.measure.pendingEdited && !ui.measure.pendingWarning;
    }
    updateMeasureDoneButtons();
  } else {
    idlePanel.style.display = 'block';
    runPanel.style.display = 'none';
    donePanel.style.display = 'none';
  }
}

function syncMeasureEditInputs() {
  const sec = Math.max(0, Math.round(store.ui.measure.pendingSec || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  const clockEl = document.getElementById('measure-result-clock');
  const minInput = document.getElementById('measure-edit-min');
  const secInput = document.getElementById('measure-edit-sec');
  if (clockEl) clockEl.textContent = formatMMSS(sec);
  if (minInput) minInput.value = m;
  if (secInput) secInput.value = s;
}

export function onMeasureTimeInput() {
  const { measure } = store.ui;
  const minVal = Math.max(0, Math.min(60, parseInt(document.getElementById('measure-edit-min').value, 10) || 0));
  const secVal = Math.max(0, Math.min(59, parseInt(document.getElementById('measure-edit-sec').value, 10) || 0));
  measure.pendingSec = Math.max(1, minVal * 60 + secVal);
  measure.pendingEdited = true;
  const clockEl = document.getElementById('measure-result-clock');
  if (clockEl) clockEl.textContent = formatMMSS(measure.pendingSec);
  const includeCb = document.getElementById('measure-include-avg');
  if (includeCb) includeCb.checked = false;
  updateMeasureDoneButtons();
}

export function adjustPendingMeasure(deltaSec) {
  haptic(10);
  const { measure } = store.ui;
  measure.pendingSec = Math.max(10, Math.min(60 * 60, (measure.pendingSec || 0) + deltaSec));
  measure.pendingEdited = true;
  syncMeasureEditInputs();
  const includeCb = document.getElementById('measure-include-avg');
  if (includeCb) includeCb.checked = false;
  updateMeasureDoneButtons();
}

export function setPendingMeasureToAvg() {
  haptic(10);
  const { measure } = store.ui;
  measure.pendingSec = Math.max(1, Math.round(getEffectiveAvgSmokeSeconds()));
  measure.pendingEdited = true;
  syncMeasureEditInputs();
  const includeCb = document.getElementById('measure-include-avg');
  if (includeCb) includeCb.checked = false;
  updateMeasureDoneButtons();
}

export function updateMeasureDoneButtons() {
  const includeCb = document.getElementById('measure-include-avg');
  const include = includeCb ? includeCb.checked : false;
  const hintEl = document.getElementById('measure-include-avg-hint');
  const smokedBtn = document.getElementById('measure-save-smoked-btn');
  const onlyAvgBtn = document.getElementById('measure-save-only-avg-btn');

  if (hintEl) {
    hintEl.textContent = include
      ? 'Zaktualizuje realną średnią czasu palenia.'
      : 'Zapisze czas tylko dla tego wpisu, bez zmiany średniej.';
  }
  if (smokedBtn) {
    smokedBtn.textContent = include
      ? 'Dodaj do wypalonych i zapisz do średniej'
      : 'Dodaj do wypalonych (bez zmiany średniej)';
  }
  if (onlyAvgBtn) {
    onlyAvgBtn.style.display = include ? 'inline-flex' : 'none';
  }
}

export function updateMeasureClockDisplay() {
  const { activeMeasure } = store.state;
  const liveWarn = document.getElementById('measure-live-warning');
  const bannerWarn = document.getElementById('measure-banner-warning');
  if (!activeMeasure) {
    if (liveWarn) {
      liveWarn.textContent = '';
      liveWarn.classList.remove('visible');
    }
    if (bannerWarn) bannerWarn.style.display = 'none';
    return;
  }
  const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(activeMeasure.startedAt).getTime()) / 1000));
  const formatted = formatMMSS(elapsedSec);
  const modalClock = document.getElementById('measure-live-clock');
  const bannerClock = document.getElementById('measure-banner-clock');
  if (modalClock) modalClock.textContent = formatted;
  if (bannerClock) bannerClock.textContent = formatted;

  const over7Min = elapsedSec >= MEASURE_SAFEGUARD_SIGNAL_SEC;
  if (liveWarn) {
    if (over7Min) {
      liveWarn.textContent = 'Minęło 7 minut pomiaru. Jeśli papieros jest już zgaszony, dotknij „Zgaś papierosa (Stop)”.';
      liveWarn.classList.add('visible');
    } else {
      liveWarn.textContent = '';
      liveWarn.classList.remove('visible');
    }
  }
  if (bannerWarn) {
    bannerWarn.style.display = over7Min ? 'block' : 'none';
  }
}

export function startMeasureTimer() {
  haptic(25);
  playSound('timerStart');
  const { measure } = store.ui;
  measure.pendingSec = null;
  measure.pendingStartedAt = null;
  measure.pendingEdited = false;
  measure.pendingWarning = '';
  store.state.activeMeasure = {
    startedAt: new Date().toISOString(),
    safeguard7mNotified: false
  };
  saveState();
  renderMeasureModal();
  renderStart();
  syncScreenWakeLock();
}

export function stopMeasureTimer() {
  const { state, ui } = store;
  if (!state.activeMeasure) return;
  const startedMs = new Date(state.activeMeasure.startedAt).getTime();
  const elapsedMs = Date.now() - startedMs;
  if (elapsedMs < SMOKE_DEBOUNCE_MS) return;

  haptic(25);
  const elapsedSec = Math.max(1, Math.round(elapsedMs / 1000));
  if (elapsedSec > SAFEGUARD_LIMIT_SEC) {
    playSound('safeguard');
    openSafeguardModal(elapsedSec);
    syncScreenWakeLock();
    return;
  }

  playSound('timerStop');
  ui.measure.pendingSec = elapsedSec;
  ui.measure.pendingStartedAt = state.activeMeasure.startedAt;
  ui.measure.pendingEdited = false;

  const realAvg = getRealAvgSmokeSeconds();
  if (elapsedSec >= MEASURE_SAFEGUARD_SIGNAL_SEC && (realAvg === null || elapsedSec > Math.max(MEASURE_SAFEGUARD_SIGNAL_SEC, realAvg * 1.5))) {
    ui.measure.pendingWarning = `Pomiar przekroczył 7 minut (${formatMMSS(elapsedSec)}). Jeśli stoper działał chwilę po zgaszeniu, popraw czas poniżej — domyślnie nie uwzględniamy go w średniej.`;
  } else if (realAvg !== null && elapsedSec > Math.max(10 * 60, realAvg * 2)) {
    ui.measure.pendingWarning = `Zmierzony czas (${formatMMSS(elapsedSec)}) jest znacznie dłuższy niż Twoja średnia (${formatMMSS(realAvg)}). Jeśli stoper działał za długo, popraw czas poniżej — domyślnie nie uwzględniamy go w średniej.`;
  } else {
    ui.measure.pendingWarning = '';
  }

  state.activeMeasure = null;
  saveState();
  syncScreenWakeLock();
  renderStart();
  openMeasureModal();
}

export function cancelMeasureTimer() {
  haptic(15);
  playSound('undo');
  store.state.activeMeasure = null;
  const { measure } = store.ui;
  measure.pendingSec = null;
  measure.pendingStartedAt = null;
  measure.pendingEdited = false;
  measure.pendingWarning = '';
  saveState();
  syncScreenWakeLock();
  renderMeasureModal();
  renderStart();
}

export function saveMeasureResult(addToSmoked) {
  const { state, ui } = store;
  const { measure } = ui;
  if (measure.pendingSec === null) return;
  const includeCb = document.getElementById('measure-include-avg');
  const includeInAvg = includeCb ? includeCb.checked : false;
  if (!addToSmoked && !includeInAvg) return;

  const nowIso = new Date().toISOString();
  const startedAt = measure.pendingStartedAt || nowIso;
  const measuredSec = Math.max(1, Math.round(measure.pendingSec));

  let linkedEventId = null;
  if (addToSmoked) {
    const source = includeInAvg
      ? (measure.pendingEdited ? 'manual' : 'timer')
      : (measure.pendingEdited ? 'manual' : 'estimated');
    const evt = createEvent({
      type: 'smoked',
      timestamp: startedAt,
      endedAt: nowIso,
      durationSeconds: measuredSec,
      durationSource: source
    });
    state.events.push(evt);
    linkedEventId = evt.id;
  }

  if (includeInAvg) {
    state.smokeDurationSamples.push({
      id: genId('smp'),
      timestamp: startedAt,
      durationSeconds: measuredSec,
      linkedEventId,
      substanceId: 'nicotine',
      variantId: 'cigarette'
    });
  }

  measure.pendingSec = null;
  measure.pendingStartedAt = null;
  measure.pendingEdited = false;
  measure.pendingWarning = '';
  haptic(20);
  playSound(addToSmoked ? 'smoked' : 'tap');
  saveState();
  closeMeasureModal();
  refreshViews({ start: true, labIfActive: true, settingsIfActive: true });

  const newAvg = getRealAvgSmokeSeconds();
  if (addToSmoked && includeInAvg) {
    showToast(`Dodano papierosa (${formatMMSS(measuredSec)}) · średnia: ${formatMMSS(newAvg)}`);
    openContextSheet(linkedEventId);
  } else if (addToSmoked && !includeInAvg) {
    showToast(`Dodano papierosa (${formatMMSS(measuredSec)}) · bez zmiany średniej`);
    openContextSheet(linkedEventId);
  } else {
    showToast(`Zapisano pomiar · nowa średnia: ${formatMMSS(newAvg)}`);
  }
}

export function discardMeasureResult() {
  const { measure } = store.ui;
  measure.pendingSec = null;
  measure.pendingStartedAt = null;
  measure.pendingEdited = false;
  measure.pendingWarning = '';
  closeMeasureModal();
}

function openSafeguardModal(elapsedSec) {
  const avgSec = getEffectiveAvgSmokeSeconds();
  document.getElementById('safeguard-desc').textContent =
    `Stoper wskazał ${formatDurationHuman(elapsedSec)}. Ten wynik nie zostanie dodany do średniej. Wybierz, jak zapisać tego papierosa:`;
  document.getElementById('sg-avg-btn').textContent =
    `Zapisz z moją średnią (${formatMMSS(avgSec)})`;
  document.getElementById('safeguard-modal').classList.add('open');
}

export function resolveSafeguard(choice) {
  const { state, ui } = store;
  const { measure } = ui;
  const startedAt = state.activeMeasure ? state.activeMeasure.startedAt : new Date().toISOString();
  const nowIso = new Date().toISOString();
  state.activeMeasure = null;
  document.getElementById('safeguard-modal').classList.remove('open');

  if (choice === 'custom') {
    measure.pendingSec = Math.round(getEffectiveAvgSmokeSeconds());
    measure.pendingStartedAt = startedAt;
    measure.pendingEdited = true;
    measure.pendingWarning = 'Stoper przekroczył 15 minut. Wpisz przybliżony czas — domyślnie nie zmienimy Twojej średniej.';
    saveState();
    renderStart();
    openMeasureModal();
    return;
  }

  if (choice === 'cancel' || choice === null) {
    playSound('undo');
    measure.pendingSec = null;
    measure.pendingStartedAt = null;
    measure.pendingEdited = false;
    measure.pendingWarning = '';
    saveState();
    syncScreenWakeLock();
    renderStart();
    showToast('Odrzucono przekroczony pomiar');
    return;
  }

  playSound('smoked');
  syncScreenWakeLock();
  let durationSeconds = null;
  let durationSource = 'none';
  let toastMsg = 'Zapisano papierosa (bez czasu, bez zmiany średniej)';

  if (choice === 'avg') {
    durationSeconds = Math.round(getEffectiveAvgSmokeSeconds());
    durationSource = 'estimated';
    toastMsg = `Zapisano ze średnią (${formatMMSS(durationSeconds)}, bez jej zmiany)`;
  } else if (typeof choice === 'number') {
    durationSeconds = choice;
    durationSource = 'manual';
    toastMsg = `Zapisano papierosa (${formatMMSS(choice)}, bez zmiany średniej)`;
  }

  const startMs = new Date(startedAt).getTime();
  const evt = createEvent({
    type: 'smoked',
    timestamp: startedAt,
    endedAt: durationSeconds > 0 && Number.isFinite(startMs) ? computeEndedAtIso(startMs, durationSeconds) : nowIso,
    durationSeconds,
    durationSource
  });
  state.events.push(evt);
  saveState();
  refreshViews({ start: true, labIfActive: true, settingsIfActive: true });
  showToast(toastMsg);
  openContextSheet(evt.id);
}

/* ================= CONTEXT SHEET ================= */
export function openContextSheet(eventId, isEdit = false) {
  const { state, ui } = store;
  clearTimeout(ui.autoCloseTimeout);
  ui.currentEditingEventId = eventId;
  ui.currentEditingIsEdit = !!isEdit;
  const evt = state.events.find(e => e.id === eventId);
  if (!evt) return;

  const isSmoked = evt.type === 'smoked';
  document.getElementById('sheet-title').textContent = isEdit
    ? (isSmoked ? 'Edytuj: Zapaliłem' : 'Edytuj: Ominąłem')
    : (isSmoked ? 'Zapisano: Zapaliłem' : 'Zapisano: Ominąłem');

  document.getElementById('sheet-question').textContent = isSmoked
    ? 'Co wywołało chęć zapalenia?'
    : 'Jaką pokusę właśnie ominąłeś?';

  const cravingSec = document.getElementById('sheet-craving-section');
  cravingSec.style.display = state.settings.showCravingLevel ? 'block' : 'none';

  const grid = document.getElementById('sheet-triggers');
  grid.innerHTML = state.settings.triggers.map(t => `
    <button type="button" class="chip ${evt.triggerId === t.id ? 'selected' : ''}" data-action="select-event-trigger" data-id="${escapeHtml(t.id)}">
      <span>${escapeHtml(t.label)}</span>
    </button>
  `).join('');

  document.querySelectorAll('.level-btn').forEach(b => {
    b.classList.toggle('selected', Number(b.dataset.lvl) === evt.cravingLevel);
  });

  const durSec = document.getElementById('sheet-duration-section');
  if (durSec) {
    if (isEdit && isSmoked) {
      durSec.style.display = 'block';
      const currentSec = Math.max(0, Math.round(evt.durationSeconds || 0));
      document.getElementById('sheet-edit-min').value = Math.floor(currentSec / 60);
      document.getElementById('sheet-edit-sec').value = currentSec % 60;
      const hasSample = Array.isArray(state.smokeDurationSamples) &&
        state.smokeDurationSamples.some(s => s.linkedEventId === evt.id);
      const inAvg = hasSample || evt.durationSource === 'timer';
      document.getElementById('sheet-edit-include-avg').checked = inAvg;
      const srcLabels = {
        timer: 'ze stopera',
        manual: 'korekta ręczna',
        estimated: 'średni czas',
        none: 'bez czasu'
      };
      document.getElementById('sheet-duration-source').textContent = srcLabels[evt.durationSource] || '';
    } else {
      durSec.style.display = 'none';
    }
  }

  document.getElementById('sheet-done-btn').textContent = (state.settings.autoCloseSheet && !isEdit) ? 'Pomiń / Zamknij' : 'Gotowe';
  document.getElementById('context-sheet').classList.add('open');
}

export function saveEditedEventDuration() {
  const { state, ui } = store;
  const evt = state.events.find(e => e.id === ui.currentEditingEventId);
  if (!evt || evt.type !== 'smoked') return;

  const minVal = Math.max(0, Math.min(60, parseInt(document.getElementById('sheet-edit-min').value, 10) || 0));
  const secVal = Math.max(0, Math.min(59, parseInt(document.getElementById('sheet-edit-sec').value, 10) || 0));
  const newSec = minVal * 60 + secVal;
  const includeInAvg = document.getElementById('sheet-edit-include-avg').checked && newSec > 0;

  evt.durationSeconds = newSec > 0 ? newSec : null;
  evt.durationSource = includeInAvg ? 'timer' : (newSec > 0 ? 'manual' : 'none');
  const evtStartMs = new Date(evt.timestamp).getTime();
  if (Number.isFinite(evtStartMs)) {
    evt.endedAt = computeEndedAtIso(evtStartMs, newSec);
  }

  if (!Array.isArray(state.smokeDurationSamples)) state.smokeDurationSamples = [];
  const existingIdx = state.smokeDurationSamples.findIndex(s => s.linkedEventId === evt.id);
  if (includeInAvg) {
    if (existingIdx >= 0) {
      state.smokeDurationSamples[existingIdx].durationSeconds = newSec;
    } else {
      state.smokeDurationSamples.push({
        id: genId('smp'),
        timestamp: evt.timestamp,
        durationSeconds: newSec,
        linkedEventId: evt.id,
        substanceId: 'nicotine',
        variantId: 'cigarette'
      });
    }
  } else if (existingIdx >= 0) {
    state.smokeDurationSamples.splice(existingIdx, 1);
  }

  saveState();
  refreshViews({ start: true, labIfActive: true, settingsIfActive: true });
  closeContextSheet();
  showToast(newSec > 0
    ? `Zapisano czas: ${formatMMSS(newSec)}${includeInAvg ? ' (w średniej)' : ' (bez zmiany średniej)'}`
    : 'Usunięto czas z tego wpisu');
}

export function selectEventTrigger(triggerId) {
  haptic(12);
  playSound('tap');
  const { state, ui } = store;
  const evt = state.events.find(e => e.id === ui.currentEditingEventId);
  if (!evt) return;
  const wasSelected = evt.triggerId === triggerId;
  evt.triggerId = wasSelected ? null : triggerId;
  saveState();

  document.querySelectorAll('#sheet-triggers .chip').forEach(el => {
    el.classList.toggle('selected', !wasSelected && el.dataset.id === triggerId);
  });
  refreshViews({ start: true, labIfActive: true });

  if (state.settings.autoCloseSheet && !wasSelected && !ui.currentEditingIsEdit) {
    clearTimeout(ui.autoCloseTimeout);
    ui.autoCloseTimeout = setTimeout(() => {
      closeContextSheet();
    }, AUTO_CLOSE_DELAY_MS);
  }
}

export function selectCravingLevel(lvl) {
  haptic(12);
  playSound('tap');
  const { state, ui } = store;
  const evt = state.events.find(e => e.id === ui.currentEditingEventId);
  if (!evt) return;
  evt.cravingLevel = (evt.cravingLevel === lvl) ? null : lvl;
  saveState();
  document.querySelectorAll('.level-btn').forEach(b => {
    b.classList.toggle('selected', Number(b.dataset.lvl) === evt.cravingLevel);
  });
}

export function closeContextSheet() {
  const { ui } = store;
  clearTimeout(ui.autoCloseTimeout);
  document.getElementById('context-sheet').classList.remove('open');
  ui.currentEditingEventId = null;
  ui.currentEditingIsEdit = false;
}

/* ================= SOS & DELAY ================= */
function resetSosTimerUI() {
  const timerEl = document.getElementById('sos-timer-display');
  const fillEl = document.getElementById('sos-progress-fill');
  const phaseEl = document.getElementById('sos-breath-phase');
  const secEl = document.getElementById('sos-breath-sec');
  const stageEl = document.getElementById('sos-wave-stage');
  const msgEl = document.getElementById('sos-wave-msg');
  const btnEl = document.getElementById('sos-timer-btn');

  if (timerEl) timerEl.textContent = formatMMSS(SOS_DURATION_SEC);
  if (fillEl) fillEl.style.width = '0%';
  if (phaseEl) phaseEl.textContent = 'Gotowy (4 s wdech / 6 s wydech)';
  if (secEl) secEl.textContent = '—';
  if (stageEl) stageEl.textContent = 'Fala głodu · 3 minuty spokoju';
  if (msgEl) {
    msgEl.textContent = 'Wybierz powód powyżej i naciśnij Start, aby uruchomić 3-minutowy stoper oraz rytm oddechu 4 s / 6 s.';
  }
  if (btnEl) {
    btnEl.textContent = 'Start — włącz oddech i stoper (3 min)';
    btnEl.className = 'btn btn-slate btn-full';
  }
  syncBreathSoundControls();
}

export function openSosModal(tab = 'sos') {
  stopSosTimer(true);
  document.getElementById('sos-modal').classList.add('open');
  switchSosTab(tab);
}

export function closeSosModal() {
  document.getElementById('sos-modal').classList.remove('open');
  const helplineDetails = document.getElementById('sos-helpline-details');
  if (helplineDetails) helplineDetails.open = false;
  stopSosTimer(true);
}

export function switchSosTab(tab) {
  document.getElementById('sos-tab-btn').classList.toggle('active', tab === 'sos');
  document.getElementById('delay-tab-btn').classList.toggle('active', tab === 'delay');
  document.getElementById('sos-panel').style.display = tab === 'sos' ? 'block' : 'none';
  document.getElementById('delay-panel').style.display = tab === 'delay' ? 'block' : 'none';
  if (tab === 'sos') {
    renderSosTriggers();
    syncBreathSoundControls();
    if (!store.ui.sos.startedAt) resetSosTimerUI();
    syncScreenWakeLock();
  } else {
    stopSosTimer(true);
  }
}

function renderSosTriggers() {
  const { state, ui } = store;
  const container = document.getElementById('sos-trigger-chips');
  const triggers = state.settings.triggers.slice(0, 6);
  if (!triggers.some(t => t.id === ui.sos.selectedTrigger) && triggers.length > 0) {
    ui.sos.selectedTrigger = triggers[0].id;
  }
  container.innerHTML = triggers.map(t => `
    <button type="button" class="chip ${ui.sos.selectedTrigger === t.id ? 'selected' : ''}" data-action="select-sos-trigger" data-id="${escapeHtml(t.id)}">
      <span>${escapeHtml(t.label)}</span>
    </button>
  `).join('');
  renderCurrentSubstitute();
}

export function selectSosTrigger(id) {
  store.ui.sos.selectedTrigger = id;
  store.ui.sos.subIndex = 0;
  renderSosTriggers();
}

function renderCurrentSubstitute() {
  const { sos } = store.ui;
  const list = getMatchingSubstitutes(sos.selectedTrigger);
  const box = document.getElementById('sos-sub-text');
  const metaEl = document.getElementById('sos-sub-meta');
  if (list.length === 0) {
    box.textContent = 'Weź 5 spokojnych oddechów i napij się wody.';
    if (metaEl) metaEl.textContent = '';
    return;
  }
  const pos = sos.subIndex % list.length;
  const current = list[pos];
  box.textContent = current.label;

  if (metaEl) {
    const statsMap = getSubstituteStatsMap(sos.selectedTrigger);
    const st = statsMap[current.id];
    const posLabel = list.length > 1 ? `Propozycja ${pos + 1} z ${list.length}` : 'Propozycja dopasowana';
    if (st && st.total > 0) {
      const pct = Math.round((st.skipped / st.total) * 100);
      const bestTag = (pos === 0 && st.skipped > 0) ? 'Najwyższa skuteczność u Ciebie · ' : 'Skuteczność u Ciebie: ';
      metaEl.innerHTML = `${bestTag}<strong>${pct}%</strong> (${st.skipped} z ${st.total} ominiętych) · ${posLabel}`;
    } else {
      metaEl.textContent = list.length > 1 ? `${posLabel} · dotknij „Inna”, aby zmienić` : '';
    }
  }
}

export function cycleSubstitute() {
  store.ui.sos.subIndex++;
  renderCurrentSubstitute();
}

export function toggleSosTimer() {
  const { sos } = store.ui;
  if (sos.startedAt !== null && !sos.completedNotified) {
    stopSosTimer(false);
  } else {
    startSosTimer();
  }
}

function startSosTimer() {
  haptic(20);
  const { sos } = store.ui;
  sos.startedAt = Date.now();
  sos.completedNotified = false;
  sos.lastWaveStageIdx = -1;
  sos.lastBreathCycleKey = null;

  const btnEl = document.getElementById('sos-timer-btn');
  if (btnEl) {
    btnEl.textContent = 'Zatrzymaj stoper i oddech';
    btnEl.className = 'btn btn-full';
  }

  if (!isBreathSoundEnabled()) {
    playSound('timerStart');
  }

  syncScreenWakeLock();
  updateSosProgress();
  clearInterval(sos.timerInterval);
  sos.timerInterval = setInterval(updateSosProgress, 150);
}

export function stopSosTimer(silent = false) {
  const { sos } = store.ui;
  const wasRunning = sos.startedAt !== null;
  clearInterval(sos.timerInterval);
  sos.timerInterval = null;
  sos.startedAt = null;
  sos.completedNotified = false;
  sos.lastWaveStageIdx = -1;
  sos.lastBreathCycleKey = null;

  if (!silent && wasRunning) {
    haptic(15);
    playSound('timerStop');
  }
  resetSosTimerUI();
  syncScreenWakeLock();
}

function updateSosProgress() {
  const { sos } = store.ui;
  if (!sos.startedAt) return;
  const elapsed = (Date.now() - sos.startedAt) / 1000;
  const remaining = Math.max(0, SOS_DURATION_SEC - elapsed);
  const pct = Math.min(100, (elapsed / SOS_DURATION_SEC) * 100);
  document.getElementById('sos-timer-display').textContent = formatMMSS(Math.ceil(remaining));
  document.getElementById('sos-progress-fill').style.width = `${pct}%`;

  const waveIdx = remaining <= 0 ? 3 : Math.min(2, Math.floor(elapsed / 60));
  if (waveIdx !== sos.lastWaveStageIdx) {
    sos.lastWaveStageIdx = waveIdx;
    const stageObj = SOS_WAVE_STAGES[waveIdx];
    const stageEl = document.getElementById('sos-wave-stage');
    const msgEl = document.getElementById('sos-wave-msg');
    if (stageEl && stageObj) stageEl.textContent = stageObj.stage;
    if (msgEl && stageObj) msgEl.textContent = stageObj.msg;
  }

  const phaseEl = document.getElementById('sos-breath-phase');
  const secEl = document.getElementById('sos-breath-sec');
  if (remaining <= 0) {
    if (phaseEl) phaseEl.textContent = '3 minuty minęły';
    if (secEl) secEl.textContent = '✓';
    const btnEl = document.getElementById('sos-timer-btn');
    if (btnEl) {
      btnEl.textContent = 'Powtórz oddech i stoper (3 min)';
      btnEl.className = 'btn btn-slate btn-full';
    }
    clearInterval(sos.timerInterval);
    sos.timerInterval = null;
    if (!sos.completedNotified) {
      sos.completedNotified = true;
      playSound('sosComplete');
      haptic([30, 80, 30]);
      showToast('Minęły 3 minuty — szczyt głodu opada');
      syncScreenWakeLock();
    }
    return;
  }

  const cycleIdx = Math.floor(elapsed / 10);
  const cycleSec = Math.floor(elapsed) % 10;
  const isInhale = cycleSec < 4;
  if (phaseEl && secEl) {
    if (isInhale) {
      phaseEl.textContent = 'Wdech nosem';
      secEl.textContent = `${4 - cycleSec} s`;
    } else {
      phaseEl.textContent = 'Wolny wydech';
      secEl.textContent = `${10 - cycleSec} s`;
    }
  }

  const cycleKey = `${cycleIdx}_${isInhale ? 'in' : 'out'}`;
  if (cycleKey !== sos.lastBreathCycleKey) {
    sos.lastBreathCycleKey = cycleKey;
    playSound(isInhale ? 'breathIn' : 'breathOut');
  }
}

export function finishSos(outcome) {
  const { sos } = store.ui;
  const selectedTrigger = sos.selectedTrigger;
  const list = getMatchingSubstitutes(selectedTrigger);
  const currentSub = list.length > 0 ? list[sos.subIndex % list.length] : null;
  closeSosModal();
  sos.startedAt = null;

  if (outcome === 'skipped') {
    handleSkippedTap({
      triggerId: selectedTrigger,
      sosUsed: true,
      substituteId: currentSub ? currentSub.id : null,
      skipSheet: true
    });
    showToast('Ominięto po SOS');
  } else {
    haptic(25);
    playSound('smoked');
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const avgSec = Math.round(getEffectiveAvgSmokeSeconds());
    const evt = createEvent({
      type: 'smoked',
      timestamp: nowIso,
      endedAt: computeEndedAtIso(nowMs, avgSec),
      durationSeconds: avgSec,
      durationSource: 'estimated',
      triggerId: selectedTrigger,
      sosUsed: true,
      substituteId: currentSub ? currentSub.id : null
    });
    store.state.events.push(evt);
    saveState();
    renderStart();
    showToast(`Zapisano (średni czas: ${formatMMSS(avgSec)})`);
  }
}

export function startDelay(minutes) {
  haptic(20);
  playSound('timerStart');
  const now = Date.now();
  store.state.activeDelay = {
    startedAt: new Date(now).toISOString(),
    targetAt: new Date(now + minutes * 60 * 1000).toISOString(),
    durationMinutes: minutes,
    notified: false
  };
  saveState();
  closeSosModal();
  renderStart();
  showToast(`Opóźniacz ustawiony na ${minutes} min`);
}

export function resolveDelay(outcome) {
  const { state } = store;
  if (!state.activeDelay) return;
  const elapsedMin = Math.max(1, Math.round((Date.now() - new Date(state.activeDelay.startedAt).getTime()) / 60000));
  state.activeDelay = null;
  saveState();

  if (outcome === 'skipped') {
    handleSkippedTap({ delayMinutes: elapsedMin });
  } else {
    haptic(25);
    playSound('smoked');
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const avgSec = Math.round(getEffectiveAvgSmokeSeconds());
    const evt = createEvent({
      type: 'smoked',
      timestamp: nowIso,
      endedAt: computeEndedAtIso(nowMs, avgSec),
      durationSeconds: avgSec,
      durationSource: 'estimated',
      delayMinutes: elapsedMin
    });
    state.events.push(evt);
    saveState();
    renderStart();
    openContextSheet(evt.id);
  }
}

export function cancelDelay() {
  haptic(15);
  playSound('undo');
  store.state.activeDelay = null;
  saveState();
  renderStart();
}

/* ================= AKCJE (delegacja zdarzeń w app.js) ================= */
// Klucze odpowiadają atrybutom data-action / data-change-action / data-input-action / data-backdrop-close w HTML.
export const clickActions = {
  'smoked-tap': () => handleSmokedTap(),
  'skipped-tap': () => handleSkippedTap(),
  'open-sos-modal': (el) => openSosModal(el.dataset.tab || 'sos'),
  'edit-last-event': () => editLastEvent(),
  'undo-last-event': () => undoLastEvent(),
  'edit-event': (el) => editEventById(el.dataset.id),
  'delete-event': (el) => deleteEventById(el.dataset.id),

  // Szuflada kontekstu
  'close-context-sheet': () => closeContextSheet(),
  'select-event-trigger': (el) => selectEventTrigger(el.dataset.id),
  'select-craving-level': (el) => selectCravingLevel(Number(el.dataset.lvl)),
  'save-edited-duration': () => saveEditedEventDuration(),

  // SOS i odroczenie
  'close-sos-modal': () => closeSosModal(),
  'switch-sos-tab': (el) => switchSosTab(el.dataset.tab),
  'select-sos-trigger': (el) => selectSosTrigger(el.dataset.id),
  'cycle-substitute': () => cycleSubstitute(),
  'toggle-sos-timer': () => toggleSosTimer(),
  'finish-sos': (el) => finishSos(el.dataset.outcome),
  'start-delay': (el) => startDelay(Number(el.dataset.minutes)),
  'resolve-delay': (el) => resolveDelay(el.dataset.outcome),
  'cancel-delay': () => cancelDelay(),

  // Osobny stoper pomiaru i bezpiecznik
  'open-measure-modal': () => openMeasureModal(),
  'close-measure-modal': () => closeMeasureModal(),
  'start-measure': () => startMeasureTimer(),
  'stop-measure': () => stopMeasureTimer(),
  'cancel-measure': () => cancelMeasureTimer(),
  'adjust-pending-measure': (el) => adjustPendingMeasure(Number(el.dataset.delta)),
  'pending-measure-to-avg': () => setPendingMeasureToAvg(),
  'save-measure-result': (el) => saveMeasureResult(el.dataset.addSmoked === 'true'),
  'discard-measure-result': () => discardMeasureResult(),
  'resolve-safeguard': (el) => {
    const raw = el.dataset.choice;
    resolveSafeguard(/^\d+$/.test(raw) ? Number(raw) : raw);
  }
};

export const changeActions = {
  'update-measure-done-buttons': () => updateMeasureDoneButtons()
};

export const inputActions = {
  'measure-time-input': () => onMeasureTimeInput()
};

export const backdropActions = {
  'context-sheet': () => closeContextSheet(),
  'sos-modal': () => closeSosModal(),
  'measure-modal': () => closeMeasureModal()
};
