import {
  STORAGE_KEY,
  SCHEMA_NAME,
  SCHEMA_VERSION,
  PHASE_ACCIDENTAL_TOGGLE_MS,
  DEFAULT_STATE,
  createDefaultState
} from './constants.js';
import { genId } from './utils.js';

export function normalizeQuittingPeriods(st, now = new Date()) {
  if (!st || !st.settings) return st;
  const fallbackNowIso = now.toISOString();
  const rawManual = st.settings.manualBaselineCigsPerDay;
  const numManual = (rawManual === null || rawManual === '' || rawManual === undefined)
    ? null
    : Number(String(rawManual).replace(',', '.'));
  st.settings.manualBaselineCigsPerDay = (Number.isFinite(numManual) && numManual > 0)
    ? Math.round(numManual * 10) / 10
    : null;

  let periods = Array.isArray(st.settings.quittingPeriods)
    ? st.settings.quittingPeriods
        .filter(p => p && typeof p.startedAt === 'string' && !Number.isNaN(new Date(p.startedAt).getTime()))
        .map(p => ({
          startedAt: p.startedAt,
          endedAt: (p.endedAt && !Number.isNaN(new Date(p.endedAt).getTime())) ? p.endedAt : null
        }))
    : [];

  if (periods.length === 0) {
    const sortedEvts = Array.isArray(st.events)
      ? st.events.toSorted((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
      : [];
    let openRunStart = null;
    sortedEvts.forEach(e => {
      const ph = e.phase || 'observation';
      if (ph === 'quitting' && openRunStart === null) {
        openRunStart = e.timestamp;
      } else if (ph === 'observation' && openRunStart !== null) {
        periods.push({ startedAt: openRunStart, endedAt: e.timestamp });
        openRunStart = null;
      }
    });
    if (st.settings.phase === 'quitting') {
      const changedMs = st.settings.phaseChangedAt ? new Date(st.settings.phaseChangedAt).getTime() : NaN;
      const runMs = openRunStart ? new Date(openRunStart).getTime() : NaN;
      let startIso;
      if (Number.isFinite(changedMs) && Number.isFinite(runMs)) {
        startIso = new Date(Math.min(changedMs, runMs)).toISOString();
      } else if (Number.isFinite(changedMs)) {
        startIso = new Date(changedMs).toISOString();
      } else if (Number.isFinite(runMs)) {
        startIso = new Date(runMs).toISOString();
      } else {
        startIso = fallbackNowIso;
      }
      periods.push({ startedAt: startIso, endedAt: null });
    } else if (openRunStart !== null) {
      const endIso = (st.settings.phaseChangedAt && !Number.isNaN(new Date(st.settings.phaseChangedAt).getTime()) &&
                      new Date(st.settings.phaseChangedAt).getTime() >= new Date(openRunStart).getTime())
        ? st.settings.phaseChangedAt
        : sortedEvts.at(-1).timestamp;
      periods.push({ startedAt: openRunStart, endedAt: endIso });
    }
  }

  if (st.settings.phase === 'quitting') {
    if (!periods.some(p => p.endedAt === null)) {
      const startIso = (st.settings.phaseChangedAt && !Number.isNaN(new Date(st.settings.phaseChangedAt).getTime()))
        ? st.settings.phaseChangedAt
        : fallbackNowIso;
      periods.push({ startedAt: startIso, endedAt: null });
    }
  } else {
    const closeIso = (st.settings.phaseChangedAt && !Number.isNaN(new Date(st.settings.phaseChangedAt).getTime()))
      ? st.settings.phaseChangedAt
      : fallbackNowIso;
    periods = periods.map(p => p.endedAt === null ? { ...p, endedAt: closeIso } : p);
  }

  st.settings.quittingPeriods = periods.toSorted((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
  if ('activeSmoke' in st) {
    delete st.activeSmoke;
  }
  return st;
}

export function loadState() {
  const base = createDefaultState();
  try {
    if (typeof localStorage === 'undefined') {
      return normalizeQuittingPeriods(base);
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeQuittingPeriods(base);
    const parsed = JSON.parse(raw);
    return normalizeQuittingPeriods({
      ...base,
      ...parsed,
      schema: SCHEMA_NAME,
      schemaVersion: SCHEMA_VERSION,
      app: { ...DEFAULT_STATE.app },
      smokeDurationSamples: Array.isArray(parsed.smokeDurationSamples) ? parsed.smokeDurationSamples : [],
      settings: {
        ...structuredClone(DEFAULT_STATE.settings),
        ...(parsed.settings || {})
      }
    });
  } catch (_) {
    return normalizeQuittingPeriods(base);
  }
}

const initialState = loadState();

export const store = {
  state: initialState,
  ui: {
    activeView: 'start',
    activeSettingsSub: null,
    currentEditingEventId: null,
    currentEditingIsEdit: false,
    labRange: 7,
    labTab: initialState.settings.phase === 'quitting' ? 'progress' : 'habits',
    calcReduceBy: null,
    guideSelectedDay: null,
    labOpenSections: new Set(),
    autoCloseTimeout: null,
    pendingImportData: null,
    storagePersistState: 'unknown', // 'unknown' | 'persisted' | 'not-persisted' | 'unsupported'
    deferredInstallPrompt: null,
    sos: {
      startedAt: null,
      selectedTrigger: 'overstim',
      subIndex: 0,
      timerInterval: null,
      completedNotified: false,
      lastWaveStageIdx: -1,
      lastBreathCycleKey: null
    },
    measure: {
      pendingSec: null,
      pendingStartedAt: null,
      pendingEdited: false,
      pendingWarning: ''
    }
  }
};

export function saveState(st = store.state) {
  st.schema = SCHEMA_NAME;
  st.schemaVersion = SCHEMA_VERSION;
  if ('activeSmoke' in st) {
    delete st.activeSmoke;
  }
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
  }
}

export function getAvgCostPerCig(st = store.state) {
  const raw = st.settings.packPrice / Math.max(1, st.settings.cigsPerPack);
  return Math.round(raw * 100) / 100;
}

export function createEvent(fields, st = store.state) {
  return {
    id: genId('evt'),
    timestamp: fields.timestamp || new Date().toISOString(),
    endedAt: fields.endedAt ?? null,
    durationSeconds: fields.durationSeconds ?? null,
    durationSource: fields.durationSource ?? null,
    substanceId: 'nicotine',
    variantId: 'cigarette',
    unitCostSnapshot: getAvgCostPerCig(st),
    phase: st.settings.phase,
    type: fields.type,
    triggerId: fields.triggerId || null,
    cravingLevel: fields.cravingLevel ?? null,
    sosUsed: !!fields.sosUsed,
    substituteId: fields.substituteId || null,
    delayMinutes: fields.delayMinutes || 0
  };
}

export function applyPhaseChange(phase, nowMs = Date.now(), st = store.state) {
  if (st.settings.phase === phase) return false;
  const nowIso = new Date(nowMs).toISOString();
  if (!Array.isArray(st.settings.quittingPeriods)) {
    st.settings.quittingPeriods = [];
  }

  if (phase === 'quitting') {
    const lastP = st.settings.quittingPeriods.at(-1);
    const endedMs = lastP && lastP.endedAt ? new Date(lastP.endedAt).getTime() : NaN;
    const hasObsSinceClose = Number.isFinite(endedMs) && st.events.some(
      e => (e.phase || 'observation') === 'observation' && new Date(e.timestamp).getTime() >= endedMs
    );
    if (lastP && Number.isFinite(endedMs) && (nowMs - endedMs) <= PHASE_ACCIDENTAL_TOGGLE_MS && !hasObsSinceClose) {
      lastP.endedAt = null;
      st.settings.phaseChangedAt = lastP.startedAt;
    } else {
      st.settings.quittingPeriods.push({ startedAt: nowIso, endedAt: null });
      st.settings.phaseChangedAt = nowIso;
    }
  } else {
    st.settings.quittingPeriods.forEach(p => {
      if (p.endedAt === null) p.endedAt = nowIso;
    });
    st.settings.phaseChangedAt = nowIso;
  }

  st.settings.phase = phase;
  return true;
}

let viewRefresher = null;

export function registerViewRefresher(fn) {
  viewRefresher = fn;
}

export function refreshViews(opts = {}) {
  if (typeof viewRefresher === 'function') {
    viewRefresher(opts);
  }
}

