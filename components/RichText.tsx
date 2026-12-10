// components/RichText.tsx
// Affiche le texte d'une carte avec sa mise en forme (**gras**, *italique*, cf.
// utils/richText.ts). Renvoie des <Text> imbriqués : à placer DANS un Text ou un
// Animated.Text existant, dont ils héritent la taille et la couleur (teinte du swipe).
import { Text } from 'react-native';
import { parseRichText } from '../utils/richText';

export default function RichText({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  const segments = parseRichText(text);
  if (segments.length === 1 && !segments[0].bold && !segments[0].italic) return <>{text}</>;
  return (
    <>
      {segments.map((segment, index) =>
        segment.bold || segment.italic ? (
          <Text
            key={index}
            style={{
              fontWeight: segment.bold ? '800' : undefined,
              fontStyle: segment.italic ? 'italic' : undefined,
            }}
          >
            {segment.text}
          </Text>
        ) : (
          segment.text
        )
      )}
    </>
  );
}
