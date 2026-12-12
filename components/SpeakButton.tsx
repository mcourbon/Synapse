// components/SpeakButton.tsx
// Petit haut-parleur sous le texte d'une carte : lit le texte avec la voix de synthèse du
// téléphone (expo-speech, module natif livré avec la 1.3.0). N'est affiché que dans les
// collections où la lecture à voix haute est activée (lang non null).
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { useTheme } from '../contexts/ThemeContext';
import { speakableText } from '../utils/speech';

interface SpeakButtonProps {
  text: string | null | undefined;
  lang: string | null;
}

export default function SpeakButton({ text, lang }: SpeakButtonProps) {
  const { theme } = useTheme();
  const [speaking, setSpeaking] = useState(false);
  const spoken = speakableText(text);

  // Changement de carte ou démontage : on coupe la lecture en cours
  useEffect(() => () => { Speech.stop(); }, [spoken]);

  if (!lang || !spoken) return null;

  const handlePress = () => {
    Speech.stop();
    if (speaking) {
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    const done = () => setSpeaking(false);
    Speech.speak(spoken, { language: lang, onDone: done, onStopped: done, onError: done });
  };

  return (
    <Pressable
      onPress={handlePress}
      hitSlop={12}
      style={({ pressed }) => [styles.button, { opacity: pressed ? 0.5 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={speaking ? 'Arrêter la lecture' : 'Lire à voix haute'}
    >
      <Ionicons
        name={speaking ? 'volume-high' : 'volume-medium-outline'}
        size={22}
        color={speaking ? theme.primary : theme.textSecondary}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'center',
    marginTop: 10,
    padding: 4,
  },
});
