// app/profile.tsx
import { View, Text, StyleSheet, Pressable, Alert, ScrollView, Linking, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useStats } from '../contexts/StatsContext';
import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { logError } from '../lib/logger';
import { StatsTracker } from '../lib/statsTracker';
import { AvatarUpload } from '../lib/avatarUpload';
import { Image } from 'react-native';
import InfoModal from '../components/InfoModal';
import StatTile from '../components/StatTile';
import ConfirmModal from '../components/ConfirmModal';
import ImportCsvModal from '../components/ImportCsvModal';
import ExportCsvModal from '../components/ExportCsvModal';
import ToggleSwitch from '../components/ToggleSwitch';
import ReviewForecastChart from '../components/ReviewForecastChart';
import ActivityHistoryChart from '../components/ActivityHistoryChart';
import { enableReviewReminders, disableReviewReminders, areReviewRemindersEnabled } from '../lib/notifications';
import { Engagement, EMPTY_ENGAGEMENT } from '../lib/statsTracker';
import { ACHIEVEMENTS } from '../utils/achievements';
import { weekForecast, weeklyActivity, type DayForecast, NEW_CARDS_PER_DAY_OPTIONS, NO_NEW_CARDS_LIMIT, DAILY_GOAL_OPTIONS, GOAL_ALL_DUE, MAX_CUSTOM_GOAL, MIN_CUSTOM_GOAL, parseCustomGoal } from '../utils/engagement';

export default function Profile() {
  const { user, signOut } = useAuth();
  const { theme, isDark, toggleTheme } = useTheme();
  const { stats, userProfile, avatarUrl, setAvatarUrl, setUserProfile, refreshStats } = useStats();
  const router = useRouter();
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [updatingNotifications, setUpdatingNotifications] = useState(false);
  const [isEditingUsername, setIsEditingUsername] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [isUpdatingUsername, setIsUpdatingUsername] = useState(false);
  const usernameInputRef = useRef<TextInput>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  // Objectif du jour et badges (accomplissements)
  const [engagement, setEngagement] = useState<Engagement>(EMPTY_ENGAGEMENT);
  // Saisie de l'objectif personnalisé (null = fermée)
  const [customGoalText, setCustomGoalText] = useState<string | null>(null);
  const [forecast, setForecast] = useState<DayForecast[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      StatsTracker.getEngagement(user.id).then(setEngagement);
      // Révisions des 7 prochains jours
      supabase
        .from('cards')
        .select('next_review, last_reviewed, stability, decks!inner(user_id)')
        .eq('decks.user_id', user.id)
        .then(({ data, error }) => {
          if (error) logError('Profile.forecast', error);
          else setForecast(weekForecast((data || []) as any[]));
        });
    }, [user])
  );

  const isCustomGoal = engagement.dailyGoal !== GOAL_ALL_DUE && !DAILY_GOAL_OPTIONS.includes(engagement.dailyGoal);

  const submitCustomGoal = () => {
    if (customGoalText === null) return;
    const goal = parseCustomGoal(customGoalText);
    if (goal === null) {
      Alert.alert('Objectif invalide', `Choisis un nombre de cartes entre ${MIN_CUSTOM_GOAL} et ${MAX_CUSTOM_GOAL}.`);
      return;
    }
    setCustomGoalText(null);
    handleChangeDailyGoal(goal);
  };

  const handleChangeNewCardsPerDay = async (limit: number) => {
    if (!user || limit === engagement.newCardsPerDay) return;
    const previous = engagement;
    setEngagement({ ...engagement, newCardsPerDay: limit });
    const saved = await StatsTracker.setNewCardsPerDay(user.id, limit);
    if (!saved) {
      setEngagement(previous);
      Alert.alert('Erreur', "Impossible d'enregistrer le réglage. Réessaie plus tard.");
    }
  };

  const handleChangeDailyGoal = async (goal: number) => {
    setCustomGoalText(null);
    if (!user || goal === engagement.dailyGoal) return;
    const previous = engagement;
    setEngagement({ ...engagement, dailyGoal: goal });
    const saved = await StatsTracker.setDailyGoal(user.id, goal);
    if (!saved) {
      setEngagement(previous);
      Alert.alert('Erreur', "Impossible d'enregistrer l'objectif. Réessaie plus tard.");
    }
  };
  const unlockedAchievements = ACHIEVEMENTS.filter(a => engagement.achievements[a.id]).length;

  useEffect(() => {
    areReviewRemindersEnabled().then(setNotificationsEnabled);
  }, []);

  // Focus sur l'input quand on commence à éditer
  useEffect(() => {
    if (isEditingUsername && usernameInputRef.current) {
      setTimeout(() => {
        usernameInputRef.current?.focus();
      }, 100);
    }
  }, [isEditingUsername]);

const handleChangeAvatar = async () => {
  if (!user) return;

  if ((user as any).isGuest) {
    Alert.alert('Indisponible en mode invité', 'La photo de profil nécessite un vrai compte. Créez un compte pour en profiter.');
    return;
  }

  try {
    setUploadingAvatar(true);
    
    // Sélectionner l'image
    const imageAsset = await AvatarUpload.pickImage();
    if (!imageAsset) {
      setUploadingAvatar(false);
      return; // L'utilisateur a annulé
    }

    // Upload et mise à jour
    const newAvatarUrl = await AvatarUpload.updateUserAvatar(user.id, imageAsset);
    
    // Mettre à jour l'état local
    setAvatarUrl(newAvatarUrl);
    setUserProfile(prev => prev ? {...prev, avatar_url: newAvatarUrl} : null);
    
  } catch (error: any) {
    if (error.message === 'Permission refusée pour accéder à la galerie') {
      Alert.alert(
        'Permission requise',
        'Veuillez autoriser l\'accès à vos photos dans les paramètres de votre téléphone.'
      );
    } else {
      Alert.alert('Erreur', 'Impossible de changer la photo de profil');
    }
  } finally {
    setUploadingAvatar(false);
  }
};

const handleSignOut = () => {
  setShowLogoutModal(true);
};

const confirmLogout = async () => {
  setShowLogoutModal(false);
  try {
    await signOut();
  } catch (error) {
    logError('Profile.confirmLogout', error);
    Alert.alert('Erreur', 'Impossible de se déconnecter. Vérifiez votre connexion et réessayez.');
  }
};

const handleDeleteAccount = () => {
  setShowDeleteAccountModal(true);
};

const confirmDeleteAccount = async () => {
  setDeletingAccount(true);
  try {
    const { error } = await supabase.functions.invoke('delete-account');
    if (error) throw error;
    setShowDeleteAccountModal(false);
    await signOut();
  } catch (error: any) {
    Alert.alert('Erreur', error.message || 'Impossible de supprimer le compte. Réessayez plus tard.');
  } finally {
    setDeletingAccount(false);
  }
};

const handleToggleNotifications = async (value: boolean) => {
  setUpdatingNotifications(true);
  try {
    if (value) {
      const granted = await enableReviewReminders();
      if (!granted) {
        Alert.alert(
          'Permission refusée',
          'Autorisez les notifications dans les paramètres de votre téléphone pour activer les rappels.'
        );
        setNotificationsEnabled(false);
        return;
      }
      setNotificationsEnabled(true);
    } else {
      await disableReviewReminders();
      setNotificationsEnabled(false);
    }
  } catch {
    Alert.alert('Erreur', 'Impossible de mettre à jour les rappels de révision.');
  } finally {
    setUpdatingNotifications(false);
  }
};

const startEditingUsername = () => {
  setIsEditingUsername(true);
  setNewUsername(userProfile?.username || '');
};

const cancelEditingUsername = () => {
  setIsEditingUsername(false);
  setNewUsername(userProfile?.username || '');
};

const updateUsername = async () => {
  if (!user || !newUsername.trim()) {
    cancelEditingUsername();
    return;
  }
  
  setIsUpdatingUsername(true);
  try {
    const { error } = await supabase
      .from('user_stats')
      .update({
        username: newUsername.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);

    if (error) {
      Alert.alert('Erreur', 'Impossible de mettre à jour le pseudo');
    } else {
      setUserProfile(prev => prev ? {...prev, username: newUsername.trim()} : null);
      setIsEditingUsername(false);
    }
  } catch {
    Alert.alert('Erreur', 'Une erreur est survenue');
  } finally {
    setIsUpdatingUsername(false);
  }
};

  // Créer les styles dynamiques avec le thème
  const dynamicStyles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.background,
      justifyContent: 'center',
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
    invisibleIcon: {
      marginRight: 8,
      padding: 6,
      borderRadius: 8,
    },
    usernameContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 5,
      minHeight: 40,
    },
    usernameText: {
      fontSize: 20,
      fontWeight: 'bold',
      color: theme.text,
    },
    usernameInput: {
      fontSize: 20,
      fontWeight: 'bold',
      color: theme.text,
      backgroundColor: theme.surface,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: theme.primary,
      minWidth: 200,
      textAlign: 'center',
    },
    editButton: {
      marginLeft: 8,
      padding: 6,
      borderRadius: 8,
      backgroundColor: theme.surface,
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.1,
      shadowRadius: 2,
      elevation: 2,
    },
    actionButtonsContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      marginLeft: 8,
      gap: 4,
    },
    saveButton: {
      padding: 6,
      borderRadius: 8,
      backgroundColor: theme.success,
      shadowColor: theme.success,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.2,
      shadowRadius: 2,
      elevation: 2,
    },
    cancelButton: {
      padding: 6,
      borderRadius: 8,
      backgroundColor: theme.surface,
      shadowColor: theme.shadow,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.1,
      shadowRadius: 2,
      elevation: 2,
    },
    userInfo: {
      fontSize: 14,
      color: theme.textSecondary,
    },
    sectionTitle: {
      fontSize: 18,
      fontWeight: 'bold',
      color: theme.text,
      marginBottom: 15,
    },
    additionalStatItem: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface,
      padding: 15,
      borderRadius: 12,
      marginBottom: 8,
      shadowColor: theme.shadow,
      shadowOffset: {
        width: 0,
        height: 1,
      },
      shadowOpacity: 0.05,
      shadowRadius: 2,
      elevation: 2,
    },
    additionalStatText: {
      fontSize: 14,
      color: theme.text,
      marginLeft: 12,
      fontWeight: '500',
    },
    settingItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.surface,
      padding: 16,
      borderRadius: 12,
      marginBottom: 8,
      shadowColor: theme.shadow,
      shadowOffset: {
        width: 0,
        height: 1,
      },
      shadowOpacity: 0.1,
      shadowRadius: 2,
      elevation: 2,
    },
    settingText: {
      fontSize: 16,
      color: theme.text,
      marginLeft: 12,
    },
    settingValue: {
      fontSize: 15,
      fontWeight: '600',
      color: theme.textSecondary,
      marginRight: 6,
    },
    goalSetting: {
      flexDirection: 'column',
      alignItems: 'stretch',
      gap: 12,
    },
    goalChips: {
      flexDirection: 'row',
      gap: 8,
    },
    goalChip: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 2,
      borderColor: theme.border,
      alignItems: 'center',
    },
    goalChipActive: {
      backgroundColor: theme.primary,
      borderColor: theme.primary,
    },
    goalChipText: {
      fontSize: 15,
      fontWeight: '700',
      color: theme.text,
    },
    customGoalField: {
      flex: 1,
      alignItems: 'center',
      borderWidth: 2,
      borderColor: theme.primary,
      borderRadius: 10,
      paddingLeft: 10,
      paddingRight: 4,
    },
    customGoalInput: {
      flex: 1,
      paddingVertical: 6,
      fontSize: 15,
      fontWeight: '700',
      textAlign: 'center',
      color: theme.text,
    },
    customGoalButton: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      backgroundColor: theme.primary,
    },
    goalHint: {
      fontSize: 13,
      color: theme.textSecondary,
      lineHeight: 18,
    },
    logoutButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surface,
      padding: 16,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.error,
      gap: 8,
      marginHorizontal: 20,
    },
    logoutText: {
      fontSize: 16,
      color: theme.error,
      fontWeight: '600',
    },
    deleteAccountButton: {
      alignItems: 'center',
      marginTop: 16,
      marginHorizontal: 20,
    },
    deleteAccountText: {
      fontSize: 14,
      color: theme.textSecondary,
      textDecorationLine: 'underline',
    },
modalSectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: theme.text,
    marginBottom: 16,
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  modalText: {
    fontSize: 16,
    color: theme.textSecondary,
    lineHeight: 24,
    marginBottom: 20,
    paddingHorizontal: 24,
    textAlign: 'center',
  },
  contactButton: {
    backgroundColor: theme.primary,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    marginHorizontal: 24,
    marginTop: 8,
    marginBottom: 32,
    shadowColor: theme.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  versionText: {
    textAlign: 'center',
    fontSize: 13,
    color: theme.textSecondary,
    opacity: 0.6,
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
    fullWidthCard: {
    backgroundColor: theme.surface,
    padding: 15,
    borderRadius: 12,
    marginBottom: 10,
    width: '100%',
    shadowColor: theme.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  statSectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: theme.text,
    marginBottom: 5,
  },
  avatarContainer: {
  position: 'relative',
  marginBottom: 15,
},
avatarImage: {
  width: 80,
  height: 80,
  borderRadius: 40,
},
avatarEditButton: {
  position: 'absolute',
  bottom: 0,
  right: -5,
  backgroundColor: theme.primary,
  width: 32,
  height: 32,
  borderRadius: 16,
  justifyContent: 'center',
  alignItems: 'center',
  borderWidth: 3,
  borderColor: theme.background,
  shadowColor: theme.shadow,
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.3,
  shadowRadius: 4,
  elevation: 5,
},
avatarPlaceholder: {
  width: 80,
  height: 80,
  borderRadius: 40,
  backgroundColor: theme.primary,
  justifyContent: 'center',
  alignItems: 'center',
},
});

  return (
    <SafeAreaView style={dynamicStyles.container}>
      <View style={styles.mainContent}>
        <ScrollView 
          style={styles.scrollView}
          contentContainerStyle={styles.contentContainer}
          showsVerticalScrollIndicator={false}
        >
          {/* Header avec bouton retour intégré */}
          <View style={styles.headerSection}>
            <View style={styles.headerRow}>
              <Pressable style={dynamicStyles.backButton} onPress={() => router.back()}>
                <Ionicons name="chevron-back" size={24} color={theme.primary} />
              </Pressable>
              <View style={styles.titleContainer}>
                <Text style={dynamicStyles.mainTitle}>Mon Profil</Text>
                <View style={dynamicStyles.titleUnderline} />
              </View>
              <View style={styles.placeholder} />
            </View>
          </View>

          {/* User Info */}
<View style={styles.userSection}>
  <View style={dynamicStyles.avatarContainer}>
    {avatarUrl ? (
      <Image 
        source={{ uri: avatarUrl }}
        style={dynamicStyles.avatarImage}
      />
    ) : (
      <View style={dynamicStyles.avatarPlaceholder}>
        <Ionicons name="person" size={40} color="#fff" />
      </View>
    )}
    
    {!(user as any)?.isGuest && (
      <Pressable
        style={dynamicStyles.avatarEditButton}
        onPress={handleChangeAvatar}
        disabled={uploadingAvatar}
      >
        {uploadingAvatar ? (
          <Ionicons name="hourglass" size={16} color="#fff" />
        ) : (
          <Ionicons name="camera" size={16} color="#fff" />
        )}
      </Pressable>
    )}
  </View>
            
            {/* Username avec édition inline */}
            <View style={dynamicStyles.usernameContainer}>
  {isEditingUsername ? (
    <>
      <TextInput
        ref={usernameInputRef}
        style={[
          dynamicStyles.usernameInput,
          { outlineWidth: 0 }
        ]}
        value={newUsername}
        onChangeText={setNewUsername}
        placeholder="Votre pseudo"
        placeholderTextColor={theme.textSecondary}
        maxLength={20}
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={updateUsername}
        editable={!isUpdatingUsername}
      />
      <View style={dynamicStyles.actionButtonsContainer}>
        <Pressable 
          style={dynamicStyles.saveButton} 
          onPress={updateUsername}
          disabled={isUpdatingUsername || !newUsername.trim()}
        >
          <Ionicons 
            name={"checkmark"} 
            size={16} 
            color="#fff" 
          />
        </Pressable>
        <Pressable 
          style={dynamicStyles.cancelButton} 
          onPress={cancelEditingUsername}
          disabled={isUpdatingUsername}
        >
          <Ionicons name="close" size={16} color={theme.textSecondary} />
        </Pressable>
      </View>
    </>
  ) : (
    <>
      {/* Icône invisible pour équilibrer */}
      <View style={dynamicStyles.invisibleIcon}>
        <Ionicons name="pencil" size={16} color="transparent" />
      </View>
      
      <Text style={dynamicStyles.usernameText}>
        {userProfile?.username || 'Utilisateur anonyme'}
      </Text>
      
      <Pressable style={dynamicStyles.editButton} onPress={startEditingUsername}>
        <Ionicons name="pencil" size={16} color={theme.textSecondary} />
      </Pressable>
    </>
  )}
</View>
            
          </View>

          {/* Stats */}
          <View style={styles.statsSection}>
            <Text style={dynamicStyles.sectionTitle}>Vos statistiques</Text>
            <View style={styles.statsGrid}>
              {/* Temps d'étude total */}
              <StatTile
                icon="time-outline"
                iconColor={theme.primary}
                textColor="#3B82F6"
                value={StatsTracker.formatStudyTime(stats.totalStudyTime)}
                label="Temps d'étude"
              />

              {/* Meilleure streak */}
              <StatTile
                icon="trophy-outline"
                iconColor={theme.accent}
                textColor="#F59E0B"
                value={stats.longestStreak}
                label="Record de jours"
              />

              {/* Cartes maîtrisées */}
              <StatTile
                icon="star"
                iconColor={theme.success}
                textColor="#10B981"
                value={stats.cardsMastered}
                label="Cartes maîtrisées"
              />

              {/* Plus longue streak de réussites */}
              <StatTile
                icon="flame"
                iconColor="#FF9500"
                textColor="#FF9500"
                value={stats.bestAnswerStreak}
                label="Plus longue streak"
              />

<View style={dynamicStyles.fullWidthCard}>
  <Text style={dynamicStyles.statSectionTitle}>Historique</Text>
  <ActivityHistoryChart weeks={weeklyActivity(engagement.dailyCounts)} />
</View>

{forecast.length > 0 && (
  <View style={dynamicStyles.fullWidthCard}>
    <Text style={dynamicStyles.statSectionTitle}>Révisions à venir</Text>
    <ReviewForecastChart forecast={forecast} />
  </View>
)}

{/* Répartition des réponses */}
<View style={dynamicStyles.fullWidthCard}>
  <Text style={dynamicStyles.statSectionTitle}>Répartition des réponses</Text>
  <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginTop: 10 }}>
    {/* Deux réponses depuis le swipe : "à revoir" = hard, "je savais" = medium.
        Les "easy" de l'ancien système à 3 boutons comptent aussi comme réussies. */}
    <View style={{ alignItems: 'center' }}>
      <Text style={{ fontSize: 18, fontWeight: 'bold', color: theme.error }}>
        {stats.hardReviews}
      </Text>
      <Text style={{ fontSize: 12, color: theme.textSecondary }}>À revoir</Text>
    </View>
    <View style={{ alignItems: 'center' }}>
      <Text style={{ fontSize: 18, fontWeight: 'bold', color: theme.success }}>
        {stats.mediumReviews + stats.easyReviews}
      </Text>
      <Text style={{ fontSize: 12, color: theme.textSecondary }}>Je savais</Text>
    </View>
  </View>
</View>
            </View>
          </View>

          {/* Additional Stats */}
          <View style={styles.additionalStatsSection}>
            <View style={dynamicStyles.additionalStatItem}>
              <Ionicons name="albums" size={20} color={theme.textSecondary} />
              <Text style={dynamicStyles.additionalStatText}>
                {stats.totalDecks} collection{stats.totalDecks > 1 ? 's' : ''} créée{stats.totalDecks > 1 ? 's' : ''}
              </Text>
            </View>
            
            {stats.cardsReviewed > 0 && (
              <View style={dynamicStyles.additionalStatItem}>
                <Ionicons name="analytics" size={20} color={theme.textSecondary} />
                <Text style={dynamicStyles.additionalStatText}>
                  {Math.round((stats.cardsReviewed / stats.totalCards) * 100)}% des cartes ont été révisées
                </Text>
              </View>
            )}
          </View>

          {/* Settings */}
          <View style={styles.settingsSection}>
            <Text style={dynamicStyles.sectionTitle}>Paramètres</Text>

            <Pressable
              style={dynamicStyles.settingItem}
              onPress={() => router.push('/achievements')}>
              <View style={styles.settingLeft}>
                <Ionicons name="trophy-outline" size={24} color={theme.textSecondary} />
                <Text style={dynamicStyles.settingText}>Accomplissements</Text>
              </View>
              <View style={styles.settingLeft}>
                <Text style={dynamicStyles.settingValue}>{unlockedAchievements}/{ACHIEVEMENTS.length}</Text>
                <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} />
              </View>
            </Pressable>

            <View style={[dynamicStyles.settingItem, dynamicStyles.goalSetting]}>
              <View style={styles.settingLeft}>
                <Ionicons name="checkmark-circle-outline" size={24} color={theme.textSecondary} />
                <Text style={dynamicStyles.settingText}>Objectif du jour</Text>
              </View>
              <View style={dynamicStyles.goalChips}>
                {DAILY_GOAL_OPTIONS.map(goal => {
                  const active = goal === engagement.dailyGoal && customGoalText === null;
                  return (
                    <Pressable
                      key={goal}
                      style={[dynamicStyles.goalChip, active && dynamicStyles.goalChipActive]}
                      onPress={() => handleChangeDailyGoal(goal)}
                    >
                      <Text style={[dynamicStyles.goalChipText, active && styles.goalChipTextActive]}>{goal}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={dynamicStyles.goalChips}>
                {customGoalText !== null ? (
                  // La pastille « Perso » devient directement la case de saisie
                  <View style={[dynamicStyles.customGoalField, styles.customGoalRow]}>
                    <TextInput
                      style={dynamicStyles.customGoalInput}
                      value={customGoalText}
                      onChangeText={text => setCustomGoalText(text.replace(/[^0-9]/g, ''))}
                      keyboardType="number-pad"
                      maxLength={3}
                      autoFocus
                      placeholder="Nombre"
                      placeholderTextColor={theme.textSecondary}
                      returnKeyType="done"
                      onSubmitEditing={submitCustomGoal}
                      onBlur={() => {
                        // Case laissée vide : on revient à la pastille « Perso » sans rien changer
                        if (!customGoalText) setCustomGoalText(null);
                      }}
                    />
                    <Pressable style={dynamicStyles.customGoalButton} onPress={submitCustomGoal} hitSlop={8}>
                      <Ionicons name="checkmark" size={18} color="#fff" />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    style={[dynamicStyles.goalChip, isCustomGoal && dynamicStyles.goalChipActive]}
                    onPress={() => setCustomGoalText(isCustomGoal ? String(engagement.dailyGoal) : '')}
                  >
                    <Text style={[dynamicStyles.goalChipText, isCustomGoal && styles.goalChipTextActive]}>
                      {isCustomGoal ? `Perso : ${engagement.dailyGoal}` : 'Perso'}
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  style={[dynamicStyles.goalChip, engagement.dailyGoal === GOAL_ALL_DUE && customGoalText === null && dynamicStyles.goalChipActive]}
                  onPress={() => handleChangeDailyGoal(GOAL_ALL_DUE)}
                >
                  <Text style={[dynamicStyles.goalChipText, engagement.dailyGoal === GOAL_ALL_DUE && customGoalText === null && styles.goalChipTextActive]}>
                    Finir mes cartes
                  </Text>
                </Pressable>
              </View>
              {engagement.dailyGoal === GOAL_ALL_DUE && customGoalText === null && (
                <Text style={dynamicStyles.goalHint}>
                  Objectif atteint quand toutes tes cartes à réviser du jour sont faites, peu importe leur nombre.
                </Text>
              )}
            </View>

            {/* Seulement pour "finir mes cartes" : combien de nouvelles cartes l'objectif exige */}
            {engagement.dailyGoal === GOAL_ALL_DUE && (
            <View style={[dynamicStyles.settingItem, dynamicStyles.goalSetting]}>
              <View style={styles.settingLeft}>
                <Ionicons name="sparkles-outline" size={24} color={theme.textSecondary} />
                <Text style={dynamicStyles.settingText}>Nouvelles cartes dans l'objectif</Text>
              </View>
              <View style={dynamicStyles.goalChips}>
                {NEW_CARDS_PER_DAY_OPTIONS.map(limit => {
                  const active = limit === engagement.newCardsPerDay;
                  return (
                    <Pressable
                      key={limit}
                      style={[dynamicStyles.goalChip, active && dynamicStyles.goalChipActive]}
                      onPress={() => handleChangeNewCardsPerDay(limit)}
                    >
                      <Text style={[dynamicStyles.goalChipText, active && styles.goalChipTextActive]}>
                        {limit === NO_NEW_CARDS_LIMIT ? '∞' : limit}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={dynamicStyles.goalHint}>
                {engagement.newCardsPerDay === NO_NEW_CARDS_LIMIT
                  ? "Toutes tes cartes jamais révisées comptent dans l'objectif."
                  : `L'objectif compte tes cartes à revoir et ${engagement.newCardsPerDay} nouvelles cartes au maximum par jour. Tu peux en faire plus : elles restent disponibles et comptent en bonus.`}
              </Text>
            </View>
            )}

            <Pressable
              style={dynamicStyles.settingItem}
              onPress={() => setShowImportModal(true)}>
              <View style={styles.settingLeft}>
                <Ionicons name="cloud-upload-outline" size={24} color={theme.textSecondary} />
                <Text style={dynamicStyles.settingText}>Importer des cartes ou des notes</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} />
            </Pressable>

            <Pressable
              style={dynamicStyles.settingItem}
              onPress={() => setShowExportModal(true)}>
              <View style={styles.settingLeft}>
                <Ionicons name="cloud-download-outline" size={24} color={theme.textSecondary} />
                <Text style={dynamicStyles.settingText}>Exporter une collection</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} />
            </Pressable>

            {!(user as any)?.isGuest && (
              <View style={dynamicStyles.settingItem}>
                <View style={styles.settingLeft}>
                  <Ionicons name="notifications-outline" size={24} color={theme.textSecondary} />
                  <Text style={dynamicStyles.settingText}>Rappels de révision</Text>
                </View>
                <ToggleSwitch
                  value={notificationsEnabled}
                  onValueChange={handleToggleNotifications}
                  disabled={updatingNotifications}
                />
              </View>
            )}

            {/* Dark Mode Setting avec Switch */}
            <View style={dynamicStyles.settingItem}>
              <View style={styles.settingLeft}>
                <Ionicons 
                  name={isDark ? "moon" : "moon-outline"} 
                  size={24} 
                  color={theme.textSecondary} 
                />
                <Text style={dynamicStyles.settingText}>Mode sombre</Text>
              </View>
              <ToggleSwitch value={isDark} onValueChange={toggleTheme} />
            </View>

            <Pressable
              style={dynamicStyles.settingItem}
              onPress={() => setShowHelpModal(true)}>
              <View style={styles.settingLeft}>
                <Ionicons name="help-circle-outline" size={24} color={theme.textSecondary} />
                <Text style={dynamicStyles.settingText}>Aide & Support</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} />
            </Pressable>

            <Pressable
              style={dynamicStyles.settingItem}
              onPress={() => setShowAboutModal(true)}>
              <View style={styles.settingLeft}>
                <Ionicons name="information-circle-outline" size={24} color={theme.textSecondary} />
                <Text style={dynamicStyles.settingText}>À propos</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} />
            </Pressable>
          </View>

          {/* Logout */}
          <View style={{ alignItems: 'center', marginBottom: 30 }}>
            <Text style={dynamicStyles.userInfo}>{user?.email}</Text>
            <Text style={dynamicStyles.userInfo}>
              Membre depuis {new Date(user?.created_at || '').toLocaleDateString('fr-FR')}
            </Text>
          </View>
          <Pressable style={dynamicStyles.logoutButton} onPress={handleSignOut}>
            <Ionicons name="log-out-outline" size={24} color={theme.error} />
            <Text style={dynamicStyles.logoutText}>Se déconnecter</Text>
          </Pressable>

          {!(user as any)?.isGuest && (
            <Pressable style={dynamicStyles.deleteAccountButton} onPress={handleDeleteAccount}>
              <Text style={dynamicStyles.deleteAccountText}>Supprimer mon compte</Text>
            </Pressable>
          )}
        </ScrollView>

          {/* About Modal */}
          <InfoModal
            visible={showAboutModal}
            onClose={() => setShowAboutModal(false)}
            title="À propos de l'application"
            icon="code-slash"
            iconColor={theme.primary}
          >
            <Text style={dynamicStyles.modalSectionTitle}>Une aventure personnelle</Text>
            <Text style={dynamicStyles.modalText}>
              Cette application est née d'un besoin simple : trouver un outil de révision par cartes (flashcards) qui soit à la fois simple, efficace et addictif à utiliser. Frustré par les options existantes, j'ai décidé de mettre à profit mes compétences pour créer la solution que j'avais en tête.
            </Text>
            <Text style={dynamicStyles.modalText}>
              Chaque fonctionnalité a été pensée pour optimiser l'apprentissage et la mémorisation, en se basant sur des principes comme la répétition espacée.
            </Text>
            <Pressable
              onPress={() => {
                setShowAboutModal(false);
                router.push('/politique-de-confidentialite');
              }}
            >
              <Text style={[dynamicStyles.modalText, { color: theme.primary, fontWeight: '600' }]}>
                Politique de confidentialité
              </Text>
            </Pressable>
            <Text style={dynamicStyles.versionText}>Version 1.0.0</Text>
          </InfoModal>

          {/* Help & Support Modal */}
          <InfoModal
            visible={showHelpModal}
            onClose={() => setShowHelpModal(false)}
            title="Aide & Support"
            icon="help-circle"
            iconColor={theme.success}
          >
            <Text style={dynamicStyles.modalSectionTitle}>Votre avis compte</Text>
            <Text style={dynamicStyles.modalText}>
              Ce projet est en constante évolution. Si vous avez des idées, des suggestions ou si vous rencontrez un bug, n'hésitez pas à me contacter. Votre retour est précieux pour améliorer l'application.
            </Text>

            <Pressable
              style={dynamicStyles.contactButton}
              onPress={() => {
                setShowHelpModal(false);
                Linking.openURL('mailto:synapse.contact.app@gmail.com?subject=Feedback sur Synapse');
              }}
            >
              <Text style={styles.contactButtonText}>Donner mon avis</Text>
            </Pressable>

            <Text style={dynamicStyles.versionText}>Vous pouvez également nous contacter pour toute autre question.</Text>
          </InfoModal>

          {/* Logout Modal */}
          <ConfirmModal
            visible={showLogoutModal}
            title="Déconnexion"
            message="Voulez-vous vraiment vous déconnecter ?"
            onConfirm={confirmLogout}
            onCancel={() => setShowLogoutModal(false)}
            confirmText="Déconnexion"
            cancelText="Annuler"
            confirmColor={theme.error}
          />

          {/* Delete Account Modal */}
          <ConfirmModal
            visible={showDeleteAccountModal}
            title="Supprimer le compte"
            message="Cette action est irréversible : votre compte, vos collections, vos cartes et vos statistiques seront définitivement supprimés."
            onConfirm={confirmDeleteAccount}
            onCancel={() => setShowDeleteAccountModal(false)}
            confirmText="Supprimer définitivement"
            cancelText="Annuler"
            confirmColor={theme.error}
            isLoading={deletingAccount}
          />

          <ExportCsvModal visible={showExportModal} onClose={() => setShowExportModal(false)} />

          {/* Import CSV Modal */}
          <ImportCsvModal
            visible={showImportModal}
            onClose={() => setShowImportModal(false)}
            onImported={(deckName, count) => {
              refreshStats();
              Alert.alert('Import réussi', `${count} carte${count > 1 ? 's' : ''} ajoutée${count > 1 ? 's' : ''} à « ${deckName} ».`);
            }}
          />
      </View>
    </SafeAreaView>
  );
}

// Styles statiques qui ne changent pas avec le thème
const styles = StyleSheet.create({
  mainContent: {
    flex: 1,
    width: '100%',
    maxWidth: 500,
  },
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    paddingBottom: 30,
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
  placeholder: {
    width: 48,
    height: 48,
  },
  userSection: {
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  statsSection: {
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  additionalStatsSection: {
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  settingsSection: {
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  goalChipTextActive: {
    color: '#fff',
    fontWeight: '700',
  },
  customGoalRow: {
    flexDirection: 'row',
    gap: 4,
  },
  contactButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});