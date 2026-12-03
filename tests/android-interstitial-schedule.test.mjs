import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readAndroidInterstitialState,
  recordAndroidInterstitialShown,
  recordAndroidSuccessfulGeneration,
} from '../services/androidInterstitialSchedule.ts';

class MemoryStorage {
  #values = new Map();

  getItem(key) { return this.#values.has(key) ? this.#values.get(key) : null; }
  setItem(key, value) { this.#values.set(key, String(value)); }
  removeItem(key) { this.#values.delete(key); }
  clear() { this.#values.clear(); }
}

globalThis.localStorage = new MemoryStorage();

const dayOne = Date.UTC(2026, 0, 1, 12);
const dayTwo = Date.UTC(2026, 0, 2, 0, 1);

test('shows at generation 3 and every fifth generation after it', () => {
  const identity = 'scheduled-user';

  const dueCounts = [];
  for (let count = 1; count <= 13; count += 1) {
    const result = recordAndroidSuccessfulGeneration(identity, dayOne);
    if (result.count >= result.nextAdAt) {
      dueCounts.push(result.count);
      recordAndroidInterstitialShown(identity, result, dayOne);
    }
  }

  assert.deepEqual(dueCounts, [3, 8, 13]);
  assert.equal(readAndroidInterstitialState(identity, dayOne).nextAdAt, 18);
});

test('keeps one overdue opportunity until shown and spaces the next one from the actual show', () => {
  const identity = 'delayed-ad-user';
  for (let count = 1; count <= 10; count += 1) {
    const result = recordAndroidSuccessfulGeneration(identity, dayOne);
    assert.equal(result.nextAdAt, 3);
  }
  const opportunity = readAndroidInterstitialState(identity, dayOne);
  recordAndroidInterstitialShown(identity, opportunity, dayOne);
  recordAndroidInterstitialShown(identity, opportunity, dayOne);
  assert.equal(readAndroidInterstitialState(identity, dayOne).nextAdAt, 15);
});

test('resets stale data at the next UTC day', () => {
  const identity = 'utc-test-user';
  recordAndroidSuccessfulGeneration(identity, dayOne);
  recordAndroidSuccessfulGeneration(identity, dayOne);
  const oldOpportunity = recordAndroidSuccessfulGeneration(identity, dayOne);
  recordAndroidInterstitialShown(identity, oldOpportunity, dayTwo);

  const nextDay = readAndroidInterstitialState(identity, dayTwo);
  assert.deepEqual(nextDay, { utcDay: '2026-01-02', count: 0, nextAdAt: 3 });
  assert.deepEqual(recordAndroidSuccessfulGeneration(identity, dayTwo), {
    utcDay: '2026-01-02',
    count: 1,
    nextAdAt: 3,
  });
});

test('keeps guest and account counters independent', () => {
  recordAndroidSuccessfulGeneration('guest_user', dayOne);
  recordAndroidSuccessfulGeneration('guest_user', dayOne);
  recordAndroidSuccessfulGeneration('account-123', dayOne);

  assert.equal(readAndroidInterstitialState('guest_user', dayOne).count, 2);
  assert.equal(readAndroidInterstitialState('account-123', dayOne).count, 1);
});
