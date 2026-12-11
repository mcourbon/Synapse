// lib/widget.ts
// Lien entre l'app et le widget Android (widget/). L'accueil enregistre un instantané
// (saveWidgetSnapshot) puis redessine le widget ; le widget relit cet instantané hors
// de l'app (widget/taskHandler.tsx). Sans effet sur iOS et le web.
import React from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logError } from './logger';
import { widgetState, type WidgetSnapshot } from '../utils/widgetState';
import { SynapseWidget } from '../widget/SynapseWidget';

export const WIDGET_NAME = 'Synapse';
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

/** Le widget à dessiner, d'après le dernier instantané et l'heure actuelle. */
export async function renderSynapseWidget(): Promise<React.JSX.Element> {
  const [snapshot, dark] = await Promise.all([loadWidgetSnapshot(), isDarkTheme()]);
  return React.createElement(SynapseWidget, { state: snapshot ? widgetState(snapshot) : null, dark });
}

/** Enregistre l'instantané et redessine les widgets posés sur l'écran d'accueil. */
export async function updateWidget(snapshot: WidgetSnapshot | null): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    if (snapshot) await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
    else await AsyncStorage.removeItem(SNAPSHOT_KEY); // déconnexion : plus de données affichées
    const { requestWidgetUpdate } = require('react-native-android-widget');
    await requestWidgetUpdate({ widgetName: WIDGET_NAME, renderWidget: renderSynapseWidget });
  } catch (error) {
    logError('widget.update', error);
  }
}
