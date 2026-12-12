// lib/speechVoices.ts
// Voix de synthèse installées sur le téléphone (Android) : la lecture à voix haute utilise
// le moteur du système (Google TTS en général), qui n'a pas forcément la voix d'une langue
// rare (arabe, japonais…). On le détecte pour proposer d'installer la voix, en ouvrant
// directement l'écran "Installer les données vocales" du moteur.
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Speech from 'expo-speech';
import { hasVoiceFor } from '../utils/speech';

async function loadVoices(): Promise<Speech.Voice[]> {
  try {
    let voices = await Speech.getAvailableVoicesAsync();
    // Le moteur peut ne pas être prêt au premier appel et renvoyer une liste vide
    if (voices.length === 0) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      voices = await Speech.getAvailableVoicesAsync();
    }
    return voices;
  } catch {
    return [];
  }
}

/**
 * Langues (parmi `codes`) sans voix sur ce téléphone. Android uniquement ; liste vide si
 * on ne sait pas (moteur muet, web, iOS), pour ne jamais afficher d'alerte à tort.
 * Revérifie au retour dans l'app, après un passage par les réglages.
 */
export function useMissingVoices(codes: (string | null)[]): string[] {
  const [voices, setVoices] = useState<Speech.Voice[] | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let alive = true;
    const refresh = () => loadVoices().then(list => { if (alive) setVoices(list); });
    refresh();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { alive = false; sub.remove(); };
  }, []);

  if (!voices || voices.length === 0) return [];
  const unique = [...new Set(codes.filter((c): c is string => !!c))];
  return unique.filter(code => !hasVoiceFor(voices, code));
}

/** Ouvre l'installation des voix du moteur de synthèse, à défaut ses réglages. */
export async function openVoiceInstall(): Promise<void> {
  try {
    await Linking.sendIntent('android.speech.tts.engine.INSTALL_TTS_DATA');
  } catch {
    try {
      await Linking.sendIntent('com.android.settings.TTS_SETTINGS');
    } catch {
      await Linking.openSettings();
    }
  }
}
