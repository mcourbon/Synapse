// utils/direction.ts
// Révision dans les deux sens (option par collection, decks.both_directions).
// Comme dans Anki, chaque sens a son propre planning : savoir "perro -> chien" ne dit rien
// de "chien -> perro". La carte reste UNE ligne en base (une seule carte dans la
// collection) ; le sens inverse a ses colonnes à lui (rev_next_review, rev_stability...,
// migration 20261216120000_card_reverse_schedule.sql).
// En révision, `expandDirections` donne pour chaque carte éligible deux "éléments" : la
// carte telle quelle, et sa vue inverse (`reverseItem`, id suffixé ":rev", champs FSRS
// lus dans les colonnes rev_*). Tout le reste (cartes dues, nouvelles, objectif, FSRS)
// travaille sur ces éléments sans rien savoir des deux sens ; seule l'écriture repasse
// par `reviewStorage` pour viser la bonne ligne et les bonnes colonnes.
// Les fiches (verso vide) ne s'inversent jamais.
// Sans les colonnes rev_* (migration pas encore passée), on garde l'ancien comportement :
// sens tiré au hasard (`assignDirections`), planning commun.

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

// ---- Planning séparé par sens ----

export const REVERSE_ID_SUFFIX = ':rev';

/** Champs de planning dupliqués pour le sens inverse (colonne `rev_<champ>`). */
export const SCHEDULE_FIELDS = ['next_review', 'interval', 'repetitions', 'last_reviewed', 'lapses', 'stability', 'difficulty'] as const;
type ScheduleField = typeof SCHEDULE_FIELDS[number];

export type ReverseColumns = {
  rev_next_review?: string | null;
  rev_interval?: number | null;
  rev_repetitions?: number | null;
  rev_last_reviewed?: string | null;
  rev_lapses?: number | null;
  rev_stability?: number | null;
  rev_difficulty?: number | null;
};

/** Les lignes lues portent-elles les colonnes rev_* ? (migration passée) */
export function hasReverseColumns(rows: object[]): boolean {
  return rows.some(row => 'rev_next_review' in row);
}

/** Id de la carte en base, que l'élément soit le sens normal ou inverse. */
export function realCardId(id: string): string {
  return id.endsWith(REVERSE_ID_SUFFIX) ? id.slice(0, -REVERSE_ID_SUFFIX.length) : id;
}

/** Vue "sens inverse" d'une carte : même texte, planning lu dans les colonnes rev_*. */
export function reverseItem<T extends DirectionFields & { id: string } & ReverseColumns>(card: T): T & { reversed: true } {
  return {
    ...card,
    id: card.id + REVERSE_ID_SUFFIX,
    reversed: true,
    next_review: card.rev_next_review ?? null,
    interval: card.rev_interval ?? 0,
    repetitions: card.rev_repetitions ?? 0,
    last_reviewed: card.rev_last_reviewed ?? null,
    lapses: card.rev_lapses ?? 0,
    stability: card.rev_stability ?? null,
    difficulty: card.rev_difficulty ?? null,
  };
}

/** Éléments à réviser : chaque carte, plus son sens inverse si sa collection est en "deux sens". */
export function expandDirections<T extends DirectionFields & { id: string } & ReverseColumns>(
  cards: T[],
  enabled: (card: T) => boolean
): T[] {
  const items: T[] = [];
  for (const card of cards) {
    items.push(card);
    if (enabled(card) && canReverse(card)) items.push(reverseItem(card));
  }
  return items;
}

/** Ligne et colonnes à écrire pour une réponse sur un élément (sens normal ou inverse). */
export function reviewStorage(
  item: { id: string; reversed?: boolean },
  update: Partial<Record<ScheduleField, unknown>>
): { cardId: string; update: Record<string, unknown> } {
  if (!item.reversed || !item.id.endsWith(REVERSE_ID_SUFFIX)) return { cardId: item.id, update };
  const mapped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(update)) {
    mapped[(SCHEDULE_FIELDS as readonly string[]).includes(key) ? `rev_${key}` : key] = value;
  }
  return { cardId: realCardId(item.id), update: mapped };
}
