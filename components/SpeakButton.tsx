// components/SpeakButton.tsx
// Haut-parleur en haut à droite d'une partie de la carte (question, réponse) : lit le
// texte avec la voix de synthèse du téléphone (expo-speech, module natif livré avec la
// 1.3.0). Positionné en absolu dans le coin pour ne pas bouger avec la longueur du texte.
// N'est affiché que dans les collections où la lecture à voix haute est activée.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { useTheme } from '../contexts/ThemeContext';
import { speakableText } from '../utils/speech';

interface SpeakButtonProps {
  text: string | null | undefined;
  lang: string | null;
  style?: StyleProp<ViewStyle>;
}

// Partie réponse : son conteneur n'a pas de padding, il est déjà en retrait de 24 px du
// bord de la carte ; on revient dans la même colonne que le haut-parleur de la question.
export const speakAnswerStyle: ViewStyle = { top: -4, right: -20 };

export default function SpeakButton({ text, lang, style }: SpeakButtonProps) {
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
      hitSlop={10}
      style={({ pressed }) => [styles.button, style, { opacity: pressed ? 0.5 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={speaking ? 'Arrêter la lecture' : 'Lire à voix haute'}
    >
      <Ionicons
        name={speaking ? 'volume-high' : 'volume-medium-outline'}
        size={20}
        color={speaking ? theme.primary : theme.textSecondary}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Coin haut droit du contenu de la carte : l'absolu se place par rapport au bord du
  // parent, padding compris, donc ~8 px du bord de la carte.
  button: {
    position: 'absolute',
    top: 4,
    right: 4,
    padding: 4,
    zIndex: 2,
  },
});
