import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultState } from '../js/constants.js';
import {
  formatPLN,
  formatPolishCount,
  calcMedian,
  getHabitDayKey,
  getHabitHourAdj,
  getSmokedEndMs
} from '../js/utils.js';
import {
  normalizeQuittingPeriods,
  getAvgCostPerCig,
  createEvent,
  applyPhaseChange
} from '../js/state.js';
import {
  getTimedMeasurements,
  getRealAvgSmokeSeconds,
  getEffectiveAvgSmokeSeconds,
  calcIntraDayGapsMinutes,
  calcMedianIntervalMinutes,
  getObservationBaselineInfo,
  calcProgressSavings,
  getMatchingSubstitutes
} from '../js/analytics.js';

function makeLocalIso(year, month, day, hour, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

test('formatowanie PLN, koszt 1 papierosa do 2 miejsc po przecinku i odmiana polska', () => {
  const st = createDefaultState();
  st.settings.packPrice = 23.5;
  st.settings.cigsPerPack = 20;

  assert.equal(getAvgCostPerCig(st), 1.18);
  assert.equal(formatPLN(getAvgCostPerCig(st)), '1,18 zł');
  assert.equal(formatPLN(0), '0,00 zł');

  assert.equal(formatPolishCount(1, 'wpis', 'wpisy', 'wpisów'), '1 wpis');
  assert.equal(formatPolishCount(3, 'wpis', 'wpisy', 'wpisów'), '3 wpisy');
  assert.equal(formatPolishCount(12, 'wpis', 'wpisy', 'wpisów'), '12 wpisów');
  assert.equal(formatPolishCount(22, 'wpis', 'wpisy', 'wpisów'), '22 wpisy');

  assert.equal(calcMedian([10, 50, 20]), 20);
  assert.equal(calcMedian([10, 20, 30, 40]), 25);
});

test('doba nawykowa (granica 04:00) zalicza nocne papierosy do poprzedniego dnia i wyklucza przerwę na sen', () => {
  const lateEvening = makeLocalIso(2026, 5, 10, 23, 30);
  const afterMidnight = makeLocalIso(2026, 5, 11, 1, 30);
  const nextMorning = makeLocalIso(2026, 5, 11, 8, 30);

  assert.equal(getHabitDayKey(lateEvening), '2026-05-10');
  assert.equal(getHabitDayKey(afterMidnight), '2026-05-10');
  assert.equal(getHabitDayKey(nextMorning), '2026-05-11');
  assert.equal(getHabitHourAdj(afterMidnight), 25.5);

  const smoked = [
    { timestamp: lateEvening, type: 'smoked', phase: 'observation' },
    { timestamp: afterMidnight, type: 'smoked', phase: 'observation' },
    { timestamp: nextMorning, type: 'smoked', phase: 'observation' }
  ];

  const gaps = calcIntraDayGapsMinutes(smoked);
  assert.deepEqual(gaps, [120]); // 23:30 -> 01:30 = 120 min; 01:30 -> 08:30 pominięte jako sen
  assert.equal(calcMedianIntervalMinutes(smoked), 120);
});

test('getObservationBaselineInfo odrzuca niepełne popołudnie 1. dnia i liczy medianę z pełnych dni', () => {
  const st = createDefaultState(makeLocalIso(2026, 5, 1, 15, 0));
  st.events = [
    // Dzień 1: instalacja po południu (15:00 i 17:00) -> powinien zostać odrzucony przy >= 2 pełnych dniach
    { id: 'e1', timestamp: makeLocalIso(2026, 5, 1, 15, 0), type: 'smoked', phase: 'observation' },
    { id: 'e2', timestamp: makeLocalIso(2026, 5, 1, 17, 0), type: 'smoked', phase: 'observation' },
    // Dzień 2: pełny dzień — 6 sztuk co 2h (08:00..18:00)
    ...[8, 10, 12, 14, 16, 18].map((h, i) => ({
      id: `d2_${i}`, timestamp: makeLocalIso(2026, 5, 2, h, 0), type: 'smoked', phase: 'observation'
    })),
    // Dzień 3: pełny dzień — 8 sztuk
    ...[8, 9, 11, 13, 15, 17, 19, 21].map((h, i) => ({
      id: `d3_${i}`, timestamp: makeLocalIso(2026, 5, 3, h, 0), type: 'smoked', phase: 'observation'
    })),
    // Dzień 4: nietypowy wyskok — 20 sztuk (mediana powinna ochronić bazę!)
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `d4_${i}`, timestamp: makeLocalIso(2026, 5, 4, 7 + Math.floor(i * 0.7), (i * 15) % 60), type: 'smoked', phase: 'observation'
    }))
  ];

  const now = new Date(2026, 4, 5, 12, 0, 0); // 2026-05-05 12:00
  const baseline = getObservationBaselineInfo(now, st);

  assert.equal(baseline.source, 'full');
  assert.equal(baseline.fullDaysCount, 3);
  assert.equal(baseline.cigsPerDay, 8); // mediana z [6, 8, 20] = 8
  assert.equal(baseline.windowDetected, true);
});

test('applyPhaseChange skleja przypadkowe przełączenie trybu w ciągu 15 minut i usuwa martwe activeSmoke', () => {
  const t0 = new Date(2026, 4, 10, 9, 0, 0).getTime();
  const st = createDefaultState(new Date(t0 - 86400000).toISOString());
  st.activeSmoke = { eventId: 'legacy_1' };

  normalizeQuittingPeriods(st, new Date(t0));
  assert.equal('activeSmoke' in st, false);

  applyPhaseChange('quitting', t0, st);
  assert.equal(st.settings.quittingPeriods.length, 1);
  assert.equal(st.settings.quittingPeriods[0].endedAt, null);

  // Przypadkowy powrót do Obserwacji po 2 minutach i z powrotem na Rzucanie po kolejnych 3 minutach
  applyPhaseChange('observation', t0 + 2 * 60 * 1000, st);
  assert.notEqual(st.settings.quittingPeriods[0].endedAt, null);

  applyPhaseChange('quitting', t0 + 5 * 60 * 1000, st);
  assert.equal(st.settings.quittingPeriods.length, 1);
  assert.equal(st.settings.quittingPeriods[0].endedAt, null);
  assert.equal(st.settings.quittingPeriods[0].startedAt, new Date(t0).toISOString());
});

test('calcProgressSavings nalicza oszczędności tylko w oknie aktywności (bez snu) i nie cofa ich w gorszy dzień', () => {
  const startQuitIso = makeLocalIso(2026, 5, 10, 7, 0);
  const st = createDefaultState(startQuitIso);
  st.settings.packPrice = 20;
  st.settings.cigsPerPack = 20; // 1,00 zł / szt.
  st.settings.manualBaselineCigsPerDay = 16; // 16 szt. w domyślnym oknie 07:00-23:00 (16h -> 1 szt./godz.)
  st.settings.phase = 'quitting';
  st.settings.phaseChangedAt = startQuitIso;
  st.settings.quittingPeriods = [{ startedAt: startQuitIso, endedAt: null }];

  // Po 8 godzinach aktywności (07:00 -> 15:00) bez palenia: oczekiwane 8 szt.
  const at15 = new Date(2026, 4, 10, 15, 0, 0);
  const sav15 = calcProgressSavings(null, at15, st);
  assert.equal(sav15.mode, 'baseline');
  assert.equal(sav15.avoidedCigs, 8);
  assert.equal(sav15.savedCost, 8.00);

  // Przez noc (23:00 -> 03:30 tej samej doby nawykowej) licznik stoi na 16 szt.
  const at23 = new Date(2026, 4, 10, 23, 0, 0);
  const at0330 = new Date(2026, 4, 11, 3, 30, 0);
  assert.equal(calcProgressSavings(null, at23, st).avoidedCigs, 16);
  assert.equal(calcProgressSavings(null, at0330, st).avoidedCigs, 16);

  // Kolejnego dnia użytkownik wypala 20 szt. (więcej niż baza 16) — zebrane 16 szt. z dnia poprzedniego NIE maleje
  st.events = Array.from({ length: 20 }, (_, i) =>
    createEvent({
      type: 'smoked',
      timestamp: makeLocalIso(2026, 5, 11, 8 + Math.floor(i * 0.6), (i * 10) % 60)
    }, st)
  );
  const endDay2 = new Date(2026, 4, 11, 23, 0, 0);
  const savDay2 = calcProgressSavings(null, endDay2, st);
  assert.equal(savDay2.avoidedCigs, 16);
  assert.equal(savDay2.savedCost, 16.00);
});

test('pomiary czasu palenia nie liczą podwójnie powiązanych próbek i wydarzeń, a zamienniki SOS sortują się wg skuteczności', () => {
  const st = createDefaultState();
  assert.equal(getRealAvgSmokeSeconds(st), null);
  assert.equal(getEffectiveAvgSmokeSeconds(st), 300);

  st.events.push({
    id: 'evt_timed_1',
    type: 'smoked',
    timestamp: makeLocalIso(2026, 5, 10, 10, 0),
    durationSeconds: 240,
    durationSource: 'timer'
  });
  st.smokeDurationSamples.push(
    { id: 'smp_1', timestamp: makeLocalIso(2026, 5, 10, 10, 0), durationSeconds: 240, linkedEventId: 'evt_timed_1' },
    { id: 'smp_2', timestamp: makeLocalIso(2026, 5, 10, 12, 0), durationSeconds: 360, linkedEventId: null }
  );

  assert.deepEqual(getTimedMeasurements(st), [240, 360]);
  assert.equal(getRealAvgSmokeSeconds(st), 300);

  // Skuteczność zamienników dla wyzwalacza 'overstim': sub_2 ma 2 sukcesy, sub_1 ma 0 użyć -> sub_2 pierwszy
  st.events.push(
    { id: 's1', type: 'skipped', timestamp: makeLocalIso(2026, 5, 10, 13, 0), triggerId: 'overstim', sosUsed: true, substituteId: 'sub_2' },
    { id: 's2', type: 'skipped', timestamp: makeLocalIso(2026, 5, 10, 14, 0), triggerId: 'overstim', sosUsed: true, substituteId: 'sub_2' }
  );
  const ranked = getMatchingSubstitutes('overstim', st);
  assert.equal(ranked[0].id, 'sub_2');
});

test('getSmokedEndMs liczy czas od końca palenia, także gdy starszy wpis ma endedAt === timestamp', () => {
  const startIso = '2026-05-10T10:00:00.000Z';
  const startMs = new Date(startIso).getTime();

  // Starszy wpis: endedAt równe timestamp, ale ma durationSeconds = 300 (5 min)
  assert.equal(
    getSmokedEndMs({ timestamp: startIso, endedAt: startIso, durationSeconds: 300 }),
    startMs + 300 * 1000
  );

  // Nowy wpis: endedAt już przesunięte o czas palenia
  const endIso = '2026-05-10T10:06:00.000Z';
  assert.equal(
    getSmokedEndMs({ timestamp: startIso, endedAt: endIso, durationSeconds: 300 }),
    new Date(endIso).getTime()
  );

  // Wpis bez czasu trwania: zwraca timestamp
  assert.equal(
    getSmokedEndMs({ timestamp: startIso, endedAt: null, durationSeconds: null }),
    startMs
  );
});
