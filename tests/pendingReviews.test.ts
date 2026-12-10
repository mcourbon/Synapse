import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPending, pendingToday, type PendingReview } from '../utils/pendingReviews.ts';

const item = (cardId: string, at: string, update: Record<string, unknown>, wasNew = false): PendingReview => ({
  key: `${cardId}-${at}`, userId: 'u', cardId, update, stats: { at, wasNew },
});

test('hors ligne : les réponses en attente sont appliquées aux cartes, la dernière gagne', () => {
  const cards = [{ id: 'a', next_review: 'x' }, { id: 'b', next_review: 'y' }];
  const out = applyPending(cards, [
    item('a', '2026-12-10T08:00:00', { next_review: 'soon' }),
    item('a', '2026-12-10T08:05:00', { next_review: 'later' }),
  ]);
  assert.deepEqual(out.map(c => c.next_review), ['later', 'y']);
  assert.equal(applyPending(cards, []), cards);
});

test('hors ligne : seules les réponses du jour comptent pour l\'objectif', () => {
  const at = (d: number) => new Date(2026, 11, d, 9).toISOString();
  const counts = pendingToday([item('a', at(9), {}), item('b', at(10), {}, true), item('c', at(10), {})], '2026-12-10');
  assert.deepEqual(counts, { reviews: 2, newCards: 1 });
});
