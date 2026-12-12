// components/SpeechLanguageField.tsx
// Réglage "Lecture à voix haute" d'une collection (création et modification) : désactivé
// par défaut ; activé, on choisit la langue du recto et celle du verso.
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import ToggleSwitch from './ToggleSwitch';
import { SPEECH_LANGUAGES, speechLanguageLabel } from '../utils/speech';
import { useMissingVoices, openVoiceInstall } from '../lib/speechVoices';

export interface SpeechLangs {
  front: string | null;
  back: string | null;
}

interface SpeechLanguageFieldProps {
  value: SpeechLangs;
  onChange: (value: SpeechLangs) => void;
  disabled?: boolean;
}

const DEFAULT_LANG = 'fr-FR';
const MISSING_COLOR = '#F59E0B';

function LanguageChips({
  label,
  selected,
  onSelect,
  disabled,
}: {
  label: string;
  selected: string | null;
  onSelect: (code: string) => void;
  disabled?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View style={styles.chipsGroup}>
      <Text style={[styles.chipsLabel, { color: theme.textSecondary }]}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
        keyboardShouldPersistTaps="handled"
      >
        {SPEECH_LANGUAGES.map(lang => {
          const active = lang.code === selected;
          return (
            <Pressable
              key={lang.code}
              onPress={() => onSelect(lang.code)}
              disabled={disabled}
              style={[
                styles.chip,
                active
                  ? { backgroundColor: theme.primary, borderColor: theme.primary }
                  : { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.chipText, active ? styles.chipTextActive : { color: theme.text }]}>
                {lang.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default function SpeechLanguageField({ value, onChange, disabled }: SpeechLanguageFieldProps) {
  const { theme } = useTheme();
  const enabled = !!value.front || !!value.back;
  const missing = useMissingVoices(enabled ? [value.front, value.back] : []);

  const handleToggle = (on: boolean) => {
    onChange(on ? { front: DEFAULT_LANG, back: DEFAULT_LANG } : { front: null, back: null });
  };

  return (
    <View>
      <View style={styles.toggleRow}>
        <Ionicons name="volume-medium-outline" size={20} color={theme.textSecondary} />
        <View style={styles.toggleTextWrap}>
          <Text style={[styles.toggleLabel, { color: theme.text }]}>Lecture à voix haute</Text>
          <Text style={[styles.toggleHint, { color: theme.textSecondary }]}>
            {enabled
              ? 'Un haut-parleur sur les cartes lit le texte avec la voix du téléphone'
              : 'Pour les langues : un haut-parleur sur les cartes'}
          </Text>
        </View>
        <ToggleSwitch value={enabled} onValueChange={handleToggle} disabled={disabled} />
      </View>
      {enabled && (
        <>
          <LanguageChips
            label="Langue du recto"
            selected={value.front}
            onSelect={code => onChange({ ...value, front: code })}
            disabled={disabled}
          />
          <LanguageChips
            label="Langue du verso"
            selected={value.back}
            onSelect={code => onChange({ ...value, back: code })}
            disabled={disabled}
          />
          {missing.map(code => (
            <Pressable key={code} style={styles.missingRow} onPress={openVoiceInstall}>
              <Ionicons name="download-outline" size={16} color={MISSING_COLOR} />
              <Text style={styles.missingText}>
                Voix {speechLanguageLabel(code).toLowerCase()} pas installée sur ce téléphone.{' '}
                <Text style={styles.missingLink}>L'installer</Text>
              </Text>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  toggleTextWrap: {
    flex: 1,
  },
  toggleLabel: {
    fontSize: 16,
    fontWeight: '600',
  },
  toggleHint: {
    fontSize: 13,
    marginTop: 2,
  },
  chipsGroup: {
    marginTop: 14,
  },
  chipsLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  chipsRow: {
    gap: 8,
    paddingRight: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '500',
  },
  chipTextActive: {
    color: '#fff',
  },
  missingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 12,
  },
  missingText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: MISSING_COLOR,
  },
  missingLink: {
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
