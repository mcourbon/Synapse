// utils/widgetState.ts
// Ce qu'affiche le widget Android (cf. widget/). L'app enregistre un instantané à chaque
// chargement de l'accueil ; le widget le relit sans réseau et recalcule selon l'heure :
// des cartes deviennent dues au fil des jours, le compteur du jour repart à 0 à minuit.
import { toLocalDateKey } from './date.ts';
import { effectiveStreak, goalTarget, isGoalReached, GOAL_ALL_DUE, NO_NEW_CARDS_LIMIT } from './engagement.ts';

export interface WidgetSnapshot {
  /** Jour local de l'instantané */
  day: string;
  /** next_review des cartes déjà vues (ISO) */
  reviews: string[];
  /** Cartes jamais révisées */
  newCount: number;
  dailyGoal: number;
  newCardsPerDay: number;
  /** Compteurs du jour `day` */
  todayCount: number;
  newToday: number;
  lastStudyDate: string | null;
  currentStreak: number;
  freezes: number;
  /** Questions de cartes dues (texte brut), pour le widget "Question" */
  questions?: string[];
}

export interface WidgetState {
  /** Cartes à réviser maintenant (toutes collections), comme sur l'accueil */
  due: number;
  todayCount: number;
  /** Objectif affiché (pour "finir mes cartes" : fait + restant) */
  goal: number;
  done: boolean;
  allDueGoal: boolean;
  streak: number;
  /** Question à se remémorer (change toutes les heures), null s'il n'y en a pas */
  question: string | null;
}

export function widgetState(snapshot: WidgetSnapshot, now: Date = new Date()): WidgetState {
  const today = toLocalDateKey(now);
  const sameDay = snapshot.day === today;
  const todayCount = sameDay ? snapshot.todayCount : 0;
  const newToday = sameDay ? snapshot.newToday : 0;
  const seenDue = snapshot.reviews.filter(iso => toLocalDateKey(new Date(iso)) <= today).length;
  const quotaLeft = snapshot.newCardsPerDay === NO_NEW_CARDS_LIMIT
    ? snapshot.newCount
    : Math.max(0, snapshot.newCardsPerDay - newToday);
  const goalRemaining = seenDue + Math.min(snapshot.newCount, quotaLeft);
  return {
    due: seenDue + snapshot.newCount,
    todayCount,
    goal: goalTarget(snapshot.dailyGoal, todayCount, goalRemaining),
    done: isGoalReached(snapshot.dailyGoal, todayCount, goalRemaining),
    allDueGoal: snapshot.dailyGoal === GOAL_ALL_DUE,
    streak: effectiveStreak(snapshot.lastStudyDate, snapshot.currentStreak, snapshot.freezes, today),
    question: pickQuestion(snapshot.questions, now),
  };
}

/** Une question différente chaque heure, dans l'ordre de la liste. */
function pickQuestion(questions: string[] | undefined, now: Date): string | null {
  if (!questions || questions.length === 0) return null;
  const hours = Math.floor(now.getTime() / 3_600_000);
  return questions[hours % questions.length];
}
