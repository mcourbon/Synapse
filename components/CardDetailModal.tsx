// components/CardDetailModal.tsx
// Fenêtre d'une carte, ouverte d'un tap dans la liste d'une collection (app/deck/[id].tsx).
// - Recto et verso se modifient sur place. Le champ de saisie est toujours là, transparent,
//   posé sur le texte mis en forme : un tap tombe dedans et place le curseur à l'endroit
//   touché (au focus, le texte mis en forme s'efface et le champ devient visible). La sortie
//   du champ (tap ailleurs, OK, fermeture) enregistre. Une seule case à la fois.
// - Corbeille en haut à gauche : même confirmation que partout ailleurs (ConfirmModal).
// - Image, catégories et type de carte restent dans EditCardModal (« Image, catégories… »).
// - Dessous : maîtrise, win streak, lapses, facilité, intervalle, prochaine révision.
// Remplace l'ancien CardStatsModal + le mode édition (baguette) de l'écran collection.
import {
  View, Text, Modal, Pressable, ScrollView, Animated, Platform, StyleSheet, TextInput,
  Keyboard, LayoutAnimation, useWindowDimensions,
} from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { supabase } from '../lib/supabase';
import { logError } from '../lib/logger';
import { Card } from '../types/database';
import { getCardMastery, difficultyToEasePercent } from '../utils/fsrs';
import { MASTERY_COLORS, MASTERY_LABELS, formatNextReview } from '../utils/cardMastery';
import { isFiche, CARD_TEXT_MAX_LENGTH, FICHE_MAX_LENGTH } from '../utils/fiche';
import { canReverse, reverseItem } from '../utils/direction';
import { useFormatting } from './FormatButtons';
import FormatButtons from './FormatButtons';
import RichText from './RichText';
import CardImage from './CardImage';
import ConfirmModal from './ConfirmModal';

type Side = 'front' | 'back';
type SaveState = { side: Side; kind: 'saving' | 'saved' | 'error'; message?: string } | null;

const BACK_MAX_LENGTH = 300;
const SAVED_VISIBLE_MS = 1600;

interface CardDetailModalProps {
  visible: boolean;
  card: Card | null;
  onClose: () => void;
  /** Recto ou verso enregistré sur place. */
  onCardUpdated: (card: Card) => void;
  /** Supprime la carte ; true si c'est fait (la fenêtre se ferme alors). */
  onDelete: (card: Card) => Promise<boolean>;
  /** Ouvre la modification complète (image, catégories, type). La fenêtre se ferme d'abord. */
  onEditMore: (card: Card) => void;
  /** Collection en "deux sens" : stats de chaque sens (planning séparé). */
  bothDirections?: boolean;
}

const staticStyles = StyleSheet.create({
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  badgeText: { fontSize: 11, fontWeight: '600', color: '#fff' },
  statValYellow: { color: '#F59E0B', fontSize: 24, fontWeight: '700' },
  statValRed: { color: '#EF4444', fontSize: 24, fontWeight: '700' },
  statValBlue: { color: '#3B82F6', fontSize: 24, fontWeight: '700' },
  statValGray: { color: '#8E8E93', fontSize: 24, fontWeight: '700' },
  savedText: { color: '#10B981', fontSize: 12, fontWeight: '600' },
  errorText: { color: '#EF4444', fontSize: 12, fontWeight: '600' },
  okText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  hiddenInput: { color: 'transparent' },
  statsOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  statsSheetShadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 15,
  },
});

export default function CardDetailModal({ visible, card, onClose, onCardUpdated, onDelete, onEditMore, bothDirections = false }: CardDetailModalProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const pressStartedOnOverlay = useRef(false);
  const scrollRef = useRef<ScrollView>(null);

  // Copie locale : l'affichage suit les modifications sans attendre la liste.
  const [current, setCurrent] = useState<Card | null>(card);
  const [editing, setEditing] = useState<Side | null>(null);
  const [draft, setDraft] = useState('');
  const editingRef = useRef<Side | null>(null);
  const draftRef = useRef('');
  const currentRef = useRef<Card | null>(card);
  const [inputHeight, setInputHeight] = useState(22);
  const inputRefs = useRef<Record<Side, TextInput | null>>({ front: null, back: null });
  const textHeights = useRef<Record<Side, number>>({ front: 22, back: 22 });
  const fieldY = useRef<Record<Side, number>>({ front: 0, back: 0 });
  const [saveState, setSaveState] = useState<SaveState>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Stats affichées : sens normal (recto -> verso) ou inverse, collections "deux sens"
  const [statsReversed, setStatsReversed] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  editingRef.current = editing;
  draftRef.current = draft;
  currentRef.current = current;

  // Nouvelle carte ouverte : on repart de zéro
  useEffect(() => {
    if (!visible) return;
    setCurrent(card);
    setEditing(null);
    setSaveState(null);
    setConfirmDelete(false);
    setDeleting(false);
    setStatsReversed(false);
    fadeAnim.setValue(0);
    Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
  }, [visible, card?.id]);

  useEffect(() => () => { if (savedTimer.current) clearTimeout(savedTimer.current); }, []);

  // Clavier : la fenêtre passe en haut de l'écran et se raccourcit pour rester au-dessus,
  // que le système redimensionne la fenêtre ou non.
  useEffect(() => {
    if (!visible) return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, e => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setKeyboardHeight(e.endCoordinates.height);
      const side = editingRef.current;
      if (side) setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, fieldY.current[side] - 8), animated: true }), 60);
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setKeyboardHeight(0);
    });
    return () => { show.remove(); hide.remove(); };
  }, [visible]);

  const fiche = current ? isFiche(current) : false;
  const maxLength = editing === 'back' ? BACK_MAX_LENGTH : fiche ? FICHE_MAX_LENGTH : CARD_TEXT_MAX_LENGTH;
  const formatting = useFormatting(draft, setDraft, maxLength);

  const flashSaved = (side: Side) => {
    setSaveState({ side, kind: 'saved' });
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaveState(s => (s?.kind === 'saved' ? null : s)), SAVED_VISIBLE_MS);
  };

  /** Termine la saisie en cours et l'enregistre si le texte a changé. */
  const commit = async () => {
    const side = editingRef.current;
    const before = currentRef.current;
    if (!side || !before) return;
    editingRef.current = null;
    setEditing(null);

    const value = draftRef.current.trim();
    if (value === before[side]) return;
    if (!value) {
      setSaveState({ side, kind: 'error', message: side === 'front' ? 'Le recto ne peut pas être vide' : 'Le verso ne peut pas être vide' });
      return;
    }

    const updated = { ...before, [side]: value };
    setCurrent(updated);
    setSaveState({ side, kind: 'saving' });
    const { error } = await supabase.from('cards').update({ [side]: value }).eq('id', before.id);
    if (error) {
      logError('CardDetailModal.commit', error);
      // On remet l'ancien texte, sauf si une autre modification est passée entre-temps
      setCurrent(c => (c && c.id === before.id && c[side] === value ? { ...c, [side]: before[side] } : c));
      setSaveState({ side, kind: 'error', message: 'Non enregistré, vérifie ta connexion' });
      return;
    }
    flashSaved(side);
    onCardUpdated(updated);
  };

  /** Appelé au focus du champ (le curseur est déjà là où on a touché). */
  const startEditing = (side: Side) => {
    if (!current || deleting) return;
    if (editingRef.current === side) return;
    if (editingRef.current) commit();
    formatting.ref.current = inputRefs.current[side];
    setDraft(current[side]);
    draftRef.current = current[side];
    setInputHeight(textHeights.current[side]);
    editingRef.current = side;
    setEditing(side);
    setSaveState(s => (s?.side === side && s.kind !== 'saving' ? null : s));
  };

  /** Tap dans la case mais hors du texte (libellé, marges) : curseur en fin de texte. */
  const focusSide = (side: Side) => {
    if (!current || editingRef.current === side) return;
    const input: any = inputRefs.current[side];
    const end = current[side].length;
    input?.focus();
    setTimeout(() => {
      input?.setSelection?.(end, end); // natif
      input?.setSelectionRange?.(end, end); // web
    }, 30);
  };

  const fadeOutThen = (after: () => void) => {
    Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }).start(() => after());
  };

  const handleClose = () => {
    commit();
    Keyboard.dismiss();
    fadeOutThen(onClose);
  };

  const askDelete = () => {
    commit();
    Keyboard.dismiss();
    setConfirmDelete(true);
  };

  const cancelDelete = () => {
    if (deleting) return;
    setConfirmDelete(false);
  };

  const confirmDeletion = async () => {
    if (!current || deleting) return;
    setDeleting(true);
    const ok = await onDelete(current);
    setDeleting(false);
    setConfirmDelete(false);
    if (ok) fadeOutThen(onClose);
  };

  const openEditMore = () => {
    if (!current) return;
    const target = { ...current };
    commit();
    Keyboard.dismiss();
    fadeOutThen(() => onEditMore(target));
  };

  const keyboardOpen = keyboardHeight > 0;
  const sheetMaxHeight = keyboardOpen
    ? Math.max(220, windowHeight - keyboardHeight - insets.top - 24)
    : windowHeight * 0.85; // pas de % : hauteur de référence erronée du Modal sur Android (cf. InfoModal.tsx)

  const styles = StyleSheet.create({
    statsSheet: {
      backgroundColor: theme.surface,
      borderRadius: 28,
      width: '100%',
      maxWidth: 420,
      maxHeight: sheetMaxHeight,
      overflow: 'hidden',
    },
    header: {
      height: 80,
      borderBottomWidth: 1,
      borderBottomColor: theme.border + '40',
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 22,
    },
    statsSheetTitle: {
      flex: 1,
      fontSize: 18,
      fontWeight: '700',
      color: theme.text,
      textAlign: 'center',
      letterSpacing: -0.3,
    },
    roundButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: theme.border + '30',
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border + '50',
    },
    trashButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: theme.error + '18',
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.error + '35',
    },
    statsBody: {
      padding: 20,
    },
    side: {
      backgroundColor: theme.background,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingTop: 8,
      paddingBottom: 14,
      borderWidth: 2,
      borderColor: 'transparent',
    },
    sideEditing: {
      borderColor: theme.primary,
      backgroundColor: theme.primary + '0D',
    },
    sideGap: {
      height: 10,
    },
    sideLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      height: 30,
      marginBottom: 4,
    },
    sideLabel: {
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.8,
      color: theme.textSecondary,
    },
    sideActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    okButton: {
      backgroundColor: theme.primary,
      height: 28,
      paddingHorizontal: 12,
      borderRadius: 8,
      justifyContent: 'center',
    },
    counter: {
      fontSize: 11,
      color: theme.textSecondary,
      marginRight: 2,
    },
    frontText: {
      fontSize: 16,
      fontWeight: '600',
      color: theme.text,
      lineHeight: 22,
    },
    backText: {
      fontSize: 15,
      color: theme.text,
      lineHeight: 21,
    },
    ficheTitle: {
      fontWeight: '700',
    },
    input: {
      padding: 0,
      margin: 0,
      textAlignVertical: 'top',
    },
    moreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 14,
      paddingHorizontal: 4,
      marginTop: 4,
      marginBottom: 12,
    },
    moreText: {
      flex: 1,
      fontSize: 14,
      fontWeight: '600',
      color: theme.primary,
    },
    directionSwitch: {
      flexDirection: 'row',
      backgroundColor: theme.background,
      borderRadius: 12,
      padding: 3,
      marginBottom: 12,
    },
    directionOption: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 9,
      alignItems: 'center',
    },
    directionOptionActive: {
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    directionText: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.textSecondary,
    },
    directionTextActive: {
      color: theme.primary,
    },
    statsMasteryBanner: {
      borderRadius: 14,
      paddingVertical: 14,
      alignItems: 'center',
      marginBottom: 16,
    },
    statsGrid: {
      marginBottom: 14,
    },
    statsRow: {
      flexDirection: 'row',
    },
    statsCell: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 18,
    },
    statsDividerV: {
      width: 1,
      backgroundColor: theme.border + '50',
    },
    statsDividerH: {
      height: 1,
      backgroundColor: theme.border + '50',
    },
    statsCellLabel: {
      fontSize: 11,
      color: theme.textSecondary,
      fontWeight: '500',
      marginTop: 4,
      textAlign: 'center',
    },
    statsCellValuePrimary: {
      fontSize: 22,
      fontWeight: '700',
      color: theme.primary,
    },
    statsNextReview: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderTopWidth: 1,
      borderTopColor: theme.border + '50',
      paddingTop: 14,
      marginTop: 2,
    },
    statsNextReviewLabel: {
      fontSize: 13,
      color: theme.textSecondary,
    },
    statsNextReviewValue: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.primary,
    },
  });

  /** Une case recto ou verso : texte mis en forme, ou champ de saisie quand on l'édite. */
  const renderSide = (side: Side, label: string) => {
    if (!current) return null;
    const isEditing = editing === side;
    const status = saveState?.side === side ? saveState : null;
    const textStyle = side === 'front' && !fiche ? styles.frontText : styles.backText;
    const limit = side === 'back' ? BACK_MAX_LENGTH : fiche ? FICHE_MAX_LENGTH : CARD_TEXT_MAX_LENGTH;

    return (
      <Pressable
        onPress={() => focusSide(side)}
        onLayout={e => { fieldY.current[side] = e.nativeEvent.layout.y; }}
        style={[styles.side, isEditing && styles.sideEditing]}
        accessibilityRole="button"
        accessibilityLabel={isEditing ? undefined : `Modifier le ${label.toLowerCase()}`}
      >
        <View style={styles.sideLabelRow}>
          <Text style={styles.sideLabel}>{label.toUpperCase()}</Text>
          {isEditing ? (
            <View style={styles.sideActions}>
              {draft.length > limit * 0.8 && <Text style={styles.counter}>{draft.length}/{limit}</Text>}
              <FormatButtons formatting={formatting} />
              <Pressable style={styles.okButton} onPress={() => { commit(); Keyboard.dismiss(); }} hitSlop={6} accessibilityLabel="Valider">
                <Text style={staticStyles.okText}>OK</Text>
              </Pressable>
            </View>
          ) : status?.kind === 'saving' ? (
            <Text style={styles.counter}>Enregistrement…</Text>
          ) : status?.kind === 'saved' ? (
            <View style={styles.sideActions}>
              <Ionicons name="checkmark-circle" size={15} color="#10B981" />
              <Text style={staticStyles.savedText}>Enregistré</Text>
            </View>
          ) : (
            <Ionicons name="pencil" size={14} color={theme.textSecondary + '90'} />
          )}
        </View>

        <View>
          {!isEditing && (
            <Text style={textStyle} onLayout={e => { textHeights.current[side] = e.nativeEvent.layout.height; }}>
              {fiche && side === 'front' ? (
                // Fiche : la 1re ligne est le titre (même taille que le reste, pour que le
                // champ transparent posé dessus place le curseur au bon endroit)
                <>
                  <Text style={styles.ficheTitle}><RichText text={current.front.split('\n')[0]} /></Text>
                  {current.front.includes('\n') && <RichText text={'\n' + current.front.split('\n').slice(1).join('\n')} />}
                </>
              ) : (
                <RichText text={current[side]} />
              )}
            </Text>
          )}
          <TextInput
            ref={el => { inputRefs.current[side] = el; }}
            value={isEditing ? draft : current[side]}
            onChangeText={setDraft}
            onFocus={() => startEditing(side)}
            onSelectionChange={e => { if (editingRef.current === side) formatting.onSelectionChange(e); }}
            onBlur={() => { if (editingRef.current === side) commit(); }}
            onContentSizeChange={e => {
              if (editingRef.current === side) setInputHeight(Math.max(22, e.nativeEvent.contentSize.height));
            }}
            multiline
            maxLength={limit}
            scrollEnabled={false}
            editable={!deleting}
            // Hors saisie, le champ est transparent : pas de soulignement du correcteur par-dessus le texte
            spellCheck={isEditing}
            style={[
              textStyle,
              styles.input,
              isEditing ? { height: inputHeight } : [StyleSheet.absoluteFill, staticStyles.hiddenInput],
              Platform.OS === 'web' && ({ outlineWidth: 0 } as any),
            ]}
            placeholder={isEditing ? (side === 'front' ? (fiche ? 'Titre, puis une info par ligne' : 'Question') : 'Réponse') : undefined}
            placeholderTextColor={theme.textMuted}
            selectionColor={theme.primary}
          />
        </View>

        {status?.kind === 'error' && !isEditing && (
          <Text style={[staticStyles.errorText, { marginTop: 6 }]}>{status.message}</Text>
        )}
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} animationType="none" transparent={true} onRequestClose={handleClose} statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={{ flex: 1, opacity: fadeAnim }}>
        <Pressable
          style={[
            staticStyles.statsOverlay,
            keyboardOpen
              ? { justifyContent: 'flex-start', paddingTop: insets.top + 12 }
              : { justifyContent: 'center' },
          ]}
          onPressIn={(e: any) => {
            // Le pointerdown est fiable pour savoir où le geste a réellement démarré
            // (contrairement au relâchement, utilisé par une sélection de texte qui dérape).
            pressStartedOnOverlay.current = e.target === e.currentTarget;
          }}
          onPress={() => {
            if (pressStartedOnOverlay.current) handleClose();
          }}
        >
          <Pressable
            style={[styles.statsSheet, staticStyles.statsSheetShadow, current && {
              borderWidth: 2,
              borderColor: (MASTERY_COLORS[getCardMastery(
                current.stability,
                current.difficulty,
                current.lapses || 0
              )] ?? '#8E8E93') + '70',
            }]}
            onPress={e => e.stopPropagation()}
          >
            {current && (() => {
              const showDirections = bothDirections && canReverse(current);
              // Sens inverse : même carte, planning lu dans les colonnes rev_*
              const stats = showDirections && statsReversed ? reverseItem(current) : current;
              const mastery = getCardMastery(stats.stability, stats.difficulty, stats.lapses || 0);
              const masteryColor = MASTERY_COLORS[mastery] ?? '#8E8E93';
              const streak = stats.repetitions || 0;
              const lapses = stats.lapses || 0;
              const ease = difficultyToEasePercent(stats.difficulty);
              const easeLabel = ease == null ? '—' : `${ease}%`;
              const nextReviewLabel = formatNextReview(stats.next_review);
              const interval = stats.interval || 0;
              const neverReviewed = !stats.repetitions && !stats.last_reviewed;
              const intervalLabel = neverReviewed ? '—' : interval === 0 ? '< 1j' : `${interval}j`;

              return (
                <>
                  <View style={styles.header}>
                    <Pressable style={styles.trashButton} onPress={askDelete} hitSlop={6} accessibilityLabel="Supprimer la carte">
                      <Ionicons name="trash-outline" size={18} color={theme.error} />
                    </Pressable>
                    <Text style={styles.statsSheetTitle}>{fiche ? 'Fiche' : 'Carte'}</Text>
                    <Pressable style={styles.roundButton} onPress={handleClose} hitSlop={6} accessibilityLabel="Fermer">
                      <Ionicons name="close" size={20} color={theme.textSecondary} />
                    </Pressable>
                  </View>

                  <ScrollView
                    ref={scrollRef}
                    style={styles.statsBody}
                    contentContainerStyle={{ paddingBottom: 24 }}
                    showsVerticalScrollIndicator={false}
                    bounces={Platform.OS === 'ios'}
                    keyboardShouldPersistTaps="handled"
                  >
                    <CardImage uri={current.image_url} />
                    {/* Fiche : pas de verso, tout est dans le recto */}
                    {renderSide('front', fiche ? 'Fiche' : 'Recto')}
                    {!fiche && <View style={styles.sideGap} />}
                    {!fiche && renderSide('back', 'Verso')}

                    <Pressable style={styles.moreRow} onPress={openEditMore} accessibilityRole="button">
                      <Ionicons name="options-outline" size={18} color={theme.primary} />
                      <Text style={styles.moreText}>Image, catégories, type de carte</Text>
                      <Ionicons name="chevron-forward" size={16} color={theme.primary} />
                    </Pressable>

                    {/* Deux sens : chaque sens a son planning, donc ses stats */}
                    {showDirections && (
                      <View style={styles.directionSwitch}>
                        {[false, true].map(rev => (
                          <Pressable
                            key={String(rev)}
                            style={[styles.directionOption, statsReversed === rev && styles.directionOptionActive]}
                            onPress={() => setStatsReversed(rev)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: statsReversed === rev }}
                          >
                            <Text style={[styles.directionText, statsReversed === rev && styles.directionTextActive]}>
                              {rev ? 'Verso → Recto' : 'Recto → Verso'}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    )}

                    {/* Mastery banner */}
                    <View style={[styles.statsMasteryBanner, { backgroundColor: masteryColor + '20' }]}>
                      <View style={[staticStyles.badge, { backgroundColor: masteryColor, paddingHorizontal: 14, paddingVertical: 6 }]}>
                        <Text style={[staticStyles.badgeText, { fontSize: 13 }]}>{MASTERY_LABELS[mastery] ?? mastery}</Text>
                      </View>
                    </View>

                    {/* Grille 2x2 */}
                    <View style={styles.statsGrid}>
                      <View style={styles.statsRow}>
                        <View style={styles.statsCell}>
                          <Text style={staticStyles.statValYellow}>{streak}</Text>
                          <Text style={styles.statsCellLabel}>Win Streak</Text>
                        </View>
                        <View style={styles.statsDividerV} />
                        <View style={styles.statsCell}>
                          <Text style={lapses > 0 ? staticStyles.statValRed : staticStyles.statValGray}>{lapses}</Text>
                          <Text style={styles.statsCellLabel}>Lapses</Text>
                        </View>
                      </View>
                      <View style={styles.statsDividerH} />
                      <View style={styles.statsRow}>
                        <View style={styles.statsCell}>
                          <Text style={ease == null ? staticStyles.statValGray : ease >= 50 ? staticStyles.statValBlue : staticStyles.statValRed}>{easeLabel}</Text>
                          <Text style={styles.statsCellLabel}>Facilité</Text>
                        </View>
                        <View style={styles.statsDividerV} />
                        <View style={styles.statsCell}>
                          <Text style={styles.statsCellValuePrimary}>{intervalLabel}</Text>
                          <Text style={styles.statsCellLabel}>Intervalle</Text>
                        </View>
                      </View>
                    </View>

                    {/* Prochaine révision */}
                    <View style={styles.statsNextReview}>
                      <Ionicons name="calendar-outline" size={14} color={theme.textSecondary} />
                      <Text style={styles.statsNextReviewLabel}>Prochaine révision</Text>
                      <Text style={styles.statsNextReviewValue}>{nextReviewLabel}</Text>
                    </View>
                  </ScrollView>
                </>
              );
            })()}
          </Pressable>
        </Pressable>

        {/* Dans le Modal de la fiche, pour s'afficher par-dessus (iOS n'empile pas deux Modals frères) */}
        <ConfirmModal
          visible={confirmDelete}
          title={fiche ? 'Supprimer la fiche' : 'Supprimer la carte'}
          message={`Êtes-vous sûr de vouloir supprimer cette ${fiche ? 'fiche' : 'carte'} ? Cette action ne peut pas être annulée.`}
          onConfirm={confirmDeletion}
          onCancel={cancelDelete}
          confirmText="Supprimer"
          cancelText="Annuler"
          confirmColor="#FF3B30"
          isLoading={deleting}
        />
      </Animated.View>
    </Modal>
  );
}
