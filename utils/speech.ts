// utils/speech.ts
// Lecture à voix haute par collection (decks.speech_front_lang / speech_back_lang) : la
// langue ne se devine pas (« chat », « table » existent en français et en anglais, et le
// recto et le verso d'une collection de vocabulaire ne sont pas dans la même langue), donc
// on la choisit par côté à la création ou à la modification de la collection.
import { stripRichText } from './richText.ts';

export interface SpeechLanguage {
  code: string; // BCP 47, passé tel quel à la synthèse vocale du téléphone
  label: string;
}

export const SPEECH_LANGUAGES: SpeechLanguage[] = [
  { code: 'fr-FR', label: 'Français' },
  { code: 'en-US', label: 'Anglais' },
  { code: 'es-ES', label: 'Espagnol' },
  { code: 'de-DE', label: 'Allemand' },
  { code: 'it-IT', label: 'Italien' },
  { code: 'pt-PT', label: 'Portugais' },
  { code: 'nl-NL', label: 'Néerlandais' },
  { code: 'ru-RU', label: 'Russe' },
  { code: 'ar-SA', label: 'Arabe' },
  { code: 'zh-CN', label: 'Chinois' },
  { code: 'ja-JP', label: 'Japonais' },
  { code: 'ko-KR', label: 'Coréen' },
];

const KNOWN_CODES = new Set(SPEECH_LANGUAGES.map(l => l.code));

export interface DeckSpeech {
  speech_front_lang?: string | null;
  speech_back_lang?: string | null;
}

export function isSpeechEnabled(deck: DeckSpeech | null | undefined): boolean {
  return !!deck && (!!deck.speech_front_lang || !!deck.speech_back_lang);
}

/** Valeur prête à écrire en base : une langue inconnue ou absente devient null. */
export function cleanSpeechLang(code: string | null | undefined): string | null {
  return code && KNOWN_CODES.has(code) ? code : null;
}

/**
 * Langue du côté affiché. Une carte posée à l'envers (collection "deux sens") montre son
 * verso en question : c'est donc la langue du verso qui s'applique à la question.
 * Si un seul côté a une langue, l'autre la reprend.
 */
export function speechLangFor(
  deck: DeckSpeech | null | undefined,
  part: 'question' | 'answer',
  reversed = false,
): string | null {
  if (!isSpeechEnabled(deck)) return null;
  const front = deck!.speech_front_lang || deck!.speech_back_lang || null;
  const back = deck!.speech_back_lang || deck!.speech_front_lang || null;
  const showsFront = (part === 'question') !== reversed;
  return showsFront ? front : back;
}

/** Libellé français d'un code de langue ("ar-SA" -> "Arabe"). */
export function speechLanguageLabel(code: string): string {
  return SPEECH_LANGUAGES.find(l => l.code === code)?.label ?? code;
}

/**
 * Une voix du téléphone couvre-t-elle cette langue ? On compare la langue principale
 * ("ar" pour "ar-SA" comme pour "ar_EG"), la région n'empêchant pas la lecture.
 */
export function hasVoiceFor(voices: { language: string }[], code: string): boolean {
  const primary = (lang: string) => lang.toLowerCase().split(/[-_]/)[0];
  const wanted = primary(code);
  return voices.some(v => primary(v.language || '') === wanted);
}

/** Texte lu :sans les marques de gras/italique, espaces et retours à la ligne aplatis. */
export function speakableText(text: string | null | undefined): string {
  return stripRichText(text || '').replace(/\s+/g, ' ').trim();
}
