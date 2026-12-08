import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitNotesIntoFiches, ficheSteps, isFiche, cardTitle } from '../utils/fiche.ts';

test('un bloc par ligne vide, 1re ligne = titre', () => {
  const notes = `La photosynthèse
Se passe dans les chloroplastes
Produit du glucose et de l'oxygène

La respiration
Se passe dans les mitochondries`;
  const { fiches, skipped } = splitNotesIntoFiches(notes);
  assert.deepEqual(fiches, [
    "La photosynthèse\nSe passe dans les chloroplastes\nProduit du glucose et de l'oxygène",
    'La respiration\nSe passe dans les mitochondries',
  ]);
  assert.equal(skipped, 0);
});

test('titres markdown, puces, deux-points et fins de ligne Windows', () => {
  const notes = '# Révolution française :\r\n- 1789 : prise de la Bastille\r\n* 1792 : la République\r\n## Empire\r\n• 1804 : sacre';
  const { fiches } = splitNotesIntoFiches(notes);
  assert.deepEqual(fiches, [
    'Révolution française\n1789 : prise de la Bastille\n1792 : la République',
    'Empire\n1804 : sacre',
  ]);
});

test('un titre seul ne fait pas de fiche', () => {
  const { fiches, skipped } = splitNotesIntoFiches('Chapitre 1\n\nDéfinition\nUne info\n\n\n');
  assert.deepEqual(fiches, ['Définition\nUne info']);
  assert.equal(skipped, 1);
});

test('une fiche trop longue est coupée, avec « (suite) »', () => {
  const infos = Array.from({ length: 6 }, (_, i) => `info ${i} ${'x'.repeat(20)}`);
  const { fiches } = splitNotesIntoFiches(['Titre', ...infos].join('\n'), 80);
  assert.ok(fiches.length > 1);
  assert.ok(fiches.every(f => f.length <= 80));
  assert.ok(fiches[1].startsWith('Titre (suite)\n'));
  const allInfos = fiches.flatMap(f => f.split('\n').slice(1));
  assert.deepEqual(allInfos, infos);
});

test('texte vide : aucune fiche', () => {
  assert.deepEqual(splitNotesIntoFiches('  \n\n '), { fiches: [], skipped: 0 });
});

test('fiche existante : étapes et titre', () => {
  assert.deepEqual(ficheSteps('Titre\n\n  a \nb'), ['Titre', 'a', 'b']);
  assert.equal(isFiche({ back: '' }), true);
  assert.equal(isFiche({ back: 'réponse' }), false);
  assert.equal(cardTitle({ front: 'Titre\na', back: '' }), 'Titre');
});
