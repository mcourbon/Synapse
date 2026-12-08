-- Objectif du jour, gels de série et accomplissements (badges).
-- Écrits par StatsTracker.trackReview dans une mise à jour séparée des compteurs
-- historiques : tant que cette migration n'est pas appliquée, seules ces nouveautés
-- sont inactives, les stats de base continuent de s'enregistrer.
ALTER TABLE user_stats
  -- Nombre de réponses visé par jour (réglable dans le profil)
  ADD COLUMN IF NOT EXISTS daily_goal integer NOT NULL DEFAULT 20,
  -- Réponses par jour local : { "2026-12-08": 14, ... } (≈ 120 derniers jours)
  ADD COLUMN IF NOT EXISTS daily_counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Gels de série en réserve (un gagné tous les 7 jours de série, 2 au maximum)
  ADD COLUMN IF NOT EXISTS streak_freezes integer NOT NULL DEFAULT 0,
  -- Jours manqués couverts par un gel : [ "2026-12-07", ... ]
  ADD COLUMN IF NOT EXISTS frozen_days jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Badges obtenus : { "serie_7": "2026-12-08T19:02:11.000Z", ... }
  ADD COLUMN IF NOT EXISTS achievements jsonb NOT NULL DEFAULT '{}'::jsonb;
