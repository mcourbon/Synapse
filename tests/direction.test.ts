import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignDirections, questionText, answerText, canReverse, reverseItem, realCardId, expandDirections, reviewStorage, hasReverseColumns } from '../utils/direction.ts';

test('deux sens : seulement les collections activées, jamais les fiches', () => {
  const cards = [
    { id: 'a', front: 'chien', back: 'dog', both: true },
    { id: 'b', front: 'Titre\nligne', back: '', both: true }, // fiche
    { id: 'c', front: 'chat', back: 'cat', both: false },
  ];
  const out = assignDirections(cards, c => c.both, () => 0); // le tirage dit toujours "inverser"
  assert.deepEqual(out.map(c => !!c.reversed), [true, false, false]);
  assert.equal(questionText(out[0]), 'dog');
  assert.equal(answerText(out[0]), 'chien');
  assert.equal(questionText(out[2]), 'chat');
  assert.equal(canReverse(cards[1]), false);
});

test('deux sens : la 1re carte reste à l\'endroit si demandé, le tirage peut tout remettre à l\'endroit', () => {
  const cards = [{ front: 'a', back: 'b' }, { front: 'c', back: 'd' }];
  assert.deepEqual(assignDirections(cards, () => true, () => 0, true).map(c => !!c.reversed), [false, true]);
  const back = assignDirections([{ front: 'a', back: 'b', reversed: true }], () => true, () => 0.9);
  assert.equal(back[0].reversed, false);
});

test('deux sens, planning séparé : la vue inverse lit les colonnes rev_*', () => {
  const card = {
    id: 'a', front: 'perro', back: 'chien',
    next_review: '2026-12-30T00:00:00.000Z', stability: 30, difficulty: 3, interval: 14, repetitions: 5, lapses: 0,
    last_reviewed: '2026-12-16T00:00:00.000Z',
    rev_next_review: null, rev_stability: null, rev_difficulty: null, rev_interval: null, rev_repetitions: null,
    rev_lapses: null, rev_last_reviewed: null,
  };
  const rev = reverseItem(card);
  assert.equal(rev.id, 'a:rev');
  assert.equal(rev.reversed, true);
  assert.equal(rev.stability, null); // le sens inverse n'a jamais été vu : carte nouvelle
  assert.equal(rev.next_review, null);
  assert.equal(rev.interval, 0);
  assert.equal(questionText(rev), 'chien');
  assert.equal(realCardId(rev.id), 'a');
  assert.equal(realCardId('a'), 'a');
});

test('deux sens, planning séparé : deux éléments par carte éligible, jamais pour une fiche', () => {
  const cards = [
    { id: 'a', front: 'perro', back: 'chien', both: true },
    { id: 'b', front: 'Titre\nligne', back: '', both: true },
    { id: 'c', front: 'gato', back: 'chat', both: false },
  ];
  const items = expandDirections(cards, c => c.both);
  assert.deepEqual(items.map(i => i.id), ['a', 'a:rev', 'b', 'c']);
});

test('deux sens, planning séparé : une réponse sur le sens inverse écrit les colonnes rev_* de la carte', () => {
  const update = { stability: 2, next_review: 'x', interval: 1, repetitions: 1, lapses: 0, last_reviewed: 'y', difficulty: 5 };
  assert.deepEqual(reviewStorage({ id: 'a' }, update), { cardId: 'a', update });
  assert.deepEqual(reviewStorage({ id: 'a:rev', reversed: true }, update), {
    cardId: 'a',
    update: { rev_stability: 2, rev_next_review: 'x', rev_interval: 1, rev_repetitions: 1, rev_lapses: 0, rev_last_reviewed: 'y', rev_difficulty: 5 },
  });
  // Ancien mode (sens tiré au hasard, pas de vue inverse) : planning commun
  assert.deepEqual(reviewStorage({ id: 'a', reversed: true }, update), { cardId: 'a', update });
  assert.equal(hasReverseColumns([{ rev_next_review: null }]), true);
  assert.equal(hasReverseColumns([{ next_review: null }]), false);
});
