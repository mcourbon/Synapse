// lib/offline.ts
// Révision hors ligne (métro, avion) :
// - les cartes et les stats lues en ligne sont gardées en cache sur l'appareil, pour
//   pouvoir ouvrir l'app et réviser sans réseau ;
// - chaque réponse passe par une boîte d'envoi persistée (AsyncStorage), envoyée dans
//   l'ordre dès que le réseau revient. Rien n'est perdu si l'app est tuée entre-temps.
// La boîte d'envoi est toujours utilisée, même en ligne : ça garde l'ordre des réponses
// (série, compteurs du jour) quand des réponses hors ligne attendent encore.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { isGuestMode } from './guestMode';
import { logError } from './logger';
import { StatsTracker, ReviewOutcome, ReviewStats } from './statsTracker';
import { isNetworkError } from './offlineCache';

export { isNetworkError, saveCardsCache, loadCardsCache, saveDecksCache, loadDecksCache, mergeDeckCardsIntoCache } from './offlineCache';
export { applyPending, pendingToday } from '../utils/pendingReviews';

const OUTBOX_KEY = 'offlineOutbox';

// ---- Boîte d'envoi des réponses ----

export type { PendingReview } from '../utils/pendingReviews';
import type { PendingReview } from '../utils/pendingReviews';

let outbox: PendingReview[] | null = null;
const listeners = new Set<(count: number) => void>();

async function readOutbox(): Promise<PendingReview[]> {
  if (outbox) return outbox;
  try {
    const raw = await AsyncStorage.getItem(OUTBOX_KEY);
    outbox = raw ? JSON.parse(raw) : [];
  } catch {
    outbox = [];
  }
  return outbox!;
}

async function writeOutbox(items: PendingReview[]): Promise<void> {
  outbox = items;
  listeners.forEach(listener => listener(items.length));
  try {
    await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch (error) {
    logError('offline.writeOutbox', error);
  }
}

/** Réponses pas encore envoyées, pour un utilisateur. */
export async function pendingReviews(userId: string): Promise<PendingReview[]> {
  return (await readOutbox()).filter(item => item.userId === userId);
}

/** Nombre de réponses en attente ; rappelé à chaque changement. Renvoie de quoi se désabonner. */
export function subscribePendingCount(listener: (count: number) => void): () => void {
  listeners.add(listener);
  readOutbox().then(items => listener(items.length));
  return () => { listeners.delete(listener); };
}

export async function enqueueReview(item: Omit<PendingReview, 'key'>): Promise<void> {
  const items = await readOutbox();
  const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await writeOutbox([...items, { ...item, key }]);
}

let flushing: Promise<void> = Promise.resolve();
// Un envoi déjà en attente suffit : hors ligne, chaque réponse en demande un, inutile
// d'empiler des dizaines d'essais qui échoueront tous.
let flushQueued = false;

/**
 * Envoie les réponses en attente, dans l'ordre, et s'arrête à la première coupure
 * réseau (la suite repartira au prochain appel). `onOutcome` reçoit les badges et
 * gels gagnés, pour les annoncer.
 */
export function flushOutbox(userId: string, onOutcome?: (outcome: ReviewOutcome) => void): Promise<void> {
  if (flushQueued) return flushing;
  flushQueued = true;
  flushing = flushing
    .then(() => {
      flushQueued = false;
      return flushNow(userId, onOutcome);
    })
    .catch(error => logError('offline.flushOutbox', error));
  return flushing;
}

async function flushNow(userId: string, onOutcome?: (outcome: ReviewOutcome) => void): Promise<void> {
  if ((await pendingReviews(userId)).length === 0) return;

  // Session à rafraîchir (jeton expiré pendant la coupure) : getSession s'en charge ;
  // si ça échoue on est encore hors ligne, on réessaiera plus tard.
  if (!isGuestMode()) {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session) return;
  }

  for (const item of await pendingReviews(userId)) {
    const { error } = await supabase.from('cards').update(item.update).eq('id', item.cardId);
    if (error) {
      if (isNetworkError(error)) return;
      // Erreur définitive (carte supprimée entre-temps, droits) : on n'insiste pas
      logError('offline.flush/card', error);
    } else {
      const outcome = await StatsTracker.trackReview(item.stats as ReviewStats);
      if (outcome.retry) return; // la carte est déjà à jour, renvoyer sa mise à jour ne change rien
      onOutcome?.(outcome);
    }
    await writeOutbox((await readOutbox()).filter(other => other.key !== item.key));
  }
}
