import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderDecksByLastCard } from '../utils/deckOrder.ts';

const decks = [
  { id: 'recente', created_at: '2026-12-10T10:00:00Z' },
  { id: 'ancienne', created_at: '2026-01-01T10:00:00Z' },
  { id: 'moyenne', created_at: '2026-06-01T10:00:00Z' },
];
const ids = (list: { id: string }[]) => list.map(d => d.id).join(',');

test('la collection de la dernière carte ajoutée passe en tête', () => {
  const cards = [
    { deck_id: 'recente', created_at: '2026-12-11T09:00:00Z' },
    { deck_id: 'ancienne', created_at: '2026-12-15T09:00:00Z' },
    { deck_id: 'ancienne', created_at: '2026-02-01T09:00:00Z' },
  ];
  assert.equal(ids(orderDecksByLastCard(decks, cards)), 'ancienne,recente,moyenne');
});

test('sans carte, une collection compte à sa date de création (une toute neuve passe en tête)', () => {
  const neuve = { id: 'neuve', created_at: '2026-12-16T12:00:00Z' };
  const cards = [{ deck_id: 'ancienne', created_at: '2026-12-15T09:00:00Z' }];
  assert.equal(ids(orderDecksByLastCard([...decks, neuve], cards)), 'neuve,ancienne,recente,moyenne');
});

test('aucune carte : ordre de création, du plus récent au plus ancien', () => {
  assert.equal(ids(orderDecksByLastCard(decks, [])), 'recente,moyenne,ancienne');
});

test('ne modifie pas la liste reçue', () => {
  const copy = [...decks];
  orderDecksByLastCard(decks, [{ deck_id: 'ancienne', created_at: '2026-12-15T09:00:00Z' }]);
  assert.deepEqual(decks, copy);
});
