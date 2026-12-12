import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speechLangFor, isSpeechEnabled, cleanSpeechLang, speakableText, hasVoiceFor } from '../utils/speech.ts';

const vocab = { speech_front_lang: 'en-US', speech_back_lang: 'fr-FR' };

test('lecture : désactivée sans langue', () => {
  assert.equal(isSpeechEnabled({}), false);
  assert.equal(isSpeechEnabled(null), false);
  assert.equal(speechLangFor({ speech_front_lang: null, speech_back_lang: null }, 'question'), null);
});

test('lecture : langue du recto en question, du verso en réponse', () => {
  assert.equal(speechLangFor(vocab, 'question'), 'en-US');
  assert.equal(speechLangFor(vocab, 'answer'), 'fr-FR');
});

test('lecture : carte posée à l\'envers, les langues suivent les côtés', () => {
  assert.equal(speechLangFor(vocab, 'question', true), 'fr-FR');
  assert.equal(speechLangFor(vocab, 'answer', true), 'en-US');
});

test('lecture : un seul côté renseigné sert aux deux', () => {
  const deck = { speech_front_lang: 'es-ES', speech_back_lang: null };
  assert.equal(speechLangFor(deck, 'question'), 'es-ES');
  assert.equal(speechLangFor(deck, 'answer'), 'es-ES');
});

test('lecture : langue inconnue écartée, texte sans mise en forme', () => {
  assert.equal(cleanSpeechLang('xx-YY'), null);
  assert.equal(cleanSpeechLang('de-DE'), 'de-DE');
  assert.equal(speakableText('The **cat**\n is  *black*'), 'The cat is black');
});

test('voix : la langue principale suffit, quelle que soit la région', () => {
  const voices = [{ language: 'fr-FR' }, { language: 'ar_EG' }];
  assert.equal(hasVoiceFor(voices, 'ar-SA'), true);
  assert.equal(hasVoiceFor(voices, 'fr-FR'), true);
  assert.equal(hasVoiceFor(voices, 'ja-JP'), false);
});
