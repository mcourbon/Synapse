import { test } from 'node:test';
import assert from 'node:assert/strict';
import { widgetState, type WidgetSnapshot } from '../utils/widgetState.ts';
import { GOAL_ALL_DUE } from '../utils/engagement.ts';

const at = (d: number, h = 12) => new Date(2026, 11, d, h).toISOString();
const base: WidgetSnapshot = {
  day: '2026-12-11',
  reviews: [at(9), at(11, 20), at(12), at(15)],
  newCount: 30,
  dailyGoal: 20,
  newCardsPerDay: 10,
  todayCount: 8,
  newToday: 4,
  lastStudyDate: '2026-12-11',
  currentStreak: 5,
  freezes: 0,
};

test('widget : cartes dues du jour, objectif, série', () => {
  const s = widgetState(base, new Date(2026, 11, 11, 9));
  assert.deepEqual(s, { due: 32, todayCount: 8, goal: 20, done: false, allDueGoal: false, streak: 5, question: null });
});

test('widget : le lendemain, compteur à zéro et nouvelles cartes dues', () => {
  const s = widgetState(base, new Date(2026, 11, 12, 7));
  assert.equal(s.due, 33);
  assert.equal(s.todayCount, 0);
  assert.equal(s.streak, 5); // hier compte encore
  assert.equal(widgetState(base, new Date(2026, 11, 14, 7)).streak, 0);
});

test('widget : "finir mes cartes" compte les vues dues + le quota de nouvelles', () => {
  const s = widgetState({ ...base, dailyGoal: GOAL_ALL_DUE }, new Date(2026, 11, 11, 9));
  // 2 vues dues + 6 nouvelles restantes du quota, 8 déjà faites
  assert.equal(s.goal, 16);
  assert.equal(s.done, false);
  const finished = widgetState({ ...base, dailyGoal: GOAL_ALL_DUE, reviews: [at(15)], newCount: 0 }, new Date(2026, 11, 11, 9));
  assert.equal(finished.done, true);
});

test('widget : la question change chaque heure', () => {
  const snap = { ...base, questions: ['a', 'b', 'c'] };
  const h1 = widgetState(snap, new Date(2026, 11, 11, 9, 5)).question;
  const h1bis = widgetState(snap, new Date(2026, 11, 11, 9, 55)).question;
  const h2 = widgetState(snap, new Date(2026, 11, 11, 10, 5)).question;
  assert.equal(h1, h1bis);
  assert.notEqual(h1, h2);
  assert.ok(['a', 'b', 'c'].includes(String(h2)));
});
