// lib/goalBonus.ts
// Nouvelles cartes révisées en bonus aujourd'hui (au-delà du quota "nouvelles cartes
// dans l'objectif"). Elles ne doivent jamais compter dans l'objectif "Finir mes cartes",
// même si on y répond "À revoir" (elles redeviennent dues dans quelques minutes) et même
// après un rechargement de l'accueil. Gardé en local, une seule journée à la fois.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { toLocalDateKey } from '../utils/date';

const KEY = 'goalBonusCards';

type Stored = { day: string; ids: string[] };

export async function loadBonusIds(userId: string): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(`${KEY}:${userId}`);
    const stored: Stored | null = raw ? JSON.parse(raw) : null;
    return new Set(stored && stored.day === toLocalDateKey() ? stored.ids : []);
  } catch {
    return new Set();
  }
}

export function saveBonusIds(userId: string, ids: Set<string>): void {
  const stored: Stored = { day: toLocalDateKey(), ids: [...ids] };
  AsyncStorage.setItem(`${KEY}:${userId}`, JSON.stringify(stored)).catch(() => {});
}
