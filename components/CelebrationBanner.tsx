// components/CelebrationBanner.tsx
// Bandeau de célébration qui glisse du haut de l'écran : objectif du jour atteint,
// badge débloqué, gel de série gagné ou utilisé. Les annonces arrivent dans une file
// (useCelebrations) et passent une par une, avec une vibration "succès".
// Il part seul après VISIBLE_MS ; un glissé vers le haut le ferme tout de suite, un tap
// ouvre les Accomplissements (onOpen), où les badges qu'on vient d'obtenir sont mis en avant.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing, Pressable, PanResponder } from 'react-native';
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
  /** Badge annoncé : il sera mis en avant dans les Accomplissements. */
  achievementId?: string;
}

const VISIBLE_MS = 2800;
/** Glissé vers le haut au-delà duquel le bandeau part (px), ou flick assez rapide (px/ms). */
const DISMISS_DISTANCE = 30;
const DISMISS_VELOCITY = 0.5;
/** Un badge annoncé il y a moins longtemps que ça est encore "qu'on vient d'avoir". */
const RECENT_BADGE_MS = 10 * 60 * 1000;

/** File d'annonces : push() en ajoute, le bandeau les affiche l'une après l'autre. */
export function useCelebrations() {
  const [queue, setQueue] = useState<Celebration[]>([]);
  // Badges annoncés récemment (y compris ceux déjà passés), pour les mettre tous en avant
  // quand on ouvre les Accomplissements depuis le bandeau.
  const recentBadges = useRef<{ id: string; at: number }[]>([]);
  const push = useCallback((...items: Celebration[]) => {
    if (!items.length) return;
    const now = Date.now();
    for (const item of items) {
      if (item.achievementId) recentBadges.current.push({ id: item.achievementId, at: now });
    }
    setQueue(prev => [...prev, ...items]);
  }, []);
  const shift = useCallback(() => setQueue(prev => prev.slice(1)), []);
  /** Vide la file (on quitte l'écran : plus d'annonce ni de vibration en dessous). */
  const clear = useCallback(() => setQueue([]), []);
  /** Ids des badges annoncés ces dernières minutes, puis oublie-les. */
  const takeRecentBadgeIds = useCallback(() => {
    const since = Date.now() - RECENT_BADGE_MS;
    const ids = [...new Set(recentBadges.current.filter(b => b.at >= since).map(b => b.id))];
    recentBadges.current = [];
    return ids;
  }, []);
  return { current: queue[0] ?? null, push, shift, clear, takeRecentBadgeIds };
}

interface CelebrationBannerProps {
  celebration: Celebration | null;
  onDone: () => void;
  /** Tap sur le bandeau. Sans lui, le tap ferme simplement le bandeau. */
  onOpen?: (celebration: Celebration) => void;
}

export default function CelebrationBanner({ celebration, onDone, onOpen }: CelebrationBannerProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  // Décalage vertical du doigt pendant le glissé (setValue seulement : la valeur passe
  // au pilote natif avec le reste du transform, une animation JS dessus planterait).
  const drag = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closing = useRef(false);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const hide = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    clearTimer();
    Animated.timing(anim, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true })
      .start(() => onDone());
  }, [onDone]);

  // Glissé vers le haut : le bandeau continue sa course hors de l'écran en s'effaçant.
  const flyUp = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    clearTimer();
    Animated.parallel([
      Animated.timing(drag, { toValue: -(insets.top + 160), duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => onDone());
  }, [onDone, insets.top]);

  const open = () => {
    if (!onOpen || !celebration) return hide();
    if (closing.current) return;
    closing.current = true;
    clearTimer();
    onOpen(celebration);
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        // Capture : le Pressable du bandeau prend le toucher au départ, il faut
        // reprendre la main dès que le doigt part vraiment à la verticale.
        onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: clearTimer, // pas de départ automatique pendant qu'on le tient
        onPanResponderMove: (_, g) => {
          // Vers le haut il suit le doigt ; vers le bas il résiste (il n'a nulle part où aller).
          drag.setValue(g.dy < 0 ? g.dy : g.dy * 0.2);
        },
        onPanResponderRelease: (_, g) => {
          if (g.dy < -DISMISS_DISTANCE || g.vy < -DISMISS_VELOCITY) {
            flyUp();
            return;
          }
          Animated.spring(drag, { toValue: 0, tension: 160, friction: 12, useNativeDriver: true }).start();
          timer.current = setTimeout(hide, VISIBLE_MS / 2);
        },
        onPanResponderTerminate: () => {
          Animated.spring(drag, { toValue: 0, tension: 160, friction: 12, useNativeDriver: true }).start();
          timer.current = setTimeout(hide, VISIBLE_MS / 2);
        },
      }),
    [flyUp, hide]
  );

  useEffect(() => {
    if (!celebration) return;
    hapticSuccess();
    closing.current = false;
    anim.setValue(0);
    drag.setValue(0);
    Animated.spring(anim, { toValue: 1, tension: 120, friction: 9, useNativeDriver: true }).start();
    timer.current = setTimeout(hide, VISIBLE_MS);
    return clearTimer;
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
    dragZone: {
      width: '100%',
      maxWidth: 420,
    },
    banner: {
      width: '100%',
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
            { translateY: Animated.add(anim.interpolate({ inputRange: [0, 1], outputRange: [-80, 0] }), drag) },
            { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
          ],
        },
      ]}
    >
      <View style={styles.dragZone} {...pan.panHandlers}>
        <Pressable style={({ pressed }) => [styles.banner, pressed && { opacity: 0.85 }]} onPress={open}>
          <View style={styles.iconBubble}>
            <Ionicons name={celebration.icon as any} size={24} color={celebration.color} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{celebration.title}</Text>
            {!!celebration.subtitle && <Text style={styles.subtitle}>{celebration.subtitle}</Text>}
          </View>
        </Pressable>
      </View>
    </Animated.View>
  );
}
