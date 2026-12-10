// utils/cardFilter.ts
// Recherche, tri et filtre par catégorie (tags) des listes de cartes : écran d'une
// collection et recherche dans toutes les collections. Logique pure (testée).

export type CardSort = 'recent' | 'oldest' | 'alpha' | 'due' | 'hard';

export const CARD_SORT_LABELS: Record<CardSort, string> = {
  recent: 'Plus récentes',
  oldest: 'Plus anciennes',
  alpha: 'A à Z',
  due: 'À réviser d\'abord',
  hard: 'Plus difficiles',
};

type FilterableCard = {
  front: string;
  back?: string | null;
  categories?: string[] | null;
  created_at?: string;
  next_review?: string | null;
  lapses?: number | null;
  difficulty?: number | null;
};

/** Minuscules sans accents, pour chercher "eleve" dans "Élève". */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Toutes les catégories des cartes, sans doublon, triées. */
export function cardCategories(cards: FilterableCard[]): string[] {
  const set = new Set<string>();
  for (const card of cards) for (const cat of card.categories || []) if (cat.trim()) set.add(cat.trim());
  return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
}

/** La carte contient-elle tous les mots cherchés (recto, verso ou catégorie) ? */
export function cardMatches(card: FilterableCard, query: string): boolean {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeText([card.front, card.back || '', ...(card.categories || [])].join(' '));
  return words.every(word => haystack.includes(word));
}

const time = (value?: string | null) => (value ? new Date(value).getTime() : 0);

const COMPARE: Record<CardSort, (a: FilterableCard, b: FilterableCard) => number> = {
  recent: (a, b) => time(b.created_at) - time(a.created_at),
  oldest: (a, b) => time(a.created_at) - time(b.created_at),
  alpha: (a, b) => a.front.localeCompare(b.front, 'fr', { sensitivity: 'base' }),
  // Jamais révisées (pas de date) en premier, puis la date la plus proche
  due: (a, b) => (a.next_review ? time(a.next_review) : -Infinity) - (b.next_review ? time(b.next_review) : -Infinity) || 0,
  hard: (a, b) => (b.lapses || 0) - (a.lapses || 0) || (b.difficulty || 0) - (a.difficulty || 0),
};

export function filterAndSortCards<T extends FilterableCard>(
  cards: T[],
  { query = '', sort = 'recent', category = null }: { query?: string; sort?: CardSort; category?: string | null }
): T[] {
  const compare = COMPARE[sort];
  return cards
    .filter(card => (!category || (card.categories || []).includes(category)) && cardMatches(card, query))
    .sort((a, b) => {
      const diff = compare(a, b);
      return Number.isNaN(diff) ? 0 : diff;
    });
}
