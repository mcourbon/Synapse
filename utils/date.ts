// utils/date.ts

/**
 * Jour calendaire LOCAL au format YYYY-MM-DD.
 * Ne pas utiliser toISOString() pour ça : il renvoie la date UTC, donc en France
 * une révision faite entre minuit et 1h/2h du matin tomberait sur la veille
 * (streak cassée ou jour d'étude manquant).
 */
export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Nombre de jours calendaires entre deux clés YYYY-MM-DD (b - a).
 * Les deux clés sont parsées de la même façon (minuit UTC), donc le résultat
 * est un entier exact, sans effet de changement d'heure.
 */
export function daysBetweenKeys(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

/**
 * Série de jours d'étude après une révision faite le jour `today` (clé YYYY-MM-DD).
 * Même jour (ou dernière date "dans le futur" : anciennes dates en UTC, voyage vers un
 * fuseau en retard) : inchangée. Lendemain : +1. Au-delà : la série repart à 1.
 */
export function nextDayStreak(
  lastStudyDate: string | null | undefined,
  currentStreak: number | null | undefined,
  today: string
): number {
  if (!lastStudyDate) return 1;
  const diffDays = daysBetweenKeys(String(lastStudyDate).slice(0, 10), today);
  if (diffDays <= 0) return currentStreak || 1;
  if (diffDays === 1) return (currentStreak || 0) + 1;
  return 1;
}
