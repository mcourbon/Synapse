// lib/statsTracker.ts
import { supabase } from './supabase';
import { logError } from './logger';
import { isNetworkError, saveStatsCache, loadStatsCache } from './offlineCache';
import { toLocalDateKey, daysBetweenKeys } from '../utils/date';
import {
  addDailyCount, goalDaysReached, updateStreakOnStudy, effectiveStreak, DEFAULT_DAILY_GOAL, GOAL_ALL_DUE,
  DEFAULT_NEW_CARDS_PER_DAY,
} from '../utils/engagement';
import {
  Achievement, AchievementContext, UnlockedAchievements, emptyAchievementContext, newlyUnlocked,
} from '../utils/achievements';

export interface ReviewStats {
  userId: string;
  response: 'hard' | 'medium' | 'easy';
  cardId: string;
  deckId: string;
  studyTime?: number; // temps en secondes
  /** "Je savais" sur une carte oubliée au moins 3 fois (badge secret "Têtu"). */
  knewStubbornCard?: boolean;
  /** La carte vient de passer "maîtrisée" (le compteur en base n'est recalculé qu'au rafraîchissement des stats). */
  becameMastered?: boolean;
  /** Cette réponse a fini toutes les cartes dues du jour (objectif "finir mes cartes"). */
  finishedAllDue?: boolean;
  /** La carte n'avait jamais été révisée (compte dans la limite de nouvelles cartes du jour). */
  wasNew?: boolean;
  /** Moment de la réponse (ISO). Une réponse faite hors ligne est envoyée plus tard mais compte pour son jour. */
  at?: string;
}

/** Ce que la révision a déclenché, pour l'annoncer à l'écran. */
export interface ReviewOutcome {
  unlocked: Achievement[];
  /** Jours manqués couverts par un gel de série à cette révision. */
  frozenDays: string[];
  earnedFreeze: boolean;
  streak: number;
  /** Rien n'a été enregistré à cause du réseau : la réponse reste dans la boîte d'envoi (lib/offline.ts). */
  retry?: boolean;
}

const EMPTY_OUTCOME: ReviewOutcome = { unlocked: [], frozenDays: [], earnedFreeze: false, streak: 0 };

/** Objectif du jour, série et badges, tels qu'affichés sur l'accueil et le profil. */
export interface Engagement {
  /** Nombre de cartes visé, ou GOAL_ALL_DUE (0) pour "finir mes cartes". */
  dailyGoal: number;
  todayCount: number;
  /** Série de jours encore valable aujourd'hui (0 si perdue). */
  streak: number;
  studiedToday: boolean;
  freezes: number;
  achievements: UnlockedAchievements;
  /**
   * Cartes encore dues aujourd'hui, toutes collections confondues. Connu seulement de
   * l'accueil (qui lit les cartes) : 0 ailleurs, ne pas s'en servir hors de l'accueil.
   */
  dueRemaining: number;
  /** Nouvelles cartes par jour au maximum (0 = pas de limite). */
  newCardsPerDay: number;
  /** Nouvelles cartes déjà introduites aujourd'hui. */
  newToday: number;
  /** Réponses par jour local (120 derniers jours), pour l'historique du profil. */
  dailyCounts: Record<string, number>;
  /** Série et dernier jour d'étude tels qu'en base (le widget recalcule la série selon le jour). */
  storedStreak: number;
  lastStudyDate: string | null;
}

/** Objectif enregistré en base (0 = "finir mes cartes", pas "aucun objectif"). */
function storedGoal(value: unknown): number {
  return typeof value === 'number' && value >= 0 ? value : DEFAULT_DAILY_GOAL;
}

/** Limite de nouvelles cartes en base (0 = pas de limite ; colonne absente = défaut). */
function storedNewLimit(value: unknown): number {
  return typeof value === 'number' && value >= 0 ? value : DEFAULT_NEW_CARDS_PER_DAY;
}

export const EMPTY_ENGAGEMENT: Engagement = {
  dailyGoal: DEFAULT_DAILY_GOAL,
  todayCount: 0,
  streak: 0,
  studiedToday: false,
  freezes: 0,
  achievements: {},
  dueRemaining: 0,
  newCardsPerDay: DEFAULT_NEW_CARDS_PER_DAY,
  newToday: 0,
  dailyCounts: {},
  storedStreak: 0,
  lastStudyDate: null,
};

export class StatsTracker {
  /**
   * Met à jour les stats après chaque révision.
   *
   * Deux écritures : les compteurs historiques d'abord, puis les colonnes "engagement"
   * (objectif du jour, gels de série, badges — migration 20261208120000_engagement).
   * Séparées exprès : si le schéma n'est pas encore migré, seule la seconde échoue et
   * les stats de base continuent d'être enregistrées.
   */
  static async trackReview(params: ReviewStats): Promise<ReviewOutcome> {
    const { userId, response, studyTime = 0, knewStubbornCard = false, becameMastered = false, finishedAllDue = false, wasNew = false, at } = params;

    try {
      // Vérifier si l'utilisateur a des stats
      const { data: existingStats, error: fetchError } = await supabase
        .from('user_stats')
        .select('*')
        .eq('user_id', userId)
        .single();

      if (fetchError && fetchError.code !== 'PGRST116') {
        logError('StatsTracker.trackReview/fetch', fetchError);
        return { ...EMPTY_OUTCOME, retry: isNetworkError(fetchError) };
      }

      const now = at ? new Date(at) : new Date();
      const today = toLocalDateKey(now); // Jour local YYYY-MM-DD (pas UTC, cf. utils/date.ts)
      const base: any = existingStats || {};
      const lastStudyDate: string | null = base.last_study_date ? String(base.last_study_date).slice(0, 10) : null;
      // Réponse hors ligne envoyée après une révision plus récente (autre appareil) :
      // la série ne recule pas, seul le compteur de son jour bouge
      const streakDay = lastStudyDate && today < lastStudyDate ? lastStudyDate : today;

      // Série de jours : lendemain +1, jours manqués couverts par les gels s'il y en a assez
      const streakUpdate = updateStreakOnStudy(lastStudyDate, base.current_streak, base.streak_freezes, streakDay);
      const newLongestStreak = Math.max(base.longest_streak || 0, streakUpdate.streak);

      // Streak de réussites d'affilée : "je savais" (medium, ou easy de l'ancien
      // système à 3 boutons) l'incrémente, "à revoir" (hard) la remet à zéro
      const newAnswerStreak = response === 'hard' ? 0 : (base.current_answer_streak || 0) + 1;
      const newBestAnswerStreak = Math.max(base.best_answer_streak || 0, newAnswerStreak);

      // Jours d'étude (heatmap)
      const studyDays: string[] = [...(base.study_days || [])];
      if (!studyDays.includes(today)) {
        studyDays.push(today);
      }

      const totalReviews = (base.total_reviews || 0) + 1;
      const coreStats = {
        total_reviews: totalReviews,
        correct_reviews: (base.correct_reviews || 0) + (response !== 'hard' ? 1 : 0),
        hard_reviews: (base.hard_reviews || 0) + (response === 'hard' ? 1 : 0),
        medium_reviews: (base.medium_reviews || 0) + (response === 'medium' ? 1 : 0),
        easy_reviews: (base.easy_reviews || 0) + (response === 'easy' ? 1 : 0),
        total_study_time: (base.total_study_time || 0) + studyTime,
        current_streak: streakUpdate.streak,
        longest_streak: newLongestStreak,
        current_answer_streak: newAnswerStreak,
        best_answer_streak: newBestAnswerStreak,
        last_study_date: streakDay,
        study_days: studyDays,
        updated_at: now.toISOString(),
      };

      const { error: coreError } = existingStats
        ? await supabase.from('user_stats').update(coreStats).eq('user_id', userId)
        : await supabase.from('user_stats').insert({ user_id: userId, ...coreStats });
      if (coreError) {
        logError('StatsTracker.trackReview/core', coreError);
        return { ...EMPTY_OUTCOME, retry: isNetworkError(coreError) };
      }

      // ---- Engagement : objectif du jour, gels, badges ----
      const dailyCounts = addDailyCount(base.daily_counts, today);
      const goal = storedGoal(base.daily_goal);
      // Objectif "finir mes cartes" : le jour où tout est fini est gardé à part, le
      // nombre de réponses ne suffit pas à le retrouver (migration 20261210120000_goal_days).
      const goalDays: string[] = Array.isArray(base.goal_days) ? base.goal_days : [];
      const newGoalDay = finishedAllDue && goal === GOAL_ALL_DUE && !goalDays.includes(today);
      const nextGoalDays = newGoalDay ? [...goalDays, today].slice(-120) : goalDays;
      const context: AchievementContext = {
        ...emptyAchievementContext(now),
        isReview: true,
        totalReviews,
        streak: streakUpdate.streak,
        answerStreak: newAnswerStreak,
        masteredCards: (base.cards_mastered || 0) + (becameMastered ? 1 : 0),
        goalDaysReached: goalDaysReached(dailyCounts, goal, nextGoalDays),
        reviewsToday: dailyCounts[today],
        daysSinceLastStudy: lastStudyDate ? daysBetweenKeys(lastStudyDate, today) : null,
        freezeUsed: streakUpdate.frozenDays.length > 0,
        knewStubbornCard,
      };
      const unlocked = newlyUnlocked(context, base.achievements);
      const achievements: UnlockedAchievements = { ...(base.achievements || {}) };
      for (const achievement of unlocked) achievements[achievement.id] = now.toISOString();

      const { error: engagementError } = await supabase
        .from('user_stats')
        .update({
          daily_counts: dailyCounts,
          streak_freezes: streakUpdate.freezes,
          frozen_days: [...(base.frozen_days || []), ...streakUpdate.frozenDays].slice(-60),
          achievements,
        })
        .eq('user_id', userId);
      if (engagementError) {
        // Schéma pas encore migré : rien d'annoncé qui ne serait pas enregistré
        logError('StatsTracker.trackReview/engagement', engagementError);
        return { ...EMPTY_OUTCOME, streak: streakUpdate.streak };
      }
      // Colonnes plus récentes (migrations goal_days et new_cards), à part : si elles
      // n'existent pas encore, le reste est déjà enregistré.
      const extra: Record<string, unknown> = {};
      if (newGoalDay) extra.goal_days = nextGoalDays;
      if (wasNew) extra.daily_new_counts = addDailyCount(base.daily_new_counts, today);
      if (Object.keys(extra).length > 0) {
        const { error: extraError } = await supabase.from('user_stats').update(extra).eq('user_id', userId);
        if (extraError) logError('StatsTracker.trackReview/extra', extraError);
      }

      return {
        unlocked,
        frozenDays: streakUpdate.frozenDays,
        earnedFreeze: streakUpdate.earnedFreeze,
        streak: streakUpdate.streak,
      };
    } catch (error) {
      logError('StatsTracker.trackReview', error);
      return { ...EMPTY_OUTCOME, retry: isNetworkError(error) };
    }
  }

  /** Objectif du jour, série et badges, pour l'accueil et le profil. */
  static async getEngagement(userId: string): Promise<Engagement> {
    const stats = await StatsTracker.getUserStats(userId);
    if (!stats) return EMPTY_ENGAGEMENT;
    const today = toLocalDateKey();
    const lastStudyDate = stats.last_study_date ? String(stats.last_study_date).slice(0, 10) : null;
    return {
      dailyGoal: storedGoal(stats.daily_goal),
      todayCount: stats.daily_counts?.[today] || 0,
      streak: effectiveStreak(lastStudyDate, stats.current_streak, stats.streak_freezes, today),
      studiedToday: lastStudyDate === today,
      freezes: stats.streak_freezes || 0,
      achievements: stats.achievements || {},
      dueRemaining: 0,
      newCardsPerDay: storedNewLimit(stats.new_cards_per_day),
      newToday: stats.daily_new_counts?.[today] || 0,
      dailyCounts: stats.daily_counts || {},
      storedStreak: stats.current_streak || 0,
      lastStudyDate,
    };
  }

  static async setNewCardsPerDay(userId: string, limit: number): Promise<boolean> {
    const { error } = await supabase.from('user_stats').update({ new_cards_per_day: limit }).eq('user_id', userId);
    if (error) {
      logError('StatsTracker.setNewCardsPerDay', error);
      return false;
    }
    return true;
  }

  static async setDailyGoal(userId: string, goal: number): Promise<boolean> {
    const { error } = await supabase.from('user_stats').update({ daily_goal: goal }).eq('user_id', userId);
    if (error) {
      logError('StatsTracker.setDailyGoal', error);
      return false;
    }
    return true;
  }

  /**
   * Vérifie les badges qui ne dépendent pas d'une réponse précise (fin de session,
   * collections, cartes maîtrisées) et enregistre ceux qui viennent d'être obtenus.
   */
  static async checkAchievements(userId: string, partial: Partial<AchievementContext>): Promise<Achievement[]> {
    try {
      const stats = await StatsTracker.getUserStats(userId);
      if (!stats) return [];
      const now = new Date();
      const unlocked = newlyUnlocked({ ...emptyAchievementContext(now), ...partial }, stats.achievements);
      if (unlocked.length === 0) return [];
      const achievements: UnlockedAchievements = { ...(stats.achievements || {}) };
      for (const achievement of unlocked) achievements[achievement.id] = now.toISOString();
      const { error } = await supabase.from('user_stats').update({ achievements }).eq('user_id', userId);
      if (error) {
        logError('StatsTracker.checkAchievements', error);
        return [];
      }
      return unlocked;
    } catch (error) {
      logError('StatsTracker.checkAchievements', error);
      return [];
    }
  }

  /**
   * Met à jour le compteur de cartes maîtrisées/difficiles
   */
  static async updateCardDifficultyStats(userId: string): Promise<void> {
    try {
      // ✅ 1. Récupérer d'abord les IDs des decks de l'utilisateur
      const { data: decks } = await supabase
        .from('decks')
        .select('id')
        .eq('user_id', userId);

      if (!decks || decks.length === 0) {
        // Pas de decks, mettre les stats à 0
        await supabase
          .from('user_stats')
          .update({
            cards_mastered: 0,
            cards_difficult: 0,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', userId);
        return;
      }

      const deckIds = decks.map(d => d.id);

      // ✅ 2. Compter les cartes maîtrisées avec .in()
      // Seuils alignés sur utils/fsrs.ts getCardMastery() : "maîtrisé" = stabilité >= 21j et difficulté <= 6.
      const { count: masteredCount } = await supabase
        .from('cards')
        .select('id', { count: 'exact', head: true })
        .in('deck_id', deckIds)
        .gte('stability', 21)
        .lte('difficulty', 6);

      // ✅ 3. Compter les cartes difficiles avec .in()
      const { count: difficultCount } = await supabase
        .from('cards')
        .select('id', { count: 'exact', head: true })
        .in('deck_id', deckIds)
        .gte('lapses', 3);

      // 4. Mettre à jour
      await supabase
        .from('user_stats')
        .update({
          cards_mastered: masteredCount || 0,
          cards_difficult: difficultCount || 0,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId);

    } catch (error) {
      logError('StatsTracker.updateCardDifficultyStats', error);
    }
  }

  /**
   * Récupère les stats complètes de l'utilisateur
   */
  static async getUserStats(userId: string): Promise<any> {
    try {
      const { data, error } = await supabase
        .from('user_stats')
        .select('*')
        .eq('user_id', userId)
        .single();

      if (error && error.code !== 'PGRST116') {
        logError('StatsTracker.getUserStats', error);
        // Hors ligne : dernières stats connues (objectif, série, compteurs)
        return isNetworkError(error) ? await loadStatsCache(userId) : null;
      }

      if (data) saveStatsCache(userId, data);
      return data;
    } catch (error) {
      logError('StatsTracker.getUserStats', error);
      return isNetworkError(error) ? await loadStatsCache(userId) : null;
    }
  }

  /**
   * Récupère les stats "live" (nombre de cartes, decks, etc.)
   */
  static async getLiveStats(userId: string): Promise<{
    totalCards: number;
    totalDecks: number;
    cardsReviewed: number;
  }> {
    try {
      // ✅ 1. Nombre de decks
      const { count: decksCount } = await supabase
        .from('decks')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId);

      // ✅ 2. Récupérer les IDs des decks
      const { data: decks } = await supabase
        .from('decks')
        .select('id')
        .eq('user_id', userId);

      if (!decks || decks.length === 0) {
        return {
          totalDecks: decksCount || 0,
          totalCards: 0,
          cardsReviewed: 0,
        };
      }

      const deckIds = decks.map(d => d.id);

      // ✅ 3. Nombre total de cartes avec .in()
      const { count: cardsCount } = await supabase
        .from('cards')
        .select('id', { count: 'exact', head: true })
        .in('deck_id', deckIds);

      // ✅ 4. Nombre de cartes révisées avec .in()
      const { count: reviewedCount } = await supabase
        .from('cards')
        .select('id', { count: 'exact', head: true })
        .in('deck_id', deckIds)
        .gt('repetitions', 0);

      return {
        totalDecks: decksCount || 0,
        totalCards: cardsCount || 0,
        cardsReviewed: reviewedCount || 0,
      };
    } catch (error) {
      logError('StatsTracker.getLiveStats', error);
      return {
        totalDecks: 0,
        totalCards: 0,
        cardsReviewed: 0,
      };
    }
  }

  /**
   * Formatte le temps d'étude
   */
  static formatStudyTime(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}min`;
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h${minutes > 0 ? ` ${minutes}min` : ''}`;
  }
}