import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextDayStreak, toLocalDateKey, daysBetweenKeys } from '../utils/date.ts';

test('première révision : série à 1', () => {
  assert.equal(nextDayStreak(null, 0, '2026-03-10'), 1);
});

test('même jour : série inchangée', () => {
  assert.equal(nextDayStreak('2026-03-10', 4, '2026-03-10'), 4);
});

test('lendemain : +1, y compris au changement de mois et d\'heure', () => {
  assert.equal(nextDayStreak('2026-03-10', 4, '2026-03-11'), 5);
  assert.equal(nextDayStreak('2026-02-28', 4, '2026-03-01'), 5);
  assert.equal(nextDayStreak('2026-03-28', 4, '2026-03-29'), 5); // passage à l'heure d'été
});

test('un jour sauté : la série repart à 1', () => {
  assert.equal(nextDayStreak('2026-03-08', 4, '2026-03-10'), 1);
});

test('dernière date "dans le futur" (ancienne date UTC) : on ne casse rien', () => {
  assert.equal(nextDayStreak('2026-03-11', 4, '2026-03-10'), 4);
});

test('accepte un horodatage complet en base', () => {
  assert.equal(nextDayStreak('2026-03-09T23:30:00.000Z', 2, '2026-03-10'), 3);
});

test('clé de jour locale, pas UTC', () => {
  assert.equal(toLocalDateKey(new Date(2026, 2, 10, 0, 30)), '2026-03-10');
  assert.equal(daysBetweenKeys('2026-03-01', '2026-03-31'), 30);
});
