import { View, Text, StyleSheet, FlatList, Pressable, Modal, ScrollView, Animated, BackHandler, Platform, useWindowDimensions, TextInput } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { Card, Deck } from '../../types/database';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import AddCardModal from '../../components/AddCardModal';
import EditCardModal from '../../components/EditCardModal';
import ConfirmModal from '../../components/ConfirmModal';
import Toast from '../../components/Toast';
import CardStatsModal from '../../components/CardStatsModal';
import { getCardMastery, difficultyToEasePercent } from '../../utils/fsrs';
import { MASTERY_COLORS, MASTERY_LABELS, formatNextReview } from '../../utils/cardMastery';
import { isFiche, ficheSteps, cardTitle } from '../../utils/fiche';
import { assignDirections, questionText, answerText, canReverse } from '../../utils/direction';
import ToggleSwitch from '../../components/ToggleSwitch';
import { removeCardImage } from '../../lib/cardImages';
import { isNetworkError, loadDecksCache, loadCardsCache, mergeDeckCardsIntoCache, pendingReviews, applyPending } from '../../lib/offline';
import RichText from '../../components/RichText';
import SpeakButton, { speakAnswerStyle } from '../../components/SpeakButton';
import { speechLangFor } from '../../utils/speech';
import CardImage from '../../components/CardImage';
import { logError } from '../../lib/logger';
import { filterAndSortCards, cardCategories, CARD_SORT_LABELS, type CardSort } from '../../utils/cardFilter';
import ProfessionalProgressCircle from '../../components/ProfessionalProgressCircle';
import AnimatedSuccessIcon from '../../components/AnimatedSuccessIcon';
import StreakFlame from '../../components/StreakFlame';
import SwipeableCard, { useCardSwipe, CardSwipe, SwipeDirection } from '../../components/SwipeableCard';
import AnswerButtons from '../../components/AnswerButtons';
import UndoButton from '../../components/UndoButton';
import SessionSummary, { SessionResults, startSummaryAnimation } from '../../components/SessionSummary';

// Couleurs hardcodées — module level (iOS safe, jamais dans StyleSheet inside component)
const staticStyles = StyleSheet.create({
  directionTextWrap: { flex: 1 },
  chipTextActive: {
    color: '#fff',
  },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  badgeText: { fontSize: 11, fontWeight: '600', color: '#fff' },
  reviewButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  endSessionOverlayLight: { backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  endSessionOverlayDark: { backgroundColor: 'rgba(0, 0, 0, 0.8)' },
  continueButtonText: {
    color: '#fff',
    fontSize: 17,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  continueButtonSubtext: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 13,
    textAlign: 'center',
  },
});

export default function DeckDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [deck, setDeck] = useState<Deck | null>(null);
  // Collection lue depuis le cache (pas de réseau)
  const [offline, setOffline] = useState(false);
  const [cards, setCards] = useState<Card[]>([]);
  // Recherche, tri et filtre par catégorie de la liste (mode liste seulement)
  const params = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(typeof params.q === 'string' ? params.q : '');
  const [sort, setSort] = useState<CardSort>('recent');
  const [category, setCategory] = useState<string | null>(null);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showDeleteCardConfirm, setShowDeleteCardConfirm] = useState(false);
  // Carte ouverte dans le modal "Modifier la carte" (null = fermé)
  const [cardToEdit, setCardToEdit] = useState<Card | null>(null);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [deletingCard, setDeletingCard] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [toast, setToast] = useState({ visible: false, message: '', type: 'success' as 'success' | 'error' });
  const [showCardStatsModal, setShowCardStatsModal] = useState(false);
  const [selectedCardForStats, setSelectedCardForStats] = useState<Card | null>(null);

  // ---- Mode liste <-> entraînement ----
  // Anciennement une vraie navigation vers /card/[id] (push par défaut, jamais
  // presentation:'modal'). Même symptôme que review/global avant sa fusion dans
  // index.tsx : écran blanc/noir + freeze au tap sur "S'entraîner" sur Android,
  // la transition native de la route ne s'en sortant pas proprement une fois
  // l'edge-to-edge Android actif. Fix identique : plus de navigation, le mode
  // entraînement devient un second visuel de cet écran ('list' | 'training').
  // Reprend telle quelle la logique de l'ex app/card/[id].tsx : aucune écriture
  // FSRS/stats réelle (voir handleAnswer), bouclage complet du deck
  // possible ("Continuer" sur le modal de fin), flip/re-flip libre de la carte.
  const [mode, setMode] = useState<'list' | 'training'>('list');
  const [trainingCards, setTrainingCards] = useState<Card[]>([]);
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  // Fiches (cartes sans verso) : nombre de lignes déjà dévoilées, la 1re (titre) d'office.
  const [revealedSteps, setRevealedSteps] = useState(1);
  // Incrémenté à chaque "S'entraîner" / "Continuer" : fait partie du resetKey du swipe.
  const [trainingSession, setTrainingSession] = useState(0);
  const [showEndSessionModal, setShowEndSessionModal] = useState(false);
  const [streak, setStreak] = useState(0);
  // Résumé de fin de session : 1re réponse de chaque carte, et durée totale.
  const [sessionResults, setSessionResults] = useState<SessionResults>({});
  const [sessionDuration, setSessionDuration] = useState(0);
  const sessionStartRef = useRef(Date.now());
  // État juste avant la dernière réponse, rétabli par "Annuler" (rien en base à
  // défaire ici, l'entraînement n'écrit rien).
  const undoRef = useRef<{ queue: Card[]; index: number; streak: number; results: SessionResults } | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const answeringRef = useRef(false);
  const swipeRef = useRef<CardSwipe | null>(null);
  const ficheScrollRef = useRef<ScrollView>(null);

  // Animations (mode entraînement)
  const fadeAnimation = useRef(new Animated.Value(0)).current;
  const scaleAnimation = useRef(new Animated.Value(1)).current;
  const circleProgressAnimation = useRef(new Animated.Value(0)).current;
  const checkScaleAnimation = useRef(new Animated.Value(0)).current;
  const modalBackgroundAnimation = useRef(new Animated.Value(0)).current;
  const modalScaleAnimation = useRef(new Animated.Value(0.8)).current;
  const summaryAnimation = useRef(new Animated.Value(0)).current;

  const router = useRouter();
  const { user } = useAuth();
  const { theme, isDark } = useTheme();

  // Espace réservé en bas pour les boutons de difficulté en mode entraînement,
  // même formule que difficultyReserve dans app/index.tsx (mode révision de
  // l'accueil) — avant, cette valeur était en dur (250) ici, donc elle mangeait
  // une part disproportionnée de l'écran sur un petit tel (iPhone SE, Android
  // compact) et laissait un vide exagéré sur un grand écran, contrairement à
  // l'accueil qui s'adapte déjà à la hauteur d'écran.
  const { height: screenHeight } = useWindowDimensions();
  const difficultyReserve = Math.round(Math.min(260, Math.max(190, screenHeight * 0.26)));

  // Même parade que app/index.tsx (mode révision de l'accueil) : au-delà de cette
  // hauteur, le texte recto/verso défile en interne (ScrollView) plutôt que de
  // pousser la carte plus haut que l'espace disponible — sur une carte à texte
  // long (~300 caractères recto ET verso), la carte débordait sinon.
  const cardMaxHeight = Math.round(Math.min(420, Math.max(280, screenHeight * 0.45)));
  const cardContentPadding = 24 * 2; // trainingCardContent.padding, haut + bas
  const cardSeparatorSpace = 2 + 20 * 2; // separator.height + marginVertical haut/bas
  const cardTextMaxHeightFull = cardMaxHeight - cardContentPadding;
  const cardTextMaxHeightSplit = Math.round((cardMaxHeight - cardContentPadding - cardSeparatorSpace) / 2);
  const ficheHintSpace = 12 + 18; // ficheHint.marginTop + une ligne de texte

  const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mainContent: {
    flex: 1,
    width: '100%',
    maxWidth: 500,
    position: 'relative',
  },
  loadingText: {
    textAlign: 'center',
    fontSize: 18,
    color: theme.textSecondary,
    marginTop: 50,
  },
  errorText: {
    textAlign: 'center',
    fontSize: 18,
    color: theme.error,
    marginTop: 50,
  },
  backButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: theme.surface,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: theme.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  optionsButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: theme.surface,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: theme.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  headerSection: {
  paddingHorizontal: 20,
  paddingVertical: 15,
  marginBottom: 10,
  marginTop: 5,
},
headerRow: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
},
titleContainer: {
  alignItems: 'center',
  flex: 1,
  marginHorizontal: 10,
},
mainTitle: {
  fontSize: 28,
  fontWeight: '700',
  color: theme.text,
  letterSpacing: -0.5,
  marginBottom: 8,
},
titleUnderline: {
  width: 60,
  height: 3,
  backgroundColor: theme.primary,
  borderRadius: 2,
},
  deckInfo: {
    paddingHorizontal: 20,
    paddingVertical: 0,
  },
  deckDescription: {
    fontSize: 16,
    color: theme.textSecondary,
    lineHeight: 22,
    marginBottom: 8,
    textAlign: 'center',
  },
  deckStats: {
    fontSize: 14,
    color: theme.textSecondary,
    fontWeight: '600',
    textAlign: 'center',
  },
  directionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  directionLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: theme.text,
  },
  directionHint: {
    fontSize: 12,
    color: theme.textSecondary,
    marginTop: 2,
  },
  actionButtons: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingVertical: 15,
    gap: 12,
  },
  reviewButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.primary,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
    gap: 8,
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
  listContainer: {
    padding: 20,
    paddingTop: 8,
    paddingBottom: 110, // la dernière carte ne passe pas sous le bouton flottant
  },
  listTools: {
    paddingHorizontal: 20,
    gap: 10,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: theme.border,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    fontSize: 15,
    color: theme.text,
  },
  sortButton: {
    width: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
  },
  sortMenu: {
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
  },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  sortOptionText: {
    fontSize: 15,
    color: theme.text,
  },
  categoryChip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    marginRight: 8,
  },
  categoryChipActive: {
    backgroundColor: theme.primary,
    borderColor: theme.primary,
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.text,
  },
  noResult: {
    textAlign: 'center',
    color: theme.textSecondary,
    fontSize: 15,
    marginTop: 30,
  },
  cardItem: {
    backgroundColor: theme.surface,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: theme.shadow,
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  cardContent: {
    flex: 1,
  },
  cardFront: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.text,
    marginBottom: 4,
  },
  cardBack: {
    fontSize: 14,
    color: theme.textSecondary,
    lineHeight: 20,
    marginBottom: 8,
  },
  cardCategoriesContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  cardCategory: {
    fontSize: 12,
    color: theme.primary,
    backgroundColor: `${theme.primary}20`,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    fontWeight: '500',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
  },
  editButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: `${theme.primary}20`,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: `${theme.error}20`,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: theme.textSecondary,
    marginTop: 20,
    textAlign: 'center',
  },
  emptySubtext: {
    fontSize: 16,
    color: theme.textSecondary,
    marginTop: 10,
    textAlign: 'center',
    lineHeight: 22,
  },
  // Nouveaux styles pour les catégories populaires
  optionsButtonEditMode: {
    backgroundColor: theme.primary,
  },
  // Badges sur les cartes
  cardBadgeRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
    flexWrap: 'wrap' as const,
  },
  reviewDateBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.border,
  },
  reviewDateText: {
    fontSize: 11,
    fontWeight: '400' as const,
    color: theme.textSecondary,
  },

  // ---- Mode entraînement (ex app/card/[id].tsx) ----
  // Le header réutilise headerSection/headerRow (plus haut) — plus de style dédié
  // ici, voir le commentaire sur son usage en JSX.
  headerCenter: {
    alignItems: 'center',
    flex: 1,
    marginHorizontal: 16,
  },
  deckName: {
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
  },
  cardProgress: {
    fontSize: 12,
    color: theme.textSecondary,
    backgroundColor: theme.surface,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    marginTop: 4,
    shadowColor: theme.shadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  cardContainer: {
    // top: 0 et non plus 80 — cet espace ne sert plus à laisser la place à un
    // floatingHeader qui flottait par-dessus (il est redevenu un bloc normal du
    // flux, donc déjà "consommé" avant que ce conteneur ne commence).
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: difficultyReserve,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  // Largeur portée par ce wrapper plutôt que par `card` lui-même : `card` est le
  // nœud qui anime borderBottomColor (JS driver), `cardScaleWrapper` celui qui
  // anime le transform scale (native driver) — mélanger les deux animations sur
  // le même nœud plante Android/Hermes dès qu'on relance l'anim de couleur après
  // un scale natif ("Attempting to run JS driven animation on animated node that
  // has been moved to native"), cf. bug écran noir au clic sur Facile/Moyen.
  cardScaleWrapper: {
    width: '100%',
    maxWidth: 380,
  },
  card: {
    backgroundColor: theme.surface,
    borderRadius: 20,
    minHeight: 250,
    maxHeight: cardMaxHeight,
    shadowColor: theme.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 12,
    borderBottomWidth: 8,
    borderBottomColor: theme.primary,
    overflow: 'hidden',
  },
  trainingCardContent: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
  },
  questionSection: {
    alignItems: 'center',
  },
  answerSection: {
    alignItems: 'center',
  },
  // Bornent la hauteur du texte recto/verso : ScrollView reste un simple conteneur
  // centré tant que ça tient (contentContainerStyle), et défile au-delà au lieu de
  // faire déborder la carte. "Full" = recto seul, "Split" = recto + verso une fois
  // la réponse révélée, chacun sa moitié du budget vertical.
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
    fontSize: 16,
    lineHeight: 23,
    color: theme.text,
    textAlign: 'center',
    marginTop: 12,
  },
  ficheHint: {
    fontSize: 12,
    color: theme.textSecondary,
    textAlign: 'center',
    marginTop: 12,
  },
  ficheBadge: {
    fontSize: 13,
    fontStyle: 'italic',
    color: theme.textSecondary,
  },
  separator: {
    height: 2,
    backgroundColor: theme.border,
    marginVertical: 20,
    borderRadius: 1,
    alignSelf: 'stretch',
  },
  cardText: {
    fontSize: 18,
    fontWeight: '500',
    lineHeight: 26,
    textAlign: 'center',
    color: theme.text,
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
  endSessionSubtitle: {
    fontSize: 18,
    fontWeight: '600',
    color: theme.textSecondary,
    textAlign: 'center',
    marginBottom: 12,
  },
  endSessionTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: theme.text,
    textAlign: 'center',
    marginBottom: 8,
  },
  endSessionMessage: {
    fontSize: 15,
    color: theme.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 20,
    paddingHorizontal: 16,
  },
  endSessionButtons: {
    width: '100%',
    flexDirection: 'row',
    gap: 16,
  },
  endSessionButton: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderRadius: 16,
    minHeight: 100,
  },
  continueButton: {
    backgroundColor: theme.primary,
    shadowColor: theme.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  stopButton: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
  },
  buttonIconContainer: {
    marginBottom: 8,
    padding: 4,
  },
  stopButtonText: {
    color: theme.textSecondary,
    fontSize: 17,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  stopButtonSubtext: {
    color: theme.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
});

  // Fonction pour afficher un toast
  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ visible: true, message, type });
  };

  // Fonction pour afficher une erreur
  const showError = (message: string) => {
    setErrorMessage(message);
    setShowErrorModal(true);
  };

  useEffect(() => {
    if (id && user) {
      fetchDeckAndCards();
    }
  }, [id, user]);

  // Hors ligne : la collection et ses cartes telles que gardées sur l'appareil, avec les
  // réponses pas encore envoyées. false si rien en cache.
  async function showCachedDeck(): Promise<boolean> {
    if (!id || !user) return false;
    const allCards = applyPending(await loadCardsCache<Card>(user.id), await pendingReviews(user.id));
    const deckCards = allCards
      .filter(card => card.deck_id === id)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const cachedDeck = (await loadDecksCache<Deck>(user.id)).find(d => d.id === id)
      ?? (deckCards[0]?.decks ? { ...deckCards[0].decks, id: String(id) } as Deck : null);
    if (!cachedDeck) return false;
    setDeck(cachedDeck);
    setCards(deckCards);
    setOffline(true);
    setLoading(false);
    return true;
  }

  async function fetchDeckAndCards() {
    if (!id || !user) return;

    try {
      // Récupérer les infos du deck
      const { data: deckData, error: deckError } = await supabase
        .from('decks')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .single();

      if (deckError) {
        // Hors ligne : collection et cartes depuis le cache (entraînement possible)
        if (isNetworkError(deckError) && (await showCachedDeck())) return;
        showError('Impossible de charger le deck');
        router.back();
        return;
      }

      // Récupérer les cartes du deck
      const { data: cardsData, error: cardsError } = await supabase
        .from('cards')
        .select('*')
        .eq('deck_id', id)
        .order('created_at', { ascending: false });

      if (cardsError) {
        if (isNetworkError(cardsError) && (await showCachedDeck())) return;
        showError('Impossible de charger les cartes');
      } else {
        setCards(cardsData || []);
        // Garde le cache hors ligne à jour (cartes ajoutées, modifiées, supprimées ici)
        mergeDeckCardsIntoCache(user.id, String(id), (cardsData || []).map((card: any) => ({
          ...card,
          decks: {
            user_id: user.id,
            name: deckData.name,
            color: deckData.color,
            both_directions: deckData.both_directions,
            speech_front_lang: deckData.speech_front_lang ?? null,
            speech_back_lang: deckData.speech_back_lang ?? null,
          },
        })));
      }

      setOffline(false);
      setDeck(deckData);
    } catch (err) {
      if (isNetworkError(err) && (await showCachedDeck())) return;
      showError('Une erreur est survenue');
    } finally {
      setLoading(false);
    }
  }

  // Mélange Fisher-Yates, utilisé pour démarrer et pour "Continuer" (remélanger)
  // le mode entraînement.
  const shuffleCards = (list: Card[]) => {
    const shuffled = [...list];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  };

  // Carte actuellement affichée en mode entraînement — dérivée de trainingCards/
  // currentCardIndex plutôt que dupliquée dans son propre state (l'ex card/[id].tsx
  // gardait un `card` séparé, synchronisé à la main à chaque changement de carte).
  const trainingCard = trainingCards[currentCardIndex];

  // Collection "deux sens" : environ une carte sur deux posée à l'envers (cf. utils/direction.ts)
  const withDirections = (list: Card[]) => assignDirections(list, () => !!deck?.both_directions);

  const handleToggleBothDirections = async (value: boolean) => {
    if (!deck) return;
    setDeck({ ...deck, both_directions: value });
    const { error } = await supabase.from('decks').update({ both_directions: value }).eq('id', deck.id);
    if (error) {
      logError('Deck.toggleBothDirections', error);
      setDeck({ ...deck, both_directions: !value });
      showError("Impossible d'enregistrer le réglage");
    }
  };

  const handleStartReview = () => {
    // Recherche ou catégorie active : on s'entraîne seulement sur les cartes affichées
    const pool = isFiltered ? visibleCards : cards;
    if (pool.length === 0) {
      showError(isFiltered ? 'Aucune carte ne correspond à ta recherche' : 'Ce deck ne contient aucune carte à réviser');
      return;
    }

    setTrainingCards(withDirections(shuffleCards(pool)));
    setTrainingSession(prev => prev + 1);
    setCurrentCardIndex(0);
    setShowAnswer(false);
    setRevealedSteps(1);
    setStreak(0);
    resetSessionTracking();
    fadeAnimation.setValue(0);
    scaleAnimation.setValue(1);
    setMode('training');
  };

  const resetSessionTracking = () => {
    setSessionResults({});
    sessionStartRef.current = Date.now();
    undoRef.current = null;
    setCanUndo(false);
  };

  // Retour à la liste depuis le mode entraînement (bouton retour ou bouton
  // matériel Android) — plus de navigation, donc rien à dépiler.
  const exitTraining = () => {
    setMode('list');
  };

  // Bouton retour matériel Android : en entraînement, on revient à la liste du
  // deck plutôt que de quitter l'écran (pas de route empilée, tout se passe ici).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mode === 'training') {
        exitTraining();
        return true;
      }
      return false;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Prêt à répondre : verso révélé, ou toutes les lignes de la fiche dévoilées.
  const trainingIsFiche = isFiche(trainingCard);
  const trainingFicheSteps = trainingIsFiche && trainingCard ? ficheSteps(trainingCard.front) : [];
  const answerReady = !!trainingCard && (trainingIsFiche ? revealedSteps >= trainingFicheSteps.length : showAnswer);

  // Raccourcis clavier (web) en mode entraînement : espace pour retourner la
  // carte (ou dévoiler la ligne suivante d'une fiche), flèche gauche / 1 pour
  // "à revoir", flèche droite / 2 pour "je savais" une fois la réponse affichée.
  useFocusEffect(
    useCallback(() => {
      const handleKeyPress = (event: KeyboardEvent) => {
        if (mode !== 'training' || showEndSessionModal) return;

        switch (event.key) {
          case ' ':
            event.preventDefault();
            handleToggleAnswer();
            break;
          case 'ArrowLeft':
          case '1':
            if (answerReady) {
              event.preventDefault();
              swipeRef.current?.swipe('left');
            }
            break;
          case 'ArrowRight':
          case '2':
            if (answerReady) {
              event.preventDefault();
              swipeRef.current?.swipe('right');
            }
            break;
        }
      };

      // `typeof window !== 'undefined'` n'est PAS un test fiable de "web
      // uniquement" ici : React Native définit global.window = global comme
      // polyfill, donc ce test passe aussi sur Android/iOS — mais
      // window.addEventListener n'y existe pas, ce qui plantait l'app
      // (TypeError: undefined is not a function) dès que ce hook se montait,
      // avant même d'atteindre le mode entraînement. Platform.OS est le seul
      // check fiable pour du code réellement web-only.
      if (Platform.OS === 'web') {
        window.addEventListener('keydown', handleKeyPress);
        return () => window.removeEventListener('keydown', handleKeyPress);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, showAnswer, revealedSteps, currentCardIndex, showEndSessionModal])
  );

  const handleToggleAnswer = () => {
    if (!trainingCard) return;

    // Fiche : chaque tap dévoile la ligne suivante ; une fois au bout, un tap
    // la replie sur son titre (même liberté que le flip/re-flip d'une carte).
    if (trainingIsFiche) {
      setRevealedSteps(prev => (prev >= trainingFicheSteps.length ? 1 : prev + 1));
      return;
    }

    if (!showAnswer) {
      setShowAnswer(true);
      Animated.timing(fadeAnimation, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }).start();
    } else {
      setShowAnswer(false);
      fadeAnimation.setValue(0);
    }
  };

  // Fonction pour passer à la carte suivante. queueLength : longueur de la file
  // APRÈS la réponse (une carte "à revoir" y est rajoutée à la fin), le state
  // trainingCards n'étant pas encore à jour à ce moment-là.
  const goToNextCard = (queueLength: number) => {
    if (queueLength <= 1) {
      // S'il n'y a qu'une seule carte, retourner à la liste du deck
      exitTraining();
      return;
    }

    const nextIndex = currentCardIndex + 1;

    // Vérifier si on arrive à la fin du deck
    if (nextIndex >= queueLength) {
      // On a fini toutes les cartes - proposer les options avec animation professionnelle
      undoRef.current = null;
      setCanUndo(false);
      setSessionDuration((Date.now() - sessionStartRef.current) / 1000);
      setShowEndSessionModal(true);
      startSummaryAnimation(summaryAnimation);

      // Animation d'entrée du modal
      Animated.parallel([
        Animated.timing(modalBackgroundAnimation, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.spring(modalScaleAnimation, {
          toValue: 1,
          tension: 100,
          friction: 8,
          useNativeDriver: true,
        }),
      ]).start();

      // Démarrer l'animation du cercle de progression après un délai
      setTimeout(() => {
        // Reset des animations
        circleProgressAnimation.setValue(0);
        checkScaleAnimation.setValue(0);

        // Animation du cercle de progression (2.5 secondes avec easing)
        Animated.timing(circleProgressAnimation, {
          toValue: 1,
          duration: 2500,
          useNativeDriver: false,
        }).start();

        // Animation du check qui apparaît après 2 secondes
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

    // Sinon, continuer normalement
    setShowAnswer(false);
    setRevealedSteps(1);
    fadeAnimation.setValue(0);
    setCurrentCardIndex(nextIndex);

    // Animation d'entrée pour la nouvelle carte
    scaleAnimation.setValue(0.8);
    Animated.spring(scaleAnimation, {
      toValue: 1,
      tension: 100,
      friction: 8,
      useNativeDriver: true,
    }).start();
  };

  const handleContinueReview = () => {
    // Remélanger les cartes, sans les doublons ajoutés par les "à revoir"
    const uniqueCards = Array.from(new Map(trainingCards.map(c => [c.id, c])).values());
    setTrainingCards(withDirections(shuffleCards(uniqueCards)));
    setTrainingSession(prev => prev + 1);
    resetSessionTracking();

    // Repartir à la première carte
    setCurrentCardIndex(0);

    // Réinitialiser l'état
    setShowAnswer(false);
    setRevealedSteps(1);
    fadeAnimation.setValue(0);

    // Reset des animations du modal
    circleProgressAnimation.setValue(0);
    checkScaleAnimation.setValue(0);
    modalBackgroundAnimation.setValue(0);
    modalScaleAnimation.setValue(0.8);

    // Fermer la modal avec animation
    Animated.parallel([
      Animated.timing(modalBackgroundAnimation, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(modalScaleAnimation, {
        toValue: 0.8,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setShowEndSessionModal(false);
    });

    // Animation d'entrée
    scaleAnimation.setValue(0.8);
    Animated.spring(scaleAnimation, {
      toValue: 1,
      tension: 100,
      friction: 8,
      useNativeDriver: true,
    }).start();
  };

  const handleEndReview = () => {
    // Animation de sortie du modal
    Animated.parallel([
      Animated.timing(modalBackgroundAnimation, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(modalScaleAnimation, {
        toValue: 0.8,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      // Reset des animations du modal
      circleProgressAnimation.setValue(0);
      checkScaleAnimation.setValue(0);
      modalBackgroundAnimation.setValue(0);
      modalScaleAnimation.setValue(0.8);
      setShowEndSessionModal(false);
      exitTraining();
    });
  };

  // Appelée une fois la carte sortie de l'écran (swipe ou bouton).
  // MODE ENTRAÎNEMENT - Pas de modification des stats réelles : "je savais" passe
  // à la suivante, "à revoir" remet la carte en fin de file.
  const handleAnswer = (direction: SwipeDirection) => {
    if (answeringRef.current || !trainingCard) return;
    answeringRef.current = true;

    const knewIt = direction === 'right';

    // Streak de réussites d'affilée : "je savais" l'incrémente, "à revoir" la remet à zéro
    setStreak(prev => (knewIt ? prev + 1 : 0));

    const queue = knewIt ? trainingCards : [...trainingCards, trainingCard];
    if (!knewIt) setTrainingCards(queue);
    // Seule la 1re réponse d'une carte compte pour le résumé ("sue du premier coup")
    if (!(trainingCard.id in sessionResults)) {
      setSessionResults({ ...sessionResults, [trainingCard.id]: knewIt });
    }

    undoRef.current = { queue: trainingCards, index: currentCardIndex, streak, results: sessionResults };
    setCanUndo(true);

    goToNextCard(queue.length);
    answeringRef.current = false;
  };

  // Revient sur la dernière réponse : la carte réapparaît face réponse (ou fiche
  // entièrement dévoilée), prête à être re-swipée.
  const handleUndo = () => {
    const previous = undoRef.current;
    if (!previous) return;
    undoRef.current = null;
    setCanUndo(false);

    const card = previous.queue[previous.index];
    setTrainingCards(previous.queue);
    setCurrentCardIndex(previous.index);
    setStreak(previous.streak);
    setSessionResults(previous.results);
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

  const handleDeleteCard = async () => {
    if (!selectedCard) {
      showError('Aucune carte sélectionnée');
      return;
    }

    setDeletingCard(true);

    try {
      const { error } = await supabase
        .from('cards')
        .delete()
        .eq('id', selectedCard.id);

      if (!error) removeCardImage(selectedCard.image_url);
      if (error) {
        throw error;
      }

      setSelectedCard(null);
      setShowDeleteCardConfirm(false);

      showToast('Carte supprimée avec succès !', 'success');
      fetchDeckAndCards();
    } catch (error: any) {
      showError(error.message || 'Impossible de supprimer la carte');
    } finally {
      setDeletingCard(false);
    }
  };


  const openEditCardModal = (card: Card) => {
    setCardToEdit(card);
  };

  const openDeleteCardConfirm = (card: Card) => {
    setSelectedCard(card);
    setShowDeleteCardConfirm(true);
  };

  const categories = cardCategories(cards);
  const visibleCards = filterAndSortCards(cards, {
    query,
    sort,
    // Catégorie disparue (dernière carte modifiée ou supprimée) : plus de filtre
    category: category && categories.includes(category) ? category : null,
  });
  const isFiltered = visibleCards.length !== cards.length;

  const renderCard = ({ item }: { item: Card }) => {
    const mastery = getCardMastery(
      item.stability,
      item.difficulty,
      item.lapses || 0
    );
    const masteryColor = MASTERY_COLORS[mastery] ?? '#8E8E93';
    const nextReviewLabel = formatNextReview(item.next_review);

    return (
      <Pressable
        style={styles.cardItem}
        onPress={() => {
          if (editMode) return;
          setSelectedCardForStats(item);
          setShowCardStatsModal(true);
        }}
      >
        <View style={styles.cardContent}>
          <Text style={styles.cardFront} numberOfLines={2}>
            {!!item.image_url && <Ionicons name="image-outline" size={15} color={theme.textSecondary} />}
            {!!item.image_url && ' '}
            <RichText text={cardTitle(item)} />
          </Text>
          {isFiche(item) ? (
            <Text style={[styles.cardBack, styles.ficheBadge]} numberOfLines={1}>
              Fiche · {ficheSteps(item.front).length} ligne{ficheSteps(item.front).length > 1 ? 's' : ''}
            </Text>
          ) : (
            <Text style={styles.cardBack} numberOfLines={2}>
              <RichText text={item.back} />
            </Text>
          )}
          {item.categories && item.categories.length > 0 && (
            <View style={styles.cardCategoriesContainer}>
              {item.categories.slice(0, 3).map((cat, index) => (
                <Text key={index} style={styles.cardCategory}>
                  {cat}
                </Text>
              ))}
              {item.categories.length > 3 && (
                <Text style={styles.cardCategory}>
                  +{item.categories.length - 3}
                </Text>
              )}
            </View>
          )}
          {/* Badges statut + prochaine révision */}
          <View style={styles.cardBadgeRow}>
            <View style={[staticStyles.badge, { backgroundColor: masteryColor }]}>
              <Text style={staticStyles.badgeText}>{MASTERY_LABELS[mastery] ?? mastery}</Text>
            </View>
            <View style={styles.reviewDateBadge}>
              <Text style={styles.reviewDateText}>{nextReviewLabel}</Text>
            </View>
          </View>
        </View>

        {editMode && (
          <View style={styles.cardActions}>
            <Pressable
              style={styles.editButton}
              onPress={() => openEditCardModal(item)}
            >
              <Ionicons name="pencil" size={18} color="#007AFF" />
            </Pressable>
            <Pressable
              style={styles.deleteButton}
              onPress={() => openDeleteCardConfirm(item)}
            >
              <Ionicons name="trash" size={18} color="#FF3B30" />
            </Pressable>
          </View>
        )}
      </Pressable>
    );
  };

  // Avant les returns anticipés (hook) et après handleAnswer (utilisé tel quel).
  const cardSwipe = useCardSwipe({
    enabled: mode === 'training' && answerReady,
    // trainingSession : une nouvelle session repartant au même index/longueur que
    // la précédente (ex. deck d'une carte) doit quand même recentrer la carte, sortie
    // de l'écran à la dernière réponse — sinon elle restait invisible.
    resetKey: `${trainingSession}-${currentCardIndex}-${trainingCards.length}`,
    onSwipe: handleAnswer,
  });
  const textTint = cardSwipe.tint(theme.text);
  swipeRef.current = cardSwipe; // pour les raccourcis clavier, déclarés plus haut

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.mainContent}>
          <Text style={styles.loadingText}>Chargement...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!deck) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.mainContent}>
          <Text style={styles.errorText}>Deck introuvable</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {mode === 'list' || !trainingCard ? (
      <View style={styles.mainContent}>
        {/* Header */}
        <View style={styles.headerSection}>
          <View style={styles.headerRow}>
            <Pressable style={styles.backButton} onPress={() => router.back()}>
              <Ionicons name="chevron-back" size={24} color={theme.primary} />
            </Pressable>
            <View style={styles.titleContainer}>
              <Text style={styles.mainTitle}>{deck.name}</Text>
              <View style={styles.titleUnderline} />
            </View>
            <Pressable
              style={[styles.optionsButton, editMode && styles.optionsButtonEditMode]}
              onPress={() => setEditMode(!editMode)}
            >
              <Ionicons
                name={editMode ? "checkmark" : "color-wand-outline"}
                size={24}
                color={editMode ? "#fff" : theme.primary}
                style={editMode ? {} : { transform: [{ scaleX: -1 }] }}
              />
            </Pressable>
          </View>
        </View>

      {/* Informations du deck */}
      <View style={styles.deckInfo}>
        {deck.description && (
          <Text style={styles.deckDescription}>{deck.description}</Text>
        )}
        <Text style={styles.deckStats}>
          {isFiltered ? `${visibleCards.length} sur ` : ''}
          {cards.length} carte{cards.length > 1 ? 's' : ''}
          {offline ? ' · hors ligne' : ''}
        </Text>
        {cards.some(canReverse) && (
          <View style={styles.directionRow}>
            <Ionicons name="swap-horizontal" size={18} color={theme.textSecondary} />
            <View style={staticStyles.directionTextWrap}>
              <Text style={styles.directionLabel}>Réviser dans les deux sens</Text>
              {deck.both_directions && (
                <Text style={styles.directionHint}>Parfois le verso en question, à toi de trouver le recto</Text>
              )}
            </View>
            <ToggleSwitch value={!!deck.both_directions} onValueChange={handleToggleBothDirections} />
          </View>
        )}
      </View>

      {/* Boutons d'action */}
      <View style={styles.actionButtons}>
        {visibleCards.length > 0 && (
          <Pressable style={styles.reviewButton} onPress={() => { setEditMode(false); handleStartReview(); }}>
            <Ionicons name="play" size={24} color="#fff" />
            <Text style={staticStyles.reviewButtonText}>
              {isFiltered ? `S'entraîner (${visibleCards.length})` : "S'entraîner"}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Liste des cartes */}
      {cards.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="library-outline" size={80} color="#ccc" />
          <Text style={styles.emptyText}>Aucune carte</Text>
          <Text style={styles.emptySubtext}>
            Commencez par ajouter votre première carte !
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.listTools}>
            <View style={styles.searchRow}>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={18} color={theme.textSecondary} />
                <TextInput
                  style={styles.searchInput}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Rechercher une carte"
                  placeholderTextColor={theme.textSecondary}
                  returnKeyType="search"
                  autoCorrect={false}
                />
                {query.length > 0 && (
                  <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Effacer la recherche">
                    <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
                  </Pressable>
                )}
              </View>
              <Pressable
                style={styles.sortButton}
                onPress={() => setShowSortMenu(!showSortMenu)}
                accessibilityLabel={`Trier : ${CARD_SORT_LABELS[sort]}`}
              >
                <Ionicons name="swap-vertical" size={20} color={sort === 'recent' ? theme.textSecondary : theme.primary} />
              </Pressable>
            </View>
            {showSortMenu && (
              <View style={styles.sortMenu}>
                {(Object.keys(CARD_SORT_LABELS) as CardSort[]).map(key => (
                  <Pressable
                    key={key}
                    style={styles.sortOption}
                    onPress={() => { setSort(key); setShowSortMenu(false); }}
                  >
                    <Text style={[styles.sortOptionText, key === sort && { color: theme.primary, fontWeight: '700' }]}>
                      {CARD_SORT_LABELS[key]}
                    </Text>
                    {key === sort && <Ionicons name="checkmark" size={18} color={theme.primary} />}
                  </Pressable>
                ))}
              </View>
            )}
            {categories.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {[null, ...categories].map(cat => {
                  const active = cat === category;
                  return (
                    <Pressable
                      key={cat ?? '__all'}
                      style={[styles.categoryChip, active && styles.categoryChipActive]}
                      onPress={() => setCategory(active ? null : cat)}
                    >
                      <Text style={[styles.categoryChipText, active && staticStyles.chipTextActive]}>
                        {cat ?? 'Toutes'}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
          <FlatList
            data={visibleCards}
            renderItem={renderCard}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContainer}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={styles.noResult}>Aucune carte ne correspond.</Text>}
          />
        </>
      )}

        {/* Ajout de carte : bouton flottant bleu, comme sur l'accueil (bleu = carte,
            vert = collection sur l'écran Collections) */}
        <Pressable
          style={styles.fab}
          onPress={() => { setEditMode(false); setShowAddModal(true); }}
          accessibilityLabel="Ajouter une carte"
        >
          <Ionicons name="add" size={28} color="#fff" />
        </Pressable>
      </View>
      ) : (
      <View style={styles.mainContent}>
        {/* Header (mode entraînement) — réutilise headerSection/headerRow, les
            styles du header de la liste du deck (donc de tous les autres écrans),
            au lieu d'un floatingHeader séparé dont le padding/margin ne matchait
            jamais vraiment, peu importe comment on essayait de le recaler. Même
            style = même position, garanti.
            alignItems: 'flex-start' en override (au lieu du 'center' hérité de
            headerRow) : ici headerCenter est plus haut que 48 (pastille nom + compteur
            empilés, comme en révision globale), donc 'center' recentrait verticalement
            le bouton retour/StreakFlame et les décalait vers le bas par rapport au
            reste de l'app — 'flex-start' les recale en haut, comme la topBar de
            l'accueil (qui n'a pas d'alignItems, donc stretch = top pour des
            enfants à hauteur fixe). */}
        <View style={styles.headerSection}>
          <View style={[styles.headerRow, { alignItems: 'flex-start' }]}>
            <Pressable style={styles.backButton} onPress={exitTraining}>
              <Ionicons name="chevron-back" size={24} color={theme.primary} />
            </Pressable>
            <View style={styles.headerCenter}>
              <Text style={styles.deckName}>{deck.name}</Text>
              {trainingCards.length > 1 && (
                <Text style={styles.cardProgress}>
                  {currentCardIndex + 1} / {trainingCards.length}
                </Text>
              )}
              {canUndo && !showEndSessionModal && <UndoButton onPress={handleUndo} />}
            </View>
            {/* Largeur fixe 48x48, StreakFlame centré dedans : le badge s'élargit avec
                le nombre de jours (minWidth 48 + padding), ce qui, laissé en enfant flex
                direct, grignote l'espace du bloc titre et décale le texte du deck à
                chaque changement de streak. Même parade que la topBar de l'accueil
                (boîte fixe + centrage dedans) : la largeur comptée dans le flex layout
                ne bouge plus, seul le débordement visuel est centré dessus. */}
            <View style={{ width: 48, height: 48, justifyContent: 'center', alignItems: 'center' }}>
              <StreakFlame streak={streak} />
            </View>
          </View>
        </View>

        {/* Container principal - Zone cliquable */}
        {/* Le swipe est capté par cette View, ancêtre du Pressable qui tient le
            toucher — voir l'en-tête de components/SwipeableCard.tsx. */}
        <View style={styles.mainContent} {...cardSwipe.panHandlers}>
        <Pressable
          style={styles.mainContent}
          onPress={handleToggleAnswer}
        >
          {/* Carte principale - toujours centrée.
              Transform (scale) et swipe (translateX/rotate) animent chacun sur leur
              propre Animated.View — voir le commentaire sur cardScaleWrapper plus haut. */}
          <View style={styles.cardContainer}>
            <Animated.View style={[styles.cardScaleWrapper, { transform: [{ scale: scaleAnimation }] }]}>
            <SwipeableCard swipe={cardSwipe}>
            {/* Bordure qui vire au vert / rouge pendant le glissé (voir useCardSwipe) */}
            <Animated.View style={[styles.card, { borderBottomColor: cardSwipe.tint(theme.primary) }]}>
              <View style={styles.trainingCardContent}>
                {/* Lecture à voix haute : coin haut droit de la carte pour la question */}
                <SpeakButton
                  text={trainingIsFiche ? trainingFicheSteps.slice(0, revealedSteps).join('. ') : questionText(trainingCard)}
                  lang={speechLangFor(deck, 'question', !!trainingCard.reversed)}
                />
                {trainingIsFiche ? (
                  <>
                    {/* Fiche : lignes dévoilées une à une, défile vers la dernière
                        dévoilée quand ça dépasse la hauteur de la carte. */}
                    <View style={styles.questionSection}>
                      <ScrollView
                        ref={ficheScrollRef}
                        style={styles.textScrollFiche}
                        contentContainerStyle={styles.textScrollContent}
                        showsVerticalScrollIndicator={false}
                        bounces={false}
                        overScrollMode="never"
                        onContentSizeChange={() => ficheScrollRef.current?.scrollToEnd({ animated: true })}
                      >
                        <CardImage uri={trainingCard.image_url} />
                        {trainingFicheSteps.slice(0, revealedSteps).map((line, index) => (
                          <Animated.Text key={index} selectable={false} style={[index === 0 ? styles.cardText : styles.ficheLine, { color: textTint }]}>
                            <RichText text={line} />
                          </Animated.Text>
                        ))}
                      </ScrollView>
                    </View>
                    <Text style={styles.ficheHint}>
                      {answerReady
                        ? 'Fiche terminée'
                        : `Touchez pour la suite · ${revealedSteps}/${trainingFicheSteps.length}`}
                    </Text>
                  </>
                ) : (
                  <>
                    {/* Section Question - toujours visible. Défile en interne plutôt que
                        de déborder de la carte sur les textes longs (voir cardMaxHeight
                        plus haut). */}
                    <View style={styles.questionSection}>
                      <ScrollView
                        style={showAnswer ? styles.textScrollSplit : styles.textScrollFull}
                        contentContainerStyle={styles.textScrollContent}
                        showsVerticalScrollIndicator={false}
                        bounces={false}
                        overScrollMode="never"
                      >
                        {trainingCard.reversed && (
                          <Ionicons name="swap-horizontal" size={18} color={theme.textSecondary} style={{ alignSelf: 'center', marginBottom: 6 }} />
                        )}
                        {!trainingCard.reversed && <CardImage uri={trainingCard.image_url} compact={showAnswer} />}
                        <Animated.Text selectable={false} style={[styles.cardText, { color: textTint }]}>
                          <RichText text={questionText(trainingCard)} />
                        </Animated.Text>
                      </ScrollView>
                    </View>

                    {/* Séparateur quand la réponse est affichée */}
                    {showAnswer && <View style={styles.separator} />}

                    {/* Section Réponse - apparaît avec animation, même parade de scroll */}
                    {showAnswer && (
                      <Animated.View
                        style={[
                          styles.answerSection,
                          { opacity: fadeAnimation }
                        ]}
                      >
                        {/* Coin haut droit de la partie réponse, juste sous le séparateur */}
                        <SpeakButton
                          text={answerText(trainingCard)}
                          lang={speechLangFor(deck, 'answer', !!trainingCard.reversed)} style={speakAnswerStyle}
                        />
                        <ScrollView
                          style={styles.textScrollSplit}
                          contentContainerStyle={styles.textScrollContent}
                          showsVerticalScrollIndicator={false}
                          bounces={false}
                          overScrollMode="never"
                        >
                          {trainingCard.reversed && <CardImage uri={trainingCard.image_url} compact />}
                          <Animated.Text selectable={false} style={[styles.cardText, { color: textTint }]}>
                            <RichText text={answerText(trainingCard)} />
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
          </View>

          {/* Réponses ("À revoir" / "Je savais"), une fois la réponse affichée ou la
              fiche entièrement dévoilée */}
          {answerReady && (
            <Pressable
              style={styles.difficultyContainer}
              onPress={(e) => e.stopPropagation()}
            >
              <AnswerButtons onAnswer={cardSwipe.swipe} />

              {/* Indicateur de progression */}
              <View style={styles.cardStatsContainer}>
                <Text style={styles.cardStatsText}>
                  Win Streak: {trainingCard.repetitions || 0} •
                  Facilité: {difficultyToEasePercent(trainingCard.difficulty) ?? '—'}% •
                  Statut: {getCardMastery(
                    trainingCard.stability,
                    trainingCard.difficulty,
                    trainingCard.lapses || 0
                  )}
                </Text>
              </View>
            </Pressable>
          )}
        </Pressable>
        </View>
      </View>
      )}

      {/* Toast */}
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        onHide={() => setToast({ ...toast, visible: false })}
      />


      {/* Modal de confirmation de suppression de carte */}
      <ConfirmModal
        visible={showDeleteCardConfirm}
        title="Supprimer la carte"
        message={`Êtes-vous sûr de vouloir supprimer cette carte ? Cette action ne peut pas être annulée.`}
        onConfirm={handleDeleteCard}
        onCancel={() => {
          setShowDeleteCardConfirm(false);
          setSelectedCard(null);
        }}
        confirmText="Supprimer"
        cancelText="Annuler"
        confirmColor="#FF3B30"
        isLoading={deletingCard}
      />

      {/* Modal d'erreur */}
      <ConfirmModal
        visible={showErrorModal}
        title="Erreur"
        message={errorMessage}
        onConfirm={() => setShowErrorModal(false)}
        onCancel={() => setShowErrorModal(false)}
        confirmText="OK"
        cancelText=""
        confirmColor="#007AFF"
      />

      {/* Modal stats d'une carte */}
      <CardStatsModal
        visible={showCardStatsModal}
        card={selectedCardForStats}
        onClose={() => setShowCardStatsModal(false)}
      />

      {/* Modal d'ajout de carte */}
      <AddCardModal
        visible={showAddModal}
        onClose={() => setShowAddModal(false)}
        onCardAdded={() => {
          fetchDeckAndCards();
          setShowAddModal(false);
          showToast('Carte ajoutée avec succès !', 'success');
        }}
        deckId={id} // Deck spécifique = pas de sélection
      />

      {/* Modal de modification de carte */}
      <EditCardModal
        card={cardToEdit}
        deckId={id}
        onClose={() => setCardToEdit(null)}
        onSaved={() => {
          showToast('Carte modifiée avec succès !', 'success');
          fetchDeckAndCards();
        }}
        onError={showError}
      />

      {/* Modal de fin de session (mode entraînement) */}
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
            {
              opacity: modalBackgroundAnimation,
            }
          ]}
        >
          <Animated.View
            style={[
              styles.endSessionModal,
              {
                transform: [{ scale: modalScaleAnimation }],
              }
            ]}
          >
            {/* Animation professionnelle avec cercle et icône */}
            <View style={styles.iconContainer}>
              <View style={styles.progressCircleContainer}>
                <ProfessionalProgressCircle
                  progress={circleProgressAnimation}
                  size={100}
                  isDark={isDark}
                />
                <AnimatedSuccessIcon scale={checkScaleAnimation} />
              </View>
            </View>

            <Text style={styles.endSessionTitle}>
              Bravo !
            </Text>

            <Text style={styles.endSessionSubtitle}>
              Vous avez terminé toutes les cartes
            </Text>

            <Text style={styles.endSessionMessage}>
              Continuez pour réviser à nouveau ou terminez votre session.
            </Text>

            <SessionSummary
              results={sessionResults}
              durationSeconds={sessionDuration}
              progress={summaryAnimation}
            />

            <View style={styles.endSessionButtons}>
              {/* Bouton Terminer */}
              <Pressable
                style={[styles.endSessionButton, styles.stopButton]}
                onPress={handleEndReview}
              >
                <View style={styles.buttonIconContainer}>
                  <Ionicons name="home-outline" size={22} color={theme.textSecondary} />
                </View>
                <Text style={styles.stopButtonText}>Terminer</Text>
                <Text style={styles.stopButtonSubtext}>Retour au deck</Text>
              </Pressable>

              {/* Bouton Continuer */}
              <Pressable
                style={[styles.endSessionButton, styles.continueButton]}
                onPress={handleContinueReview}
              >
                <View style={styles.buttonIconContainer}>
                  <Ionicons name="refresh-outline" size={22} color="#fff" />
                </View>
                <Text style={staticStyles.continueButtonText}>Continuer</Text>
                <Text style={staticStyles.continueButtonSubtext}>Remélanger</Text>
              </Pressable>
            </View>
          </Animated.View>
        </Animated.View>
      </Modal>
    </SafeAreaView>
  );
}
