import { HABIT_DAY_ROLLOVER_HOUR } from './constants.js';

export function genId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[m]);
}

export function formatMMSS(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatDurationHuman(totalSec) {
  const s = Math.max(0, Math.round(totalSec));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h} godz. ${m} min`;
  if (rem === 0) return `${m} min`;
  return `${m} min ${rem} s`;
}

export function formatPLN(val) {
  return `${Number(val).toFixed(2).replace('.', ',')} zł`;
}

export function formatIntervalHuman(minVal) {
  if (minVal === null || !Number.isFinite(minVal) || minVal <= 0) return null;
  const rounded = Math.round(minVal);
  if (rounded < 90) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h} godz.` : `${h} godz. ${m} min`;
}

export function formatCigsCount(val) {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
}

export function formatPolishCount(n, one, few, many) {
  const abs = Math.abs(n);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (abs === 1) return `${n} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

export function calcMedian(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function getHabitDayDate(tsOrDate) {
  const d = tsOrDate instanceof Date ? tsOrDate : new Date(tsOrDate);
  const shifted = new Date(
    d.getFullYear(), d.getMonth(), d.getDate(),
    d.getHours() - HABIT_DAY_ROLLOVER_HOUR, d.getMinutes(), d.getSeconds(), d.getMilliseconds()
  );
  return new Date(shifted.getFullYear(), shifted.getMonth(), shifted.getDate());
}

export function getHabitDayKey(tsOrDate) {
  const hd = getHabitDayDate(tsOrDate);
  const y = hd.getFullYear();
  const m = String(hd.getMonth() + 1).padStart(2, '0');
  const day = String(hd.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Czy znacznik czasu należy do tej samej „doby nawyku” (zmiana dnia o 04:00), co data odniesienia.
 * Jedyna funkcja „czy dziś?” w aplikacji — papieros o 01:00 liczy się jeszcze do poprzedniego dnia.
 */
export function isSameHabitDay(tsOrDate, refDate = new Date()) {
  return getHabitDayKey(tsOrDate) === getHabitDayKey(refDate);
}

export function getHabitDayBoundsMs(hdDate) {
  const start = new Date(hdDate.getFullYear(), hdDate.getMonth(), hdDate.getDate(), HABIT_DAY_ROLLOVER_HOUR, 0, 0, 0).getTime();
  const end = new Date(hdDate.getFullYear(), hdDate.getMonth(), hdDate.getDate() + 1, HABIT_DAY_ROLLOVER_HOUR, 0, 0, 0).getTime();
  return { start, end };
}

export function diffHabitDays(hdStart, hdEnd) {
  const utcA = Date.UTC(hdStart.getFullYear(), hdStart.getMonth(), hdStart.getDate());
  const utcB = Date.UTC(hdEnd.getFullYear(), hdEnd.getMonth(), hdEnd.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

export function addHabitDays(hdDate, offsetDays) {
  return new Date(hdDate.getFullYear(), hdDate.getMonth(), hdDate.getDate() + offsetDays);
}

export function getHabitHourAdj(tsOrDate) {
  const d = tsOrDate instanceof Date ? tsOrDate : new Date(tsOrDate);
  const h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  return h < HABIT_DAY_ROLLOVER_HOUR ? h + 24 : h;
}

export function formatHabitHourAdj(hAdj) {
  const totalMin = Math.round((((hAdj % 24) + 24) % 24) * 60) % (24 * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function getActiveDayFraction(tsOrDate, wakeStartHAdj, wakeEndHAdj) {
  const span = Math.max(1, wakeEndHAdj - wakeStartHAdj);
  const hAdj = getHabitHourAdj(tsOrDate);
  if (hAdj <= wakeStartHAdj) return 0;
  if (hAdj >= wakeEndHAdj) return 1;
  return (hAdj - wakeStartHAdj) / span;
}

export function doesHabitDayOverlapQuitting(hdDate, periods, nowMs = Date.now()) {
  const { start, end } = getHabitDayBoundsMs(hdDate);
  return periods.some(p => {
    const pStart = new Date(p.startedAt).getTime();
    const pEnd = p.endedAt ? new Date(p.endedAt).getTime() : nowMs;
    return pStart < end && pEnd > start;
  });
}

/** Zwraca znacznik końca palenia (ms); dla starszych wpisów bez endedAt > timestamp dolicza durationSeconds. */
export function getSmokedEndMs(evt) {
  if (!evt) return 0;
  const startMs = new Date(evt.timestamp).getTime();
  if (!Number.isFinite(startMs)) return 0;
  const endMs = evt.endedAt ? new Date(evt.endedAt).getTime() : NaN;
  if (Number.isFinite(endMs) && endMs > startMs) return endMs;
  if (typeof evt.durationSeconds === 'number' && evt.durationSeconds > 0) {
    return startMs + evt.durationSeconds * 1000;
  }
  return startMs;
}

/** Łączy mapy akcji { 'nazwa-akcji': handler } z modułów widoków; zdublowana nazwa to błąd programisty. */
export function mergeActionMaps(...maps) {
  const merged = {};
  for (const map of maps) {
    for (const [name, handler] of Object.entries(map || {})) {
      if (name in merged) throw new Error(`Zdublowana akcja: ${name}`);
      merged[name] = handler;
    }
  }
  return merged;
}
