// utils/fiche.ts
// Une "fiche" est une carte sans verso : tout le contenu est sur le recto, une info
// par ligne. En révision, seule la première ligne (le titre) est visible au départ ;
// chaque tap dévoile la ligne suivante, l'utilisateur essayant de s'en souvenir avant
// (lecture active). Pas de colonne dédiée en base : back === '' suffit à la repérer,
// ce qui évite une migration et reste compatible avec le mode invité (lib/localDb.ts).
import type { Card } from '../types/database';

export const CARD_TEXT_MAX_LENGTH = 300;
export const FICHE_MAX_LENGTH = 1000;

export function isFiche(card: Pick<Card, 'back'> | null | undefined): boolean {
  return !!card && !card.back?.trim();
}

/** Lignes non vides de la fiche, dans l'ordre — la première sert de titre. */
export function ficheSteps(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0);
}

/** Texte court affiché pour une carte (tinycard d'accueil, listes) : le titre pour une fiche. */
export function cardTitle(card: Pick<Card, 'front' | 'back'>): string {
  if (!isFiche(card)) return card.front;
  return ficheSteps(card.front)[0] ?? card.front;
}

export interface NotesSplitResult {
  /** Recto de chaque fiche : titre puis une info par ligne. */
  fiches: string[];
  /** Blocs d'une seule ligne (un titre sans info) : pas de quoi faire une fiche. */
  skipped: number;
}

// Puces et titres markdown retirés en début de ligne : "- ", "* ", "• ", "– ", "# ".
const LINE_PREFIX = /^(?:#{1,6}\s+|[-*•–]\s+)/;

/**
 * Découpe des notes collées (cours, résumé) en fiches, sans IA : un bloc séparé par une
 * ligne vide = une fiche, sa 1re ligne = le titre, chaque ligne suivante = une info.
 * Un titre markdown (`#`) commence aussi un nouveau bloc, même sans ligne vide avant.
 * Une fiche trop longue est coupée en plusieurs, le titre suivi de « (suite) ».
 */
export function splitNotesIntoFiches(text: string, maxLength: number = FICHE_MAX_LENGTH): NotesSplitResult {
  const blocks: string[][] = [];
  let current: string[] = [];
  const closeBlock = () => {
    if (current.length > 0) blocks.push(current);
    current = [];
  };

  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) {
      closeBlock();
      continue;
    }
    if (/^#{1,6}\s/.test(trimmed)) closeBlock();
    const line = trimmed.replace(LINE_PREFIX, '').trim();
    if (line) current.push(line);
  }
  closeBlock();

  const fiches: string[] = [];
  let skipped = 0;
  for (const [rawTitle, ...infos] of blocks) {
    if (infos.length === 0) {
      skipped++;
      continue;
    }
    const title = rawTitle.replace(/\s*:$/, '');
    let chunk = [title];
    for (const info of infos) {
      const candidate = [...chunk, info].join('\n');
      if (candidate.length > maxLength && chunk.length > 1) {
        fiches.push(chunk.join('\n'));
        chunk = [`${title} (suite)`, info];
      } else {
        chunk.push(info);
      }
    }
    // Une seule info plus longue que la limite : on la tronque plutôt que de la perdre.
    fiches.push(chunk.join('\n').slice(0, maxLength));
  }
  return { fiches, skipped };
}
