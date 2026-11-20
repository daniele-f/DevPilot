import { afterEach, expect, it, vi } from 'vitest';
import { fieldReferenceAtPoint } from './field-reference-probe';

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

it('finds the reference under the pointer without changing the field, selection or accessibility text', () => {
  const field = document.createElement('textarea');
  field.value = 'See #10000027 and #10000028';
  field.setAttribute('aria-describedby', 'typing-help');
  document.body.append(field);
  field.focus();
  field.setSelectionRange(2, 4);
  vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 100));
  vi.spyOn(HTMLSpanElement.prototype, 'getClientRects').mockReturnValue([new DOMRect(30, 10, 80, 20)] as unknown as DOMRectList);
  const hit = fieldReferenceAtPoint(field, new Set([10000027]), 60, 15);
  expect(hit?.number).toBe(10000027);
  expect(field.value).toBe('See #10000027 and #10000028');
  expect([field.selectionStart, field.selectionEnd]).toEqual([2, 4]);
  expect(document.activeElement).toBe(field);
  expect(field.getAttribute('aria-describedby')).toBe('typing-help');
  expect(document.body.children).toHaveLength(1);
  expect(fieldReferenceAtPoint(field, new Set([10000027]), 200, 70)).toBeNull();
});

it('does not expose password contents or treat URLs and code as references', () => {
  const field = document.createElement('input');
  field.type = 'password';
  field.value = '#10000027';
  expect(fieldReferenceAtPoint(field, new Set([10000027]), 0, 0)).toBeNull();
  field.type = 'text';
  field.value = 'https://example.com/#10000027 `#10000027`';
  expect(fieldReferenceAtPoint(field, new Set([10000027]), 0, 0)).toBeNull();
});
