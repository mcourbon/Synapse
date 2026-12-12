import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCardsCsv, exportFileName } from '../utils/csvExport.ts';
import { parseCsvContent } from '../utils/csvImport.ts';

test("export CSV : relu à l'identique par l'import, fiches comprises", () => {
  const cards = [
    { front: 'Capitale, "officielle" ?', back: 'Sucre\n(La Paz : siège du gouvernement)', categories: ['géo', 'Amérique'] },
    { front: 'La photosynthèse\nChloroplastes\nProduit du glucose', back: '', categories: [] },
  ];
  const parsed = parseCsvContent(buildCardsCsv(cards));
  assert.equal(parsed.skippedRows, 0);
  assert.deepEqual(parsed.cards, [
    { front: cards[0].front, back: cards[0].back, categories: ['géo', 'Amérique'] },
    { front: cards[1].front, back: '', categories: null },
  ]);
});

test("export CSV : nom de fichier", () => {
  assert.equal(exportFileName('Anglais B2 — verbes'), 'anglais-b2-verbes.csv');
  assert.equal(exportFileName('🧠'), 'collection.csv');
});
