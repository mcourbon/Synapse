// lib/offlineCache.ts
// Caches de lecture pour la révision hors ligne (cf. lib/offline.ts). À part pour que
// statsTracker puisse s'en servir sans import circulaire.
import AsyncStorage from '@react-native-async-storage/async-storage';

const CARDS_KEY = 'offlineCards';
const STATS_KEY = 'offlineStats';

/** Erreur due au réseau (ou à une session à rafraîchir) : à réessayer plus tard. */
export function isNetworkError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code ?? '');
  if (code === 'PGRST301' || code === 'PGRST303') return true; // jeton expiré, pas encore rafraîchi
  const message = String(error.message ?? error);
  return /network|fetch|abort|timed? ?out|jwt/i.test(message);
}

export function saveCardsCache(userId: string, cards: unknown[]): void {
  AsyncStorage.setItem(`${CARDS_KEY}:${userId}`, JSON.stringify(cards)).catch(() => {});
}

export async function loadCardsCache<T>(userId: string): Promise<T[]> {
  try {
    const raw = await AsyncStorage.getItem(`${CARDS_KEY}:${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveStatsCache(userId: string, stats: unknown): void {
  AsyncStorage.setItem(`${STATS_KEY}:${userId}`, JSON.stringify(stats)).catch(() => {});
}

export async function loadStatsCache(userId: string): Promise<any | null> {
  try {
    const raw = await AsyncStorage.getItem(`${STATS_KEY}:${userId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}


// ---- Collections (écran Collections, écran d'une collection hors ligne) ----

const DECKS_KEY = 'offlineDecks';

export function saveDecksCache(userId: string, decks: unknown[]): void {
  AsyncStorage.setItem(`${DECKS_KEY}:${userId}`, JSON.stringify(decks)).catch(() => {});
}

export async function loadDecksCache<T>(userId: string): Promise<T[]> {
  try {
    const raw = await AsyncStorage.getItem(`${DECKS_KEY}:${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/** Cartes d'une collection lues en ligne : remplacent celles du cache (cartes ajoutées, modifiées, supprimées). */
export async function mergeDeckCardsIntoCache(userId: string, deckId: string, cards: { deck_id: string }[]): Promise<void> {
  const cached = await loadCardsCache<{ deck_id: string }>(userId);
  saveCardsCache(userId, [...cached.filter(card => card.deck_id !== deckId), ...cards]);
}
