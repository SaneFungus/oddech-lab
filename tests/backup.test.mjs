import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultState } from '../js/constants.js';
import { createEvent } from '../js/state.js';
import {
  buildExportJsonPayload,
  buildExportCsvContent,
  analyzeImportPlan,
  applyImportMergePlan,
  buildReplacedStateFromImport
} from '../js/backup.js';

test('eksport JSON (schemat v2) oraz CSV (UTF-8 BOM, koszt do 2 miejsc po przecinku)', () => {
  const st = createDefaultState('2026-05-01T08:00:00.000Z');
  st.settings.packPrice = 21.5;
  st.settings.cigsPerPack = 20; // 1.08 zł

  const evt = createEvent({
    type: 'smoked',
    timestamp: '2026-05-01T09:15:00.000Z',
    endedAt: '2026-05-01T09:20:00.000Z',
    durationSeconds: 300,
    durationSource: 'estimated',
    triggerId: 'stress'
  }, st);
  st.events.push(evt);

  const exportedAt = new Date('2026-05-02T10:00:00.000Z');
  const jsonPayload = buildExportJsonPayload(exportedAt, st);

  assert.equal(jsonPayload.schema, 'oddech-lab');
  assert.equal(jsonPayload.schemaVersion, 2);
  assert.equal(jsonPayload.exportedAt, '2026-05-02T10:00:00.000Z');
  assert.equal(jsonPayload.app.substanceId, 'nicotine');
  assert.equal(jsonPayload.events[0].substanceId, 'nicotine');
  assert.equal(jsonPayload.events[0].variantId, 'cigarette');
  assert.equal(jsonPayload.events[0].unitCostSnapshot, 1.08);

  const csv = buildExportCsvContent(st);
  assert.equal(csv.startsWith('\uFEFFid,timestamp,'), true);
  assert.equal(csv.includes('"nicotine","cigarette","1.08"'), true);
  assert.equal(csv.includes('"Stres / napięcie"'), true);
});

test('import starszego pliku v1 uzupełnia pola schematu v2 i wylicza unitCostSnapshot', () => {
  const localState = createDefaultState('2026-05-01T08:00:00.000Z');

  const legacyV1File = {
    settings: {
      packPrice: 25,
      cigsPerPack: 20, // 1.25 zł/szt.
      phase: 'observation',
      triggers: [
        ...localState.settings.triggers,
        { id: 'trg_custom_1', label: 'Rozmowa telefoniczna' }
      ]
    },
    events: [
      {
        id: 'legacy_evt_1',
        timestamp: '2026-04-20T10:00:00.000Z',
        type: 'smoked',
        phase: 'observation',
        triggerId: 'trg_custom_1'
      }
    ]
  };

  const plan = analyzeImportPlan(legacyV1File, localState);
  assert.equal(plan.schemaVersion, 1);
  assert.equal(plan.fallbackCost, 1.25);
  assert.equal(plan.newEvents.length, 1);
  assert.equal(plan.newEvents[0].substanceId, 'nicotine');
  assert.equal(plan.newEvents[0].variantId, 'cigarette');
  assert.equal(plan.newEvents[0].unitCostSnapshot, 1.25);
  assert.equal(plan.newTriggers.length, 1);

  const replaced = buildReplacedStateFromImport(legacyV1File, plan, new Date('2026-05-02T12:00:00.000Z'));
  assert.equal(replaced.schema, 'oddech-lab');
  assert.equal(replaced.schemaVersion, 2);
  assert.equal(replaced.events[0].unitCostSnapshot, 1.25);
  assert.deepEqual(replaced.smokeDurationSamples, []);
});

test('scalanie (merge) pomija duplikaty po ID oraz po parze timestamp+type i dodaje tylko nowe próbki oraz cele', () => {
  const localState = createDefaultState('2026-05-01T08:00:00.000Z');
  localState.events = [
    {
      id: 'evt_1',
      timestamp: '2026-05-01T09:00:00.000Z',
      type: 'smoked',
      substanceId: 'nicotine',
      variantId: 'cigarette',
      unitCostSnapshot: 1.1
    }
  ];
  localState.smokeDurationSamples = [
    { id: 'smp_1', timestamp: '2026-05-01T09:00:00.000Z', durationSeconds: 290, linkedEventId: 'evt_1' }
  ];

  const incomingV2 = {
    schema: 'oddech-lab',
    schemaVersion: 2,
    settings: {
      savingsGoalName: 'Słuchawki',
      savingsGoalAmount: 250,
      substitutes: [
        // Niereferencjonowany preset gentle nie powinien zaśmiecać listy audhd
        { id: 'sub_g1', triggerId: 'overstim', label: 'Preset gentle' },
        // Własny zamiennik powinien zostać dodany
        { id: 'sub_custom_99', triggerId: 'stress', label: 'Krótki spacer z psem' }
      ]
    },
    smokeDurationSamples: [
      { id: 'smp_1', timestamp: '2026-05-01T09:00:00.000Z', durationSeconds: 290, linkedEventId: 'evt_1' },
      { id: 'smp_2', timestamp: '2026-05-01T11:00:00.000Z', durationSeconds: 310, linkedEventId: null }
    ],
    events: [
      // Duplikat po ID
      { id: 'evt_1', timestamp: '2026-05-01T09:00:00.000Z', type: 'smoked', unitCostSnapshot: 1.1 },
      // Duplikat po timestamp + type (inne ID)
      { id: 'evt_dup_ts', timestamp: '2026-05-01T09:00:00.000Z', type: 'smoked', unitCostSnapshot: 1.1 },
      // Nowy wpis
      { id: 'evt_2', timestamp: '2026-05-01T12:30:00.000Z', type: 'skipped', unitCostSnapshot: 1.1 }
    ]
  };

  const plan = analyzeImportPlan(incomingV2, localState);
  assert.equal(plan.totalEvents, 3);
  assert.equal(plan.duplicateEvents, 2);
  assert.equal(plan.newEvents.length, 1);
  assert.equal(plan.newSamples.length, 1);
  assert.equal(plan.newSubs.length, 1);
  assert.equal(plan.newSubs[0].id, 'sub_custom_99');

  applyImportMergePlan(plan, incomingV2, localState, new Date('2026-05-01T13:00:00.000Z'));
  assert.equal(localState.events.length, 2);
  assert.equal(localState.smokeDurationSamples.length, 2);
  assert.equal(localState.settings.savingsGoalName, 'Słuchawki');
  assert.equal(localState.settings.savingsGoalAmount, 250);
});
