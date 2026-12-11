// Point d'entrée : expo-router, plus la tâche du widget Android (react-native-android-widget),
// qui doit être enregistrée au démarrage du JS, même quand Android le lance sans ouvrir l'app.
import 'expo-router/entry';
import { Platform } from 'react-native';

if (Platform.OS === 'android') {
  const { registerWidgetTaskHandler } = require('react-native-android-widget');
  const { widgetTaskHandler } = require('./widget/taskHandler');
  registerWidgetTaskHandler(widgetTaskHandler);
}
