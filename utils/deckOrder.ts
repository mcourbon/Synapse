// utils/deckOrder.ts
// Ordre des collections dans l'ajout rapide (accueil) : la collection qui a reçu la carte la
// plus récente d'abord, pour en ajouter plusieurs d'affilée sans rechoisir. Une collection
// sans carte compte à sa date de création (une collection toute neuve passe donc en tête).

interface DeckLike {
  id: string;
  created_at: string;
}

interface CardLike {
  deck_id: string;
  created_at: string;
}

/** Trie les collections par activité la plus récente (dernière carte ajoutée, sinon création). */
export function orderDecksByLastCard<D extends DeckLike>(decks: D[], cards: CardLike[]): D[] {
  const lastCard = new Map<string, string>();
  for (const card of cards) {
    const prev = lastCard.get(card.deck_id);
    if (!prev || card.created_at > prev) lastCard.set(card.deck_id, card.created_at);
  }
  const activity = (deck: D) => {
    const card = lastCard.get(deck.id);
    return card && card > deck.created_at ? card : deck.created_at;
  };
  // Dates ISO : la comparaison de chaînes suffit. Égalité : on garde l'ordre reçu.
  return decks
    .map((deck, i) => ({ deck, i, at: activity(deck) }))
    .sort((a, b) => (a.at === b.at ? a.i - b.i : a.at < b.at ? 1 : -1))
    .map(x => x.deck);
}
