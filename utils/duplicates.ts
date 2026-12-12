// utils/duplicates.ts
// Repérer une carte déjà présente dans la collection pendant qu'on en ajoute une :
// on compare les questions (titre pour une fiche) sans tenir compte de la mise en forme,
// des majuscules, des accents, des espaces ni de la ponctuation finale.
import type { Card } from '../types/database';
import { cardTitle } from './fiche.ts';
import { stripRichText } from './richText.ts';

export function questionKey(card: Pick<Card, 'front' | 'back'>): string {
  return stripRichText(cardTitle(card))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s?!.:;,…]+$/, '')
    .trim();
}

/** Vrai si la carte en cours de saisie a la même question qu'une carte existante. */
export function isDuplicateQuestion(
  draft: Pick<Card, 'front' | 'back'>,
  existingKeys: ReadonlySet<string>,
): boolean {
  const key = questionKey(draft);
  return key.length > 0 && existingKeys.has(key);
}
