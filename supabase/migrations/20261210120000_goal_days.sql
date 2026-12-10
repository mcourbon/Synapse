-- Objectif du jour "finir mes cartes" (daily_goal = 0) et objectif personnalisé.
-- daily_goal accepte déjà n'importe quel entier : 0 veut dire "toutes les cartes dues
-- du jour", un autre nombre est un objectif chiffré (préréglé ou personnalisé).
-- Pour l'objectif "finir mes cartes", le nombre de réponses ne dit pas si l'objectif
-- a été atteint : le jour est enregistré au moment où la dernière carte due est révisée
-- (badges "objectif atteint N jours"). Écrit à part par StatsTracker.trackReview :
-- sans cette colonne, seul cet enregistrement échoue.
ALTER TABLE user_stats
  -- Jours où toutes les cartes dues ont été finies : [ "2026-12-10", ... ] (≈ 120 derniers)
  ADD COLUMN IF NOT EXISTS goal_days jsonb NOT NULL DEFAULT '[]'::jsonb;
