// utils/csvExport.ts
// CSV d'une collection, relisible par l'import (utils/csvImport.ts) : en-tête
// recto,verso,categories, catégories séparées par ";", fiches avec un verso vide.
// Pur (pas d'I/O) ; l'enregistrement du fichier est dans lib/csvFileWriter.ts.
import type { Card } from '../types/database';

function csvField(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function buildCardsCsv(cards: Pick<Card, 'front' | 'back' | 'categories'>[]): string {
  const lines = ['recto,verso,categories'];
  for (const card of cards) {
    lines.push([card.front, card.back ?? '', (card.categories ?? []).join(';')].map(csvField).join(','));
  }
  // BOM : Excel ouvre alors le fichier en UTF-8 (accents)
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/** Nom de fichier lisible et sûr pour une collection : "Anglais B2" -> "anglais-b2.csv". */
export function exportFileName(deckName: string): string {
  const slug = deckName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return `${slug || 'collection'}.csv`;
}
