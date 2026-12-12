// types/database.ts
export interface Deck {
  id: string;
  name: string;
  description?: string;
  color?: string;
  // Révision dans les deux sens (cf. utils/direction.ts)
  both_directions?: boolean;
  // Lecture à voix haute (cf. utils/speech.ts) : langue BCP 47 de chaque côté, null = désactivée
  speech_front_lang?: string | null;
  speech_back_lang?: string | null;
  user_id: string;
  created_at: string;
  updated_at?: string;
}

export interface Card {
  id: string;
  deck_id: string;
  front: string;
  back: string;
  created_at: string;
  updated_at?: string;
  // Propriétés optionnelles pour la spaced repetition
  next_review?: string;
  interval?: number;
  repetitions?: number;
  last_reviewed?: string;
  lapses?: number;
  // FSRS
  stability?: number | null;
  difficulty?: number | null;
  // Relation avec le deck
  decks?: Deck;
  categories?: string[];
  // Image de la carte (bucket card-images), affichée avec la question
  image_url?: string | null;
  // Client uniquement, jamais écrit en base : carte posée à l'envers dans cette session
  reversed?: boolean;
}

export interface User {
  id: string;
  email: string;
  created_at: string;
}

export interface UserStats {
  id: string;
  user_id: string;
  username?: string | null;
  collections_created: number;
  cards_studied: number;
  current_streak: number;
  longest_streak: number;
  last_study_date: string | null;
  total_reviews: number;
  correct_reviews: number;
  success_rate: number;
  created_at: string;
  updated_at: string;
  // ⭐ AJOUTS POUR LE NOUVEAU SYSTÈME
  hard_reviews?: number;
  medium_reviews?: number;
  easy_reviews?: number;
  total_study_time?: number; // en secondes
  cards_mastered?: number;
  cards_difficult?: number;
  study_days?: string[]; // Array de dates JSONB
  current_answer_streak?: number;
  best_answer_streak?: number;
}