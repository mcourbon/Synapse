// lib/notifications.ts
// Rappels de révision. Android : tâche en arrière-plan (environ toutes les heures) qui
// redessine les widgets et, si les rappels sont activés, vérifie s'il y a vraiment des
// cartes dues avant de notifier (6 h d'écart au moins, jamais la nuit).
// Ce module est importé par index.js : la tâche doit exister quand Android réveille
// l'app sans l'ouvrir, sinon elle ne tourne qu'à la prochaine ouverture. Sur les deux plateformes, les rappels datés "série en
// danger" de lib/streakReminder.ts (20 h, reprogrammés à chaque ouverture de l'accueil)
// remplacent l'ancien rappel quotidien fixe d'iOS (19 h), qui faisait doublon.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { isDue } from '../utils/fsrs';
import { expandDirections, hasReverseColumns } from '../utils/direction';
import { isGuestMode } from './guestMode';
import { refreshWidgets } from './widget';
import { logError } from './logger';

export const NOTIFICATIONS_ENABLED_KEY = 'reviewRemindersEnabled';
const BACKGROUND_TASK_NAME = 'synapse-due-cards-check';
const BACKGROUND_TASK_VERSION_KEY = 'backgroundTaskVersion';
const BACKGROUND_TASK_VERSION = '3'; // 3 : toutes les 30 min (widgets plus frais)
const LAST_NOTIFIED_KEY = 'reviewReminderLastNotifiedAt';
const NOTIFY_MIN_GAP_MS = 6 * 3_600_000;
/** Heures locales où la tâche de fond peut notifier : de 9 h à 21 h 59. */
const NOTIFY_FROM_HOUR = 9;
const NOTIFY_UNTIL_HOUR = 22;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function getDueCardsCount(): Promise<number> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) return 0;

  const { data: cards, error } = await supabase
    .from('cards')
    .select('*, decks!inner(user_id, both_directions)')
    .eq('decks.user_id', session.user.id);

  if (error || !cards) return 0;

  // Collections "deux sens" : chaque sens compte (planning séparé, cf. utils/direction.ts)
  const items = isGuestMode() || hasReverseColumns(cards)
    ? expandDirections(cards as any[], card => !!card.decks?.both_directions)
    : cards;
  return items.filter(card => isDue(card.next_review)).length;
}

// Doit être défini au niveau module (pas dans un composant) pour que l'OS puisse
// le retrouver quand il réveille l'app en arrière-plan.
TaskManager.defineTask(BACKGROUND_TASK_NAME, async () => {
  try {
    await refreshWidgets();
    await notifyDueCardsIfNeeded();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

async function notifyDueCardsIfNeeded(): Promise<void> {
  if (!(await areReviewRemindersEnabled())) return;
  const now = new Date();
  const hour = now.getHours();
  if (hour < NOTIFY_FROM_HOUR || hour >= NOTIFY_UNTIL_HOUR) return;
  const last = Number(await AsyncStorage.getItem(LAST_NOTIFIED_KEY)) || 0;
  if (now.getTime() - last < NOTIFY_MIN_GAP_MS) return;

  const dueCount = await getDueCardsCount();
  if (dueCount === 0) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Synapse',
      body: `${dueCount} carte${dueCount > 1 ? 's' : ''} à réviser aujourd'hui !`,
    },
    trigger: null,
  });
  await AsyncStorage.setItem(LAST_NOTIFIED_KEY, String(now.getTime()));
}

/**
 * Inscrit la tâche de fond Android si elle ne l'est pas déjà. Appelé à chaque démarrage :
 * elle sert aux widgets même quand les rappels sont désactivés.
 */
export async function ensureBackgroundRefresh(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    // Les anciennes versions l'inscrivaient toutes les 6 h puis 1 h : on la réinscrit une fois.
    const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK_NAME);
    if (registered && (await AsyncStorage.getItem(BACKGROUND_TASK_VERSION_KEY)) === BACKGROUND_TASK_VERSION) return;
    if (registered) await BackgroundTask.unregisterTaskAsync(BACKGROUND_TASK_NAME);
    await BackgroundTask.registerTaskAsync(BACKGROUND_TASK_NAME, {
      minimumInterval: 30, // minutes ; l'OS peut espacer davantage (économie de batterie)
    });
    await AsyncStorage.setItem(BACKGROUND_TASK_VERSION_KEY, BACKGROUND_TASK_VERSION);
  } catch (error) {
    logError('ensureBackgroundRefresh', error);
  }
}

async function configureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('review-reminders', {
    name: 'Rappels de révision',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

async function requestPermission(): Promise<boolean> {
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

export async function enableReviewReminders(): Promise<boolean> {
  const granted = await requestPermission();
  if (!granted) return false;

  await configureAndroidChannel();

  // scheduleNotificationAsync/registerTaskAsync n'écrasent pas un appel précédent :
  // sans ce nettoyage, activer le rappel plusieurs fois (toggle, rechargement en dev...)
  // empile des rappels quotidiens identiques qui se déclenchent tous en même temps.
  await Notifications.cancelAllScheduledNotificationsAsync();

  await AsyncStorage.setItem(NOTIFICATIONS_ENABLED_KEY, 'true');
  await ensureBackgroundRefresh();
  return true;
}

// La tâche de fond reste inscrite (widgets) : elle ne notifie plus une fois le réglage coupé.
export async function disableReviewReminders(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  await AsyncStorage.setItem(NOTIFICATIONS_ENABLED_KEY, 'false');
}

export async function areReviewRemindersEnabled(): Promise<boolean> {
  const value = await AsyncStorage.getItem(NOTIFICATIONS_ENABLED_KEY);
  return value === 'true';
}
