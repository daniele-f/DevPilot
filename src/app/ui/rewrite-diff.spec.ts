import { describe, expect, it } from 'vitest';
import { rewriteDiff } from './rewrite-diff';

describe('rewriteDiff', () => {
  const changed = (before: string, after: string) => rewriteDiff(before, after).filter(part => part.changed).map(part => part.text).join('');
  it('highlights replacements and insertions without highlighting unchanged words', () => {
    expect(changed('The red car', 'The blue fast car')).toBe('bluefast');
    expect(changed('a b a', 'a c b a')).toBe('c');
  });
  it('keeps deletions hidden and identical suggestions plain', () => {
    expect(changed('a red car', 'a car')).toBe('');
    expect(changed('same words', 'same words')).toBe('');
    expect(rewriteDiff('before', '')).toEqual([]);
  });
  it('preserves exact whitespace, punctuation and literal markup', () => {
    const text = '  Café!\n<script>文字</script>\t';
    expect(rewriteDiff('Café.', text).map(part => part.text).join('')).toBe(text);
    expect(changed('Café.', 'Café!')).toBe('!');
    expect(changed('café déjà', 'café bientôt')).toBe('bientôt');
  });
  it('highlights new text and case changes', () => {
    expect(changed('', 'New words')).toBe('Newwords');
    expect(changed('hello', 'Hello')).toBe('Hello');
  });
});
