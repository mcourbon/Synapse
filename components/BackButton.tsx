// components/BackButton.tsx
// Bouton retour commun à tous les écrans : même taille, même forme, même ombre, même icône.
// Ne pas refaire un bouton retour à la main dans un écran : utiliser celui-ci.
//
// Position : il doit tomber pile au même endroit que le bouton Collections de l'accueil,
// à 20 px du bord gauche et 20 px sous le haut de la zone sûre. Le header de l'écran
// s'en charge (paddingHorizontal 20, et 20 de marge en haut). Si le header contient un
// titre plus haut que le bouton (titre + sous-titre), sa ligne doit être en
// alignItems: 'flex-start', sinon le centrage vertical fait descendre le bouton.
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';

export const BACK_BUTTON_SIZE = 48;

export default function BackButton({ onPress }: { onPress: () => void }) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Retour"
      // Toutes les propriétés d'ombre dans le même objet : react-native-web ne compose pas
      // une ombre dont la couleur est dans un objet et le décalage dans un autre (pas d'ombre).
      style={[styles.button, { backgroundColor: theme.surface, shadowColor: theme.shadow, ...SHADOW }]}
    >
      <Ionicons name="chevron-back" size={24} color={theme.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: BACK_BUTTON_SIZE,
    height: BACK_BUTTON_SIZE,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 3,
  },
});

const SHADOW = { shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4 };
