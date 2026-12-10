// components/FormatButtons.tsx
// Deux petits boutons B / I à côté du libellé d'un champ de carte (ajout, modification).
// useFormatting() garde la sélection du champ ; le bouton entoure la sélection de
// ** ou * (ou les enlève), cf. toggleFormat dans utils/richText.ts.
import { useRef } from 'react';
import { View, Text, Pressable, StyleSheet, TextInput, NativeSyntheticEvent, TextInputSelectionChangeEventData } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { toggleFormat } from '../utils/richText';

export interface Formatting {
  ref: React.RefObject<TextInput | null>;
  onSelectionChange: (event: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => void;
  apply: (kind: 'bold' | 'italic') => void;
}

export function useFormatting(value: string, setValue: (text: string) => void, maxLength: number): Formatting {
  const ref = useRef<TextInput>(null);
  const selection = useRef({ start: value.length, end: value.length });

  return {
    ref,
    onSelectionChange: event => {
      selection.current = event.nativeEvent.selection;
    },
    apply: kind => {
      const { start, end } = selection.current;
      const safeStart = Math.min(start, value.length);
      const safeEnd = Math.min(end, value.length);
      const result = toggleFormat(value, safeStart, safeEnd, kind);
      if (result.text.length > maxLength) return; // plus de place pour les marqueurs
      setValue(result.text);
      selection.current = result.selection;
      // Le champ garde le focus et la sélection, pour enchaîner la frappe
      requestAnimationFrame(() => {
        ref.current?.focus();
        ref.current?.setSelection?.(result.selection.start, result.selection.end);
      });
    },
  };
}

const staticStyles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6 },
  button: {
    width: 32,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bold: { fontSize: 15, fontWeight: '800' },
  italic: { fontSize: 15, fontStyle: 'italic', fontWeight: '600' },
});

export default function FormatButtons({ formatting }: { formatting: Formatting }) {
  const { theme } = useTheme();
  const buttonStyle = [staticStyles.button, { borderColor: theme.border }];
  return (
    <View style={staticStyles.row}>
      <Pressable style={buttonStyle} onPress={() => formatting.apply('bold')} hitSlop={4} accessibilityLabel="Gras">
        <Text style={[staticStyles.bold, { color: theme.text }]}>B</Text>
      </Pressable>
      <Pressable style={buttonStyle} onPress={() => formatting.apply('italic')} hitSlop={4} accessibilityLabel="Italique">
        <Text style={[staticStyles.italic, { color: theme.text }]}>I</Text>
      </Pressable>
    </View>
  );
}

/** Libellé d'un champ avec les boutons B / I alignés à droite. */
export function LabelWithFormat({ label, labelStyle, formatting }: { label: string; labelStyle: any; formatting: Formatting }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text style={labelStyle}>{label}</Text>
      <FormatButtons formatting={formatting} />
    </View>
  );
}
