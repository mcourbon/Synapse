// components/CardImageField.tsx
// Champ "Image" des modals d'ajout et de modification de carte : un bouton discret,
// puis l'aperçu avec une croix pour l'enlever. L'image choisie n'est envoyée qu'à
// l'enregistrement de la carte (cf. lib/cardImages.ts). Masqué en mode invité.
import { View, Text, Pressable, Image, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ImagePickerAsset } from 'expo-image-picker';
import { useTheme } from '../contexts/ThemeContext';
import { pickCardImage } from '../lib/cardImages';
import { isGuestMode } from '../lib/guestMode';

/** Image de la carte pendant l'édition : déjà en ligne (url) ou choisie, pas encore envoyée (asset). */
export type CardImageValue = { url: string } | { asset: ImagePickerAsset } | null;

export function imageUri(value: CardImageValue): string | null {
  if (!value) return null;
  return 'url' in value ? value.url : value.asset.uri;
}

const staticStyles = StyleSheet.create({
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignSelf: 'flex-start',
  },
  preview: {
    width: '100%',
    height: 160,
    borderRadius: 12,
  },
  remove: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default function CardImageField({ value, onChange }: { value: CardImageValue; onChange: (value: CardImageValue) => void }) {
  const { theme } = useTheme();
  if (isGuestMode()) return null;

  const choose = async () => {
    try {
      const asset = await pickCardImage();
      if (asset) onChange({ asset });
    } catch (error: any) {
      Alert.alert('Image', error?.message || "Impossible d'ouvrir tes photos");
    }
  };

  const uri = imageUri(value);
  if (!uri) {
    return (
      <Pressable style={[staticStyles.addButton, { borderColor: theme.border }]} onPress={choose}>
        <Ionicons name="image-outline" size={18} color={theme.textSecondary} />
        <Text style={{ color: theme.textSecondary, fontWeight: '600' }}>Ajouter une image</Text>
      </Pressable>
    );
  }
  return (
    <Pressable onPress={choose}>
      <Image source={{ uri }} style={[staticStyles.preview, { backgroundColor: theme.border }]} resizeMode="cover" />
      <Pressable style={staticStyles.remove} onPress={() => onChange(null)} hitSlop={8} accessibilityLabel="Enlever l'image">
        <Ionicons name="close" size={18} color="#fff" />
      </Pressable>
    </Pressable>
  );
}
