// app/achievements.tsx
// Accomplissements : badges obtenus (en couleur, avec leur date) et à obtenir (grisés),
// les badges secrets restant "???" tant qu'ils ne sont pas débloqués. En tête : série
// de jours, gels de série en réserve et objectif du jour.
// Ouvert depuis le bandeau d'un badge (?highlight=id1,id2), les badges qu'on vient d'avoir
// sont mis en avant : petit rebond, contour qui pulse dans leur couleur, pastille "Nouveau".
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Animated, Easing } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import BackButton from '../components/BackButton';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { StatsTracker, Engagement, EMPTY_ENGAGEMENT } from '../lib/statsTracker';
import { ACHIEVEMENTS, Achievement } from '../utils/achievements';
import { MAX_STREAK_FREEZES, FREEZE_EVERY_DAYS, GOAL_ALL_DUE } from '../utils/engagement';

// Couleurs hardcodées — module level (iOS safe)
const staticStyles = StyleSheet.create({
  flame: { color: '#FF9500' },
  freeze: { color: '#38BDF8' },
  goal: { color: '#10B981' },
});

// Mise en avant des badges qu'on vient d'avoir (BadgeHighlight) — module level (iOS safe)
const highlightStyles = StyleSheet.create({
  highlightWrap: {
    width: '47%',
    flexGrow: 1,
  },
  highlightRing: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 16,
    borderWidth: 2.5,
  },
  newChip: {
    position: 'absolute',
    top: -8,
    right: 10,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  newChipText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
});

/**
 * Mise en avant d'un badge qu'on vient d'obtenir. Démarre quand `active` passe à true
 * (le badge n'est affiché obtenu qu'une fois les stats chargées). Tout tourne sur le
 * pilote natif : échelle du badge et opacité d'un contour posé par-dessus.
 */
function BadgeHighlight({ color, active, delay, children }: {
  color: string;
  active: boolean;
  delay: number;
  children: React.ReactNode;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const glow = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) return;
    const pulse = Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0.35, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]);
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, { toValue: 1.07, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.spring(scale, { toValue: 1, tension: 140, friction: 5, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.loop(pulse, { iterations: 3 }),
          // Reste allumé ensuite : on voit encore lesquels sont nouveaux en faisant défiler.
          Animated.timing(glow, { toValue: 1, duration: 300, useNativeDriver: true }),
        ]),
      ]),
    ]);
    anim.start();
    return () => anim.stop();
  }, [active]);

  return (
    <Animated.View style={[highlightStyles.highlightWrap, { transform: [{ scale }] }]}>
      {children}
      <Animated.View
        pointerEvents="none"
        style={[highlightStyles.highlightRing, { borderColor: color, backgroundColor: `${color}10`, opacity: glow }]}
      />
      <Animated.View pointerEvents="none" style={[highlightStyles.newChip, { backgroundColor: color, opacity: glow }]}>
        <Text style={highlightStyles.newChipText}>Nouveau</Text>
      </Animated.View>
    </Animated.View>
  );
}

export default function Achievements() {
  const router = useRouter();
  const { highlight } = useLocalSearchParams<{ highlight?: string }>();
  const highlighted = useMemo(
    () => (typeof highlight === 'string' ? highlight.split(',').filter(Boolean) : []),
    [highlight]
  );
  const { user } = useAuth();
  const { theme } = useTheme();
  const [engagement, setEngagement] = useState<Engagement>(EMPTY_ENGAGEMENT);

  useFocusEffect(
    useCallback(() => {
      if (user) StatsTracker.getEngagement(user.id).then(setEngagement);
    }, [user])
  );

  const unlocked = engagement.achievements;
  const unlockedCount = ACHIEVEMENTS.filter(a => unlocked[a.id]).length;
  // Obtenus d'abord (du plus récent au plus ancien), puis à obtenir, secrets en dernier
  const sorted = [...ACHIEVEMENTS].sort((a, b) => {
    const da = unlocked[a.id];
    const db = unlocked[b.id];
    if (da && db) return db.localeCompare(da);
    if (da || db) return da ? -1 : 1;
    return Number(!!a.secret) - Number(!!b.secret);
  });

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.background,
      alignItems: 'center',
    },
    mainContent: {
      flex: 1,
      width: '100%',
      maxWidth: 500,
    },
    headerRow: {
      flexDirection: 'row',
      // flex-start : titre + sous-titre sont plus hauts que le bouton retour ; centrés,
      // ils le faisaient descendre de quelques px par rapport aux autres écrans.
      alignItems: 'flex-start',
      paddingHorizontal: 20,
      paddingTop: 20,
      paddingBottom: 10,
    },
    titleContainer: {
      flex: 1,
      alignItems: 'center',
      marginRight: 48,
    },
    title: {
      fontSize: 26,
      fontWeight: '700',
      color: theme.text,
      letterSpacing: -0.5,
    },
    subtitle: {
      fontSize: 14,
      color: theme.textSecondary,
      marginTop: 4,
    },
    scroll: {
      padding: 20,
      paddingBottom: 40,
    },
    summaryRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 12,
    },
    summaryTile: {
      flex: 1,
      backgroundColor: theme.surface,
      borderRadius: 14,
      paddingVertical: 14,
      alignItems: 'center',
      gap: 4,
    },
    summaryValue: {
      fontSize: 20,
      fontWeight: '800',
      color: theme.text,
    },
    summaryLabel: {
      fontSize: 12,
      color: theme.textSecondary,
      textAlign: 'center',
    },
    freezeNote: {
      fontSize: 13,
      lineHeight: 19,
      color: theme.textSecondary,
      textAlign: 'center',
      marginBottom: 24,
      paddingHorizontal: 10,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    badge: {
      width: '47%',
      flexGrow: 1,
      backgroundColor: theme.surface,
      borderRadius: 16,
      padding: 14,
      alignItems: 'center',
      borderWidth: 2,
      borderColor: 'transparent',
    },
    badgeLocked: {
      opacity: 0.55,
    },
    // Dans BadgeHighlight, c'est l'enveloppe qui prend la place du badge dans la grille.
    badgeInHighlight: {
      width: '100%',
      flexGrow: 0,
    },
    iconCircle: {
      width: 56,
      height: 56,
      borderRadius: 28,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 10,
    },
    badgeTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: theme.text,
      textAlign: 'center',
    },
    badgeDescription: {
      fontSize: 12,
      lineHeight: 16,
      color: theme.textSecondary,
      textAlign: 'center',
      marginTop: 4,
    },
    badgeDate: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 6,
    },
  });

  const renderBadge = (achievement: Achievement) => {
    const date = unlocked[achievement.id];
    const hidden = achievement.secret && !date;
    const color = date ? achievement.color : theme.textMuted;
    const rank = highlighted.indexOf(achievement.id);
    const badge = (
      <View
        key={achievement.id}
        style={[
          styles.badge,
          date ? { borderColor: `${achievement.color}55` } : styles.badgeLocked,
          rank >= 0 && styles.badgeInHighlight,
        ]}
      >
        <View style={[styles.iconCircle, { backgroundColor: `${color}22` }]}>
          <Ionicons name={(hidden ? 'help' : date ? achievement.icon : 'lock-closed') as any} size={26} color={color} />
        </View>
        <Text style={styles.badgeTitle}>{hidden ? '???' : achievement.title}</Text>
        <Text style={styles.badgeDescription}>{hidden ? 'Badge secret' : achievement.description}</Text>
        {date && (
          <Text style={styles.badgeDate}>
            {new Date(date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
          </Text>
        )}
      </View>
    );
    if (rank < 0) return badge;
    return (
      // Un léger décalage entre plusieurs badges nouveaux : ils s'allument l'un après l'autre.
      <BadgeHighlight key={achievement.id} color={achievement.color} active={!!date} delay={250 + rank * 180}>
        {badge}
      </BadgeHighlight>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.mainContent}>
        <View style={styles.headerRow}>
          <BackButton onPress={() => router.back()} />
          <View style={styles.titleContainer}>
            <Text style={styles.title}>Accomplissements</Text>
            <Text style={styles.subtitle}>
              {unlockedCount} / {ACHIEVEMENTS.length} badges obtenus
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.summaryRow}>
            <View style={styles.summaryTile}>
              <Ionicons name="flame" size={22} style={staticStyles.flame} />
              <Text style={styles.summaryValue}>{engagement.streak}</Text>
              <Text style={styles.summaryLabel}>jour{engagement.streak > 1 ? 's' : ''} de série</Text>
            </View>
            <View style={styles.summaryTile}>
              <Ionicons name="snow" size={22} style={staticStyles.freeze} />
              <Text style={styles.summaryValue}>{engagement.freezes}/{MAX_STREAK_FREEZES}</Text>
              <Text style={styles.summaryLabel}>gels de série</Text>
            </View>
            <View style={styles.summaryTile}>
              <Ionicons name="checkmark-circle" size={22} style={staticStyles.goal} />
              {/* Ici le nombre de cartes encore dues n'est pas connu : pour "finir mes cartes", juste les révisées */}
              <Text style={styles.summaryValue}>
                {engagement.dailyGoal === GOAL_ALL_DUE ? engagement.todayCount : `${engagement.todayCount}/${engagement.dailyGoal}`}
              </Text>
              <Text style={styles.summaryLabel}>
                {engagement.dailyGoal === GOAL_ALL_DUE ? 'révisées (objectif : tout finir)' : 'objectif du jour'}
              </Text>
            </View>
          </View>
          <Text style={styles.freezeNote}>
            Un gel de série est gagné tous les {FREEZE_EVERY_DAYS} jours d'affilée ({MAX_STREAK_FREEZES} au maximum).
            Si tu oublies de réviser un jour, il est utilisé tout seul et ta série continue.
          </Text>

          <View style={styles.grid}>{sorted.map(renderBadge)}</View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
