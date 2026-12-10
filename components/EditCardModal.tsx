// components/EditCardModal.tsx
// Modal "Modifier la carte" de l'écran collection (app/deck/[id].tsx), sorti tel quel de
// cet écran : recto/verso ou fiche, jusqu'à 3 catégories (12 caractères max) avec les
// catégories déjà utilisées dans la collection proposées par fréquence, et un aperçu.
import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Modal, TextInput, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { logError } from '../lib/logger';
import { Card } from '../types/database';
import { useTheme } from '../contexts/ThemeContext';
import CardTypeToggle from './CardTypeToggle';
import { isFiche, CARD_TEXT_MAX_LENGTH, FICHE_MAX_LENGTH } from '../utils/fiche';
import { useFormatting, LabelWithFormat } from './FormatButtons';
import CardImageField, { CardImageValue } from './CardImageField';
import { uploadCardImage, removeCardImage } from '../lib/cardImages';


interface EditCardModalProps {
  /** Carte à modifier ; null = modal fermé. */
  card: Card | null;
  deckId: string;
  onClose: () => void;
  /** Appelé après l'enregistrement réussi (le modal se ferme via onClose). */
  onSaved: () => void;
  onError: (message: string) => void;
}

// Couleurs hardcodées — module level (iOS safe, jamais dans StyleSheet inside component)
const staticStyles = StyleSheet.create({
  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  saveButtonDisabledLight: { backgroundColor: '#666666' },
  saveButtonDisabledDark: { backgroundColor: '#404040' },
  saveButtonTextDisabledLight: { color: '#f5f5f5' },
  saveButtonTextDisabledDark: { color: '#888888' },
});

/** Catégories déjà utilisées dans la collection, des plus fréquentes aux plus rares. */
async function fetchExistingCategories(deckId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('cards')
    .select('categories')
    .eq('deck_id', deckId)
    .not('categories', 'is', null);
  if (error) throw error;

  const allCategories: string[] = (data || [])
    .filter(item => item.categories && Array.isArray(item.categories))
    .flatMap(item => item.categories)
    .filter(Boolean);

  const categoryCount = allCategories.reduce((acc, cat) => {
    acc[cat] = (acc[cat] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  // Tri par fréquence décroissante, puis par ordre alphabétique
  return Object.keys(categoryCount).sort((a, b) => {
    const countDiff = categoryCount[b] - categoryCount[a];
    return countDiff !== 0 ? countDiff : a.localeCompare(b);
  });
}

export default function EditCardModal({ card, deckId, onClose, onSaved, onError }: EditCardModalProps) {
  const { theme, isDark } = useTheme();

  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [isFicheCard, setIsFicheCard] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [currentCategoryInput, setCurrentCategoryInput] = useState('');
  const [existingCategories, setExistingCategories] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [image, setImage] = useState<CardImageValue>(null);

  // Ouverture : on repart de la carte, et on charge les catégories de la collection
  useEffect(() => {
    if (!card) return;
    setFront(card.front);
    setBack(card.back);
    setImage(card.image_url ? { url: card.image_url } : null);
    setIsFicheCard(isFiche(card));
    setCategories(card.categories || []);
    setCurrentCategoryInput('');
    setExistingCategories([]);
    fetchExistingCategories(deckId)
      .then(setExistingCategories)
      .catch(error => logError('EditCardModal.fetchExistingCategories', error));
  }, [card, deckId]);

  // Sans saisie : catégories récentes ; avec saisie : celles qui la contiennent.
  // Jamais celles déjà sélectionnées.
  const query = currentCategoryInput.trim().toLowerCase();
  const filteredCategories = existingCategories.filter(
    cat => !categories.includes(cat) && (!query || cat.toLowerCase().includes(query))
  );
  const categoryTitle = query
    ? (filteredCategories.length > 0 ? 'Correspondances :' : 'Aucune correspondance')
    : 'Catégories récentes :';

  const frontMaxLength = isFicheCard ? FICHE_MAX_LENGTH : CARD_TEXT_MAX_LENGTH;
  const frontFormat = useFormatting(front, setFront, frontMaxLength);
  const backFormat = useFormatting(back, setBack, 300);
  const canSave = !!front.trim() && front.length <= frontMaxLength && (isFicheCard || !!back.trim());

  const addCategory = () => {
    const trimmedCategory = currentCategoryInput.trim();
    if (!trimmedCategory) return;

    if (trimmedCategory.length > 12) {
      onError('Les catégories sont limitées à 12 caractères');
      return;
    }
    if (categories.includes(trimmedCategory)) {
      onError('Cette catégorie existe déjà');
    } else if (categories.length < 3) {
      setCategories([...categories, trimmedCategory]);
      setCurrentCategoryInput('');
    }
  };

  const handleCategoryInputChange = (text: string) => {
    if (text.length <= 12) setCurrentCategoryInput(text);
  };

  const removeCategory = (categoryToRemove: string) => {
    setCategories(categories.filter(cat => cat !== categoryToRemove));
  };

  const selectCategory = (selectedCategory: string) => {
    if (!categories.includes(selectedCategory) && categories.length < 3) {
      setCategories([...categories, selectedCategory]);
      setCurrentCategoryInput('');
    }
  };

  const handleSave = async () => {
    if (saving || !canSave) return;
    if (!card) {
      onError('Aucune carte sélectionnée');
      return;
    }

    setSaving(true);
    let uploadedUrl: string | null = null;
    try {
      // Image : nouvelle (envoyée maintenant), inchangée, ou enlevée
      const previousUrl = card.image_url ?? null;
      if (image && 'asset' in image) {
        const { data } = await supabase.auth.getUser();
        if (!data.user) throw new Error('Connexion requise pour ajouter une image');
        uploadedUrl = await uploadCardImage(data.user.id, image.asset);
      }
      const nextUrl = uploadedUrl ?? (image && 'url' in image ? image.url : null);

      const { error } = await supabase
        .from('cards')
        .update({
          front: front.trim(),
          back: isFicheCard ? '' : back.trim(),
          categories: categories.length > 0 ? categories : null,
          ...(nextUrl !== previousUrl ? { image_url: nextUrl } : {}),
        })
        .eq('id', card.id);
      if (error) throw error;
      // Ancienne image remplacée ou enlevée : on la retire du stockage
      if (previousUrl && previousUrl !== nextUrl) removeCardImage(previousUrl);

      onClose();
      onSaved();
    } catch (error: any) {
      removeCardImage(uploadedUrl); // envoyée mais carte pas enregistrée
      onError(error.message || 'Impossible de modifier la carte');
    } finally {
      setSaving(false);
    }
  };

  const styles = StyleSheet.create({
    modalContainer: {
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
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 20,
      paddingVertical: 15,
      width: '100%',
      maxWidth: 500,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    cancelButton: {
      fontSize: 16,
      color: theme.primary,
    },
    modalTitle: {
      fontSize: 18,
      fontWeight: 'bold',
      color: theme.text,
    },
    saveButton: {
      backgroundColor: theme.primary,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 8,
    },
    modalContent: {
      flex: 1,
      padding: 20,
      width: '100%',
      maxWidth: 500,
    },
    inputGroup: {
      marginBottom: 20,
    },
    label: {
      fontSize: 16,
      fontWeight: '600',
      color: theme.text,
      marginBottom: 8,
    },
    textInput: {
      backgroundColor: theme.surface,
      borderWidth: 2,
      borderColor: theme.primary,
      borderRadius: 12,
      padding: 15,
      fontSize: 16,
      color: theme.text,
      minHeight: 100,
    },
    categoriesDisplay: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 10,
    },
    categoryChip: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: `${theme.primary}20`,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
      gap: 6,
    },
    categoryChipText: {
      fontSize: 14,
      color: theme.primary,
      fontWeight: '500',
    },
    categoryInputContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    categoryInput: {
      flex: 1,
      minHeight: 50,
      marginBottom: 0,
    },
    addCategoryButton: {
      width: 50,
      height: 50,
      borderRadius: 25,
      justifyContent: 'center',
      alignItems: 'center',
    },
    addCategoryButtonActive: {
      backgroundColor: theme.primary,
    },
    addCategoryButtonInactive: {
      backgroundColor: `${theme.primary}20`,
    },
    characterCount: {
      fontSize: 12,
      color: theme.textSecondary,
      textAlign: 'right',
      marginTop: 4,
    },
    characterCountWarning: {
      color: theme.warning,
    },
    characterCountError: {
      color: theme.error,
      fontWeight: '600',
    },
    popularCategories: {
      marginTop: 15,
    },
    popularTitle: {
      fontSize: 14,
      fontWeight: '600',
      color: theme.textSecondary,
      marginBottom: 8,
    },
    categoryTags: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      paddingHorizontal: 2,
    },
    categoryTag: {
      backgroundColor: theme.surface,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    categoryTagText: {
      fontSize: 14,
      color: theme.text,
      fontWeight: '500',
    },
    previewSection: {
      marginTop: 20,
    },
    previewTitle: {
      fontSize: 18,
      fontWeight: 'bold',
      color: theme.text,
      marginBottom: 15,
    },
    previewCards: {
      flexDirection: 'row',
      gap: 10,
    },
    previewCard: {
      flex: 1,
      backgroundColor: theme.surface,
      padding: 15,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      minHeight: 120,
    },
    previewLabel: {
      fontSize: 12,
      fontWeight: 'bold',
      color: theme.textSecondary,
      marginBottom: 8,
      textTransform: 'uppercase',
    },
    previewText: {
      fontSize: 14,
      color: theme.text,
      lineHeight: 20,
    },
  });

  const saveDisabled = saving || !canSave;

  return (
    <Modal
      visible={!!card}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <SafeAreaView style={styles.modalContainer}>
        <View style={styles.mainContent}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <Pressable onPress={onClose}>
              <Text style={styles.cancelButton}>Annuler</Text>
            </Pressable>
            <Text style={styles.modalTitle}>Modifier la carte</Text>
            <Pressable
              onPress={handleSave}
              style={[styles.saveButton, saveDisabled && (isDark ? staticStyles.saveButtonDisabledDark : staticStyles.saveButtonDisabledLight)]}
            >
              <Text style={[staticStyles.saveButtonText, saveDisabled && (isDark ? staticStyles.saveButtonTextDisabledDark : staticStyles.saveButtonTextDisabledLight)]}>
                {saving ? 'Modification...' : 'Modifier'}
              </Text>
            </Pressable>
          </View>

          <ScrollView style={styles.modalContent} keyboardShouldPersistTaps="handled">
            {/* Formulaire */}
            <View style={styles.inputGroup}>
              <CardTypeToggle isFiche={isFicheCard} onChange={setIsFicheCard} />
            </View>

            <View style={styles.inputGroup}>
              <LabelWithFormat label={isFicheCard ? 'Fiche' : 'Question'} labelStyle={styles.label} formatting={frontFormat} />
              <TextInput
                ref={frontFormat.ref}
                onSelectionChange={frontFormat.onSelectionChange}
                style={[styles.textInput, { outlineWidth: 0, borderColor: theme.primary }, isFicheCard && { minHeight: 160 }]}
                value={front}
                onChangeText={setFront}
                placeholder={isFicheCard
                  ? "Titre sur la 1re ligne, puis une info par ligne.\nEn révision, elles se dévoilent une à une."
                  : "Tapez votre question..."}
                placeholderTextColor={theme.textMuted}
                multiline
                numberOfLines={isFicheCard ? 8 : 4}
                textAlignVertical="top"
                maxLength={frontMaxLength}
              />
              <Text style={{ fontSize: 12, color: front.length >= frontMaxLength ? '#EF4444' : front.length > frontMaxLength * 0.9 ? '#F59E0B' : theme.textSecondary, textAlign: 'right', marginTop: 4 }}>
                {front.length}/{frontMaxLength}
              </Text>
            </View>

            {!isFicheCard && (
              <View style={styles.inputGroup}>
                <LabelWithFormat label="Réponse" labelStyle={styles.label} formatting={backFormat} />
                <TextInput
                  ref={backFormat.ref}
                  onSelectionChange={backFormat.onSelectionChange}
                  style={[styles.textInput, { outlineWidth: 0, borderColor: theme.primary }]}
                  value={back}
                  onChangeText={setBack}
                  placeholder="Tapez votre réponse..."
                  placeholderTextColor={theme.textMuted}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                  maxLength={300}
                />
                <Text style={{ fontSize: 12, color: back.length >= 300 ? '#EF4444' : back.length > 270 ? '#F59E0B' : theme.textSecondary, textAlign: 'right', marginTop: 4 }}>
                  {back.length}/300
                </Text>
              </View>
            )}

            <View style={styles.inputGroup}>
              <CardImageField value={image} onChange={setImage} />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>
                Catégories ({categories.length}/3) - max 12 caractères
              </Text>

              {/* Catégories sélectionnées */}
              {categories.length > 0 && (
                <View style={styles.categoriesDisplay}>
                  {categories.map((category, index) => (
                    <View key={index} style={styles.categoryChip}>
                      <Text style={styles.categoryChipText}>{category}</Text>
                      <Pressable onPress={() => removeCategory(category)}>
                        <Ionicons name="close" size={16} color="#666" />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              {/* Nouvelle catégorie (si moins de 3) */}
              {categories.length < 3 && (
                <View style={styles.categoryInputContainer}>
                  <TextInput
                    style={[styles.textInput, styles.categoryInput, { outlineWidth: 0, borderColor: theme.primary }]}
                    value={currentCategoryInput}
                    onChangeText={handleCategoryInputChange}
                    placeholder="Ajouter une catégorie..."
                    placeholderTextColor={theme.textMuted}
                    returnKeyType="done"
                    autoCapitalize="words"
                    onSubmitEditing={addCategory}
                    underlineColorAndroid="transparent"
                    selectionColor="#007AFF"
                  />
                  <Pressable
                    style={[
                      styles.addCategoryButton,
                      currentCategoryInput.trim() ? styles.addCategoryButtonActive : styles.addCategoryButtonInactive
                    ]}
                    onPress={addCategory}
                    disabled={!currentCategoryInput.trim()}
                  >
                    <Ionicons
                      name="add"
                      size={20}
                      color={currentCategoryInput.trim() ? "#fff" : theme.primary}
                    />
                  </Pressable>
                </View>
              )}

              {/* Caractères restants */}
              {categories.length < 3 && currentCategoryInput.length > 0 && (
                <Text style={[
                  styles.characterCount,
                  currentCategoryInput.length > 10 && styles.characterCountWarning,
                  currentCategoryInput.length === 12 && styles.characterCountError
                ]}>
                  {currentCategoryInput.length}/12 caractères
                </Text>
              )}

              {/* Suggestions */}
              {existingCategories.length > 0 && categories.length < 3 && filteredCategories.length > 0 && (
                <View style={styles.popularCategories}>
                  <Text style={styles.popularTitle}>{categoryTitle}</Text>
                  <View style={styles.categoryTags}>
                    {filteredCategories.slice(0, 8).map((cat) => (
                      <Pressable
                        key={cat}
                        style={styles.categoryTag}
                        onPress={() => selectCategory(cat)}
                      >
                        <Text style={styles.categoryTagText}>{cat}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </View>

            {/* Aperçu */}
            {(front || back) && (
              <View style={styles.previewSection}>
                <Text style={styles.previewTitle}>Aperçu</Text>
                <View style={styles.previewCards}>
                  <View style={styles.previewCard}>
                    <Text style={styles.previewLabel}>{isFicheCard ? 'Fiche' : 'Recto'}</Text>
                    <Text style={styles.previewText}>
                      {front || 'Votre question...'}
                    </Text>
                  </View>
                  {!isFicheCard && (
                    <View style={styles.previewCard}>
                      <Text style={styles.previewLabel}>Verso</Text>
                      <Text style={styles.previewText}>
                        {back || 'Votre réponse...'}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
