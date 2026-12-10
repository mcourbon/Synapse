-- Une image par carte (cf. lib/cardImages.ts)
ALTER TABLE public.cards
  ADD COLUMN IF NOT EXISTS image_url text;

-- Bucket public (lecture par URL), 5 Mo max, images seulement
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('card-images', 'card-images', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/gif'])
ON CONFLICT (id) DO NOTHING;

-- Chacun n'écrit et ne supprime que dans son dossier {user_id}/
DROP POLICY IF EXISTS "card_images_insert_own" ON storage.objects;
CREATE POLICY "card_images_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'card-images' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "card_images_update_own" ON storage.objects;
CREATE POLICY "card_images_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'card-images' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "card_images_delete_own" ON storage.objects;
CREATE POLICY "card_images_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'card-images' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Nécessaire à l'API pour supprimer ses propres fichiers (la lecture publique passe par l'URL)
DROP POLICY IF EXISTS "card_images_select_own" ON storage.objects;
CREATE POLICY "card_images_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'card-images' AND (storage.foldername(name))[1] = auth.uid()::text);
