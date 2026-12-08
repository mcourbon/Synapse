// components/CelebrationBanner.tsx
// Bandeau de célébration qui glisse du haut de l'écran : objectif du jour atteint,
// badge débloqué, gel de série gagné ou utilisé. Les annonces arrivent dans une file
// (useCelebrations) et passent une par une, avec une vibration "succès".
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { hapticSuccess } from '../utils/haptics';

export interface Celebration {
  title: string;
  subtitle?: string;
  /** Nom d'icône Ionicons. */
  icon: string;
  color: string;
}

const VISIBLE_MS = 2800;

/** File d'annonces : push() en ajoute, le bandeau les affiche l'une après l'autre. */
export function useCelebrations() {
  const [queue, setQueue] = useState<Celebration[]>([]);
  const push = useCallback((...items: Celebration[]) => {
    if (items.length) setQueue(prev => [...prev, ...items]);
  }, []);
  const shift = useCallback(() => setQueue(prev => prev.slice(1)), []);
  return { current: queue[0] ?? null, push, shift };
}

interface CelebrationBannerProps {
  celebration: Celebration | null;
  onDone: () => void;
}

export default function CelebrationBanner({ celebration, onDone }: CelebrationBannerProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(anim, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true })
      .start(() => onDone());
  }, [onDone]);

  useEffect(() => {
    if (!celebration) return;
    hapticSuccess();
    anim.setValue(0);
    Animated.spring(anim, { toValue: 1, tension: 120, friction: 9, useNativeDriver: true }).start();
    timer.current = setTimeout(hide, VISIBLE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [celebration]);

  if (!celebration) return null;

  const styles = StyleSheet.create({
    wrapper: {
      position: 'absolute',
      top: insets.top + 12,
      left: 16,
      right: 16,
      alignItems: 'center',
      zIndex: 100,
      elevation: 100,
    },
    banner: {
      width: '100%',
      maxWidth: 420,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: theme.surface,
      borderRadius: 18,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderWidth: 2,
      borderColor: celebration.color,
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.25,
      shadowRadius: 12,
    },
    iconBubble: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: `${celebration.color}22`,
      justifyContent: 'center',
      alignItems: 'center',
    },
    title: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
    },
    subtitle: {
      fontSize: 13,
      color: theme.textSecondary,
      marginTop: 2,
    },
  });

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          opacity: anim,
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-80, 0] }) },
            { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
          ],
        },
      ]}
    >
      <Pressable style={styles.banner} onPress={hide}>
        <View style={styles.iconBubble}>
          <Ionicons name={celebration.icon as any} size={24} color={celebration.color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{celebration.title}</Text>
          {!!celebration.subtitle && <Text style={styles.subtitle}>{celebration.subtitle}</Text>}
        </View>
      </Pressable>
    </Animated.View>
  );
}
