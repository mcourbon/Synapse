// Point d'entrée : expo-router, plus les tâches qu'Android lance sans ouvrir l'app et qui
// doivent donc être déclarées dès le démarrage du JS : la tâche du widget
// (react-native-android-widget) et la tâche de fond des rappels et widgets
// (TaskManager.defineTask dans lib/notifications.ts).
import 'expo-router/entry';
import { Platform } from 'react-native';
import { ensureBackgroundRefresh } from './lib/notifications';

if (Platform.OS === 'android') {
  const { registerWidgetTaskHandler } = require('react-native-android-widget');
  const { widgetTaskHandler } = require('./widget/taskHandler');
  registerWidgetTaskHandler(widgetTaskHandler);
  ensureBackgroundRefresh();
}
