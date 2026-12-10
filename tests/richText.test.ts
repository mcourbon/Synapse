import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRichText, stripRichText, toggleFormat } from '../utils/richText.ts';

const show = (text: string) =>
  parseRichText(text).map(s => (s.bold && s.italic ? `[BI:${s.text}]` : s.bold ? `[B:${s.text}]` : s.italic ? `[I:${s.text}]` : s.text)).join('');

test('mise en forme : gras, italique, les deux', () => {
  assert.equal(show('Le **cœur** a *quatre* cavités, ***vraiment***.'), 'Le [B:cœur] a [I:quatre] cavités, [BI:vraiment].');
  assert.equal(stripRichText('Le **cœur**'), 'Le cœur');
});

test('mise en forme : les étoiles ordinaires restent du texte', () => {
  assert.equal(show('2*3*4 = 24'), '2*3*4 = 24');
  assert.equal(show('note * importante'), 'note * importante');
  assert.equal(show('** pas fermé'), '** pas fermé');
  assert.equal(show('* a *'), '* a *');
  assert.equal(show('ligne *un\ndeux*'), 'ligne *un\ndeux*');
});

test('boutons B / I : ajoute, enlève, insère au curseur', () => {
  assert.deepEqual(toggleFormat('le cœur bat', 3, 7, 'bold'), { text: 'le **cœur** bat', selection: { start: 5, end: 9 } });
  assert.deepEqual(toggleFormat('le **cœur** bat', 5, 9, 'bold'), { text: 'le cœur bat', selection: { start: 3, end: 7 } });
  // italique sur du gras : ***, puis on l'enlève sans toucher au gras
  const both = toggleFormat('le **cœur** bat', 5, 9, 'italic');
  assert.equal(both.text, 'le ***cœur*** bat');
  assert.equal(toggleFormat(both.text, both.selection.start, both.selection.end, 'italic').text, 'le **cœur** bat');
  assert.deepEqual(toggleFormat('ab', 1, 1, 'italic'), { text: 'a**b', selection: { start: 2, end: 2 } });
});
