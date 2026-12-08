import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheduleNext, retrievability, getCardMastery, isDue } from '../utils/fsrs.ts';

const NOW = new Date('2026-03-10T12:00:00');
const daysAfter = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);
const daysBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 86_400_000;

test('nouvelle carte sue : premier intervalle de plusieurs jours', () => {
  const r = scheduleNext({ stability: null, difficulty: null }, 'medium', NOW);
  assert.equal(r.stability, 2.4); // W[2] = stabilité initiale pour Good
  assert.ok(r.interval >= 1);
  assert.equal(r.lapses, 0);
  assert.ok(r.nextReview > NOW);
});

test('"à revoir" : la carte revient 5 minutes plus tard', () => {
  const r = scheduleNext({ stability: null, difficulty: null }, 'hard', NOW);
  assert.equal(r.interval, 0);
  assert.equal(r.nextReview.getTime() - NOW.getTime(), 5 * 60_000);
});

test("rater une carte en cours d'apprentissage ne compte pas comme un oubli", () => {
  const first = scheduleNext({ stability: null, difficulty: null, lapses: 0, interval: 0 }, 'hard', NOW);
  assert.equal(first.lapses, 0);
  // Re-ratée dans la même session (intervalle 0 après le premier raté)
  const second = scheduleNext(
    { stability: first.stability, difficulty: first.difficulty, lastReviewed: NOW, lapses: first.lapses, interval: first.interval },
    'hard',
    daysAfter(NOW, 0.004)
  );
  assert.equal(second.lapses, 0);
});

test('rater une carte déjà acquise compte un oubli et fait chuter la stabilité', () => {
  const r = scheduleNext(
    { stability: 20, difficulty: 5, lastReviewed: NOW, lapses: 1, interval: 18 },
    'hard',
    daysAfter(NOW, 18)
  );
  assert.equal(r.lapses, 2);
  assert.ok(r.stability < 20);
});

test('réussites successives : intervalles croissants', () => {
  let state = { stability: null as number | null, difficulty: null as number | null, lastReviewed: NOW as Date, interval: 0 };
  let now = NOW;
  const intervals: number[] = [];
  for (let i = 0; i < 4; i++) {
    const r = scheduleNext(state, 'medium', now);
    intervals.push(r.interval);
    now = daysAfter(now, r.interval);
    state = { stability: r.stability, difficulty: r.difficulty, lastReviewed: r.lastReviewed, interval: r.interval };
  }
  for (let i = 1; i < intervals.length; i++) assert.ok(intervals[i] > intervals[i - 1], `intervalles : ${intervals}`);
});

test('le flou reste dans ±5 % de l\'intervalle', () => {
  for (let i = 0; i < 200; i++) {
    const r = scheduleNext({ stability: 30, difficulty: 5, lastReviewed: NOW, interval: 30 }, 'medium', daysAfter(NOW, 30));
    const actual = daysBetween(r.lastReviewed, r.nextReview);
    assert.ok(Math.abs(actual - r.interval) <= r.interval * 0.05 + 0.05, `${actual} vs ${r.interval}`);
  }
});

test('récupérabilité : 90 % au bout de S jours', () => {
  assert.equal(retrievability(0, 10), 1);
  assert.ok(Math.abs(retrievability(10, 10) - 0.9) < 1e-9);
});

test('niveaux de maîtrise', () => {
  assert.equal(getCardMastery(null, null), 'nouveau');
  assert.equal(getCardMastery(3, 5), 'apprentissage');
  assert.equal(getCardMastery(10, 5), 'consolidation');
  assert.equal(getCardMastery(30, 5), 'maîtrisé');
  assert.equal(getCardMastery(30, 8), 'révision');
  assert.equal(getCardMastery(30, 5, 3), 'difficile');
});

test('isDue compare des jours calendaires', () => {
  assert.equal(isDue(null), true);
  assert.equal(isDue(new Date()), true);
  assert.equal(isDue(daysAfter(new Date(), 2)), false);
});
