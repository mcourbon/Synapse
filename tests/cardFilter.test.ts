import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterAndSortCards, cardCategories, cardMatches } from '../utils/cardFilter.ts';

const cards = [
  { id: 'a', front: 'Élève', back: 'student', categories: ['anglais'], created_at: '2026-12-01', next_review: '2026-12-20', lapses: 0 },
  { id: 'b', front: 'banane', back: 'banana', categories: ['anglais', 'fruits'], created_at: '2026-12-03', next_review: null, lapses: 4 },
  { id: 'c', front: 'Capitale du Japon', back: 'Tokyo', categories: null, created_at: '2026-12-02', next_review: '2026-12-11', lapses: 1 },
];
const ids = (list: { id: string }[]) => list.map(c => c.id).join('');

test('recherche sans accents ni majuscules, sur recto, verso et catégories', () => {
  assert.equal(cardMatches(cards[0], 'eleve'), true);
  assert.equal(cardMatches(cards[2], 'tokyo japon'), true);
  assert.equal(cardMatches(cards[2], 'tokyo paris'), false);
  assert.equal(cardMatches(cards[1], 'FRUITS'), true);
  assert.equal(cardMatches(cards[1], '   '), true);
});

test('tris', () => {
  assert.equal(ids(filterAndSortCards(cards, { sort: 'recent' })), 'bca');
  assert.equal(ids(filterAndSortCards(cards, { sort: 'oldest' })), 'acb');
  assert.equal(ids(filterAndSortCards(cards, { sort: 'alpha' })), 'bca');
  assert.equal(ids(filterAndSortCards(cards, { sort: 'due' })), 'bca');
  assert.equal(ids(filterAndSortCards(cards, { sort: 'hard' })), 'bca');
});

test('filtre par catégorie, combiné à la recherche', () => {
  assert.deepEqual(cardCategories(cards), ['anglais', 'fruits']);
  assert.equal(ids(filterAndSortCards(cards, { category: 'anglais', sort: 'oldest' })), 'ab');
  assert.equal(ids(filterAndSortCards(cards, { category: 'anglais', query: 'banana' })), 'b');
  assert.equal(ids(filterAndSortCards(cards, { category: 'fruits', query: 'eleve' })), '');
});
