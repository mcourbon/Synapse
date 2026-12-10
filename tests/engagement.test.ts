import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDailyCount, goalDaysReached, shiftDayKey, updateStreakOnStudy, effectiveStreak,
  masteryLevelUp, masteryBreakdown, reviewForecast, MAX_STREAK_FREEZES,
  goalTarget, isGoalReached, parseCustomGoal, GOAL_ALL_DUE, selectDueCards, NO_NEW_CARDS_LIMIT, weekForecast, weeklyActivity,
} from '../utils/engagement.ts';
import { ACHIEVEMENTS, newlyUnlocked, emptyAchievementContext } from '../utils/achievements.ts';

test('compteur du jour : incrémente et oublie les vieux jours', () => {
  const counts = addDailyCount({ '2026-01-01': 5, '2026-12-07': 3 }, '2026-12-08');
  assert.deepEqual(counts, { '2026-12-07': 3, '2026-12-08': 1 });
  assert.equal(addDailyCount(counts, '2026-12-08', 2)['2026-12-08'], 3);
  assert.equal(goalDaysReached({ a: 20, b: 19, c: 25 }, 20), 2);
});

test('objectif "finir mes cartes" : atteint quand plus rien n\'est dû', () => {
  assert.equal(isGoalReached(GOAL_ALL_DUE, 12, 3), false);
  assert.equal(isGoalReached(GOAL_ALL_DUE, 15, 0), true);
  assert.equal(isGoalReached(GOAL_ALL_DUE, 0, 0), true); // rien à réviser aujourd'hui
  assert.equal(goalTarget(GOAL_ALL_DUE, 12, 3), 15);
  // Objectif chiffré : peu importe ce qui reste dû, même sans assez de cartes
  assert.equal(isGoalReached(20, 8, 0), false);
  assert.equal(isGoalReached(20, 20, 5), true);
  assert.equal(goalTarget(20, 8, 0), 20);
});

test('jours d\'objectif : chiffrés + jours "tout fini", sans doublon', () => {
  const counts = { '2026-12-01': 25, '2026-12-02': 5, '2026-12-03': 30 };
  assert.equal(goalDaysReached(counts, 20, ['2026-12-02', '2026-12-03']), 3);
  // "Finir mes cartes" : seuls les jours enregistrés comptent
  assert.equal(goalDaysReached(counts, GOAL_ALL_DUE, ['2026-12-02']), 1);
  assert.equal(goalDaysReached(counts, GOAL_ALL_DUE), 0);
});

test('objectif personnalisé : entier entre 1 et 500', () => {
  assert.equal(parseCustomGoal('15'), 15);
  assert.equal(parseCustomGoal(' 42 '), 42);
  assert.equal(parseCustomGoal('0'), null);
  assert.equal(parseCustomGoal('501'), null);
  assert.equal(parseCustomGoal(''), null);
  assert.equal(parseCustomGoal('12.5'), null);
});

test('décalage de jour local, y compris fin de mois et d\'année', () => {
  assert.equal(shiftDayKey('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDayKey('2026-03-01', -1), '2026-02-28');
});

test('série : lendemain +1, même jour inchangée, première fois 1', () => {
  assert.equal(updateStreakOnStudy('2026-12-07', 4, 0, '2026-12-08').streak, 5);
  assert.equal(updateStreakOnStudy('2026-12-08', 4, 0, '2026-12-08').streak, 4);
  assert.equal(updateStreakOnStudy(null, 0, 0, '2026-12-08').streak, 1);
});

test('série : un jour manqué couvert par un gel', () => {
  const r = updateStreakOnStudy('2026-12-06', 4, 1, '2026-12-08');
  assert.equal(r.streak, 5);
  assert.equal(r.freezes, 0);
  assert.deepEqual(r.frozenDays, ['2026-12-07']);
});

test('série : pas assez de gels, elle repart à 1 et les gels sont gardés', () => {
  const r = updateStreakOnStudy('2026-12-04', 10, 2, '2026-12-08'); // 3 jours manqués
  assert.equal(r.streak, 1);
  assert.equal(r.freezes, 2);
  assert.deepEqual(r.frozenDays, []);
});

test('un gel gagné tous les 7 jours, dans la limite de la réserve', () => {
  const r = updateStreakOnStudy('2026-12-07', 6, 0, '2026-12-08');
  assert.equal(r.streak, 7);
  assert.equal(r.earnedFreeze, true);
  assert.equal(r.freezes, 1);
  const full = updateStreakOnStudy('2026-12-07', 13, MAX_STREAK_FREEZES, '2026-12-08');
  assert.equal(full.earnedFreeze, false);
  assert.equal(full.freezes, MAX_STREAK_FREEZES);
  // Même jour : pas de second gel pour le même palier
  assert.equal(updateStreakOnStudy('2026-12-08', 7, 0, '2026-12-08').earnedFreeze, false);
});

test('série affichée : valable jusqu\'à minuit le lendemain, ou tant que les gels couvrent', () => {
  assert.equal(effectiveStreak('2026-12-07', 5, 0, '2026-12-08'), 5);
  assert.equal(effectiveStreak('2026-12-06', 5, 0, '2026-12-08'), 0);
  assert.equal(effectiveStreak('2026-12-06', 5, 1, '2026-12-08'), 5);
  assert.equal(effectiveStreak(null, 5, 1, '2026-12-08'), 0);
});

test('paliers de maîtrise : seuls les vrais progrès comptent', () => {
  assert.equal(masteryLevelUp('nouveau', 'apprentissage'), null);
  assert.equal(masteryLevelUp('apprentissage', 'consolidation'), 'consolidation');
  assert.equal(masteryLevelUp('révision', 'maîtrisé'), 'maîtrisé');
  assert.equal(masteryLevelUp('maîtrisé', 'maîtrisé'), null);
  assert.equal(masteryLevelUp('apprentissage', 'difficile'), null);
});

test('progression d\'une collection', () => {
  const b = masteryBreakdown([
    { stability: null, difficulty: null },
    { stability: 3, difficulty: 5 },
    { stability: 10, difficulty: 5 },
    { stability: 30, difficulty: 4 },
  ]);
  assert.deepEqual(b, { total: 4, mastered: 1, solid: 1, learning: 1, fresh: 1, masteredPercent: 25 });
  assert.equal(masteryBreakdown([]).masteredPercent, 0);
});

test('prévision : cartes de demain et prochaine date', () => {
  const now = new Date(2026, 11, 8, 15, 0);
  const f = reviewForecast([
    new Date(2026, 11, 8, 10).toISOString(), // déjà due
    new Date(2026, 11, 9, 9).toISOString(),
    new Date(2026, 11, 9, 20).toISOString(),
    new Date(2026, 11, 12).toISOString(),
    null,
  ], now);
  assert.equal(f.tomorrow, 2);
  assert.equal(f.next?.getDate(), 9);
});

test('badges : uniques, débloqués une seule fois', () => {
  const ids = ACHIEVEMENTS.map(a => a.id);
  assert.equal(new Set(ids).size, ids.length);
  const ctx = { ...emptyAchievementContext(new Date(2026, 11, 8, 14)), totalReviews: 1, streak: 3 };
  assert.deepEqual(newlyUnlocked(ctx, {}).map(a => a.id), ['premiere_revision', 'serie_3']);
  assert.deepEqual(newlyUnlocked(ctx, { premiere_revision: 'x' }).map(a => a.id), ['serie_3']);
});

test('badges secrets liés à l\'heure et à la date', () => {
  const review = (now: Date) => ({ ...emptyAchievementContext(now), isReview: true });
  assert.deepEqual(newlyUnlocked(review(new Date(2026, 5, 1, 2)), {}).map(a => a.id), ['oiseau_de_nuit']);
  assert.deepEqual(newlyUnlocked(review(new Date(2026, 11, 25, 14)), {}).map(a => a.id), ['joyeux_noel']);
  // Ouvrir l'app à 2 h du matin sans réviser ne débloque rien
  assert.deepEqual(newlyUnlocked(emptyAchievementContext(new Date(2026, 5, 1, 2)), {}), []);
});

test('nouvelles cartes : limitées par jour, les plus anciennes d\'abord', () => {
  const due = (v: string | null | undefined) => !v || v <= '2026-12-10';
  const cards = [
    { id: 'r1', last_reviewed: '2026-12-01', stability: 3, next_review: '2026-12-09' },
    { id: 'r2', last_reviewed: '2026-12-01', stability: 9, next_review: '2026-12-20' },
    { id: 'n3', created_at: '2026-12-03', next_review: null },
    { id: 'n1', created_at: '2026-12-01', next_review: null },
    { id: 'n2', created_at: '2026-12-02', next_review: null },
  ];
  const ids = (list: { id: string }[]) => list.map(c => c.id);
  assert.deepEqual(ids(selectDueCards(cards, due, 2, 0)), ['r1', 'n1', 'n2']);
  assert.deepEqual(ids(selectDueCards(cards, due, 2, 1)), ['r1', 'n1']);
  assert.deepEqual(ids(selectDueCards(cards, due, 2, 5)), ['r1']);
  assert.deepEqual(ids(selectDueCards(cards, due, NO_NEW_CARDS_LIMIT, 99)), ['r1', 'n3', 'n1', 'n2']);
  // Carte revue en bonus aujourd'hui (même redevenue due) : jamais dans l'objectif
  assert.deepEqual(ids(selectDueCards(cards, due, 2, 0, new Set(['r1', 'n1']))), ['n2', 'n3']);
});

test('prévisions sur 7 jours : retards le premier jour, nouvelles cartes exclues', () => {
  const now = new Date(2026, 11, 10, 9, 0);
  const at = (d: number, h = 12) => new Date(2026, 11, d, h).toISOString();
  const seen = { last_reviewed: at(1), stability: 2 };
  const forecast = weekForecast([
    { ...seen, next_review: at(5) },  // en retard -> aujourd'hui
    { ...seen, next_review: at(10) },
    { ...seen, next_review: at(11) },
    { ...seen, next_review: at(11, 23) },
    { ...seen, next_review: at(16) },
    { ...seen, next_review: at(17) }, // au-delà des 7 jours
    { next_review: null },            // nouvelle
  ], now);
  assert.deepEqual(forecast.map(d => d.count), [2, 2, 0, 0, 0, 0, 1]);
  assert.equal(forecast[0].key, '2026-12-10');
  assert.equal(forecast[6].key, '2026-12-16');
});

test('historique : réponses regroupées par semaine du lundi, semaine en cours en dernier', () => {
  const now = new Date(2026, 11, 10, 9); // jeudi 10 décembre
  const weeks = weeklyActivity({ '2026-12-07': 5, '2026-12-10': 3, '2026-12-06': 4, '2026-11-30': 2, '2026-01-01': 99 }, now, 3);
  assert.deepEqual(weeks, [
    { key: '2026-11-23', count: 0 },
    { key: '2026-11-30', count: 6 },
    { key: '2026-12-07', count: 8 },
  ]);
});
