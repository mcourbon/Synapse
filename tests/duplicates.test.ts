import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questionKey, isDuplicateQuestion } from '../utils/duplicates.ts';

test('doublon : ignore casse, accents, mise en forme, espaces et ponctuation finale', () => {
  const keys = new Set([questionKey({ front: 'Capitale de la **Bolivie** ?', back: 'Sucre' })]);
  assert.equal(isDuplicateQuestion({ front: 'capitale de la  bolivie', back: '' + 'x' }, keys), true);
  assert.equal(isDuplicateQuestion({ front: 'Capitale de la Bolivie ?!', back: 'x' }, keys), true);
  assert.equal(isDuplicateQuestion({ front: 'Capitale du Pérou ?', back: 'x' }, keys), false);
});

test('doublon : une fiche se compare par son titre, un texte vide jamais', () => {
  const keys = new Set([questionKey({ front: 'La photosynthèse\nChloroplastes', back: '' })]);
  assert.equal(isDuplicateQuestion({ front: 'La photosynthese\nautre info', back: '' }, keys), true);
  assert.equal(isDuplicateQuestion({ front: '   ', back: 'x' }, new Set([''])), false);
});
