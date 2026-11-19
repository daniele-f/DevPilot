import { expect, it } from 'vitest';
import { referenceParts } from './card-reference-text';

it('links only complete matching card numbers and preserves the source text', () => {
  const text = 'See #27, #28 and #270; #27 again.';
  const parts = referenceParts(text, new Set([27]));
  expect(parts.filter(part => part.number).map(part => part.text)).toEqual(['#27', '#27']);
  expect(parts.map(part => part.text).join('')).toBe(text);
});

it('preserves URLs, inline code and fenced code', () => {
  const text = 'https://example.com/#27 `#27`\n```ts\n#27\n```\n#27';
  expect(referenceParts(text, new Set([27])).filter(part => part.number).map(part => part.text)).toEqual(['#27']);
});

it('does not round oversized numbers into existing references', () => {
  expect(referenceParts('#9007199254740993', new Set([9007199254740992])).some(part => part.number)).toBe(false);
});
