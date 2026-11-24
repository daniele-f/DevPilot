import { referenceParts } from './card-reference-text';

const commonWords = new Set(
  ('about adds after again all also and any are before being both build but can could does each for from ' +
    'had has have how into its link links may more need new not now only other our out same should some ' +
    'stories story than that the their them then there these they this those through too update use user ' +
    'users using want was were what when where which while who why will with work would you your').split(' '),
);
const listFormat = new Intl.ListFormat('en');
export type ContextStoryMatchLabel = 'Direct reference' | 'Strong match' | 'Possible match';

function keywords(text: string): Set<string> {
  const words = text.replace(/(?:https?:\/\/|mailto:|www\.)[^\s<>]+/gi, ' ')
    .normalize('NFKC').toLowerCase().match(/\p{L}{3,}/gu) ?? [];
  return new Set(words.filter(word => !commonWords.has(word)));
}

export function suggestContextStories<T extends { card_number?: number; title: string; description: string }>(
  title: string, description: string, candidates: readonly T[], currentNumber?: number,
): { story: T; label: ContextStoryMatchLabel; reason: string }[] {
  const numbers = new Set(candidates.flatMap(story => story.card_number ? [story.card_number] : []));
  const references = new Set(referenceParts(`${title}\n${description}`, numbers).map(part => part.number));
  const currentNumberSet = currentNumber === undefined ? null : new Set([currentNumber]);
  const titleWords = keywords(title);
  const sourceWords = new Set([...titleWords, ...keywords(description)]);

  const ranked = candidates.flatMap(story => {
    if (story.card_number && references.has(story.card_number)) {
      return [{ story, reason: `The current title or description mentions #${story.card_number}.`, score: Infinity }];
    }
    if (currentNumberSet && referenceParts(`${story.title}\n${story.description}`, currentNumberSet).some(part => part.number !== undefined)) {
      return [{ story, reason: `The suggested story’s title or description mentions #${currentNumber}.`, score: Infinity }];
    }

    const candidateTitle = keywords(story.title);
    const candidateWords = new Set([...candidateTitle, ...keywords(story.description)]);
    const shared = [...sourceWords].filter(word => candidateWords.has(word)).map(word => ({
      word,
      weight: 1 + Number(titleWords.has(word)) + Number(candidateTitle.has(word)),
    }));
    const score = shared.reduce((total, match) => total + match.weight, 0);
    if (score < 2) return [];
    const terms = shared.sort((a, b) => b.weight - a.weight).slice(0, 3).map(match => match.word);
    return [{ story, reason: `Both stories mention ${listFormat.format(terms)}.`, score }];
  });

  return ranked.sort((a, b) => a.score === b.score
    ? (a.story.card_number ?? 0) - (b.story.card_number ?? 0)
    : b.score - a.score).slice(0, 5).map(({ story, reason, score }) => ({
    story,
    label: score === Infinity ? 'Direct reference' : score >= 5 ? 'Strong match' : 'Possible match',
    reason,
  }));
}
