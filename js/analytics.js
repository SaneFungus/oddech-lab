import {
  DEFAULT_WAKE_START_HADJ,
  DEFAULT_WAKE_END_HADJ,
  OBS_INTRADAY_MAX_GAP_MIN,
  QUIT_INTRADAY_MAX_GAP_MIN
} from './constants.js';
import {
  calcMedian,
  getHabitDayDate,
  getHabitDayKey,
  getHabitDayBoundsMs,
  diffHabitDays,
  addHabitDays,
  getHabitHourAdj,
  formatHabitHourAdj,
  getActiveDayFraction,
  doesHabitDayOverlapQuitting
} from './utils.js';
import { store, normalizeQuittingPeriods, getAvgCostPerCig } from './state.js';

export function getTimedMeasurements(st = store.state) {
  const samples = Array.isArray(st.smokeDurationSamples) ? st.smokeDurationSamples : [];
  const linkedIds = new Set(samples.map(s => s.linkedEventId).filter(Boolean));
  const durations = samples
    .map(s => s.durationSeconds)
    .filter(d => typeof d === 'number' && d > 0);

  st.events.forEach(e => {
    if (
      e.type === 'smoked' &&
      e.durationSource === 'timer' &&
      typeof e.durationSeconds === 'number' &&
      e.durationSeconds > 0 &&
      !linkedIds.has(e.id)
    ) {
      durations.push(e.durationSeconds);
    }
  });
  return durations;
}

export function getRealAvgSmokeSeconds(st = store.state) {
  const durations = getTimedMeasurements(st);
  if (durations.length === 0) return null;
  return durations.reduce((acc, d) => acc + d, 0) / durations.length;
}

export function getEffectiveAvgSmokeSeconds(st = store.state) {
  const real = getRealAvgSmokeSeconds(st);
  return real !== null ? real : (st.settings.minutesPerCig * 60);
}

export function calcEventCost(evt, fallbackPrice) {
  return (typeof evt.unitCostSnapshot === 'number' && evt.unitCostSnapshot > 0)
    ? evt.unitCostSnapshot
    : fallbackPrice;
}

export function sumEventsCost(list, fallbackPrice) {
  return list.reduce((acc, e) => acc + calcEventCost(e, fallbackPrice), 0);
}

export function getFilteredEvents(labRange = store.ui.labRange, nowMs = Date.now(), st = store.state) {
  if (labRange === 'all') return st.events;
  const cutoff = nowMs - Number(labRange) * 24 * 3600 * 1000;
  return st.events.filter(e => new Date(e.timestamp).getTime() >= cutoff);
}

export function getRangeShortLabel(labRange = store.ui.labRange) {
  if (Number(labRange) === 7) return '7 dni';
  if (Number(labRange) === 30) return '30 dni';
  return 'od początku';
}

export function calcIntraDayGapsMinutes(smokedList, maxGapMin = QUIT_INTRADAY_MAX_GAP_MIN) {
  if (!Array.isArray(smokedList) || smokedList.length < 2) return [];
  const sorted = smokedList.toSorted((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const gaps = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    // Overnight gap across different waking days (04:00 AM rollover) -> exclude sleep
    if (getHabitDayKey(prev.timestamp) !== getHabitDayKey(curr.timestamp)) continue;
    const diffMin = (new Date(curr.timestamp) - new Date(prev.timestamp)) / 60000;
    const prevObs = (prev.phase || 'observation') === 'observation';
    const currObs = (curr.phase || 'observation') === 'observation';
    const cap = (prevObs && currObs) ? Math.min(maxGapMin, OBS_INTRADAY_MAX_GAP_MIN) : maxGapMin;
    if (diffMin > 0 && diffMin <= cap) {
      gaps.push(diffMin);
    }
  }
  return gaps;
}

export function calcMedianIntervalMinutes(smokedList, maxGapMin = QUIT_INTRADAY_MAX_GAP_MIN) {
  return calcMedian(calcIntraDayGapsMinutes(smokedList, maxGapMin));
}

export function getObservationBaselineInfo(now = new Date(), st = store.state) {
  normalizeQuittingPeriods(st, now);
  const periods = st.settings.quittingPeriods || [];
  const nowMs = now.getTime();
  const todayKey = getHabitDayKey(now);

  const obsSmoked = st.events
    .filter(e => e.type === 'smoked' && (e.phase || 'observation') === 'observation')
    .toSorted((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  const baselineGapMin = calcMedianIntervalMinutes(obsSmoked, OBS_INTRADAY_MAX_GAP_MIN);

  const dayMap = new Map();
  obsSmoked.forEach(e => {
    const hd = getHabitDayDate(e.timestamp);
    const key = getHabitDayKey(e.timestamp);
    const hAdj = getHabitHourAdj(e.timestamp);
    let rec = dayMap.get(key);
    if (!rec) {
      rec = { key, hd, count: 0, firstHAdj: hAdj, lastHAdj: hAdj };
      dayMap.set(key, rec);
    }
    rec.count++;
    if (hAdj < rec.firstHAdj) rec.firstHAdj = hAdj;
    if (hAdj > rec.lastHAdj) rec.lastHAdj = hAdj;
  });

  const allObsDays = [...dayMap.values()].toSorted((a, b) => a.key.localeCompare(b.key));
  let completedPureDays = allObsDays.filter(
    d => d.key < todayKey && !doesHabitDayOverlapQuitting(d.hd, periods, nowMs)
  );

  let droppedPartialFirstDay = false;
  if (completedPureDays.length >= 2 && completedPureDays[0].firstHAdj >= 12.0) {
    completedPureDays = completedPureDays.slice(1);
    droppedPartialFirstDay = true;
  } else if (completedPureDays.length === 1 && completedPureDays[0].firstHAdj >= 13.0) {
    droppedPartialFirstDay = true;
  }

  const fullActiveDays = (completedPureDays.length === 1 && droppedPartialFirstDay)
    ? []
    : completedPureDays;

  const fullSpanCounts = [];
  if (fullActiveDays.length > 0) {
    const firstHd = fullActiveDays[0].hd;
    const lastHd = fullActiveDays.at(-1).hd;
    const spanLen = diffHabitDays(firstHd, lastHd);
    for (let offset = 0; offset <= spanLen; offset++) {
      const curHd = addHabitDays(firstHd, offset);
      if (doesHabitDayOverlapQuitting(curHd, periods, nowMs)) continue;
      const curKey = getHabitDayKey(new Date(curHd.getFullYear(), curHd.getMonth(), curHd.getDate(), 12, 0, 0));
      const rec = dayMap.get(curKey);
      fullSpanCounts.push(rec ? rec.count : 0);
    }
  }

  // Personal active waking window (automatically excludes night sleep)
  let wakeStartHAdj = DEFAULT_WAKE_START_HADJ;
  let wakeEndHAdj = DEFAULT_WAKE_END_HADJ;
  let windowDetected = false;

  const windowSourceDays = (fullActiveDays.length > 0 ? fullActiveDays : allObsDays)
    .filter(d => d.count >= 2 && (d.lastHAdj - d.firstHAdj) >= 4.0);
  if (windowSourceDays.length > 0) {
    const medFirst = calcMedian(windowSourceDays.map(d => d.firstHAdj));
    const medLast = calcMedian(windowSourceDays.map(d => d.lastHAdj));
    const padH = Math.min(1.0, Math.max(0.25, (baselineGapMin || 45) / 120));
    const candStart = Math.max(4.0, medFirst - padH);
    const candEnd = Math.min(28.0, medLast + padH);
    if ((candEnd - candStart) >= 10.0 && (candEnd - candStart) <= 20.5) {
      wakeStartHAdj = Math.round(candStart * 4) / 4;
      wakeEndHAdj = Math.round(candEnd * 4) / 4;
      windowDetected = true;
    }
  }

  const activeHoursPerDay = Math.max(8, wakeEndHAdj - wakeStartHAdj);
  const sleepHoursPerDay = Math.max(0, 24 - activeHoursPerDay);

  let autoBaselineCigs = null;
  let autoQuality = 'none'; // 'full' | 'provisional' | 'none'

  if (fullSpanCounts.length > 0) {
    const medSpan = calcMedian(fullSpanCounts);
    if (medSpan > 0) {
      autoBaselineCigs = Math.round(medSpan * 10) / 10;
    } else {
      const avgSpan = fullSpanCounts.reduce((a, b) => a + b, 0) / fullSpanCounts.length;
      autoBaselineCigs = avgSpan > 0 ? Math.round(avgSpan * 10) / 10 : null;
    }
    if (autoBaselineCigs !== null) autoQuality = 'full';
  } else if (allObsDays.length > 0) {
    const sampleDay = completedPureDays.length === 1 ? completedPureDays[0] : allObsDays.at(-1);
    if (sampleDay && sampleDay.count >= 2) {
      const isToday = sampleDay.key === todayKey;
      const endRefHAdj = isToday
        ? Math.min(wakeEndHAdj, Math.max(sampleDay.lastHAdj + 0.25, getHabitHourAdj(now)))
        : Math.max(wakeEndHAdj, sampleDay.lastHAdj + 0.25);
      const startRefHAdj = sampleDay.firstHAdj >= 12.0
        ? sampleDay.firstHAdj - 0.25
        : wakeStartHAdj;
      const observedActiveH = Math.max(0.25 * activeHoursPerDay, endRefHAdj - startRefHAdj);
      const frac = Math.min(1, Math.max(0.25, observedActiveH / activeHoursPerDay));
      autoBaselineCigs = Math.round((sampleDay.count / frac) * 10) / 10;
      autoQuality = 'provisional';
    } else if (sampleDay && sampleDay.count === 1 && sampleDay.key < todayKey) {
      autoBaselineCigs = 1;
      autoQuality = 'provisional';
    }
  }

  const manualVal = st.settings.manualBaselineCigsPerDay;
  const hasManual = typeof manualVal === 'number' && manualVal > 0;
  const effectiveCigsPerDay = hasManual ? manualVal : autoBaselineCigs;
  const source = hasManual ? 'manual' : autoQuality;

  return {
    cigsPerDay: effectiveCigsPerDay,
    autoBaselineCigs,
    manualBaselineCigs: hasManual ? manualVal : null,
    source,
    fullDaysCount: fullSpanCounts.length,
    obsEventsCount: obsSmoked.length,
    baselineGapMin,
    wakeStartHAdj,
    wakeEndHAdj,
    wakeStartLabel: formatHabitHourAdj(wakeStartHAdj),
    wakeEndLabel: formatHabitHourAdj(wakeEndHAdj),
    activeHoursPerDay,
    sleepHoursPerDay,
    windowDetected
  };
}

export function calcEffectiveWakingDaysInRange(
  labRange = store.ui.labRange,
  now = new Date(),
  st = store.state,
  precomputedBaseline = null
) {
  const baseline = precomputedBaseline || getObservationBaselineInfo(now, st);
  if (st.events.length === 0) return 1;
  const nowMs = now.getTime();
  let minTs = Infinity;
  st.events.forEach(e => {
    const t = new Date(e.timestamp).getTime();
    if (t < minTs) minTs = t;
  });
  if (!Number.isFinite(minTs)) return 1;

  const rangeCutoffMs = labRange === 'all' ? minTs : Math.max(minTs, nowMs - Number(labRange) * 86400000);
  const startHd = getHabitDayDate(new Date(rangeCutoffMs));
  const endHd = getHabitDayDate(now);
  const spanDays = diffHabitDays(startHd, endHd);
  if (spanDays <= 0) {
    const fStart = rangeCutoffMs <= getHabitDayBoundsMs(endHd).start
      ? 0
      : getActiveDayFraction(new Date(rangeCutoffMs), baseline.wakeStartHAdj, baseline.wakeEndHAdj);
    const fNow = getActiveDayFraction(now, baseline.wakeStartHAdj, baseline.wakeEndHAdj);
    return Math.max(0.5, fNow - fStart);
  }

  let effDays = 0;
  for (let d = 0; d <= spanDays; d++) {
    const curHd = addHabitDays(startHd, d);
    const bounds = getHabitDayBoundsMs(curHd);
    const segStart = Math.max(rangeCutoffMs, bounds.start);
    const segEnd = Math.min(nowMs, bounds.end);
    if (segEnd <= segStart) continue;
    const fStart = segStart <= bounds.start
      ? 0
      : getActiveDayFraction(new Date(segStart), baseline.wakeStartHAdj, baseline.wakeEndHAdj);
    const fEnd = segEnd >= bounds.end
      ? 1
      : getActiveDayFraction(new Date(segEnd), baseline.wakeStartHAdj, baseline.wakeEndHAdj);
    effDays += Math.max(0, fEnd - fStart);
  }
  return Math.max(0.5, effDays);
}

export function getDailyTempoInfo(now = new Date(), st = store.state, precomputedBaseline = null) {
  const baseline = precomputedBaseline || getObservationBaselineInfo(now, st);
  if (st.events.length === 0) {
    const manualTempo = baseline.manualBaselineCigs || 0;
    return { tempoPerDay: manualTempo, windowDays: 1, recentSmokedCount: 0 };
  }

  // When in Observation with established baseline, use the outlier-resistant median/manual baseline directly
  if (st.settings.phase === 'observation' && baseline.cigsPerDay && (baseline.source === 'full' || baseline.source === 'manual')) {
    return {
      tempoPerDay: baseline.cigsPerDay,
      windowDays: Math.max(1, baseline.fullDaysCount || 1),
      recentSmokedCount: baseline.obsEventsCount
    };
  }

  const todayHd = getHabitDayDate(now);
  const sortedEvts = st.events.toSorted((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const firstEvt = sortedEvts[0];
  const firstHd = getHabitDayDate(firstEvt.timestamp);
  const firstHAdj = getHabitHourAdj(firstEvt.timestamp);

  // Completed past habit days up to 14 days back (excluding partial install afternoon if >=2 completed days exist)
  const completedSpan = diffHabitDays(firstHd, todayHd);
  if (completedSpan >= 1) {
    const effectiveFirstHd = (completedSpan >= 2 && firstHAdj >= 12.0)
      ? addHabitDays(firstHd, 1)
      : firstHd;
    const availCompletedDays = Math.max(1, diffHabitDays(effectiveFirstHd, todayHd));
    const windowDays = Math.min(14, availCompletedDays);
    const winStartHd = addHabitDays(todayHd, -windowDays);
    const cutoffStartMs = getHabitDayBoundsMs(winStartHd).start;
    const cutoffEndMs = getHabitDayBoundsMs(todayHd).start;
    const recentSmokedCount = st.events.filter(e => {
      if (e.type !== 'smoked') return false;
      const t = new Date(e.timestamp).getTime();
      return t >= cutoffStartMs && t < cutoffEndMs;
    }).length;
    return {
      tempoPerDay: recentSmokedCount / windowDays,
      windowDays,
      recentSmokedCount
    };
  }

  // Day 1 fallback: use baseline estimate or today's count
  const todaySmokedCount = st.events.filter(
    e => e.type === 'smoked' && getHabitDayKey(e.timestamp) === getHabitDayKey(now)
  ).length;
  return {
    tempoPerDay: baseline.cigsPerDay || todaySmokedCount,
    windowDays: 1,
    recentSmokedCount: todaySmokedCount
  };
}

export function calcProgressSavings(
  rangeStartMs = null,
  now = new Date(),
  st = store.state,
  precomputedBaseline = null
) {
  const baseline = precomputedBaseline || getObservationBaselineInfo(now, st);
  const fallbackPrice = getAvgCostPerCig(st);
  const effAvgSec = getEffectiveAvgSmokeSeconds(st);
  const nowMs = now.getTime();
  const winStartMs = (typeof rangeStartMs === 'number' && Number.isFinite(rangeStartMs)) ? rangeStartMs : -Infinity;

  const periods = st.settings.quittingPeriods || [];
  const hasBaseline = typeof baseline.cigsPerDay === 'number' && baseline.cigsPerDay > 0;

  const eventsInWin = st.events
    .filter(e => {
      const t = new Date(e.timestamp).getTime();
      return t >= winStartMs && t <= nowMs + 60000;
    })
    .toSorted((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  const skippedInWin = eventsInWin.filter(e => e.type === 'skipped');

  const activePeriods = periods
    .map(p => ({
      startMs: Math.max(winStartMs, new Date(p.startedAt).getTime()),
      endMs: Math.min(nowMs, p.endedAt ? new Date(p.endedAt).getTime() : nowMs)
    }))
    .filter(p => Number.isFinite(p.startMs) && Number.isFinite(p.endMs) && p.endMs > p.startMs);

  if (!hasBaseline || activePeriods.length === 0) {
    const avoidedCount = skippedInWin.length;
    const savedCost = Math.round(sumEventsCost(skippedInWin, fallbackPrice) * 100) / 100;
    return {
      mode: hasBaseline ? 'no-quit-period' : 'clicks-only',
      baseline,
      avoidedCigs: avoidedCount,
      expectedCigs: 0,
      quitSmokedCigs: 0,
      savedCost,
      savedTimeSec: avoidedCount * effAvgSec
    };
  }

  const isInActiveQuitPeriod = (tsMs) => activePeriods.some(p => tsMs >= p.startMs && tsMs <= p.endMs + 1000);
  const obsSkippedInWin = skippedInWin.filter(e => !isInActiveQuitPeriod(new Date(e.timestamp).getTime()));

  let totalAvoidedCigs = obsSkippedInWin.length;
  let totalSavedCost = sumEventsCost(obsSkippedInWin, fallbackPrice);

  const allChrono = st.events.toSorted((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  let evtCursor = 0;
  let runningUnitCost = fallbackPrice;

  let cumulativeQuitRawAvoided = 0;
  let cumulativeQuitWholeCigs = 0;
  let totalExpectedRaw = 0;
  let totalQuitSmoked = 0;

  const daySegmentsMap = new Map();
  activePeriods.forEach(p => {
    const firstHd = getHabitDayDate(new Date(p.startMs));
    const lastHd = getHabitDayDate(new Date(Math.max(p.startMs, p.endMs - 1)));
    const daysSpan = diffHabitDays(firstHd, lastHd);
    for (let d = 0; d <= daysSpan; d++) {
      const curHd = addHabitDays(firstHd, d);
      const bounds = getHabitDayBoundsMs(curHd);
      const segStart = Math.max(p.startMs, bounds.start);
      const segEnd = Math.min(p.endMs, bounds.end);
      if (segEnd <= segStart) continue;
      const key = getHabitDayKey(new Date(curHd.getFullYear(), curHd.getMonth(), curHd.getDate(), 12, 0, 0));
      let entry = daySegmentsMap.get(key);
      if (!entry) {
        entry = { key, hd: curHd, bounds, segments: [] };
        daySegmentsMap.set(key, entry);
      }
      entry.segments.push({ segStart, segEnd });
    }
  });

  const orderedHabitDays = [...daySegmentsMap.values()].toSorted((a, b) => a.key.localeCompare(b.key));

  orderedHabitDays.forEach(dayEntry => {
    const { bounds, segments } = dayEntry;
    while (evtCursor < allChrono.length && new Date(allChrono[evtCursor].timestamp).getTime() <= bounds.end) {
      const snap = allChrono[evtCursor].unitCostSnapshot;
      if (typeof snap === 'number' && snap > 0) runningUnitCost = snap;
      evtCursor++;
    }

    let dayExpected = 0;
    let dayCapacity = 0;
    let daySmoked = 0;
    let daySkipped = 0;

    segments.forEach(({ segStart, segEnd }) => {
      const fStart = segStart <= bounds.start
        ? 0
        : getActiveDayFraction(new Date(segStart), baseline.wakeStartHAdj, baseline.wakeEndHAdj);
      const fEnd = segEnd >= bounds.end
        ? 1
        : getActiveDayFraction(new Date(segEnd), baseline.wakeStartHAdj, baseline.wakeEndHAdj);
      const isStillActiveToday = (st.settings.phase === 'quitting' && Math.abs(segEnd - nowMs) < 2000 && nowMs < bounds.end);
      const fCapEnd = isStillActiveToday ? 1 : fEnd;

      dayExpected += Math.max(0, fEnd - fStart) * baseline.cigsPerDay;
      dayCapacity += Math.max(0, fCapEnd - fStart) * baseline.cigsPerDay;
    });

    eventsInWin.forEach(e => {
      const t = new Date(e.timestamp).getTime();
      if (t < bounds.start || t >= bounds.end) return;
      if (!segments.some(s => t >= s.segStart && t <= s.segEnd + 1000)) return;
      if (e.type === 'smoked') daySmoked++;
      else if (e.type === 'skipped') daySkipped++;
    });

    totalExpectedRaw += dayExpected;
    totalQuitSmoked += daySmoked;

    const dayAllowance = Math.max(0, dayCapacity - daySmoked);
    const dayAvoidedRaw = Math.max(
      0,
      dayExpected - daySmoked,
      Math.min(dayAllowance, daySkipped)
    );

    cumulativeQuitRawAvoided += dayAvoidedRaw;
    const newWhole = Math.floor(cumulativeQuitRawAvoided + 1e-9);
    const deltaWhole = Math.max(0, newWhole - cumulativeQuitWholeCigs);
    if (deltaWhole > 0) {
      cumulativeQuitWholeCigs = newWhole;
      totalAvoidedCigs += deltaWhole;
      totalSavedCost += deltaWhole * runningUnitCost;
    }
  });

  return {
    mode: 'baseline',
    baseline,
    avoidedCigs: totalAvoidedCigs,
    expectedCigs: Math.round(totalExpectedRaw * 10) / 10,
    quitSmokedCigs: totalQuitSmoked,
    savedCost: Math.round(totalSavedCost * 100) / 100,
    savedTimeSec: totalAvoidedCigs * effAvgSec
  };
}

export function getEffectiveCalcReduction(tempoPerDay, calcReduceBy = store.ui.calcReduceBy) {
  if (tempoPerDay <= 0) return 0;
  if (calcReduceBy === 'all') return tempoPerDay;
  if (calcReduceBy === null) {
    if (tempoPerDay >= 2) return 2;
    if (tempoPerDay >= 1) return 1;
    return Number(tempoPerDay.toFixed(1));
  }
  return Math.max(0, Math.min(tempoPerDay, calcReduceBy));
}

export function getQuittingDayNumber(now = new Date(), st = store.state) {
  if (st.settings.phase !== 'quitting' || !st.settings.phaseChangedAt) return null;
  const start = new Date(st.settings.phaseChangedAt);
  if (Number.isNaN(start.getTime())) return 1;
  const startMid = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const nowMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(1, Math.round((nowMid - startMid) / 86400000) + 1);
}

export function getSubstituteStatsMap(selectedTriggerId = store.ui.sos.selectedTrigger, st = store.state) {
  const statsMap = {};
  st.events.forEach(e => {
    if (!e.sosUsed || !e.substituteId) return;
    if (!statsMap[e.substituteId]) {
      statsMap[e.substituteId] = { total: 0, skipped: 0, trigTotal: 0, trigSkipped: 0 };
    }
    const entry = statsMap[e.substituteId];
    entry.total++;
    if (e.type === 'skipped') entry.skipped++;
    if (e.triggerId === selectedTriggerId) {
      entry.trigTotal++;
      if (e.type === 'skipped') entry.trigSkipped++;
    }
  });
  return statsMap;
}

export function getMatchingSubstitutes(selectedTriggerId = store.ui.sos.selectedTrigger, st = store.state) {
  const matched = st.settings.substitutes.filter(s => s.triggerId === selectedTriggerId);
  const baseList = matched.length > 0 ? matched : st.settings.substitutes;
  const statsMap = getSubstituteStatsMap(selectedTriggerId, st);

  // Sort by smoothed efficacy (Laplace smoothing: untested = 0.50, proven winners > 0.50, failed < 0.50)
  return baseList
    .map((sub, idx) => {
      const stEntry = statsMap[sub.id] || { total: 0, skipped: 0, trigTotal: 0, trigSkipped: 0 };
      const useTrig = stEntry.trigTotal > 0;
      const relSkipped = useTrig ? stEntry.trigSkipped : stEntry.skipped;
      const relTotal = useTrig ? stEntry.trigTotal : stEntry.total;
      const score = (relSkipped + 1) / (relTotal + 2);
      return { sub, idx, st: stEntry, score, relSkipped, relTotal };
    })
    .sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      if (b.relSkipped !== a.relSkipped) return b.relSkipped - a.relSkipped;
      return a.idx - b.idx;
    })
    .map(item => item.sub);
}
