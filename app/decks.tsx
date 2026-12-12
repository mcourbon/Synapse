// app/decks.tsx
import { View, Text, StyleSheet, FlatList, Pressable, Alert, Modal, TextInput } from 'react-native';
import { useEffect, useState, useRef } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { logError } from '../lib/logger';
import { Deck } from '../types/database';
import AddDeckModal from '../components/AddDeckModal';
import SpeechLanguageField, { SpeechLangs } from '../components/SpeechLanguageField';
import { cleanSpeechLang, isSpeechEnabled } from '../utils/speech';
import ConfirmModal from '../components/ConfirmModal';
import Toast from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';
import { useRouter, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { useTheme } from '../contexts/ThemeContext';
import { masteryBreakdown, MasteryBreakdown } from '../utils/engagement';
import { MASTERY_COLORS } from '../utils/cardMastery';
import { cardMatches, normalizeText } from '../utils/cardFilter';
import { cardTitle, isFiche } from '../utils/fiche';
import { removeCardImage } from '../lib/cardImages';
import { isNetworkError, saveDecksCache, loadDecksCache, loadCardsCache, pendingReviews, applyPending } from '../lib/offline';
import RichText from '../components/RichText';

// Couleurs hardcodées — module level (iOS safe, jamais dans StyleSheet inside component)
const MAX_SEARCH_RESULTS = 50;

type SearchCard = { id: string; deck_id: string; front: string; back: string | null; categories: string[] | null };

const staticStyles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  saveButtonDisabledLight: { backgroundColor: '#ccc' },
  saveButtonDisabledDark: { backgroundColor: '#404040' },
  saveButtonTextDisabledLight: { color: '#999' },
  saveButtonTextDisabledDark: { color: '#888' },
  // Barre de progression d'une collection : maîtrisées, bien parties, en apprentissage
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    marginBottom: 4,
  },
  progressTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  // Un seul vert, du plus foncé (maîtrisées) au plus clair (en apprentissage) : plus c'est rempli et foncé, mieux c'est
  progressMastered: { backgroundColor: MASTERY_COLORS['maîtrisé'] },
  progressSolid: { backgroundColor: MASTERY_COLORS['maîtrisé'] + '8C' },
  progressLearning: { backgroundColor: MASTERY_COLORS['maîtrisé'] + '40' },
  progressLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: MASTERY_COLORS['maîtrisé'],
    minWidth: 76,
    textAlign: 'right',
  },
});

export default function Decks() {
  const [decks, setDecks] = useState<Deck[]>([]);
  // Collections lues depuis le cache (pas de réseau) : modifications indisponibles
  const [offline, setOffline] = useState(false);
  // Progression (maîtrise des cartes) de chaque collection, par id
  const [progress, setProgress] = useState<Record<string, MasteryBreakdown>>({});
  // Recherche dans toutes les collections (textes des cartes chargés avec la progression)
  const [searchCards, setSearchCards] = useState<SearchCard[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const router = useRouter();
  const { user } = useAuth();
  const { theme, isDark } = useTheme();
  const [editMode, setEditMode] = useState(false);
  const [showEditDeckModal, setShowEditDeckModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [selectedDeck, setSelectedDeck] = useState<Deck | null>(null);
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckDescription, setNewDeckDescription] = useState('');
  const [newDeckSpeech, setNewDeckSpeech] = useState<SpeechLangs>({ front: null, back: null });
  const [editingDeck, setEditingDeck] = useState(false);
  const [deletingDeck, setDeletingDeck] = useState(false);
  const [toast, setToast] = useState({ visible: false, message: '', type: 'success' as 'success' | 'error' });
  const editDeckPressStartedOnOverlay = useRef(false);
  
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
    },
    content: {
      flex: 1,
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
    loadingText: {
      textAlign: 'center',
      fontSize: 18,
      color: theme.textSecondary,
      marginTop: 50,
    },
    listContainer: {
      padding: 20,
      paddingBottom: 110, // la dernière collection ne passe pas sous le bouton flottant
    },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface,
      borderRadius: 12,
      paddingHorizontal: 12,
      marginHorizontal: 20,
      marginBottom: 4,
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
    searchSection: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.textSecondary,
      textTransform: 'uppercase',
      marginBottom: 10,
      marginTop: 4,
    },
    searchResult: {
      backgroundColor: theme.surface,
      padding: 14,
      borderRadius: 12,
      marginBottom: 10,
      borderLeftWidth: 6,
    },
    searchResultFront: {
      fontSize: 15,
      fontWeight: '600',
      color: theme.text,
    },
    searchResultBack: {
      fontSize: 14,
      color: theme.textSecondary,
      marginTop: 2,
    },
    searchResultDeck: {
      fontSize: 12,
      color: theme.textSecondary,
      marginTop: 6,
      fontWeight: '600',
    },
    searchEmpty: {
      textAlign: 'center',
      color: theme.textSecondary,
      fontSize: 15,
      marginTop: 30,
    },
    deckCard: {
      backgroundColor: theme.surface,
      padding: 20,
      borderRadius: 12,
      marginBottom: 15,
      borderLeftWidth: 8,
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
    deckName: {
      fontSize: 18,
      fontWeight: 'bold',
      color: theme.text,
      flex: 1,
      marginRight: 12,
      lineHeight: 24,
    },
    deckCardCount: {
      fontSize: 13,
      color: theme.textSecondary,
      marginTop: 2,
      marginBottom: 4,
    },
    deckDescription: {
      fontSize: 14,
      color: theme.textSecondary,
      marginBottom: 8,
      lineHeight: 20,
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
    editButton: {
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
editButtonActive: {
  backgroundColor: theme.primary,
},
statsContainer: {
  paddingHorizontal: 20,
  paddingVertical: 0,
  marginBottom: 14,
},
statsText: {
  fontSize: 14,
  color: theme.textSecondary,
  fontWeight: '600',
  textAlign: 'center',
},
fab: {
  position: 'absolute',
  bottom: 30,
  right: 30,
  width: 56,
  height: 56,
  borderRadius: 16,
  backgroundColor: theme.success,
  justifyContent: 'center',
  alignItems: 'center',
  shadowColor: theme.shadow,
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.3,
  shadowRadius: 4.65,
  elevation: 8,
},
deckContent: {
  flex: 1,
},
deckActions: {
  flexDirection: 'row',
  gap: 8,
},
editDeckButton: {
  width: 36,
  height: 36,
  borderRadius: 18,
  backgroundColor: `${theme.primary}20`,
  justifyContent: 'center',
  alignItems: 'center',
},
deleteDeckButton: {
  width: 36,
  height: 36,
  borderRadius: 18,
  backgroundColor: `${theme.error}20`,
  justifyContent: 'center',
  alignItems: 'center',
},
editDeckContainer: {
  backgroundColor: theme.surface,
  borderRadius: 16,
  padding: 24,
  width: '90%',
  maxWidth: 400,
  shadowColor: theme.shadow,
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.3,
  shadowRadius: 8,
  elevation: 8,
},
editDeckLabel: {
  fontSize: 16,
  fontWeight: '600',
  color: theme.text,
  marginBottom: 12,
},
editDeckInput: {
  backgroundColor: theme.background,
  borderWidth: 2,
  borderColor: theme.primary,
  borderRadius: 12,
  padding: 15,
  fontSize: 16,
  color: theme.text,
  marginBottom: 8,
},
editDeckButtons: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  marginTop: 16,
},
cancelButton: {
  fontSize: 16,
  color: theme.primary,
},
saveButton: {
  backgroundColor: theme.primary,
  paddingHorizontal: 16,
  paddingVertical: 8,
  borderRadius: 8,
},
  });

  useFocusEffect(
    useCallback(() => {
      if (user) {
        fetchDecks();
      }
    }, [user])
  );

  useEffect(() => {
    if (user) {
      fetchDecks();
    }
  }, [user]);

  async function fetchDecks() {
    if (!user) return;

    try {
      const { data, error } = await supabase
        .from('decks')
        .select('*, cards(count)')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) {
        logError('Decks.fetchDecks', error);
        if (!isNetworkError(error) || !(await showCachedDecks())) {
          Alert.alert('Erreur', 'Impossible de charger les decks');
        }
      } else {
        setOffline(false);
        setDecks(data || []);
        saveDecksCache(user.id, data || []);
        fetchProgress();
      }
    } catch (error) {
      // Exception réseau (hors-ligne, timeout) : même retour utilisateur que l'erreur Supabase
      logError('Decks.fetchDecks', error);
      if (!isNetworkError(error) || !(await showCachedDecks())) {
        Alert.alert('Erreur', 'Impossible de charger les decks');
      }
    } finally {
      setLoading(false);
    }
  }

  // Hors ligne : dernières collections et cartes connues (gardées par l'accueil et ici).
  // Renvoie false s'il n'y a rien en cache.
  async function showCachedDecks(): Promise<boolean> {
    if (!user) return false;
    const cached = await loadDecksCache<Deck>(user.id);
    if (cached.length === 0) return false;
    setOffline(true);
    setDecks(cached);
    const cards = applyPending(await loadCardsCache<any>(user.id), await pendingReviews(user.id));
    applyProgress(cards);
    return true;
  }

  // Niveau de maîtrise des cartes, regroupé par collection (barre sous chaque collection)
  async function fetchProgress() {
    if (!user) return;
    const { data, error } = await supabase
      .from('cards')
      .select('id, deck_id, front, back, categories, stability, difficulty, lapses, decks!inner(user_id)')
      .eq('decks.user_id', user.id);
    if (error || !data) {
      if (error) logError('Decks.fetchProgress', error);
      if (error && isNetworkError(error)) {
        applyProgress(applyPending(await loadCardsCache<any>(user.id), await pendingReviews(user.id)));
      }
      return;
    }
    applyProgress(applyPending(data, await pendingReviews(user.id)));
  }

  function applyProgress(data: any[]) {
    const byDeck: Record<string, any[]> = {};
    for (const card of data) (byDeck[card.deck_id] ||= []).push(card);
    const next: Record<string, MasteryBreakdown> = {};
    for (const [deckId, cards] of Object.entries(byDeck)) next[deckId] = masteryBreakdown(cards);
    setProgress(next);
    setSearchCards(data.map((card: any) => ({
      id: card.id, deck_id: card.deck_id, front: card.front, back: card.back, categories: card.categories,
    })));
  }

  const searching = query.trim().length > 0;
  const deckById = new Map(decks.map(deck => [deck.id, deck]));
  const matchingDecks = searching
    ? decks.filter(deck => normalizeText(deck.name).includes(normalizeText(query)))
    : decks;
  const matchingCards = searching
    ? searchCards.filter(card => deckById.has(card.deck_id) && cardMatches(card, query)).slice(0, MAX_SEARCH_RESULTS)
    : [];

  const renderSearchCard = ({ item }: { item: SearchCard }) => {
    const deck = deckById.get(item.deck_id);
    return (
      <Pressable
        style={[styles.searchResult, { borderLeftColor: deck?.color || '#007AFF' }]}
        onPress={() => router.push({ pathname: '/deck/[id]', params: { id: item.deck_id, q: query.trim() } })}
      >
        <Text style={styles.searchResultFront} numberOfLines={2}><RichText text={cardTitle({ front: item.front, back: item.back || "" })} /></Text>
        {!!item.back && !isFiche({ back: item.back }) && (
          <Text style={styles.searchResultBack} numberOfLines={1}><RichText text={item.back} /></Text>
        )}
        <Text style={styles.searchResultDeck} numberOfLines={1}>{deck?.name}</Text>
      </Pressable>
    );
  };

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
  setToast({ visible: true, message, type });
};

const handleUpdateDeck = async () => {
  const trimmedName = newDeckName.trim();
  const trimmedDescription = newDeckDescription.trim();

  if (!trimmedName) {
    Alert.alert('Erreur', 'Le nom ne peut pas être vide');
    return;
  }

  if (trimmedName.length > 50) {
    Alert.alert('Erreur', 'Le nom ne peut pas dépasser 50 caractères');
    return;
  }

  if (!selectedDeck || !user) {
    Alert.alert('Erreur', 'Impossible de modifier la collection');
    return;
  }

  setEditingDeck(true);

  try {
    const { error } = await supabase
      .from('decks')
      .update({
        name: trimmedName,
        description: trimmedDescription || null,
        // Colonnes de la migration 20261212120000 : envoyées seulement si la lecture est ou
        // était activée, pour qu'une base sans la migration accepte toujours la modification.
        ...((isSpeechEnabled(selectedDeck) || newDeckSpeech.front || newDeckSpeech.back) ? {
          speech_front_lang: cleanSpeechLang(newDeckSpeech.front),
          speech_back_lang: cleanSpeechLang(newDeckSpeech.back),
        } : {}),
      })
      .eq('id', selectedDeck.id)
      .eq('user_id', user.id);

    if (error) throw error;

    setShowEditDeckModal(false);
    showToast('Collection modifiée avec succès !', 'success');
    fetchDecks();
  } catch (error: any) {
    Alert.alert('Erreur', error.message || 'Impossible de modifier la collection');
  } finally {
    setEditingDeck(false);
  }
};

const handleDeleteDeck = async () => {
  if (!selectedDeck || !user) {
    Alert.alert('Erreur', 'Impossible de supprimer la collection');
    return;
  }

  setDeletingDeck(true);

  try {
    // Images des cartes, retirées du stockage une fois les cartes supprimées
    const { data: withImages } = await supabase
      .from('cards')
      .select('image_url')
      .eq('deck_id', selectedDeck.id)
      .not('image_url', 'is', null);

    // Supprimer d'abord toutes les cartes
    const { error: cardsError } = await supabase
      .from('cards')
      .delete()
      .eq('deck_id', selectedDeck.id);

    if (cardsError) throw cardsError;
    (withImages || []).forEach((card: any) => removeCardImage(card.image_url));

    // Puis supprimer le deck
    const { error: deckError } = await supabase
      .from('decks')
      .delete()
      .eq('id', selectedDeck.id)
      .eq('user_id', user.id);

    if (deckError) throw deckError;

    setShowDeleteConfirm(false);
    showToast('Collection supprimée avec succès !', 'success');
    fetchDecks();
  } catch (error: any) {
    Alert.alert('Erreur', error.message || 'Impossible de supprimer la collection');
  } finally {
    setDeletingDeck(false);
  }
};

  const handleDeckAdded = () => {
    fetchDecks(); // Recharger la liste des decks
    setShowAddModal(false);
    showToast('Collection créée avec succès !', 'success');
  };

  const renderDeck = ({ item }: { item: Deck }) => (
  <Pressable 
    style={[
      styles.deckCard,
      { borderLeftColor: item.color || '#007AFF' }
    ]}
    onPress={() => {
      if (!editMode) {
        router.push(`/deck/${item.id}`);
      }
    }}
    disabled={editMode}
  >
    <View style={styles.deckContent}>
      <Text
        style={styles.deckName}
        numberOfLines={2}
        ellipsizeMode="tail"
      >
        {item.name}
      </Text>
      <Text style={styles.deckCardCount}>
        {(() => { const count = (item as any).cards?.[0]?.count ?? 0; return `${count} carte${count > 1 ? 's' : ''}`; })()}
      </Text>
      {progress[item.id]?.total > 0 && (() => {
        const p = progress[item.id];
        const width = (n: number) => ({ width: `${(n / p.total) * 100}%` as const });
        return (
          <View style={staticStyles.progressRow}>
            <View style={[staticStyles.progressTrack, { backgroundColor: theme.border }]}>
              <View style={[staticStyles.progressMastered, width(p.mastered)]} />
              <View style={[staticStyles.progressSolid, width(p.solid)]} />
              <View style={[staticStyles.progressLearning, width(p.learning)]} />
            </View>
            <Text style={staticStyles.progressLabel}>{p.masteredPercent} % maîtrisé</Text>
          </View>
        );
      })()}
      {item.description && (
        <Text style={styles.deckDescription} numberOfLines={2}>
          {item.description}
        </Text>
      )}
    </View>
    
    <View style={[styles.deckActions, { opacity: editMode ? 1 : 0 }]}>
      <Pressable 
        style={styles.editDeckButton}
        onPress={() => {
          if (editMode) {
            setSelectedDeck(item);
            setNewDeckName(item.name);
            setNewDeckDescription(item.description || '');
            setNewDeckSpeech({ front: item.speech_front_lang ?? null, back: item.speech_back_lang ?? null });
            setShowEditDeckModal(true);
          }
        }}
        disabled={!editMode}
      >
        <Ionicons name="pencil" size={18} color="#007AFF" />
      </Pressable>
      <Pressable 
        style={styles.deleteDeckButton}
        onPress={() => {
          if (editMode) {
            setSelectedDeck(item);
            setShowDeleteConfirm(true);
          }
        }}
        disabled={!editMode}
      >
        <Ionicons name="trash" size={18} color="#FF3B30" />
      </Pressable>
    </View>
  </Pressable>
);

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.mainContent}>
          <Text style={styles.loadingText}>Chargement...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.mainContent}>
        <View style={styles.content}>
          {/* Header avec bouton retour intégré */}
          <View style={styles.headerSection}>
            <View style={styles.headerRow}>
              <Pressable style={styles.backButton} onPress={() => router.back()}>
                <Ionicons name="chevron-back" size={24} color={theme.primary} />
              </Pressable>
              <View style={styles.titleContainer}>
                <Text style={styles.mainTitle}>Mes Collections</Text>
                <View style={styles.titleUnderline} />
              </View>
              <Pressable 
                style={[styles.editButton, editMode && styles.editButtonActive]} 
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

          {/* Stats */}
            <View style={styles.statsContainer}>
              <Text style={styles.statsText}>
                {decks.length} collection{decks.length > 1 ? 's' : ''}
                {offline ? ' · hors ligne' : ''}
              </Text>
            </View>

            {decks.length > 0 && (
              <View style={styles.searchBox}>
                <Ionicons name="search" size={18} color={theme.textSecondary} />
                <TextInput
                  style={styles.searchInput}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Rechercher dans toutes les cartes"
                  placeholderTextColor={theme.textSecondary}
                  returnKeyType="search"
                  autoCorrect={false}
                />
                {searching && (
                  <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Effacer la recherche">
                    <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
                  </Pressable>
                )}
              </View>
            )}


          {decks.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="albums-outline" size={80} color={theme.textSecondary} />
              <Text style={styles.emptyText}>Aucune collection trouvée</Text>
              <Text style={styles.emptySubtext}>
                Créez-en une pour commencer !
              </Text>
            </View>
          ) : searching ? (
            <FlatList
              data={matchingCards}
              renderItem={renderSearchCard}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContainer}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              ListHeaderComponent={
                <>
                  {matchingDecks.length > 0 && (
                    <>
                      <Text style={styles.searchSection}>Collections</Text>
                      {matchingDecks.map(deck => <View key={deck.id}>{renderDeck({ item: deck })}</View>)}
                    </>
                  )}
                  {matchingCards.length > 0 && (
                    <Text style={styles.searchSection}>
                      Cartes{matchingCards.length >= MAX_SEARCH_RESULTS ? ` (${MAX_SEARCH_RESULTS} premières)` : ''}
                    </Text>
                  )}
                </>
              }
              ListEmptyComponent={
                matchingDecks.length === 0 ? <Text style={styles.searchEmpty}>Aucun résultat.</Text> : null
              }
            />
          ) : (
            <FlatList
              data={decks}
              renderItem={renderDeck}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContainer}
              showsVerticalScrollIndicator={false}       
            />
          )}
        </View>

        {/* Bouton flottant d'ajout de collection : même place que celui de l'accueil,
            en vert pour le distinguer (ici on crée une collection, pas une carte) */}
        <Pressable
          style={styles.fab}
          onPress={() => { setEditMode(false); setShowAddModal(true); }}
          accessibilityLabel="Ajouter une collection"
        >
          <Ionicons name="add" size={28} color="#fff" />
        </Pressable>

        {/* Modal d'ajout de deck */}
        <AddDeckModal
          visible={showAddModal}
          onClose={() => setShowAddModal(false)}
          onDeckAdded={handleDeckAdded}
        />
      </View>

      {/* Toast */}
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        onHide={() => setToast({ ...toast, visible: false })}
      />

{/* Modal de modification du nom */}
<Modal
  visible={showEditDeckModal}
  transparent
  animationType="fade"
  onRequestClose={() => setShowEditDeckModal(false)}
  statusBarTranslucent
  navigationBarTranslucent
>
  <Pressable
    style={staticStyles.modalOverlay}
    onPressIn={(e: any) => {
      // Le pointerdown est fiable pour savoir où le geste a réellement démarré
      // (contrairement au relâchement, utilisé par une sélection de texte qui dérape).
      editDeckPressStartedOnOverlay.current = e.target === e.currentTarget;
    }}
    onPress={() => {
      if (editDeckPressStartedOnOverlay.current) setShowEditDeckModal(false);
    }}
  >
    <Pressable
      style={styles.editDeckContainer}
      onPress={() => {}}
    >
      <Text style={styles.editDeckLabel}>Nom</Text>
      <TextInput
        style={[styles.editDeckInput, { outlineWidth: 0, borderColor: theme.primary }]}
        value={newDeckName}
        onChangeText={setNewDeckName}
        autoFocus
        maxLength={100}
        placeholder="Nom de la collection"
        placeholderTextColor={theme.textMuted}
        selectionColor="#007AFF"
        underlineColorAndroid="transparent"
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 }}>
        {newDeckName.length > 50 && (
          <Text style={{ fontSize: 12, color: '#E53E3E', fontWeight: '500' }}>
            ⚠️ Max 50 caractères
          </Text>
        )}
        <Text style={{ fontSize: 12, color: newDeckName.length > 50 ? '#E53E3E' : theme.textSecondary, marginLeft: 'auto' }}>
          {newDeckName.length}/50
        </Text>
      </View>
      <Text style={styles.editDeckLabel}>Description (optionnelle)</Text>
      <TextInput
        style={[styles.editDeckInput, { outlineWidth: 0, borderColor: theme.border, minHeight: 80, textAlignVertical: 'top' }]}
        value={newDeckDescription}
        onChangeText={setNewDeckDescription}
        placeholder="Description de la collection"
        placeholderTextColor={theme.textMuted}
        selectionColor="#007AFF"
        underlineColorAndroid="transparent"
        multiline
        maxLength={200}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 16 }}>
        <Text style={{ fontSize: 12, color: theme.textSecondary }}>
          {newDeckDescription.length}/200
        </Text>
      </View>
      <View style={{ marginBottom: 20 }}>
        <SpeechLanguageField value={newDeckSpeech} onChange={setNewDeckSpeech} disabled={editingDeck} />
      </View>
      <View style={styles.editDeckButtons}>
        <Pressable onPress={() => setShowEditDeckModal(false)}>
          <Text style={styles.cancelButton}>Annuler</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            if (editingDeck || !newDeckName.trim() || newDeckName.length > 50) return;
            handleUpdateDeck();
          }}
          style={[
            styles.saveButton,
            (editingDeck || !newDeckName.trim() || newDeckName.length > 50) && (isDark ? staticStyles.saveButtonDisabledDark : staticStyles.saveButtonDisabledLight)
          ]}
        >
          <Text style={[
            staticStyles.saveButtonText,
            (editingDeck || !newDeckName.trim() || newDeckName.length > 50) && (isDark ? staticStyles.saveButtonTextDisabledDark : staticStyles.saveButtonTextDisabledLight)
          ]}>
            {editingDeck ? 'Modification...' : 'Enregistrer'}
          </Text>
        </Pressable>
      </View>
    </Pressable>
  </Pressable>
</Modal>

{/* Modal de confirmation de suppression */}
<ConfirmModal
  visible={showDeleteConfirm}
  title="Supprimer la collection"
  message={`Êtes-vous sûr de vouloir supprimer "${selectedDeck?.name}" ? Cette action supprimera également toutes les cartes et ne peut pas être annulée.`}
  onConfirm={handleDeleteDeck}
  onCancel={() => setShowDeleteConfirm(false)}
  confirmText="Supprimer"
  cancelText="Annuler"
  confirmColor="#FF3B30"
  isLoading={deletingDeck}
/>
    </SafeAreaView>
  );
}