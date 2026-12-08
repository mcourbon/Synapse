// utils/engagement.ts
// Logique pure de la "boucle quotidienne" : objectif du jour, série de jours avec gels
// (comme Duolingo), paliers de maîtrise des cartes et progression d'une collection.
// Aucun accès réseau ici : StatsTracker lit/écrit, ce module calcule (et est testé).
import { daysBetweenKeys, toLocalDateKey } from './date.ts';
import { getCardMastery, type CardMastery } from './fsrs.ts';

export const DEFAULT_DAILY_GOAL = 20;
export const DAILY_GOAL_OPTIONS = [10, 20, 30, 50];
/** Gels de série gardés en réserve au maximum. */
export const MAX_STREAK_FREEZES = 2;
/** Un gel gagné tous les N jours de série. */
export const FREEZE_EVERY_DAYS = 7;
/** Historique des révisions par jour conservé (pour les badges "objectif N jours"). */
const DAILY_COUNTS_KEEP_DAYS = 120;

/** Nombre de réponses par jour local (clé YYYY-MM-DD). */
export type DailyCounts = Record<string, number>;

export function addDailyCount(counts: DailyCounts | null | undefined, today: string, n: number = 1): DailyCounts {
  const next: DailyCounts = {};
  for (const [day, value] of Object.entries(counts || {})) {
    if (daysBetweenKeys(day, today) < DAILY_COUNTS_KEEP_DAYS) next[day] = value;
  }
  next[today] = (next[today] || 0) + n;
  return next;
}

/** Jours où l'objectif a été atteint. */
export function goalDaysReached(counts: DailyCounts | null | undefined, goal: number): number {
  return Object.values(counts || {}).filter(count => count >= goal).length;
}

/** Clé du jour local décalé de `offset` jours par rapport à `key`. */
export function shiftDayKey(key: string, offset: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return toLocalDateKey(new Date(y, m - 1, d + offset));
}

export interface StreakUpdate {
  streak: number;
  freezes: number;
  /** Jours manqués couverts par un gel lors de cette révision. */
  frozenDays: string[];
  earnedFreeze: boolean;
}

/**
 * Série de jours après une révision faite `today`. Les jours manqués sont couverts par
 * les gels en réserve s'il y en a assez (un gel par jour manqué) : la série continue,
 * sinon elle repart à 1 et les gels sont gardés. Un gel est gagné à chaque multiple de
 * FREEZE_EVERY_DAYS jours atteint, dans la limite de MAX_STREAK_FREEZES.
 */
export function updateStreakOnStudy(
  lastStudyDate: string | null | undefined,
  currentStreak: number | null | undefined,
  freezes: number | null | undefined,
  today: string
): StreakUpdate {
  let available = Math.max(0, freezes || 0);
  const current = currentStreak || 0;

  if (!lastStudyDate) {
    return { streak: 1, freezes: available, frozenDays: [], earnedFreeze: false };
  }
  const last = String(lastStudyDate).slice(0, 10);
  const diff = daysBetweenKeys(last, today);
  // Même jour (ou date "dans le futur", anciennes dates UTC) : rien ne bouge.
  if (diff <= 0) {
    return { streak: current || 1, freezes: available, frozenDays: [], earnedFreeze: false };
  }

  const missed = diff - 1;
  let streak: number;
  const frozenDays: string[] = [];
  if (missed === 0) {
    streak = current + 1;
  } else if (missed <= available) {
    streak = current + 1;
    available -= missed;
    for (let i = 1; i <= missed; i++) frozenDays.push(shiftDayKey(last, i));
  } else {
    streak = 1;
  }

  const earnedFreeze = streak > current && streak % FREEZE_EVERY_DAYS === 0 && available < MAX_STREAK_FREEZES;
  if (earnedFreeze) available += 1;
  return { streak, freezes: available, frozenDays, earnedFreeze };
}

/**
 * Série affichée aujourd'hui, avant toute révision du jour : la série enregistrée
 * reste valable si la dernière révision date d'hier (ou d'aujourd'hui), ou si les
 * jours manqués peuvent encore être couverts par les gels. Sinon elle est perdue (0).
 */
export function effectiveStreak(
  lastStudyDate: string | null | undefined,
  currentStreak: number | null | undefined,
  freezes: number | null | undefined,
  today: string
): number {
  if (!lastStudyDate || !currentStreak) return 0;
  const diff = daysBetweenKeys(String(lastStudyDate).slice(0, 10), today);
  if (diff <= 1) return currentStreak;
  return diff - 1 <= (freezes || 0) ? currentStreak : 0;
}

// ---- Paliers de maîtrise d'une carte ----

const MASTERY_RANK: Record<CardMastery, number> = {
  difficile: 0,
  nouveau: 0,
  apprentissage: 1,
  consolidation: 2,
  révision: 3,
  maîtrisé: 4,
};

/**
 * Nouveau palier atteint par une carte après une réponse, ou null. Seuls les paliers
 * qui récompensent un vrai progrès comptent (consolidation et au-delà) : passer de
 * "nouveau" à "apprentissage" arrive à chaque nouvelle carte, ce serait du bruit.
 */
export function masteryLevelUp(before: CardMastery, after: CardMastery): CardMastery | null {
  if (after === 'difficile') return null;
  return MASTERY_RANK[after] > MASTERY_RANK[before] && MASTERY_RANK[after] >= 2 ? after : null;
}

// ---- Progression d'une collection ----

export interface MasteryBreakdown {
  total: number;
  mastered: number;
  /** Consolidation et révision : bien partis, pas encore maîtrisés. */
  solid: number;
  /** Apprentissage et difficiles. */
  learning: number;
  fresh: number;
  /** Part maîtrisée, en % arrondi. */
  masteredPercent: number;
}

type MasteryFields = { stability?: number | null; difficulty?: number | null; lapses?: number | null };

export function masteryBreakdown(cards: MasteryFields[]): MasteryBreakdown {
  const result: MasteryBreakdown = { total: cards.length, mastered: 0, solid: 0, learning: 0, fresh: 0, masteredPercent: 0 };
  for (const card of cards) {
    const mastery = getCardMastery(card.stability, card.difficulty, card.lapses || 0);
    if (mastery === 'maîtrisé') result.mastered++;
    else if (mastery === 'consolidation' || mastery === 'révision') result.solid++;
    else if (mastery === 'nouveau') result.fresh++;
    else result.learning++;
  }
  result.masteredPercent = result.total ? Math.round((result.mastered / result.total) * 100) : 0;
  return result;
}

// ---- Prévisions (accueil quand tout est révisé) ----

export interface ReviewForecast {
  /** Cartes qui reviennent demain. */
  tomorrow: number;
  /** Prochaine date de révision (la plus proche), si aucune n'est due. */
  next: Date | null;
}

export function reviewForecast(nextReviews: (string | null | undefined)[], now: Date = new Date()): ReviewForecast {
  const today = toLocalDateKey(now);
  const tomorrow = shiftDayKey(today, 1);
  let count = 0;
  let next: Date | null = null;
  for (const value of nextReviews) {
    if (!value) continue;
    const date = new Date(value);
    const key = toLocalDateKey(date);
    if (key <= today) continue; // déjà dû
    if (key === tomorrow) count++;
    if (!next || date < next) next = date;
  }
  return { tomorrow: count, next };
}
