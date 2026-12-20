import { View, Text, StyleSheet, Pressable, Alert, Animated, Modal, ActivityIndicator, Easing, BackHandler, useWindowDimensions, ScrollView, AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { logError } from '../lib/logger';
import { Card } from '../types/database';
import { useAuth } from '../contexts/AuthContext';
import AddCardModal from '../components/AddCardModal';
import Toast from '../components/Toast';
import { useTheme } from '../contexts/ThemeContext';
import { useStats } from '../contexts/StatsContext';
import { useFocusEffect } from '@react-navigation/native';
import React from 'react';
import { scheduleNext, isDue, getCardMastery, difficultyToEasePercent, ReviewResponse } from '../utils/fsrs';
import { StatsTracker } from '../lib/statsTracker';
import { isFiche, ficheSteps, cardTitle } from '../utils/fiche';
import StreakFlame, { isComboMilestone, comboColor } from '../components/StreakFlame';
import ProfessionalProgressCircle from '../components/ProfessionalProgressCircle';
import AnimatedSuccessIcon from '../components/AnimatedSuccessIcon';
import SwipeableCard, { useCardSwipe, SwipeDirection } from '../components/SwipeableCard';
import AnswerButtons from '../components/AnswerButtons';
import UndoButton from '../components/UndoButton';
import SessionSummary, { SessionResults, endSessionMessage, startSummaryAnimation } from '../components/SessionSummary';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DailyGoalRing, { GOAL_DONE_COLOR } from '../components/DailyGoalRing';
import CelebrationBanner, { Celebration, useCelebrations } from '../components/CelebrationBanner';
import ReviewPop, { Pop } from '../components/ReviewPop';
import InfoModal from '../components/InfoModal';
import { Engagement, EMPTY_ENGAGEMENT, ReviewOutcome } from '../lib/statsTracker';
import { scheduleStreakReminders } from '../lib/streakReminder';
import { loadBonusIds, saveBonusIds } from '../lib/goalBonus';
import { updateWidget } from '../lib/widget';
import type { WidgetSnapshot } from '../utils/widgetState';
import { toLocalDateKey } from '../utils/date';
import {
  enqueueReview, flushOutbox, pendingReviews, applyPending, pendingToday, subscribePendingCount,
  saveCardsCache, loadCardsCache, isNetworkError,
} from '../lib/offline';
import { masteryLevelUp, reviewForecast, ReviewForecast, goalTarget, isGoalReached, GOAL_ALL_DUE, selectDueCards, isNewCard, NO_NEW_CARDS_LIMIT } from '../utils/engagement';
import { Achievement } from '../utils/achievements';
import { MASTERY_COLORS, MASTERY_LABELS } from '../utils/cardMastery';
import { hapticSuccess, hapticTick } from '../utils/haptics';
import { assignDirections, questionText, answerText, expandDirections, hasReverseColumns, reviewStorage } from '../utils/direction';
import { isGuestMode } from '../lib/guestMode';
import RichText from '../components/RichText';
import SpeakButton, { speakAnswerStyle } from '../components/SpeakButton';
import { speechLangFor } from '../utils/speech';
import { stripRichText } from '../utils/richText';
import CardImage from '../components/CardImage';

/** Progression des cartes pendant une session (paliers franchis). */
interface SessionProgress {
  progressed: number;
  mastered: number;
}

/** Collection proposée dans le choix "quoi réviser" de l'accueil. */
interface DeckOption {
  id: string;
  name: string;
  color?: string | null;
  due: number;
}

const SCOPE_STORAGE_KEY = 'reviewScopeDeckId';
const FREEZE_COLOR = '#38BDF8';

// Couleurs hardcodées — module level (iOS safe, jamais dans StyleSheet inside component)
interface PendingAnswer {
  persist: () => void;
  // État de la session juste avant la réponse, rétabli par "Annuler"
  previous: {
    queue: Card[];
    index: number;
    streak: number;
    results: SessionResults;
    todayCount: number;
    dueRemaining: number;
    newToday: number;
    progress: SessionProgress;
    bestCombo: number;
  };
}

const staticStyles = StyleSheet.create({
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
  },
  pendingText: { fontSize: 13, fontWeight: '600' },
  endSessionOverlayLight: { backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  endSessionOverlayDark: { backgroundColor: 'rgba(0, 0, 0, 0.8)' },
  endSessionButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  scopeBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
});

/** Annonces à faire après l'enregistrement d'une réponse (badges, gels de série). */
function outcomeCelebrations(outcome: ReviewOutcome): Celebration[] {
  const items: Celebration[] = [];
  if (outcome.frozenDays.length > 0) {
    const n = outcome.frozenDays.length;
    items.push({
      title: 'Série sauvée !',
      subtitle: `Un gel de série a couvert ${n > 1 ? `${n} jours manqués` : 'le jour manqué'} : ${outcome.streak} jours d'affilée.`,
      icon: 'snow',
      color: FREEZE_COLOR,
    });
  }
  if (outcome.earnedFreeze) {
    items.push({
      title: 'Gel de série gagné',
      subtitle: `${outcome.streak} jours d'affilée : un jour manqué te sera pardonné.`,
      icon: 'snow',
      color: FREEZE_COLOR,
    });
  }
  return [...items, ...achievementCelebrations(outcome.unlocked)];
}

function achievementCelebrations(unlocked: Achievement[]): Celebration[] {
  return unlocked.map(a => ({
    title: `Badge débloqué : ${a.title}`,
    subtitle: a.description,
    icon: a.icon,
    color: a.color,
    achievementId: a.id,
  }));
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? 's' : ''}`;
}

export default function Home() {
  const router = useRouter();
  const { user } = useAuth();
  const { theme, isDark } = useTheme();
  const { refreshStats, stats } = useStats();

  // ---- Écran d'accueil ----
  const [homeCard, setHomeCard] = useState<Card | null>(null);
  const [showQuickAddModal, setShowQuickAddModal] = useState(false);
  const [cardAddedToast, setCardAddedToast] = useState(false);
  const hideCardAddedToast = React.useCallback(() => setCardAddedToast(false), []);
  const [totalCardsCount, setTotalCardsCount] = useState<number>(0);
  // Cartes dues dans le périmètre choisi (toutes les collections, ou une seule)
  const [scopedDueCount, setScopedDueCount] = useState(0);
  // Cartes dues ailleurs quand une seule collection est choisie
  const [otherDecksDue, setOtherDecksDue] = useState(0);
  const [forecast, setForecast] = useState<ReviewForecast>({ tomorrow: 0, next: null });

  // ---- Quoi réviser : toutes les collections (null) ou une seule ----
  const [scopeDeckId, setScopeDeckId] = useState<string | null>(null);
  const [scopeLoaded, setScopeLoaded] = useState(false);
  const [deckOptions, setDeckOptions] = useState<DeckOption[]>([]);
  const [showScopePicker, setShowScopePicker] = useState(false);
  const scopeName = scopeDeckId ? deckOptions.find(d => d.id === scopeDeckId)?.name ?? null : null;

  // ---- Objectif du jour, série, célébrations ----
  const [engagement, setEngagement] = useState<Engagement>(EMPTY_ENGAGEMENT);
  const celebrations = useCelebrations();
  const [pop, setPop] = useState<Pop | null>(null);
  const [sessionProgress, setSessionProgress] = useState<SessionProgress>({ progressed: 0, mastered: 0 });
  const [bestCombo, setBestCombo] = useState(0);

  // ---- Mode accueil <-> révision ----
  // Anciennement une vraie navigation vers /review/global (presentation: 'modal').
  // Le passage entre les deux se fait maintenant SUR LE MÊME ÉCRAN, sans jamais
  // pousser de route : plus de transition native (modal ou push) à combattre, donc
  // plus de flash noir ni de glissement parasite au tap sur la tinycard — la carte
  // qui s'affiche est littéralement le même composant, on anime juste sa forme et
  // le chrome autour. Voir git history pour tout ce qui a été tenté côté navigation
  // native avant ce choix (fade, slide_from_bottom, animation: 'none', retrait du
  // modal — rien n'a marché, la seule vraie solution était de ne plus naviguer).
  const [mode, setMode] = useState<'home' | 'review'>('home');
  const transitionAnim = useRef(new Animated.Value(0)).current; // 0 = look accueil, 1 = look révision

  // ---- Session de révision (fusionné depuis l'ex app/review/global.tsx) ----
  const [dueCards, setDueCards] = useState<Card[]>([]);
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  // Fiches (cartes sans verso) : nombre de lignes déjà dévoilées, la 1re (titre) d'office.
  const [revealedSteps, setRevealedSteps] = useState(1);
  const [showEndSessionModal, setShowEndSessionModal] = useState(false);
  // Résumé de fin de session : 1re réponse de chaque carte, et durée totale.
  const [sessionResults, setSessionResults] = useState<SessionResults>({});
  const [sessionDuration, setSessionDuration] = useState(0);
  const sessionStartRef = useRef(Date.now());
  const [streak, setStreak] = useState(0);
  const [cardStartTime, setCardStartTime] = useState<Date>(new Date());
  const answeringRef = useRef(false);
  const ficheScrollRef = useRef<ScrollView>(null);
  // Les écritures (carte + user_stats) partent en arrière-plan pour enchaîner les
  // cartes sans attendre le réseau, mais restent sérialisées : StatsTracker fait un
  // lire-modifier-écrire sur user_stats, deux réponses en parallèle perdraient des
  // compteurs. Tout ce qui relit les données (stats, tinycard) attend cette file.
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Dernière réponse, pas encore écrite en base : "Annuler" n'a donc rien à défaire
  // côté serveur (FSRS de la carte, compteurs user_stats). Elle part dans la file
  // d'écriture à la réponse suivante, en fin de session ou en quittant la révision.
  const pendingAnswerRef = useRef<PendingAnswer | null>(null);
  // Nouvelles cartes révisées en bonus aujourd'hui, hors objectif (cf. lib/goalBonus.ts)
  const bonusIdsRef = useRef<Set<string>>(new Set());
  // Colonnes rev_* présentes : chaque sens a son planning (sinon sens tiré au hasard)
  const separateDirectionsRef = useRef(false);
  const [canUndo, setCanUndo] = useState(false);

  const fadeAnimation = useRef(new Animated.Value(0)).current;
  const scaleAnimation = useRef(new Animated.Value(1)).current;
  const circleProgressAnimation = useRef(new Animated.Value(0)).current;
  const checkScaleAnimation = useRef(new Animated.Value(0)).current;
  const modalBackgroundAnimation = useRef(new Animated.Value(0)).current;
  const modalScaleAnimation = useRef(new Animated.Value(0.8)).current;
  const summaryAnimation = useRef(new Animated.Value(0)).current;

  // Espacements verticaux dérivés de la hauteur d'écran plutôt que des px fixes —
  // sinon la zone réservée en bas pour les boutons de difficulté (ex: 220px en dur)
  // ou le point de départ de la tapZone/welcomeOverlay (ex: top:100 en dur) mangent
  // une part disproportionnée de l'écran sur un petit tel (iPhone SE, Android
  // compact) et laissent un vide exagéré sur un grand écran. Bornes min/max pour
  // rester raisonnable aux deux extrêmes ; les valeurs par défaut (100 / 220) sont
  // calées pour tomber ~pareil sur un gabarit "normal" (~850dp de haut), donc pas
  // de changement visible sur les tels déjà testés.
  const { height: screenHeight } = useWindowDimensions();
  const topOffset = Math.round(Math.min(120, Math.max(80, screenHeight * 0.115)));
  const difficultyReserve = Math.round(Math.min(260, Math.max(190, screenHeight * 0.26)));

  // Hauteur max de la carte, même logique bornée (min/max dérivés de l'écran) que
  // topOffset/difficultyReserve ci-dessus — au-delà, le texte recto/verso défile en
  // interne (ScrollView) plutôt que de pousser la carte plus haut que l'espace
  // disponible (ce qui la faisait déborder par-dessus le header ou les boutons de
  // difficulté sur les cartes à texte long, ~300 caractères).
  const cardMaxHeight = Math.round(Math.min(420, Math.max(280, screenHeight * 0.45)));
  const cardContentPadding = 24 * 2; // cardContent.padding, haut + bas
  const cardSeparatorSpace = 2 + 20 * 2; // separator.height + marginVertical haut/bas
  const cardTextMaxHeightFull = cardMaxHeight - cardContentPadding;
  const cardTextMaxHeightSplit = Math.round((cardMaxHeight - cardContentPadding - cardSeparatorSpace) / 2);
  const ficheHintSpace = 12 + 18; // ficheHint.marginTop + une ligne de texte

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.background,
    },
    mainContent: {
      flex: 1,
      width: '100%',
      maxWidth: 500,
      alignSelf: 'center',
      position: 'relative',
    },
    topBar: {
      position: 'absolute',
      top: 0,
      width: '100%',
      paddingHorizontal: 20,
      marginTop: 20,
      flexDirection: 'row',
      justifyContent: 'space-between',
      zIndex: 10,
    },
    iconButton: {
      width: 48,
      height: 48,
      borderRadius: 12,
      backgroundColor: `${theme.surface}dd`,
      justifyContent: 'center',
      alignItems: 'center',
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 3.84,
      elevation: 5,
    },
    iconLayer: {
      justifyContent: 'center',
      alignItems: 'center',
    },
    headerCenter: {
      flex: 1,
      alignItems: 'center',
      marginHorizontal: 12,
    },
    tapZone: {
      // Toute cette zone (sous la topBar, jusqu'en bas) retourne la carte au tap —
      // pas seulement la carte elle-même : le centre, les côtés, le dessous, tout
      // déclenche la même action, en accueil comme en révision.
      position: 'absolute',
      top: topOffset,
      left: 0,
      right: 0,
      bottom: 0,
    },
    cardZone: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 20,
    },
    cardScaleWrapper: {
      width: '90%',
      maxWidth: 380,
    },
    card: {
      backgroundColor: theme.surface,
      borderRadius: 20,
      maxHeight: cardMaxHeight,
      justifyContent: 'center',
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.2,
      shadowRadius: 16,
      elevation: 12,
      overflow: 'hidden',
    },
    cardContent: {
      padding: 24,
    },
    // Bornent la hauteur du texte recto/verso : tant que ça tient, ScrollView se
    // comporte comme un simple conteneur (contentContainerStyle centre le texte
    // verticalement comme avant) ; au-delà, ça défile au lieu de déborder de la
    // carte. "Full" = recto seul (réponse pas encore révélée), "Split" = recto et
    // verso une fois la réponse révélée, chacun sa moitié du budget vertical.
    textScrollFull: {
      alignSelf: 'stretch',
      maxHeight: cardTextMaxHeightFull,
    },
    textScrollSplit: {
      alignSelf: 'stretch',
      maxHeight: cardTextMaxHeightSplit,
    },
    textScrollContent: {
      flexGrow: 1,
      justifyContent: 'center',
    },
    // Fiche : place gardée sous les lignes pour l'indication "Touchez pour la suite".
    textScrollFiche: {
      alignSelf: 'stretch',
      maxHeight: cardTextMaxHeightFull - ficheHintSpace,
    },
    ficheLine: {
      fontSize: 17,
      lineHeight: 24,
      color: theme.text,
      textAlign: 'center',
      marginTop: 14,
    },
    ficheHint: {
      fontSize: 12,
      color: theme.textSecondary,
      textAlign: 'center',
      marginTop: 12,
    },
    separator: {
      height: 2,
      backgroundColor: theme.border,
      marginVertical: 20,
      borderRadius: 1,
      alignSelf: 'stretch',
    },
    cardText: {
      fontSize: 20,
      fontWeight: '600',
      lineHeight: 27,
      textAlign: 'center',
      color: theme.text,
    },
    cardStatsContainer: {
      marginTop: 16,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    cardStatsText: {
      fontSize: 12,
      color: theme.textSecondary,
      textAlign: 'center',
    },
    welcomeOverlay: {
      position: 'absolute',
      top: topOffset,
      left: 20,
      right: 20,
      alignItems: 'center',
    },
    welcomeText: {
      fontSize: 20,
      fontWeight: 'bold',
      color: theme.text,
      textAlign: 'center',
      backgroundColor: `${theme.surface}f2`,
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderRadius: 16,
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 3,
      marginHorizontal: 20,
      overflow: 'hidden',
    },
    reviewTitleText: {
      fontSize: 16,
      fontWeight: '700',
      color: theme.text,
      backgroundColor: theme.surface,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 20,
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 3,
      textAlign: 'center',
      overflow: 'hidden',
    },
    reviewCounterText: {
      fontSize: 12,
      color: theme.textSecondary,
      backgroundColor: theme.surface,
      paddingHorizontal: 12,
      paddingVertical: 4,
      borderRadius: 12,
      marginTop: 6,
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.1,
      shadowRadius: 2,
      elevation: 2,
      overflow: 'hidden',
    },
    difficultyContainer: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      paddingHorizontal: 20,
      paddingVertical: 24,
      alignSelf: 'center',
      maxWidth: 500,
      width: '100%',
    },
    fab: {
      position: 'absolute',
      bottom: 30,
      right: 30,
      width: 56,
      height: 56,
      borderRadius: 16,
      backgroundColor: theme.primary,
      justifyContent: 'center',
      alignItems: 'center',
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 4.65,
      elevation: 8,
    },
    loadingText: {
      textAlign: 'center',
      fontSize: 18,
      color: theme.textSecondary,
    },
    endSessionOverlay: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 20,
    },
    endSessionModal: {
      backgroundColor: theme.surface,
      borderRadius: 24,
      padding: 32,
      width: '100%',
      maxWidth: 360,
      alignItems: 'center',
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.25,
      shadowRadius: 20,
      elevation: 16,
    },
    iconContainer: {
      marginBottom: 24,
      padding: 8,
    },
    progressCircleContainer: {
      width: 100,
      height: 100,
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
    },
    endSessionTitle: {
      fontSize: 28,
      fontWeight: 'bold',
      color: theme.text,
      textAlign: 'center',
      marginBottom: 8,
    },
    endSessionSubtitle: {
      fontSize: 18,
      fontWeight: '600',
      color: theme.textSecondary,
      textAlign: 'center',
      marginBottom: 12,
    },
    endSessionMessage: {
      fontSize: 15,
      color: theme.textSecondary,
      textAlign: 'center',
      lineHeight: 22,
      marginBottom: 20,
      paddingHorizontal: 16,
    },
    endSessionButton: {
      backgroundColor: theme.primary,
      paddingVertical: 16,
      paddingHorizontal: 32,
      borderRadius: 12,
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 6,
    },
    // Calque de l'accueil dans la zone centrale de la topBar (anneau de l'objectif)
    centerHomeLayer: {
      position: 'absolute',
      top: -2,
      left: 0,
      right: 0,
      alignItems: 'center',
    },
    homeSubtitle: {
      fontSize: 14,
      lineHeight: 20,
      color: theme.textSecondary,
      textAlign: 'center',
      marginTop: 10,
    },
    doneIcon: {
      alignSelf: 'center',
      marginBottom: 10,
    },
    popWrapper: {
      position: 'absolute',
      top: topOffset + 28,
      left: 0,
      right: 0,
      alignItems: 'center',
      zIndex: 20,
    },
    scopePillWrapper: {
      position: 'absolute',
      bottom: 104,
      left: 20,
      right: 20,
      alignItems: 'center',
    },
    scopePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      maxWidth: '100%',
      backgroundColor: theme.surface,
      borderRadius: 22,
      paddingVertical: 10,
      paddingHorizontal: 16,
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.12,
      shadowRadius: 4,
      elevation: 3,
    },
    scopePillText: {
      fontSize: 14,
      fontWeight: '600',
      color: theme.text,
      flexShrink: 1,
    },
    scopeBadge: {
      minWidth: 22,
      paddingHorizontal: 6,
      height: 22,
      borderRadius: 11,
      backgroundColor: theme.primary,
      justifyContent: 'center',
      alignItems: 'center',
    },
    scopeList: {
      paddingHorizontal: 20,
      paddingBottom: 20,
      gap: 8,
    },
    scopeOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 14,
      paddingHorizontal: 16,
      borderRadius: 14,
      borderWidth: 2,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    scopeOptionActive: {
      borderColor: theme.primary,
      backgroundColor: `${theme.primary}14`,
    },
    scopeDot: {
      width: 12,
      height: 12,
      borderRadius: 6,
    },
    scopeOptionName: {
      flex: 1,
      fontSize: 15,
      fontWeight: '600',
      color: theme.text,
    },
    scopeOptionDue: {
      fontSize: 13,
      color: theme.textSecondary,
    },
    endSessionExtras: {
      alignSelf: 'stretch',
      gap: 8,
      marginBottom: 24,
      marginTop: -12,
    },
    endSessionExtraRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: theme.background,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
    },
    endSessionExtraText: {
      flex: 1,
      fontSize: 14,
      fontWeight: '600',
      color: theme.text,
    },
  });

  // Périmètre de révision choisi la dernière fois (par utilisateur, sur cet appareil)
  useEffect(() => {
    if (!user) return;
    AsyncStorage.getItem(`${SCOPE_STORAGE_KEY}:${user.id}`)
      .then(value => setScopeDeckId(value || null))
      .finally(() => setScopeLoaded(true));
  }, [user]);

  useFocusEffect(
    React.useCallback(() => {
      if (user && scopeLoaded) {
        updateHomeScreenCard();
      }
    }, [user, scopeLoaded, scopeDeckId])
  );

  // Badges "permanents" (collections créées, cartes maîtrisées), vérifiés quand les
  // stats du profil changent — pas à chaque réponse.
  useEffect(() => {
    if (!user || (stats.totalDecks === 0 && stats.cardsMastered === 0)) return;
    StatsTracker.checkAchievements(user.id, { decksCount: stats.totalDecks, masteredCards: stats.cardsMastered })
      .then(unlocked => celebrations.push(...achievementCelebrations(unlocked)));
  }, [user, stats.totalDecks, stats.cardsMastered]);

  const chooseScope = (deckId: string | null) => {
    setShowScopePicker(false);
    if (!user || deckId === scopeDeckId) return;
    setScopeDeckId(deckId);
    const key = `${SCOPE_STORAGE_KEY}:${user.id}`;
    (deckId ? AsyncStorage.setItem(key, deckId) : AsyncStorage.removeItem(key)).catch(() => {});
    // updateHomeScreenCard est relancé par useFocusEffect (dépend de scopeDeckId)
  };

  // Bouton retour matériel Android : en révision, on revient à l'accueil plutôt que
  // de quitter l'app (il n'y a pas de route empilée à dépiler, tout se passe sur cet
  // écran). Ne s'active jamais hors du mode révision.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mode === 'review') {
        exitReview();
        return true;
      }
      return false;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Une seule lecture de toutes les cartes de l'utilisateur alimente l'accueil : la
  // tinycard (une carte due au hasard dans le périmètre choisi), les compteurs, le choix
  // des collections, les prévisions quand tout est révisé, et l'objectif du jour.
  async function updateHomeScreenCard() {
    if (!user) return;

    try {
      sendPendingReviews();
      const [allCards, storedEngagement, bonusIds, pending] = await Promise.all([
        fetchAllCards(), StatsTracker.getEngagement(user.id), loadBonusIds(user.id), pendingReviews(user.id),
      ]);
      bonusIdsRef.current = bonusIds;
      // Réponses du jour encore dans la boîte d'envoi : pas encore comptées côté serveur
      const waiting = pendingToday(pending);
      const nextEngagement = {
        ...storedEngagement,
        todayCount: storedEngagement.todayCount + waiting.reviews,
        newToday: storedEngagement.newToday + waiting.newCards,
      };
      // Cartes dues + nouvelles dans la limite du jour (toutes collections : objectif, rappels)
      // Toutes les cartes dues restent révisables (nouvelles comprises, sans limite)
      const pickDue = (cards: Card[]) => cards.filter(card => isDue(card.next_review));
      const due = pickDue(allCards);

      // Collections proposées : celles qui ont des cartes, avec leur nombre de cartes dues
      const options = new Map<string, DeckOption>();
      const byDeck = new Map<string, Card[]>();
      for (const card of allCards) {
        const deck = (card as any).decks;
        if (!options.has(card.deck_id)) {
          options.set(card.deck_id, { id: card.deck_id, name: deck?.name ?? 'Collection', color: deck?.color, due: 0 });
          byDeck.set(card.deck_id, []);
        }
        byDeck.get(card.deck_id)!.push(card);
      }
      for (const [deckId, cards] of byDeck) options.get(deckId)!.due = pickDue(cards).length;
      setDeckOptions([...options.values()].sort((a, b) => a.name.localeCompare(b.name)));

      // Collection choisie supprimée (ou vidée) entre-temps : retour à "toutes"
      let scope = scopeDeckId;
      if (scope && !options.has(scope)) {
        scope = null;
        setScopeDeckId(null);
        AsyncStorage.removeItem(`${SCOPE_STORAGE_KEY}:${user.id}`).catch(() => {});
      }

      const scopedDue = scope ? pickDue(byDeck.get(scope) || []) : due;
      const scopedAll = scope ? allCards.filter(card => card.deck_id === scope) : allCards;
      setTotalCardsCount(allCards.length);
      setScopedDueCount(scopedDue.length);
      setOtherDecksDue(due.length - scopedDue.length);
      setForecast(reviewForecast(scopedAll.map(card => card.next_review)));
      setHomeCard(scopedDue.length > 0 ? scopedDue[Math.floor(Math.random() * scopedDue.length)] : null);

      // Objectif "finir mes cartes" : cartes déjà vues dues + nouvelles dans la limite
      // du jour (toutes collections). Les nouvelles au-delà restent révisables, en bonus.
      const goalDue = selectDueCards(allCards, isDue, nextEngagement.newCardsPerDay, nextEngagement.newToday, bonusIds);
      const withDue = { ...nextEngagement, dueRemaining: goalDue.length };
      setEngagement(withDue);
      scheduleStreakReminders(withDue, due.length);

      // Widget Android : mêmes chiffres que l'accueil, recalculés ensuite selon l'heure
      updateWidget(widgetSnapshot(allCards, withDue, waiting.reviews > 0));
    } catch (err) {
      logError('Home.updateHomeScreenCard', err);
      setHomeCard(null); // En cas d'erreur, on n'affiche rien
    }
  }

  // Instantané du widget Android (lib/widget.ts) : chiffres de l'accueil, que le widget
  // recalcule ensuite selon l'heure (cartes qui deviennent dues, minuit).
  function widgetSnapshot(allCards: Card[], eng: Engagement, studiedNow: boolean): WidgetSnapshot {
    const today = toLocalDateKey();
    const due = allCards.filter(card => isDue(card.next_review));
    return {
      day: today,
      reviews: allCards.filter(card => !isNewCard(card) && card.next_review).map(card => String(card.next_review)),
      newCount: allCards.filter(card => isNewCard(card)).length,
      dailyGoal: eng.dailyGoal,
      newCardsPerDay: eng.newCardsPerDay,
      todayCount: eng.todayCount,
      newToday: eng.newToday,
      lastStudyDate: studiedNow ? today : eng.lastStudyDate,
      currentStreak: studiedNow && eng.lastStudyDate !== today ? eng.streak + 1 : eng.storedStreak,
      freezes: eng.freezes,
      // Widget "Question" : questions de cartes dues (texte brut, cartes classiques et
      // fiches), dans un ordre mélangé, 12 au plus
      questions: due
        .map(card => stripRichText(card.reversed ? questionText(card) : cardTitle(card)).replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .sort(() => Math.random() - 0.5)
        .slice(0, 12),
    };
  }

  /**
   * Remet le widget à jour sans toucher à l'écran. Appelé quand l'app passe en arrière-plan,
   * depuis n'importe quel écran : sinon le widget gardait les chiffres d'avant une révision
   * quittée en cours de route, ou d'avant des cartes ajoutées, jusqu'au retour sur l'accueil.
   */
  async function refreshWidgetSnapshot() {
    if (!user) return;
    try {
      const [allCards, stored, pending] = await Promise.all([
        fetchAllCards(), StatsTracker.getEngagement(user.id), pendingReviews(user.id),
      ]);
      const waiting = pendingToday(pending);
      updateWidget(widgetSnapshot(allCards, {
        ...stored,
        todayCount: stored.todayCount + waiting.reviews,
        newToday: stored.newToday + waiting.newCards,
      }, waiting.reviews > 0));
    } catch (err) {
      logError('Home.refreshWidgetSnapshot', err);
    }
  }

  // Toutes les cartes de l'utilisateur, avec le nom et la couleur de leur collection.
  async function fetchAllCards(): Promise<Card[]> {
    if (!user) return [];
    const { data, error } = await supabase
      .from('cards')
      .select(`
        *,
        decks!inner(*)
      `)
      .eq('decks.user_id', user.id)
      .order('created_at', { ascending: false });
    let cards: Card[];
    if (error) {
      logError('Home.fetchAllCards', error);
      if (!isNetworkError(error)) return [];
      cards = await loadCardsCache<Card>(user.id); // hors ligne : dernières cartes connues
    } else {
      cards = data || [];
      saveCardsCache(user.id, cards);
    }
    // Réponses pas encore envoyées : déjà appliquées à l'écran
    const withPending = applyPending(cards, await pendingReviews(user.id));
    // Collections "deux sens" : le sens inverse de chaque carte devient un élément à part,
    // avec son propre planning (utils/direction.ts). La carte reste une seule ligne en base.
    separateDirectionsRef.current = isGuestMode() || hasReverseColumns(withPending);
    if (!separateDirectionsRef.current) return withPending;
    return expandDirections(withPending, card => !!card.decks?.both_directions);
  }

  // Cartes dues du périmètre choisi, pour construire la file de la session.
  async function fetchScopedDueCards(): Promise<Card[]> {
    const due = (await fetchAllCards()).filter(card => isDue(card.next_review));
    return scopeDeckId ? due.filter(card => card.deck_id === scopeDeckId) : due;
  }

  // Envoie les réponses en attente (hors ligne) ; badges et gels gagnés annoncés à l'arrivée
  const sendPendingReviews = () => {
    if (!user) return;
    flushOutbox(user.id, outcome => celebrations.push(...outcomeCelebrations(outcome)));
  };

  // Nombre de réponses pas encore envoyées, affiché sous le message d'accueil
  const [pendingCount, setPendingCount] = useState(0);
  useEffect(() => subscribePendingCount(setPendingCount), []);

  // Retour dans l'app (réseau peut-être revenu) : on retente l'envoi.
  // Départ de l'app : la dernière réponse devient définitive (plus d'annulation possible
  // hors de l'app, et elle ne doit pas se perdre si Android tue l'app), puis le widget
  // est remis à jour. Via une ref : l'écouteur garde sinon les fonctions du premier rendu.
  const appStateRef = useRef<(state: string) => void>(() => {});
  appStateRef.current = state => {
    if (state === 'active') sendPendingReviews();
    if (state === 'background') {
      flushPendingAnswer();
      writeQueueRef.current.then(() => refreshWidgetSnapshot());
    }
  };
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => appStateRef.current(state));
    return () => subscription.remove();
  }, []);

  const openQuickAdd = () => {
    if (!user) {
      Alert.alert('Connexion requise', 'Vous devez être connecté pour ajouter des cartes');
      return;
    }
    setShowQuickAddModal(true);
  };

  const motivationalMessages = [
    "Prêt à apprendre quelque chose de nouveau ?",
    "Chaque carte révisée vous rapproche de vos objectifs !",
    "L'apprentissage est un voyage, pas une destination",
    "Votre cerveau est votre meilleur allié",
    "Aujourd'hui est le jour parfait pour réviser !",
    "La connaissance est le pouvoir le plus précieux",
    "Transformez vos minutes en moments d'apprentissage",
    "Chaque révision compte, continuez comme ça !",
    "Votre future version vous remerciera",
    "L'excellence est une habitude, pas un accident",
    "Apprenez aujourd'hui, brillez demain !",
    "Votre potentiel est illimité",
    "La répétition est la mère de l'apprentissage",
    "Investissez en vous, c'est le meilleur placement !",
    "Petit à petit, l'oiseau fait son nid",
    "Votre détermination vous mènera loin",
    "Chaque expert était autrefois un débutant",
    "L'apprentissage n'a pas d'âge limite",
    "Transformez votre curiosité en connaissance",
    "Vous êtes capable de plus que vous ne le pensez !"
  ];

  const getWelcomeMessage = () => {
    if (!user) return 'Bienvenue sur votre app de révision !';

    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 0);
    const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / (1000 * 60 * 60 * 24));
    const hourBlock = Math.floor(now.getHours() / 4);
    const index = (dayOfYear + hourBlock) % motivationalMessages.length;

    return motivationalMessages[index];
  };

  const allDone = !homeCard && totalCardsCount > 0;

  const getCardTextMessage = () => {
    // Cas 1: Il y a une carte à réviser
    if (homeCard) {
      // Fiche : sa 1re ligne, comme au début de la révision ; sens inverse : le verso
      return homeCard.reversed ? questionText(homeCard) : cardTitle(homeCard);
    }
    // Cas 2: Il n'y a pas de carte à réviser, mais l'utilisateur a déjà créé des cartes
    if (totalCardsCount > 0) {
      return scopeName ? 'Cette collection est à jour !' : "Tout est révisé pour aujourd'hui !";
    }
    // Cas 3: L'utilisateur n'a encore jamais créé de carte
    return "Commencez par créer votre première collection !";
  };

  // Ligne sous le texte de la tinycard : combien il en reste, ou quand ça reprend.
  const getCardSubtitle = (): string | null => {
    if (homeCard) {
      return scopedDueCount > 1 ? `${plural(scopedDueCount, 'carte')} à réviser` : null;
    }
    if (!allDone) return null;
    if (otherDecksDue > 0) return `${plural(otherDecksDue, 'carte')} à réviser dans tes autres collections`;
    if (forecast.tomorrow > 0) return `Demain : ${plural(forecast.tomorrow, 'carte')} à réviser`;
    if (forecast.next) {
      const date = forecast.next.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
      return `Prochaine révision : ${date}`;
    }
    return null;
  };

  // Petit rebond de la carte quand il n'y a rien à réviser (au lieu d'une alerte)
  const bounceCard = () => {
    hapticTick();
    scaleAnimation.setValue(0.94);
    Animated.spring(scaleAnimation, { toValue: 1, tension: 220, friction: 5, useNativeDriver: true }).start();
  };

  // ---- Transition accueil -> révision ----
  // La carte affichée montre déjà le texte de homeCard : comme cette carte devient
  // la première de la session (voir plus bas), son texte ne change pas au moment du
  // switch — inutile de le faire fondre, seuls le chrome autour (topBar, bandeau du
  // haut) et la forme/position de la carte s'animent.
  const handleHomeCardPress = async () => {
    if (!homeCard) {
      bounceCard();
      return;
    }
    const cards = await fetchScopedDueCards();
    if (cards.length === 0) {
      bounceCard();
      updateHomeScreenCard();
      return;
    }
    startReviewSession(cards);
  };

  const startReviewSession = (cards: Card[]) => {
    // Mélanger les cartes
    const shuffled = [...cards];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    // La carte déjà affichée sur l'accueil doit rester la première de la session
    // plutôt que de se retrouver à sa place aléatoire post-mélange.
    if (homeCard) {
      const idx = shuffled.findIndex(c => c.id === homeCard.id);
      if (idx > 0) {
        const [first] = shuffled.splice(idx, 1);
        shuffled.unshift(first);
      }
    }

    // Collections "deux sens" : chaque sens est déjà un élément à part (fetchAllCards).
    // Sans les colonnes rev_* : sens tiré au hasard, sauf la 1re carte déjà affichée à l'endroit.
    setDueCards(separateDirectionsRef.current
      ? shuffled
      : assignDirections(shuffled, card => !!card.decks?.both_directions, Math.random, !!homeCard));
    setCurrentCardIndex(0);
    setShowAnswer(false);
    setRevealedSteps(1);
    setSessionResults({});
    setSessionProgress({ progressed: 0, mastered: 0 });
    setBestCombo(0);
    setPop(null);
    sessionStartRef.current = Date.now();
    setStreak(0);
    setCardStartTime(new Date());
    pendingAnswerRef.current = null;
    setCanUndo(false);
    fadeAnimation.setValue(0);
    scaleAnimation.setValue(1);
    setMode('review');

    Animated.timing(transitionAnim, {
      toValue: 1,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // anime aussi top/bottom/borderWidth, pas juste transform/opacity
    }).start();
  };

  const exitReview = () => {
    flushPendingAnswer(); // révision quittée en cours de route
    Animated.timing(transitionAnim, {
      toValue: 0,
      duration: 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(() => {
      setMode('home');
      setDueCards([]);
      setCurrentCardIndex(0);
      setShowAnswer(false);
      setRevealedSteps(1);
      scaleAnimation.setValue(1);
      // Attendre les dernières réponses encore en cours d'écriture, sinon la
      // tinycard pourrait reproposer une carte qu'on vient juste de réviser.
      writeQueueRef.current.then(() => {
        updateHomeScreenCard();
      });
    });
  };

  const handleToggleAnswer = () => {
    if (mode !== 'review' || showAnswer || !currentCard) return;

    // Fiche : chaque tap dévoile la ligne suivante, jusqu'à la dernière.
    if (isFiche(currentCard)) {
      setRevealedSteps(prev => Math.min(prev + 1, ficheSteps(currentCard.front).length));
      return;
    }

    // Quand on révèle la réponse, on démarre le timer
    setCardStartTime(new Date());
    setShowAnswer(true);
    Animated.timing(fadeAnimation, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
  };

  // queueLength : longueur de la file APRÈS la réponse (une carte "à revoir" y est
  // rajoutée à la fin), le state dueCards n'étant pas encore à jour à ce moment-là.
  const goToNextCard = (queueLength: number) => {
    setCardStartTime(new Date()); // ⭐ RESET LE TIMER
    const nextIndex = currentCardIndex + 1;

    if (nextIndex >= queueLength) {
      // Session terminée - rafraîchir les stats une fois toutes les réponses écrites
      flushPendingAnswer();
      writeQueueRef.current.then(() => refreshStats());
      setSessionDuration((Date.now() - sessionStartRef.current) / 1000);
      setShowEndSessionModal(true);
      startSummaryAnimation(summaryAnimation);

      // Animations du modal
      Animated.parallel([
        Animated.timing(modalBackgroundAnimation, {
          toValue: 1,
          duration: 150,
          useNativeDriver: true,
        }),
        Animated.spring(modalScaleAnimation, {
          toValue: 1,
          tension: 200,
          friction: 10,
          useNativeDriver: true,
        }),
      ]).start();

      setTimeout(() => {
        circleProgressAnimation.setValue(0);
        checkScaleAnimation.setValue(0);

        Animated.timing(circleProgressAnimation, {
          toValue: 1,
          duration: 2500,
          useNativeDriver: false,
        }).start();

        setTimeout(() => {
          Animated.spring(checkScaleAnimation, {
            toValue: 1,
            tension: 150,
            friction: 6,
            useNativeDriver: true,
          }).start();
        }, 2000);
      }, 400);

      return;
    }

    // Passer à la carte suivante
    setCurrentCardIndex(nextIndex);
    setShowAnswer(false);
    setRevealedSteps(1);
    fadeAnimation.setValue(0);

    // Animation d'entrée
    scaleAnimation.setValue(0.8);
    Animated.spring(scaleAnimation, {
      toValue: 1,
      tension: 100,
      friction: 8,
      useNativeDriver: true,
    }).start();
  };

  // Écrit une réponse en base, en file derrière les précédentes (voir writeQueueRef).
  const persistReview = (
    card: Card,
    update: Partial<Card>,
    response: ReviewResponse,
    studyTime: number,
    extra: { knewStubbornCard: boolean; becameMastered: boolean; finishedAllDue: boolean; wasNew: boolean }
  ) => {
    // Toujours via la boîte d'envoi (lib/offline.ts) : gardée sur l'appareil, envoyée
    // dans l'ordre dès que possible. Hors ligne, les réponses attendent le retour du réseau.
    // Sens inverse d'une carte "deux sens" : même ligne, colonnes rev_*
    const target = reviewStorage(card, update);
    writeQueueRef.current = writeQueueRef.current.then(async () => {
      try {
        await enqueueReview({
          userId: user!.id,
          cardId: target.cardId,
          update: target.update,
          stats: {
            userId: user!.id,
            response,
            cardId: target.cardId,
            deckId: card.deck_id,
            studyTime,
            ...extra,
            at: String(update.last_reviewed ?? new Date().toISOString()),
          },
        });
      } catch (error) {
        logError('Home.persistReview', error);
      }
      // Pas attendu : une connexion lente ne doit pas bloquer la session
      sendPendingReviews();
    });
  };

  // Appelée une fois la carte sortie de l'écran (swipe ou bouton).
  // Droite = "je savais" -> Good (3) ; gauche = "à revoir" -> Again (1), la carte
  // revient en fin de session (comme avant, où elle restait affichée jusqu'à réussite).
  const handleAnswer = (direction: SwipeDirection) => {
    const card = dueCards[currentCardIndex];
    if (answeringRef.current || !card) return;
    answeringRef.current = true;

    const response: ReviewResponse = direction === 'right' ? 'medium' : 'hard';
    const knewIt = response !== 'hard';

    // Streak de réussites d'affilée (combo) : "je savais" l'incrémente, "à revoir" la remet à zéro
    const nextCombo = knewIt ? streak + 1 : 0;
    setStreak(nextCombo);
    setBestCombo(Math.max(bestCombo, nextCombo));

    const result = scheduleNext(
      {
        stability: card.stability ?? null,
        difficulty: card.difficulty ?? null,
        lastReviewed: card.last_reviewed,
        lapses: card.lapses || 0,
        interval: card.interval ?? 0,
      },
      response
    );

    const update = {
      stability: result.stability,
      difficulty: result.difficulty,
      interval: result.interval,
      repetitions: knewIt ? (card.repetitions || 0) + 1 : 0,
      last_reviewed: result.lastReviewed.toISOString(),
      next_review: result.nextReview.toISOString(),
      lapses: result.lapses,
    };
    const updatedCard = { ...card, ...update };

    const queue = dueCards.map((c, index) => (index === currentCardIndex ? updatedCard : c));
    if (!knewIt) queue.push(updatedCard);
    setDueCards(queue);
    // Seule la 1re réponse d'une carte compte pour le résumé ("sue du premier coup")
    const nextResults = card.id in sessionResults ? sessionResults : { ...sessionResults, [card.id]: knewIt };
    setSessionResults(nextResults);

    // Palier de maîtrise franchi (consolidation, révision, maîtrisée) : pastille + vibration
    const levelUp = knewIt
      ? masteryLevelUp(
          getCardMastery(card.stability, card.difficulty, card.lapses || 0),
          getCardMastery(result.stability, result.difficulty, result.lapses)
        )
      : null;
    if (levelUp) {
      setSessionProgress({
        progressed: sessionProgress.progressed + 1,
        mastered: sessionProgress.mastered + (levelUp === 'maîtrisé' ? 1 : 0),
      });
      setPop({ id: Date.now(), label: `${MASTERY_LABELS[levelUp]} !`, icon: levelUp === 'maîtrisé' ? 'star' : 'trending-up', color: MASTERY_COLORS[levelUp] });
      hapticSuccess();
    } else if (isComboMilestone(nextCombo)) {
      setPop({ id: Date.now(), label: `Combo x${nextCombo}`, icon: 'flame', color: comboColor(nextCombo) });
      hapticSuccess();
    }

    // Objectif du jour : compté tout de suite à l'écran (l'écriture en base suit).
    // Une carte n'est plus due une fois sue ; "à revoir" la fait revenir dans quelques minutes.
    const nextTodayCount = engagement.todayCount + 1;
    // Nouvelle carte au-delà de la limite du jour : en bonus, hors objectif pour toute la
    // journée (même revue "à revoir" puis re-proposée), retenue dans bonusIdsRef
    const wasNew = isNewCard(card);
    const bonusNewCard = bonusIdsRef.current.has(card.id) || (wasNew && engagement.newCardsPerDay !== NO_NEW_CARDS_LIMIT
      && engagement.newToday >= engagement.newCardsPerDay);
    if (bonusNewCard && !bonusIdsRef.current.has(card.id) && user) {
      bonusIdsRef.current.add(card.id);
      saveBonusIds(user.id, bonusIdsRef.current);
    }
    const nextDueRemaining = knewIt && !isDue(update.next_review) && !bonusNewCard
      ? Math.max(0, engagement.dueRemaining - 1)
      : engagement.dueRemaining;
    const goalJustReached =
      !isGoalReached(engagement.dailyGoal, engagement.todayCount, engagement.dueRemaining) &&
      isGoalReached(engagement.dailyGoal, nextTodayCount, nextDueRemaining);
    if (goalJustReached) {
      celebrations.push({
        title: 'Objectif du jour atteint !',
        subtitle: engagement.dailyGoal === GOAL_ALL_DUE
          ? `Toutes tes cartes du jour sont révisées. Bravo !`
          : `${plural(engagement.dailyGoal, 'carte')} révisées aujourd'hui. Bravo !`,
        icon: 'checkmark-circle',
        color: GOAL_DONE_COLOR,
      });
    }
    setEngagement({
      ...engagement,
      todayCount: nextTodayCount,
      dueRemaining: nextDueRemaining,
      newToday: engagement.newToday + (wasNew ? 1 : 0),
    });

    // La réponse précédente devient définitive, celle-ci reste annulable
    flushPendingAnswer();
    const studyTime = Math.floor((new Date().getTime() - cardStartTime.getTime()) / 1000);
    const extra = {
      knewStubbornCard: knewIt && (card.lapses || 0) >= 3,
      becameMastered: levelUp === 'maîtrisé',
      finishedAllDue: goalJustReached && engagement.dailyGoal === GOAL_ALL_DUE,
      wasNew,
    };
    pendingAnswerRef.current = {
      persist: () => persistReview(card, update, response, studyTime, extra),
      previous: {
        queue: dueCards,
        index: currentCardIndex,
        streak,
        results: sessionResults,
        todayCount: engagement.todayCount,
        dueRemaining: engagement.dueRemaining,
        newToday: engagement.newToday,
        progress: sessionProgress,
        bestCombo,
      },
    };
    setCanUndo(true);

    // Dernière carte : badge "Sans faute" si toute la session a été sue du premier coup
    if (currentCardIndex + 1 >= queue.length) {
      const answers = Object.values(nextResults);
      if (answers.length >= 20 && answers.every(Boolean)) {
        const size = answers.length;
        writeQueueRef.current.then(() =>
          StatsTracker.checkAchievements(user!.id, { perfectSessionSize: size })
            .then(unlocked => celebrations.push(...achievementCelebrations(unlocked)))
        );
      }
    }

    goToNextCard(queue.length);
    answeringRef.current = false;
  };

  const flushPendingAnswer = () => {
    const pending = pendingAnswerRef.current;
    pendingAnswerRef.current = null;
    setCanUndo(false);
    pending?.persist();
  };

  // Revient sur la dernière réponse : la carte réapparaît face réponse (ou fiche
  // entièrement dévoilée), prête à être re-swipée.
  const handleUndo = () => {
    const pending = pendingAnswerRef.current;
    if (!pending) return;
    pendingAnswerRef.current = null;
    setCanUndo(false);

    const { queue, index, streak: previousStreak, results, todayCount, dueRemaining, newToday, progress, bestCombo: previousBest } = pending.previous;
    const card = queue[index];
    setDueCards(queue);
    setCurrentCardIndex(index);
    setStreak(previousStreak);
    setSessionResults(results);
    setEngagement({ ...engagement, todayCount, dueRemaining, newToday });
    setSessionProgress(progress);
    setBestCombo(previousBest);
    setPop(null);
    setCardStartTime(new Date());
    if (isFiche(card)) {
      setRevealedSteps(ficheSteps(card.front).length);
    } else {
      setShowAnswer(true);
      fadeAnimation.setValue(1);
    }

    scaleAnimation.setValue(0.8);
    Animated.spring(scaleAnimation, {
      toValue: 1,
      tension: 100,
      friction: 8,
      useNativeDriver: true,
    }).start();
  };

  const handleEndSession = () => {
    Animated.parallel([
      Animated.timing(modalBackgroundAnimation, {
        toValue: 0,
        duration: 100,
        useNativeDriver: true,
      }),
      Animated.timing(modalScaleAnimation, {
        toValue: 0.8,
        duration: 100,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setShowEndSessionModal(false);
      exitReview();
    });
  };

  const currentCard = dueCards[currentCardIndex];
  const goalReached = isGoalReached(engagement.dailyGoal, engagement.todayCount, engagement.dueRemaining);
  const goalCount = goalTarget(engagement.dailyGoal, engagement.todayCount, engagement.dueRemaining);
  const isReviewReady = mode === 'review' && !!currentCard;
  const currentIsFiche = isReviewReady && isFiche(currentCard);
  const currentFicheSteps = currentIsFiche ? ficheSteps(currentCard.front) : [];
  // Prêt à répondre : verso révélé, ou toutes les lignes de la fiche dévoilées.
  const answerReady = isReviewReady && (currentIsFiche ? revealedSteps >= currentFicheSteps.length : showAnswer);
  const cardSwipe = useCardSwipe({
    enabled: answerReady,
    resetKey: `${mode}-${currentCardIndex}`,
    onSwipe: handleAnswer,
  });
  const textTint = cardSwipe.tint(theme.text);

  // Opacités croisées pilotées par une seule Animated.Value (transitionAnim) : pas
  // de useNativeDriver possible ici car elle anime aussi des props de layout
  // (top/bottom/borderWidth) plus bas, donc tout ce qui la consomme tourne côté JS —
  // acceptable pour une transition ponctuelle de ~350ms.
  const homeLayerOpacity = transitionAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const reviewLayerOpacity = transitionAnim;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.mainContent}>
        {/* Bar en haut : décks<->retour, profil<->streak, fondu croisé */}
        <View style={styles.topBar}>
          <Pressable
            style={styles.iconButton}
            onPress={() => (mode === 'home' ? router.push('/decks') : exitReview())}
          >
            <Animated.View style={[StyleSheet.absoluteFill, styles.iconLayer, { opacity: homeLayerOpacity }]}>
              <Ionicons name="albums" size={28} color={theme.primary} />
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, styles.iconLayer, { opacity: reviewLayerOpacity }]}>
              <Ionicons name="chevron-back" size={24} color={theme.primary} />
            </Animated.View>
          </Pressable>

          {/* Titre "Révision globale" + compteur, aligné avec les boutons de la
              topBar (comme dans l'ancien header de review/global.tsx) — pas dans le
              bandeau plus bas, qui ne sert qu'au message motivant de l'accueil. */}
          <View style={styles.headerCenter} pointerEvents="box-none">
            {/* Accueil : objectif du jour, série de jours et gels (tap -> accomplissements) */}
            <Animated.View
              style={[styles.centerHomeLayer, { opacity: homeLayerOpacity }]}
              pointerEvents={mode === 'home' ? 'box-none' : 'none'}
            >
              <DailyGoalRing
                count={engagement.todayCount}
                goal={goalTarget(engagement.dailyGoal, engagement.todayCount, engagement.dueRemaining)}
                done={isGoalReached(engagement.dailyGoal, engagement.todayCount, engagement.dueRemaining)}
                streak={engagement.streak}
                freezes={engagement.freezes}
                onPress={() => router.push('/achievements')}
              />
            </Animated.View>
            <Animated.View
              style={{ alignItems: 'center', opacity: reviewLayerOpacity }}
              pointerEvents={mode === 'review' ? 'box-none' : 'none'}
              needsOffscreenAlphaCompositing
            >
              <Text style={styles.reviewTitleText} numberOfLines={1}>{scopeName ?? 'Révision globale'}</Text>
              {isReviewReady && (
                <Text style={styles.reviewCounterText}>
                  {currentCardIndex + 1} / {dueCards.length}
                </Text>
              )}
              {mode === 'review' && canUndo && !showEndSessionModal && <UndoButton onPress={handleUndo} />}
            </Animated.View>
          </View>

          {/* Conteneur neutre (sans fond propre) : chaque calque porte son propre
              habillage — le bouton profil reprend iconButton, StreakFlame garde son
              chip déjà stylé, pas d'empilement de deux fonds l'un dans l'autre. */}
          <View style={{ width: 48, height: 48 }}>
            <Animated.View
              style={[StyleSheet.absoluteFill, styles.iconButton, styles.iconLayer, { opacity: homeLayerOpacity }]}
              pointerEvents={mode === 'home' ? 'auto' : 'none'}
            >
              <Pressable onPress={() => router.push('/profile')} hitSlop={12}>
                <Ionicons name="person" size={28} color={theme.primary} />
              </Pressable>
            </Animated.View>
            <Animated.View
              style={[StyleSheet.absoluteFill, styles.iconLayer, { opacity: reviewLayerOpacity }]}
              pointerEvents="none"
            >
              <StreakFlame streak={streak} />
            </Animated.View>
          </View>
        </View>

        {/* Bandeau du haut : message motivant de l'accueil, fondu au noir en révision */}
        <View style={styles.welcomeOverlay}>
          <Animated.View
            style={{ opacity: homeLayerOpacity }}
            pointerEvents="none"
            needsOffscreenAlphaCompositing
          >
            <Text style={styles.welcomeText}>{getWelcomeMessage()}</Text>
            {pendingCount > 0 && (
              <View style={staticStyles.pendingRow}>
                <Ionicons name="cloud-offline-outline" size={14} color={theme.textSecondary} />
                <Text style={[staticStyles.pendingText, { color: theme.textSecondary }]}>
                  {pendingCount} réponse{pendingCount > 1 ? 's' : ''} en attente d'envoi
                </Text>
              </View>
            )}
          </Animated.View>
        </View>

        {/* Zone cliquable : n'importe où sous le bandeau du haut (pas seulement la
            carte) retourne la carte à l'accueil, ou révèle la réponse en révision.
            La carte elle-même n'a plus son propre Pressable — purement visuelle,
            pointerEvents 'none' pour laisser passer le tap jusqu'ici.
            Le swipe de la carte est capté par la View qui l'englobe (ancêtre du
            Pressable), voir l'en-tête de components/SwipeableCard.tsx. */}
        <View style={styles.tapZone} {...cardSwipe.panHandlers}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={mode === 'home' ? handleHomeCardPress : handleToggleAnswer}
        >
          <Animated.View
            style={[
              styles.cardZone,
              { bottom: transitionAnim.interpolate({ inputRange: [0, 1], outputRange: [0, difficultyReserve] }) },
            ]}
            // box-none (au lieu de none) : la zone elle-même laisse toujours passer le
            // tap vers tapZone en dessous (flip/révéler la réponse), mais ses enfants
            // — les ScrollView du recto/verso — doivent rester de vraies cibles tactiles
            // pour pouvoir défiler. 'none' bloquait tout le sous-arbre, y compris eux.
            pointerEvents="box-none"
          >
            {mode === 'review' && !currentCard ? (
              <ActivityIndicator size="large" color={theme.primary} />
            ) : (
              <Animated.View style={[styles.cardScaleWrapper, { transform: [{ scale: scaleAnimation }] }]}>
                {/* Swipe droite/gauche une fois la réponse affichée — nœud animé à part,
                    voir l'en-tête de components/SwipeableCard.tsx. */}
                <SwipeableCard swipe={cardSwipe}>
                <Animated.View
                  style={[
                    styles.card,
                    {
                      minHeight: transitionAnim.interpolate({ inputRange: [0, 1], outputRange: [200, 250] }),
                      borderBottomWidth: transitionAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 8] }),
                      // Vire au vert / rouge pendant le glissé (voir useCardSwipe)
                      borderBottomColor: cardSwipe.tint(theme.primary),
                    },
                  ]}
                >
                  <View style={styles.cardContent}>
                    {/* Lecture à voix haute : coin haut droit de la carte pour la question */}
                    {mode === 'review' && currentCard && (
                      <SpeakButton
                        text={currentIsFiche ? currentFicheSteps.slice(0, revealedSteps).join('. ') : questionText(currentCard)}
                        lang={speechLangFor(currentCard.decks, 'question', !!currentCard.reversed)}
                      />
                    )}
                    {currentIsFiche ? (
                      <>
                        {/* Fiche : lignes dévoilées une à une, défile vers la dernière
                            dévoilée quand ça dépasse la hauteur de la carte. */}
                        <ScrollView
                          ref={ficheScrollRef}
                          style={styles.textScrollFiche}
                          contentContainerStyle={styles.textScrollContent}
                          showsVerticalScrollIndicator={false}
                          bounces={false}
                          overScrollMode="never"
                          onContentSizeChange={() => ficheScrollRef.current?.scrollToEnd({ animated: true })}
                        >
                          {mode === 'review' && <CardImage uri={currentCard?.image_url} />}
                          {currentFicheSteps.slice(0, revealedSteps).map((line, index) => (
                            <Animated.Text key={index} selectable={false} style={[index === 0 ? styles.cardText : styles.ficheLine, { color: textTint }]}>
                              <RichText text={line} />
                            </Animated.Text>
                          ))}
                        </ScrollView>
                        <Text style={styles.ficheHint}>
                          {answerReady
                            ? 'Fiche terminée'
                            : `Touchez pour la suite · ${revealedSteps}/${currentFicheSteps.length}`}
                        </Text>
                      </>
                    ) : (
                      <>
                        {/* Recto : défile en interne plutôt que de déborder de la carte sur
                            les textes longs (voir cardMaxHeight plus haut). */}
                        <ScrollView
                          style={mode === 'review' && showAnswer ? styles.textScrollSplit : styles.textScrollFull}
                          contentContainerStyle={styles.textScrollContent}
                          showsVerticalScrollIndicator={false}
                          bounces={false}
                          overScrollMode="never"
                        >
                          {mode === 'home' && allDone && (
                            <Ionicons name="checkmark-circle" size={36} color={GOAL_DONE_COLOR} style={styles.doneIcon} />
                          )}
                          {mode === 'review' && currentCard?.reversed && (
                            <Ionicons name="swap-horizontal" size={18} color={theme.textSecondary} style={{ alignSelf: 'center', marginBottom: 6 }} />
                          )}
                          {mode === 'review' && currentCard && !currentCard.reversed && <CardImage uri={currentCard.image_url} compact={showAnswer} />}
                          <Animated.Text selectable={false} style={[styles.cardText, { color: textTint }]}>
                            <RichText text={mode === 'home' ? getCardTextMessage() : currentCard && questionText(currentCard)} />
                          </Animated.Text>
                          {mode === 'home' && !!getCardSubtitle() && (
                            <Text style={styles.homeSubtitle}>{getCardSubtitle()}</Text>
                          )}
                        </ScrollView>

                        {mode === 'review' && showAnswer && <View style={styles.separator} />}

                        {mode === 'review' && showAnswer && (
                          <Animated.View style={{ opacity: fadeAnimation }}>
                            {/* Coin haut droit de la partie réponse, juste sous le séparateur */}
                            {currentCard && (
                              <SpeakButton
                                text={answerText(currentCard)}
                                lang={speechLangFor(currentCard.decks, 'answer', !!currentCard.reversed)} style={speakAnswerStyle}
                              />
                            )}
                            <ScrollView
                              style={styles.textScrollSplit}
                              contentContainerStyle={styles.textScrollContent}
                              showsVerticalScrollIndicator={false}
                              bounces={false}
                              overScrollMode="never"
                            >
                              {currentCard?.reversed && <CardImage uri={currentCard.image_url} compact />}
                              <Animated.Text selectable={false} style={[styles.cardText, { color: textTint }]}>
                                <RichText text={currentCard && answerText(currentCard)} />
                              </Animated.Text>
                            </ScrollView>
                          </Animated.View>
                        )}
                      </>
                    )}
                  </View>
                </Animated.View>
                </SwipeableCard>
              </Animated.View>
            )}
          </Animated.View>
        </Pressable>
        </View>

        {/* Pastille de révision : palier de maîtrise franchi, palier de combo */}
        {mode === 'review' && (
          <View style={styles.popWrapper} pointerEvents="none">
            <ReviewPop pop={pop} />
          </View>
        )}

        {/* Choix de ce qu'on révise (toutes les collections ou une seule), sous la
            carte de l'accueil. Masqué s'il n'y a qu'une collection. */}
        {deckOptions.length > 1 && (
          <Animated.View
            style={[styles.scopePillWrapper, { opacity: homeLayerOpacity }]}
            pointerEvents={mode === 'home' ? 'box-none' : 'none'}
          >
            <Pressable style={styles.scopePill} onPress={() => setShowScopePicker(true)}>
              <Ionicons name="layers" size={18} color={theme.primary} />
              <Text style={styles.scopePillText} numberOfLines={1}>
                {scopeName ?? 'Toutes les collections'}
              </Text>
              {scopedDueCount > 0 && (
                <View style={styles.scopeBadge}>
                  <Text style={staticStyles.scopeBadgeText}>{scopedDueCount}</Text>
                </View>
              )}
              <Ionicons name="chevron-down" size={16} color={theme.textSecondary} />
            </Pressable>
          </Animated.View>
        )}

        {/* Réponses ("À revoir" / "Je savais"), uniquement en révision une fois la
            réponse révélée — ou la fiche entièrement dévoilée.
            opacity: reviewLayerOpacity (= transitionAnim) — même valeur que le titre
            "Révision globale" dans la topBar, pour fondre exactement à la même
            vitesse que lui à la sortie. Sans ça (View simple, non animée), les
            boutons restaient pleinement opaques jusqu'à la toute fin du tween de
            sortie (mode ne repasse à 'home' qu'à la fin), pendant que le FAB '+'
            fondait déjà en entrée par-dessus — d'où le chevauchement. */}
        {answerReady && (
          <Animated.View style={[styles.difficultyContainer, { opacity: reviewLayerOpacity }]}>
            <AnswerButtons onAnswer={cardSwipe.swipe} />

            {currentCard && (
              <View style={styles.cardStatsContainer}>
                <Text style={styles.cardStatsText}>
                  Win Streak: {currentCard.repetitions || 0} •
                  Lapses: {currentCard.lapses || 0} •
                  Facilité: {difficultyToEasePercent(currentCard.difficulty) ?? '—'}% •
                  Statut: {getCardMastery(currentCard.stability, currentCard.difficulty, currentCard.lapses || 0)}
                </Text>
              </View>
            )}
          </Animated.View>
        )}

        {/* Bouton flottant d'ajout rapide — masqué pendant la révision. L'opacité
            animée doit être portée par la vue positionnée en absolute elle-même
            (styles.fab), pas par un wrapper neutre : sinon ce wrapper (seul enfant
            en flux normal de mainContent, tout le reste étant en absolute) se fait
            placer en haut par le flex du parent, et le bouton se retrouve collé au
            top au lieu de bas-droite. */}
        <Animated.View
          style={[styles.fab, { opacity: homeLayerOpacity }]}
          pointerEvents={mode === 'home' ? 'auto' : 'none'}
        >
          <Pressable
            style={{ flex: 1, width: '100%', justifyContent: 'center', alignItems: 'center' }}
            onPress={openQuickAdd}
          >
            <Ionicons name="add" size={28} color="#fff" />
          </Pressable>
        </Animated.View>
      </View>

      {/* Modal d'ajout rapide */}
      <AddCardModal
        visible={showQuickAddModal}
        onClose={() => setShowQuickAddModal(false)}
        onCardAdded={async () => {
          setShowQuickAddModal(false);
          setCardAddedToast(true);
          await updateHomeScreenCard(); // Attendez que la mise à jour soit finie
        }}
      />

      <Toast
        visible={cardAddedToast}
        message="Carte ajoutée avec succès !"
        type="success"
        onHide={hideCardAddedToast}
      />

      {/* Modal de fin de session */}
      <Modal
        visible={showEndSessionModal}
        animationType="none"
        transparent={true}
        onRequestClose={() => setShowEndSessionModal(false)}
        statusBarTranslucent
        navigationBarTranslucent
      >
        <Animated.View
          style={[
            styles.endSessionOverlay,
            isDark ? staticStyles.endSessionOverlayDark : staticStyles.endSessionOverlayLight,
            { opacity: modalBackgroundAnimation },
          ]}
        >
          <Animated.View
            style={[
              styles.endSessionModal,
              { transform: [{ scale: modalScaleAnimation }] },
            ]}
          >
            <View style={styles.iconContainer}>
              <View style={styles.progressCircleContainer}>
                <ProfessionalProgressCircle
                  progress={circleProgressAnimation}
                  size={100}
                  isDark={isDark}
                  showShadow={false}
                  showInnerRing={false}
                />
                <AnimatedSuccessIcon scale={checkScaleAnimation} />
              </View>
            </View>

            <Text style={styles.endSessionTitle}>Félicitations !</Text>
            <Text style={styles.endSessionSubtitle}>Session terminée</Text>
            <Text style={styles.endSessionMessage}>
              {endSessionMessage(sessionResults)}
            </Text>
            <SessionSummary
              results={sessionResults}
              durationSeconds={sessionDuration}
              progress={summaryAnimation}
            />

            {/* Ce que la session a fait progresser : paliers de maîtrise, combo, objectif */}
            <Animated.View style={[styles.endSessionExtras, { opacity: summaryAnimation }]}>
              {sessionProgress.progressed > 0 && (
                <View style={styles.endSessionExtraRow}>
                  <Ionicons name="trending-up" size={18} color={MASTERY_COLORS['consolidation']} />
                  <Text style={styles.endSessionExtraText}>
                    {plural(sessionProgress.progressed, 'carte')} {sessionProgress.progressed > 1 ? 'ont' : 'a'} progressé
                    {sessionProgress.mastered > 0 ? `, dont ${sessionProgress.mastered} maîtrisée${sessionProgress.mastered > 1 ? 's' : ''}` : ''}
                  </Text>
                </View>
              )}
              {bestCombo >= 5 && (
                <View style={styles.endSessionExtraRow}>
                  <Ionicons name="flame" size={18} color={comboColor(bestCombo)} />
                  <Text style={styles.endSessionExtraText}>Meilleur combo : {bestCombo} d'affilée</Text>
                </View>
              )}
              <View style={styles.endSessionExtraRow}>
                <Ionicons
                  name={goalReached ? 'checkmark-circle' : 'radio-button-off'}
                  size={18}
                  color={goalReached ? GOAL_DONE_COLOR : theme.primary}
                />
                <Text style={styles.endSessionExtraText}>
                  {goalReached
                    ? `Objectif du jour atteint (${engagement.todayCount}/${goalCount})`
                    : `Objectif du jour : ${engagement.todayCount}/${goalCount}`}
                </Text>
              </View>
            </Animated.View>

            <Pressable style={styles.endSessionButton} onPress={handleEndSession}>
              <Text style={staticStyles.endSessionButtonText}>Retour à l'accueil</Text>
            </Pressable>
          </Animated.View>
        </Animated.View>
      </Modal>

      {/* Quoi réviser : toutes les collections ou une seule */}
      <InfoModal
        visible={showScopePicker}
        onClose={() => setShowScopePicker(false)}
        title="Que veux-tu réviser ?"
        icon="layers"
        iconColor={theme.primary}
      >
        <View style={styles.scopeList}>
          {[{ id: null, name: 'Toutes les collections', color: theme.primary, due: deckOptions.reduce((n, d) => n + d.due, 0) } as const,
            ...deckOptions].map(option => {
            const active = option.id === scopeDeckId;
            return (
              <Pressable
                key={option.id ?? 'all'}
                style={[styles.scopeOption, active && styles.scopeOptionActive]}
                onPress={() => chooseScope(option.id)}
              >
                {option.id ? (
                  <View style={[styles.scopeDot, { backgroundColor: option.color || theme.primary }]} />
                ) : (
                  <Ionicons name="layers" size={16} color={theme.primary} />
                )}
                <Text style={styles.scopeOptionName} numberOfLines={1}>{option.name}</Text>
                <Text style={styles.scopeOptionDue}>
                  {option.due > 0 ? `${plural(option.due, 'carte')} à réviser` : 'À jour'}
                </Text>
                {active && <Ionicons name="checkmark" size={18} color={theme.primary} />}
              </Pressable>
            );
          })}
        </View>
      </InfoModal>

      {/* Célébrations : objectif du jour, badges, gels de série */}
      <CelebrationBanner
        celebration={showEndSessionModal ? null : celebrations.current}
        onDone={celebrations.shift}
        onOpen={() => {
          // Tap : Accomplissements, badges qu'on vient d'avoir mis en avant. La file est
          // vidée pour que rien ne continue de s'annoncer (et vibrer) sous l'autre écran.
          const ids = celebrations.takeRecentBadgeIds();
          celebrations.clear();
          router.push(ids.length ? { pathname: '/achievements', params: { highlight: ids.join(',') } } : '/achievements');
        }}
      />
    </SafeAreaView>
  );
}
