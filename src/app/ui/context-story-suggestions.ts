import { referenceParts } from './card-reference-text';

export function suggestContextStories<T extends { card_number?: number; title: string; description: string }>(
  title: string, description: string, candidates: readonly T[], currentNumber?: number,
): T[] {
  const numbers = new Set(candidates.flatMap(story => story.card_number ? [story.card_number] : []));
  const references = new Set(referenceParts(`${title}\n${description}`, numbers).map(part => part.number));
  const currentNumberSet = currentNumber === undefined ? null : new Set([currentNumber]);
  const matches = candidates.filter(story => {
    if (story.card_number && references.has(story.card_number)) {
      return true;
    }
    return currentNumberSet !== null &&
      referenceParts(`${story.title}\n${story.description}`, currentNumberSet).some(part => part.number !== undefined);
  });

  return matches.sort((a, b) => (a.card_number ?? 0) - (b.card_number ?? 0)).slice(0, 5);
}
