// utils/richText.ts
// Mise en forme minimale des cartes : **gras**, *italique* (et ***les deux***), stockée
// telle quelle dans le texte. Pas d'autre syntaxe, exprès : l'app reste simple.
// Un marqueur collé à une lettre ou un chiffre à l'extérieur (2*3*4) reste du texte.

export interface RichSegment {
  text: string;
  bold: boolean;
  italic: boolean;
}

const PATTERN = /(\*\*\*|\*\*|\*)([^*\n]+?)\1/g;
// Lettres (accents compris) et chiffres ; pas de \p{L} : support incertain selon le moteur JS
const WORD = /[A-Za-z0-9À-ɏ]/;

export function parseRichText(text: string): RichSegment[] {
  const segments: RichSegment[] = [];
  let last = 0;
  PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PATTERN.exec(text))) {
    const [whole, marker, inner] = match;
    const before = text[match.index - 1] ?? '';
    const after = text[match.index + whole.length] ?? '';
    const innerTrimmed = inner.trim() === inner;
    if (WORD.test(before) || WORD.test(after) || after === '*' || before === '*' || !innerTrimmed) {
      // Pas une mise en forme : on repart juste après le 1er caractère du marqueur
      PATTERN.lastIndex = match.index + 1;
      continue;
    }
    if (match.index > last) segments.push({ text: text.slice(last, match.index), bold: false, italic: false });
    segments.push({ text: inner, bold: marker.length >= 2, italic: marker.length !== 2 });
    last = match.index + whole.length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), bold: false, italic: false });
  return segments;
}

/** Texte sans les marqueurs (aperçus, recherche). */
export function stripRichText(text: string): string {
  return parseRichText(text).map(segment => segment.text).join('');
}

function countStars(text: string, from: number, step: 1 | -1): number {
  let count = 0;
  for (let i = from; i >= 0 && i < text.length && text[i] === '*'; i += step) count++;
  return count;
}

/**
 * Bouton B / I de l'éditeur : met la sélection en gras/italique, ou l'enlève si elle
 * l'est déjà. Sans sélection, insère la paire de marqueurs avec le curseur au milieu.
 */
export function toggleFormat(
  value: string,
  start: number,
  end: number,
  kind: 'bold' | 'italic'
): { text: string; selection: { start: number; end: number } } {
  const marker = kind === 'bold' ? '**' : '*';
  const size = marker.length;
  if (start === end) {
    return { text: value.slice(0, start) + marker + marker + value.slice(end), selection: { start: start + size, end: start + size } };
  }
  const before = countStars(value, start - 1, -1);
  const after = countStars(value, end, 1);
  const stars = Math.min(before, after);
  const active = kind === 'bold' ? stars >= 2 : stars === 1 || stars === 3;
  if (active) {
    const text = value.slice(0, start - size) + value.slice(start, end) + value.slice(end + size);
    return { text, selection: { start: start - size, end: end - size } };
  }
  const text = value.slice(0, start) + marker + value.slice(start, end) + marker + value.slice(end);
  return { text, selection: { start: start + size, end: end + size } };
}
