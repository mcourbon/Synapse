// components/DailyGoalRing.tsx
// En-tête de l'accueil : anneau de l'objectif du jour (se remplit à chaque réponse,
// devient vert une fois atteint), série de jours et gels de série en réserve.
import { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing, Pressable } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING_SIZE = 44;
const STROKE = 5;
const RADIUS = (RING_SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

// Couleurs hardcodées — module level (iOS safe)
const staticStyles = StyleSheet.create({
  flame: { color: '#FF9500' },
  freeze: { color: '#38BDF8' },
});

export const GOAL_DONE_COLOR = '#10B981';

interface DailyGoalRingProps {
  count: number;
  /** Nombre visé (pour l'objectif "finir mes cartes" : révisées + encore dues). */
  goal: number;
  /** Atteint ? Fourni par l'appelant : avec "finir mes cartes", count >= goal ne suffit pas à le dire. */
  done?: boolean;
  streak: number;
  freezes: number;
  onPress?: () => void;
}

export default function DailyGoalRing({ count, goal, done: doneProp, streak, freezes, onPress }: DailyGoalRingProps) {
  const { theme } = useTheme();
  const progress = useRef(new Animated.Value(0)).current;
  const done = doneProp ?? count >= goal;
  const ratio = done ? 1 : Math.min(1, goal > 0 ? count / goal : 0);

  useEffect(() => {
    Animated.timing(progress, {
      toValue: ratio,
      duration: 600,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // strokeDashoffset (SVG) : pas de driver natif
    }).start();
  }, [ratio]);

  const styles = StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: theme.surface,
      borderRadius: 24,
      paddingLeft: 4,
      paddingRight: 14,
      height: 52,
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 3,
    },
    ringCenter: {
      position: 'absolute',
      width: RING_SIZE,
      height: RING_SIZE,
      justifyContent: 'center',
      alignItems: 'center',
    },
    countText: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
      fontVariant: ['tabular-nums'],
    },
    goalLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.textSecondary,
    },
    streakRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      marginTop: 1,
    },
    streakText: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
      marginRight: 6,
    },
  });

  const dashOffset = progress.interpolate({ inputRange: [0, 1], outputRange: [CIRCUMFERENCE, 0] });

  return (
    <Pressable style={styles.container} onPress={onPress} hitSlop={6}>
      <View style={{ width: RING_SIZE, height: RING_SIZE }}>
        <Svg width={RING_SIZE} height={RING_SIZE} style={{ transform: [{ rotate: '-90deg' }] }}>
          <Circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RADIUS} stroke={theme.border} strokeWidth={STROKE} fill="none" />
          <AnimatedCircle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RADIUS}
            stroke={done ? GOAL_DONE_COLOR : theme.primary}
            strokeWidth={STROKE}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
          />
        </Svg>
        <View style={styles.ringCenter}>
          {done ? (
            <Ionicons name="checkmark" size={20} color={GOAL_DONE_COLOR} />
          ) : (
            <Text style={styles.countText}>{count}</Text>
          )}
        </View>
      </View>
      <View>
        <Text style={styles.goalLabel}>
          {done ? 'Objectif atteint' : `Objectif ${count}/${goal}`}
        </Text>
        <View style={styles.streakRow}>
          <Ionicons name="flame" size={14} style={staticStyles.flame} />
          <Text style={styles.streakText}>
            {streak} jour{streak > 1 ? 's' : ''}
          </Text>
          {freezes > 0 && (
            <>
              <Ionicons name="snow" size={13} style={staticStyles.freeze} />
              <Text style={styles.streakText}>{freezes}</Text>
            </>
          )}
        </View>
      </View>
    </Pressable>
  );
}
