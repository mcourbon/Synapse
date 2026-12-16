-- Révision dans les deux sens, planning séparé par sens (cf. utils/direction.ts).
-- Une carte reste une seule ligne : ces colonnes portent le planning du sens inverse
-- (verso en question). Null tant que ce sens n'a jamais été révisé (carte nouvelle).
-- Purement additif : aucune donnée existante n'est modifiée.
ALTER TABLE public.cards
  ADD COLUMN IF NOT EXISTS rev_next_review timestamptz,
  ADD COLUMN IF NOT EXISTS rev_interval integer,
  ADD COLUMN IF NOT EXISTS rev_repetitions integer,
  ADD COLUMN IF NOT EXISTS rev_last_reviewed timestamptz,
  ADD COLUMN IF NOT EXISTS rev_lapses integer,
  ADD COLUMN IF NOT EXISTS rev_stability double precision,
  ADD COLUMN IF NOT EXISTS rev_difficulty double precision;
