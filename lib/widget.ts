// lib/widget.ts
// Lien entre l'app et les widgets Android (widget/). L'accueil enregistre un instantané
// (updateWidget) puis redessine les widgets posés ; Android les redessine aussi seul
// (widget/taskHandler.tsx) depuis ce même instantané. Sans effet sur iOS et le web.
import React from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logError } from './logger';
import { widgetState, type WidgetSnapshot } from '../utils/widgetState';
import {
  palette, EmptyWidget, SynapseWidget, SynapseMiniWidget, SynapseGoalWidget, SynapseQuestionWidget,
} from '../widget/SynapseWidget';

/** Noms déclarés dans app.json (plugin react-native-android-widget). */
export const WIDGET_NAMES = ['Synapse', 'SynapseMini', 'SynapseGoal', 'SynapseQuestion'] as const;
const SNAPSHOT_KEY = 'widgetSnapshot';

export async function loadWidgetSnapshot(): Promise<WidgetSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function isDarkTheme(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem('theme')) === 'dark';
  } catch {
    return false;
  }
}

/** Le widget `name` à dessiner (largeur en dp), d'après le dernier instantané et l'heure. */
export async function renderSynapseWidget(name: string, width: number): Promise<React.JSX.Element> {
  const [snapshot, dark] = await Promise.all([loadWidgetSnapshot(), isDarkTheme()]);
  const c = palette(dark);
  if (!snapshot) return React.createElement(EmptyWidget, { c });
  const state = widgetState(snapshot);
  switch (name) {
    case 'SynapseMini': return React.createElement(SynapseMiniWidget, { state, c });
    case 'SynapseGoal': return React.createElement(SynapseGoalWidget, { state, c, width });
    case 'SynapseQuestion': return React.createElement(SynapseQuestionWidget, { state, c });
    default: return React.createElement(SynapseWidget, { state, c });
  }
}

/** Enregistre l'instantané et redessine tous les widgets posés sur l'écran d'accueil. */
export async function updateWidget(snapshot: WidgetSnapshot | null): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    if (snapshot) await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
    else await AsyncStorage.removeItem(SNAPSHOT_KEY); // déconnexion : plus de données affichées
    await refreshWidgets();
  } catch (error) {
    logError('widget.update', error);
  }
}

/**
 * Redessine les widgets posés depuis l'instantané enregistré (sans le changer). Appelé
 * aussi par la tâche de fond (lib/notifications.ts) : la mise à jour horaire d'Android
 * (updatePeriodMillis) est souvent retardée ou bloquée par l'économie de batterie.
 */
export async function refreshWidgets(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const { requestWidgetUpdate } = require('react-native-android-widget');
    for (const widgetName of WIDGET_NAMES) {
      await requestWidgetUpdate({
        widgetName,
        renderWidget: (info: { width: number }) => renderSynapseWidget(widgetName, info.width),
      });
    }
  } catch (error) {
    logError('widget.update', error);
  }
}
