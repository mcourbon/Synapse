// lib/streakReminder.ts
// Rappel "ta série est en danger", à 20 h, reprogrammé à chaque ouverture de l'accueil
// et à chaque fin de session à partir de l'état du jour :
// - aujourd'hui 20 h, seulement si l'objectif du jour n'est pas encore atteint
//   (texte différent selon qu'on a déjà révisé ou pas, et selon la série) ;
// - demain 20 h, au cas où l'app ne serait pas rouverte d'ici là (si elle l'est,
//   ce rappel est remplacé par un plus juste).
// Uniquement si l'utilisateur a activé les rappels dans son profil, jamais sur web.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { areReviewRemindersEnabled } from './notifications';
import { logError } from './logger';
import type { Engagement } from './statsTracker';
import { goalTarget, isGoalReached, GOAL_ALL_DUE } from '../utils/engagement';

const TODAY_ID = 'streak-reminder-today';
const TOMORROW_ID = 'streak-reminder-tomorrow';
const LATER_IDS = ['streak-reminder-day2', 'streak-reminder-day3'];
export const STREAK_REMINDER_HOUR = 20;

function at(dayOffset: number, hour: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, 0, 0, 0);
  return date;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? 's' : ''}`;
}

/** Texte du rappel de ce soir, ou null si rien à rappeler (objectif atteint). */
export function todayReminderText(engagement: Engagement, dueCount: number): string | null {
  const { todayCount, dailyGoal, streak, studiedToday } = engagement;
  // dueRemaining : ce qui reste pour l'objectif (nouvelles cartes dans la limite du jour) ;
  // dueCount : tout ce qui est révisable, pour "N cartes t'attendent"
  const { dueRemaining } = engagement;
  if (isGoalReached(dailyGoal, todayCount, dueRemaining)) return null;
  const remaining = goalTarget(dailyGoal, todayCount, dueRemaining) - todayCount;
  if (!studiedToday && streak > 0) {
    return `🔥 Ta série de ${plural(streak, 'jour')} s'arrête à minuit ! ${dueCount > 0 ? `${plural(dueCount, 'carte')} t'attendent.` : ''}`.trim();
  }
  if (studiedToday) {
    return dailyGoal === GOAL_ALL_DUE
      ? `🎯 Plus que ${plural(remaining, 'carte')} pour finir tes cartes du jour.`
      : `🎯 Plus que ${plural(remaining, 'carte')} pour atteindre ton objectif du jour.`;
  }
  return dueCount > 0
    ? `${plural(dueCount, 'carte')} t'attendent. 5 minutes suffisent pour lancer ta série 🔥`
    : null;
}

export async function scheduleStreakReminders(engagement: Engagement, dueCount: number): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.cancelScheduledNotificationAsync(TODAY_ID).catch(() => {});
    for (const id of [TOMORROW_ID, ...LATER_IDS]) {
      await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
    }
    if (!(await areReviewRemindersEnabled())) return;

    const tonight = at(0, STREAK_REMINDER_HOUR);
    const todayText = todayReminderText(engagement, dueCount);
    if (todayText && tonight.getTime() > Date.now()) {
      await Notifications.scheduleNotificationAsync({
        identifier: TODAY_ID,
        content: { title: 'Synapse', body: todayText },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: tonight },
      });
    }

    // Demain : la série vaudra celle d'aujourd'hui (+1 si on a révisé aujourd'hui)
    const streakTomorrow = engagement.studiedToday ? engagement.streak : 0;
    const tomorrowText = streakTomorrow > 0
      ? `🔥 Ta série de ${plural(streakTomorrow, 'jour')} s'arrête à minuit ! Une petite session ?`
      : "C'est l'heure de réviser tes cartes !";
    await Notifications.scheduleNotificationAsync({
      identifier: TOMORROW_ID,
      content: { title: 'Synapse', body: tomorrowText },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at(1, STREAK_REMINDER_HOUR) },
    });

    // Filet de sécurité si l'app n'est pas rouverte : deux rappels simples ensuite.
    for (const [index, id] of LATER_IDS.entries()) {
      await Notifications.scheduleNotificationAsync({
        identifier: id,
        content: { title: 'Synapse', body: "Tes cartes t'attendent, une petite session ?" },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at(index + 2, STREAK_REMINDER_HOUR) },
      });
    }
  } catch (error) {
    logError('scheduleStreakReminders', error);
  }
}
