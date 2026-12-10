// utils/engagement.ts
// Logique pure de la "boucle quotidienne" : objectif du jour, série de jours avec gels
// (comme Duolingo), paliers de maîtrise des cartes et progression d'une collection.
// Aucun accès réseau ici : StatsTracker lit/écrit, ce module calcule (et est testé).
import { daysBetweenKeys, toLocalDateKey } from './date.ts';
import { getCardMastery, type CardMastery } from './fsrs.ts';

export const DEFAULT_DAILY_GOAL = 20;
export const DAILY_GOAL_OPTIONS = [10, 20, 30, 50];
/**
 * Objectif "finir mes cartes" : toutes les cartes dues du jour, quel qu'en soit le
 * nombre. Stocké tel quel dans user_stats.daily_goal (0 n'est pas un objectif chiffré).
 */
export const GOAL_ALL_DUE = 0;
/** Bornes d'un objectif personnalisé (nombre de cartes). */
export const MIN_CUSTOM_GOAL = 1;
export const MAX_CUSTOM_GOAL = 500;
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

/**
 * Jours où l'objectif a été atteint : ceux où le nombre de réponses atteint l'objectif
 * chiffré, plus ceux enregistrés au moment où toutes les cartes dues ont été finies
 * (`finishedDays`, seule trace possible pour l'objectif "finir mes cartes").
 */
export function goalDaysReached(
  counts: DailyCounts | null | undefined,
  goal: number,
  finishedDays: string[] | null | undefined = []
): number {
  const days = new Set(finishedDays || []);
  if (goal !== GOAL_ALL_DUE) {
    for (const [day, count] of Object.entries(counts || {})) if (count >= goal) days.add(day);
  }
  return days.size;
}

/** Nombre de cartes visé aujourd'hui (pour l'anneau et les "x/y"). */
export function goalTarget(goal: number, todayCount: number, dueRemaining: number): number {
  return goal === GOAL_ALL_DUE ? todayCount + Math.max(0, dueRemaining) : goal;
}

/**
 * Objectif du jour atteint ? Objectif "finir mes cartes" : plus aucune carte due
 * (y compris quand il n'y avait rien à réviser). Sinon : assez de réponses aujourd'hui,
 * même si l'utilisateur n'avait pas assez de cartes pour y arriver.
 */
export function isGoalReached(goal: number, todayCount: number, dueRemaining: number): boolean {
  return goal === GOAL_ALL_DUE ? dueRemaining <= 0 : todayCount >= goal;
}

/** Objectif valide à enregistrer, ou null (saisie personnalisée hors bornes). */
export function parseCustomGoal(text: string): number | null {
  const value = Number(String(text).trim());
  if (!Number.isInteger(value) || value < MIN_CUSTOM_GOAL || value > MAX_CUSTOM_GOAL) return null;
  return value;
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

// ---- Nouvelles cartes par jour ----

/**
 * Nouvelles cartes (jamais révisées) comptées par jour dans l'objectif "finir mes cartes".
 * Ce n'est pas une limite de révision : toutes les cartes restent révisables, celles
 * au-delà comptent en bonus. Sinon importer 200 notes rendait l'objectif impossible.
 */
export const DEFAULT_NEW_CARDS_PER_DAY = 20;
/** 0 = pas de limite. */
export const NO_NEW_CARDS_LIMIT = 0;
export const NEW_CARDS_PER_DAY_OPTIONS = [5, 10, 20, 50, NO_NEW_CARDS_LIMIT];

type DueFields = {
  id?: string;
  next_review?: string | null;
  last_reviewed?: string | null;
  stability?: number | null;
  created_at?: string;
};

/** Carte jamais révisée. */
export function isNewCard(card: DueFields): boolean {
  return !card.last_reviewed && card.stability == null;
}

/**
 * Cartes qui comptent pour l'objectif "finir mes cartes" : toutes les cartes déjà vues
 * qui sont dues, plus les nouvelles dans la limite du jour (les plus anciennes d'abord),
 * moins celles déjà faites aujourd'hui.
 */
export function selectDueCards<T extends DueFields>(
  cards: T[],
  isDue: (nextReview: string | null | undefined) => boolean,
  newPerDay: number,
  newToday: number,
  bonusIds: ReadonlySet<string> = new Set()
): T[] {
  const reviews: T[] = [];
  const fresh: T[] = [];
  for (const card of cards) {
    // Nouvelle carte déjà révisée en bonus aujourd'hui : jamais dans l'objectif
    if (card.id && bonusIds.has(card.id)) continue;
    if (isNewCard(card)) fresh.push(card);
    else if (isDue(card.next_review)) reviews.push(card);
  }
  if (newPerDay === NO_NEW_CARDS_LIMIT) return [...reviews, ...fresh];
  fresh.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  return [...reviews, ...fresh.slice(0, Math.max(0, newPerDay - newToday))];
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

// ---- Révisions des prochains jours (profil) ----

export interface DayForecast {
  /** Jour local YYYY-MM-DD. */
  key: string;
  count: number;
}

/**
 * Cartes déjà vues qui reviennent chacun des `days` prochains jours, aujourd'hui compris
 * (aujourd'hui inclut les retards). Les nouvelles cartes n'y sont pas : elles arrivent
 * selon la limite du jour, pas à une date prévue.
 */
export function weekForecast(cards: DueFields[], now: Date = new Date(), days: number = 7): DayForecast[] {
  const today = toLocalDateKey(now);
  const result: DayForecast[] = [];
  const index = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const key = shiftDayKey(today, i);
    index.set(key, i);
    result.push({ key, count: 0 });
  }
  for (const card of cards) {
    if (isNewCard(card) || !card.next_review) continue;
    const key = toLocalDateKey(new Date(card.next_review));
    const slot = key <= today ? 0 : index.get(key);
    if (slot !== undefined) result[slot].count++;
  }
  return result;
}

// ---- Historique : réponses par semaine ----

export interface WeekActivity {
  /** Lundi de la semaine (clé YYYY-MM-DD locale) */
  key: string;
  count: number;
}

/**
 * Réponses par semaine (lundi -> dimanche) sur les `weeks` dernières semaines, la plus
 * ancienne d'abord ; la dernière est la semaine en cours. Source : daily_counts (120 jours).
 */
export function weeklyActivity(
  counts: Record<string, number> | null | undefined,
  now: Date = new Date(),
  weeks: number = 12
): WeekActivity[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const result: WeekActivity[] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7 * w);
    let count = 0;
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d);
      count += counts?.[toLocalDateKey(day)] || 0;
    }
    result.push({ key: toLocalDateKey(start), count });
  }
  return result;
}
