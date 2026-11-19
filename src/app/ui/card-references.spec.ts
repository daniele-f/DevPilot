import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it } from 'vitest';
import { Item } from '../core/models';
import { CardReferences } from './card-references';

afterEach(() => { document.body.innerHTML = ''; TestBed.resetTestingModule(); });

it('previews on focus and activates the reference before its containing card', () => {
  const references = TestBed.inject(CardReferences);
  const item = { card_number: 10000027, id: 'target' } as Item;
  references.items.set([item]);
  const root = document.createElement('div');
  root.innerHTML = '<div role="button"><a class="dp-card-reference" href="?story=10000027">#10000027</a></div>';
  document.body.append(root);
  const link = root.querySelector('a')!;
  let containingCardOpened = false;
  let requested: Item | undefined;
  root.addEventListener('click', () => { containingCardOpened = true; });
  const subscription = references.requested.subscribe(item => { requested = item; });
  const dispose = references.attach(root);
  try {
    link.focus();
    expect(references.preview()).toBe(item);
    expect(link.getAttribute('aria-describedby')).toBe('card-reference-preview');
    link.click();
    expect(requested).toBe(item);
    expect(containingCardOpened).toBe(false);
    expect(references.active()).toBeNull();
    expect(link.hasAttribute('aria-describedby')).toBe(false);
  } finally { dispose(); subscription.unsubscribe(); }
});

it('dismisses the preview with Escape before the containing panel handles it', () => {
  const references = TestBed.inject(CardReferences);
  references.items.set([{ card_number: 10000027 } as Item]);
  const root = document.createElement('div');
  root.innerHTML = '<a class="dp-card-reference" href="?story=10000027">#10000027</a>';
  document.body.append(root);
  const dispose = references.attach(root);
  try {
    root.querySelector('a')!.focus();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    root.querySelector('a')!.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(references.active()).toBeNull();
  } finally { dispose(); }
});
