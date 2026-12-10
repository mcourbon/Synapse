// components/CardImage.tsx
// Image d'une carte en révision / entraînement : affichée avec la question (ou avec la
// réponse quand la carte est posée à l'envers), en entier (contain), sans recadrage.
import { Image, StyleSheet } from 'react-native';

const staticStyles = StyleSheet.create({
  image: {
    width: '100%',
    height: 160,
    borderRadius: 12,
    marginBottom: 12,
  },
});

export default function CardImage({ uri }: { uri: string | null | undefined }) {
  if (!uri) return null;
  return <Image source={{ uri }} style={staticStyles.image} resizeMode="contain" accessibilityIgnoresInvertColors />;
}
