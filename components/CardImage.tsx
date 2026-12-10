// components/CardImage.tsx
// Image d'une carte (révision, entraînement, stats) : affichée avec la question, ou avec
// la réponse quand la carte est posée à l'envers.
// Dimensions propres sur tous les écrans : la boîte prend exactement les proportions de
// l'image (pas de bandes vides, coins arrondis sur l'image elle-même), sans dépasser la
// largeur disponible ni une hauteur relative à l'écran. `compact` quand la réponse est
// aussi affichée (carte coupée en deux) : l'image se fait plus petite.
import { useEffect, useState } from 'react';
import { Image, View, StyleSheet, useWindowDimensions } from 'react-native';

// Proportions déjà connues (largeur / hauteur), pour ne pas re-mesurer à chaque carte
const aspects = new Map<string, number>();

const MIN_HEIGHT = 60;

const staticStyles = StyleSheet.create({
  wrapper: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 12,
  },
  image: {
    borderRadius: 12,
  },
});

export default function CardImage({ uri, compact = false }: { uri: string | null | undefined; compact?: boolean }) {
  const { height: windowHeight } = useWindowDimensions();
  const [aspect, setAspect] = useState<number | undefined>(uri ? aspects.get(uri) : undefined);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (!uri) return;
    const known = aspects.get(uri);
    if (known) {
      setAspect(known);
      return;
    }
    setAspect(undefined);
    let cancelled = false;
    Image.getSize(
      uri,
      (w, h) => {
        if (!w || !h) return;
        aspects.set(uri, w / h);
        if (!cancelled) setAspect(w / h);
      },
      () => {} // hors ligne / image introuvable : taille par défaut ci-dessous
    );
    return () => { cancelled = true; };
  }, [uri]);

  if (!uri) return null;

  const maxHeight = Math.round(windowHeight * (compact ? 0.13 : 0.22));
  let style;
  if (aspect && width > 0) {
    const height = Math.max(MIN_HEIGHT, Math.min(maxHeight, width / aspect));
    style = { width: Math.min(width, height * aspect), height };
  } else {
    style = { width: '100%' as const, height: maxHeight };
  }

  return (
    <View style={staticStyles.wrapper} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <Image
        source={{ uri }}
        style={[staticStyles.image, style]}
        resizeMode={aspect ? 'cover' : 'contain'}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}
