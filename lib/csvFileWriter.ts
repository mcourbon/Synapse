// lib/csvFileWriter.ts
// Enregistre un CSV exporté. Android : l'utilisateur choisit le dossier (Téléchargements,
// Drive…) via le Storage Access Framework d'expo-file-system, sans module natif en plus.
// Web : téléchargement. iOS : feuille de partage.
import { Platform, Share } from 'react-native';

/** true si le fichier a été enregistré, false si l'utilisateur a annulé. */
export async function saveCsvFile(fileName: string, content: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  const FileSystem = require('expo-file-system');
  if (Platform.OS === 'android') {
    const saf = FileSystem.StorageAccessFramework;
    const permission = await saf.requestDirectoryPermissionsAsync();
    if (!permission.granted) return false;
    const uri = await saf.createFileAsync(permission.directoryUri, fileName.replace(/\.csv$/, ''), 'text/csv');
    await FileSystem.writeAsStringAsync(uri, content, { encoding: FileSystem.EncodingType.UTF8 });
    return true;
  }

  const uri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(uri, content, { encoding: FileSystem.EncodingType.UTF8 });
  const result = await Share.share({ url: uri });
  return result.action !== Share.dismissedAction;
}
