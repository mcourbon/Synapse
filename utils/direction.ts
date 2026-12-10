// utils/direction.ts
// Révision dans les deux sens (option par collection, decks.both_directions) :
// une carte sur deux environ est posée à l'envers (verso en question, recto à trouver).
// Le planning FSRS reste celui de la carte, quel que soit le sens montré.
// Les fiches (verso vide) ne s'inversent jamais.

type DirectionFields = { front: string; back: string | null; reversed?: boolean };

/** Une carte peut-elle être posée à l'envers ? (pas une fiche, verso non vide) */
export function canReverse(card: DirectionFields): boolean {
  return !!card.back && card.back.trim().length > 0;
}

/**
 * Tire le sens de chaque carte. `enabled(card)` dit si sa collection est en "deux sens".
 * `keepFirst` laisse la 1re carte à l'endroit (déjà affichée sur l'accueil).
 */
export function assignDirections<T extends DirectionFields>(
  cards: T[],
  enabled: (card: T) => boolean,
  random: () => number = Math.random,
  keepFirst = false
): (T & { reversed?: boolean })[] {
  return cards.map((card, index) => {
    const reversed = !(keepFirst && index === 0) && enabled(card) && canReverse(card) && random() < 0.5;
    return reversed === !!card.reversed ? card : { ...card, reversed };
  });
}

/** Texte posé en question. */
export function questionText(card: DirectionFields): string {
  return card.reversed ? card.back || '' : card.front;
}

/** Texte de la réponse. */
export function answerText(card: DirectionFields): string {
  return card.reversed ? card.front : card.back || '';
}
