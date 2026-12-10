// utils/pendingReviews.ts
// Calculs purs sur la boîte d'envoi des réponses hors ligne (cf. lib/offline.ts).
import { toLocalDateKey } from './date.ts';

export interface PendingReview {
  key: string;
  userId: string;
  cardId: string;
  /** Champs FSRS de la carte après la réponse */
  update: Record<string, unknown>;
  /** Stats de la réponse (date d'origine dans `at`) */
  stats: { at?: string; wasNew?: boolean } & Record<string, any>;
}

/** Applique aux cartes les réponses pas encore envoyées (affichage hors ligne). */
export function applyPending<T extends { id: string }>(cards: T[], pending: PendingReview[]): T[] {
  if (pending.length === 0) return cards;
  const updates = new Map<string, Record<string, unknown>>();
  for (const item of pending) updates.set(item.cardId, { ...updates.get(item.cardId), ...item.update });
  return cards.map(card => (updates.has(card.id) ? { ...card, ...updates.get(card.id) } : card));
}

/** Réponses en attente datées d'aujourd'hui (et combien de nouvelles cartes), pour l'objectif du jour. */
export function pendingToday(pending: PendingReview[], today: string = toLocalDateKey()): { reviews: number; newCards: number } {
  let reviews = 0;
  let newCards = 0;
  for (const item of pending) {
    if (!item.stats.at || toLocalDateKey(new Date(item.stats.at)) !== today) continue;
    reviews++;
    if (item.stats.wasNew) newCards++;
  }
  return { reviews, newCards };
}
