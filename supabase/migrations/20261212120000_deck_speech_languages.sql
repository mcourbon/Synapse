-- Lecture à voix haute par collection (cf. utils/speech.ts) : langue du recto et du verso,
-- codes BCP 47 ("fr-FR", "en-US"…). NULL des deux côtés = lecture désactivée.
ALTER TABLE public.decks
  ADD COLUMN IF NOT EXISTS speech_front_lang text,
  ADD COLUMN IF NOT EXISTS speech_back_lang text;
