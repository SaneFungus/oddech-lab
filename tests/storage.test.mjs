import test from 'node:test';
import assert from 'node:assert/strict';

import { STORAGE_KEY, createDefaultState } from '../js/constants.js';
import {
  loadState,
  saveState,
  registerStorageNoticeHandler,
  CORRUPT_BACKUP_KEY
} from '../js/state.js';
import { isSameHabitDay } from '../js/utils.js';

function makeStorage(initial = {}, { failWrites = false } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => {
      if (failWrites) throw new Error('QuotaExceededError');
      data.set(k, String(v));
    },
    removeItem: (k) => data.delete(k)
  };
}

function collectNotices() {
  const notices = [];
  registerStorageNoticeHandler(kind => notices.push(kind));
  return notices;
}

test('uszkodzony zapis trafia do kopii awaryjnej i nie zostaje nadpisany bez śladu', () => {
  const notices = collectNotices();
  const storage = makeStorage({ [STORAGE_KEY]: '{"events": [ uszkodzone' });

  const st = loadState(storage);
  assert.deepEqual(st.events, []);
  assert.equal(storage.getItem(CORRUPT_BACKUP_KEY), '{"events": [ uszkodzone');
  assert.deepEqual(notices, ['corrupt-backed-up']);

  // Kolejny zapis nadpisuje klucz główny, ale kopia awaryjna zostaje.
  assert.equal(saveState(st, storage), true);
  assert.equal(storage.getItem(CORRUPT_BACKUP_KEY), '{"events": [ uszkodzone');
});

test('istniejąca kopia awaryjna nie jest nadpisywana kolejnym uszkodzonym zapisem', () => {
  collectNotices();
  const storage = makeStorage({ [STORAGE_KEY]: 'null', [CORRUPT_BACKUP_KEY]: 'pierwsza kopia' });
  loadState(storage);
  assert.equal(storage.getItem(CORRUPT_BACKUP_KEY), 'pierwsza kopia');
});

test('poprawny zapis wczytuje się bez komunikatów, a brak tablicy events daje pustą listę', () => {
  const notices = collectNotices();
  const saved = createDefaultState();
  saved.settings.packPrice = 30;
  const storage = makeStorage({ [STORAGE_KEY]: JSON.stringify({ ...saved, events: 'zly-typ' }) });

  const st = loadState(storage);
  assert.equal(st.settings.packPrice, 30);
  assert.deepEqual(st.events, []);
  assert.deepEqual(notices, []);
});

test('nieudany zapis (pełna pamięć) zwraca false i zgłasza komunikat tylko raz z serii', () => {
  const notices = collectNotices();
  const storage = makeStorage({}, { failWrites: true });
  const st = createDefaultState();

  assert.equal(saveState(st, storage), false);
  assert.equal(saveState(st, storage), false);
  assert.deepEqual(notices, ['save-failed']);

  const ok = makeStorage();
  assert.equal(saveState(st, ok), true);
  assert.equal(saveState(st, storage), false);
  assert.deepEqual(notices, ['save-failed', 'save-failed']);
});

test('„dziś” liczy się według doby nawyku (zmiana dnia o 04:00)', () => {
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();
  const now = new Date(2026, 11, 7, 1, 30); // 7 grudnia, 01:30 — jeszcze doba 6 grudnia

  assert.equal(isSameHabitDay(at(6, 22), now), true, '22:00 poprzedniego dnia to ta sama doba');
  assert.equal(isSameHabitDay(at(7, 0, 30), now), true);
  assert.equal(isSameHabitDay(at(6, 3, 59), now), false, '03:59 należy jeszcze do doby 5 grudnia');
  assert.equal(isSameHabitDay(at(7, 4), now), false, '04:00 zaczyna nową dobę');

  const morning = new Date(2026, 11, 7, 9, 0);
  assert.equal(isSameHabitDay(at(7, 4), morning), true);
  assert.equal(isSameHabitDay(at(7, 2), morning), false);
});
