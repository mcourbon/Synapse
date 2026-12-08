// components/ReviewPop.tsx
// Petite pastille qui "pop" pendant la révision, sous l'en-tête : carte qui monte de
// palier ("↑ Maîtrisée"), palier de combo ("Combo x10"). Disparaît seule. Chaque
// nouvelle annonce (nouvelle `id`) relance l'animation.
import { useEffect, useRef } from 'react';
import { Text, StyleSheet, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export interface Pop {
  id: number;
  label: string;
  icon: string;
  color: string;
}

// Couleurs hardcodées — module level (iOS safe)
const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
  },
  label: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
  },
});

export default function ReviewPop({ pop }: { pop: Pop | null }) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!pop) return;
    anim.setValue(0);
    Animated.sequence([
      Animated.spring(anim, { toValue: 1, tension: 180, friction: 7, useNativeDriver: true }),
      Animated.delay(1100),
      Animated.timing(anim, { toValue: 0, duration: 250, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [pop?.id]);

  if (!pop) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.pill,
        {
          backgroundColor: pop.color,
          opacity: anim,
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
            { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) },
          ],
        },
      ]}
    >
      <Ionicons name={pop.icon as any} size={16} color="#fff" />
      <Text style={styles.label}>{pop.label}</Text>
    </Animated.View>
  );
}
