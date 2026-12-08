// utils/achievements.ts
// Accomplissements (badges). Chaque badge se débloque une fois, la date est gardée dans
// user_stats.achievements ({ id: date ISO }). Les badges secrets s'affichent "???"
// tant qu'ils ne sont pas obtenus. Vérifiés après chaque réponse (StatsTracker) et en
// fin de session (badges qui dépendent de la session entière).

export interface AchievementContext {
  /** Vérification faite à une réponse (et pas à l'ouverture de l'accueil) : les badges
   *  liés à l'heure ou à la date ne comptent qu'au moment d'une vraie révision. */
  isReview: boolean;
  totalReviews: number;
  /** Série de jours, après la révision. */
  streak: number;
  /** Bonnes réponses d'affilée en cours (combo). */
  answerStreak: number;
  masteredCards: number;
  decksCount: number;
  goalDaysReached: number;
  reviewsToday: number;
  now: Date;
  /** Jours depuis la révision précédente (null : toute première). */
  daysSinceLastStudy: number | null;
  /** Un gel de série vient de sauver la série. */
  freezeUsed: boolean;
  /** "Je savais" sur une carte oubliée au moins 3 fois. */
  knewStubbornCard: boolean;
  /** Fin de session : cartes de la session, toutes sues du premier coup. */
  perfectSessionSize: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  /** Nom d'icône Ionicons. */
  icon: string;
  color: string;
  secret?: boolean;
  check: (c: AchievementContext) => boolean;
}

export const ACHIEVEMENTS: Achievement[] = [
  // Révisions
  { id: 'premiere_revision', title: 'Premier pas', description: 'Réviser ta toute première carte', icon: 'footsteps', color: '#3B82F6', check: c => c.totalReviews >= 1 },
  { id: 'revisions_100', title: 'Centurion', description: '100 révisions', icon: 'ribbon', color: '#3B82F6', check: c => c.totalReviews >= 100 },
  { id: 'revisions_1000', title: 'Mille et une', description: '1 000 révisions', icon: 'library', color: '#3B82F6', check: c => c.totalReviews >= 1000 },
  { id: 'revisions_5000', title: 'Machine à savoir', description: '5 000 révisions', icon: 'infinite', color: '#3B82F6', check: c => c.totalReviews >= 5000 },
  // Série de jours
  { id: 'serie_3', title: 'Lancé', description: '3 jours de série', icon: 'flame', color: '#FF9500', check: c => c.streak >= 3 },
  { id: 'serie_7', title: 'Une semaine', description: '7 jours de série', icon: 'calendar', color: '#FF9500', check: c => c.streak >= 7 },
  { id: 'serie_30', title: 'Un mois sans faillir', description: '30 jours de série', icon: 'medal', color: '#FF9500', check: c => c.streak >= 30 },
  { id: 'serie_100', title: 'Centenaire', description: '100 jours de série', icon: 'trophy', color: '#FF9500', check: c => c.streak >= 100 },
  // Combo
  { id: 'combo_10', title: 'En feu', description: '10 bonnes réponses d\'affilée', icon: 'flash', color: '#EF4444', check: c => c.answerStreak >= 10 },
  { id: 'combo_50', title: 'Inarrêtable', description: '50 bonnes réponses d\'affilée', icon: 'rocket', color: '#EF4444', check: c => c.answerStreak >= 50 },
  // Maîtrise
  { id: 'maitrise_1', title: 'Gravé', description: 'Maîtriser une première carte', icon: 'star', color: '#10B981', check: c => c.masteredCards >= 1 },
  { id: 'maitrise_50', title: 'Tête bien pleine', description: '50 cartes maîtrisées', icon: 'school', color: '#10B981', check: c => c.masteredCards >= 50 },
  { id: 'maitrise_200', title: 'Encyclopédie', description: '200 cartes maîtrisées', icon: 'diamond', color: '#10B981', check: c => c.masteredCards >= 200 },
  // Objectif du jour
  { id: 'objectif_1', title: 'Objectif atteint', description: 'Atteindre l\'objectif du jour', icon: 'checkmark-circle', color: '#8B5CF6', check: c => c.goalDaysReached >= 1 },
  { id: 'objectif_7', title: 'Régulier', description: 'Atteindre l\'objectif 7 jours', icon: 'podium', color: '#8B5CF6', check: c => c.goalDaysReached >= 7 },
  { id: 'objectif_30', title: 'Discipline de fer', description: 'Atteindre l\'objectif 30 jours', icon: 'barbell', color: '#8B5CF6', check: c => c.goalDaysReached >= 30 },
  // Collections
  { id: 'collections_5', title: 'Collectionneur', description: 'Créer 5 collections', icon: 'albums', color: '#0EA5E9', check: c => c.decksCount >= 5 },

  // Secrets
  { id: 'oiseau_de_nuit', title: 'Oiseau de nuit', description: 'Réviser entre minuit et 5 h', icon: 'moon', color: '#6366F1', secret: true, check: c => c.isReview && c.now.getHours() < 5 },
  { id: 'leve_tot', title: 'Lève-tôt', description: 'Réviser entre 5 h et 7 h', icon: 'sunny', color: '#F59E0B', secret: true, check: c => c.isReview && c.now.getHours() >= 5 && c.now.getHours() < 7 },
  { id: 'sans_faute', title: 'Sans faute', description: 'Une session de 20 cartes ou plus, toutes sues du premier coup', icon: 'sparkles', color: '#10B981', secret: true, check: c => c.perfectSessionSize >= 20 },
  { id: 'marathon', title: 'Marathon', description: '100 révisions dans la même journée', icon: 'hourglass', color: '#EF4444', secret: true, check: c => c.reviewsToday >= 100 },
  { id: 'le_retour', title: 'Le retour', description: 'Revenir réviser après une semaine d\'absence', icon: 'refresh-circle', color: '#0EA5E9', secret: true, check: c => (c.daysSinceLastStudy ?? 0) >= 7 },
  { id: 'bien_au_frais', title: 'Bien au frais', description: 'Un gel de série a sauvé ta série', icon: 'snow', color: '#38BDF8', secret: true, check: c => c.freezeUsed },
  { id: 'tetu', title: 'Têtu', description: 'Finir par savoir une carte oubliée 3 fois ou plus', icon: 'shield-checkmark', color: '#F97316', secret: true, check: c => c.knewStubbornCard },
  { id: 'joyeux_noel', title: 'Joyeux Noël', description: 'Réviser le 25 décembre', icon: 'gift', color: '#EF4444', secret: true, check: c => c.isReview && c.now.getMonth() === 11 && c.now.getDate() === 25 },
];

export type UnlockedAchievements = Record<string, string>;

/** Contexte neutre : rien ne se débloque. Base pour les vérifications partielles. */
export function emptyAchievementContext(now: Date = new Date()): AchievementContext {
  return {
    isReview: false,
    totalReviews: 0,
    streak: 0,
    answerStreak: 0,
    masteredCards: 0,
    decksCount: 0,
    goalDaysReached: 0,
    reviewsToday: 0,
    now,
    daysSinceLastStudy: null,
    freezeUsed: false,
    knewStubbornCard: false,
    perfectSessionSize: 0,
  };
}

/** Badges remplis par ce contexte et pas encore obtenus. */
export function newlyUnlocked(context: AchievementContext, unlocked: UnlockedAchievements | null | undefined): Achievement[] {
  return ACHIEVEMENTS.filter(a => !unlocked?.[a.id] && a.check(context));
}

export function achievementById(id: string): Achievement | undefined {
  return ACHIEVEMENTS.find(a => a.id === id);
}
