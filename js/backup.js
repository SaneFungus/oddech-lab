import {
  SCHEMA_NAME,
  SCHEMA_VERSION,
  DEFAULT_STATE,
  SUBSTITUTE_PRESETS
} from './constants.js';
import { genId } from './utils.js';
import { store, normalizeQuittingPeriods, getAvgCostPerCig } from './state.js';

export function buildExportJsonPayload(now = new Date(), st = store.state) {
  return {
    schema: SCHEMA_NAME,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    app: { ...DEFAULT_STATE.app },
    settings: st.settings,
    smokeDurationSamples: st.smokeDurationSamples || [],
    events: st.events
  };
}

export function buildExportCsvContent(st = store.state) {
  const headers = [
    'id', 'timestamp', 'endedAt', 'durationSeconds', 'durationSource',
    'substanceId', 'variantId', 'unitCostSnapshot', 'phase', 'type',
    'trigger', 'cravingLevel', 'sosUsed', 'delayMinutes'
  ];
  const fallbackCost = getAvgCostPerCig(st);
  const rows = st.events.map(e => {
    const trig = st.settings.triggers.find(t => t.id === e.triggerId);
    const unitCost = typeof e.unitCostSnapshot === 'number'
      ? e.unitCostSnapshot.toFixed(2)
      : fallbackCost.toFixed(2);
    const vals = [
      e.id,
      e.timestamp,
      e.endedAt || '',
      e.durationSeconds ?? '',
      e.durationSource || '',
      e.substanceId || 'nicotine',
      e.variantId || 'cigarette',
      unitCost,
      e.phase,
      e.type,
      trig ? trig.label : (e.triggerId || ''),
      e.cravingLevel ?? '',
      e.sosUsed ? '1' : '0',
      e.delayMinutes || 0
    ];
    return vals.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
  });
  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

export function getImportedUnitCost(parsed, st = store.state) {
  const s = parsed && parsed.settings;
  if (s && Number(s.packPrice) > 0 && Number(s.cigsPerPack) > 0) {
    return Number((Number(s.packPrice) / Number(s.cigsPerPack)).toFixed(2));
  }
  return getAvgCostPerCig(st);
}

export function normalizeImportedEvent(evt, fallbackUnitCost) {
  return {
    ...evt,
    id: evt.id || genId('evt'),
    substanceId: evt.substanceId || 'nicotine',
    variantId: evt.variantId || 'cigarette',
    unitCostSnapshot: typeof evt.unitCostSnapshot === 'number'
      ? Number(evt.unitCostSnapshot.toFixed(2))
      : fallbackUnitCost
  };
}

export function analyzeImportPlan(parsed, st = store.state) {
  const fallbackCost = getImportedUnitCost(parsed, st);
  const validEvents = (parsed.events || []).filter(e => e && typeof e === 'object' && e.timestamp && e.type);

  const existingEventIds = new Set(st.events.map(e => e.id).filter(Boolean));
  const existingEventKeys = new Set(st.events.map(e => `${e.timestamp}|${e.type}`));

  const newEvents = [];
  let duplicateEvents = 0;
  const seenIncomingIds = new Set();

  validEvents.forEach(raw => {
    const key = `${raw.timestamp}|${raw.type}`;
    const isDup = (raw.id && (existingEventIds.has(raw.id) || seenIncomingIds.has(raw.id))) || existingEventKeys.has(key);
    if (isDup) {
      duplicateEvents++;
    } else {
      if (raw.id) seenIncomingIds.add(raw.id);
      newEvents.push(normalizeImportedEvent(raw, fallbackCost));
    }
  });

  const localSamples = Array.isArray(st.smokeDurationSamples) ? st.smokeDurationSamples : [];
  const existingSampleIds = new Set(localSamples.map(s => s.id).filter(Boolean));
  const existingLinkedIds = new Set(localSamples.map(s => s.linkedEventId).filter(Boolean));
  const incomingSamples = Array.isArray(parsed.smokeDurationSamples) ? parsed.smokeDurationSamples : [];
  const newSamples = [];
  incomingSamples.forEach(s => {
    if (!s || typeof s !== 'object' || !(s.durationSeconds > 0)) return;
    const isDup = (s.id && existingSampleIds.has(s.id)) || (s.linkedEventId && existingLinkedIds.has(s.linkedEventId));
    if (!isDup) {
      newSamples.push({
        ...s,
        id: s.id || genId('smp'),
        timestamp: s.timestamp || new Date().toISOString()
      });
    }
  });

  const existingTriggerIds = new Set((st.settings.triggers || []).map(t => t.id));
  const incomingTriggers = Array.isArray(parsed.settings && parsed.settings.triggers) ? parsed.settings.triggers : [];
  const newTriggers = incomingTriggers.filter(t => t && t.id && t.label && !existingTriggerIds.has(t.id));

  const presetSubIds = new Set([
    ...SUBSTITUTE_PRESETS.audhd.map(s => s.id),
    ...SUBSTITUTE_PRESETS.gentle.map(s => s.id)
  ]);
  const referencedSubIds = new Set(newEvents.map(e => e.substituteId).filter(Boolean));
  const existingSubIds = new Set((st.settings.substitutes || []).map(s => s.id));
  const incomingSubs = Array.isArray(parsed.settings && parsed.settings.substitutes) ? parsed.settings.substitutes : [];
  const newSubs = incomingSubs.filter(s =>
    s && s.id && s.label && !existingSubIds.has(s.id) &&
    (!presetSubIds.has(s.id) || referencedSubIds.has(s.id))
  );

  return {
    schemaVersion: parsed.schemaVersion || 1,
    totalEvents: validEvents.length,
    newEvents,
    duplicateEvents,
    newSamples,
    newTriggers,
    newSubs,
    fallbackCost
  };
}

export function applyImportMergePlan(plan, parsed, st = store.state, now = new Date()) {
  if (plan.newEvents.length > 0) {
    st.events = [...st.events, ...plan.newEvents]
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  }

  if (plan.newSamples.length > 0) {
    const curSamples = Array.isArray(st.smokeDurationSamples) ? st.smokeDurationSamples : [];
    st.smokeDurationSamples = [...curSamples, ...plan.newSamples]
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  }

  if (plan.newTriggers.length > 0) {
    st.settings.triggers = [...st.settings.triggers, ...plan.newTriggers];
  }

  if (plan.newSubs.length > 0) {
    st.settings.substitutes = [...st.settings.substitutes, ...plan.newSubs];
  }

  const incomingSettings = parsed && parsed.settings;
  if (!(Number(st.settings.savingsGoalAmount) > 0) && incomingSettings && Number(incomingSettings.savingsGoalAmount) > 0) {
    st.settings.savingsGoalName = String(incomingSettings.savingsGoalName || 'Mój cel');
    st.settings.savingsGoalAmount = Math.round(Number(incomingSettings.savingsGoalAmount) * 100) / 100;
  }

  if (st.settings.manualBaselineCigsPerDay === null && incomingSettings && Number(incomingSettings.manualBaselineCigsPerDay) > 0) {
    st.settings.manualBaselineCigsPerDay = Math.round(Number(incomingSettings.manualBaselineCigsPerDay) * 10) / 10;
  }

  normalizeQuittingPeriods(st, now);
  return st;
}

export function buildReplacedStateFromImport(parsed, plan, now = new Date()) {
  const normalizedEvents = (parsed.events || [])
    .filter(e => e && typeof e === 'object' && e.timestamp && e.type)
    .map(e => normalizeImportedEvent(e, plan.fallbackCost))
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  return normalizeQuittingPeriods({
    ...structuredClone(DEFAULT_STATE),
    ...parsed,
    events: normalizedEvents,
    schema: SCHEMA_NAME,
    schemaVersion: SCHEMA_VERSION,
    app: { ...DEFAULT_STATE.app },
    smokeDurationSamples: Array.isArray(parsed.smokeDurationSamples) ? parsed.smokeDurationSamples : [],
    settings: { ...structuredClone(DEFAULT_STATE.settings), ...(parsed.settings || {}) }
  }, now);
}
