// lib/cardImages.ts
// Une image par carte (cards.image_url), stockée dans le bucket public Supabase
// `card-images` sous {userId}/... (migration 20261211120000_card_images.sql).
// Pas d'image en mode invité : il n'y a pas de stockage local pour ça.
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { supabase } from './supabase';
import { logError } from './logger';

const BUCKET = 'card-images';

let FileSystem: any;
if (Platform.OS !== 'web') {
  FileSystem = require('expo-file-system');
}

/** Ouvre la galerie. null si annulé ; lève une erreur si la permission est refusée. */
export async function pickCardImage(): Promise<ImagePicker.ImagePickerAsset | null> {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status !== 'granted') throw new Error("Autorise l'accès à tes photos pour ajouter une image.");
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    // Recadrage libre sur Android ; sur iOS il impose un carré, on s'en passe
    allowsEditing: Platform.OS === 'android',
    quality: 0.6, // photos de téléphone : assez net pour réviser, bien plus léger
  });
  return result.canceled ? null : result.assets[0];
}

/** Envoie l'image et renvoie son URL publique. */
export async function uploadCardImage(userId: string, asset: ImagePicker.ImagePickerAsset): Promise<string> {
  const mime = asset.mimeType || 'image/jpeg';
  const ext = mime.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  let body: Blob | ArrayBuffer;
  if (Platform.OS === 'web') {
    body = await (await fetch(asset.uri)).blob();
  } else {
    const { decode } = require('base64-arraybuffer');
    const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
    body = decode(base64);
  }

  const { data, error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: mime, upsert: false });
  if (error) throw error;
  return supabase.storage.from(BUCKET).getPublicUrl(data.path).data.publicUrl;
}

/** Supprime une image du stockage (carte supprimée, image remplacée). Sans effet si l'URL n'est pas à nous. */
export async function removeCardImage(url: string | null | undefined): Promise<void> {
  if (!url) return;
  const marker = `/${BUCKET}/`;
  const index = url.indexOf(marker);
  if (index === -1) return;
  const path = decodeURIComponent(url.slice(index + marker.length).split('?')[0]);
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) logError('cardImages.remove', error);
}
