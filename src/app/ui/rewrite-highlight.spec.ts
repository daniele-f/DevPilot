import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it } from 'vitest';
import { Item } from '../core/models';
import { CardReferences } from './card-references';
import { RewriteHighlight } from './rewrite-highlight';

afterEach(() => TestBed.resetTestingModule());

it('links across diff token boundaries while retaining highlights and preserving code and URLs', () => {
  const fixture = TestBed.createComponent(RewriteHighlight);
  TestBed.inject(CardReferences).items.set([{ card_number: 10000027 } as Item]);
  fixture.componentRef.setInput('original', 'See #10000026');
  const text = 'See #10000027 https://example.com/#10000027 `#10000027`';
  fixture.componentRef.setInput('text', text);
  fixture.detectChanges();
  const element = fixture.nativeElement as HTMLElement;
  expect(element.querySelectorAll('a.dp-card-reference')).toHaveLength(1);
  expect(element.querySelector('a')?.textContent).toBe('#10000027');
  expect(element.querySelector('a mark')?.textContent).toBe('10000027');
  expect(element.textContent).toBe(text);
});
