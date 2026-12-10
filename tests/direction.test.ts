import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignDirections, questionText, answerText, canReverse } from '../utils/direction.ts';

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
