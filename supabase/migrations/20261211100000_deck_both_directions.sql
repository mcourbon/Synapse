-- Révision dans les deux sens, réglage par collection (cf. utils/direction.ts)
ALTER TABLE public.decks
  ADD COLUMN IF NOT EXISTS both_directions boolean NOT NULL DEFAULT false;
