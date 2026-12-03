import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { PreviewBadge } from './preview-badge';

it('links Back to main to the source story in the same tab', () => {
  TestBed.configureTestingModule({ imports: [PreviewBadge], providers: [
    { provide: PREVIEW_CONTEXT, useValue: signal({
      cardNumber: 10000229, cardTitle: 'Source story', mainUrl: 'http://127.0.0.1:4200',
    }) },
  ] });
  const fixture = TestBed.createComponent(PreviewBadge);
  fixture.detectChanges();

  const link: HTMLAnchorElement = fixture.nativeElement.querySelector('.preview-details a');
  expect(link.textContent).toContain('Back to main');
  expect(link.href).toBe('http://127.0.0.1:4200/?story=10000229');
  expect(link.target).toBe('');
});
