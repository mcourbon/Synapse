// components/ExportCsvModal.tsx
// Profil > Exporter une collection : on choisit la collection, le CSV est enregistré
// (lib/csvFileWriter.ts) au format relu par l'import (utils/csvExport.ts).
import { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { logError } from '../lib/logger';
import { saveCsvFile } from '../lib/csvFileWriter';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { buildCardsCsv, exportFileName } from '../utils/csvExport';
import type { Deck } from '../types/database';
import InfoModal from './InfoModal';

interface ExportCsvModalProps {
  visible: boolean;
  onClose: () => void;
}

const staticStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  deckName: { flex: 1, fontSize: 16, fontWeight: '600' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  message: { fontSize: 14, marginTop: 12, textAlign: 'center' },
  body: { paddingHorizontal: 24, paddingBottom: 24 },
  intro: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginBottom: 12 },
});

export default function ExportCsvModal({ visible, onClose }: ExportCsvModalProps) {
  const { user } = useAuth();
  const { theme } = useTheme();
  const [decks, setDecks] = useState<Deck[] | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    if (!visible || !user) return;
    setMessage(null);
    setDecks(null);
    supabase
      .from('decks')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) {
          logError('ExportCsvModal.fetchDecks', error);
          setMessage({ text: 'Impossible de charger tes collections (connexion ?).', error: true });
          setDecks([]);
        } else {
          setDecks(data ?? []);
        }
      });
  }, [visible, user]);

  const exportDeck = async (deck: Deck) => {
    setExportingId(deck.id);
    setMessage(null);
    try {
      const { data, error } = await supabase
        .from('cards')
        .select('front, back, categories')
        .eq('deck_id', deck.id)
        .order('created_at', { ascending: true });
      if (error) throw error;
      const cards = data ?? [];
      if (cards.length === 0) {
        setMessage({ text: `« ${deck.name} » ne contient aucune carte.` });
        return;
      }
      const saved = await saveCsvFile(exportFileName(deck.name), buildCardsCsv(cards));
      if (saved) setMessage({ text: `${cards.length} carte${cards.length > 1 ? 's' : ''} exportée${cards.length > 1 ? 's' : ''} : ${exportFileName(deck.name)}` });
    } catch (error) {
      logError('ExportCsvModal.exportDeck', error);
      setMessage({ text: "L'export a échoué. Vérifie ta connexion et réessaie.", error: true });
    } finally {
      setExportingId(null);
    }
  };

  return (
    <InfoModal visible={visible} onClose={onClose} title="Exporter une collection" icon="cloud-download-outline" iconColor={theme.primary}>
      <View style={staticStyles.body}>
      <Text style={[staticStyles.intro, { color: theme.textSecondary }]}>
        Un fichier CSV (recto, verso, catégories), lisible dans Excel et réimportable dans Synapse.
      </Text>
      {decks === null ? (
        <ActivityIndicator color={theme.primary} style={{ marginVertical: 20 }} />
      ) : (
        decks.map(deck => (
          <Pressable
            key={deck.id}
            style={[staticStyles.row, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }]}
            onPress={() => exportDeck(deck)}
            disabled={exportingId !== null}
          >
            <View style={[staticStyles.dot, { backgroundColor: deck.color || theme.primary }]} />
            <Text style={[staticStyles.deckName, { color: theme.text }]} numberOfLines={1}>{deck.name}</Text>
            {exportingId === deck.id
              ? <ActivityIndicator size="small" color={theme.primary} />
              : <Ionicons name="download-outline" size={20} color={theme.textSecondary} />}
          </Pressable>
        ))
      )}
      {message && (
        <Text style={[staticStyles.message, { color: message.error ? theme.error : theme.success }]}>{message.text}</Text>
      )}
      </View>
    </InfoModal>
  );
}
