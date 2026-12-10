-- Limite de nouvelles cartes (jamais révisées) introduites par jour, comme dans Anki.
-- Sans elle, importer 200 notes rendait l'objectif "finir mes cartes" impossible.
ALTER TABLE user_stats
  -- Nouvelles cartes par jour au maximum (0 = pas de limite), réglable dans le profil
  ADD COLUMN IF NOT EXISTS new_cards_per_day integer NOT NULL DEFAULT 20,
  -- Nouvelles cartes révisées pour la première fois, par jour local : { "2026-12-10": 12 }
  ADD COLUMN IF NOT EXISTS daily_new_counts jsonb NOT NULL DEFAULT '{}'::jsonb;
